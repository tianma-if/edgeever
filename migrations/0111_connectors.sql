PRAGMA foreign_keys = ON;

CREATE TABLE connectors (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  provider_id TEXT NOT NULL CHECK (length(trim(provider_id)) BETWEEN 1 AND 64),
  category TEXT NOT NULL CHECK (length(trim(category)) BETWEEN 1 AND 32),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  config_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(config_json)),
  secrets_encrypted TEXT,
  configured_secret_keys_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(configured_secret_keys_json)),
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'connected', 'error')),
  account_label TEXT,
  last_checked_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE INDEX idx_connectors_workspace
  ON connectors(workspace_id, updated_at DESC);

CREATE TABLE connector_bindings (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  connector_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  direction TEXT NOT NULL DEFAULT 'pull' CHECK (direction IN ('pull', 'push')),
  notebook_id TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(config_json)),
  default_tags_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(default_tags_json)),
  sync_cursor TEXT,
  schedule_cron TEXT,
  schedule_timezone TEXT NOT NULL DEFAULT 'UTC' CHECK (length(trim(schedule_timezone)) BETWEEN 1 AND 80),
  executor_device_id TEXT,
  missed_run_policy TEXT NOT NULL DEFAULT 'run-once' CHECK (missed_run_policy IN ('run-once', 'skip')),
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  last_synced_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (connector_id) REFERENCES connectors(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (notebook_id) REFERENCES notebooks(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE INDEX idx_connector_bindings_workspace_connector
  ON connector_bindings(workspace_id, connector_id, updated_at DESC);

CREATE INDEX idx_connector_bindings_workspace_device
  ON connector_bindings(workspace_id, executor_device_id, is_enabled, updated_at DESC);

CREATE TABLE connector_runs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  connector_id TEXT NOT NULL,
  binding_id TEXT,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('manual', 'scheduled', 'push')),
  scheduled_for TEXT,
  executor_device_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  items_fetched INTEGER NOT NULL DEFAULT 0,
  items_created INTEGER NOT NULL DEFAULT 0,
  items_updated INTEGER NOT NULL DEFAULT 0,
  items_skipped INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (connector_id) REFERENCES connectors(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (binding_id) REFERENCES connector_bindings(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_connector_runs_binding_scheduled_for
  ON connector_runs(binding_id, scheduled_for)
  WHERE binding_id IS NOT NULL AND scheduled_for IS NOT NULL;

CREATE INDEX idx_connector_runs_workspace_connector
  ON connector_runs(workspace_id, connector_id, started_at DESC);

CREATE INDEX idx_connector_runs_workspace_started
  ON connector_runs(workspace_id, started_at DESC);

CREATE TABLE connector_memo_links (
  workspace_id TEXT NOT NULL,
  connector_id TEXT NOT NULL,
  external_id TEXT NOT NULL CHECK (length(trim(external_id)) BETWEEN 1 AND 512),
  memo_id TEXT NOT NULL,
  binding_id TEXT,
  external_url TEXT,
  remote_revision TEXT,
  remote_updated_at TEXT,
  content_hash TEXT,
  direction TEXT NOT NULL DEFAULT 'pull' CHECK (direction IN ('pull', 'push')),
  last_synced_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, connector_id, external_id),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (connector_id) REFERENCES connectors(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (memo_id) REFERENCES memos(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (binding_id) REFERENCES connector_bindings(id)
    ON UPDATE CASCADE
    ON DELETE SET NULL
);

CREATE INDEX idx_connector_memo_links_workspace_memo
  ON connector_memo_links(workspace_id, memo_id, updated_at DESC);
