use rusqlite::{named_params, params, Connection, OptionalExtension, Row};
use serde::de::{value::StrDeserializer, DeserializeOwned};
use uuid::Uuid;

use super::{
    folders::paper_folders,
    json_column, nonempty_name, not_found, now,
    search::{index_paper_metadata, index_paper_pages, insert_metadata_row, remove_paper_from_fts},
    tags::paper_tags,
    Database,
};
use crate::{
    LibraryStats, MetadataStatus, PaperDetail, PaperError, PaperListQuery, PaperListResponse,
    PaperMetadataPatch, PaperSortBy, PaperSummary, Result, SortOrder, StoredPdf,
};

const SUMMARY_COLUMNS: &str = "
    p.*,
    (SELECT json_group_array(folder_id ORDER BY folder_id)
     FROM paper_folders WHERE paper_id = p.id) AS folder_ids,
    (SELECT json_group_array(tag_id ORDER BY tag_id)
     FROM paper_tags WHERE paper_id = p.id) AS tag_ids
";

const LIST_FILTER: &str = "
    WHERE (CASE WHEN :trash_only THEN p.deleted_at IS NOT NULL
                WHEN :include_deleted THEN 1
                ELSE p.deleted_at IS NULL END)
      AND (:status IS NULL OR p.read_status = :status)
      AND (NOT :starred OR p.starred)
      AND (:folder IS NULL OR EXISTS (
          SELECT 1 FROM paper_folders WHERE paper_id = p.id AND folder_id = :folder
      ))
      AND (:tag IS NULL OR EXISTS (
          SELECT 1 FROM paper_tags WHERE paper_id = p.id AND tag_id = :tag
      ))
";

impl Database {
    pub fn find_paper_by_hash(&self, hash: &str) -> Result<Option<PaperSummary>> {
        self.read(|conn| paper_by_hash(conn, hash))
    }

    pub fn get_paper(&self, id: &str) -> Result<PaperDetail> {
        self.read(|conn| paper_detail(conn, id))
    }

    /// Includes trashed papers when requested. A missing limit returns every matching row.
    pub fn list_papers(&self, query: &PaperListQuery) -> Result<PaperListResponse> {
        let sort_column = match query.sort_by {
            PaperSortBy::AddedAt => "p.added_at",
            PaperSortBy::UpdatedAt => "p.updated_at",
            PaperSortBy::Year => "p.year",
            PaperSortBy::Title => "p.title COLLATE NOCASE",
        };
        let direction = match query.sort_order {
            SortOrder::Asc => "ASC",
            SortOrder::Desc => "DESC",
        };
        let status = query.read_status.map(|status| status.as_str());
        self.read(|conn| {
            let total = conn.query_row(
                &format!("SELECT COUNT(*) FROM papers p {LIST_FILTER}"),
                named_params! {
                    ":trash_only": query.only_deleted,
                    ":include_deleted": query.include_deleted,
                    ":status": status,
                    ":starred": query.starred_only,
                    ":folder": query.folder_id,
                    ":tag": query.tag_id,
                },
                |row| row.get(0),
            )?;
            let mut statement = conn.prepare(&format!(
                "SELECT {SUMMARY_COLUMNS} FROM papers p {LIST_FILTER}
                 ORDER BY {sort_column} {direction} NULLS LAST, p.id
                 LIMIT :limit OFFSET :offset"
            ))?;
            let rows = statement.query_map(
                named_params! {
                    ":trash_only": query.only_deleted,
                    ":include_deleted": query.include_deleted,
                    ":status": status,
                    ":starred": query.starred_only,
                    ":folder": query.folder_id,
                    ":tag": query.tag_id,
                    ":limit": query.limit.map_or(-1, i64::from),
                    ":offset": query.offset.unwrap_or_default(),
                },
                summary_from_row,
            )?;
            let items = rows.collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(PaperListResponse { items, total })
        })
    }

    pub fn patch_paper_metadata(
        &self,
        id: &str,
        patch: &PaperMetadataPatch,
    ) -> Result<PaperDetail> {
        self.write(|conn| {
            let paper = active_paper(conn, id)?;
            let status = patch.has_bibliography().then_some(MetadataStatus::Manual);
            apply_metadata_patch(conn, paper, patch, status)?;
            paper_detail(conn, id)
        })
    }

