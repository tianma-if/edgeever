-- Build indexes on an empty projection. Existing memo rows are visited in
-- primary-key batches. New writes maintain their entry in the same transaction.
CREATE TABLE memo_title_feed (
  id TEXT PRIMARY KEY REFERENCES memos(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL, notebook_id TEXT NOT NULL, is_pinned INTEGER NOT NULL,
  sort_key TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX memo_title_workspace_asc ON memo_title_feed(workspace_id, is_pinned DESC, sort_key, updated_at DESC, id DESC);
CREATE INDEX memo_title_workspace_desc ON memo_title_feed(workspace_id, is_pinned DESC, sort_key DESC, updated_at DESC, id DESC);
CREATE INDEX memo_title_notebook_asc ON memo_title_feed(workspace_id, notebook_id, is_pinned DESC, sort_key, updated_at DESC, id DESC);
CREATE INDEX memo_title_notebook_desc ON memo_title_feed(workspace_id, notebook_id, is_pinned DESC, sort_key DESC, updated_at DESC, id DESC);

CREATE TABLE memo_title_backfill (id INTEGER PRIMARY KEY, after_id TEXT);
INSERT INTO memo_title_backfill SELECT 1,NULL WHERE EXISTS(SELECT 1 FROM memos LIMIT 1);

CREATE TRIGGER memo_title_insert AFTER INSERT ON memos WHEN NEW.is_deleted=0 BEGIN INSERT INTO memo_title_feed SELECT NEW.id,NEW.workspace_id,NEW.notebook_id,NEW.is_pinned,k.sort_key,NEW.updated_at FROM memo_title_keys k WHERE k.id=NEW.id; END;
CREATE TRIGGER memo_title_update AFTER UPDATE OF title,workspace_id,notebook_id,is_pinned,updated_at,is_deleted ON memos BEGIN DELETE FROM memo_title_feed WHERE id=OLD.id AND NEW.is_deleted<>0; INSERT INTO memo_title_feed SELECT NEW.id,NEW.workspace_id,NEW.notebook_id,NEW.is_pinned,k.sort_key,NEW.updated_at FROM memo_title_keys k WHERE k.id=NEW.id AND NEW.is_deleted=0 ON CONFLICT(id) DO UPDATE SET workspace_id=excluded.workspace_id,notebook_id=excluded.notebook_id,is_pinned=excluded.is_pinned,sort_key=excluded.sort_key,updated_at=excluded.updated_at; END;
