use std::sync::LazyLock;

use quick_xml::escape::unescape;
use regex::Regex;
use serde::Deserialize;

use super::{cleaned, ExtractedMetadata};
use crate::{pdf::canonical_doi, Author, PaperError, Result};

static JATS_TAGS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?is)</?(?:[\w.-]+:)?([\w.-]+)(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?\s*/?>"#)
        .expect("valid JATS tag regex")
});

pub(super) async fn fetch(client: &reqwest::Client, doi: &str) -> Result<ExtractedMetadata> {
    let doi = canonical_doi(doi).ok_or_else(|| PaperError::Validation("Invalid DOI".into()))?;
    let mut url =
        reqwest::Url::parse("https://api.crossref.org/works").expect("valid Crossref works URL");
    url.path_segments_mut()
        .expect("Crossref URL is hierarchical")
        .push(&doi);
    let response = client
        .get(url)
        .header("Accept", "application/json")
        .send()
        .await?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(PaperError::NotFound(format!("Crossref work {doi}")));
    }
    parse_crossref_response(&response.error_for_status()?.text().await?)
}

#[derive(Deserialize)]
struct Response {
    message: Work,
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
struct Work {
    #[serde(default)]
    title: Vec<String>,
    #[serde(default)]
    author: Vec<CrossrefAuthor>,
    #[serde(default)]
    container_title: Vec<String>,
    short_container_title: Option<Vec<String>>,
    #[serde(rename = "abstract")]
    abstract_text: Option<String>,
    published: Option<Date>,
    published_print: Option<Date>,
    published_online: Option<Date>,
    issued: Option<Date>,
    #[serde(rename = "DOI")]
    doi: Option<String>,
    #[serde(rename = "URL")]
    url: Option<String>,
}

#[derive(Deserialize)]
struct CrossrefAuthor {
    given: Option<String>,
    family: Option<String>,
    name: Option<String>,
    #[serde(rename = "ORCID")]
    orcid: Option<String>,
}

#[derive(Deserialize)]
struct Date {
    #[serde(rename = "date-parts")]
    parts: Vec<Vec<i32>>,
}

pub fn parse_crossref_response(json: &str) -> Result<ExtractedMetadata> {
    let work = serde_json::from_str::<Response>(json)?.message;
    let authors = work
        .author
        .into_iter()
        .filter_map(|author| {
            let name = author.name.as_deref().and_then(cleaned).or_else(|| {
                cleaned(&format!(
                    "{} {}",
                    author.given.as_deref().unwrap_or_default(),
                    author.family.as_deref().unwrap_or_default()
                ))
            })?;
            Some(Author {
                name,
                orcid: author.orcid.as_deref().and_then(cleaned),
            })
        })
        .collect::<Vec<_>>();
    let year = [
        work.published,
        work.published_print,
        work.published_online,
        work.issued,
    ]
    .into_iter()
    .flatten()
    .find_map(|date| date.parts.first()?.first().copied());
    let title = work.title.iter().find_map(|title| cleaned(title));
    let doi = work.doi.as_deref().and_then(cleaned);
    if title.is_none() && doi.is_none() {
        return Err(PaperError::Serialization(
            "Crossref response has no work title or DOI".into(),
        ));
    }
    let venue = work
        .container_title
        .iter()
        .chain(work.short_container_title.iter().flatten())
        .find_map(|title| cleaned(title));
    Ok(ExtractedMetadata {
        title,
        authors,
        abstract_text: work.abstract_text.as_deref().and_then(strip_jats),
        venue,
        year,
        doi,
        arxiv_id: None,
        url: work.url.as_deref().and_then(cleaned),
    })
}

fn strip_jats(text: &str) -> Option<String> {
    let plain = JATS_TAGS.replace_all(text, |captures: &regex::Captures<'_>| {
        match &captures[1].to_ascii_lowercase()[..] {
            "p" | "br" | "sec" | "title" | "list-item" | "abstract" => " ",
            _ => "",
        }
    });
    let unescaped = unescape(&plain).unwrap_or_else(|_| std::borrow::Cow::Borrowed(&plain));
    cleaned(&unescaped)
}
