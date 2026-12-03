-- Keep a deletion durable until its managed blob has been removed.
CREATE TABLE IF NOT EXISTS pending_blob_deletions (
    paper_id TEXT PRIMARY KEY,
    file_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_blob_deletions_hash ON pending_blob_deletions(file_hash);