    pub fn update_reading_progress(&self, id: &str, page: u32, scroll: f64) -> Result<PaperDetail> {
        if page == 0 || !(0.0..=1.0).contains(&scroll) {
            return Err(PaperError::Validation(
                "Reading progress requires a page starting at 1 and a scroll position from 0 to 1"
                    .into(),
            ));
        }
        self.write(|conn| {
            let page_count = conn
                .query_row(
                    "SELECT page_count FROM papers WHERE id = ?1 AND deleted_at IS NULL",
                    [id],
                    |row| row.get::<_, u32>(0),
                )
                .optional()?
                .ok_or_else(|| not_found("Paper", id))?;
            if page_count > 0 && page > page_count {
                return Err(PaperError::Validation(
                    "Page exceeds the PDF page count".into(),
                ));
            }
            conn.execute(
                "UPDATE papers SET last_read_page = ?2, last_read_scroll = ?3, updated_at = ?4
                 WHERE id = ?1",
                params![id, page, scroll, now()],
            )?;
            paper_detail(conn, id)
        })
    }

    pub fn soft_delete_paper(&self, id: &str) -> Result<()> {
        self.set_deleted(id, true)
    }

    pub fn restore_paper(&self, id: &str) -> Result<()> {
        self.set_deleted(id, false)
    }

    fn set_deleted(&self, id: &str, deleted: bool) -> Result<()> {
        self.write(|conn| {
            let currently_deleted = conn
                .query_row(
                    "SELECT deleted_at IS NOT NULL FROM papers WHERE id = ?1",
                    [id],
                    |row| row.get::<_, bool>(0),
                )
                .optional()?
                .ok_or_else(|| not_found("Paper", id))?;
            if currently_deleted != deleted {
                let timestamp = now();
                conn.execute(
                    "UPDATE papers SET deleted_at = ?2, updated_at = ?3 WHERE id = ?1",
                    params![id, deleted.then_some(timestamp), timestamp],
                )?;
            }
            Ok(())
        })
    }

    pub fn permanently_delete_paper(&self, id: &str) -> Result<String> {
        self.write(|conn| {
            let hash: Option<String> = conn
                .query_row(
                    "DELETE FROM papers WHERE id = ?1 RETURNING file_hash",
                    [id],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(hash) = hash else {
                return conn
                    .query_row(
                        "SELECT file_hash FROM pending_blob_deletions WHERE paper_id = ?1",
                        [id],
                        |row| row.get(0),
                    )
                    .optional()?
                    .ok_or_else(|| not_found("Paper", id));
            };
            remove_paper_from_fts(conn, id)?;
            conn.execute(
                "INSERT INTO pending_blob_deletions (paper_id, file_hash) VALUES (?1, ?2)",
                params![id, hash],
            )?;
            Ok(hash)
        })
    }

    pub(crate) fn pending_blob_deletions(&self) -> Result<Vec<String>> {
        self.read(|conn| {
            let mut statement =
                conn.prepare("SELECT DISTINCT file_hash FROM pending_blob_deletions")?;
            let rows = statement.query_map([], |row| row.get(0))?;
            Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
        })
    }

    pub(crate) fn remove_unreferenced_blob(
        &self,
        hash: &str,
        remove_blob: impl FnOnce() -> Result<()>,
    ) -> Result<()> {
        // Serialize removal with imports across connections to the same library.
        self.write(|conn| {
            let referenced = conn.query_row(
                "SELECT EXISTS (SELECT 1 FROM papers WHERE file_hash = ?1)",
                [hash],
                |row| row.get::<_, bool>(0),
            )?;
            if !referenced {
                remove_blob()?;
            }
            conn.execute(
                "DELETE FROM pending_blob_deletions WHERE file_hash = ?1",
                [hash],
            )?;
            Ok(())
        })
    }

    pub fn library_stats(&self) -> Result<LibraryStats> {
        self.read(|conn| {
            Ok(conn.query_row(
                "SELECT
                    COUNT(*) FILTER (WHERE deleted_at IS NULL),
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND read_status = 'unread'),
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND read_status = 'reading'),
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND read_status = 'read'),
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND starred),
                    COUNT(*) FILTER (WHERE deleted_at IS NOT NULL),
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND fulltext_status = 'indexed'),
                    (SELECT COUNT(*) FROM folders WHERE deleted_at IS NULL),
                    (SELECT COUNT(*) FROM tags WHERE deleted_at IS NULL),
                    COALESCE(SUM(file_size), 0)
                 FROM papers",
                [],
                |row| {
                    Ok(LibraryStats {
                        total_papers: row.get(0)?,
                        unread_papers: row.get(1)?,
                        reading_papers: row.get(2)?,
                        read_papers: row.get(3)?,
                        starred_papers: row.get(4)?,
                        trash_papers: row.get(5)?,
                        indexed_papers: row.get(6)?,
                        total_folders: row.get(7)?,
                        total_tags: row.get(8)?,
                        total_storage_bytes: row.get::<_, i64>(9)? as f64,
                    })
                },
            )?)
        })
    }
}

