use std::{
    path::{Path, PathBuf},
    sync::Arc,
};

use crate::{
    db::{
        active_paper, add_paper_to_folder, apply_metadata_patch, insert_stub,
        mark_enrichment_failed, mark_indexing_failed, paper_by_hash, paper_detail, paper_summary,
        store_page_texts, Database,
    },
    generate_bibtex, Author, DefaultMetadataProvider, DefaultPdfExtractor, FolderNode,
    FolderSummary, ImportBatchResult, ImportItemResult, ImportStatus, LibraryStats, ManagedStorage,
    MetadataIdentifier, MetadataProvider, MetadataStatus, PaperDetail, PaperError, PaperListQuery,
    PaperListResponse, PaperMetadataPatch, PaperSummary, PdfExtractor, Result, SearchQuery,
    SearchResponse, TagItem,
};

pub struct LibraryService {
    db: Database,
    storage: ManagedStorage,
    extractor: Arc<dyn PdfExtractor>,
    metadata: Arc<dyn MetadataProvider>,
}

impl LibraryService {
    pub fn open(library_root: PathBuf) -> Result<Self> {
        Self::with_components(
            library_root,
            Arc::new(DefaultPdfExtractor),
            Arc::new(DefaultMetadataProvider::new()?),
        )
    }

    pub fn with_components(
        library_root: PathBuf,
        extractor: Arc<dyn PdfExtractor>,
        metadata: Arc<dyn MetadataProvider>,
    ) -> Result<Self> {
        let storage = ManagedStorage::open(library_root)?;
        let db = Database::open(&storage.database_path())?;
        let service = Self {
            db,
            storage,
            extractor,
            metadata,
        };
        for hash in service.db.pending_blob_deletions()? {
            if let Err(error) = service.remove_unreferenced_blob(&hash) {
                tracing::warn!(%hash, %error, "Could not finish removing a deleted PDF");
            }
        }
        Ok(service)
    }

    /// Copy and catalog files without parsing PDFs or contacting metadata services.
    /// A matching paper in the trash is treated as a duplicate and stays in the trash.
    pub fn import_pdfs(&self, paths: &[PathBuf], folder_id: Option<&str>) -> ImportBatchResult {
        let mut batch = ImportBatchResult {
            items: Vec::with_capacity(paths.len()),
            ..ImportBatchResult::default()
        };
        for path in paths {
            let source_path = path.to_string_lossy().into_owned();
            let item = match self.import_pdf(path, folder_id) {
                Ok((status, paper)) => {
                    match status {
                        ImportStatus::Imported => batch.imported += 1,
                        ImportStatus::Duplicate => batch.duplicates += 1,
                        ImportStatus::Failed => unreachable!("failed imports return an error"),
                    }
                    ImportItemResult {
                        source_path,
                        status,
                        paper: Some(paper),
                        error: None,
                    }
                }
                Err(error) => {
                    batch.failed += 1;
                    ImportItemResult {
                        source_path,
                        status: ImportStatus::Failed,
                        paper: None,
                        error: Some(error.to_string()),
                    }
                }
            };
            batch.items.push(item);
        }
        batch
    }

    fn import_pdf(
        &self,
        path: &Path,
        folder_id: Option<&str>,
    ) -> Result<(ImportStatus, PaperSummary)> {
        let filename = path
            .file_name()
            .ok_or_else(|| PaperError::Validation("PDF path has no filename".into()))?
            .to_string_lossy();
        let title = path
            .file_stem()
            .map(|stem| stem.to_string_lossy())
            .unwrap_or_default();
        let title = if title.trim().is_empty() {
            "Untitled"
        } else {
            title.trim()
        };
        let pdf = self.storage.identify_pdf(path)?;
        let mut published = false;
        let result = self.db.write(|conn| {
            let (status, id) = match paper_by_hash(conn, &pdf.file_hash)? {
                Some(paper) => (ImportStatus::Duplicate, paper.id),
                None => (
                    ImportStatus::Imported,
                    insert_stub(conn, &pdf, &filename, title)?,
                ),
            };
            if let Some(folder_id) = folder_id {
                add_paper_to_folder(conn, &id, folder_id)?;
            }
            let summary = paper_summary(conn, &id)?;
            published = self.storage.store_identified_pdf(path, &pdf)?;
            Ok((status, summary))
        });
        if published && result.is_err() {
            if let Err(error) = self.remove_unreferenced_blob(&pdf.file_hash) {
                tracing::warn!(hash = %pdf.file_hash, %error, "Could not remove a rolled-back PDF import");
            }
        }
        result
    }

