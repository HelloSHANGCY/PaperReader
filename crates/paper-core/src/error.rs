use serde::{Deserialize, Serialize};
use specta::Type;
use thiserror::Error;

pub type Result<T> = std::result::Result<T, PaperError>;

#[derive(Debug, Error)]
pub enum PaperError {
    #[error("File operation failed: {0}")]
    Io(#[from] std::io::Error),
    #[error("Database operation failed: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Invalid PDF: {0}")]
    InvalidPdf(String),
    #[error("{0} was not found")]
    NotFound(String),
    #[error("{0}")]
    Validation(String),
    #[error("Metadata request failed: {0}")]
    Network(#[from] reqwest::Error),
    #[error("Data could not be serialized or decoded: {0}")]
    Serialization(String),
}

impl From<serde_json::Error> for PaperError {
    fn from(error: serde_json::Error) -> Self {
        Self::Serialization(error.to_string())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub code: String,
    pub message: String,
}

impl From<PaperError> for ApiError {
    fn from(error: PaperError) -> Self {
        let code = match &error {
            PaperError::Io(_) => "io",
            PaperError::Sqlite(_) => "sqlite",
            PaperError::InvalidPdf(_) => "invalidPdf",
            PaperError::NotFound(_) => "notFound",
            PaperError::Validation(_) => "validation",
            PaperError::Network(_) => "network",
            PaperError::Serialization(_) => "serialization",
        };
        Self {
            code: code.into(),
            message: error.to_string(),
        }
    }
}
