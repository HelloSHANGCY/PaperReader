use std::{panic::catch_unwind, path::Path, sync::LazyLock};

use lopdf::{decode_text_string, Document};
use regex::Regex;

use super::{ExtractedPage, ExtractedPdf};
use crate::{PaperError, Result};

static DOI: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"10\.[0-9]{4,9}/[-._;()/:A-Za-z0-9]+").expect("valid DOI regex"));

const MODERN_ARXIV: &str = r"[0-9]{2}(?:0[1-9]|1[0-2])\.[0-9]{4,5}";
// Old identifiers date from July 1991 through March 2007.
const LEGACY_ARXIV: &str = r"[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)?/(?:91(?:0[7-9]|1[0-2])|(?:9[2-9]|0[0-6])(?:0[1-9]|1[0-2])|070[1-3])[0-9]{3}";
const ARXIV_VERSION: &str = r"(?:v[1-9][0-9]*|\s*\(v[1-9][0-9]*\))?";

static ARXIV_CONTEXT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"(?i)\barxiv(?:\.org/(?:abs|pdf)/|\s*:\s*|\s+(?:preprint\s+)?)[(\[]?({MODERN_ARXIV}|{LEGACY_ARXIV})({ARXIV_VERSION})"
    ))
    .expect("valid contextual arXiv regex")
});
static ARXIV_LEGACY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"(?i)\b({LEGACY_ARXIV})({ARXIV_VERSION})"))
        .expect("valid legacy arXiv regex")
});
static ARXIV_BARE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"(?i)^({MODERN_ARXIV}|{LEGACY_ARXIV})({ARXIV_VERSION})$"
    ))
    .expect("valid bare arXiv regex")
});

pub fn detect_doi(text: &str) -> Option<String> {
    DOI.find_iter(text)
        .filter(|found| {
            !text[..found.start()]
                .chars()
                .next_back()
                .is_some_and(|ch| ch.is_ascii_alphanumeric())
        })
        .map(|found| trim_doi_punctuation(found.as_str()))
        .find(|doi| {
            doi.split_once('/')
                .is_some_and(|(_, suffix)| !suffix.is_empty())
        })
        .map(str::to_owned)
}

fn trim_doi_punctuation(mut doi: &str) -> &str {
    let mut extra_closers = doi
        .bytes()
        .filter(|byte| *byte == b')')
        .count()
        .saturating_sub(doi.bytes().filter(|byte| *byte == b'(').count());
    loop {
        doi = doi.trim_end_matches(['.', ',', ';', ']', '}', ':']);
        if extra_closers > 0 && doi.ends_with(')') {
            extra_closers -= 1;
            doi = &doi[..doi.len() - 1];
        } else {
            return doi;
        }
    }
}

pub(crate) fn canonical_doi(input: &str) -> Option<String> {
    let input = input.trim();
    let lower = input.to_ascii_lowercase();
    let suffix = ["https://doi.org/", "http://doi.org/", "doi:"]
        .into_iter()
        .find(|prefix| lower.starts_with(prefix))
        .map_or(input, |prefix| input[prefix.len()..].trim());
    let doi = DOI.find(suffix)?;
    (doi.as_str() == suffix).then(|| suffix.to_owned())
}

pub fn detect_arxiv_id(text: &str) -> Option<String> {
    capture_arxiv(&ARXIV_CONTEXT, text).or_else(|| capture_arxiv(&ARXIV_LEGACY, text))
}

pub(crate) fn canonical_arxiv_id(input: &str) -> Option<String> {
    let input = input.trim();
    capture_arxiv(&ARXIV_BARE, input).or_else(|| capture_arxiv(&ARXIV_CONTEXT, input))
}

fn capture_arxiv(regex: &Regex, text: &str) -> Option<String> {
    for captures in regex.captures_iter(text) {
        let base = captures.get(1)?;
        let version = captures.get(2)?;
        let following = text[version.end()..].chars().next();
        if following.is_some_and(|ch| ch.is_ascii_alphanumeric() || ch == '_') {
            continue;
        }
        let version = version
            .as_str()
            .trim()
            .trim_matches(['(', ')'])
            .to_ascii_lowercase();
        return Some(format!("{}{version}", base.as_str()));
    }
    None
}

pub(super) fn extract_pdf(path: &Path) -> Result<ExtractedPdf> {
    catch_unwind(|| extract(path)).map_err(|_| {
        PaperError::InvalidPdf("PDF parser panicked while reading the document".into())
    })?
}

fn extract(path: &Path) -> Result<ExtractedPdf> {
    let document = Document::load(path).map_err(|error| match error {
        lopdf::Error::IO(error) => PaperError::Io(error),
        _ => PaperError::InvalidPdf(error.to_string()),
    })?;
    if document.is_encrypted() {
        return Err(PaperError::InvalidPdf("PDF is encrypted".into()));
    }
    let page_map = document.get_pages();
    let page_count = u32::try_from(page_map.len())
        .map_err(|_| PaperError::InvalidPdf("Page count exceeds supported range".into()))?;
    if page_count == 0 {
        return Err(PaperError::InvalidPdf(
            "Document contains no readable pages".into(),
        ));
    }

    let info = document
        .trailer
        .get(b"Info")
        .ok()
        .and_then(|object| document.dereference(object).ok())
        .and_then(|(_, object)| object.as_dict().ok());
    let info_field = |name| {
        let object = info?.get(name).ok()?;
        let (_, object) = document.dereference(object).ok()?;
        let value = decode_text_string(object).ok()?;
        let value = value.trim_matches(|ch: char| ch.is_whitespace() || ch == '\0');
        (!value.is_empty()).then(|| value.to_owned())
    };
    let info_title = info_field(b"Title");
    let info_authors = info_field(b"Author")
        .map(|authors| {
            authors
                .replace(" and ", ";")
                .split(';')
                .map(str::trim)
                .filter(|author| !author.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();

    let mut pages = Vec::with_capacity(page_map.len());
    let mut fallback_needed = false;
    for page_num in page_map.keys().copied() {
        let text = catch_unwind(|| document.extract_text(&[page_num]))
            .ok()
            .and_then(std::result::Result::ok)
            .unwrap_or_default();
        fallback_needed |= text.trim().is_empty();
        pages.push(ExtractedPage { page_num, text });
    }
    if fallback_needed {
        let fallback = catch_unwind(|| pdf_extract::extract_text_by_pages(path))
            .ok()
            .and_then(std::result::Result::ok)
            .unwrap_or_default();
        for page in &mut pages {
            if page.text.trim().is_empty() {
                if let Some(text) = fallback.get((page.page_num - 1) as usize) {
                    page.text.clone_from(text);
                }
            }
        }
    }
    let detected_doi = pages.iter().find_map(|page| detect_doi(&page.text));
    let detected_arxiv_id = pages.iter().find_map(|page| detect_arxiv_id(&page.text));
    Ok(ExtractedPdf {
        page_count,
        info_title,
        info_authors,
        pages,
        detected_doi,
        detected_arxiv_id,
    })
}
