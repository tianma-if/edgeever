PRAGMA foreign_keys = ON;

ALTER TABLE connector_bindings
  ADD COLUMN sync_mode TEXT NOT NULL DEFAULT 'pull' CHECK (sync_mode IN ('pull', 'push', 'bidirectional'));

UPDATE connector_bindings
SET sync_mode = direction
WHERE direction IN ('pull', 'push');

ALTER TABLE connector_memo_links
  ADD COLUMN sync_state TEXT NOT NULL DEFAULT 'synced' CHECK (sync_state IN ('synced', 'conflict', 'error'));

ALTER TABLE connector_memo_links
  ADD COLUMN last_error TEXT;

ALTER TABLE connector_memo_links
  ADD COLUMN conflict_remote_revision TEXT;

ALTER TABLE connector_memo_links
  ADD COLUMN conflict_detected_at TEXT;

CREATE INDEX idx_connector_memo_links_workspace_binding
  ON connector_memo_links(workspace_id, binding_id, updated_at DESC);

ALTER TABLE connector_runs
  ADD COLUMN items_pushed INTEGER NOT NULL DEFAULT 0;

ALTER TABLE connector_runs
  ADD COLUMN items_conflicted INTEGER NOT NULL DEFAULT 0;
