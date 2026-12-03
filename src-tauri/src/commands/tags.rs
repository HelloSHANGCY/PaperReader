use paper_core::{ApiError, TagItem};
use tauri::{AppHandle, State};

use crate::{events::paper_updated, state::AppState};

#[tauri::command]
#[specta::specta]
pub fn list_tags(state: State<'_, AppState>) -> Result<Vec<TagItem>, ApiError> {
    Ok(state.service.list_tags()?)
}

#[tauri::command]
#[specta::specta]
pub fn create_tag(
    state: State<'_, AppState>,
    name: String,
    color: Option<String>,
) -> Result<TagItem, ApiError> {
    Ok(state.service.create_tag(&name, color.as_deref())?)
}

#[tauri::command]
#[specta::specta]
pub fn update_tag(
    state: State<'_, AppState>,
    tag_id: String,
    name: Option<String>,
    color: Option<String>,
) -> Result<TagItem, ApiError> {
    Ok(state
        .service
        .update_tag(&tag_id, name.as_deref(), color.as_deref())?)
}

#[tauri::command]
#[specta::specta]
pub fn delete_tag(state: State<'_, AppState>, tag_id: String) -> Result<(), ApiError> {
    Ok(state.service.delete_tag(&tag_id)?)
}

#[tauri::command]
#[specta::specta]
pub fn set_paper_tags(
    state: State<'_, AppState>,
    app: AppHandle,
    paper_id: String,
    tag_ids: Vec<String>,
) -> Result<(), ApiError> {
    state.service.set_paper_tags(&paper_id, &tag_ids)?;
    paper_updated(&app, &paper_id, "tags");
    Ok(())
}
