use std::{collections::HashSet, fmt::Write};

use crate::{storage::surname, PaperDetail};

pub fn generate_bibtex(papers: &[PaperDetail]) -> String {
    let mut output = String::new();
    let mut keys = HashSet::new();
    for paper in papers {
        let family = paper
            .authors
            .first()
            .map_or("", |author| surname(&author.name));
        let family = key_component(family);
        let first_word = paper
            .title
            .split(|ch: char| !ch.is_alphanumeric())
            .find(|word| !word.is_empty())
            .unwrap_or("Paper");
        let year = paper
            .year
            .map_or_else(|| "nd".into(), |year| year.to_string());
        let family = if family.is_empty() {
            "Unknown"
        } else {
            &family
        };
        let base = format!("{family}{year}{}", key_component(first_word));
        let mut key = base.clone();
        let mut suffix = 2;
        while !keys.insert(key.clone()) {
            key = format!("{base}{suffix}");
            suffix += 1;
        }

        let entry_type = if paper.venue.is_some() {
            "article"
        } else {
            "misc"
        };
        let _ = writeln!(output, "@{entry_type}{{{key},");
        let authors = paper
            .authors
            .iter()
            .map(|author| escape(&author.name).replace(" and ", " {and} "))
            .collect::<Vec<_>>();
        field(&mut output, "title", Some(&paper.title));
        if !authors.is_empty() {
            let _ = writeln!(output, "  author = {{{}}},", authors.join(" and "));
        }
        let year = paper.year.map(|year| year.to_string());
        field(&mut output, "year", year.as_deref());
        field(&mut output, "journal", paper.venue.as_deref());
        field(&mut output, "doi", paper.doi.as_deref());
        field(&mut output, "url", paper.url.as_deref());
        field(&mut output, "eprint", paper.arxiv_id.as_deref());
        if paper.arxiv_id.is_some() {
            field(&mut output, "archivePrefix", Some("arXiv"));
        }
        output.push_str("}\n\n");
    }
    output
}

fn key_component(text: &str) -> String {
    text.chars().filter(|ch| ch.is_alphanumeric()).collect()
}

fn field(output: &mut String, key: &str, value: Option<&str>) {
    if let Some(value) = value.filter(|value| !value.trim().is_empty()) {
        let _ = writeln!(output, "  {key} = {{{}}},", escape(value));
    }
}

fn escape(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '\\' => escaped.push_str("\\textbackslash{}"),
            '~' => escaped.push_str("\\textasciitilde{}"),
            '^' => escaped.push_str("\\textasciicircum{}"),
            '{' | '}' | '&' | '%' | '$' | '#' | '_' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            '\n' | '\r' | '\t' => escaped.push(' '),
            ch if !ch.is_control() => escaped.push(ch),
            _ => {}
        }
    }
    escaped
}
