use paper_core::{ApiError, LibraryStats};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
#[specta::specta]
pub fn get_library_stats(state: State<'_, AppState>) -> Result<LibraryStats, ApiError> {
    Ok(state.service.library_stats()?)
}

#[tauri::command]
#[specta::specta]
pub fn get_library_root(state: State<'_, AppState>) -> Result<String, ApiError> {
    Ok(state.library_root.to_string_lossy().into_owned())
}
