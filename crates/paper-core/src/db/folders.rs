use std::collections::{BTreeSet, HashMap};

use rusqlite::{params, Connection, OptionalExtension, Row};
use uuid::Uuid;

use super::{nonempty_name, not_found, now, papers::require_active_paper, Database};
use crate::{FolderNode, FolderSummary, PaperError, Result};

const FOLDER_COLUMNS: &str = "
    f.id, f.parent_id, f.name, f.sort_order, f.created_at, f.updated_at,
    (SELECT COUNT(*) FROM paper_folders pf JOIN papers p ON p.id = pf.paper_id
     WHERE pf.folder_id = f.id AND p.deleted_at IS NULL) AS paper_count
";

const SUBTREE: &str = "
    WITH RECURSIVE subtree(id) AS (
        SELECT ?1
        UNION
        SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id
    )
";

impl Database {
    pub fn create_folder(&self, name: &str, parent_id: Option<&str>) -> Result<FolderSummary> {
        let name = nonempty_name(name, "Folder")?;
        self.write(|conn| {
            if let Some(parent) = parent_id {
                require_folder(conn, parent)?;
            }
            let id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO folders (id, parent_id, name, sort_order, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                params![
                    id,
                    parent_id,
                    name,
                    next_sort_order(conn, parent_id)?,
                    now()
                ],
            )?;
            folder_summary(conn, &id)
        })
    }

    pub fn rename_folder(&self, id: &str, name: &str) -> Result<FolderSummary> {
        let name = nonempty_name(name, "Folder")?;
        self.write(|conn| {
            conn.execute(
                "UPDATE folders SET name = ?2, updated_at = ?3
                 WHERE id = ?1 AND deleted_at IS NULL",
                params![id, name, now()],
            )?;
            folder_summary(conn, id)
        })
    }

    /// Move a folder to the end of the destination's children, or to the library root.
    pub fn move_folder(&self, id: &str, parent_id: Option<&str>) -> Result<FolderSummary> {
        self.write(|conn| {
            let folder = folder_summary(conn, id)?;
            if folder.parent_id.as_deref() == parent_id {
                return Ok(folder);
            }
            if let Some(parent) = parent_id {
                require_folder(conn, parent)?;
                let cycle = conn.query_row(
                    &format!("{SUBTREE} SELECT EXISTS (SELECT 1 FROM subtree WHERE id = ?2)"),
                    [id, parent],
                    |row| row.get::<_, bool>(0),
                )?;
                if cycle {
                    return Err(PaperError::Validation(
                        "A folder cannot be moved into itself or its descendants".into(),
                    ));
                }
            }
            conn.execute(
                "UPDATE folders SET parent_id = ?2, sort_order = ?3, updated_at = ?4 WHERE id = ?1",
                params![id, parent_id, next_sort_order(conn, parent_id)?, now()],
            )?;
            folder_summary(conn, id)
        })
    }

    /// Trash the folder and its descendants and remove their paper links.
    pub fn delete_folder(&self, id: &str) -> Result<()> {
        self.write(|conn| {
            require_folder(conn, id)?;
            let timestamp = now();
            conn.execute(
                &format!(
                    "{SUBTREE} UPDATE folders SET deleted_at = ?2, updated_at = ?2
                     WHERE id IN subtree AND deleted_at IS NULL"
                ),
                params![id, timestamp],
            )?;
            conn.execute(
                &format!(
                    "{SUBTREE} UPDATE papers SET updated_at = ?2 WHERE id IN (
                        SELECT paper_id FROM paper_folders WHERE folder_id IN subtree
                     )"
                ),
                params![id, timestamp],
            )?;
            conn.execute(
                &format!("{SUBTREE} DELETE FROM paper_folders WHERE folder_id IN subtree"),
                [id],
            )?;
            Ok(())
        })
    }

    /// Counts reflect active papers directly assigned to each folder.
    pub fn list_folders(&self) -> Result<Vec<FolderNode>> {
        self.read(|conn| {
            let mut statement = conn.prepare(&format!(
                "SELECT {FOLDER_COLUMNS} FROM folders f WHERE f.deleted_at IS NULL
                 ORDER BY f.sort_order, f.name COLLATE NOCASE, f.id"
            ))?;
            let mut children = HashMap::new();
            for row in statement.query_map([], folder_from_row)? {
                let folder = row?;
                children
                    .entry(folder.parent_id.clone())
                    .or_insert_with(Vec::new)
                    .push(folder);
            }
            Ok(folder_nodes(&mut children, None))
        })
    }

    /// Add assignments, retaining the paper's existing folder links.
    pub fn assign_paper_to_folders(&self, paper_id: &str, folder_ids: &[String]) -> Result<()> {
        self.write(|conn| {
            require_active_paper(conn, paper_id)?;
            for folder_id in folder_ids {
                add_paper_to_folder(conn, paper_id, folder_id)?;
            }
            Ok(())
        })
    }

    /// Replace all folder assignments, preserving links that are already present.
    pub fn set_paper_folders(&self, paper_id: &str, folder_ids: &[String]) -> Result<()> {
        self.write(|conn| {
            require_active_paper(conn, paper_id)?;
            let mut statement =
                conn.prepare("SELECT folder_id FROM paper_folders WHERE paper_id = ?1")?;
            let existing = statement
                .query_map([paper_id], |row| row.get::<_, String>(0))?
                .collect::<rusqlite::Result<BTreeSet<_>>>()?;
            let desired = folder_ids.iter().cloned().collect::<BTreeSet<_>>();
            for folder in desired.difference(&existing) {
                add_paper_to_folder(conn, paper_id, folder)?;
            }
            for folder in existing.difference(&desired) {
                conn.execute(
                    "DELETE FROM paper_folders WHERE paper_id = ?1 AND folder_id = ?2",
                    params![paper_id, folder],
                )?;
            }
            if !existing.is_subset(&desired) {
                conn.execute(
                    "UPDATE papers SET updated_at = ?2 WHERE id = ?1",
                    params![paper_id, now()],
                )?;
            }
            Ok(())
        })
    }
}

