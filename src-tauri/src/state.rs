use std::{path::PathBuf, sync::Arc};

use paper_core::LibraryService;

use crate::worker::BackgroundWorker;

pub struct AppState {
    pub service: Arc<LibraryService>,
    pub worker: BackgroundWorker,
    pub library_root: PathBuf,
}
