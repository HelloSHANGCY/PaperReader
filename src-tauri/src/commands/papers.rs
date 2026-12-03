use std::{io, path::PathBuf, sync::Arc};

use paper_core::{
    ApiError, ImportBatchResult, ImportStatus, MetadataIdentifier, PaperDetail, PaperError,
    PaperListQuery, PaperListResponse, PaperMetadataPatch, ReadStatus,
};
use tauri::{AppHandle, State};

use crate::{
    events::{emit, paper_updated, ImportProgressEvent},
    state::AppState,
    worker::index_paper,
};

#[tauri::command]
#[specta::specta]
pub async fn import_pdfs(
    state: State<'_, AppState>,
    app: AppHandle,
    paths: Vec<String>,
    folder_id: Option<String>,
) -> Result<ImportBatchResult, ApiError> {
    let service = Arc::clone(&state.service);
    let worker = state.worker.clone();
    Ok(tokio::task::spawn_blocking(move || {
        let total = u32::try_from(paths.len()).unwrap_or(u32::MAX);
        let mut batch = ImportBatchResult::default();
        let mut imported_ids = Vec::new();
        for path in paths {
            let mut result = service.import_pdfs(&[PathBuf::from(&path)], folder_id.as_deref());
            batch.imported += result.imported;
            batch.duplicates += result.duplicates;
            batch.failed += result.failed;
            for item in &result.items {
                if let Some(paper) = &item.paper {
                    match item.status {
                        ImportStatus::Imported => {
                            imported_ids.push(paper.id.clone());
                            paper_updated(&app, &paper.id, "imported");
                        }
                        ImportStatus::Duplicate => paper_updated(&app, &paper.id, "duplicate"),
                        ImportStatus::Failed => {}
                    }
                }
            }
            batch.items.append(&mut result.items);
            emit(
                &app,
                &ImportProgressEvent {
                    completed: batch.imported + batch.duplicates + batch.failed,
                    total,
                    current_file: path,
                },
            );
        }
        worker.enqueue_papers(imported_ids);
        batch
    })
    .await
    .map_err(|error| PaperError::Io(io::Error::other(error)))?)
}

#[tauri::command]
#[specta::specta]
pub fn list_papers(
    state: State<'_, AppState>,
    query: PaperListQuery,
) -> Result<PaperListResponse, ApiError> {
    Ok(state.service.list_papers(&query)?)
}

#[tauri::command]
#[specta::specta]
pub fn get_paper_detail(
    state: State<'_, AppState>,
    paper_id: String,
) -> Result<PaperDetail, ApiError> {
    Ok(state.service.get_paper(&paper_id)?)
}

#[tauri::command]
#[specta::specta]
pub fn update_paper_metadata(
    state: State<'_, AppState>,
    app: AppHandle,
    paper_id: String,
    patch: PaperMetadataPatch,
) -> Result<PaperDetail, ApiError> {
    let paper = state.service.patch_paper_metadata(&paper_id, &patch)?;
    paper_updated(&app, &paper_id, "metadata");
    Ok(paper)
}

#[tauri::command]
#[specta::specta]
pub async fn enrich_paper_metadata(
    state: State<'_, AppState>,
    app: AppHandle,
    paper_id: String,
    identifier: Option<MetadataIdentifier>,
    force: bool,
) -> Result<PaperDetail, ApiError> {
    let paper = state
        .service
        .enrich_paper_metadata(&paper_id, identifier, force)
        .await?;
    paper_updated(&app, &paper_id, "enriched");
    Ok(paper)
}

#[tauri::command]
#[specta::specta]
pub async fn reindex_paper(
    state: State<'_, AppState>,
    app: AppHandle,
    paper_id: String,
) -> Result<PaperDetail, ApiError> {
    Ok(index_paper(Arc::clone(&state.service), &app, &paper_id).await?)
}

#[tauri::command]
#[specta::specta]
pub fn update_reading_progress(
    state: State<'_, AppState>,
    paper_id: String,
    page: u32,
    scroll: f64,
    read_status: Option<ReadStatus>,
) -> Result<PaperDetail, ApiError> {
    let paper = state
        .service
        .update_reading_progress(&paper_id, page, scroll)?;
    if read_status.is_some_and(|status| status != paper.read_status) {
        return Ok(state.service.patch_paper_metadata(
            &paper_id,
            &PaperMetadataPatch {
                read_status,
                ..PaperMetadataPatch::default()
            },
        )?);
    }
    Ok(paper)
}

#[tauri::command]
#[specta::specta]
pub fn delete_papers(
    state: State<'_, AppState>,
    app: AppHandle,
    paper_ids: Vec<String>,
    permanent: bool,
) -> Result<(), ApiError> {
    let mut seen = std::collections::HashSet::new();
    for paper_id in paper_ids.iter().filter(|id| seen.insert(*id)) {
        if permanent {
            state.service.permanently_delete_paper(paper_id)?;
        } else {
            state.service.soft_delete_paper(paper_id)?;
        }
        paper_updated(&app, paper_id, "deleted");
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn restore_papers(
    state: State<'_, AppState>,
    app: AppHandle,
    paper_ids: Vec<String>,
) -> Result<(), ApiError> {
    let mut seen = std::collections::HashSet::new();
    for paper_id in paper_ids.iter().filter(|id| seen.insert(*id)) {
        state.service.restore_paper(paper_id)?;
        paper_updated(&app, paper_id, "restored");
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn export_bibtex(
    state: State<'_, AppState>,
    paper_ids: Vec<String>,
) -> Result<String, ApiError> {
    Ok(state.service.export_bibtex(&paper_ids)?)
}