pub(crate) fn add_paper_to_folder(
    conn: &Connection,
    paper_id: &str,
    folder_id: &str,
) -> Result<()> {
    require_folder(conn, folder_id)?;
    let timestamp = now();
    if conn.execute(
        "INSERT INTO paper_folders (paper_id, folder_id, added_at)
         VALUES (?1, ?2, ?3) ON CONFLICT (paper_id, folder_id) DO NOTHING",
        params![paper_id, folder_id, timestamp],
    )? > 0
    {
        conn.execute(
            "UPDATE papers SET updated_at = ?2 WHERE id = ?1",
            params![paper_id, timestamp],
        )?;
    }
    Ok(())
}

pub(super) fn paper_folders(conn: &Connection, id: &str) -> Result<Vec<FolderSummary>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {FOLDER_COLUMNS} FROM folders f JOIN paper_folders pf ON pf.folder_id = f.id
         WHERE pf.paper_id = ?1 AND f.deleted_at IS NULL
         ORDER BY f.sort_order, f.name COLLATE NOCASE, f.id"
    ))?;
    let rows = statement.query_map([id], folder_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn require_folder(conn: &Connection, id: &str) -> Result<()> {
    conn.query_row(
        "SELECT 1 FROM folders WHERE id = ?1 AND deleted_at IS NULL",
        [id],
        |_| Ok(()),
    )
    .optional()?
    .ok_or_else(|| not_found("Folder", id))
}

fn folder_summary(conn: &Connection, id: &str) -> Result<FolderSummary> {
    conn.query_row(
        &format!("SELECT {FOLDER_COLUMNS} FROM folders f WHERE f.id = ?1 AND f.deleted_at IS NULL"),
        [id],
        folder_from_row,
    )
    .optional()?
    .ok_or_else(|| not_found("Folder", id))
}

fn next_sort_order(conn: &Connection, parent_id: Option<&str>) -> Result<u32> {
    let order = conn.query_row(
        "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM folders
         WHERE parent_id IS ?1 AND deleted_at IS NULL",
        [parent_id],
        |row| row.get(0),
    )?;
    Ok(order)
}

fn folder_from_row(row: &Row<'_>) -> rusqlite::Result<FolderSummary> {
    Ok(FolderSummary {
        id: row.get("id")?,
        parent_id: row.get("parent_id")?,
        name: row.get("name")?,
        sort_order: row.get("sort_order")?,
        paper_count: row.get("paper_count")?,
        created_at: row.get::<_, i64>("created_at")? as f64,
        updated_at: row.get::<_, i64>("updated_at")? as f64,
    })
}

fn folder_nodes(
    children: &mut HashMap<Option<String>, Vec<FolderSummary>>,
    parent: Option<String>,
) -> Vec<FolderNode> {
    children
        .remove(&parent)
        .unwrap_or_default()
        .into_iter()
        .map(|folder| FolderNode {
            children: folder_nodes(children, Some(folder.id.clone())),
            id: folder.id,
            parent_id: folder.parent_id,
            name: folder.name,
            sort_order: folder.sort_order,
            paper_count: folder.paper_count,
            created_at: folder.created_at,
            updated_at: folder.updated_at,
        })
        .collect()
}
