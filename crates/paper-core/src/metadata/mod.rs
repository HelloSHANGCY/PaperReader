mod arxiv;
mod bibtex;
mod crossref;

use std::{future::Future, pin::Pin, time::Duration};

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{Author, MetadataIdentifier, PaperMetadataPatch, Result};

pub use arxiv::parse_arxiv_atom;
pub use bibtex::generate_bibtex;
pub use crossref::parse_crossref_response;

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedMetadata {
    pub title: Option<String>,
    pub authors: Vec<Author>,
    pub abstract_text: Option<String>,
    pub venue: Option<String>,
    pub year: Option<i32>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub url: Option<String>,
}

impl ExtractedMetadata {
    pub(crate) fn into_patch(self) -> PaperMetadataPatch {
        PaperMetadataPatch {
            title: self.title,
            authors: (!self.authors.is_empty()).then_some(self.authors),
            abstract_text: self.abstract_text.map(Some),
            venue: self.venue.map(Some),
            year: self.year.map(Some),
            doi: self.doi.map(Some),
            arxiv_id: self.arxiv_id.map(Some),
            url: self.url.map(Some),
            ..PaperMetadataPatch::default()
        }
    }
}

pub type MetadataFuture<'a> = Pin<Box<dyn Future<Output = Result<ExtractedMetadata>> + Send + 'a>>;

pub trait MetadataProvider: Send + Sync {
    fn fetch<'a>(&'a self, identifier: &'a MetadataIdentifier) -> MetadataFuture<'a>;
}

#[derive(Debug, Clone)]
pub struct DefaultMetadataProvider {
    client: reqwest::Client,
}

impl DefaultMetadataProvider {
    pub fn new() -> Result<Self> {
        let client = reqwest::Client::builder()
            .user_agent("PaperReader/0.1.0 (mailto:dev@paperreader.local)")
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(30))
            .build()?;
        Ok(Self { client })
    }
}

impl MetadataProvider for DefaultMetadataProvider {
    fn fetch<'a>(&'a self, identifier: &'a MetadataIdentifier) -> MetadataFuture<'a> {
        Box::pin(async move {
            match identifier {
                MetadataIdentifier::Doi(doi) => crossref::fetch(&self.client, doi).await,
                MetadataIdentifier::Arxiv(id) => arxiv::fetch(&self.client, id).await,
            }
        })
    }
}

fn cleaned(text: &str) -> Option<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then_some(text)
}
