import type { Bindings } from "./api-context";
import { sha256 } from "./hash-utils";
import { decryptSecret, encryptSecret } from "./secret-encryption";
import type { DatabaseAdapter } from "./storage-contract";

export type ApiTokenEncryptionEnvironment = Pick<
  Bindings,
  | "EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY"
  | "EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS"
  | "EDGE_EVER_AUTH_PASSWORD"
  | "EDGE_EVER_AUTH_PASSWORD_HASH"
  | "EDGE_EVER_AUTH_PASSWORD_FALLBACK"
> & {
  EDGE_EVER_READ_ONLY?: string;
};

const isReadOnlyEnv = (env: ApiTokenEncryptionEnvironment): boolean => {
  const normalized = env.EDGE_EVER_READ_ONLY?.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
};

export type StoredApiTokenSecretRow = {
  id: string;
  workspace_id: string;
  token_hash?: string;
  token_value: string | null;
  token_value_encrypted?: string | null;
};

type Sha256Fn = (value: string) => Promise<string>;

const DEFAULT_MIGRATION_BATCH_LIMIT = 25;

const trimSecret = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed || undefined;
};

const uniqueSecrets = (values: Array<string | undefined>): string[] =>
  Array.from(new Set(values.filter(Boolean) as string[]));

// Bind each ciphertext to its token row and separate its key space from AI,
// connector, TOTP, and share-password secrets.
const deriveApiTokenKey = (tokenId: string, root: string): string =>
  `edgeever:api-token:v1:${tokenId}:${root}`;

const resolvePrimaryRootSecret = (env: ApiTokenEncryptionEnvironment): string | undefined => (
  trimSecret(env.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY)
  ?? trimSecret(env.EDGE_EVER_AUTH_PASSWORD)
  ?? trimSecret(env.EDGE_EVER_AUTH_PASSWORD_HASH)
);

const resolveDecryptionKeys = (
  env: ApiTokenEncryptionEnvironment,
  tokenId: string,
): string[] => uniqueSecrets([
  trimSecret(env.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY),
  trimSecret(env.EDGE_EVER_AUTH_PASSWORD),
  trimSecret(env.EDGE_EVER_AUTH_PASSWORD_HASH),
  trimSecret(env.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS),
  trimSecret(env.EDGE_EVER_AUTH_PASSWORD_FALLBACK),
]).map((root) => deriveApiTokenKey(tokenId, root));

export const hasApiTokenEncryptionKey = (env: ApiTokenEncryptionEnvironment): boolean =>
  Boolean(resolvePrimaryRootSecret(env));

/**
 * Encrypts a newly generated or legacy API token value. Returns null when no
 * deployment encryption root is configured so callers never fall back to
 * writing plaintext to the database.
 */
export const encryptApiTokenValue = async (
  token: string,
  tokenId: string,
  env: ApiTokenEncryptionEnvironment,
): Promise<string | null> => {
  const root = resolvePrimaryRootSecret(env);
  if (!root) return null;
  return encryptSecret(token, deriveApiTokenKey(tokenId, root));
};

/**
 * Decrypts a stored API token ciphertext using the active and fallback key
 * ring. When expectedTokenHash is provided, also verifies the plaintext
 * matches token_hash so mismatched or stale ciphertexts are rejected.
 */
export const decryptApiTokenValue = async (
  encrypted: string | null | undefined,
  tokenId: string,
  env: ApiTokenEncryptionEnvironment,
  expectedTokenHash?: string,
  sha256Fn: Sha256Fn = sha256,
): Promise<string | null> => {
  if (!encrypted) return null;
  for (const key of resolveDecryptionKeys(env, tokenId)) {
    try {
      const decrypted = await decryptSecret(encrypted, key);
      if (!expectedTokenHash || (await sha256Fn(decrypted)) === expectedTokenHash) {
        return decrypted;
      }
    } catch {
      // Try the next key in the ring; key loss or rotation must not break reads.
    }
  }
  return null;
};

const clearLegacyPlaintextBestEffort = async (
  db: DatabaseAdapter,
  row: StoredApiTokenSecretRow,
  encrypted: string,
): Promise<void> => {
  try {
    await db.prepare(
      `UPDATE api_tokens
       SET token_value = NULL
       WHERE id = ? AND workspace_id = ? AND token_value_encrypted = ? AND token_value IS NOT NULL`,
    ).bind(row.id, row.workspace_id, encrypted).run();
  } catch (error) {
    console.warn("[api-tokens] failed to clear legacy plaintext token value", error);
  }
};

const upgradeLegacyPlaintextBestEffort = async (
  db: DatabaseAdapter,
  row: StoredApiTokenSecretRow,
  plaintext: string,
  encrypted: string,
): Promise<void> => {
  try {
    if (row.token_hash) {
      await db.prepare(
        `UPDATE api_tokens
         SET token_value_encrypted = ?, token_value = NULL
         WHERE id = ? AND workspace_id = ? AND token_value = ? AND token_hash = ?`,
      ).bind(encrypted, row.id, row.workspace_id, plaintext, row.token_hash).run();
    } else {
      await db.prepare(
        `UPDATE api_tokens
         SET token_value_encrypted = ?, token_value = NULL
         WHERE id = ? AND workspace_id = ? AND token_value = ?`,
      ).bind(encrypted, row.id, row.workspace_id, plaintext).run();
    }
  } catch (error) {
    console.warn("[api-tokens] failed to encrypt legacy plaintext token value", error);
  }
};

/**
 * Resolves the copyable token string for an api_tokens row. Prefers encrypted
 * storage and lazily upgrades any remaining legacy plaintext row in place when
 * an encryption root is available.
 */
