-- Add segmented_version + segmented text columns for zero-downtime Chinese FTS5 backfill.
ALTER TABLE memo_search_documents ADD COLUMN segmented_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE memo_search_documents ADD COLUMN segmented_title TEXT NOT NULL DEFAULT '';
ALTER TABLE memo_search_documents ADD COLUMN segmented_content_text TEXT NOT NULL DEFAULT '';
ALTER TABLE memo_search_documents ADD COLUMN segmented_tags TEXT NOT NULL DEFAULT '';

CREATE INDEX idx_memo_search_documents_segmented_version_id
  ON memo_search_documents (segmented_version, id);

DROP TRIGGER trg_memo_search_documents_insert;
DROP TRIGGER trg_memo_search_documents_delete;
DROP TRIGGER trg_memo_search_documents_update;

-- Keep triggers on one physical line for remote D1 compatibility.
CREATE TRIGGER trg_memo_search_documents_insert AFTER INSERT ON memo_search_documents BEGIN INSERT INTO memos_fts (rowid, memo_id, title, content_text, tags) VALUES (NEW.id, NEW.memo_id, CASE WHEN NEW.segmented_version > 0 THEN NEW.segmented_title ELSE NEW.title END, CASE WHEN NEW.segmented_version > 0 THEN NEW.segmented_content_text ELSE NEW.content_text END, CASE WHEN NEW.segmented_version > 0 THEN NEW.segmented_tags ELSE NEW.tags END); END;
CREATE TRIGGER trg_memo_search_documents_delete AFTER DELETE ON memo_search_documents BEGIN INSERT INTO memos_fts (memos_fts, rowid, memo_id, title, content_text, tags) VALUES ('delete', OLD.id, OLD.memo_id, CASE WHEN OLD.segmented_version > 0 THEN OLD.segmented_title ELSE OLD.title END, CASE WHEN OLD.segmented_version > 0 THEN OLD.segmented_content_text ELSE OLD.content_text END, CASE WHEN OLD.segmented_version > 0 THEN OLD.segmented_tags ELSE OLD.tags END); END;
CREATE TRIGGER trg_memo_search_documents_update AFTER UPDATE ON memo_search_documents BEGIN INSERT INTO memos_fts (memos_fts, rowid, memo_id, title, content_text, tags) VALUES ('delete', OLD.id, OLD.memo_id, CASE WHEN OLD.segmented_version > 0 THEN OLD.segmented_title ELSE OLD.title END, CASE WHEN OLD.segmented_version > 0 THEN OLD.segmented_content_text ELSE OLD.content_text END, CASE WHEN OLD.segmented_version > 0 THEN OLD.segmented_tags ELSE OLD.tags END); INSERT INTO memos_fts (rowid, memo_id, title, content_text, tags) VALUES (NEW.id, NEW.memo_id, CASE WHEN NEW.segmented_version > 0 THEN NEW.segmented_title ELSE NEW.title END, CASE WHEN NEW.segmented_version > 0 THEN NEW.segmented_content_text ELSE NEW.content_text END, CASE WHEN NEW.segmented_version > 0 THEN NEW.segmented_tags ELSE NEW.tags END); END;
