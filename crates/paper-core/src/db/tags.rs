use std::collections::BTreeSet;

use rusqlite::{params, Connection, OptionalExtension, Row};
use uuid::Uuid;

use super::{nonempty_name, not_found, now, papers::require_active_paper, Database};
use crate::{PaperError, Result, TagItem};

const DEFAULT_COLOR: &str = "#64748b";
const TAG_COLUMNS: &str = "
    t.id, t.name, t.color, t.created_at, t.updated_at,
    (SELECT COUNT(*) FROM paper_tags pt JOIN papers p ON p.id = pt.paper_id
     WHERE pt.tag_id = t.id AND p.deleted_at IS NULL) AS paper_count
";

impl Database {
    pub fn create_tag(&self, name: &str, color: Option<&str>) -> Result<TagItem> {
        let name = nonempty_name(name, "Tag")?;
        let color = nonempty_name(color.unwrap_or(DEFAULT_COLOR), "Tag color")?;
        self.write(|conn| {
            require_unique_name(conn, name, None)?;
            let id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO tags (id, name, color, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?4)",
                params![id, name, color, now()],
            )?;
            tag_item(conn, &id)
        })
    }

    pub fn update_tag(&self, id: &str, name: Option<&str>, color: Option<&str>) -> Result<TagItem> {
        self.write(|conn| {
            let tag = tag_item(conn, id)?;
            let name = nonempty_name(name.unwrap_or(&tag.name), "Tag")?;
            let color = nonempty_name(color.unwrap_or(&tag.color), "Tag color")?;
            if name == tag.name && color == tag.color {
                return Ok(tag);
            }
            require_unique_name(conn, name, Some(id))?;
            conn.execute(
                "UPDATE tags SET name = ?2, color = ?3, updated_at = ?4 WHERE id = ?1",
                params![id, name, color, now()],
            )?;
            tag_item(conn, id)
        })
    }

    pub fn delete_tag(&self, id: &str) -> Result<()> {
        self.write(|conn| {
            let timestamp = now();
            if conn.execute(
                "UPDATE tags SET deleted_at = ?2, updated_at = ?2
                 WHERE id = ?1 AND deleted_at IS NULL",
                params![id, timestamp],
            )? == 0
            {
                return Err(not_found("Tag", id));
            }
            conn.execute(
                "UPDATE papers SET updated_at = ?2 WHERE id IN (
                    SELECT paper_id FROM paper_tags WHERE tag_id = ?1
                 )",
                params![id, timestamp],
            )?;
            conn.execute("DELETE FROM paper_tags WHERE tag_id = ?1", [id])?;
            Ok(())
        })
    }

    pub fn list_tags(&self) -> Result<Vec<TagItem>> {
        self.read(|conn| {
            let mut statement = conn.prepare(&format!(
                "SELECT {TAG_COLUMNS} FROM tags t WHERE t.deleted_at IS NULL
                 ORDER BY t.name COLLATE NOCASE, t.id"
            ))?;
            let rows = statement.query_map([], tag_from_row)?;
            Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
        })
    }

    pub fn set_paper_tags(&self, paper_id: &str, tag_ids: &[String]) -> Result<()> {
        self.write(|conn| {
            require_active_paper(conn, paper_id)?;
            let mut statement =
                conn.prepare("SELECT tag_id FROM paper_tags WHERE paper_id = ?1")?;
            let existing = statement
                .query_map([paper_id], |row| row.get::<_, String>(0))?
                .collect::<rusqlite::Result<BTreeSet<_>>>()?;
            let desired = tag_ids.iter().cloned().collect::<BTreeSet<_>>();
            if existing == desired {
                return Ok(());
            }
            for tag in desired.difference(&existing) {
                let changed = conn.execute(
                    "INSERT INTO paper_tags (paper_id, tag_id)
                     SELECT ?1, id FROM tags WHERE id = ?2 AND deleted_at IS NULL",
                    params![paper_id, tag],
                )?;
                if changed == 0 {
                    return Err(not_found("Tag", tag));
                }
            }
            for tag in existing.difference(&desired) {
                conn.execute(
                    "DELETE FROM paper_tags WHERE paper_id = ?1 AND tag_id = ?2",
                    params![paper_id, tag],
                )?;
            }
            conn.execute(
                "UPDATE papers SET updated_at = ?2 WHERE id = ?1",
                params![paper_id, now()],
            )?;
            Ok(())
        })
    }
}

fn require_unique_name(conn: &Connection, name: &str, exclude: Option<&str>) -> Result<()> {
    let name = name.to_lowercase();
    let mut statement = conn.prepare("SELECT name FROM tags WHERE id IS NOT ?1")?;
    for existing in statement.query_map([exclude], |row| row.get::<_, String>(0))? {
        if existing?.to_lowercase() == name {
            return Err(PaperError::Validation(
                "A tag with that name already exists".into(),
            ));
        }
    }
    Ok(())
}

pub(super) fn paper_tags(conn: &Connection, id: &str) -> Result<Vec<TagItem>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {TAG_COLUMNS} FROM tags t JOIN paper_tags pt ON pt.tag_id = t.id
         WHERE pt.paper_id = ?1 AND t.deleted_at IS NULL
         ORDER BY t.name COLLATE NOCASE, t.id"
    ))?;
    let rows = statement.query_map([id], tag_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn tag_item(conn: &Connection, id: &str) -> Result<TagItem> {
    conn.query_row(
        &format!("SELECT {TAG_COLUMNS} FROM tags t WHERE t.id = ?1 AND t.deleted_at IS NULL"),
        [id],
        tag_from_row,
    )
    .optional()?
    .ok_or_else(|| not_found("Tag", id))
}

fn tag_from_row(row: &Row<'_>) -> rusqlite::Result<TagItem> {
    Ok(TagItem {
        id: row.get("id")?,
        name: row.get("name")?,
        color: row.get("color")?,
        paper_count: row.get("paper_count")?,
        created_at: row.get::<_, i64>("created_at")? as f64,
        updated_at: row.get::<_, i64>("updated_at")? as f64,
    })
}
