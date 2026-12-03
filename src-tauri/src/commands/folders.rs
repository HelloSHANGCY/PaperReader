use paper_core::{ApiError, FolderNode, FolderSummary};
use tauri::{AppHandle, State};

use crate::{events::paper_updated, state::AppState};

#[tauri::command]
#[specta::specta]
pub fn list_folders(state: State<'_, AppState>) -> Result<Vec<FolderNode>, ApiError> {
    Ok(state.service.list_folders()?)
}

#[tauri::command]
#[specta::specta]
pub fn create_folder(
    state: State<'_, AppState>,
    name: String,
    parent_id: Option<String>,
) -> Result<FolderSummary, ApiError> {
    Ok(state.service.create_folder(&name, parent_id.as_deref())?)
}

#[tauri::command]
#[specta::specta]
pub fn rename_folder(
    state: State<'_, AppState>,
    folder_id: String,
    name: String,
) -> Result<FolderSummary, ApiError> {
    Ok(state.service.rename_folder(&folder_id, &name)?)
}

#[tauri::command]
#[specta::specta]
pub fn move_folder(
    state: State<'_, AppState>,
    folder_id: String,
    parent_id: Option<String>,
) -> Result<FolderSummary, ApiError> {
    Ok(state
        .service
        .move_folder(&folder_id, parent_id.as_deref())?)
}

#[tauri::command]
#[specta::specta]
pub fn delete_folder(state: State<'_, AppState>, folder_id: String) -> Result<(), ApiError> {
    Ok(state.service.delete_folder(&folder_id)?)
}

#[tauri::command]
#[specta::specta]
pub fn set_paper_folders(
    state: State<'_, AppState>,
    app: AppHandle,
    paper_id: String,
    folder_ids: Vec<String>,
) -> Result<(), ApiError> {
    state.service.set_paper_folders(&paper_id, &folder_ids)?;
    paper_updated(&app, &paper_id, "folders");
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn assign_paper_to_folders(
    state: State<'_, AppState>,
    app: AppHandle,
    paper_id: String,
    folder_ids: Vec<String>,
) -> Result<(), ApiError> {
    state
        .service
        .assign_paper_to_folders(&paper_id, &folder_ids)?;
    paper_updated(&app, &paper_id, "folders");
    Ok(())
}
