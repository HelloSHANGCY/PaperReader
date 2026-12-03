//! PaperReader's platform-independent library, managed storage, and search engine.

pub mod db;
pub mod error;
pub mod metadata;
pub mod models;
pub mod pdf;
pub mod service;
pub mod storage;

pub use error::{ApiError, PaperError, Result};
pub use metadata::{
    generate_bibtex, DefaultMetadataProvider, ExtractedMetadata, MetadataFuture, MetadataProvider,
};
pub use models::*;
pub use pdf::{DefaultPdfExtractor, ExtractedPage, ExtractedPdf, PdfExtractor};
pub use service::LibraryService;
pub use storage::{ManagedStorage, StoredPdf};
