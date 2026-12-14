PRAGMA foreign_keys = ON;

CREATE TABLE resource_folders (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  name_key TEXT NOT NULL CHECK (length(trim(name_key)) > 0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT,
  CHECK (parent_id IS NULL OR parent_id <> id),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES resource_folders(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX idx_resource_folders_workspace_root
  ON resource_folders(workspace_id)
  WHERE parent_id IS NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX idx_resource_folders_active_name
  ON resource_folders(workspace_id, parent_id, name_key)
  WHERE parent_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX idx_resource_folders_parent
  ON resource_folders(workspace_id, parent_id, deleted_at, name_key);

CREATE TRIGGER trg_resource_folders_parent_guard_insert
BEFORE INSERT ON resource_folders
WHEN NEW.parent_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM resource_folders parent
  WHERE parent.id = NEW.parent_id
    AND parent.workspace_id = NEW.workspace_id
    AND parent.deleted_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'resource folder parent must be active and in the same workspace');
END;

CREATE TRIGGER trg_resource_folders_parent_guard_update
BEFORE UPDATE OF parent_id, workspace_id ON resource_folders
WHEN NEW.parent_id IS NOT NULL AND (
  NEW.parent_id = NEW.id
  OR NOT EXISTS (
    SELECT 1 FROM resource_folders parent
    WHERE parent.id = NEW.parent_id
      AND parent.workspace_id = NEW.workspace_id
      AND parent.deleted_at IS NULL
  )
  OR EXISTS (
    WITH RECURSIVE descendants(id) AS (
      SELECT id FROM resource_folders WHERE parent_id = NEW.id AND deleted_at IS NULL
      UNION
      SELECT child.id
      FROM resource_folders child
      INNER JOIN descendants parent ON child.parent_id = parent.id
      WHERE child.deleted_at IS NULL
    )
    SELECT 1 FROM descendants WHERE id = NEW.parent_id
  )
)
BEGIN
  SELECT RAISE(ABORT, 'resource folder cannot move into itself or a descendant');
END;

INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
SELECT 'rf_root_' || id, id, NULL, '附件', '附件'
FROM workspaces;

DROP TRIGGER IF EXISTS trg_backup_resources_insert;
DROP TRIGGER IF EXISTS trg_backup_resources_update;
DROP TRIGGER IF EXISTS trg_backup_resources_delete;

-- 0118 introduces resource_download_tokens with a foreign key to resources.
-- Preserve its rows while rebuilding resources so the recreated foreign key
-- keeps pointing at the final table.
CREATE TABLE resource_download_tokens_legacy AS
  SELECT * FROM resource_download_tokens;
DROP TABLE resource_download_tokens;

CREATE TABLE resources_next (
  id TEXT PRIMARY KEY,
  public_code TEXT NOT NULL DEFAULT (lower(hex(randomblob(16))))
    CHECK (length(public_code) BETWEEN 8 AND 32 AND public_code NOT GLOB '*[^a-z0-9]*'),
  workspace_id TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  memo_id TEXT,
  original_memo_id TEXT,
  bucket_name TEXT NOT NULL DEFAULT 'edgeever-resources',
  object_key TEXT NOT NULL,
  storage_config_id TEXT NOT NULL DEFAULT 'builtin',
  kind TEXT NOT NULL CHECK (kind IN ('image', 'attachment')),
  asset_category TEXT NOT NULL CHECK (asset_category IN ('image', 'document', 'other')),
  mime_type TEXT,
  filename TEXT,
  name_key TEXT NOT NULL,
  byte_size INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
  sha256 TEXT,
  width INTEGER CHECK (width IS NULL OR width > 0),
  height INTEGER CHECK (height IS NULL OR height > 0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (folder_id) REFERENCES resource_folders(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,
  FOREIGN KEY (memo_id) REFERENCES memos(id)
    ON UPDATE CASCADE
    ON DELETE SET NULL,
  FOREIGN KEY (original_memo_id) REFERENCES memos(id)
    ON UPDATE CASCADE
    ON DELETE SET NULL,
  UNIQUE (bucket_name, object_key)
);

WITH ranked AS (
  SELECT
    r.*,
    m.workspace_id AS resource_workspace_id,
    COALESCE(NULLIF(trim(r.filename), ''), r.id) AS base_name,
    ROW_NUMBER() OVER (
      PARTITION BY m.workspace_id, lower(trim(COALESCE(NULLIF(r.filename, ''), r.id)))
      ORDER BY r.created_at ASC, r.id ASC
    ) AS duplicate_index
  FROM resources r
  INNER JOIN memos m ON m.id = r.memo_id
), named AS (
  SELECT
    ranked.*,
    CASE
      WHEN duplicate_index = 1 THEN base_name
      ELSE base_name || ' [' || id || ']'
    END AS migrated_name
  FROM ranked
)
INSERT INTO resources_next (
  id, workspace_id, folder_id, memo_id, original_memo_id, bucket_name, object_key,
  storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size,
  sha256, width, height, revision, metadata_json, is_deleted, created_at, updated_at, deleted_at
)
SELECT
  id,
  resource_workspace_id,
  'rf_root_' || resource_workspace_id,
  memo_id,
  original_memo_id,
  bucket_name,
  object_key,
  storage_config_id,
  kind,
  CASE
    WHEN kind = 'image' THEN 'image'
    WHEN lower(COALESCE(mime_type, '')) LIKE 'image/%'
      OR lower(COALESCE(filename, '')) GLOB '*.png'
      OR lower(COALESCE(filename, '')) GLOB '*.jpg'
      OR lower(COALESCE(filename, '')) GLOB '*.jpeg'
      OR lower(COALESCE(filename, '')) GLOB '*.gif'
      OR lower(COALESCE(filename, '')) GLOB '*.webp'
      OR lower(COALESCE(filename, '')) GLOB '*.avif'
      OR lower(COALESCE(filename, '')) GLOB '*.svg'
      OR lower(COALESCE(filename, '')) GLOB '*.bmp'
      OR lower(COALESCE(filename, '')) GLOB '*.ico'
    THEN 'image'
    WHEN lower(COALESCE(mime_type, '')) LIKE 'text/%'
      OR lower(COALESCE(mime_type, '')) LIKE '%pdf%'
      OR lower(COALESCE(mime_type, '')) LIKE '%word%'
      OR lower(COALESCE(mime_type, '')) LIKE '%excel%'
      OR lower(COALESCE(mime_type, '')) LIKE '%spreadsheet%'
      OR lower(COALESCE(mime_type, '')) LIKE '%presentation%'
      OR lower(COALESCE(mime_type, '')) LIKE '%powerpoint%'
      OR lower(COALESCE(mime_type, '')) LIKE '%keynote%'
      OR lower(COALESCE(mime_type, '')) LIKE '%json%'
      OR lower(COALESCE(mime_type, '')) LIKE '%xml%'
      OR lower(COALESCE(mime_type, '')) LIKE '%javascript%'
      OR lower(COALESCE(mime_type, '')) LIKE '%typescript%'
      OR lower(COALESCE(mime_type, '')) LIKE '%yaml%'
      OR lower(COALESCE(mime_type, '')) LIKE '%mobipocket%'
      OR lower(COALESCE(filename, '')) GLOB '*.pdf'
      OR lower(COALESCE(filename, '')) GLOB '*.md'
      OR lower(COALESCE(filename, '')) GLOB '*.txt'
      OR lower(COALESCE(filename, '')) GLOB '*.csv'
      OR lower(COALESCE(filename, '')) GLOB '*.doc*'
      OR lower(COALESCE(filename, '')) GLOB '*.xls*'
      OR lower(COALESCE(filename, '')) GLOB '*.ppt*'
      OR lower(COALESCE(filename, '')) GLOB '*.odt'
      OR lower(COALESCE(filename, '')) GLOB '*.rtf'
      OR lower(COALESCE(filename, '')) GLOB '*.odp'
      OR lower(COALESCE(filename, '')) GLOB '*.keynote'
      OR lower(COALESCE(filename, '')) GLOB '*.mobi'
      OR lower(COALESCE(filename, '')) GLOB '*.azw'
      OR lower(COALESCE(filename, '')) GLOB '*.azw3'
      OR lower(COALESCE(filename, '')) GLOB '*.fb2'
      OR lower(COALESCE(filename, '')) GLOB '*.djvu'
      OR lower(COALESCE(filename, '')) GLOB '*.js'
      OR lower(COALESCE(filename, '')) GLOB '*.jsx'
      OR lower(COALESCE(filename, '')) GLOB '*.ts'
      OR lower(COALESCE(filename, '')) GLOB '*.tsx'
      OR lower(COALESCE(filename, '')) GLOB '*.py'
      OR lower(COALESCE(filename, '')) GLOB '*.java'
      OR lower(COALESCE(filename, '')) GLOB '*.go'
      OR lower(COALESCE(filename, '')) GLOB '*.rs'
      OR lower(COALESCE(filename, '')) GLOB '*.c'
      OR lower(COALESCE(filename, '')) GLOB '*.cpp'
      OR lower(COALESCE(filename, '')) GLOB '*.h'
      OR lower(COALESCE(filename, '')) GLOB '*.hpp'
      OR lower(COALESCE(filename, '')) GLOB '*.cs'
      OR lower(COALESCE(filename, '')) GLOB '*.swift'
      OR lower(COALESCE(filename, '')) GLOB '*.kt'
      OR lower(COALESCE(filename, '')) GLOB '*.kts'
      OR lower(COALESCE(filename, '')) GLOB '*.rb'
      OR lower(COALESCE(filename, '')) GLOB '*.php'
      OR lower(COALESCE(filename, '')) GLOB '*.lua'
      OR lower(COALESCE(filename, '')) GLOB '*.sql'
      OR lower(COALESCE(filename, '')) GLOB '*.toml'
      OR lower(COALESCE(filename, '')) GLOB '*.ini'
      OR lower(COALESCE(filename, '')) GLOB '*.conf'
      OR lower(COALESCE(filename, '')) GLOB '*.env'
      OR lower(COALESCE(filename, '')) GLOB '*.yaml'
      OR lower(COALESCE(filename, '')) GLOB '*.yml'
      OR lower(COALESCE(filename, '')) GLOB '*.html'
      OR lower(COALESCE(filename, '')) GLOB '*.css'
      OR lower(COALESCE(filename, '')) GLOB '*.scss'
      OR lower(COALESCE(filename, '')) GLOB '*.less'
      OR lower(COALESCE(filename, '')) GLOB '*.log'
      OR lower(COALESCE(filename, '')) GLOB '*.crash'
      OR lower(COALESCE(filename, '')) GLOB '*.out'
      OR lower(COALESCE(filename, '')) GLOB '*.trace'
      OR lower(COALESCE(filename, '')) GLOB '*.sh'
      OR lower(COALESCE(filename, '')) GLOB '*.bash'
      OR lower(COALESCE(filename, '')) GLOB '*.zsh'
      OR lower(COALESCE(filename, '')) GLOB '*.fish'
      OR lower(COALESCE(filename, '')) GLOB '*.bat'
      OR lower(COALESCE(filename, '')) GLOB '*.cmd'
      OR lower(COALESCE(filename, '')) GLOB '*.ps1'
      OR lower(COALESCE(filename, '')) GLOB '*.epub'
    THEN 'document'
    ELSE 'other'
  END,
  mime_type,
  migrated_name,
  lower(trim(migrated_name)),
  byte_size,
  sha256,
  width,
  height,
  1,
  metadata_json,
  is_deleted,
  created_at,
  updated_at,
  deleted_at
FROM named;
DROP TABLE resources;
ALTER TABLE resources_next RENAME TO resources;
CREATE UNIQUE INDEX idx_resources_public_code
  ON resources(public_code);


CREATE UNIQUE INDEX idx_resources_active_name
  ON resources(workspace_id, folder_id, name_key)
  WHERE is_deleted = 0;

CREATE INDEX idx_resources_workspace_folder
  ON resources(workspace_id, folder_id, is_deleted, created_at DESC, id);

CREATE INDEX idx_resources_workspace_category
  ON resources(workspace_id, asset_category, is_deleted, created_at DESC, id);

CREATE INDEX idx_resources_memo
  ON resources(memo_id, is_deleted, kind);

CREATE INDEX idx_resources_original_memo
  ON resources(original_memo_id);

CREATE INDEX idx_resources_object
  ON resources(bucket_name, object_key);

CREATE INDEX idx_resources_storage_config
  ON resources(storage_config_id, object_key);

CREATE TABLE resource_download_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'agent')),
  actor_id TEXT,
  api_token_id TEXT,
  session_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE
);

INSERT INTO resource_download_tokens (
  id, workspace_id, resource_id, token_hash, actor_type, actor_id, api_token_id,
  session_id, created_at, expires_at
)
SELECT
  id, workspace_id, resource_id, token_hash, actor_type, actor_id, api_token_id,
  session_id, created_at, expires_at
FROM resource_download_tokens_legacy;
DROP TABLE resource_download_tokens_legacy;

CREATE INDEX idx_resource_download_tokens_expires_at
  ON resource_download_tokens(expires_at);

CREATE INDEX idx_resource_download_tokens_workspace
  ON resource_download_tokens(workspace_id, expires_at);

CREATE TABLE memo_resource_references (
  memo_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (memo_id, resource_id),
  FOREIGN KEY (memo_id) REFERENCES memos(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (resource_id) REFERENCES resources(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE INDEX idx_memo_resource_references_resource
  ON memo_resource_references(resource_id, memo_id);

INSERT OR IGNORE INTO memo_resource_references (memo_id, resource_id, created_at)
SELECT memo_id, id, created_at
FROM resources
WHERE memo_id IS NOT NULL;

CREATE TABLE asset_shares (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  resource_id TEXT,
  folder_id TEXT,
  token TEXT NOT NULL UNIQUE,
  public_code TEXT NOT NULL UNIQUE CHECK (length(public_code) BETWEEN 3 AND 32 AND public_code NOT GLOB '*[^a-z0-9]*'),
  created_by TEXT,
  password_hash TEXT,
  password_encrypted TEXT,
  unlock_failed_count INTEGER NOT NULL DEFAULT 0,
  unlock_window_started_at TEXT,
  unlock_blocked_until TEXT,
  expires_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TEXT,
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
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_asset_shares_resource
  ON asset_shares(resource_id)
  WHERE resource_id IS NOT NULL;

CREATE UNIQUE INDEX idx_asset_shares_folder
  ON asset_shares(folder_id)
  WHERE folder_id IS NOT NULL;

CREATE INDEX idx_asset_shares_workspace
  ON asset_shares(workspace_id, updated_at DESC);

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

ALTER TABLE api_tokens ADD COLUMN resource_access_json TEXT;
ALTER TABLE api_tokens ADD COLUMN resource_access_level TEXT
  CHECK (resource_access_level IS NULL OR resource_access_level IN ('read', 'write'));
ALTER TABLE api_tokens ADD COLUMN resource_access_configured INTEGER NOT NULL DEFAULT 0
  CHECK (resource_access_configured IN (0, 1));

ALTER TABLE resource_upload_parts RENAME TO resource_upload_parts_legacy;
ALTER TABLE resource_uploads RENAME TO resource_uploads_legacy;

CREATE TABLE resource_uploads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  memo_id TEXT,
  folder_id TEXT NOT NULL,
  resource_id TEXT NOT NULL UNIQUE,
  storage_config_id TEXT NOT NULL,
  bucket_name TEXT NOT NULL,
  object_key TEXT NOT NULL,
  provider_upload_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'attachment')),
  mime_type TEXT NOT NULL,
  filename TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  part_size INTEGER NOT NULL CHECK (part_size > 0),
  part_count INTEGER NOT NULL CHECK (part_count > 0),
  restore_metadata_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  FOREIGN KEY (memo_id) REFERENCES memos(id) ON DELETE CASCADE,
  FOREIGN KEY (folder_id) REFERENCES resource_folders(id) ON DELETE CASCADE
);

INSERT INTO resource_uploads (
  id, workspace_id, memo_id, folder_id, resource_id, storage_config_id, bucket_name,
  object_key, provider_upload_id, kind, mime_type, filename, byte_size, part_size,
  part_count, restore_metadata_json, created_at, updated_at, expires_at
)
SELECT
  id, workspace_id, memo_id, 'rf_root_' || workspace_id, resource_id, storage_config_id,
  bucket_name, object_key, provider_upload_id, kind, mime_type, filename, byte_size,
  part_size, part_count, restore_metadata_json, created_at, updated_at, expires_at
FROM resource_uploads_legacy;

CREATE TABLE resource_upload_parts (
  upload_id TEXT NOT NULL,
  part_number INTEGER NOT NULL CHECK (part_number > 0),
  etag TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  created_at TEXT NOT NULL,
  PRIMARY KEY (upload_id, part_number),
  FOREIGN KEY (upload_id) REFERENCES resource_uploads(id) ON DELETE CASCADE
);

INSERT INTO resource_upload_parts (upload_id, part_number, etag, byte_size, created_at)
SELECT upload_id, part_number, etag, byte_size, created_at
FROM resource_upload_parts_legacy;

DROP TABLE resource_upload_parts_legacy;
DROP TABLE resource_uploads_legacy;

CREATE INDEX idx_resource_uploads_workspace
  ON resource_uploads(workspace_id, expires_at);

CREATE INDEX idx_resource_uploads_folder
  ON resource_uploads(folder_id, expires_at);

ALTER TABLE pending_resources ADD COLUMN folder_id TEXT;

UPDATE pending_resources
SET folder_id = (
  SELECT id FROM resource_folders
  WHERE workspace_id = pending_resources.workspace_id
    AND parent_id IS NULL
    AND deleted_at IS NULL
)
WHERE folder_id IS NULL;

CREATE INDEX idx_pending_resources_folder
  ON pending_resources(workspace_id, folder_id, expires_at);

-- Files and folders share one namespace. The partial indexes above enforce
-- uniqueness within each table; these guards cover the cross-table case that
-- a read-before-write check alone cannot serialize.
CREATE TRIGGER trg_resource_folders_name_namespace_insert
BEFORE INSERT ON resource_folders
WHEN NEW.deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM resources r
  WHERE r.workspace_id = NEW.workspace_id AND r.folder_id = NEW.parent_id
    AND r.name_key = NEW.name_key AND r.is_deleted = 0
)
BEGIN
  SELECT RAISE(ABORT, 'asset_name_conflict');
END;

CREATE TRIGGER trg_resource_folders_name_namespace_update
BEFORE UPDATE OF workspace_id, parent_id, name_key, deleted_at ON resource_folders
WHEN NEW.deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM resources r
  WHERE r.workspace_id = NEW.workspace_id AND r.folder_id = NEW.parent_id
    AND r.name_key = NEW.name_key AND r.is_deleted = 0
)
BEGIN
  SELECT RAISE(ABORT, 'asset_name_conflict');
