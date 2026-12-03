use quick_xml::{
    events::{BytesStart, Event},
    Reader,
};

use super::{cleaned, ExtractedMetadata};
use crate::{pdf::canonical_arxiv_id, Author, PaperError, Result};

pub(super) async fn fetch(client: &reqwest::Client, id: &str) -> Result<ExtractedMetadata> {
    let id =
        canonical_arxiv_id(id).ok_or_else(|| PaperError::Validation("Invalid arXiv ID".into()))?;
    let response = client
        .get("https://export.arxiv.org/api/query")
        .query(&[("id_list", &id)])
        .header("Accept", "application/atom+xml")
        .send()
        .await?
        .error_for_status()?;
    parse_arxiv_atom(&response.text().await?)
}

#[derive(Default)]
struct Entry {
    id: String,
    title: String,
    summary: String,
    published: String,
    doi: String,
    journal_ref: String,
    alternate: Option<String>,
    authors: Vec<Author>,
}

pub fn parse_arxiv_atom(xml: &str) -> Result<ExtractedMetadata> {
    let mut reader = Reader::from_str(xml);
    let mut path: Vec<Vec<u8>> = Vec::new();
    let mut feed_seen = false;
    let mut entry = Entry::default();
    let mut first_entry = None;
    let mut author_name = String::new();
    let mut author_orcid = String::new();

    loop {
        match reader.read_event().map_err(xml_error)? {
            Event::Start(tag) => {
                let name = tag.local_name();
                if path.is_empty() {
                    if feed_seen || name.as_ref() != b"feed" {
                        return Err(xml_error("expected one Atom feed"));
                    }
                    feed_seen = true;
                }
                if first_entry.is_none() && is_entry(&path) && name.as_ref() == b"link" {
                    set_alternate_link(&reader, &tag, &mut entry)?;
                }
                path.push(name.as_ref().to_vec());
            }
            Event::Empty(tag) => {
                if path.is_empty() {
                    if feed_seen || tag.local_name().as_ref() != b"feed" {
                        return Err(xml_error("expected one Atom feed"));
                    }
                    feed_seen = true;
                }
                if first_entry.is_none() && is_entry(&path) && tag.local_name().as_ref() == b"link"
                {
                    set_alternate_link(&reader, &tag, &mut entry)?;
                }
            }
            Event::Text(text) if first_entry.is_none() => {
                let text = text.unescape().map_err(xml_error)?;
                if path.is_empty() && !text.trim().is_empty() {
                    return Err(xml_error("unexpected text outside Atom feed"));
                }
                if let Some(field) =
                    entry_field(&path, &mut entry, &mut author_name, &mut author_orcid)
                {
                    field.push_str(&text);
                }
            }
            Event::CData(text) if first_entry.is_none() => {
                if let Some(field) =
                    entry_field(&path, &mut entry, &mut author_name, &mut author_orcid)
                {
                    field.push_str(&text.decode().map_err(xml_error)?);
                }
            }
            Event::End(_) => {
                if first_entry.is_none() && is_entry(&path) {
                    first_entry = Some(std::mem::take(&mut entry));
                }
                if is_entry_child(&path, b"author") && first_entry.is_none() {
                    if let Some(name) = cleaned(&author_name) {
                        entry.authors.push(Author {
                            name,
                            orcid: cleaned(&author_orcid),
                        });
                    }
                    author_name.clear();
                    author_orcid.clear();
                }
                path.pop();
            }
            Event::Eof => break,
            _ => {}
        }
    }
    if !feed_seen || !path.is_empty() {
        return Err(xml_error("incomplete Atom feed"));
    }
    let entry = first_entry.ok_or_else(|| PaperError::NotFound("arXiv entry".into()))?;
    let arxiv_id = canonical_arxiv_id(&entry.id);
    if arxiv_id.is_none() {
        return Err(PaperError::NotFound(
            "arXiv entry with a valid identifier".into(),
        ));
    }
    Ok(ExtractedMetadata {
        title: cleaned(&entry.title),
        authors: entry.authors,
        abstract_text: cleaned(&entry.summary),
        venue: cleaned(&entry.journal_ref),
        year: entry
            .published
            .trim()
            .get(..4)
            .and_then(|year| year.parse().ok()),
        doi: cleaned(&entry.doi),
        arxiv_id,
        url: entry.alternate.or_else(|| cleaned(&entry.id)),
    })
}

fn is_entry(path: &[Vec<u8>]) -> bool {
    path.len() == 2 && path[0] == b"feed" && path[1] == b"entry"
}

fn is_entry_child(path: &[Vec<u8>], child: &[u8]) -> bool {
    path.len() == 3 && is_entry(&path[..2]) && path[2] == child
}

fn entry_field<'a>(
    path: &[Vec<u8>],
    entry: &'a mut Entry,
    author_name: &'a mut String,
    author_orcid: &'a mut String,
) -> Option<&'a mut String> {
    let [feed, node, field, tail @ ..] = path else {
        return None;
    };
    if feed != b"feed" || node != b"entry" {
        return None;
    }
    match field.as_slice() {
        b"id" => Some(&mut entry.id),
        b"title" => Some(&mut entry.title),
        b"summary" => Some(&mut entry.summary),
        b"published" => Some(&mut entry.published),
        b"doi" => Some(&mut entry.doi),
        b"journal_ref" => Some(&mut entry.journal_ref),
        b"author" if tail.first().is_some_and(|field| field == b"name") => Some(author_name),
        b"author" if tail.first().is_some_and(|field| field == b"orcid") => Some(author_orcid),
        _ => None,
    }
}

fn set_alternate_link(
    reader: &Reader<&[u8]>,
    tag: &BytesStart<'_>,
    entry: &mut Entry,
) -> Result<()> {
    let mut alternates = true;
    let mut href = None;
    for attr in tag.attributes() {
        let attr = attr.map_err(xml_error)?;
        match attr.key.as_ref() {
            b"rel" => {
                alternates = attr
                    .decode_and_unescape_value(reader.decoder())
                    .map_err(xml_error)?
                    == "alternate"
            }
            b"href" => {
                href = cleaned(
                    &attr
                        .decode_and_unescape_value(reader.decoder())
                        .map_err(xml_error)?,
                )
            }
            _ => {}
        }
    }
    if alternates && entry.alternate.is_none() {
        entry.alternate = href;
    }
    Ok(())
}

fn xml_error(error: impl std::fmt::Display) -> PaperError {
    PaperError::Serialization(format!("arXiv Atom response: {error}"))
}
