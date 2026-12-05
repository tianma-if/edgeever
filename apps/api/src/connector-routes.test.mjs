import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { registerConnectorRoutes } from "./connector-routes.ts";

const auth = {
  kind: "user",
  actorType: "user",
  actorId: "usr_owner",
  username: "owner",
  displayName: "Owner",
  scopes: [],
  workspaceId: "ws_connectors",
  role: "owner",
};

class SqlitePreparedStatement {
  constructor(db, sql, bindings = []) {
    this.db = db;
    this.sql = sql;
    this.bindings = bindings;
  }
  bind(...bindings) { return new SqlitePreparedStatement(this.db, this.sql, bindings); }
  async all() { return { results: this.db.query(this.sql).all(...this.bindings), success: true, meta: {} }; }
  async first() { return this.db.query(this.sql).get(...this.bindings) ?? null; }
  async run() {
    this.db.query(this.sql).run(...this.bindings);
    return { results: [], success: true, meta: {} };
  }
}

class SqliteDatabase {
  constructor(db) { this.db = db; }
  prepare(sql) { return new SqlitePreparedStatement(this.db, sql); }
  async batch(statements) {
    return this.db.transaction(() => statements.map((statement) =>
      this.db.query(statement.sql).run(...statement.bindings)))();
  }
}

const jsonResponse = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });

const createFixture = ({ mockFetch, demoMode = false } = {}) => {
  const sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(migration, "utf8"));
  }
  const now = new Date().toISOString();
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)")
    .run(auth.workspaceId, "Connector workspace");
  sqlite.query(
    "INSERT INTO notebooks (id, workspace_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)",
  ).run("nb_connectors_inbox", auth.workspaceId, "Inbox", now, now);

  const app = new Hono();
  app.use("/api/v1/*", async (context, next) => {
    context.set("auth", auth);
    await next();
  });
  registerConnectorRoutes(app, {
    isDemoMode: () => demoMode,
    fetch: mockFetch,
  });

  return {
    app,
    sqlite,
    environment: {
      storage: { db: new SqliteDatabase(sqlite), resources: {} },
      EDGE_EVER_AUTH_PASSWORD: "super-secret-deployment-password-123456",
      EDGE_EVER_RUNTIME: "cloudflare",
    },
  };
};

