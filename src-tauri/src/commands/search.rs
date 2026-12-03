use paper_core::{ApiError, SearchQuery, SearchResponse};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
#[specta::specta]
pub fn search_library(
    state: State<'_, AppState>,
    query: SearchQuery,
) -> Result<SearchResponse, ApiError> {
    Ok(state.service.search(&query)?)
}