    pub fn process_paper_indexing(&self, paper_id: &str) -> Result<PaperDetail> {
        let paper = self.db.read(|conn| active_paper(conn, paper_id))?;
        let result = (|| {
            let path = self.existing_blob(&paper)?;
            let pdf = self.extractor.extract(&path)?;
            let pages = pdf
                .pages
                .into_iter()
                .map(|page| (page.page_num, page.text))
                .collect::<Vec<_>>();
            self.db.write(|conn| {
                let paper = active_paper(conn, paper_id)?;
                if paper.metadata_status != MetadataStatus::Manual {
                    let use_pdf_info = paper.metadata_status != MetadataStatus::Enriched;
                    let patch = PaperMetadataPatch {
                        title: pdf.info_title.filter(|_| use_pdf_info),
                        authors: (use_pdf_info
                            && paper.authors.is_empty()
                            && !pdf.info_authors.is_empty())
                        .then(|| {
                            pdf.info_authors
                                .into_iter()
                                .map(|name| Author { name, orcid: None })
                                .collect()
                        }),
                        doi: pdf.detected_doi.filter(|_| paper.doi.is_none()).map(Some),
                        arxiv_id: pdf
                            .detected_arxiv_id
                            .filter(|_| paper.arxiv_id.is_none())
                            .map(Some),
                        ..PaperMetadataPatch::default()
                    };
                    apply_metadata_patch(conn, paper, &patch, None)?;
                }
                store_page_texts(conn, paper_id, pdf.page_count, &pages)?;
                paper_detail(conn, paper_id)
            })
        })();
        if result.is_err() {
            if let Err(error) = self.db.write(|conn| mark_indexing_failed(conn, paper_id)) {
                tracing::warn!(%paper_id, %error, "Could not record the PDF indexing failure");
            }
        }
        result
    }

    /// Fetch metadata using the supplied identifier, stored DOI, or stored arXiv ID in that order.
    pub async fn enrich_paper_metadata(
        &self,
        paper_id: &str,
        identifier: Option<MetadataIdentifier>,
        force: bool,
    ) -> Result<PaperDetail> {
        let paper = self.db.read(|conn| active_paper(conn, paper_id))?;
        if !force && paper.metadata_status == MetadataStatus::Manual {
            return Ok(paper);
        }
        let inferred = identifier.is_none();
        let identifier = identifier
            .or_else(|| metadata_identifier(&paper))
            .ok_or_else(|| {
                PaperError::Validation("The paper has no DOI or arXiv identifier".into())
            })?;
        let fetched = self.metadata.fetch(&identifier).await;

        // Recheck the latest metadata after the network call.
        let result = self.db.write(|conn| {
            let paper = active_paper(conn, paper_id)?;
            if (!force && paper.metadata_status == MetadataStatus::Manual)
                || (inferred && metadata_identifier(&paper).as_ref() != Some(&identifier))
            {
                return Ok(Ok(paper));
            }
            match fetched {
                Ok(metadata) => {
                    apply_metadata_patch(
                        conn,
                        paper,
                        &metadata.into_patch(),
                        Some(MetadataStatus::Enriched),
                    )?;
                    Ok(Ok(paper_detail(conn, paper_id)?))
                }
                Err(error) => {
                    mark_enrichment_failed(conn, paper_id)?;
                    Ok(Err(error))
                }
            }
        })?;
        result
    }

    pub fn get_paper(&self, paper_id: &str) -> Result<PaperDetail> {
        self.db.get_paper(paper_id)
    }

    pub fn find_paper_by_hash(&self, hash: &str) -> Result<Option<PaperSummary>> {
        self.db.find_paper_by_hash(hash)
    }

    pub fn list_papers(&self, query: &PaperListQuery) -> Result<PaperListResponse> {
        self.db.list_papers(query)
    }

    pub fn patch_paper_metadata(
        &self,
        paper_id: &str,
        patch: &PaperMetadataPatch,
    ) -> Result<PaperDetail> {
        self.db.patch_paper_metadata(paper_id, patch)
    }

