-- Short-lived, single-resource download credentials issued by
-- create_resource_download_url so MCP agents can fetch attachments via curl
-- without exposing their primary EdgeEver API token in shell commands.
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

CREATE INDEX idx_resource_download_tokens_expires_at
  ON resource_download_tokens(expires_at);

CREATE INDEX idx_resource_download_tokens_workspace
  ON resource_download_tokens(workspace_id, expires_at);
