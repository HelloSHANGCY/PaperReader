mod commands;
mod events;
mod protocol;
mod state;
mod worker;

use std::{path::PathBuf, sync::Arc};

use paper_core::LibraryService;
use tauri::Manager;
use tauri_specta::{collect_commands, collect_events, ErrorHandlingMode};

use commands::{folders, library, papers, search, tags};
use events::{ImportProgressEvent, PaperIndexedEvent, PaperUpdatedEvent};
use state::AppState;
use worker::BackgroundWorker;

pub fn run() {
    let bindings = tauri_specta::Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            papers::import_pdfs,
            papers::list_papers,
            papers::get_paper_detail,
            papers::update_paper_metadata,
            papers::enrich_paper_metadata,
            papers::reindex_paper,
            papers::update_reading_progress,
            papers::delete_papers,
            papers::restore_papers,
            papers::export_bibtex,
            folders::list_folders,
            folders::create_folder,
            folders::rename_folder,
            folders::move_folder,
            folders::delete_folder,
            folders::set_paper_folders,
            folders::assign_paper_to_folders,
            tags::list_tags,
            tags::create_tag,
            tags::update_tag,
            tags::delete_tag,
            tags::set_paper_tags,
            search::search_library,
            library::get_library_stats,
            library::get_library_root,
        ])
        .events(collect_events![
            PaperUpdatedEvent,
            PaperIndexedEvent,
            ImportProgressEvent,
        ])
        .error_handling(ErrorHandlingMode::Throw);

    #[cfg(debug_assertions)]
    bindings
        .export(
            specta_typescript::Typescript::default(),
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/bindings.ts"),
        )
        .expect("Failed to export PaperReader's TypeScript bindings");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("paper-pdf", protocol::handle_request)
        .invoke_handler(bindings.invoke_handler())
        .setup(move |app| {
            let library_root = match std::env::var_os("PAPERREADER_LIBRARY_DIR") {
                Some(path) => PathBuf::from(path),
                None => app.path().app_data_dir()?.join("library"),
            };
            let service = Arc::new(LibraryService::open(library_root.clone())?);
            bindings.mount_events(app);
            let worker = BackgroundWorker::start(Arc::clone(&service), app.handle().clone());
            app.manage(AppState {
                service,
                worker,
                library_root,
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Failed to run PaperReader");
}
