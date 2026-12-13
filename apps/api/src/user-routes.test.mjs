import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { hashPassword, verifyPassword } from "./auth-crypto.ts";
import { registerAuthRoutes } from "./auth-routes.ts";
import {
  authenticateRequest,
  authenticateSession,
  createSession,
  getBearerToken,
  getInstanceAuthMode,
  getInstanceUser,
  getLoginAttemptKeys,
  revokeSession,
  setSessionCookie,
  tooManyLoginAttempts,
  verifyLogin,
} from "./auth-service.ts";
import { sha256 } from "./hash-utils.ts";
import { fetchEdgeEverApp } from "./index.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import { registerUserRoutes } from "./user-routes.ts";
import { ensureUserWorkspace } from "./workspace-provisioning.ts";

const ownerAuth = {
  kind: "user",
  actorType: "user",
  actorId: "usr_owner",
  username: "owner",
  displayName: "Owner",
  scopes: [],
  workspaceId: "ws_owner",
  role: "owner",
};

const createEnvironment = (rows = []) => ({
  storage: {
    db: {
      prepare: () => ({
        all: async () => ({ results: rows }),
      }),
      batch: async () => [],
    },
    resources: {},
  },
});

const createApp = (authenticateRequest) => {
  const app = new Hono();
  registerUserRoutes(app, {
    authenticateRequest,
    getInstanceUser: async () => null,
  });
  return app;
};

describe("user route contracts", () => {
  test("rejects unauthenticated user listing", async () => {
    const app = createApp(async () => null);
    const response = await app.request("/api/v1/users", {}, createEnvironment());

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "unauthorized" } });
  });

  test("rejects non-owner user listing", async () => {
    const app = createApp(async () => ({ ...ownerAuth, role: "member" }));
    const response = await app.request("/api/v1/users", {}, createEnvironment());

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "forbidden" } });
  });

  test("maps owner-visible users at the HTTP boundary", async () => {
    const app = createApp(async () => ownerAuth);
    const response = await app.request("/api/v1/users", {}, createEnvironment([{
      id: "usr_member",
      username: "writer",
      password_hash: "hidden",
      display_name: "Writer",
      is_disabled: 0,
      last_login_at: null,
      created_at: "2026-08-08T00:00:00.000Z",
      role: "member",
    }]));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      users: [{
        id: "usr_member",
        username: "writer",
        displayName: "Writer",
        role: "member",
        isDisabled: false,
        lastLoginAt: null,
        createdAt: "2026-08-08T00:00:00.000Z",
      }],
    });
  });
});


describe("instance attachment storage usage", () => {
  for (const [name, auth, status] of [
    ["anonymous requests", null, 401],
    ["members", { ...ownerAuth, role: "member" }, 403],
    ["API tokens even with owner role", { ...ownerAuth, kind: "token", actorType: "agent", scopes: ["read:resources"] }, 403],
  ]) {
    test(`rejects ${name} before querying storage`, async () => {
      const app = createApp(async () => auth);
      const response = await app.request("/api/v1/instance/storage-usage", {}, {
        storage: { db: { prepare() { throw new Error("Unauthorized query"); } } },
      });
      expect(response.status).toBe(status);
    });
  }

  test("aggregates every workspace without a list limit, excluding deleted resources", async () => {
    const sqlite = new Database(":memory:");
    try {
      sqlite.exec(`
        CREATE TABLE users (id TEXT PRIMARY KEY, is_disabled INTEGER);
        CREATE TABLE workspace_members (workspace_id TEXT, user_id TEXT);
        CREATE TABLE memos (id TEXT PRIMARY KEY, workspace_id TEXT, is_deleted INTEGER);
        CREATE TABLE resources (id TEXT, workspace_id TEXT, memo_id TEXT, kind TEXT, byte_size INTEGER, is_deleted INTEGER);
        INSERT INTO users VALUES ('owner', 0), ('disabled_member', 1), ('empty_member', 0);
        INSERT INTO workspace_members VALUES ('ws_owner', 'owner'), ('ws_member', 'disabled_member'), ('ws_empty', 'empty_member');
        INSERT INTO memos VALUES ('owner_note', 'ws_owner', 0), ('member_note', 'ws_member', 0), ('trash_note', 'ws_member', 1);
        INSERT INTO resources VALUES ('res_member_note', 'ws_member', 'member_note', 'attachment', 2048, 0), ('res_trash_note', 'ws_member', 'trash_note', 'image', 8192, 1), ('res_owner_deleted', 'ws_owner', 'owner_note', 'attachment', 4096, 1);
      `);
      const insert = sqlite.query("INSERT INTO resources VALUES (?, 'ws_owner', 'owner_note', 'image', 1024, 0)");
      for (let index = 0; index < 501; index++) insert.run("res_owner_" + index);
      const env = { storage: { db: { prepare: (sql) => ({ first: async () => sqlite.query(sql).get(), all: async () => ({ results: sqlite.query(sql).all() }) }) } } };
      const app = createApp(async () => ownerAuth);
      const response = await app.request("/api/v1/instance/storage-usage", {}, env);
      expect(response.status).toBe(200);
      const result = await response.json();
      expect(result.summary).toEqual({
        totalCount: 502, totalBytes: 501 * 1024 + 2048, imageCount: 501, attachmentCount: 1, documentCount: 0, otherCount: 0,
      });
      expect(result.users.sort((a, b) => a.userId.localeCompare(b.userId))).toEqual([
        { userId: "disabled_member", summary: { totalCount: 1, totalBytes: 2048, imageCount: 0, attachmentCount: 1, documentCount: 0, otherCount: 0 } },
        { userId: "empty_member", summary: { totalCount: 0, totalBytes: 0, imageCount: 0, attachmentCount: 0, documentCount: 0, otherCount: 0 } },
        { userId: "owner", summary: { totalCount: 501, totalBytes: 501 * 1024, imageCount: 501, attachmentCount: 0, documentCount: 0, otherCount: 0 } },
      ]);
      expect(result.users.reduce((sum, user) => sum + user.summary.totalBytes, 0)).toBe(result.summary.totalBytes);
      sqlite.exec("DELETE FROM resources");
      const empty = await app.request("/api/v1/instance/storage-usage", {}, env);
      const emptyResult = await empty.json();
      expect(emptyResult.summary).toEqual({
        totalCount: 0, totalBytes: 0, imageCount: 0, attachmentCount: 0, documentCount: 0, otherCount: 0,
      });
      expect(emptyResult.users).toHaveLength(3);
      for (const user of emptyResult.users) expect(user.summary).toEqual(emptyResult.summary);
    } finally {
      sqlite.close();
    }
  });
});