pub(crate) fn insert_stub(
    conn: &Connection,
    pdf: &StoredPdf,
    filename: &str,
    title: &str,
) -> Result<String> {
    let id = Uuid::new_v4().to_string();
    let size = i64::try_from(pdf.file_size)
        .map_err(|_| PaperError::Validation("PDF is too large for the library".into()))?;
    conn.execute(
        "INSERT INTO papers (id, file_hash, file_size, original_filename, title, added_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![id, pdf.file_hash, size, filename, title, now()],
    )?;
    insert_metadata_row(conn, &id, title, "", "")?;
    Ok(id)
}

pub(crate) fn paper_by_hash(conn: &Connection, hash: &str) -> Result<Option<PaperSummary>> {
    Ok(conn
        .query_row(
            &format!("SELECT {SUMMARY_COLUMNS} FROM papers p WHERE p.file_hash = ?1"),
            [hash],
            summary_from_row,
        )
        .optional()?)
}

pub(crate) fn paper_summary(conn: &Connection, id: &str) -> Result<PaperSummary> {
    conn.query_row(
        &format!("SELECT {SUMMARY_COLUMNS} FROM papers p WHERE p.id = ?1"),
        [id],
        summary_from_row,
    )
    .optional()?
    .ok_or_else(|| not_found("Paper", id))
}

pub(crate) fn active_paper(conn: &Connection, id: &str) -> Result<PaperDetail> {
    let paper = paper_detail(conn, id)?;
    if paper.deleted_at.is_some() {
        return Err(not_found("Active paper", id));
    }
    Ok(paper)
}

pub(crate) fn require_active_paper(conn: &Connection, id: &str) -> Result<()> {
    conn.query_row(
        "SELECT 1 FROM papers WHERE id = ?1 AND deleted_at IS NULL",
        [id],
        |_| Ok(()),
    )
    .optional()?
    .ok_or_else(|| not_found("Active paper", id))
}

pub(crate) fn paper_detail(conn: &Connection, id: &str) -> Result<PaperDetail> {
    let (summary, abstract_text, url) = conn
        .query_row(
            &format!("SELECT {SUMMARY_COLUMNS} FROM papers p WHERE p.id = ?1"),
            [id],
            |row| {
                Ok((
                    summary_from_row(row)?,
                    row.get("abstract_text")?,
                    row.get("url")?,
                ))
            },
        )
        .optional()?
        .ok_or_else(|| not_found("Paper", id))?;
    Ok(PaperDetail {
        id: summary.id,
        file_hash: summary.file_hash,
        file_size: summary.file_size,
        original_filename: summary.original_filename,
        title: summary.title,
        authors: summary.authors,
        venue: summary.venue,
        year: summary.year,
        doi: summary.doi,
        arxiv_id: summary.arxiv_id,
        page_count: summary.page_count,
        read_status: summary.read_status,
        last_read_page: summary.last_read_page,
        last_read_scroll: summary.last_read_scroll,
        starred: summary.starred,
        metadata_status: summary.metadata_status,
        fulltext_status: summary.fulltext_status,
        folder_ids: summary.folder_ids,
        tag_ids: summary.tag_ids,
        added_at: summary.added_at,
        updated_at: summary.updated_at,
        deleted_at: summary.deleted_at,
        abstract_text,
        url,
        folders: paper_folders(conn, id)?,
        tags: paper_tags(conn, id)?,
    })
}

fn summary_from_row(row: &Row<'_>) -> rusqlite::Result<PaperSummary> {
    Ok(PaperSummary {
        id: row.get("id")?,
        file_hash: row.get("file_hash")?,
        file_size: row.get::<_, i64>("file_size")? as f64,
        original_filename: row.get("original_filename")?,
        title: row.get("title")?,
        authors: json_column(row, "authors_json")?,
        venue: row.get("venue")?,
        year: row.get("year")?,
        doi: row.get("doi")?,
        arxiv_id: row.get("arxiv_id")?,
        page_count: row.get("page_count")?,
        read_status: enum_column(row, "read_status")?,
        last_read_page: row.get("last_read_page")?,
        last_read_scroll: row.get("last_read_scroll")?,
        starred: row.get("starred")?,
        metadata_status: enum_column(row, "metadata_status")?,
        fulltext_status: enum_column(row, "fulltext_status")?,
        folder_ids: json_column(row, "folder_ids")?,
        tag_ids: json_column(row, "tag_ids")?,
        added_at: row.get::<_, i64>("added_at")? as f64,
        updated_at: row.get::<_, i64>("updated_at")? as f64,
        deleted_at: row.get::<_, Option<i64>>("deleted_at")?.map(|ts| ts as f64),
    })
}

