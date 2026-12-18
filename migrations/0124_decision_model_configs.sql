PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ai_decision_model_configs (
  workspace_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('typesafe', 'alibaba-bailian', 'volcengine-ark', 'ant-dtmaas')),
  base_url TEXT NOT NULL,
  model_id TEXT NOT NULL,
  api_key_encrypted TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);
