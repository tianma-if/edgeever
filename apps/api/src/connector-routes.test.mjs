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

  test("desktop IMAP connector rejects server-side test on both cloudflare and docker and supports atomic claim + ingest", async () => {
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

    // Server-side test on cloudflare and docker returns the same clear runtime error
    for (const runtimeEnv of [
      environment,
      { ...environment, EDGE_EVER_RUNTIME: "self-hosted-bun" },
    ]) {
      const testRes = await app.request(`/api/v1/connectors/${connector.id}/test`, { method: "POST" }, runtimeEnv);
      expect(testRes.status).toBe(400);
      expect((await testRes.json()).error.code).toBe("connector_runtime_unsupported");
    }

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

  test("bidirectional sync handles four-state baseline diff, conflict guard, new local push, and conflict resolution", async () => {
    let remoteTitle = "Feishu Spec";
    let remoteMarkdown = "# Feishu Spec\n\nInitial remote content.";
    let remoteRevision = 1;
    let pushedPayloads = [];

    const mockFetch = async (url, init) => {
      const parsed = new URL(url);
      const method = init?.method ?? "GET";
      if (parsed.pathname === "/open-apis/auth/v3/tenant_access_token/internal") {
        return jsonResponse({ code: 0, tenant_access_token: "t_token", expire: 7200 });
      }
      if (parsed.pathname === "/open-apis/drive/v1/files" && method === "GET") {
        return jsonResponse({ code: 0, data: { files: [], has_more: false } });
      }
      if (parsed.pathname === "/open-apis/docx/v1/documents/doxcn_bi_1" && method === "GET") {
        return jsonResponse({
          code: 0,
          data: { document: { document_id: "doxcn_bi_1", title: remoteTitle, revision_id: remoteRevision } },
        });
      }
      if (parsed.pathname === "/open-apis/docs/v1/content" && method === "GET") {
        return jsonResponse({ code: 0, data: { content: remoteMarkdown } });
      }
      if (parsed.pathname === "/open-apis/docx/v1/documents/doxcn_bi_1/blocks/doxcn_bi_1" && method === "GET") {
        return jsonResponse({ code: 0, data: { block: { children: ["blk_1"] } } });
      }
      if (parsed.pathname.endsWith("/children/batch_delete") && method === "DELETE") {
        return jsonResponse({ code: 0, data: {} });
      }
      if (parsed.pathname === "/open-apis/docx/v1/documents" && method === "POST") {
        const body = JSON.parse(init.body);
        pushedPayloads.push({ kind: "create", title: body.title, folderToken: body.folder_token });
        return jsonResponse({ code: 0, data: { document: { document_id: "doxcn_new_1", revision_id: 1 } } });
      }
      if (parsed.pathname === "/open-apis/docx/v1/documents/doxcn_new_1" && method === "GET") {
        return jsonResponse({
          code: 0,
          data: { document: { document_id: "doxcn_new_1", title: "Local Draft", revision_id: 2 } },
        });
      }
      if (parsed.pathname === "/open-apis/docx/v1/documents/blocks/convert" && method === "POST") {
        const body = JSON.parse(init.body);
        pushedPayloads.push({ kind: "convert", markdown: body.content });
        remoteMarkdown = body.content;
        remoteRevision += 1;
        return jsonResponse({
          code: 0,
          data: {
            first_level_block_ids: ["b1"],
            blocks: [{ block_id: "b1", block_type: 2, text: { elements: [{ text_run: { content: body.content } }] } }],
          },
        });
      }
      if (parsed.pathname.endsWith("/descendant") && method === "POST") {
        return jsonResponse({ code: 0, data: {} });
      }
      return jsonResponse({ code: 404, msg: `Unexpected ${method} ${parsed.pathname}` }, 404);
    };

    const { app, sqlite, environment } = createFixture({ mockFetch });
    const db = environment.storage.db;

    // 1. Email IMAP rejects bidirectional binding
    const imapRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "email-imap",
        name: "Mail",
        config: { host: "imap.qq.com", port: 993, tls: true, username: "u@qq.com" },
        secrets: { password: "pw" },
      }),
    }, environment);
    const { connector: imapConnector } = await imapRes.json();
    const invalidDirRes = await app.request(`/api/v1/connectors/${imapConnector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Bad Bi Mail",
        direction: "bidirectional",
        notebookId: "nb_connectors_inbox",
        config: { mailbox: "INBOX" },
      }),
    }, environment);
    expect(invalidDirRes.status).toBe(400);
    expect((await invalidDirRes.json()).error.code).toBe("connector_capability_unsupported");

    // 2. Feishu connector + bidirectional binding
    const feishuRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "feishu-docs",
        name: "Feishu Bi",
        config: { appId: "cli_test" },
        secrets: { appSecret: "sec_test" },
      }),
    }, environment);
    expect(feishuRes.status).toBe(201);
    const { connector } = await feishuRes.json();

    const bindingRes = await app.request(`/api/v1/connectors/${connector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Two-way Feishu",
        direction: "bidirectional",
        notebookId: "nb_connectors_inbox",
        config: { documentIds: "doxcn_bi_1", folderToken: "fldcn_1", pushNewLocalMemos: true },
        scheduleCron: "*/30 * * * *",
        scheduleTimezone: "Asia/Shanghai",
      }),
    }, environment);
    expect(bindingRes.status).toBe(201);
    const { binding } = await bindingRes.json();
    expect(binding.direction).toBe("bidirectional");
    expect(binding.config.pushNewLocalMemos).toBe(true);

    // Run 1: initial pull creates memo, no push needed
    const run1Res = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }, environment);
    expect(run1Res.status).toBe(200);
    const run1 = await run1Res.json();
    expect(run1.createdMemoIds).toHaveLength(1);
    expect(run1.pushedMemoIds).toHaveLength(0);
    expect(run1.conflictedMemoIds).toHaveLength(0);
    const memoId = run1.createdMemoIds[0];

    // Check links report hasLocalChanges = false and syncState = synced
    const links1Res = await app.request(`/api/v1/memos/${memoId}/connector-links`, {}, environment);
    const links1 = await links1Res.json();
    expect(links1.links[0].syncState).toBe("synced");
    expect(links1.links[0].hasLocalChanges).toBe(false);

    // Edit local memo ONLY -> Run 2 auto-pushes local changes to Feishu
    await db.prepare(`UPDATE memo_contents SET content_markdown = ? WHERE memo_id = ?`)
      .bind("# Feishu Spec\n\nEdited locally in EdgeEver.", memoId)
      .run();

    // Also create a brand new local memo in the same notebook to test pushNewLocalMemos
    const newMemoId = "memo_local_draft_1";
    const nowIso = new Date().toISOString();
    sqlite.query(
      `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '[]', ?, ?)`,
    ).run(newMemoId, auth.workspaceId, "nb_connectors_inbox", "Local Draft", "Created in EdgeEver", nowIso, nowIso);
    sqlite.query(
      `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision, created_at, updated_at)
       VALUES (?, '{}', ?, ?, 'hash_local_draft_1', 1, ?, ?)`,
    ).run(newMemoId, "Created in EdgeEver", "Created in EdgeEver", nowIso, nowIso);

    const linksDirtyRes = await app.request(`/api/v1/memos/${memoId}/connector-links`, {}, environment);
    expect((await linksDirtyRes.json()).links[0].hasLocalChanges).toBe(true);

    const run2Res = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }, environment);
    expect(run2Res.status).toBe(200);
    const run2 = await run2Res.json();
    expect(run2.pushedMemoIds).toContain(memoId);
    expect(run2.pushedMemoIds).toContain(newMemoId);
    expect(run2.run.itemsPushed).toBe(2);
    expect(run2.conflictedMemoIds).toHaveLength(0);
    expect(pushedPayloads.some((p) => p.kind === "create" && p.title === "Local Draft")).toBe(true);

    // Now edit BOTH local memo AND remote doc -> Run 3 detects conflict without overwriting either side!
    await db.prepare(`UPDATE memo_contents SET content_markdown = ? WHERE memo_id = ?`)
      .bind("# Feishu Spec\n\nConflicting local edit.", memoId)
      .run();
    remoteMarkdown = "# Feishu Spec\n\nConflicting remote edit.";
    remoteRevision += 1;

    const run3Res = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }, environment);
    expect(run3Res.status).toBe(200);
    const run3 = await run3Res.json();
    expect(run3.conflictedMemoIds).toContain(memoId);
    expect(run3.run.itemsConflicted).toBe(1);
    expect(run3.pushedMemoIds).not.toContain(memoId);
    expect(run3.updatedMemoIds).not.toContain(memoId);

    // Local memo was NOT overwritten
    const memoAfterConflict = await db.prepare(`SELECT content_markdown FROM memo_contents WHERE memo_id = ?`)
      .bind(memoId)
      .first();
    expect(memoAfterConflict.content_markdown).toBe("# Feishu Spec\n\nConflicting local edit.");

    // Link is marked as conflict
    const linksConflictRes = await app.request(`/api/v1/memos/${memoId}/connector-links`, {}, environment);
    const linksConflict = await linksConflictRes.json();
    expect(linksConflict.links[0].syncState).toBe("conflict");
    expect(linksConflict.links[0].conflictRemoteRevision).toBe(String(remoteRevision));

    // Resolve conflict by pulling remote version (Keep Remote)
    const pullResolveRes = await app.request(`/api/v1/memos/${memoId}/connectors/${connector.id}/pull`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ force: true }),
    }, environment);
    expect(pullResolveRes.status).toBe(200);
    const pullResolve = await pullResolveRes.json();
    expect(pullResolve.updated).toBe(true);
    expect(pullResolve.link.syncState).toBe("synced");
    expect(pullResolve.link.hasLocalChanges).toBe(false);

    const memoAfterResolve = await db.prepare(`SELECT content_markdown FROM memo_contents WHERE memo_id = ?`)
      .bind(memoId)
      .first();
    expect(memoAfterResolve.content_markdown).toBe("Conflicting remote edit.");

    // Verify desktop 2-phase bidirectional endpoints: claim -> ingest(keepOpen) -> push-candidates -> push-results
    await db.prepare(`UPDATE memo_contents SET content_markdown = ? WHERE memo_id = ?`)
      .bind("# Feishu Spec\n\nDesktop local edit.", memoId)
      .run();
    const claimRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scheduledFor: "2026-12-05T14:30:00.000Z",
        executorDeviceId: "desktop-device-bi-12345678",
      }),
    }, environment);
    expect(claimRes.status).toBe(201);
    const { run: desktopRun } = await claimRes.json();

    const phase1Res = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        runId: desktopRun.id,
        triggerType: "scheduled",
        executorDeviceId: "desktop-device-bi-12345678",
        documents: [{
          externalId: "doxcn_bi_1",
          title: remoteTitle,
          markdown: remoteMarkdown,
          revision: String(remoteRevision),
        }],
        keepOpen: true,
      }),
    }, environment);
    expect(phase1Res.status).toBe(200);
    const phase1 = await phase1Res.json();
    expect(phase1.run.status).toBe("running");

    const candRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/push-candidates`, {}, environment);
    expect(candRes.status).toBe(200);
    const { candidates } = await candRes.json();
    expect(candidates.some((c) => c.memoId === memoId && c.externalId === "doxcn_bi_1" && !c.isNew)).toBe(true);

    const phase2Res = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/push-results`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        runId: desktopRun.id,
        triggerType: "scheduled",
        executorDeviceId: "desktop-device-bi-12345678",
        results: [{
          memoId,
          externalId: "doxcn_bi_1",
          externalUrl: "https://feishu.cn/docx/doxcn_bi_1",
          revision: String(remoteRevision + 1),
          created: false,
          status: "pushed",
        }],
      }),
    }, environment);
    expect(phase2Res.status).toBe(200);
    const phase2 = await phase2Res.json();
    expect(phase2.run.status).toBe("succeeded");
    expect(phase2.run.itemsPushed).toBe(1);
    expect(phase2.pushedMemoIds).toEqual([memoId]);

    const finalLinksRes = await app.request(`/api/v1/memos/${memoId}/connector-links`, {}, environment);
    const finalLinks = await finalLinksRes.json();
    expect(finalLinks.links[0].syncState).toBe("synced");
    expect(finalLinks.links[0].hasLocalChanges).toBe(false);
  });

  test("pullOnly runs safe pull-only initial sync on bidirectional bindings without pushing existing local notes and rejects push-only bindings", async () => {
    let pushRequests = 0;
    const mockFetch = async (url, init) => {
      const pathname = new URL(url).pathname;
      const method = init?.method ?? "GET";
      if (pathname === "/v1/search" && method === "POST") {
        return jsonResponse({
          results: [{
            id: "page_initial_1",
            object: "page",
            url: "https://notion.so/page_initial_1",
            created_time: "2026-12-01T00:00:00.000Z",
            last_edited_time: "2026-12-05T10:00:00.000Z",
            parent: { type: "page_id", page_id: "01234567-89ab-cdef-0123-456789abcdef" },
            properties: { title: { type: "title", title: [{ plain_text: "Remote Welcome" }] } },
          }],
          has_more: false,
        });
      }
      if (pathname === "/v1/pages/page_initial_1/markdown" && method === "GET") {
        return jsonResponse({ markdown: "# Remote Welcome\n\nPulled safely." });
      }
      if (pathname === "/v1/pages" && method === "POST") {
        pushRequests += 1;
        return jsonResponse({
          id: "page_pushed_unexpected",
          object: "page",
          url: "https://notion.so/page_pushed_unexpected",
          last_edited_time: "2026-12-05T12:00:00.000Z",
        });
      }
      throw new Error(`Unexpected fetch ${method} ${url}`);
    };

    const { app, sqlite, environment } = createFixture({ mockFetch });
    const now = new Date().toISOString();
    // Seed an existing local note in the target notebook before binding creation.
    sqlite.query(
      `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json, is_deleted, is_archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '[]', 0, 0, ?, ?)`,
    ).run("memo_existing_local", auth.workspaceId, "nb_connectors_inbox", "Private Local Note", "Do not push", now, now);
    sqlite.query(
      `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision, created_at, updated_at)
       VALUES (?, '{}', ?, ?, 'hash_existing_local', 1, ?, ?)`,
    ).run("memo_existing_local", "# Private Local Note\n\nKeep local.", "Private Local Note Keep local.", now, now);

    const connRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "notion",
        name: "My Notion",
        secrets: { integrationToken: "ntn_safe_initial_token" },
      }),
    }, environment);
    expect(connRes.status).toBe(201);
    const { connector } = await connRes.json();

    // Bidirectional binding with pushNewLocalMemos enabled
    const biBindingRes = await app.request(`/api/v1/connectors/${connector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Bidirectional Inbox",
        direction: "bidirectional",
        notebookId: "nb_connectors_inbox",
        config: {
          parentPageId: "0123456789abcdef0123456789abcdef",
          pushNewLocalMemos: true,
        },
      }),
    }, environment);
    expect(biBindingRes.status).toBe(201);
    const { binding: biBinding } = await biBindingRes.json();

    const safeInitialRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${biBinding.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pullOnly: true }),
    }, environment);
    expect(safeInitialRes.status).toBe(200);
    const safeInitial = await safeInitialRes.json();
    expect(safeInitial.run.status).toBe("succeeded");
    expect(safeInitial.createdMemoIds.length).toBe(1);
    expect(safeInitial.pushedMemoIds).toEqual([]);
    expect(safeInitial.run.itemsPushed).toBe(0);
    expect(pushRequests).toBe(0);

    // Retry with ignoreCursor: true still finds the remote doc (deduplicated as skipped, not 0 fetched)
    const ignoreCursorRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${biBinding.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pullOnly: true, ignoreCursor: true }),
    }, environment);
    expect(ignoreCursorRes.status).toBe(200);
    const ignoreCursor = await ignoreCursorRes.json();
    expect(ignoreCursor.run.itemsFetched).toBe(1);
    expect(ignoreCursor.skippedCount).toBe(1);
    expect(ignoreCursor.pushedMemoIds).toEqual([]);
    expect(pushRequests).toBe(0);

    // Push-only binding must reject pullOnly runs without pushing any local notes
    const pushBindingRes = await app.request(`/api/v1/connectors/${connector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Push Only Inbox",
        direction: "push",
        notebookId: "nb_connectors_inbox",
        config: {
          parentPageId: "0123456789abcdef0123456789abcdef",
          pushNewLocalMemos: true,
        },
      }),
    }, environment);
    expect(pushBindingRes.status).toBe(201);
    const { binding: pushBinding } = await pushBindingRes.json();

    const rejectedRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${pushBinding.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pullOnly: true }),
    }, environment);
    expect(rejectedRes.status).toBe(400);
    expect(pushRequests).toBe(0);
  });
});