fn enum_column<T: DeserializeOwned>(row: &Row<'_>, column: &str) -> rusqlite::Result<T> {
    let name: String = row.get(column)?;
    T::deserialize(StrDeserializer::<serde::de::value::Error>::new(&name)).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            row.as_ref().column_index(column).unwrap_or_default(),
            rusqlite::types::Type::Text,
            Box::new(error),
        )
    })
}

pub(crate) fn apply_metadata_patch(
    conn: &Connection,
    paper: PaperDetail,
    patch: &PaperMetadataPatch,
    status: Option<MetadataStatus>,
) -> Result<()> {
    let bibliography_changed = patch.has_bibliography();
    if !bibliography_changed
        && patch.starred.is_none()
        && patch.read_status.is_none()
        && status.is_none()
    {
        return Ok(());
    }
    let title = match patch.title.as_deref() {
        Some(title) => nonempty_name(title, "Paper title")?,
        None => &paper.title,
    };
    let authors = patch.authors.as_ref().unwrap_or(&paper.authors);
    if authors.iter().any(|author| author.name.trim().is_empty()) {
        return Err(PaperError::Validation(
            "Author names cannot be empty".into(),
        ));
    }
    let status = match status.unwrap_or(paper.metadata_status) {
        MetadataStatus::Pending => "pending",
        MetadataStatus::Enriched => "enriched",
        MetadataStatus::Manual => "manual",
        MetadataStatus::Failed => "failed",
    };
    conn.execute(
        "UPDATE papers SET title = ?2, authors_json = ?3, abstract_text = ?4, venue = ?5,
            year = ?6, doi = ?7, arxiv_id = ?8, url = ?9, starred = ?10, read_status = ?11,
            metadata_status = ?12, updated_at = ?13
         WHERE id = ?1",
        params![
            paper.id,
            title,
            serde_json::to_string(authors)?,
            patch.abstract_text.as_ref().unwrap_or(&paper.abstract_text),
            patch.venue.as_ref().unwrap_or(&paper.venue),
            patch.year.unwrap_or(paper.year),
            patch.doi.as_ref().unwrap_or(&paper.doi),
            patch.arxiv_id.as_ref().unwrap_or(&paper.arxiv_id),
            patch.url.as_ref().unwrap_or(&paper.url),
            patch.starred.unwrap_or(paper.starred),
            patch.read_status.unwrap_or(paper.read_status).as_str(),
            status,
            now(),
        ],
    )?;
    if bibliography_changed {
        index_paper_metadata(conn, &paper.id)?;
    }
    Ok(())
}

pub(crate) fn store_page_texts(
    conn: &Connection,
    id: &str,
    page_count: u32,
    pages: &[(u32, String)],
) -> Result<()> {
    if page_count == 0
        || pages
            .iter()
            .any(|(page, _)| !(1..=page_count).contains(page))
    {
        return Err(PaperError::InvalidPdf(
            "Invalid page count or numbering".into(),
        ));
    }
    index_paper_pages(conn, id, pages)?;
    conn.execute(
        "UPDATE papers SET page_count = ?2, fulltext_status = 'indexed', updated_at = ?3,
            last_read_scroll = CASE WHEN last_read_page > ?2 THEN 0.0 ELSE last_read_scroll END,
            last_read_page = MIN(last_read_page, ?2)
         WHERE id = ?1",
        params![id, page_count, now()],
    )?;
    Ok(())
}

pub(crate) fn mark_indexing_failed(conn: &Connection, id: &str) -> Result<()> {
    conn.execute(
        "UPDATE papers SET fulltext_status = 'failed', updated_at = ?2
         WHERE id = ?1 AND deleted_at IS NULL AND fulltext_status = 'pending'",
        params![id, now()],
    )?;
    Ok(())
}

pub(crate) fn mark_enrichment_failed(conn: &Connection, id: &str) -> Result<()> {
    conn.execute(
        "UPDATE papers SET metadata_status = 'failed', updated_at = ?2
         WHERE id = ?1 AND deleted_at IS NULL AND metadata_status = 'pending'",
        params![id, now()],
    )?;
    Ok(())
}
