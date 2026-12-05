PRAGMA foreign_keys = ON;

CREATE TABLE internal_memo_shares (
  id TEXT PRIMARY KEY,
  memo_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  target_user_id TEXT NOT NULL,
  permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (memo_id) REFERENCES memos(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (target_user_id) REFERENCES users(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  UNIQUE (memo_id, target_user_id)
);

CREATE INDEX idx_internal_memo_shares_target
  ON internal_memo_shares(target_user_id, updated_at DESC, memo_id);

CREATE INDEX idx_internal_memo_shares_workspace_memo
  ON internal_memo_shares(workspace_id, memo_id, updated_at DESC);

CREATE TABLE internal_notebook_shares (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  target_user_id TEXT NOT NULL,
  permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (notebook_id) REFERENCES notebooks(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (target_user_id) REFERENCES users(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  UNIQUE (notebook_id, target_user_id)
);

CREATE INDEX idx_internal_notebook_shares_target
  ON internal_notebook_shares(target_user_id, updated_at DESC, notebook_id);

CREATE INDEX idx_internal_notebook_shares_workspace_notebook
  ON internal_notebook_shares(workspace_id, notebook_id, updated_at DESC);
