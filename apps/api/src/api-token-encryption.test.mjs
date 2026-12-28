import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import {
  decryptApiTokenValue,
  encryptApiTokenValue,
  hasApiTokenEncryptionKey,
  migratePlaintextApiTokensBatch,
} from "./api-token-encryption.ts";
import { hashPassword } from "./auth-crypto.ts";
import { sha256 } from "./hash-utils.ts";
import { fetchEdgeEverApp } from "./index.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";

const executionContext = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
};

const allMigrations = globSync("migrations/*.sql").sort();
const MIGRATION_0125 = "migrations/0125_api_token_encryption.sql";

const createPre0125Database = () => {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  for (const file of allMigrations) {
    if (file >= MIGRATION_0125) break;
    sqlite.exec(readFileSync(file, "utf8"));
  }
  return sqlite;
};

const applyRemainingMigrations = (sqlite) => {
  for (const file of allMigrations) {
    if (file < MIGRATION_0125) continue;
    sqlite.exec(readFileSync(file, "utf8"));
  }
};

const createAppFixture = async (envOverrides = {}, { preUpgrade = false } = {}) => {
  const sqlite = preUpgrade ? createPre0125Database() : new Database(":memory:");
  if (!preUpgrade) {
    sqlite.exec("PRAGMA foreign_keys = ON;");
    for (const file of allMigrations) {
      sqlite.exec(readFileSync(file, "utf8"));
    }
  }

  const passwordHash = await hashPassword("owner-password");
  sqlite.query(
    `INSERT INTO users (id, username, password_hash, display_name)
     VALUES ('usr_owner', 'owner', ?, 'Owner')`,
  ).run(passwordHash);
  sqlite.query(
    `INSERT OR IGNORE INTO workspaces (id, name, is_personal)
     VALUES ('ws_default', 'Default', 1)`,
  ).run();
  sqlite.query(
    `INSERT INTO workspace_members (workspace_id, user_id, role)
     VALUES ('ws_default', 'usr_owner', 'owner')`,
  ).run();

  const storage = createSelfHostedStorageAdapter(sqlite, "/tmp/edgeever-api-token-enc-test");
  const env = {
    EDGE_EVER_AUTH_PASSWORD: "owner-password",
    storage,
    ...envOverrides,
  };

  const request = (path, { method = "GET", token, body } = {}, customEnv = env) =>
    fetchEdgeEverApp(
      new Request(`https://notes.example.com${path}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      customEnv,
      executionContext,
    );

  const login = async (customEnv = env) => {
    const res = await request(
      "/api/v1/auth/login",
      { method: "POST", body: { username: "owner", password: "owner-password" } },
      customEnv,
    );
    expect(res.status).toBe(200);
    return (await res.json()).sessionToken;
  };

  return { sqlite, storage, env, request, login };
};

describe("API token encryption unit contracts", () => {
  const rootEnv = { EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "original-token-root" };

  test("encrypts with random IVs and binds ciphertext to token id and hash", async () => {
    const token = "eev_unit_secret_token_value";
    const tokenHash = await sha256(token);
    const first = await encryptApiTokenValue(token, "tok_a", rootEnv);
    const second = await encryptApiTokenValue(token, "tok_a", rootEnv);

    expect(first).toStartWith("v1.");
    expect(first).not.toContain(token);
    expect(first).not.toBe(second);

    expect(await decryptApiTokenValue(first, "tok_a", rootEnv, tokenHash)).toBe(token);
    expect(await decryptApiTokenValue(first, "tok_b", rootEnv, tokenHash)).toBeNull();
    expect(await decryptApiTokenValue(first, "tok_a", rootEnv, "wrong_hash")).toBeNull();
    expect(await decryptApiTokenValue(`${first}corrupt`, "tok_a", rootEnv, tokenHash)).toBeNull();
  });

  test("supports key rotation and auth-password derivation; returns null without any key", async () => {
    const token = "eev_rotation_secret_value";
    const tokenHash = await sha256(token);

    const encrypted = await encryptApiTokenValue(token, "tok_rot", rootEnv);
    expect(await decryptApiTokenValue(encrypted, "tok_rot", {
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "next-token-root",
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS: "original-token-root",
    }, tokenHash)).toBe(token);
    expect(await decryptApiTokenValue(encrypted, "tok_rot", {
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "lost-root",
    }, tokenHash)).toBeNull();

    const authDerived = await encryptApiTokenValue(token, "tok_auth", {
      EDGE_EVER_AUTH_PASSWORD: "old-auth-password",
    });
    expect(await decryptApiTokenValue(authDerived, "tok_auth", {
      EDGE_EVER_AUTH_PASSWORD_HASH: "new-auth-hash",
      EDGE_EVER_AUTH_PASSWORD_FALLBACK: "old-auth-password",
    }, tokenHash)).toBe(token);

    expect(hasApiTokenEncryptionKey({})).toBe(false);
    expect(await encryptApiTokenValue(token, "tok_none", {})).toBeNull();
  });
});

describe("API token encryption end-to-end & cross-version upgrade", () => {
  test("stores newly created tokens as ciphertext only and preserves copy/rotation/key-loss behavior", async () => {
    const { sqlite, env, request, login } = await createAppFixture({
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "primary-root",
    });
    const session = await login();

    const createdRes = await request("/api/v1/api-tokens", {
      method: "POST",
      token: session,
      body: { name: "Cursor MCP", scopes: ["read:notebooks", "read:memos"], notebookAccess: null },
    });
    expect(createdRes.status).toBe(201);
    const created = await createdRes.json();
    expect(created.token).toStartWith("eev_");
    expect(created.apiToken.token).toBe(created.token);

    const dbRow = sqlite.query(
      "SELECT token_hash, token_value, token_value_encrypted FROM api_tokens WHERE id = ?",
    ).get(created.apiToken.id);
    expect(dbRow.token_hash).toBe(await sha256(created.token));
    expect(dbRow.token_value).toBeNull();
    expect(dbRow.token_value_encrypted).toStartWith("v1.");
    expect(dbRow.token_value_encrypted).not.toContain(created.token);

    // Listing decrypts the token transparently.
    const listRes = await request("/api/v1/api-tokens", { token: session });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()).apiTokens;
    expect(listed).toHaveLength(1);
    expect(listed[0].token).toBe(created.token);

    // Bearer authentication works via token_hash.
    expect((await request("/api/v1/notebooks", { token: created.token })).status).toBe(200);

    // Rotating key with _PREVIOUS keeps listing copyable.
    const rotatedEnv = {
      ...env,
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "rotated-root",
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS: "primary-root",
    };
    const rotatedListRes = await request("/api/v1/api-tokens", { token: session }, rotatedEnv);
    expect(rotatedListRes.status).toBe(200);
    expect((await rotatedListRes.json()).apiTokens[0].token).toBe(created.token);

    // Losing all matching keys degrades listing token to null, but bearer auth still succeeds.
    const lostKeyEnv = {
      ...env,
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "unrelated-root",
      EDGE_EVER_AUTH_PASSWORD: undefined,
      EDGE_EVER_AUTH_PASSWORD_HASH: undefined,
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS: undefined,
      EDGE_EVER_AUTH_PASSWORD_FALLBACK: undefined,
    };
    const lostListRes = await request("/api/v1/api-tokens", { token: session }, lostKeyEnv);
    expect(lostListRes.status).toBe(200);
    expect((await lostListRes.json()).apiTokens[0].token).toBeNull();
    expect((await request("/api/v1/notebooks", { token: created.token }, lostKeyEnv)).status).toBe(200);

    sqlite.close();
  });

  test("keyless deployment never writes plaintext, returns one-time token on create, and keeps auth working", async () => {
    const { sqlite, request, login } = await createAppFixture({
      EDGE_EVER_AUTH_PASSWORD: undefined,
      EDGE_EVER_AUTH_PASSWORD_HASH: undefined,
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: undefined,
    });
    const session = await login();

    const createdRes = await request("/api/v1/api-tokens", {
      method: "POST",
      token: session,
      body: { name: "Keyless MCP", scopes: ["read:notebooks"], notebookAccess: null },
    });
    expect(createdRes.status).toBe(201);
    const created = await createdRes.json();
    expect(created.token).toStartWith("eev_");
    expect(created.apiToken.token).toBeNull();

    const dbRow = sqlite.query(
      "SELECT token_value, token_value_encrypted FROM api_tokens WHERE id = ?",
    ).get(created.apiToken.id);
    expect(dbRow.token_value).toBeNull();
    expect(dbRow.token_value_encrypted).toBeNull();

    const listRes = await request("/api/v1/api-tokens", { token: session });
    expect((await listRes.json()).apiTokens[0].token).toBeNull();
    expect((await request("/api/v1/notebooks", { token: created.token })).status).toBe(200);

    sqlite.close();
  });

  test("upgrades a pre-0125 database in place and migrates legacy plaintext via auth, listing, and batch cleanup", async () => {
    const { sqlite, storage, env, request, login } = await createAppFixture(
      { EDGE_EVER_AUTH_PASSWORD: "deployment-auth-secret" },
      { preUpgrade: true },
    );

    const legacyAuthToken = "eev_legacy_auth_token_001";
    const legacyListToken = "eev_legacy_list_token_002";
    const legacyBatchToken = "eev_legacy_batch_token_003";

    // Simulate pre-0125 production rows written with plaintext token_value.
    for (const [id, name, raw] of [
      ["tok_legacy_auth", "Legacy Auth", legacyAuthToken],
      ["tok_legacy_list", "Legacy List", legacyListToken],
      ["tok_legacy_batch", "Legacy Batch", legacyBatchToken],
    ]) {
      sqlite.query(
        `INSERT INTO api_tokens (id, workspace_id, name, token_hash, token_value, scopes_json, created_at)
         VALUES (?, 'ws_default', ?, ?, ?, '["read:notebooks"]', '2026-08-01T00:00:00.000Z')`,
      ).run(id, name, await sha256(raw), raw);
    }

    // Apply migration 0125+ in place on the legacy database.
    applyRemainingMigrations(sqlite);

    // 1. Authenticating with a legacy token keeps working and lazily encrypts + clears plaintext.
    expect((await request("/api/v1/notebooks", { token: legacyAuthToken })).status).toBe(200);
    const authRow = sqlite.query(
      "SELECT token_value, token_value_encrypted FROM api_tokens WHERE id = 'tok_legacy_auth'",
    ).get();
    expect(authRow.token_value).toBeNull();
    expect(authRow.token_value_encrypted).toStartWith("v1.");
    expect(await decryptApiTokenValue(authRow.token_value_encrypted, "tok_legacy_auth", env, await sha256(legacyAuthToken)))
      .toBe(legacyAuthToken);

    // 2. Background batch migration encrypts remaining plaintext rows in bounded batches
    //    and clears corrupted/stale plaintext so the partial index drains to zero.
    sqlite.query(
      `INSERT INTO api_tokens (id, workspace_id, name, token_hash, token_value, scopes_json, created_at)
       VALUES ('tok_corrupt', 'ws_default', 'Corrupt', 'non_matching_hash', 'eev_stale_value', '["read:notebooks"]', '2026-08-01T00:00:00.000Z')`,
    ).run();

    // Verify partial index is used for background cleanup (read budget guard).
    const plan = sqlite.query(
      "EXPLAIN QUERY PLAN SELECT id, workspace_id, token_hash, token_value, token_value_encrypted FROM api_tokens WHERE token_value IS NOT NULL ORDER BY id LIMIT 25",
    ).all();
    expect(plan.map((step) => step.detail).join(" ")).toContain("idx_api_tokens_plaintext_value");

    // Read-only mode must not write.
    expect(await migratePlaintextApiTokensBatch(storage.db, { ...env, EDGE_EVER_READ_ONLY: "true" })).toBe(false);
    expect(sqlite.query("SELECT token_value FROM api_tokens WHERE id = 'tok_legacy_batch'").get().token_value)
      .toBe(legacyBatchToken);

    // Batch limit 1 migrates one row at a time and signals remaining work.
    expect(await migratePlaintextApiTokensBatch(storage.db, env, { limit: 1 })).toBe(true);
    expect(await migratePlaintextApiTokensBatch(storage.db, env, { limit: 10 })).toBe(false);
    expect(await migratePlaintextApiTokensBatch(storage.db, env, { limit: 10 })).toBe(false);

    const remainingPlaintext = sqlite.query(
      "SELECT COUNT(*) AS count FROM api_tokens WHERE token_value IS NOT NULL",
    ).get();
    expect(remainingPlaintext.count).toBe(0);

    // Corrupted plaintext row was cleared without fabricating ciphertext.
    const corruptRow = sqlite.query(
      "SELECT token_value, token_value_encrypted FROM api_tokens WHERE id = 'tok_corrupt'",
    ).get();
    expect(corruptRow).toEqual({ token_value: null, token_value_encrypted: null });

    // 3. Listing still returns all valid legacy tokens transparently after encryption.
    const session = await login();
    const listRes = await request("/api/v1/api-tokens", { token: session });
    expect(listRes.status).toBe(200);
    const byId = Object.fromEntries((await listRes.json()).apiTokens.map((t) => [t.id, t.token]));
    expect(byId.tok_legacy_auth).toBe(legacyAuthToken);
    expect(byId.tok_legacy_list).toBe(legacyListToken);
    expect(byId.tok_legacy_batch).toBe(legacyBatchToken);
    expect(byId.tok_corrupt).toBeNull();

    // 4. Lazy migration via GET /api/v1/api-tokens also upgrades a legacy plaintext row directly.
    const lazyListToken = "eev_lazy_list_token_004";
    sqlite.query(
      `INSERT INTO api_tokens (id, workspace_id, name, token_hash, token_value, scopes_json, created_at)
       VALUES ('tok_lazy_list', 'ws_default', 'Lazy List', ?, ?, '["read:notebooks"]', '2026-08-01T00:00:00.000Z')`,
    ).run(await sha256(lazyListToken), lazyListToken);

    const listAfterRes = await request("/api/v1/api-tokens", { token: session });
    expect(listAfterRes.status).toBe(200);
    const lazyItem = (await listAfterRes.json()).apiTokens.find((t) => t.id === "tok_lazy_list");
    expect(lazyItem.token).toBe(lazyListToken);

    const lazyRow = sqlite.query(
      "SELECT token_value, token_value_encrypted FROM api_tokens WHERE id = 'tok_lazy_list'",
    ).get();
    expect(lazyRow.token_value).toBeNull();
    expect(lazyRow.token_value_encrypted).toStartWith("v1.");

    sqlite.close();
  });
});
