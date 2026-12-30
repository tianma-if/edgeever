ALTER TABLE resources ADD COLUMN source_modified_at TEXT;
ALTER TABLE resource_uploads ADD COLUMN source_modified_at TEXT;
ALTER TABLE pending_resources ADD COLUMN source_modified_at TEXT;
