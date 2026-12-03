mod common;

use std::{
    fs,
    sync::{Arc, Barrier},
    thread,
};

use paper_core::{
    storage::{compute_sha256_and_size, sanitize_export_filename},
    Author, FulltextStatus, ImportStatus, LibraryService, MetadataStatus, PaperError,
    PaperListQuery, PaperMetadataPatch, PaperSortBy, ReadStatus, SearchHitType, SearchQuery,
    SearchScope, SortOrder,
};
use sha2::{Digest, Sha256};
use tempfile::tempdir;

use common::write_pdf;

fn query(text: &str, scope: SearchScope) -> SearchQuery {
    SearchQuery {
        query: text.into(),
        scope,
        folder_id: None,
        tag_id: None,
        limit: None,
    }
}

#[test]
fn imports_by_content_and_preserves_trash_until_permanent_delete() {
    let temp = tempdir().unwrap();
    let root = temp.path().join("library");
    let service = LibraryService::open(root.clone()).unwrap();
    let first = temp.path().join("Initial title.pdf");
    let alias = temp.path().join("Copy.pdf");
    let broken = temp.path().join("not.pdf");
    write_pdf(&first, "PDF info title", &["Real PDF content"]);
    fs::copy(&first, &alias).unwrap();
    fs::write(&broken, "not a PDF").unwrap();
    let folder = service
        .create_folder("Duplicate destination", None)
        .unwrap();

    let batch = service.import_pdfs(&[first.clone(), broken], None);
    assert_eq!((batch.imported, batch.duplicates, batch.failed), (1, 0, 1));
    assert_eq!(batch.items[0].status, ImportStatus::Imported);
    assert_eq!(batch.items[1].status, ImportStatus::Failed);
    assert!(batch.items[1]
        .error
        .as_ref()
        .unwrap()
        .contains("PDF header"));
    let paper = batch.items[0].paper.as_ref().unwrap();
    let source = fs::read(&first).unwrap();
    let hash = hex::encode(Sha256::digest(&source));
    let (computed, size) = compute_sha256_and_size(&first).unwrap();
    assert_eq!(hash, computed);
    assert_eq!(paper.file_hash, hash);
    assert_eq!(paper.file_size, size as f64);
    assert_eq!(paper.title, "Initial title");
    assert_eq!(paper.fulltext_status, FulltextStatus::Pending);
    assert!(root.join("library.db").is_file());
    assert!(root.join("storage/thumbnails").is_dir());
    let blob = root
        .join("storage/pdfs")
        .join(&hash[..2])
        .join(format!("{hash}.pdf"));
    assert_eq!(service.resolve_pdf_path(&paper.id).unwrap(), blob);
    assert_eq!(fs::read(&blob).unwrap(), source);
    assert_eq!(
        service
            .search(&query("initial", SearchScope::Metadata))
            .unwrap()
            .hits
            .len(),
        1
    );

    let duplicate = service.import_pdfs(std::slice::from_ref(&alias), Some(&folder.id));
    assert_eq!(duplicate.duplicates, 1);
    let duplicate_paper = duplicate.items[0].paper.as_ref().unwrap();
    assert_eq!(duplicate_paper.id, paper.id);
    assert_eq!(duplicate_paper.folder_ids, [folder.id]);
    assert_eq!(
        service.find_paper_by_hash(&hash).unwrap().unwrap().id,
        paper.id
    );

    service.soft_delete_paper(&paper.id).unwrap();
    assert!(blob.is_file());
    assert_eq!(
        service
            .list_papers(&PaperListQuery::default())
            .unwrap()
            .total,
        0
    );
    let trash = service
        .list_papers(&PaperListQuery {
            only_deleted: true,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(trash.total, 1);
    assert!(trash.items[0].deleted_at.is_some());
    let stats = service.library_stats().unwrap();
    assert_eq!((stats.total_papers, stats.trash_papers), (0, 1));
    assert_eq!(stats.total_storage_bytes, size as f64);
    assert!(service
        .search(&query("initial", SearchScope::All))
        .unwrap()
        .hits
        .is_empty());
    assert_eq!(service.import_pdfs(&[alias], None).duplicates, 1);
    assert!(service.get_paper(&paper.id).unwrap().deleted_at.is_some());

    drop(service);
    let service = LibraryService::open(root).unwrap();
    service.restore_paper(&paper.id).unwrap();
    assert!(service.get_paper(&paper.id).unwrap().deleted_at.is_none());
    assert_eq!(
        service
            .search(&query("initial", SearchScope::All))
            .unwrap()
            .hits
            .len(),
        1
    );
    service.soft_delete_paper(&paper.id).unwrap();
    service.permanently_delete_paper(&paper.id).unwrap();
    assert!(!blob.exists());
    assert!(first.is_file());
    assert!(service.find_paper_by_hash(&hash).unwrap().is_none());
    assert!(matches!(
        service.get_paper(&paper.id),
        Err(PaperError::NotFound(_))
    ));
    assert!(service
        .search(&query("initial", SearchScope::All))
        .unwrap()
        .hits
        .is_empty());
}

#[test]
fn folder_hierarchy_tag_counts_and_relationship_changes_are_atomic() {
    let temp = tempdir().unwrap();
    let service = LibraryService::open(temp.path().join("library")).unwrap();
    let path = temp.path().join("Paper.pdf");
    write_pdf(&path, "Paper", &["Page one"]);
    let root = service.create_folder("Root", None).unwrap();
    let branch = service.create_folder("Branch", Some(&root.id)).unwrap();
    let leaf = service.create_folder("Leaf", Some(&branch.id)).unwrap();
    let other = service.create_folder("Other", None).unwrap();
    assert!(matches!(
        service.move_folder(&root.id, Some(&leaf.id)),
        Err(PaperError::Validation(_))
    ));
    assert!(service.move_folder(&leaf.id, Some(&leaf.id)).is_err());
    assert_eq!(
        service.rename_folder(&leaf.id, "Renamed").unwrap().name,
        "Renamed"
    );
    let orphaned = service.import_pdfs(std::slice::from_ref(&path), Some("missing folder"));
    assert_eq!(orphaned.failed, 1);
    assert_eq!(service.library_stats().unwrap().total_papers, 0);
    let hash = compute_sha256_and_size(&path).unwrap().0;
    assert!(!temp
        .path()
        .join("library/storage/pdfs")
        .join(&hash[..2])
        .join(format!("{hash}.pdf"))
        .exists());

    let paper = service
        .import_pdfs(&[path], Some(&leaf.id))
        .items
        .remove(0)
        .paper
        .unwrap();
    let folder_tree = service.list_folders().unwrap();
    assert_eq!(folder_tree[0].paper_count, 0);
    assert_eq!(folder_tree[0].children[0].children[0].paper_count, 1);
    assert_eq!(folder_tree[0].children[0].children[0].name, "Renamed");
    assert_eq!(
        service
            .move_folder(&branch.id, Some(&other.id))
            .unwrap()
            .parent_id
            .as_deref(),
        Some(other.id.as_str())
    );

    let tag = service.create_tag("Métadonnées", None).unwrap();
    let spare = service.create_tag("Spare", None).unwrap();
    assert!(matches!(
        service.create_tag("MÉTADONNÉES", None),
        Err(PaperError::Validation(_))
    ));
    assert!(service
        .update_tag(&spare.id, Some("métadonnées"), None)
        .is_err());
    let tag = service
        .update_tag(&tag.id, Some("Indexed"), Some("#abcdef"))
        .unwrap();
    assert_eq!(
        (tag.name.as_str(), tag.color.as_str()),
        ("Indexed", "#abcdef")
    );
    service
        .set_paper_tags(&paper.id, &[tag.id.clone(), tag.id.clone()])
        .unwrap();
    assert!(service
        .set_paper_tags(&paper.id, &[spare.id, "missing tag".into()])
        .is_err());
    let detail = service.get_paper(&paper.id).unwrap();
    assert_eq!(detail.tags[0].paper_count, 1);
    assert_eq!(detail.folders[0].id, leaf.id);
    assert_eq!(detail.tag_ids, std::slice::from_ref(&tag.id));

    service
        .assign_paper_to_folders(&paper.id, std::slice::from_ref(&root.id))
        .unwrap();
    assert_eq!(service.get_paper(&paper.id).unwrap().folder_ids.len(), 2);
    service
        .set_paper_folders(&paper.id, std::slice::from_ref(&leaf.id))
        .unwrap();
    service.soft_delete_paper(&paper.id).unwrap();
    assert_eq!(
        service.list_folders().unwrap()[1].children[0].children[0].paper_count,
        0
    );
    assert!(service
        .list_tags()
        .unwrap()
        .iter()
        .all(|tag| tag.paper_count == 0));
    service.restore_paper(&paper.id).unwrap();
    service.delete_folder(&branch.id).unwrap();
    service.delete_tag(&tag.id).unwrap();
    assert!(service.list_folders().unwrap()[1].children.is_empty());
    let detail = service.get_paper(&paper.id).unwrap();
    assert!(detail.folder_ids.is_empty());
    assert!(detail.tag_ids.is_empty());
    assert_eq!(service.list_tags().unwrap().len(), 1);
    assert!(service.create_folder("Unsafe", Some(&leaf.id)).is_err());
}

#[test]
fn indexes_real_pages_and_searches_english_cjk_and_literal_punctuation() {
    let temp = tempdir().unwrap();
    let service = LibraryService::open(temp.path().join("library")).unwrap();
    let path = temp.path().join("Filename.pdf");
    write_pdf(
        &path,
        "中文检索系统 A Methods Paper",
        &[
            "Neural networks build models. DOI: 10.1145/1234.5678; arXiv:2301.12345(v2).",
            "",
            "Networks learn neural features in C++ with foo:bar and <script>.",
        ],
    );
    let folder = service.create_folder("Focus", None).unwrap();
    let other = service.create_folder("Other", None).unwrap();
    let tag = service.create_tag("Methods", None).unwrap();
    let stub = service
        .import_pdfs(&[path], Some(&folder.id))
        .items
        .remove(0)
        .paper
        .unwrap();
    service
        .set_paper_tags(&stub.id, std::slice::from_ref(&tag.id))
        .unwrap();
    let paper = service.process_paper_indexing(&stub.id).unwrap();
    assert_eq!(paper.page_count, 3);
    assert_eq!(paper.fulltext_status, FulltextStatus::Indexed);
    assert_eq!(paper.title, "中文检索系统 A Methods Paper");
    assert_eq!(paper.authors[1].name, "李明");
    assert_eq!(paper.doi.as_deref(), Some("10.1145/1234.5678"));
    assert_eq!(paper.arxiv_id.as_deref(), Some("2301.12345v2"));

    let query_phrase = query("\"neural networks\"", SearchScope::Fulltext);
    let phrase = service.search(&query_phrase).unwrap();
    assert_eq!(phrase.hits.len(), 1);
    assert_eq!(phrase.hits[0].hit_type, SearchHitType::Page);
    assert_eq!(phrase.hits[0].page_num, 1);
    assert!(phrase.hits[0]
        .snippet
        .contains("<mark>Neural networks</mark>"));
    let pages = service
        .search(&query("networks neural", SearchScope::Fulltext))
        .unwrap();
    assert_eq!(pages.hits.len(), 2);
    for (keyword, page) in [
        ("10.1145/1234.5678", 1),
        ("C++", 3),
        ("foo:bar", 3),
        ("AND OR ^ \"", 0),
    ] {
        let hits = service
            .search(&query(keyword, SearchScope::Fulltext))
            .unwrap()
            .hits;
        if page == 0 {
            assert!(hits.is_empty());
        } else {
            assert_eq!(hits.len(), 1, "{keyword}");
            assert_eq!(hits[0].page_num, page);
            assert!(hits[0].snippet.contains("<mark>"));
            assert!(!hits[0].snippet.contains("<script>"));
        }
    }

    let mut scoped = query("检索", SearchScope::Metadata);
    scoped.folder_id = Some(folder.id);
    scoped.tag_id = Some(tag.id);
    let hit = service.search(&scoped).unwrap().hits.remove(0);
    assert_eq!(hit.hit_type, SearchHitType::Metadata);
    assert_eq!(hit.page_num, 0);
    assert!(hit.snippet.contains("<mark>检 索</mark>"));
    assert!(service
        .search(&query("索检", SearchScope::Metadata))
        .unwrap()
        .hits
        .is_empty());
    scoped.folder_id = Some(other.id);
    assert!(service.search(&scoped).unwrap().hits.is_empty());
    scoped.folder_id = None;
    scoped.tag_id = Some("unknown tag".into());
    assert!(service.search(&scoped).unwrap().hits.is_empty());

    service.process_paper_indexing(&stub.id).unwrap();
    assert_eq!(service.search(&query_phrase).unwrap().hits.len(), 1);
    service.soft_delete_paper(&stub.id).unwrap();
    assert!(service.search(&query_phrase).unwrap().hits.is_empty());
    service.restore_paper(&stub.id).unwrap();
    assert_eq!(service.search(&query_phrase).unwrap().hits[0].page_num, 1);
}

#[test]
fn list_pagination_filters_and_progress_use_database_values() {
    let temp = tempdir().unwrap();
    let service = LibraryService::open(temp.path().join("library")).unwrap();
    let first = temp.path().join("Z.pdf");
    let second = temp.path().join("A.pdf");
    write_pdf(&first, "Z", &["Page"]);
    write_pdf(&second, "A", &["One", "Two"]);
    let folder = service.create_folder("Folder", None).unwrap();
    let tag = service.create_tag("Tag", None).unwrap();
    let papers = service
        .import_pdfs(&[first, second], Some(&folder.id))
        .items;
    let id = &papers[1].paper.as_ref().unwrap().id;
    service
        .set_paper_tags(id, std::slice::from_ref(&tag.id))
        .unwrap();
    let patch =
        serde_json::from_str::<PaperMetadataPatch>(r#"{"starred":true,"readStatus":"reading"}"#)
            .unwrap();
    let updated = service.patch_paper_metadata(id, &patch).unwrap();
    assert_eq!(updated.metadata_status, MetadataStatus::Pending);
    let filtered = PaperListQuery {
        folder_id: Some(folder.id),
        tag_id: Some(tag.id),
        starred_only: true,
        read_status: Some(ReadStatus::Reading),
        limit: Some(0),
        ..PaperListQuery::default()
    };
    let response = service.list_papers(&filtered).unwrap();
    assert_eq!(response.total, 1);
    assert!(response.items.is_empty());
    let sorted = PaperListQuery {
        sort_by: PaperSortBy::Title,
        sort_order: SortOrder::Asc,
        limit: Some(1),
        offset: Some(1),
        ..PaperListQuery::default()
    };
    let response = service.list_papers(&sorted).unwrap();
    assert_eq!(response.total, 2);
    assert_eq!(response.items[0].title, "Z");

    assert!(service.update_reading_progress(id, 0, 0.1).is_err());
    assert!(service.update_reading_progress(id, 1, f64::NAN).is_err());
    assert!(service.update_reading_progress(id, 1, 1.1).is_err());
    service.update_reading_progress(id, 5, 0.5).unwrap();
    let indexed = service.process_paper_indexing(id).unwrap();
    assert_eq!((indexed.last_read_page, indexed.last_read_scroll), (2, 0.0));
    assert!(service.update_reading_progress(id, 3, 0.2).is_err());
    let updated = service.update_reading_progress(id, 2, 0.75).unwrap();
    assert_eq!(
        (updated.last_read_page, updated.last_read_scroll),
        (2, 0.75)
    );
    let stats = service.library_stats().unwrap();
    assert_eq!(
        (
            stats.reading_papers,
            stats.unread_papers,
            stats.starred_papers,
            stats.indexed_papers
        ),
        (1, 1, 1, 1)
    );
}

#[test]
fn failed_extraction_keeps_stub_and_reopen_retries_blob_cleanup() {
    let temp = tempdir().unwrap();
    let root = temp.path().join("library");
    let source = temp.path().join("Truncated.pdf");
    fs::write(&source, "%PDF-1.5\ntruncated").unwrap();
    let service = LibraryService::open(root.clone()).unwrap();
    let paper = service
        .import_pdfs(&[source], None)
        .items
        .remove(0)
        .paper
        .unwrap();
    assert!(matches!(
        service.process_paper_indexing(&paper.id),
        Err(PaperError::InvalidPdf(_))
    ));
    assert_eq!(
        service.get_paper(&paper.id).unwrap().fulltext_status,
        FulltextStatus::Failed
    );

    let blob = service.resolve_pdf_path(&paper.id).unwrap();
    fs::remove_file(&blob).unwrap();
    fs::create_dir(&blob).unwrap();
    assert!(matches!(
        service.permanently_delete_paper(&paper.id),
        Err(PaperError::Io(_))
    ));
    assert!(matches!(
        service.get_paper(&paper.id),
        Err(PaperError::NotFound(_))
    ));
    assert!(matches!(
        service.permanently_delete_paper(&paper.id),
        Err(PaperError::Io(_))
    ));
    drop(service);

    fs::remove_dir(&blob).unwrap();
    fs::write(&blob, "leftover blob").unwrap();
    LibraryService::open(root).unwrap();
    assert!(!blob.exists());
}

#[test]
fn concurrent_imports_across_connections_deduplicate() {
    let temp = tempdir().unwrap();
    let source = temp.path().join("Concurrent.pdf");
    let root = temp.path().join("library");
    write_pdf(&source, "Concurrent", &["Real PDF"]);
    let first = LibraryService::open(root.clone()).unwrap();
    let second = LibraryService::open(root).unwrap();
    let barrier = Arc::new(Barrier::new(2));
    thread::scope(|scope| {
        let left = scope.spawn(|| {
            barrier.wait();
            first.import_pdfs(std::slice::from_ref(&source), None)
        });
        let right = scope.spawn(|| {
            barrier.wait();
            second.import_pdfs(std::slice::from_ref(&source), None)
        });
        let left = left.join().unwrap();
        let right = right.join().unwrap();
        assert_eq!(left.imported + right.imported, 1);
        assert_eq!(left.duplicates + right.duplicates, 1);
        assert_eq!(
            left.items[0].paper.as_ref().unwrap().id,
            right.items[0].paper.as_ref().unwrap().id
        );
    });
    assert_eq!(first.library_stats().unwrap().total_papers, 1);
}

#[test]
fn export_filename_handles_windows_characters_and_utf8_boundaries() {
    let authors = [Author {
        name: "Doe, Jane".into(),
        orcid: None,
    }];
    let filename = sanitize_export_filename(Some(2024), &authors, "A:B / Q? ... ");
    assert_eq!(filename, "2024 - Doe - A_B _ Q_.pdf");
    let filename = sanitize_export_filename(None, &[], &"研究".repeat(120));
    assert!(filename.len() <= 204);
    assert!(filename.ends_with(".pdf"));
}
