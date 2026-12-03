mod extract;

use std::path::Path;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::Result;

pub(crate) use extract::{canonical_arxiv_id, canonical_doi};
pub use extract::{detect_arxiv_id, detect_doi};

pub trait PdfExtractor: Send + Sync {
    fn extract(&self, path: &Path) -> Result<ExtractedPdf>;
}

#[derive(Debug, Clone, Copy, Default)]
pub struct DefaultPdfExtractor;

impl PdfExtractor for DefaultPdfExtractor {
    fn extract(&self, path: &Path) -> Result<ExtractedPdf> {
        extract::extract_pdf(path)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedPage {
    pub page_num: u32,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedPdf {
    pub page_count: u32,
    pub info_title: Option<String>,
    pub info_authors: Vec<String>,
    pub pages: Vec<ExtractedPage>,
    pub detected_doi: Option<String>,
    pub detected_arxiv_id: Option<String>,
}
