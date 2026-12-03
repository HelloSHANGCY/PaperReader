mod common;

use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};

use paper_core::{
    db::search::normalize_cjk_for_fts,
    generate_bibtex,
    metadata::{parse_arxiv_atom, parse_crossref_response},
    pdf::{detect_arxiv_id, detect_doi},
    Author, DefaultPdfExtractor, ExtractedMetadata, LibraryService, MetadataFuture,
    MetadataIdentifier, MetadataProvider, MetadataStatus, PaperError, PaperMetadataPatch,
    ReadStatus, SearchQuery, SearchScope,
};
use serde_json::{json, Value};
use tempfile::tempdir;
use tokio::sync::Notify;

use common::write_pdf;

#[test]
fn identifier_detectors_validate_context_and_keep_meaningful_punctuation() {
    assert_eq!(
        detect_doi("See (https://doi.org/10.1002/(SICI)ABC;1).").as_deref(),
        Some("10.1002/(SICI)ABC;1")
    );
    assert_eq!(
        detect_doi("DOI: 10.1145/1234.5678];").as_deref(),
        Some("10.1145/1234.5678")
    );
    assert_eq!(
        detect_doi("(10.1000/foo(bar)), and another DOI.").as_deref(),
        Some("10.1000/foo(bar)")
    );
    assert_eq!(detect_doi("110.1234/x and 10.123/x"), None);
    assert_eq!(detect_doi("10.1234/."), None);
    assert_eq!(
        detect_arxiv_id("arXiv:2301.12345(v2).").as_deref(),
        Some("2301.12345v2")
    );
    assert_eq!(
        detect_arxiv_id("ARXIV: 2301.1234").as_deref(),
        Some("2301.1234")
    );
    assert_eq!(
        detect_arxiv_id("arXiv\n2301.12345").as_deref(),
        Some("2301.12345")
    );
    assert_eq!(
        detect_arxiv_id("arXiv preprint [2301.12345]").as_deref(),
        Some("2301.12345")
    );
    assert_eq!(
        detect_arxiv_id("https://arxiv.org/pdf/2301.12345v3.pdf").as_deref(),
        Some("2301.12345v3")
    );
    assert_eq!(
        detect_arxiv_id("legacy (cs/0601001), see also text").as_deref(),
        Some("cs/0601001")
    );
    assert_eq!(
        detect_arxiv_id("arxiv: math.GT/0309136v1").as_deref(),
        Some("math.GT/0309136v1")
    );
    for invalid in [
        "123.45",
        "2301.12345",
        "arXiv:2313.12345",
        "arXiv:2301.123456",
        "arXiv:2301.12345v0",
        "report/2301001",
    ] {
        assert_eq!(detect_arxiv_id(invalid), None, "{invalid}");
    }
}

#[test]
fn normalizes_cjk_ideographs_and_punctuation_without_splitting_ascii() {
    assert_eq!(
        normalize_cjk_for_fts("  PDF-2中文，測試。𠀀Ａ！   10.1145/1234.5678\t"),
        "PDF-2 中 文 測 試 𠀀 Ａ 10.1145/1234.5678",
    );
}

