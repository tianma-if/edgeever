-- Remote MCP OAuth 2.1 (CIMD + PKCE) authorization codes and client grants.
CREATE TABLE mcp_oauth_grants (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON UPDATE CASCADE ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_name TEXT NOT NULL,
  client_uri TEXT,
  logo_uri TEXT,
  redirect_uri TEXT NOT NULL,
  scopes_json TEXT NOT NULL CHECK (json_valid(scopes_json)),
  notebook_access_json TEXT,
  notebook_access_level TEXT NOT NULL DEFAULT 'write' CHECK (notebook_access_level IN ('read', 'write')),
  access_token_hash TEXT NOT NULL UNIQUE,
  access_token_expires_at TEXT NOT NULL,
  refresh_token_hash TEXT UNIQUE,
  refresh_token_expires_at TEXT,
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_mcp_oauth_grants_workspace_created
  ON mcp_oauth_grants(workspace_id, revoked_at, created_at DESC);

CREATE INDEX idx_mcp_oauth_grants_access_hash
  ON mcp_oauth_grants(access_token_hash)
  WHERE revoked_at IS NULL;

CREATE INDEX idx_mcp_oauth_grants_refresh_hash
  ON mcp_oauth_grants(refresh_token_hash)
  WHERE revoked_at IS NULL AND refresh_token_hash IS NOT NULL;

CREATE TABLE mcp_oauth_codes (
  code_hash TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON UPDATE CASCADE ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_name TEXT NOT NULL,
  client_uri TEXT,
  logo_uri TEXT,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  resource TEXT,
  scopes_json TEXT NOT NULL CHECK (json_valid(scopes_json)),
  notebook_access_json TEXT,
  notebook_access_level TEXT NOT NULL DEFAULT 'write' CHECK (notebook_access_level IN ('read', 'write')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_mcp_oauth_codes_expires
  ON mcp_oauth_codes(expires_at);
