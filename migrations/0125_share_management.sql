PRAGMA foreign_keys = ON;

ALTER TABLE notebook_shares ADD COLUMN expires_at TEXT;
ALTER TABLE notebook_shares ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notebook_shares ADD COLUMN last_viewed_at TEXT;

CREATE INDEX idx_notebook_shares_workspace_expiry
  ON notebook_shares(workspace_id, expires_at, updated_at DESC);

ALTER TABLE internal_memo_shares RENAME TO internal_memo_shares_legacy;

CREATE TABLE internal_memo_shares (
  id TEXT PRIMARY KEY,
  memo_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  target_user_id TEXT NOT NULL,
  permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'download')),
  expires_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TEXT,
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

INSERT INTO internal_memo_shares (
  id, memo_id, workspace_id, target_user_id, permission, expires_at,
  view_count, last_viewed_at, created_by, created_at, updated_at
)
SELECT
  id, memo_id, workspace_id, target_user_id, permission, NULL,
  0, NULL, created_by, created_at, updated_at
FROM internal_memo_shares_legacy;

DROP TABLE internal_memo_shares_legacy;

CREATE INDEX idx_internal_memo_shares_target
  ON internal_memo_shares(target_user_id, updated_at DESC, memo_id);

CREATE INDEX idx_internal_memo_shares_workspace_memo
  ON internal_memo_shares(workspace_id, memo_id, updated_at DESC);

CREATE INDEX idx_internal_memo_shares_expiry
  ON internal_memo_shares(target_user_id, expires_at, updated_at DESC);

ALTER TABLE internal_notebook_shares RENAME TO internal_notebook_shares_legacy;

CREATE TABLE internal_notebook_shares (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  target_user_id TEXT NOT NULL,
  permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'download')),
  expires_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TEXT,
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

INSERT INTO internal_notebook_shares (
  id, notebook_id, workspace_id, target_user_id, permission, expires_at,
  view_count, last_viewed_at, created_by, created_at, updated_at
)
SELECT
  id, notebook_id, workspace_id, target_user_id, permission, NULL,
  0, NULL, created_by, created_at, updated_at
FROM internal_notebook_shares_legacy;

DROP TABLE internal_notebook_shares_legacy;

CREATE INDEX idx_internal_notebook_shares_target
  ON internal_notebook_shares(target_user_id, updated_at DESC, notebook_id);

CREATE INDEX idx_internal_notebook_shares_workspace_notebook
  ON internal_notebook_shares(workspace_id, notebook_id, updated_at DESC);

CREATE INDEX idx_internal_notebook_shares_expiry
  ON internal_notebook_shares(target_user_id, expires_at, updated_at DESC);

ALTER TABLE internal_asset_shares RENAME TO internal_asset_shares_legacy;

CREATE TABLE internal_asset_shares (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  resource_id TEXT,
  folder_id TEXT,
  target_user_id TEXT NOT NULL,
  permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'download')),
  expires_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (resource_id) REFERENCES resources(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (folder_id) REFERENCES resource_folders(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (target_user_id) REFERENCES users(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  CHECK ((resource_id IS NOT NULL) <> (folder_id IS NOT NULL))
);

INSERT INTO internal_asset_shares (
  id, workspace_id, resource_id, folder_id, target_user_id, permission,
  expires_at, view_count, last_viewed_at, created_by, created_at, updated_at
)
SELECT
  id, workspace_id, resource_id, folder_id, target_user_id, permission,
  NULL, 0, NULL, created_by, created_at, updated_at
FROM internal_asset_shares_legacy;

DROP TABLE internal_asset_shares_legacy;

CREATE UNIQUE INDEX idx_internal_asset_shares_resource_target
  ON internal_asset_shares(resource_id, target_user_id)
  WHERE resource_id IS NOT NULL;

CREATE UNIQUE INDEX idx_internal_asset_shares_folder_target
  ON internal_asset_shares(folder_id, target_user_id)
  WHERE folder_id IS NOT NULL;

CREATE INDEX idx_internal_asset_shares_target
  ON internal_asset_shares(target_user_id, updated_at DESC, id);

CREATE INDEX idx_internal_asset_shares_workspace_resource
  ON internal_asset_shares(workspace_id, resource_id, updated_at DESC);

CREATE INDEX idx_internal_asset_shares_workspace_folder
  ON internal_asset_shares(workspace_id, folder_id, updated_at DESC);

CREATE INDEX idx_internal_asset_shares_expiry
  ON internal_asset_shares(target_user_id, expires_at, updated_at DESC);
