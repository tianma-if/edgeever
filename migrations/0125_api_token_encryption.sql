-- Store recoverable API/MCP token values as AES-GCM ciphertext while keeping
-- token_hash intact for authentication and older server rollbacks.
ALTER TABLE api_tokens ADD COLUMN token_value_encrypted TEXT;

-- Partial index keeps background plaintext-to-ciphertext migration O(pending)
-- with zero table scans once all legacy plaintext rows have been cleared.
CREATE INDEX idx_api_tokens_plaintext_value
  ON api_tokens(id)
  WHERE token_value IS NOT NULL;
