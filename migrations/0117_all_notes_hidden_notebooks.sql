CREATE TABLE all_notes_hidden_notebooks (
  user_id TEXT NOT NULL,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (user_id, notebook_id)
) WITHOUT ROWID;

CREATE INDEX idx_memos_all_notes_updated ON memos(workspace_id, is_pinned, updated_at, id) WHERE is_deleted = 0;
CREATE INDEX idx_memos_all_notes_created ON memos(workspace_id, is_pinned, created_at, id) WHERE is_deleted = 0;
