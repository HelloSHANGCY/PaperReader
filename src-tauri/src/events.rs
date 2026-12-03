use paper_core::FulltextStatus;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_specta::Event;

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct PaperUpdatedEvent {
    pub paper_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct PaperIndexedEvent {
    pub paper_id: String,
    pub status: FulltextStatus,
    pub page_count: u32,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgressEvent {
    pub completed: u32,
    pub total: u32,
    pub current_file: String,
}

pub(crate) fn emit<E: Event + Serialize + Clone>(app: &AppHandle, event: &E) {
    if let Err(error) = Event::emit(event, app) {
        tracing::warn!(event = E::NAME, %error, "Could not emit a PaperReader event");
    }
}

pub(crate) fn paper_updated(app: &AppHandle, paper_id: &str, reason: &str) {
    emit(
        app,
        &PaperUpdatedEvent {
            paper_id: paper_id.into(),
            reason: reason.into(),
        },
    );
}
