-- Support RFC 7523 private_key_jwt client authentication and jti replay protection for MCP OAuth 2.1.
ALTER TABLE mcp_oauth_codes
  ADD COLUMN token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none'
  CHECK (token_endpoint_auth_method IN ('none', 'private_key_jwt'));
ALTER TABLE mcp_oauth_codes ADD COLUMN client_jwks_uri TEXT;
ALTER TABLE mcp_oauth_codes ADD COLUMN client_jwks_json TEXT;
ALTER TABLE mcp_oauth_codes ADD COLUMN client_auth_signing_alg TEXT;

ALTER TABLE mcp_oauth_grants
  ADD COLUMN token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none'
  CHECK (token_endpoint_auth_method IN ('none', 'private_key_jwt'));
ALTER TABLE mcp_oauth_grants ADD COLUMN client_jwks_uri TEXT;
ALTER TABLE mcp_oauth_grants ADD COLUMN client_jwks_json TEXT;
ALTER TABLE mcp_oauth_grants ADD COLUMN client_auth_signing_alg TEXT;

CREATE TABLE mcp_oauth_assertion_jtis (
  jti_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_mcp_oauth_assertion_jtis_expires
  ON mcp_oauth_assertion_jtis(expires_at);
