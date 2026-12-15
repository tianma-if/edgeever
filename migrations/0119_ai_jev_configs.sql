PRAGMA foreign_keys = ON;

CREATE TABLE ai_jev_configs (
  workspace_id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL DEFAULT 'jev-latest'
    CHECK (length(trim(model_id)) BETWEEN 1 AND 200),
  base_url TEXT NOT NULL DEFAULT 'https://api.typesafe.ai/v1'
    CHECK (length(trim(base_url)) > 0),
  api_key_encrypted TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);
