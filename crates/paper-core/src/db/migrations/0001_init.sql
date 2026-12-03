-- PaperReader Schema v1: Local-first managed library + FTS5 search
-- All core entities use UUID primary keys, Unix-ms timestamps, and soft delete (deleted_at)
-- to support future multi-device incremental sync (Desktop <-> Tablet <-> Mobile).

CREATE TABLE IF NOT EXISTS papers (
    id                TEXT PRIMARY KEY,
    file_hash         TEXT NOT NULL UNIQUE,
    file_size         INTEGER NOT NULL,
    original_filename TEXT NOT NULL,
    title             TEXT NOT NULL,
    authors_json      TEXT NOT NULL DEFAULT '[]',
    abstract_text     TEXT,
    venue             TEXT,
    year              INTEGER,
    doi               TEXT,
    arxiv_id          TEXT,
    url               TEXT,
    page_count        INTEGER NOT NULL DEFAULT 0,
    read_status       TEXT NOT NULL DEFAULT 'unread' CHECK (read_status IN ('unread', 'reading', 'read')),
    last_read_page    INTEGER NOT NULL DEFAULT 1,
    last_read_scroll  REAL NOT NULL DEFAULT 0.0,
    starred           INTEGER NOT NULL DEFAULT 0,
    metadata_status   TEXT NOT NULL DEFAULT 'pending' CHECK (metadata_status IN ('pending', 'enriched', 'manual', 'failed')),
    fulltext_status   TEXT NOT NULL DEFAULT 'pending' CHECK (fulltext_status IN ('pending', 'indexed', 'failed')),
    added_at          INTEGER NOT NULL,
    updated_at        INTEGER NOT NULL,
    deleted_at        INTEGER
);

CREATE INDEX IF NOT EXISTS idx_papers_doi ON papers(doi);
CREATE INDEX IF NOT EXISTS idx_papers_arxiv ON papers(arxiv_id);
CREATE INDEX IF NOT EXISTS idx_papers_updated ON papers(updated_at);
CREATE INDEX IF NOT EXISTS idx_papers_deleted ON papers(deleted_at);

CREATE TABLE IF NOT EXISTS folders (
    id          TEXT PRIMARY KEY,
    parent_id   TEXT REFERENCES folders(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    deleted_at  INTEGER
);

CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id);

CREATE TABLE IF NOT EXISTS paper_folders (
    paper_id    TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    folder_id   TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
    added_at    INTEGER NOT NULL,
    PRIMARY KEY (paper_id, folder_id)
);

CREATE INDEX IF NOT EXISTS idx_paper_folders_folder ON paper_folders(folder_id);

CREATE TABLE IF NOT EXISTS tags (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    color       TEXT NOT NULL DEFAULT '#64748b',
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    deleted_at  INTEGER
);

CREATE TABLE IF NOT EXISTS paper_tags (
    paper_id    TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (paper_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_paper_tags_tag ON paper_tags(tag_id);

CREATE TABLE IF NOT EXISTS paper_pages_text (
    paper_id    TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    page_num    INTEGER NOT NULL,
    content     TEXT NOT NULL,
    PRIMARY KEY (paper_id, page_num)
);

CREATE VIRTUAL TABLE IF NOT EXISTS papers_fts USING fts5(
    paper_id UNINDEXED,
    page_num UNINDEXED,
    title,
    authors,
    body,
    tokenize = 'unicode61 remove_diacritics 2'
);
