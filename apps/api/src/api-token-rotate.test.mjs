import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { decryptApiTokenValue } from "./api-token-encryption.ts";
import { hashPassword } from "./auth-crypto.ts";
import { sha256 } from "./hash-utils.ts";
import { fetchEdgeEverApp } from "./index.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";

const executionContext = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
};

const allMigrations = globSync("migrations/*.sql").sort();

const createAppFixture = async (envOverrides = {}) => {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  for (const file of allMigrations) {
    sqlite.exec(readFileSync(file, "utf8"));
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
  sqlite.query(
    "INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_rotate', 'ws_default', 'Rotate')",
  ).run();

  const storage = createSelfHostedStorageAdapter(sqlite, "/tmp/edgeever-api-token-rotate-test");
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

const createToken = async (request, session, body, customEnv) => {
  const res = await request(
    "/api/v1/api-tokens",
    { method: "POST", token: session, body },
    customEnv,
  );
  expect(res.status).toBe(201);
  const payload = await res.json();
  return {
    id: payload.apiToken.id,
    token: payload.token,
    hash: await sha256(payload.token),
    payload,
  };
};

const withoutEncryptionRoot = (env) => ({
  ...env,
  EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: undefined,
  EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS: undefined,
  EDGE_EVER_AUTH_PASSWORD: undefined,
  EDGE_EVER_AUTH_PASSWORD_HASH: undefined,
  EDGE_EVER_AUTH_PASSWORD_FALLBACK: undefined,
});

const metadataSnapshot = (sqlite, id) => sqlite.query(
  `SELECT id, workspace_id, name, scopes_json, notebook_access_json, notebook_access_level,
          expires_at, is_revoked, created_at
   FROM api_tokens WHERE id = ?`,
).get(id);

describe("API token rotation", () => {
  test("rotates encrypted tokens, preserves metadata, clears plaintext/usage, and invalidates old auth", async () => {
    const { sqlite, env, request, login } = await createAppFixture({
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "rotate-root",
    });
    const session = await login();
    const created = await createToken(request, session, {
      name: "Rotate Me",
      scopes: ["read:notebooks", "read:memos", "write:memos"],
      expiresAt: "2099-01-01T00:00:00.000Z",
      notebookAccess: [{ notebookId: "nb_rotate", read: true, write: false }],
      notebookAccessLevel: "read",
    });
    const { id, token: oldToken } = created;

    expect((await request("/api/v1/notebooks", { token: oldToken })).status).toBe(200);
    const beforeMetadata = metadataSnapshot(sqlite, id);
    sqlite.query(
      "UPDATE api_tokens SET token_value = ?, last_used_at = ? WHERE id = ?",
    ).run(oldToken, "2026-12-01T00:00:00.000Z", id);

    const rotatedRes = await request(`/api/v1/api-tokens/${id}/rotate`, {
      method: "POST",
      token: session,
    });
    expect(rotatedRes.status).toBe(200);
    const rotated = await rotatedRes.json();
    const newToken = rotated.token;

    expect(newToken).toStartWith("eev_");
    expect(newToken).not.toBe(oldToken);
    expect(rotated.apiToken).toMatchObject({
      id,
      name: "Rotate Me",
      token: newToken,
      scopes: ["read:notebooks", "read:memos", "write:memos"],
      notebookAccess: [{ notebookId: "nb_rotate", read: true, write: false }],
      notebookAccessLevel: "read",
      lastUsedAt: null,
      expiresAt: "2099-01-01T00:00:00.000Z",
      isRevoked: false,
      createdAt: created.payload.apiToken.createdAt,
    });

    const row = sqlite.query(
      `SELECT token_hash, token_value, token_value_encrypted, last_used_at
       FROM api_tokens WHERE id = ?`,
    ).get(id);
    expect(row.token_hash).toBe(await sha256(newToken));
    expect(row.token_value).toBeNull();
    expect(row.last_used_at).toBeNull();
    expect(row.token_value_encrypted).toStartWith("v1.");
    expect(row.token_value_encrypted).not.toContain(newToken);
    expect(await decryptApiTokenValue(row.token_value_encrypted, id, env, row.token_hash)).toBe(newToken);
    expect(metadataSnapshot(sqlite, id)).toEqual(beforeMetadata);

    const audits = sqlite.query(
      `SELECT actor_type, actor_id, action, entity_type, entity_id, metadata_json
       FROM audit_events WHERE action = 'api_token.rotate' AND entity_id = ?`,
    ).all(id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actor_type: "user",
      actor_id: "usr_owner",
      action: "api_token.rotate",
      entity_type: "api_token",
      entity_id: id,
    });
    expect(audits[0].metadata_json).not.toContain(oldToken);
    expect(audits[0].metadata_json).not.toContain(newToken);
    expect(audits[0].metadata_json).not.toContain(row.token_hash);

    expect((await request("/api/v1/notebooks", { token: oldToken })).status).toBe(401);
    expect((await request("/api/v1/notebooks", { token: newToken })).status).toBe(200);
    sqlite.close();
  });

  test("rotates hash-only tokens without an encryption root", async () => {
    const { sqlite, env, request, login } = await createAppFixture();
    const session = await login();
    const hashOnlyEnv = withoutEncryptionRoot(env);
    const created = await createToken(
      request,
      session,
      { name: "Hash Only", scopes: ["read:notebooks"], notebookAccess: null },
      hashOnlyEnv,
    );
    const { id, token: oldToken } = created;

    expect(created.payload.apiToken.token).toBeNull();
    const before = sqlite.query(
      "SELECT token_hash, token_value, token_value_encrypted FROM api_tokens WHERE id = ?",
    ).get(id);
    expect(before.token_hash).toBe(created.hash);
    expect(before.token_value).toBeNull();
    expect(before.token_value_encrypted).toBeNull();
    expect((await request("/api/v1/notebooks", { token: oldToken }, hashOnlyEnv)).status).toBe(200);

    const rotatedRes = await request(
      `/api/v1/api-tokens/${id}/rotate`,
      { method: "POST", token: session },
      hashOnlyEnv,
    );
    expect(rotatedRes.status).toBe(200);
    const rotated = await rotatedRes.json();
    expect(rotated.token).toStartWith("eev_");
    expect(rotated.token).not.toBe(oldToken);
    expect(rotated.apiToken.token).toBeNull();

    const after = sqlite.query(
      "SELECT token_hash, token_value, token_value_encrypted FROM api_tokens WHERE id = ?",
    ).get(id);
    expect(after.token_hash).toBe(await sha256(rotated.token));
    expect(after.token_value).toBeNull();
    expect(after.token_value_encrypted).toBeNull();
    expect((await request("/api/v1/notebooks", { token: oldToken }, hashOnlyEnv)).status).toBe(401);
    expect((await request("/api/v1/notebooks", { token: rotated.token }, hashOnlyEnv)).status).toBe(200);

    const listRes = await request("/api/v1/api-tokens", { token: session }, hashOnlyEnv);
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).apiTokens.find((token) => token.id === id).token).toBeNull();
    sqlite.close();
  });

  test("rejects missing, expired, revoked, and other-workspace tokens", async () => {
    const { sqlite, request, login } = await createAppFixture();
    const session = await login();

    const missing = await request("/api/v1/api-tokens/tok_missing/rotate", {
      method: "POST",
      token: session,
    });
    expect(missing.status).toBe(404);

    const expired = await createToken(request, session, {
      name: "Expired",
      scopes: ["read:notebooks"],
      notebookAccess: null,
    });
    sqlite.query("UPDATE api_tokens SET expires_at = ? WHERE id = ?")
      .run("2000-01-01T00:00:00.000Z", expired.id);
    const expiredRes = await request(`/api/v1/api-tokens/${expired.id}/rotate`, {
      method: "POST",
      token: session,
    });
    expect(expiredRes.status).toBe(409);
    expect(sqlite.query("SELECT token_hash FROM api_tokens WHERE id = ?").get(expired.id).token_hash)
      .toBe(expired.hash);

    const revoked = await createToken(request, session, {
      name: "Revoked",
      scopes: ["read:notebooks"],
      notebookAccess: null,
    });
    sqlite.query("UPDATE api_tokens SET is_revoked = 1 WHERE id = ?").run(revoked.id);
    const revokedRes = await request(`/api/v1/api-tokens/${revoked.id}/rotate`, {
      method: "POST",
      token: session,
    });
    expect(revokedRes.status).toBe(409);
    const revokedRow = sqlite.query(
      "SELECT token_hash, is_revoked FROM api_tokens WHERE id = ?",
    ).get(revoked.id);
    expect(revokedRow.token_hash).toBe(revoked.hash);
    expect(revokedRow.is_revoked).toBe(1);

    sqlite.query(
      "INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_other', 'Other', 1)",
    ).run();
    sqlite.query(
      `INSERT INTO api_tokens (id, workspace_id, name, token_hash, scopes_json, created_at)
       VALUES ('tok_other', 'ws_other', 'Other', ?, '["read:notebooks"]', '2026-01-01T00:00:00.000Z')`,
    ).run(await sha256("eev_other_workspace_token"));
    const otherRes = await request("/api/v1/api-tokens/tok_other/rotate", {
      method: "POST",
      token: session,
    });
    expect(otherRes.status).toBe(404);
    expect(sqlite.query("SELECT token_hash FROM api_tokens WHERE id = 'tok_other'").get().token_hash)
      .toBe(await sha256("eev_other_workspace_token"));

    const audits = sqlite.query(
      "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'api_token.rotate'",
    ).get();
    expect(audits.count).toBe(0);
    sqlite.close();
  });

  test("requires a user session to rotate", async () => {
    const { sqlite, request, login } = await createAppFixture();
    const session = await login();
    const created = await createToken(request, session, {
      name: "Agent",
      scopes: ["read:notebooks"],
      notebookAccess: null,
    });

    const unauthenticated = await request(`/api/v1/api-tokens/${created.id}/rotate`, {
      method: "POST",
    });
    expect(unauthenticated.status).toBe(401);

    const apiToken = await request(`/api/v1/api-tokens/${created.id}/rotate`, {
      method: "POST",
      token: created.token,
    });
    expect(apiToken.status).toBe(403);
    expect(sqlite.query("SELECT token_hash FROM api_tokens WHERE id = ?").get(created.id).token_hash)
      .toBe(created.hash);
    sqlite.close();
  });

  test("skips the audit insert when a concurrent change defeats the CAS update", async () => {
    const { sqlite, storage, env, request, login } = await createAppFixture({
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "rotate-root",
    });
    const session = await login();
    const created = await createToken(request, session, {
      name: "CAS",
      scopes: ["read:notebooks"],
      notebookAccess: null,
    });
    const before = sqlite.query(
      `SELECT token_hash, token_value, token_value_encrypted, last_used_at
       FROM api_tokens WHERE id = ?`,
    ).get(created.id);
    const concurrentHash = await sha256("eev_concurrent_token");
    let injected = false;
    const wrappedStorage = {
      ...storage,
      db: {
        prepare: (sql) => storage.db.prepare(sql),
        batch: async (statements) => {
          if (!injected) {
            injected = true;
            sqlite.query("UPDATE api_tokens SET token_hash = ? WHERE id = ?")
              .run(concurrentHash, created.id);
          }
          return storage.db.batch(statements);
        },
      },
    };

    const conflictRes = await request(
      `/api/v1/api-tokens/${created.id}/rotate`,
      { method: "POST", token: session },
      { ...env, storage: wrappedStorage },
    );
    expect(conflictRes.status).toBe(409);
    expect(injected).toBe(true);

    const after = sqlite.query(
      `SELECT token_hash, token_value, token_value_encrypted, last_used_at
       FROM api_tokens WHERE id = ?`,
    ).get(created.id);
    expect(after.token_hash).toBe(concurrentHash);
    expect(after.token_value).toBe(before.token_value);
    expect(after.token_value_encrypted).toBe(before.token_value_encrypted);
    expect(after.last_used_at).toBe(before.last_used_at);
    const audits = sqlite.query(
      "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'api_token.rotate' AND entity_id = ?",
    ).get(created.id);
    expect(audits.count).toBe(0);
    sqlite.close();
  });

  test("returns 409 without the rotated token when another rotation wins before the re-read", async () => {
    const { sqlite, storage, env, request, login } = await createAppFixture({
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "rotate-root",
    });
    const session = await login();
    const created = await createToken(request, session, {
      name: "Post-Batch Race",
      scopes: ["read:notebooks"],
      notebookAccess: null,
    });
    const concurrentHash = await sha256("eev_followup_rotation");
    let injected = false;
    const wrappedStorage = {
      ...storage,
      db: {
        prepare: (sql) => storage.db.prepare(sql),
        batch: async (statements) => {
          const result = await storage.db.batch(statements);
          if (!injected) {
            injected = true;
            sqlite.query("UPDATE api_tokens SET token_hash = ? WHERE id = ?")
              .run(concurrentHash, created.id);
          }
          return result;
        },
      },
    };

    const conflictRes = await request(
      `/api/v1/api-tokens/${created.id}/rotate`,
      { method: "POST", token: session },
      { ...env, storage: wrappedStorage },
    );
    expect(conflictRes.status).toBe(409);
    const conflict = await conflictRes.json();
    expect(conflict.error.code).toBe("api_token_conflict");
    expect(conflict.token).toBeUndefined();
    expect(injected).toBe(true);
    expect(sqlite.query("SELECT token_hash FROM api_tokens WHERE id = ?").get(created.id).token_hash)
      .toBe(concurrentHash);
    sqlite.close();
  });
});
