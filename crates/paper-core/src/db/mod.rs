mod folders;
mod papers;
pub mod search;
mod tags;

use std::{
    path::Path,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use rusqlite::{Connection, Row, TransactionBehavior};
use serde::de::DeserializeOwned;

use crate::{PaperError, Result};

pub(crate) use folders::add_paper_to_folder;
pub(crate) use papers::{
    active_paper, apply_metadata_patch, insert_stub, mark_enrichment_failed, mark_indexing_failed,
    paper_by_hash, paper_detail, paper_summary, store_page_texts,
};

const MIGRATIONS: &[&str] = &[
    include_str!("migrations/0001_init.sql"),
    include_str!("migrations/0002_blob_cleanup.sql"),
];

pub struct Database {
    connection: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self> {
        let mut conn = Connection::open(path)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;")?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY
            );",
        )?;
        for (index, sql) in MIGRATIONS.iter().enumerate() {
            let version = index + 1;
            let applied = tx.query_row(
                "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = ?1)",
                [version],
                |row| row.get::<_, bool>(0),
            )?;
            if !applied {
                tx.execute_batch(sql)?;
                tx.execute(
                    "INSERT INTO schema_migrations (version) VALUES (?1)",
                    [version],
                )?;
            }
        }
        tx.commit()?;
        Ok(Self {
            connection: Mutex::new(conn),
        })
    }

    pub(crate) fn read<T>(&self, operation: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        self.transaction(TransactionBehavior::Deferred, operation)
    }

    pub(crate) fn write<T>(&self, operation: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        self.transaction(TransactionBehavior::Immediate, operation)
    }

    fn transaction<T>(
        &self,
        behavior: TransactionBehavior,
        operation: impl FnOnce(&Connection) -> Result<T>,
    ) -> Result<T> {
        let mut conn = self.connection.lock().map_err(|_| {
            std::io::Error::other("The library database connection lock was poisoned")
        })?;
        let tx = conn.transaction_with_behavior(behavior)?;
        let result = operation(&tx)?;
        tx.commit()?;
        Ok(result)
    }
}

pub(crate) fn now() -> i64 {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    i64::try_from(millis).unwrap_or(i64::MAX)
}

fn not_found(entity: &str, id: &str) -> PaperError {
    PaperError::NotFound(format!("{entity} {id}"))
}

fn nonempty_name<'a>(value: &'a str, entity: &str) -> Result<&'a str> {
    let value = value.trim();
    if value.is_empty() || value.contains('\0') {
        return Err(PaperError::Validation(format!("{entity} name is invalid")));
    }
    Ok(value)
}

fn json_column<T: DeserializeOwned>(row: &Row<'_>, column: &str) -> rusqlite::Result<T> {
    let column = row.as_ref().column_index(column)?;
    let value = row.get_ref(column)?.as_str().map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            column,
            rusqlite::types::Type::Text,
            Box::new(error),
        )
    })?;
    serde_json::from_str(value).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            column,
            rusqlite::types::Type::Text,
            Box::new(error),
        )
    })
}