END;

CREATE TRIGGER trg_resources_name_namespace_insert
BEFORE INSERT ON resources
WHEN NEW.is_deleted = 0 AND EXISTS (
  SELECT 1 FROM resource_folders f
  WHERE f.workspace_id = NEW.workspace_id AND f.parent_id = NEW.folder_id
    AND f.name_key = NEW.name_key AND f.deleted_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'asset_name_conflict');
END;

CREATE TRIGGER trg_resources_name_namespace_update
BEFORE UPDATE OF workspace_id, folder_id, name_key, is_deleted ON resources
WHEN NEW.is_deleted = 0 AND EXISTS (
  SELECT 1 FROM resource_folders f
  WHERE f.workspace_id = NEW.workspace_id AND f.parent_id = NEW.folder_id
    AND f.name_key = NEW.name_key AND f.deleted_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'asset_name_conflict');
END;

CREATE TRIGGER trg_backup_resources_insert AFTER INSERT ON resources BEGIN UPDATE workspaces SET backup_revision = backup_revision + 1 WHERE id = NEW.workspace_id; END;
CREATE TRIGGER trg_backup_resources_update AFTER UPDATE ON resources BEGIN UPDATE workspaces SET backup_revision = backup_revision + 1 WHERE id IN (OLD.workspace_id, NEW.workspace_id); END;
CREATE TRIGGER trg_backup_resources_delete BEFORE DELETE ON resources BEGIN UPDATE workspaces SET backup_revision = backup_revision + 1 WHERE id = OLD.workspace_id; END;
CREATE TRIGGER trg_backup_resource_folders_insert AFTER INSERT ON resource_folders BEGIN UPDATE workspaces SET backup_revision = backup_revision + 1 WHERE id = NEW.workspace_id; END;
CREATE TRIGGER trg_backup_resource_folders_update AFTER UPDATE ON resource_folders BEGIN UPDATE workspaces SET backup_revision = backup_revision + 1 WHERE id IN (OLD.workspace_id, NEW.workspace_id); END;
CREATE TRIGGER trg_backup_resource_folders_delete BEFORE DELETE ON resource_folders BEGIN UPDATE workspaces SET backup_revision = backup_revision + 1 WHERE id = OLD.workspace_id; END;
CREATE TRIGGER trg_backup_memo_resource_references_insert AFTER INSERT ON memo_resource_references BEGIN UPDATE workspaces SET backup_revision = backup_revision + 1 WHERE id IN (SELECT workspace_id FROM memos WHERE id = NEW.memo_id); END;
CREATE TRIGGER trg_backup_memo_resource_references_delete BEFORE DELETE ON memo_resource_references BEGIN UPDATE workspaces SET backup_revision = backup_revision + 1 WHERE id IN (SELECT workspace_id FROM memos WHERE id = OLD.memo_id); END;

INSERT OR IGNORE INTO resource_folders (
  id, workspace_id, parent_id, name, name_key, revision, created_at, updated_at
)
SELECT
  'rf_root_' || w.id,
  w.id,
  NULL,
  '附件',
  '附件',
  1,
  COALESCE(w.created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  COALESCE(w.updated_at, w.created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
FROM workspaces w
WHERE NOT EXISTS (
  SELECT 1 FROM resource_folders f
  WHERE f.workspace_id = w.id AND f.parent_id IS NULL AND f.deleted_at IS NULL
);