export const resolveReadableApiTokenValue = async (
  row: StoredApiTokenSecretRow,
  env: ApiTokenEncryptionEnvironment,
  options?: {
    db?: DatabaseAdapter;
    sha256?: Sha256Fn;
  },
): Promise<string | null> => {
  const sha256Fn = options?.sha256 ?? sha256;
  const db = options?.db;
  const canWrite = Boolean(db) && !isReadOnlyEnv(env);

  if (row.token_value_encrypted) {
    const decrypted = await decryptApiTokenValue(
      row.token_value_encrypted,
      row.id,
      env,
      row.token_hash,
      sha256Fn,
    );
    if (decrypted !== null) {
      if (row.token_value !== null && canWrite && db) {
        await clearLegacyPlaintextBestEffort(db, row, row.token_value_encrypted);
      }
      return decrypted;
    }
  }

  if (row.token_value !== null) {
    const matchesHash = !row.token_hash || (await sha256Fn(row.token_value)) === row.token_hash;
    if (matchesHash) {
      if (canWrite && db) {
        const encrypted = await encryptApiTokenValue(row.token_value, row.id, env);
        if (encrypted) {
          await upgradeLegacyPlaintextBestEffort(db, row, row.token_value, encrypted);
        }
      }
      return row.token_value;
    }
  }

  return null;
};

/**
 * Lazily encrypts and clears a legacy plaintext token row during bearer
 * authentication, where the plaintext token has already been verified against
 * token_hash.
 */
export const upgradeAuthenticatedApiTokenPlaintext = async (
  db: DatabaseAdapter,
  env: ApiTokenEncryptionEnvironment,
  row: StoredApiTokenSecretRow,
  plaintextToken: string,
  sha256Fn: Sha256Fn = sha256,
): Promise<void> => {
  if (row.token_value === null || isReadOnlyEnv(env) || !hasApiTokenEncryptionKey(env)) {
    return;
  }

  if (row.token_value_encrypted) {
    const decrypted = await decryptApiTokenValue(
      row.token_value_encrypted,
      row.id,
      env,
      row.token_hash,
      sha256Fn,
    );
    if (decrypted === plaintextToken) {
      await db.prepare(
        `UPDATE api_tokens
         SET token_value = NULL
         WHERE id = ? AND workspace_id = ? AND token_value_encrypted = ? AND token_value IS NOT NULL`,
      ).bind(row.id, row.workspace_id, row.token_value_encrypted).run();
      return;
    }
  }

  const encrypted = await encryptApiTokenValue(plaintextToken, row.id, env);
  if (!encrypted) return;

  await db.prepare(
    `UPDATE api_tokens
     SET token_value_encrypted = ?, token_value = NULL
     WHERE id = ? AND workspace_id = ? AND token_value IS NOT NULL`,
  ).bind(encrypted, row.id, row.workspace_id).run();
};

/**
 * Encrypts and clears a bounded batch of legacy plaintext api_tokens rows.
 * Relies on partial index idx_api_tokens_plaintext_value so steady-state polls
 * read zero rows once all legacy plaintext values have been cleared.
 * Returns true when another batch may still remain.
 */
export const migratePlaintextApiTokensBatch = async (
  db: DatabaseAdapter,
  env: ApiTokenEncryptionEnvironment,
  options?: {
    limit?: number;
    sha256?: Sha256Fn;
  },
): Promise<boolean> => {
  if (isReadOnlyEnv(env) || !hasApiTokenEncryptionKey(env)) {
    return false;
  }

  const limit = Math.max(1, Math.min(200, options?.limit ?? DEFAULT_MIGRATION_BATCH_LIMIT));
  const sha256Fn = options?.sha256 ?? sha256;
  const rows = await db.prepare(
    `SELECT id, workspace_id, token_hash, token_value, token_value_encrypted
     FROM api_tokens
     WHERE token_value IS NOT NULL
     ORDER BY id
     LIMIT ?`,
  ).bind(limit).all<StoredApiTokenSecretRow & { token_hash: string }>();

  if (rows.results.length === 0) {
    return false;
  }

  const statements = [];
  for (const row of rows.results) {
    if (row.token_value_encrypted) {
      const decrypted = await decryptApiTokenValue(
        row.token_value_encrypted,
        row.id,
        env,
        row.token_hash,
        sha256Fn,
      );
      if (decrypted !== null) {
        statements.push(
          db.prepare(
            `UPDATE api_tokens
             SET token_value = NULL
             WHERE id = ? AND workspace_id = ? AND token_value_encrypted = ? AND token_value IS NOT NULL`,
          ).bind(row.id, row.workspace_id, row.token_value_encrypted),
        );
        continue;
      }
    }

    const plaintext = row.token_value;
    if (plaintext && (await sha256Fn(plaintext)) === row.token_hash) {
      const encrypted = await encryptApiTokenValue(plaintext, row.id, env);
      if (encrypted) {
        statements.push(
          db.prepare(
            `UPDATE api_tokens
             SET token_value_encrypted = ?, token_value = NULL
             WHERE id = ? AND workspace_id = ? AND token_value = ? AND token_hash = ?`,
          ).bind(encrypted, row.id, row.workspace_id, plaintext, row.token_hash),
        );
        continue;
      }
    }

    // Clear stale/corrupted plaintext that cannot match token_hash so the
    // partial index drains cleanly instead of retrying the same row forever.
    statements.push(
      db.prepare(
        `UPDATE api_tokens
         SET token_value = NULL
         WHERE id = ? AND workspace_id = ? AND token_value = ? AND token_hash = ?`,
      ).bind(row.id, row.workspace_id, plaintext, row.token_hash),
    );
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }

  return rows.results.length >= limit;
};
