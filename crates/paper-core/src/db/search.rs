use std::sync::LazyLock;

use regex::Regex;
use rusqlite::{params, Connection};

use super::{json_column, Database};
use crate::{
    Author, PaperError, Result, SearchHit, SearchHitType, SearchQuery, SearchResponse, SearchScope,
};

static QUERY_TERMS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#""([^"]+)"|[^\s"]+"#).expect("valid query term regex"));

/// Give each ideograph its own FTS token so a word can match inside a longer CJK run.
pub fn normalize_cjk_for_fts(text: &str) -> String {
    let mut separated = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '\u{2e80}'..='\u{2fdf}'
            | '\u{3400}'..='\u{4dbf}'
            | '\u{4e00}'..='\u{9fff}'
            | '\u{f900}'..='\u{faff}'
            | '\u{20000}'..='\u{2ffff}'
            | '\u{30000}'..='\u{323af}' => {
                separated.push(' ');
                separated.push(ch);
                separated.push(' ');
            }
            '\u{3000}'..='\u{303f}'
            | '\u{fe10}'..='\u{fe1f}'
            | '\u{fe30}'..='\u{fe4f}'
            | '\u{ff01}'..='\u{ff0f}'
            | '\u{ff1a}'..='\u{ff20}'
            | '\u{ff3b}'..='\u{ff40}'
            | '\u{ff5b}'..='\u{ff65}'
            | '·'
            | '・' => separated.push(' '),
            ch if ch.is_control() => separated.push(' '),
            _ => separated.push(ch),
        }
    }
    separated.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(crate) fn index_paper_metadata(conn: &Connection, id: &str) -> Result<()> {
    let (title, authors, body): (String, Vec<Author>, String) = conn.query_row(
        "SELECT title, authors_json,
            concat_ws(' ', abstract_text, venue, year, doi, arxiv_id, url) AS body
         FROM papers WHERE id = ?1",
        [id],
        |row| Ok((row.get(0)?, json_column(row, "authors_json")?, row.get(2)?)),
    )?;
    let authors = authors
        .iter()
        .map(|author| author.name.as_str())
        .collect::<Vec<_>>()
        .join(" ");
    conn.execute(
        "DELETE FROM papers_fts WHERE paper_id = ?1 AND page_num = 0",
        [id],
    )?;
    insert_metadata_row(conn, id, &title, &authors, &body)
}

pub(super) fn insert_metadata_row(
    conn: &Connection,
    id: &str,
    title: &str,
    authors: &str,
    body: &str,
) -> Result<()> {
    conn.execute(
        "INSERT INTO papers_fts (paper_id, page_num, title, authors, body)
         VALUES (?1, 0, ?2, ?3, ?4)",
        params![
            id,
            normalize_cjk_for_fts(title),
            normalize_cjk_for_fts(authors),
            normalize_cjk_for_fts(body),
        ],
    )?;
    Ok(())
}

pub(crate) fn index_paper_pages(
    conn: &Connection,
    id: &str,
    pages: &[(u32, String)],
) -> Result<()> {
    conn.execute("DELETE FROM paper_pages_text WHERE paper_id = ?1", [id])?;
    conn.execute(
        "DELETE FROM papers_fts WHERE paper_id = ?1 AND page_num > 0",
        [id],
    )?;
    let mut insert_page = conn.prepare(
        "INSERT INTO paper_pages_text (paper_id, page_num, content) VALUES (?1, ?2, ?3)",
    )?;
    let mut insert_hit =
        conn.prepare("INSERT INTO papers_fts (paper_id, page_num, body) VALUES (?1, ?2, ?3)")?;
    for (number, text) in pages {
        insert_page.execute(params![id, number, text])?;
        let normalized = normalize_cjk_for_fts(text);
        if !normalized.is_empty() {
            insert_hit.execute(params![id, number, normalized])?;
        }
    }
    Ok(())
}

pub(crate) fn remove_paper_from_fts(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("DELETE FROM papers_fts WHERE paper_id = ?1", [id])?;
    Ok(())
}

impl Database {
    pub fn search(&self, query: &SearchQuery) -> Result<SearchResponse> {
        let expression = match_expression(&query.query)?;
        let mut response = SearchResponse {
            query: query.query.clone(),
            hits: Vec::new(),
        };
        let limit = query.limit.unwrap_or(100);
        if expression.is_empty() || limit == 0 {
            return Ok(response);
        }
        response.hits = self.read(|conn| {
            let mut statement = conn.prepare(
                "SELECT p.id, p.title, p.authors_json, p.year, p.venue, papers_fts.page_num,
                    snippet(papers_fts, CASE WHEN papers_fts.page_num = 0 THEN -1 ELSE 4 END,
                            char(1), char(2), '...', 24),
                    -bm25(papers_fts, 0.0, 0.0, 5.0, 2.0, 1.0) AS score
                 FROM papers_fts JOIN papers p ON p.id = papers_fts.paper_id
                 WHERE papers_fts MATCH ?1 AND p.deleted_at IS NULL
                   AND (NOT ?2 OR papers_fts.page_num = 0)
                   AND (NOT ?3 OR papers_fts.page_num > 0)
                   AND (?4 IS NULL OR EXISTS (
                       SELECT 1 FROM paper_folders WHERE paper_id = p.id AND folder_id = ?4
                   ))
                   AND (?5 IS NULL OR EXISTS (
                       SELECT 1 FROM paper_tags WHERE paper_id = p.id AND tag_id = ?5
                   ))
                 ORDER BY score DESC, p.id, papers_fts.page_num
                 LIMIT ?6",
            )?;
            let rows = statement.query_map(
                params![
                    expression,
                    query.scope == SearchScope::Metadata,
                    query.scope == SearchScope::Fulltext,
                    query.folder_id,
                    query.tag_id,
                    limit,
                ],
                |row| {
                    let page_num = row.get(5)?;
                    let snippet: String = row.get(6)?;
                    Ok(SearchHit {
                        paper_id: row.get(0)?,
                        paper_title: row.get(1)?,
                        authors: json_column(row, "authors_json")?,
                        year: row.get(3)?,
                        venue: row.get(4)?,
                        hit_type: if page_num == 0 {
                            SearchHitType::Metadata
                        } else {
                            SearchHitType::Page
                        },
                        page_num,
                        snippet: escape_snippet(&snippet),
                        score: row.get(7)?,
                    })
                },
            )?;
            Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
        })?;
        Ok(response)
    }
}

fn match_expression(text: &str) -> Result<String> {
    let mut terms = Vec::new();
    for captures in QUERY_TERMS.captures_iter(text) {
        let literal = captures
            .get(1)
            .unwrap_or_else(|| captures.get(0).expect("full regex match"));
        let term = normalize_cjk_for_fts(literal.as_str());
        if term.chars().any(char::is_alphanumeric) {
            terms.push(format!("\"{}\"", term.replace('"', "\"\"")));
        }
        if terms.len() > 128 {
            return Err(PaperError::Validation(
                "Search supports up to 128 terms".into(),
            ));
        }
    }
    Ok(terms.join(" AND "))
}

fn escape_snippet(snippet: &str) -> String {
    // The indexed text cannot contain our control-character markers.
    let mut escaped = String::with_capacity(snippet.len());
    for ch in snippet.chars() {
        match ch {
            '\u{1}' => escaped.push_str("<mark>"),
            '\u{2}' => escaped.push_str("</mark>"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '&' => escaped.push_str("&amp;"),
            _ => escaped.push(ch),
        }
    }
    escaped
}