describe("connector routes", () => {
  test("lists providers, encrypts credentials, runs Notion pull/dedup/update and push with conflict protection", async () => {
    let remoteEditedTime = "2026-12-05T08:00:00.000Z";
    let remoteMarkdown = "# Weekly Plan\n\nInitial version.";
    const mockFetch = async (url, init) => {
      const pathname = new URL(url).pathname;
      if (pathname === "/v1/users/me") {
        return jsonResponse({ name: "My Integration", bot: { workspace_name: "Team" } });
      }
      if (pathname === "/v1/search") {
        return jsonResponse({
          results: [{
            id: "page_abc",
            object: "page",
            url: "https://notion.so/page_abc",
            created_time: "2026-12-01T00:00:00.000Z",
            last_edited_time: remoteEditedTime,
            properties: { title: { type: "title", title: [{ plain_text: "Weekly Plan" }] } },
          }],
          has_more: false,
        });
      }
      if (pathname === "/v1/pages/page_abc/markdown" && (init?.method ?? "GET") === "GET") {
        return jsonResponse({ markdown: remoteMarkdown });
      }
      if (pathname === "/v1/pages/page_abc" && (init?.method ?? "GET") === "GET") {
        return jsonResponse({
          id: "page_abc",
          object: "page",
          url: "https://notion.so/page_abc",
          last_edited_time: remoteEditedTime,
        });
      }
      if (pathname === "/v1/pages/page_abc/markdown" && init?.method === "PATCH") {
        remoteEditedTime = "2026-12-05T11:00:00.000Z";
        return jsonResponse({
          id: "page_abc",
          object: "page",
          url: "https://notion.so/page_abc",
          last_edited_time: remoteEditedTime,
        });
      }
      return jsonResponse({ message: "Not found" }, 404);
    };

    const { app, sqlite, environment } = createFixture({ mockFetch });

    // 1. List providers
    const providersRes = await app.request("/api/v1/connectors/providers", {}, environment);
    expect(providersRes.status).toBe(200);
    const providersPayload = await providersRes.json();
    expect(providersPayload.providers.map((item) => item.id)).toEqual(["notion", "feishu-docs", "email-imap"]);
    expect(providersPayload.encryptionConfigured).toBe(true);

    // 2. Create Notion connector
    const createdRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "notion",
        name: "My Notion",
        config: {},
        secrets: { integrationToken: "ntn_live_secret_token" },
      }),
    }, environment);
    expect(createdRes.status).toBe(201);
    const { connector } = await createdRes.json();
    expect(connector.configuredSecretKeys).toEqual(["integrationToken"]);
    expect(JSON.stringify(connector)).not.toContain("ntn_live_secret_token");

    // Verify encrypted at rest in SQLite
    const rawRow = sqlite.query("SELECT secrets_encrypted FROM connectors WHERE id = ?").get(connector.id);
    expect(rawRow.secrets_encrypted).toStartWith("v1.");
    expect(rawRow.secrets_encrypted).not.toContain("ntn_live_secret_token");

    // 3. Test connection
    const testRes = await app.request(`/api/v1/connectors/${connector.id}/test`, { method: "POST" }, environment);
    expect(testRes.status).toBe(200);
    expect(await testRes.json()).toEqual({ ok: true, accountLabel: "My Integration (Team)" });

    // 4. Create binding with desktop schedule
    const bindingRes = await app.request(`/api/v1/connectors/${connector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Sync All Pages",
        notebookId: "nb_connectors_inbox",
        defaultTags: ["notion"],
        scheduleCron: "0 */6 * * *",
        scheduleTimezone: "Asia/Shanghai",
        executorDeviceId: "desktop-device-1234567890",
      }),
    }, environment);
    expect(bindingRes.status).toBe(201);
    const { binding } = await bindingRes.json();

    // 5. Run pull: creates 1 memo
    const firstRunRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }, environment);
    expect(firstRunRes.status).toBe(200);
    const firstRun = await firstRunRes.json();
    expect(firstRun.createdMemoIds).toHaveLength(1);
    expect(firstRun.skippedCount).toBe(0);
    const memoId = firstRun.createdMemoIds[0];

    // 6. Run pull again with no changes: 0 fetched or skipped, no duplicate memo
    const secondRunRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }, environment);
    expect(secondRunRes.status).toBe(200);
    const secondRun = await secondRunRes.json();
    expect(secondRun.createdMemoIds).toHaveLength(0);
    expect(secondRun.updatedMemoIds).toHaveLength(0);

    // 7. Memo connector links are visible
    const linksRes = await app.request(`/api/v1/memos/${memoId}/connector-links`, {}, environment);
    expect(linksRes.status).toBe(200);
    const { links } = await linksRes.json();
    expect(links).toHaveLength(1);
    expect(links[0].externalId).toBe("page_abc");

    // 8. Push conflict if remote changed since sync, force succeeds
    remoteEditedTime = "2026-12-05T09:30:00.000Z";
    const conflictRes = await app.request(`/api/v1/memos/${memoId}/connectors/${connector.id}/push`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ force: false }),
    }, environment);
    expect(conflictRes.status).toBe(409);

    const forceRes = await app.request(`/api/v1/memos/${memoId}/connectors/${connector.id}/push`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ force: true }),
    }, environment);
    expect(forceRes.status).toBe(200);
    const forcePayload = await forceRes.json();
    expect(forcePayload.link.remoteRevision).toBe("2026-12-05T11:00:00.000Z");
  });

  test("desktop IMAP connector rejects server-side test on cloudflare and supports atomic claim + ingest", async () => {
    const { app, environment } = createFixture();
    const createdRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "email-imap",
        name: "My QQ Mail",
        config: { host: "imap.qq.com", port: 993, tls: true, username: "user@qq.com" },
        secrets: { password: "qq-auth-code" },
      }),
    }, environment);
    expect(createdRes.status).toBe(201);
    const { connector } = await createdRes.json();

    // Server-side test on cloudflare returns clear runtime error instead of crashing
    const testRes = await app.request(`/api/v1/connectors/${connector.id}/test`, { method: "POST" }, environment);
    expect(testRes.status).toBe(400);
    expect((await testRes.json()).error.code).toBe("connector_runtime_unsupported");

    // Desktop credentials endpoint decrypts securely for authenticated user
    const credRes = await app.request(`/api/v1/connectors/${connector.id}/desktop-credentials`, { method: "POST" }, environment);
    expect(credRes.status).toBe(200);
    const creds = await credRes.json();
    expect(creds.secrets.password).toBe("qq-auth-code");

    const bindingRes = await app.request(`/api/v1/connectors/${connector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Digest Folder",
        notebookId: "nb_connectors_inbox",
        config: { mailbox: "EdgeEver" },
        defaultTags: ["email"],
        scheduleCron: "*/30 * * * *",
        scheduleTimezone: "Asia/Shanghai",
        executorDeviceId: "desktop-device-1234567890",
      }),
    }, environment);
    const { binding } = await bindingRes.json();

    // Atomic claim succeeds once, second duplicate claim returns 409
    const scheduledFor = "2026-12-05T12:00:00.000Z";
    const claim1 = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scheduledFor, executorDeviceId: "desktop-device-1234567890" }),
    }, environment);
    expect(claim1.status).toBe(201);
    const { run } = await claim1.json();

    const claim2 = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scheduledFor, executorDeviceId: "desktop-device-1234567890" }),
    }, environment);
    expect(claim2.status).toBe(409);

    // Desktop posts normalized emails to ingest endpoint
    const ingestRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        runId: run.id,
        triggerType: "scheduled",
        executorDeviceId: "desktop-device-1234567890",
        documents: [{
          externalId: "imap:EdgeEver:<mail-1@example.com>",
          title: "Newsletter #1",
          markdown: "## Hello\n\nSynced from IMAP.",
          revision: "42",
        }],
        nextCursor: "EdgeEver:42",
      }),
    }, environment);
    expect(ingestRes.status).toBe(200);
    const ingested = await ingestRes.json();
    expect(ingested.createdMemoIds).toHaveLength(1);
    expect(ingested.syncCursor).toBe("EdgeEver:42");
    expect(ingested.run.status).toBe("succeeded");
  });

  test("blocks connector mutations in demo mode", async () => {
    const { app, environment } = createFixture({ demoMode: true });
    const res = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "notion",
        name: "Demo",
        secrets: { integrationToken: "ntn_demo" },
      }),
    }, environment);
    expect(res.status).toBe(403);
  });
});