    pub fn update_reading_progress(
        &self,
        paper_id: &str,
        page: u32,
        scroll: f64,
    ) -> Result<PaperDetail> {
        self.db.update_reading_progress(paper_id, page, scroll)
    }

    pub fn soft_delete_paper(&self, paper_id: &str) -> Result<()> {
        self.db.soft_delete_paper(paper_id)
    }

    pub fn restore_paper(&self, paper_id: &str) -> Result<()> {
        self.db.restore_paper(paper_id)
    }

    pub fn permanently_delete_paper(&self, paper_id: &str) -> Result<()> {
        let hash = self.db.permanently_delete_paper(paper_id)?;
        self.remove_unreferenced_blob(&hash)
    }

    pub fn create_folder(&self, name: &str, parent_id: Option<&str>) -> Result<FolderSummary> {
        self.db.create_folder(name, parent_id)
    }

    pub fn rename_folder(&self, id: &str, name: &str) -> Result<FolderSummary> {
        self.db.rename_folder(id, name)
    }

    pub fn move_folder(&self, id: &str, parent_id: Option<&str>) -> Result<FolderSummary> {
        self.db.move_folder(id, parent_id)
    }

    pub fn delete_folder(&self, id: &str) -> Result<()> {
        self.db.delete_folder(id)
    }

    pub fn list_folders(&self) -> Result<Vec<FolderNode>> {
        self.db.list_folders()
    }

    pub fn assign_paper_to_folders(&self, paper_id: &str, folder_ids: &[String]) -> Result<()> {
        self.db.assign_paper_to_folders(paper_id, folder_ids)
    }

    pub fn set_paper_folders(&self, paper_id: &str, folder_ids: &[String]) -> Result<()> {
        self.db.set_paper_folders(paper_id, folder_ids)
    }

    pub fn create_tag(&self, name: &str, color: Option<&str>) -> Result<TagItem> {
        self.db.create_tag(name, color)
    }

    pub fn update_tag(&self, id: &str, name: Option<&str>, color: Option<&str>) -> Result<TagItem> {
        self.db.update_tag(id, name, color)
    }

    pub fn delete_tag(&self, id: &str) -> Result<()> {
        self.db.delete_tag(id)
    }

    pub fn list_tags(&self) -> Result<Vec<TagItem>> {
        self.db.list_tags()
    }

    pub fn set_paper_tags(&self, paper_id: &str, tag_ids: &[String]) -> Result<()> {
        self.db.set_paper_tags(paper_id, tag_ids)
    }

    pub fn search(&self, query: &SearchQuery) -> Result<SearchResponse> {
        self.db.search(query)
    }

    pub fn library_stats(&self) -> Result<LibraryStats> {
        self.db.library_stats()
    }

    pub fn resolve_pdf_path(&self, paper_id: &str) -> Result<PathBuf> {
        self.existing_blob(&self.get_paper(paper_id)?)
    }

    pub fn export_bibtex(&self, paper_ids: &[String]) -> Result<String> {
        let papers = self.db.read(|conn| {
            paper_ids
                .iter()
                .map(|id| paper_detail(conn, id))
                .collect::<Result<Vec<_>>>()
        })?;
        Ok(generate_bibtex(&papers))
    }

    fn existing_blob(&self, paper: &PaperDetail) -> Result<PathBuf> {
        let path = self.storage.pdf_path_for_hash(&paper.file_hash);
        match std::fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.is_file() => Ok(path),
            Ok(_) => Err(PaperError::NotFound(format!(
                "PDF blob for paper {}",
                paper.id
            ))),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Err(
                PaperError::NotFound(format!("PDF blob for paper {}", paper.id)),
            ),
            Err(error) => Err(error.into()),
        }
    }

    fn remove_unreferenced_blob(&self, hash: &str) -> Result<()> {
        self.db
            .remove_unreferenced_blob(hash, || self.storage.delete_pdf_blob(hash))
    }
}

fn metadata_identifier(paper: &PaperDetail) -> Option<MetadataIdentifier> {
    paper
        .doi
        .clone()
        .map(MetadataIdentifier::Doi)
        .or_else(|| paper.arxiv_id.clone().map(MetadataIdentifier::Arxiv))
}
