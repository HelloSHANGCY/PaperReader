# PaperReader — Engineering & AI Coding Conventions

This repository implements **PaperReader**, a local-first, cross-platform academic literature reader built with **Tauri 2 + React 19 + TypeScript + Rust (`crates/paper-core`)**.

## Architectural Boundaries (Must Follow)

1. **`crates/paper-core` is 100% UI- and Tauri-agnostic.**
   - Never depend on `tauri` or GUI crates inside `crates/paper-core`.
   - All domain logic (SQLite storage, migrations, SHA-256 managed file store, FTS5 search, PDF text extraction, DOI/arXiv metadata enrichment, BibTeX export) lives here and must be covered by `cargo test -p paper-core`.
2. **`src-tauri` is a thin platform glue layer.**
   - Commands in `src-tauri/src/commands/` delegate immediately to `paper_core::LibraryService`.
   - Never put raw SQL queries inside `src-tauri`.
   - Every IPC command and payload type uses `specta::Type` + `tauri-specta` so `src/bindings.ts` stays the single source of truth for frontend ↔ backend types.
3. **Frontend feature isolation & PDF adapter boundary.**
   - All `pdfjs-dist` calls stay strictly inside `src/core/pdf/`. UI components under `src/features/reader/` interact only with `src/core/pdf/` abstractions.
   - All annotation / scroll coordinates stored or exchanged across layers use normalized `[0.0, 1.0]` coordinates relative to page dimensions so Desktop, Tablet, and Mobile stay pixel-independent.
   - Keep layout shells (`src/layouts/`) decoupled from feature business components (`src/features/`) so future Tablet/Mobile shells reuse the same feature views.
4. **Managed storage & soft-delete invariants.**
   - Original PDFs are immutable content-addressed blobs under `<LibraryRoot>/storage/pdfs/<hash[0..2]>/<hash>.pdf`.
   - Core entities (`papers`, `folders`, `tags`) use UUID primary keys, `updated_at` timestamps (Unix ms), and `deleted_at` soft deletes for future multi-device sync.

## Verification Commands

Before finishing any change, run:
- Rust core tests & lint: `cargo test -p paper-core && cargo clippy -p paper-core -- -D warnings`
- Full Rust check (when Tauri system libs are available): `cargo check --workspace`
- Frontend typecheck, unit tests & production build: `npm run typecheck && npm test && npm run build`