const instances = [];
const tempDirs = [];
afterEach(() => {
  for (const sqlite of instances.splice(0)) sqlite.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// A real instance: every migration, the production auth and user routes, and
// sessions that come from a genuine password login.
const createInstance = async ({ demoMode = false, foreignKeys = false } = {}) => {
  const sqlite = new Database(":memory:");
  instances.push(sqlite);
  if (foreignKeys) sqlite.exec("PRAGMA foreign_keys = ON");
  for (const path of globSync("migrations/*.sql").sort()) sqlite.exec(readFileSync(path, "utf8"));
  sqlite.query("INSERT INTO users (id, username, password_hash, display_name) VALUES (?, ?, ?, ?)")
    .run("usr_owner", "owner", await hashPassword("owner-password"), "Owner");
  sqlite.query("INSERT INTO api_tokens (id, name, token_hash, scopes_json, workspace_id) VALUES (?, ?, ?, ?, ?)")
    .run("tok_agent", "Agent", await sha256("agent-token"), JSON.stringify(["read:memos", "write:memos"]), "ws_default");

  const resourcesDir = mkdtempSync(join(tmpdir(), "edgeever-user-routes-"));
  tempDirs.push(resourcesDir);

  const app = new Hono();
  registerAuthRoutes(app, {
    authenticateRequest,
    authenticateSession,
    createSession,
    ensureUserWorkspace,
    getBearerToken,
    getInstanceAuthMode,
    getLoginAttemptKeys,
    isDemoEnvironment: () => demoMode,
    isDemoMode: () => demoMode,
    revokeSession,
    setSessionCookie,
    tooManyLoginAttempts,
    verifyLogin,
  });
  registerUserRoutes(app, { authenticateRequest, getInstanceUser });
  const storage = createSelfHostedStorageAdapter(sqlite, resourcesDir);
  const environment = {
    storage,
    EDGE_EVER_DEMO_MODE: demoMode ? "true" : "false",
    EDGE_EVER_AUTH_USERNAME: "owner",
  };

  const request = (path, { token, method = "GET", body } = {}) => app.request(path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, environment);
  const login = async (username, password) => {
    const response = await request("/api/v1/auth/login", { method: "POST", body: { username, password } });
    return { status: response.status, body: await response.json() };
  };
  const sessionsOf = (userId) => sqlite.query(
    "SELECT id, revoked_at FROM sessions WHERE user_id = ? ORDER BY created_at",
  ).all(userId);

  const owner = await login("owner", "owner-password");
  expect(owner.status).toBe(200);
  expect(owner.body.user.role).toBe("owner");
  return { sqlite, storage, resourcesDir, request, login, sessionsOf, ownerToken: owner.body.sessionToken };
};

const createMember = async (instance, input = {}) => {
  const response = await instance.request("/api/v1/users", {
    token: instance.ownerToken,
    method: "POST",
    body: { username: "writer", password: "writer-password", displayName: "Writer", ...input },
  });
  expect(response.status).toBe(201);
  return (await response.json()).user;
};

describe("instance user management with a real database", () => {
  test("lets the owner create a member with a provisioned personal workspace", async () => {
    const instance = await createInstance();
    const response = await instance.request("/api/v1/users", {
      token: instance.ownerToken,
      method: "POST",
      body: { username: "  writer  ", password: "writer-password", displayName: "Writer" },
    });

    expect(response.status).toBe(201);
    const { user } = await response.json();
    expect(user).toEqual({
      id: expect.stringMatching(/^usr_/),
      username: "writer",
      displayName: "Writer",
      role: "member",
      isDisabled: false,
      lastLoginAt: null,
      createdAt: expect.any(String),
    });
    expect(JSON.stringify(user)).not.toContain("password");

    const stored = instance.sqlite.query("SELECT password_hash FROM users WHERE id = ?").get(user.id);
    expect(stored.password_hash).not.toBe("writer-password");
    expect(await verifyPassword("writer-password", stored.password_hash)).toBe(true);

    const membership = instance.sqlite.query(
      `SELECT wm.workspace_id, wm.role, w.name, w.is_personal
       FROM workspace_members wm INNER JOIN workspaces w ON w.id = wm.workspace_id
       WHERE wm.user_id = ?`,
    ).all(user.id);
    expect(membership).toEqual([{
      workspace_id: expect.stringMatching(/^ws_/),
      role: "member",
      name: "Writer's workspace",
      is_personal: 1,
    }]);
    const workspaceId = membership[0].workspace_id;
    expect(workspaceId).not.toBe("ws_default");
    expect(instance.sqlite.query(
      "SELECT COUNT(*) AS count FROM resource_folders WHERE workspace_id = ? AND parent_id IS NULL",
    ).get(workspaceId).count).toBe(1);
    expect(instance.sqlite.query("SELECT COUNT(*) AS count FROM notebooks WHERE workspace_id = ?").get(workspaceId).count)
      .toBeGreaterThan(0);
    expect(instance.sqlite.query("SELECT COUNT(*) AS count FROM workspace_seed_localizations WHERE workspace_id = ?")
      .get(workspaceId).count).toBe(1);
    expect(instance.sqlite.query("SELECT actor_id, entity_id FROM audit_events WHERE action = 'user.create'").all())
      .toEqual([{ actor_id: "usr_owner", entity_id: user.id }]);

    const memberLogin = await instance.login("writer", "writer-password");
    expect(memberLogin.status).toBe(200);
    expect(memberLogin.body.user).toEqual({ id: user.id, username: "writer", displayName: "Writer", role: "member" });

    const listing = await instance.request("/api/v1/users", { token: instance.ownerToken });
    expect(listing.status).toBe(200);
    const { users } = await listing.json();
    expect(users.map((entry) => [entry.username, entry.role])).toEqual([["owner", "owner"], ["writer", "member"]]);
    expect(users[1].lastLoginAt).toEqual(expect.any(String));
    expect(JSON.stringify(users)).not.toContain("password");
  });

  test("defaults the display name to the username", async () => {
    const instance = await createInstance();
    const user = await createMember(instance, { username: "reader", displayName: undefined });
    expect(user.displayName).toBe("reader");
    expect(instance.sqlite.query(
      "SELECT w.name FROM workspaces w INNER JOIN workspace_members wm ON wm.workspace_id = w.id WHERE wm.user_id = ?",
    ).get(user.id).name).toBe("reader's workspace");
  });

  test("rejects duplicate usernames exactly as stored, which is case-sensitive", async () => {
    const instance = await createInstance();
    await createMember(instance);

    for (const username of ["writer", " writer ", "owner"]) {
      const duplicate = await instance.request("/api/v1/users", {
        token: instance.ownerToken,
        method: "POST",
        body: { username, password: "another-password" },
      });
      expect(duplicate.status).toBe(409);
      expect(await duplicate.json()).toMatchObject({ error: { code: "username_exists" } });
    }

    // users.username is a plain UNIQUE TEXT column and the lookup is an exact
    // match, so a case variant becomes a separate account.
    const caseVariant = await instance.request("/api/v1/users", {
      token: instance.ownerToken,
      method: "POST",
      body: { username: "Writer", password: "another-password" },
    });
    expect(caseVariant.status).toBe(201);
    expect(instance.sqlite.query("SELECT username FROM users ORDER BY username").all().map((row) => row.username))
      .toEqual(["Writer", "owner", "writer"]);
  });

  test("validates usernames and passwords before writing anything", async () => {
    const instance = await createInstance();
    for (const body of [
      { username: "   ", password: "long-enough" },
      { username: "x".repeat(81), password: "long-enough" },
      { username: "short-password", password: "1234567" },
      { username: "huge-password", password: "x".repeat(513) },
      { username: "long-name", password: "long-enough", displayName: "x".repeat(81) },
      { password: "long-enough" },
    ]) {
      const response = await instance.request("/api/v1/users", { token: instance.ownerToken, method: "POST", body });
      expect(response.status).toBe(400);
    }
    expect(instance.sqlite.query("SELECT COUNT(*) AS count FROM users").get().count).toBe(1);
    expect(instance.sqlite.query("SELECT COUNT(*) AS count FROM workspaces").get().count).toBe(1);
  });

  test("allows only the owner's interactive session to list, create and update users", async () => {
    const instance = await createInstance();
    const member = await createMember(instance);
    const memberToken = (await instance.login("writer", "writer-password")).body.sessionToken;

    const attempts = [
      ["/api/v1/users", { method: "GET" }],
      ["/api/v1/users", { method: "POST", body: { username: "intruder", password: "intruder-password" } }],
      [`/api/v1/users/${member.id}`, { method: "PATCH", body: { isDisabled: true } }],
      ["/api/v1/users/usr_owner", { method: "PATCH", body: { password: "taken-over-password" } }],
      ["/api/v1/instance/storage-usage", { method: "GET" }],
    ];
    for (const [path, options] of attempts) {
      expect((await instance.request(path, { ...options })).status).toBe(401);
      expect((await instance.request(path, { ...options, token: "not-a-session" })).status).toBe(401);
      expect((await instance.request(path, { ...options, token: memberToken })).status).toBe(403);
      expect((await instance.request(path, { ...options, token: "agent-token" })).status).toBe(403);
    }

    expect(instance.sqlite.query("SELECT username, is_disabled FROM users ORDER BY username").all()).toEqual([
      { username: "owner", is_disabled: 0 },
      { username: "writer", is_disabled: 0 },
    ]);
    expect((await instance.login("owner", "owner-password")).status).toBe(200);
  });

  test("does not let the owner disable the instance owner", async () => {
    const instance = await createInstance();
    const response = await instance.request("/api/v1/users/usr_owner", {
      token: instance.ownerToken,
      method: "PATCH",
      body: { isDisabled: true },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "bad_request" } });
    expect(instance.sqlite.query("SELECT is_disabled FROM users WHERE id = 'usr_owner'").get().is_disabled).toBe(0);
    expect(instance.sessionsOf("usr_owner").map((session) => session.revoked_at)).toEqual([null]);
    expect((await instance.request("/api/v1/users", { token: instance.ownerToken })).status).toBe(200);
  });

  test("rejects unknown users and invalid updates", async () => {
    const instance = await createInstance();
    const missing = await instance.request("/api/v1/users/usr_missing", {
      token: instance.ownerToken,
      method: "PATCH",
      body: { displayName: "Ghost" },
    });
    expect(missing.status).toBe(404);

    const member = await createMember(instance);
    for (const body of [{}, { password: "short" }, { isDisabled: "yes" }]) {
      const response = await instance.request(`/api/v1/users/${member.id}`, {
        token: instance.ownerToken,
        method: "PATCH",
        body,
      });
      expect(response.status).toBe(400);
    }
  });

  test("renames a member without ending their sessions", async () => {
    const instance = await createInstance();
    const member = await createMember(instance);
    const memberToken = (await instance.login("writer", "writer-password")).body.sessionToken;

    const response = await instance.request(`/api/v1/users/${member.id}`, {
      token: instance.ownerToken,
      method: "PATCH",
      body: { displayName: "Senior Writer" },
    });

    expect(response.status).toBe(200);
    expect((await response.json()).user).toMatchObject({ id: member.id, displayName: "Senior Writer", isDisabled: false });
    expect(instance.sessionsOf(member.id).map((session) => session.revoked_at)).toEqual([null]);
    expect((await instance.request("/api/v1/auth/sessions", { token: memberToken })).status).toBe(200);
  });

  test("resetting a member's password revokes every session of that member only", async () => {
    const instance = await createInstance();
    const member = await createMember(instance);
    const memberToken = (await instance.login("writer", "writer-password")).body.sessionToken;

    const response = await instance.request(`/api/v1/users/${member.id}`, {
      token: instance.ownerToken,
      method: "PATCH",
      body: { password: "replacement-password" },
    });

    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain("password");
    expect(instance.sessionsOf(member.id).every((session) => session.revoked_at !== null)).toBe(true);
    expect(instance.sessionsOf("usr_owner").map((session) => session.revoked_at)).toEqual([null]);
    expect((await instance.request("/api/v1/auth/sessions", { token: memberToken })).status).toBe(401);
    expect((await instance.login("writer", "writer-password")).status).toBe(401);
    expect((await instance.login("writer", "replacement-password")).status).toBe(200);
    expect(JSON.parse(instance.sqlite.query(
      "SELECT metadata_json FROM audit_events WHERE action = 'user.update'",
    ).get().metadata_json)).toEqual({ passwordReset: true });
  });

  test("resetting the owner's own password signs out the current owner session too", async () => {
    const instance = await createInstance();
    const response = await instance.request("/api/v1/users/usr_owner", {
      token: instance.ownerToken,
      method: "PATCH",
      body: { password: "new-owner-password" },
    });

    expect(response.status).toBe(200);
    expect(instance.sessionsOf("usr_owner").every((session) => session.revoked_at !== null)).toBe(true);
    expect((await instance.request("/api/v1/users", { token: instance.ownerToken })).status).toBe(401);
    expect((await instance.login("owner", "new-owner-password")).body.user.role).toBe("owner");
  });

  test("disabling a member revokes their sessions and blocks login until re-enabled", async () => {
    const instance = await createInstance();
    const member = await createMember(instance);
    const memberToken = (await instance.login("writer", "writer-password")).body.sessionToken;

    const disabled = await instance.request(`/api/v1/users/${member.id}`, {
      token: instance.ownerToken,
      method: "PATCH",
      body: { isDisabled: true },
    });
    expect(disabled.status).toBe(200);
    expect((await disabled.json()).user.isDisabled).toBe(true);
    expect(instance.sessionsOf(member.id).every((session) => session.revoked_at !== null)).toBe(true);
    expect((await instance.request("/api/v1/auth/sessions", { token: memberToken })).status).toBe(401);
    expect((await instance.login("writer", "writer-password")).status).toBe(401);

    const listed = await (await instance.request("/api/v1/users", { token: instance.ownerToken })).json();
    expect(listed.users.find((entry) => entry.id === member.id).isDisabled).toBe(true);

    const enabled = await instance.request(`/api/v1/users/${member.id}`, {
      token: instance.ownerToken,
      method: "PATCH",
      body: { isDisabled: false },
    });
    expect(enabled.status).toBe(200);
    expect((await enabled.json()).user.isDisabled).toBe(false);
    // Re-enabling the account does not bring the revoked session back.
    expect((await instance.request("/api/v1/auth/sessions", { token: memberToken })).status).toBe(401);
    expect((await instance.login("writer", "writer-password")).status).toBe(200);
  });

  test("disabling a member blocks their API tokens on REST and MCP without deleting them, and re-enabling restores access", async () => {
    const sqlite = new Database(":memory:");
    instances.push(sqlite);
    for (const path of globSync("migrations/*.sql").sort()) sqlite.exec(readFileSync(path, "utf8"));
    sqlite.query("INSERT INTO users (id, username, password_hash, display_name) VALUES (?, ?, ?, ?)")
      .run("usr_owner", "owner", await hashPassword("owner-password"), "Owner");

    const resourcesDir = mkdtempSync(join(tmpdir(), "edgeever-disabled-token-"));
    tempDirs.push(resourcesDir);
    const env = {
      storage: createSelfHostedStorageAdapter(sqlite, resourcesDir),
      EDGE_EVER_AUTH_USERNAME: "owner",
    };
    const executionContext = { waitUntil: () => undefined, passThroughOnException: () => undefined };
    const fetchApp = (path, { token, method = "GET", body, headers = {} } = {}) => {
      const requestInit = {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...headers,
        },
      };
      if (body !== undefined) requestInit.body = JSON.stringify(body);
      return fetchEdgeEverApp(
        new Request(`https://notes.example.com${path}`, requestInit),
        env,
        executionContext,
      );
    };
    const mcpSearch = (token) => fetchApp("/mcp", {
      token,
      method: "POST",
      headers: { Accept: "application/json, text/event-stream" },
      body: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "search_memos", arguments: { query: "hello" } },
      },
    });

    const ownerLogin = await (await fetchApp("/api/v1/auth/login", {
      method: "POST",
      body: { username: "owner", password: "owner-password" },
    })).json();
    const ownerSession = ownerLogin.sessionToken;
    const ownerApiToken = (await (await fetchApp("/api/v1/api-tokens", {
      token: ownerSession,
      method: "POST",
      body: { name: "Owner MCP", scopes: ["read:memos", "write:memos"], notebookAccess: null },
    })).json()).token;

    const createdMember = await (await fetchApp("/api/v1/users", {
      token: ownerSession,
      method: "POST",
      body: { username: "mallory", displayName: "Mallory", password: "mallory-password" },
    })).json();
    const memberId = createdMember.user.id;
    const memberSession = (await (await fetchApp("/api/v1/auth/login", {
      method: "POST",
      body: { username: "mallory", password: "mallory-password" },
    })).json()).sessionToken;
    const createdToken = await (await fetchApp("/api/v1/api-tokens", {
      token: memberSession,
      method: "POST",
      body: { name: "Mallory Agent", scopes: ["read:memos", "write:memos"], notebookAccess: null },
    })).json();
    const memberApiToken = createdToken.token;
    const memberTokenId = createdToken.apiToken.id;

    const memberWorkspaceId = sqlite.query("SELECT workspace_id FROM workspace_members WHERE user_id = ?").get(memberId).workspace_id;
    const memberNotebookId = sqlite.query("SELECT id FROM notebooks WHERE workspace_id = ? LIMIT 1").get(memberWorkspaceId).id;

    // While enabled, member's API token works on both REST and MCP.
    expect((await fetchApp("/api/v1/memos", {
      token: memberApiToken,
      method: "POST",
      body: { notebookId: memberNotebookId, title: "Before disable", contentMarkdown: "hello from mallory" },
    })).status).toBe(201);
    expect((await fetchApp("/api/v1/memos", { token: memberApiToken })).status).toBe(200);
    const mcpBefore = await mcpSearch(memberApiToken);
    expect(mcpBefore.status).toBe(200);
    expect((await mcpBefore.json()).result.isError).toBe(false);

    // Owner disables member: API token stays stored (not deleted/revoked) but cannot authenticate.
    expect((await fetchApp(`/api/v1/users/${memberId}`, {
      token: ownerSession,
      method: "PATCH",
      body: { isDisabled: true },
    })).status).toBe(200);

    const tokenRowWhileDisabled = sqlite.query("SELECT id, is_revoked FROM api_tokens WHERE id = ?").get(memberTokenId);
    expect(tokenRowWhileDisabled).toEqual({ id: memberTokenId, is_revoked: 0 });

    expect((await fetchApp("/api/v1/memos", {
      token: memberApiToken,
      method: "POST",
      body: { notebookId: memberNotebookId, title: "Should fail", contentMarkdown: "blocked" },
    })).status).toBe(401);
    expect((await fetchApp("/api/v1/memos", { token: memberApiToken })).status).toBe(401);
    const mcpWhileDisabled = await mcpSearch(memberApiToken);
    expect(mcpWhileDisabled.status).toBe(401);
    expect((await mcpWhileDisabled.json()).error.code).toBe(-32001);

    // Owner's own API token on ws_default remains unaffected.
    expect((await fetchApp("/api/v1/memos", { token: ownerApiToken })).status).toBe(200);
    expect((await mcpSearch(ownerApiToken)).status).toBe(200);

    // Orphaned token in a non-default workspace with no members fails closed.
    sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_orphan', 'Orphan', 1)").run();
    sqlite.query("INSERT INTO api_tokens (id, workspace_id, name, token_hash, scopes_json) VALUES ('tok_orphan', 'ws_orphan', 'Orphan', ?, ?)")
      .run(await sha256("orphan-token"), JSON.stringify(["read:memos"]));
    expect((await fetchApp("/api/v1/memos", { token: "orphan-token" })).status).toBe(401);

    // Re-enabling member restores their preserved API token on REST and MCP.
    expect((await fetchApp(`/api/v1/users/${memberId}`, {
      token: ownerSession,
      method: "PATCH",
      body: { isDisabled: false },
    })).status).toBe(200);
    expect((await fetchApp("/api/v1/memos", { token: memberApiToken })).status).toBe(200);
    const mcpAfterReenable = await mcpSearch(memberApiToken);
    expect(mcpAfterReenable.status).toBe(200);
    expect((await mcpAfterReenable.json()).result.isError).toBe(false);
  });

  test("reports storage usage per member workspace from migrated tables", async () => {
    const instance = await createInstance();
    const member = await createMember(instance);
    const memberWorkspace = instance.sqlite.query("SELECT workspace_id FROM workspace_members WHERE user_id = ?")
      .get(member.id).workspace_id;
    const notebookIn = (workspaceId) => instance.sqlite.query(
      "SELECT id FROM notebooks WHERE workspace_id = ? LIMIT 1",
    ).get(workspaceId).id;
    const insertMemo = instance.sqlite.query("INSERT INTO memos (id, notebook_id, workspace_id) VALUES (?, ?, ?)");
    insertMemo.run("memo_owner", notebookIn("ws_default"), "ws_default");
    insertMemo.run("memo_member", notebookIn(memberWorkspace), memberWorkspace);
    const insertResource = instance.sqlite.query(
      "INSERT INTO resources (id, workspace_id, folder_id, memo_id, object_key, kind, asset_category, byte_size, name_key, is_deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    insertResource.run("res_owner_image", "ws_default", "rf_root_ws_default", "memo_owner", "owner/image", "image", "image", 1000, "owner-image", 0);
    insertResource.run("res_member_file", memberWorkspace, "rf_root_" + memberWorkspace, "memo_member", "member/file", "attachment", "other", 300, "member-file", 0);
    insertResource.run("res_member_image", memberWorkspace, "rf_root_" + memberWorkspace, "memo_member", "member/image", "image", "image", 20, "member-image", 0);
    insertResource.run("res_member_deleted", memberWorkspace, "rf_root_" + memberWorkspace, "memo_member", "member/deleted", "attachment", "other", 5000, "member-deleted", 1);

    const response = await instance.request("/api/v1/instance/storage-usage", { token: instance.ownerToken });

    expect(response.status).toBe(200);
    const usage = await response.json();
    // The owner's first authenticated request also writes the installation example files.
    const seeded = instance.sqlite.query(
      `SELECT COUNT(*) AS totalCount,
              COALESCE(SUM(byte_size), 0) AS totalBytes,
              COALESCE(SUM(CASE WHEN kind = 'image' THEN 1 ELSE 0 END), 0) AS imageCount,
              COALESCE(SUM(CASE WHEN kind = 'attachment' THEN 1 ELSE 0 END), 0) AS attachmentCount
       FROM resources
       WHERE is_deleted = 0 AND object_key LIKE 'examples/%'`,
    ).get();
    expect(usage.summary).toEqual({
      totalCount: 3 + seeded.totalCount,
      totalBytes: 1320 + seeded.totalBytes,
      imageCount: 2 + seeded.imageCount,
      attachmentCount: 1 + seeded.attachmentCount,
      documentCount: 0,
      otherCount: 0,
    });
    const byUser = Object.fromEntries(usage.users.map((entry) => [entry.userId, entry.summary]));
    expect(byUser).toEqual({
      [member.id]: { totalCount: 2, totalBytes: 320, imageCount: 1, attachmentCount: 1, documentCount: 0, otherCount: 0 },
      usr_owner: {
        totalCount: 1 + seeded.totalCount,
        totalBytes: 1000 + seeded.totalBytes,
        imageCount: 1 + seeded.imageCount,
        attachmentCount: seeded.attachmentCount,
        documentCount: 0,
        otherCount: 0,
      },
    });
  });

  test("enforces owner-only authorization and protects owner and demo accounts on delete", async () => {
    const instance = await createInstance({ foreignKeys: true });
    const member = await createMember(instance);
    const memberToken = (await instance.login("writer", "writer-password")).body.sessionToken;

    expect((await instance.request(`/api/v1/users/${member.id}`, { method: "DELETE" })).status).toBe(401);
    expect((await instance.request(`/api/v1/users/${member.id}`, { token: memberToken, method: "DELETE" })).status).toBe(403);
    expect((await instance.request(`/api/v1/users/${member.id}`, { token: "agent-token", method: "DELETE" })).status).toBe(403);

    const deleteOwner = await instance.request("/api/v1/users/usr_owner", { token: instance.ownerToken, method: "DELETE" });
    expect(deleteOwner.status).toBe(400);
    expect(instance.sqlite.query("SELECT id FROM users WHERE id = 'usr_owner'").get()).toBeTruthy();

    const missing = await instance.request("/api/v1/users/usr_missing", { token: instance.ownerToken, method: "DELETE" });
    expect(missing.status).toBe(404);

    const demoInstance = await createInstance({ demoMode: true, foreignKeys: true });
    const deleteDemoOwner = await demoInstance.request("/api/v1/users/usr_owner", {
      token: demoInstance.ownerToken,
      method: "DELETE",
    });
    expect(deleteDemoOwner.status).toBe(403);
    expect(demoInstance.sqlite.query("SELECT id FROM users WHERE id = 'usr_owner'").get()).toBeTruthy();
  });

  test("cascade-deletes a member's nested attachment folders", async () => {
    const instance = await createInstance({ foreignKeys: true });
    const member = await createMember(instance);
    const memberWs = instance.sqlite.query("SELECT workspace_id FROM workspace_members WHERE user_id = ?")
      .get(member.id).workspace_id;
    const now = "2026-12-07T00:00:00.000Z";
    instance.sqlite.query(
      "INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key, created_at, updated_at) VALUES (?, ?, ?, 'Docs', 'docs', ?, ?)",
    ).run("rf_member_docs", memberWs, "rf_root_" + memberWs, now, now);

    const response = await instance.request("/api/v1/users/" + member.id, {
      token: instance.ownerToken,
      method: "DELETE",
    });

    expect(response.status).toBe(200);
    expect(instance.sqlite.query("SELECT id FROM resource_folders WHERE workspace_id = ?").all(memberWs)).toEqual([]);
  });

  test("cascade-deletes a member's workspace, notes, shares, tokens, and stored objects while preserving owner data", async () => {
    const instance = await createInstance({ foreignKeys: true });
    const member = await createMember(instance);
    const memberLogin = await instance.login("writer", "writer-password");
    const memberToken = memberLogin.body.sessionToken;
    const memberWs = instance.sqlite.query("SELECT workspace_id FROM workspace_members WHERE user_id = ?")
      .get(member.id).workspace_id;

    // Provision nested notebooks, memos (including merge link), contents, revisions, tags, shares (outbound & inbound),
    // API tokens, 2FA/recovery records, pending/publish/resource blobs, and shared table view indexes.
    const now = "2026-12-07T00:00:00.000Z";
    const ownerNb = instance.sqlite.query("SELECT id FROM notebooks WHERE workspace_id = 'ws_default' LIMIT 1").get().id;
    const memberParentNb = instance.sqlite.query("SELECT id FROM notebooks WHERE workspace_id = ? LIMIT 1").get(memberWs).id;
    const memberChildNb = "nb_member_child";
    instance.sqlite.query(
      "INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key, created_at, updated_at) VALUES (?, ?, ?, 'Docs', 'docs', ?, ?)",
    ).run("rf_member_docs", memberWs, "rf_root_" + memberWs, now, now);
    instance.sqlite.query(
      "INSERT INTO notebooks (id, workspace_id, parent_id, name, slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(memberChildNb, memberWs, memberParentNb, "Child", "child", now, now);

    instance.sqlite.query("INSERT INTO memos (id, notebook_id, workspace_id, title) VALUES (?, ?, ?, ?)").run("memo_owner_keep", ownerNb, "ws_default", "Owner Note");
    instance.sqlite.query("INSERT INTO memos (id, notebook_id, workspace_id, title) VALUES (?, ?, ?, ?)").run("memo_m_target", memberParentNb, memberWs, "Merged Target");
    instance.sqlite.query("INSERT INTO memos (id, notebook_id, workspace_id, title, merged_into_memo_id) VALUES (?, ?, ?, ?, ?)").run("memo_m_child", memberChildNb, memberWs, "Member Child", "memo_m_target");
    instance.sqlite.query(
      "INSERT INTO memo_contents (memo_id, schema_version, content_json, content_markdown, content_text, content_hash, revision, created_at, updated_at) VALUES (?, 1, '{}', 'hi', 'hi', 'h', 1, ?, ?)",
    ).run("memo_m_child", now, now);
    instance.sqlite.query(
      "INSERT INTO memo_tags (memo_id, workspace_id, name, normalized_name) VALUES (?, ?, 'Work', 'work')",
    ).run("memo_m_child", memberWs);
    instance.sqlite.query(
      "INSERT INTO memo_shares (id, memo_id, workspace_id, token, created_by, created_at, updated_at, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("shr_m", "memo_m_child", memberWs, "tok_shr_m", member.id, now, now, "member-slug");
    instance.sqlite.query(
      "INSERT INTO memo_share_slug_claims (slug, workspace_id, created_at) VALUES (?, ?, ?)",
    ).run("member-slug", memberWs, now);
    instance.sqlite.query(
      "INSERT INTO internal_memo_shares (id, memo_id, workspace_id, target_user_id, permission, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'read', ?, ?, ?)",
    ).run("ishr_in", "memo_owner_keep", "ws_default", member.id, "usr_owner", now, now);
    instance.sqlite.query(
      "INSERT INTO internal_memo_shares (id, memo_id, workspace_id, target_user_id, permission, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'read', ?, ?, ?)",
    ).run("ishr_out", "memo_m_child", memberWs, "usr_owner", member.id, now, now);
    instance.sqlite.query(
      "INSERT INTO api_tokens (id, name, token_hash, scopes_json, workspace_id) VALUES (?, ?, ?, ?, ?)",
    ).run("tok_member", "Member Token", await sha256("member-api-tok"), "[\"read:memos\"]", memberWs);
    instance.sqlite.query(
      "INSERT INTO user_totp (user_id, secret_encrypted, created_at, updated_at) VALUES (?, ?, ?, ?)",
    ).run(member.id, "enc-secret", now, now);

    // Put real files in local object storage for both owner and member.
    await instance.storage.resources.put("owner/keep.png", new Uint8Array([1, 2, 3]));
    await instance.storage.resources.put("member/att.bin", new Uint8Array([4, 5, 6]));
    await instance.storage.resources.put("member/pending.bin", new Uint8Array([7, 8]));
    await instance.storage.resources.put("member/pub.png", new Uint8Array([9, 10]));
    instance.sqlite.query(
      "INSERT INTO resources (id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size) VALUES (?, 'ws_default', 'rf_root_ws_default', ?, 'local', ?, 'builtin', 'image', 'image', 'image/png', 'keep.png', 'keep.png', 3)",
    ).run("res_owner_keep", "memo_owner_keep", "owner/keep.png");
    instance.sqlite.query(
      "INSERT INTO resources (id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size) VALUES (?, ?, ?, ?, 'local', ?, 'builtin', 'attachment', 'other', 'application/octet-stream', 'att.bin', 'att.bin', 3)",
    ).run("res_m_att", memberWs, "rf_member_docs", "memo_m_child", "member/att.bin");
    instance.sqlite.query(
      "INSERT INTO pending_resources (id, workspace_id, token_hash, state, kind, mime_type, filename, byte_size, object_key, bucket_name, storage_config_id, actor_type, actor_id, created_at, upload_expires_at, expires_at) VALUES (?, ?, ?, 'uploaded', 'attachment', 'application/octet-stream', 'pending.bin', 2, ?, 'local', 'builtin', 'user', ?, ?, ?, ?)",
    ).run("pres_m", memberWs, "th_m", "member/pending.bin", member.id, now, now, now);
    instance.sqlite.query(
      "INSERT INTO publish_images (token, workspace_id, sha256, object_key, storage_config_id, mime_type, byte_size, created_at) VALUES (?, ?, 'sha_pub', ?, 'builtin', 'image/png', 2, ?)",
    ).run("pub_m", memberWs, "member/pub.png", now);

    const response = await instance.request(`/api/v1/users/${member.id}`, {
      token: instance.ownerToken,
      method: "DELETE",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });

    // Member account, workspace, notes, shares, tokens, sync log, and stored objects are gone.
    expect(instance.sqlite.query("SELECT id FROM users WHERE id = ?").get(member.id)).toBeNull();
    expect(instance.sqlite.query("SELECT id FROM workspaces WHERE id = ?").get(memberWs)).toBeNull();
    expect(instance.sqlite.query("SELECT id FROM sessions WHERE user_id = ?").all(member.id)).toEqual([]);
    expect(instance.sqlite.query("SELECT id FROM resource_folders WHERE workspace_id = ?").all(memberWs)).toEqual([]);
    expect(instance.sqlite.query("SELECT id FROM notebooks WHERE workspace_id = ?").all(memberWs)).toEqual([]);
    expect(instance.sqlite.query("SELECT id FROM memos WHERE workspace_id = ?").all(memberWs)).toEqual([]);
    expect(instance.sqlite.query("SELECT id FROM resources WHERE memo_id = 'memo_m_child'").all()).toEqual([]);
    expect(instance.sqlite.query("SELECT id FROM api_tokens WHERE workspace_id = ?").all(memberWs)).toEqual([]);
    expect(instance.sqlite.query("SELECT slug FROM memo_share_slug_claims WHERE workspace_id = ?").all(memberWs)).toEqual([]);
    expect(instance.sqlite.query("SELECT id FROM mobile_sync_changes WHERE workspace_id = ?").all(memberWs)).toEqual([]);
    expect(instance.sqlite.query("SELECT id FROM internal_memo_shares WHERE id IN ('ishr_in', 'ishr_out')").all()).toEqual([]);
    expect(existsSync(join(instance.resourcesDir, "member/att.bin"))).toBe(false);
    expect(existsSync(join(instance.resourcesDir, "member/pending.bin"))).toBe(false);
    expect(existsSync(join(instance.resourcesDir, "member/pub.png"))).toBe(false);

    // Member session & login fail; owner account, workspace, memo, and object are intact; audit log recorded.
    expect((await instance.request("/api/v1/auth/sessions", { token: memberToken })).status).toBe(401);
    expect((await instance.login("writer", "writer-password")).status).toBe(401);
    expect(instance.sqlite.query("SELECT id FROM memos WHERE id = 'memo_owner_keep'").get()).toBeTruthy();
    expect(existsSync(join(instance.resourcesDir, "owner/keep.png"))).toBe(true);
    expect(instance.sqlite.query("SELECT actor_id, entity_id FROM audit_events WHERE action = 'user.delete'").all())
      .toEqual([{ actor_id: "usr_owner", entity_id: member.id }]);
  });
});
