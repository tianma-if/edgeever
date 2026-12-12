PRAGMA foreign_keys = ON;

ALTER TABLE asset_shares ADD COLUMN slug TEXT;

CREATE UNIQUE INDEX idx_asset_shares_slug
  ON asset_shares(slug)
  WHERE slug IS NOT NULL;

-- Keep a released attachment address bound to its first workspace, matching
-- note shares so an old link cannot later resolve to another tenant's file.
CREATE TABLE asset_share_slug_claims (
  slug TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE TABLE internal_asset_shares (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  resource_id TEXT,
  folder_id TEXT,
  target_user_id TEXT NOT NULL,
  permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((resource_id IS NOT NULL) <> (folder_id IS NOT NULL)),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (resource_id) REFERENCES resources(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (folder_id) REFERENCES resource_folders(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (target_user_id) REFERENCES users(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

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