#[test]
fn parses_crossref_offline_with_jats_authors_and_date_fallback() {
    let metadata = parse_crossref_response(r#"{
        "message": {
            "title": ["", "  Graph Learning  "],
            "author": [
                {"given":"Ana","family":"López","ORCID":"https://orcid.org/0000-0001-2345-6789"},
                {"name":"Research Group"},
                {"given":" "}
            ],
            "container-title": ["Methods Journal"],
            "published": {"date-parts":[[]]},
            "published-print": {"date-parts":[[2024,5,17]]},
            "issued": {"date-parts":[[2022]]},
            "DOI": "10.1000/XYZ",
            "URL": "https://doi.org/10.1000/XYZ",
            "abstract": "<jats:sec><jats:title>Purpose</jats:title><jats:p specific-use=\"a>b\">H<jats:sub>2</jats:sub>O &amp; models.</jats:p><jats:p>Next.</jats:p></jats:sec>"
        }
    }"#).unwrap();
    assert_eq!(metadata.title.as_deref(), Some("Graph Learning"));
    assert_eq!(metadata.authors.len(), 2);
    assert_eq!(metadata.authors[0].name, "Ana López");
    assert_eq!(
        metadata.authors[0].orcid.as_deref(),
        Some("https://orcid.org/0000-0001-2345-6789")
    );
    assert_eq!(metadata.authors[1].name, "Research Group");
    assert_eq!(
        metadata.abstract_text.as_deref(),
        Some("Purpose H2O & models. Next.")
    );
    assert_eq!(metadata.venue.as_deref(), Some("Methods Journal"));
    assert_eq!(metadata.year, Some(2024));
    assert_eq!(metadata.doi.as_deref(), Some("10.1000/XYZ"));
    assert_eq!(metadata.url.as_deref(), Some("https://doi.org/10.1000/XYZ"));
    assert!(metadata.arxiv_id.is_none());
    assert!(matches!(
        parse_crossref_response("not json"),
        Err(PaperError::Serialization(_))
    ));
    assert!(parse_crossref_response(r#"{"message":{}}"#).is_err());
}

#[test]
fn parses_namespaced_arxiv_atom_offline() {
    let metadata = parse_arxiv_atom(r#"
        <atom:feed xmlns:atom="http://www.w3.org/2005/Atom" xmlns:a="http://arxiv.org/schemas/atom">
          <atom:title>This is the feed title</atom:title>
          <atom:entry>
            <atom:id>http://arxiv.org/abs/2301.12345v2</atom:id>
            <atom:title>Deep &amp; Graph
                Models</atom:title>
            <atom:published>2023-01-23T12:00:00Z</atom:published>
            <atom:updated>2025-08-13T01:00:00Z</atom:updated>
            <atom:summary>Some <![CDATA[<new>]]> results &#x4E2D;.</atom:summary>
            <atom:author><atom:name>李 明</atom:name><a:orcid>0000-0001-2345-6789</a:orcid></atom:author>
            <a:doi>10.1000/ABC</a:doi>
            <atom:author><atom:name>Ana López</atom:name></atom:author>
            <a:journal_ref>Methods Journal 42</a:journal_ref>
            <atom:link rel="related" href="https://arxiv.org/pdf/2301.12345v2" />
            <atom:link rel="alternate" href="https://arxiv.org/abs/2301.12345v2?foo=1&amp;bar=2" />
          </atom:entry>
          <atom:entry><atom:title>Different paper</atom:title></atom:entry>
        </atom:feed>
    "#).unwrap();
    assert_eq!(metadata.title.as_deref(), Some("Deep & Graph Models"));
    assert_eq!(
        metadata.abstract_text.as_deref(),
        Some("Some <new> results 中.")
    );
    assert_eq!(metadata.year, Some(2023));
    assert_eq!(metadata.authors[0].name, "李 明");
    assert_eq!(
        metadata.authors[0].orcid.as_deref(),
        Some("0000-0001-2345-6789")
    );
    assert_eq!(metadata.authors[1].name, "Ana López");
    assert_eq!(metadata.arxiv_id.as_deref(), Some("2301.12345v2"));
    assert_eq!(metadata.doi.as_deref(), Some("10.1000/ABC"));
    assert_eq!(metadata.venue.as_deref(), Some("Methods Journal 42"));
    assert_eq!(
        metadata.url.as_deref(),
        Some("https://arxiv.org/abs/2301.12345v2?foo=1&bar=2")
    );
    assert!(matches!(
        parse_arxiv_atom("<feed/>"),
        Err(PaperError::NotFound(_))
    ));
    assert!(matches!(
        parse_arxiv_atom("<feed><entry></feed>"),
        Err(PaperError::Serialization(_))
    ));
    assert!(matches!(
        parse_arxiv_atom("<feed><entry>"),
        Err(PaperError::Serialization(_))
    ));

    let legacy =
        parse_arxiv_atom("<feed><entry><id>http://arxiv.org/abs/cs/0601001v1</id></entry></feed>")
            .unwrap();
    assert_eq!(legacy.arxiv_id.as_deref(), Some("cs/0601001v1"));
    assert_eq!(
        legacy.url.as_deref(),
        Some("http://arxiv.org/abs/cs/0601001v1")
    );
}

fn provider_metadata() -> ExtractedMetadata {
    ExtractedMetadata {
        title: Some("Fetched Title".into()),
        authors: vec![Author {
            name: "Provider Author".into(),
            orcid: None,
        }],
        year: Some(2025),
        doi: Some("10.1000/test".into()),
        ..Default::default()
    }
}

#[derive(Default)]
struct FakeProvider {
    calls: AtomicUsize,
}

impl MetadataProvider for FakeProvider {
    fn fetch<'a>(&'a self, identifier: &'a MetadataIdentifier) -> MetadataFuture<'a> {
        Box::pin(async move {
            self.calls.fetch_add(1, Ordering::SeqCst);
            if identifier == &MetadataIdentifier::Doi("10.1000/test".into()) {
                Ok(provider_metadata())
            } else {
                Err(PaperError::NotFound("test metadata".into()))
            }
        })
    }
}

#[tokio::test]
async fn metadata_patch_distinguishes_missing_and_null_and_force_overrides_manual() {
    let temp = tempdir().unwrap();
    let provider = Arc::new(FakeProvider::default());
    let service = LibraryService::with_components(
        temp.path().join("lib"),
        Arc::new(DefaultPdfExtractor),
        provider.clone(),
    )
    .unwrap();
    let source = temp.path().join("Paper.pdf");
    write_pdf(&source, "PDF Info Title", &["DOI: 10.1000/test"]);
    let id = service
        .import_pdfs(&[source], None)
        .items
        .remove(0)
        .paper
        .unwrap()
        .id;
    let indexed = service.process_paper_indexing(&id).unwrap();
    assert_eq!(indexed.title, "PDF Info Title");
    let enriched = service
        .enrich_paper_metadata(&id, None, false)
        .await
        .unwrap();
    assert_eq!(enriched.metadata_status, MetadataStatus::Enriched);
    assert_eq!(enriched.title, "Fetched Title");
    assert_eq!(enriched.year, Some(2025));
    assert_eq!(
        service.process_paper_indexing(&id).unwrap().title,
        "Fetched Title"
    );

    let patch = serde_json::from_value::<PaperMetadataPatch>(json!({
        "title":"My title", "abstractText":"My abstract", "venue":"My venue", "starred":false,
        "readStatus":"read", "year":null, "authors":[]
    }))
    .unwrap();
    assert_eq!(patch.year, Some(None));
    assert_eq!(patch.doi, None);
    let serialized = serde_json::to_value(&patch).unwrap();
    assert_eq!(serialized.get("year"), Some(&Value::Null));
    assert!(serialized.get("doi").is_none());
    let paper = service.patch_paper_metadata(&id, &patch).unwrap();
    assert_eq!(paper.metadata_status, MetadataStatus::Manual);
    assert_eq!(paper.title, "My title");
    assert_eq!(paper.read_status, ReadStatus::Read);
    assert_eq!(paper.year, None);
    assert!(paper.authors.is_empty());
    assert_eq!(paper.doi.as_deref(), Some("10.1000/test"));

    let paper = service
        .enrich_paper_metadata(&id, None, false)
        .await
        .unwrap();
    assert_eq!(paper.title, "My title");
    assert_eq!(provider.calls.load(Ordering::SeqCst), 1);
    let paper = service.process_paper_indexing(&id).unwrap();
    assert_eq!(paper.title, "My title");
    assert!(paper.authors.is_empty());

    let paper = service
        .enrich_paper_metadata(&id, None, true)
        .await
        .unwrap();
    assert_eq!(provider.calls.load(Ordering::SeqCst), 2);
    assert_eq!(paper.title, "Fetched Title");
    assert_eq!(paper.venue.as_deref(), Some("My venue"));
    assert_eq!(paper.abstract_text.as_deref(), Some("My abstract"));
    assert_eq!(paper.metadata_status, MetadataStatus::Enriched);
    assert_eq!(
        service
            .search(&SearchQuery {
                query: "Fetched".into(),
                scope: SearchScope::Metadata,
                folder_id: None,
                tag_id: None,
                limit: None
            })
            .unwrap()
            .hits[0]
            .paper_id,
        id
    );
}

#[tokio::test]
async fn provider_failure_marks_pending_record_and_manual_edit_during_fetch_wins() {
    struct DelayedProvider {
        called: Notify,
        release: Notify,
    }

    impl MetadataProvider for DelayedProvider {
        fn fetch<'a>(&'a self, _identifier: &'a MetadataIdentifier) -> MetadataFuture<'a> {
            Box::pin(async move {
                self.called.notify_one();
                self.release.notified().await;
                Ok(provider_metadata())
            })
        }
    }

    let temp = tempdir().unwrap();
    let root = temp.path().join("lib");
    let source = temp.path().join("Paper.pdf");
    write_pdf(&source, "Title", &["Content"]);
    let service = LibraryService::with_components(
        root.clone(),
        Arc::new(DefaultPdfExtractor),
        Arc::new(FakeProvider::default()),
    )
    .unwrap();
    let id = service
        .import_pdfs(&[source], None)
        .items
        .remove(0)
        .paper
        .unwrap()
        .id;
    let identifier = MetadataIdentifier::Doi("10.1000/unknown".into());
    assert!(matches!(
        service
            .enrich_paper_metadata(&id, Some(identifier.clone()), false)
            .await,
        Err(PaperError::NotFound(_))
    ));
    assert_eq!(
        service.get_paper(&id).unwrap().metadata_status,
        MetadataStatus::Failed
    );
    drop(service);

    let delayed = Arc::new(DelayedProvider {
        called: Notify::new(),
        release: Notify::new(),
    });
    let service = Arc::new(
        LibraryService::with_components(root, Arc::new(DefaultPdfExtractor), delayed.clone())
            .unwrap(),
    );
    let handle = {
        let service = service.clone();
        let id = id.clone();
        tokio::spawn(async move {
            service
                .enrich_paper_metadata(&id, Some(identifier), false)
                .await
        })
    };
    delayed.called.notified().await;
    service
        .patch_paper_metadata(
            &id,
            &PaperMetadataPatch {
                title: Some("Concurrent edit".into()),
                ..Default::default()
            },
        )
        .unwrap();
    delayed.release.notify_one();
    let paper = handle.await.unwrap().unwrap();
    assert_eq!(paper.title, "Concurrent edit");
    assert_eq!(paper.metadata_status, MetadataStatus::Manual);
}

#[test]
fn bibtex_has_unique_keys_and_survives_latex_special_characters() {
    let temp = tempdir().unwrap();
    let service = LibraryService::open(temp.path().join("lib")).unwrap();
    let source = temp.path().join("Paper.pdf");
    write_pdf(&source, "Title", &["Content"]);
    let id = service
        .import_pdfs(&[source], None)
        .items
        .remove(0)
        .paper
        .unwrap()
        .id;
    let patch: PaperMetadataPatch = serde_json::from_value(json!({
        "title": "Graph & {Data}_set #1 % $ ~ ^ \\",
        "authors": [{"name":"Doe, Jane", "orcid":null},{"name":"Science and Technology Group","orcid":null}],
        "year": 2023, "venue": "Journal & More", "doi": "10.1145/1234.5678",
        "arxivId": "2301.12345v2", "url": "https://example.test/x?arg=1&foo=2"
    })).unwrap();
    let paper = service.patch_paper_metadata(&id, &patch).unwrap();
    let text = generate_bibtex(&[paper.clone(), paper]);
    assert!(text.contains("@article{Doe2023Graph,"));
    assert!(text.contains("@article{Doe2023Graph2,"));
    assert!(text.contains(r"title = {Graph \& \{Data\}\_set \#1 \% \$ \textasciitilde{} \textasciicircum{} \textbackslash{}}"));
    assert!(text.contains("author = {Doe, Jane and Science {and} Technology Group}"));
    assert!(text.contains(r"journal = {Journal \& More}"));
    assert!(text.contains("eprint = {2301.12345v2}"));
    assert!(service
        .export_bibtex(&[id])
        .unwrap()
        .starts_with("@article{Doe2023Graph,"));
}
