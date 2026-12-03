use std::{io, sync::Arc};

use paper_core::{FulltextStatus, LibraryService, MetadataStatus, PaperDetail, PaperError};
use tauri::AppHandle;
use tokio::{sync::mpsc, task::spawn_blocking};

use crate::events::{emit, paper_updated, PaperIndexedEvent};

struct WorkerJob {
    paper_id: String,
}

#[derive(Clone)]
pub struct BackgroundWorker {
    sender: mpsc::UnboundedSender<WorkerJob>,
}

impl BackgroundWorker {
    pub fn start(service: Arc<LibraryService>, app: AppHandle) -> Self {
        let (sender, mut receiver) = mpsc::unbounded_channel::<WorkerJob>();
        tauri::async_runtime::spawn(async move {
            while let Some(WorkerJob { paper_id }) = receiver.recv().await {
                let paper = match index_paper(Arc::clone(&service), &app, &paper_id).await {
                    Ok(paper) => paper,
                    Err(error) => {
                        tracing::warn!(%paper_id, %error, "Could not index PDF");
                        continue;
                    }
                };

                if paper.metadata_status != MetadataStatus::Manual
                    && (paper.doi.is_some() || paper.arxiv_id.is_some())
                {
                    match service.enrich_paper_metadata(&paper_id, None, false).await {
                        Ok(_) => paper_updated(&app, &paper_id, "enriched"),
                        Err(error) => {
                            tracing::warn!(%paper_id, %error, "Could not enrich paper metadata");
                        }
                    }
                }
            }
        });
        Self { sender }
    }

    pub fn enqueue_papers(&self, paper_ids: Vec<String>) {
        for paper_id in paper_ids {
            if self.sender.send(WorkerJob { paper_id }).is_err() {
                tracing::warn!("Could not enqueue papers because the indexing worker stopped");
                break;
            }
        }
    }
}

pub(crate) async fn index_paper(
    service: Arc<LibraryService>,
    app: &AppHandle,
    paper_id: &str,
) -> paper_core::Result<PaperDetail> {
    let id = paper_id.to_owned();
    let result = spawn_blocking(move || {
        service.process_paper_indexing(&id).map_err(|error| {
            let page_count = service.get_paper(&id).map_or(0, |paper| paper.page_count);
            (error, page_count)
        })
    })
    .await
    .unwrap_or_else(|error| Err((PaperError::Io(io::Error::other(error)), 0)));

    let (status, page_count, error) = match &result {
        Ok(paper) => (FulltextStatus::Indexed, paper.page_count, None),
        Err((error, page_count)) => (FulltextStatus::Failed, *page_count, Some(error.to_string())),
    };
    emit(
        app,
        &PaperIndexedEvent {
            paper_id: paper_id.into(),
            status,
            page_count,
            error,
        },
    );
    paper_updated(app, paper_id, "indexed");
    result.map_err(|(error, _)| error)
}
