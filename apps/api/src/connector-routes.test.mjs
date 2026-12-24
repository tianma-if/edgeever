import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { ConnectorError, createUniversalConnectorRegistry } from "@edgeever/connectors";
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

const mockDesktopMailManifest = {
  id: "mock-desktop-mail",
  category: "email",
  name: "Mock Desktop Mail",
  description: "Desktop-only mailbox provider manifest.",
  runtimes: ["desktop"],
  capabilities: ["browse", "pull"],
  credentialFields: [
    { key: "host", type: "text", label: "Host", required: true },
    { key: "port", type: "number", label: "Port", defaultValue: 993 },
    { key: "tls", type: "boolean", label: "TLS", defaultValue: true },
    { key: "username", type: "text", label: "Username", required: true },
    { key: "password", type: "secret", label: "Password", requiredForCreate: true },
  ],
  bindingFields: [
    { key: "mailbox", type: "text", label: "Mailbox", defaultValue: "INBOX" },
  ],
};

const createMockDocsProvider = (state) => ({
  manifest: {
    id: "mock-docs",
    category: "docs",
    name: "Mock Docs",
    description: "Universal bidirectional document provider for route tests.",
    runtimes: ["cloudflare", "docker", "desktop"],
    capabilities: ["browse", "pull", "push"],
    credentialFields: [
      { key: "apiToken", type: "secret", label: "API Token", requiredForCreate: true },
    ],
    bindingFields: [
      { key: "folderId", type: "text", label: "Folder ID" },
      { key: "documentIds", type: "text", label: "Document IDs" },
    ],
    pushTargetFields: [
      { key: "folderId", type: "text", label: "Target Folder" },
    ],
  },
  async testConnection() {
    return { ok: true, accountLabel: state.accountLabel ?? "My Integration (Team)" };
  },
  async browse() {
    return {
      items: state.docs.map((doc) => ({
        id: doc.externalId,
        title: doc.title,
        kind: "document",
        url: doc.externalUrl,
        updatedAt: doc.updatedAt,
      })),
      nextCursor: null,
    };
  },
  async pull(_ctx, params) {
    const selected = params.selectedExternalIds ? new Set(params.selectedExternalIds) : null;
    const docs = state.docs.filter((doc) => {
      if (selected && !selected.has(doc.externalId)) return false;
      if (params.cursor && !selected && doc.revision <= params.cursor) return false;
      return true;
    });
    const nextCursor = state.docs.reduce((acc, doc) => (doc.revision > acc ? doc.revision : acc), params.cursor ?? "");
    return {
      documents: docs.map((doc) => ({ ...doc })),
      nextCursor: nextCursor || null,
    };
  },
  async push(_ctx, params) {
    state.pushCalls.push(params);
    if (params.targetExternalId) {
      const existing = state.docs.find((doc) => doc.externalId === params.targetExternalId);
      if (!existing) {
        throw new ConnectorError("connector_not_found", "Remote doc not found", 404);
      }
      if (!params.force && params.expectedRevision && existing.revision !== params.expectedRevision) {
        throw new ConnectorError("connector_push_conflict", "Remote document changed since last sync.", 409, {
          remoteRevision: existing.revision,
        });
      }
      existing.markdown = params.markdown;
      existing.title = params.title;
      existing.revision = state.nextRevision();
      return {
        externalId: existing.externalId,
        externalUrl: existing.externalUrl,
        revision: existing.revision,
        created: false,
      };
    }

    const createdId = `doc_new_${state.pushCalls.length}`;
    const revision = state.nextRevision();
    const createdDoc = {
      externalId: createdId,
      externalUrl: `https://docs.example.com/${createdId}`,
      title: params.title,
      markdown: params.markdown,
      revision,
      updatedAt: "2026-12-05T12:00:00.000Z",
    };
    state.docs.push(createdDoc);
    return {
      externalId: createdDoc.externalId,
      externalUrl: createdDoc.externalUrl,
      revision: createdDoc.revision,
      created: true,
    };
  },
});

const createFixture = ({ registry, demoMode = false } = {}) => {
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
    ...(registry ? { registry } : {}),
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
  test("default open-source registry returns an empty provider list", async () => {
    const { app, environment } = createFixture();
    const providersRes = await app.request("/api/v1/connectors/providers", {}, environment);
    expect(providersRes.status).toBe(200);
    const payload = await providersRes.json();
    expect(payload.providers).toEqual([]);
    expect(payload.encryptionConfigured).toBe(true);
  });

  test("lists providers, encrypts credentials, runs pull/dedup/update and push with conflict protection", async () => {
    let revCounter = 0;
    const state = {
      docs: [{
        externalId: "page_abc",
        externalUrl: "https://docs.example.com/page_abc",
        title: "Weekly Plan",
        markdown: "# Weekly Plan\n\nInitial version.",
        revision: "2026-12-05T08:00:00.000Z",
        updatedAt: "2026-12-05T08:00:00.000Z",
      }],
      pushCalls: [],
      nextRevision: () => {
        revCounter += 1;
        return revCounter === 1 ? "2026-12-05T11:00:00.000Z" : `2026-12-05T11:0${revCounter}:00.000Z`;
      },
    };
    const registry = createUniversalConnectorRegistry({
      providers: [createMockDocsProvider(state)],
      manifests: [mockDesktopMailManifest],
    });

    const { app, sqlite, environment } = createFixture({ registry });

    // 1. List providers
    const providersRes = await app.request("/api/v1/connectors/providers", {}, environment);
    expect(providersRes.status).toBe(200);
    const providersPayload = await providersRes.json();
    expect(providersPayload.providers.map((item) => item.id)).toEqual(["mock-desktop-mail", "mock-docs"]);
    expect(providersPayload.encryptionConfigured).toBe(true);

    // 2. Create docs connector
    const createdRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "mock-docs",
        name: "My Docs",
        config: {},
        secrets: { apiToken: "tok_live_secret_token" },
      }),
    }, environment);
    expect(createdRes.status).toBe(201);
    const { connector } = await createdRes.json();
    expect(connector.configuredSecretKeys).toEqual(["apiToken"]);
    expect(JSON.stringify(connector)).not.toContain("tok_live_secret_token");

    // Verify encrypted at rest in SQLite
    const rawRow = sqlite.query("SELECT secrets_encrypted FROM connectors WHERE id = ?").get(connector.id);
    expect(rawRow.secrets_encrypted).toStartWith("v1.");
    expect(rawRow.secrets_encrypted).not.toContain("tok_live_secret_token");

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
        defaultTags: ["docs"],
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

    // 6. Run pull again with no changes: no duplicate memo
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
    state.docs[0].revision = "2026-12-05T09:30:00.000Z";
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

  test("desktop-only connector rejects server-side test on both cloudflare and docker and supports atomic claim + ingest", async () => {
    const registry = createUniversalConnectorRegistry({ manifests: [mockDesktopMailManifest] });
    const { app, environment } = createFixture({ registry });
    const createdRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "mock-desktop-mail",
        name: "My Mail",
        config: { host: "mail.example.com", port: 993, tls: true, username: "user@example.com" },
        secrets: { password: "mail-auth-code" },
      }),
    }, environment);
    expect(createdRes.status).toBe(201);
    const { connector } = await createdRes.json();

    for (const runtimeEnv of [
      environment,
      { ...environment, EDGE_EVER_RUNTIME: "self-hosted-bun" },
    ]) {
      const testRes = await app.request(`/api/v1/connectors/${connector.id}/test`, { method: "POST" }, runtimeEnv);
      expect(testRes.status).toBe(400);
      expect((await testRes.json()).error.code).toBe("connector_runtime_unsupported");
    }

    const credRes = await app.request(`/api/v1/connectors/${connector.id}/desktop-credentials`, { method: "POST" }, environment);
    expect(credRes.status).toBe(200);
    const creds = await credRes.json();
    expect(creds.secrets.password).toBe("mail-auth-code");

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

    const ingestRes = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        runId: run.id,
        triggerType: "scheduled",
        executorDeviceId: "desktop-device-1234567890",
        documents: [{
          externalId: "mail:EdgeEver:<mail-1@example.com>",
          title: "Newsletter #1",
          markdown: "## Hello\n\nSynced from desktop mail.",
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
    const state = { docs: [], pushCalls: [], nextRevision: () => "1" };
    const registry = createUniversalConnectorRegistry({ providers: [createMockDocsProvider(state)] });
    const { app, environment } = createFixture({ registry, demoMode: true });
    const res = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "mock-docs",
        name: "Demo",
        secrets: { apiToken: "tok_demo" },
      }),
    }, environment);
    expect(res.status).toBe(403);
  });

  test("bidirectional sync handles four-state baseline diff, conflict guard, new local push, and conflict resolution", async () => {
    let remoteRevision = 1;
    const state = {
      docs: [{
        externalId: "doc_bi_1",
        externalUrl: "https://docs.example.com/doc_bi_1",
        title: "Remote Spec",
        markdown: "# Remote Spec\n\nInitial remote content.",
        revision: String(remoteRevision),
        updatedAt: "2026-12-05T08:00:00.000Z",
      }],
      pushCalls: [],
      nextRevision: () => {
        remoteRevision += 1;
        return String(remoteRevision);
      },
    };
    const registry = createUniversalConnectorRegistry({
      providers: [createMockDocsProvider(state)],
      manifests: [mockDesktopMailManifest],
    });
    const { app, sqlite, environment } = createFixture({ registry });
    const db = environment.storage.db;

    // 1. Pull-only provider rejects bidirectional binding
    const mailRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "mock-desktop-mail",
        name: "Mail",
        config: { host: "mail.example.com", port: 993, tls: true, username: "u@example.com" },
        secrets: { password: "pw" },
      }),
    }, environment);
    const { connector: mailConnector } = await mailRes.json();
    const invalidDirRes = await app.request(`/api/v1/connectors/${mailConnector.id}/bindings`, {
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

    // 2. Docs connector + bidirectional binding
    const docsRes = await app.request("/api/v1/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "mock-docs",
        name: "Docs Bi",
        config: {},
        secrets: { apiToken: "sec_test" },
      }),
    }, environment);
    expect(docsRes.status).toBe(201);
    const { connector } = await docsRes.json();

    const bindingRes = await app.request(`/api/v1/connectors/${connector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Two-way Docs",
        direction: "bidirectional",
        notebookId: "nb_connectors_inbox",
        config: { documentIds: "doc_bi_1", folderId: "fld_1", pushNewLocalMemos: true },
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

    const links1Res = await app.request(`/api/v1/memos/${memoId}/connector-links`, {}, environment);
    const links1 = await links1Res.json();
    expect(links1.links[0].syncState).toBe("synced");
    expect(links1.links[0].hasLocalChanges).toBe(false);

    // Edit local memo ONLY -> Run 2 auto-pushes local changes
    await db.prepare(`UPDATE memo_contents SET content_markdown = ? WHERE memo_id = ?`)
      .bind("# Remote Spec\n\nEdited locally in EdgeEver.", memoId)
      .run();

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
    expect(state.pushCalls.some((p) => !p.targetExternalId && p.title === "Local Draft")).toBe(true);

    // Edit BOTH local memo AND remote doc -> Run 3 detects conflict without overwriting either side
    await db.prepare(`UPDATE memo_contents SET content_markdown = ? WHERE memo_id = ?`)
      .bind("# Remote Spec\n\nConflicting local edit.", memoId)
      .run();
    state.docs[0].markdown = "# Remote Spec\n\nConflicting remote edit.";
    state.docs[0].revision = state.nextRevision();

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

    const memoAfterConflict = await db.prepare(`SELECT content_markdown FROM memo_contents WHERE memo_id = ?`)
      .bind(memoId)
      .first();
    expect(memoAfterConflict.content_markdown).toBe("# Remote Spec\n\nConflicting local edit.");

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
    expect(memoAfterResolve.content_markdown).toBe("# Remote Spec\n\nConflicting remote edit.");

    // Desktop 2-phase bidirectional endpoints: claim -> ingest(keepOpen) -> push-candidates -> push-results
    await db.prepare(`UPDATE memo_contents SET content_markdown = ? WHERE memo_id = ?`)
      .bind("# Remote Spec\n\nDesktop local edit.", memoId)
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
          externalId: "doc_bi_1",
          title: state.docs[0].title,
          markdown: state.docs[0].markdown,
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
    expect(candidates.some((c) => c.memoId === memoId && c.externalId === "doc_bi_1" && !c.isNew)).toBe(true);

    const phase2Res = await app.request(`/api/v1/connectors/${connector.id}/bindings/${binding.id}/push-results`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        runId: desktopRun.id,
        triggerType: "scheduled",
        executorDeviceId: "desktop-device-bi-12345678",
        results: [{
          memoId,
          externalId: "doc_bi_1",
          externalUrl: "https://docs.example.com/doc_bi_1",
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
    const state = {
      docs: [{
        externalId: "page_initial_1",
        externalUrl: "https://docs.example.com/page_initial_1",
        title: "Remote Welcome",
        markdown: "# Remote Welcome\n\nPulled safely.",
        revision: "2026-12-05T10:00:00.000Z",
        updatedAt: "2026-12-05T10:00:00.000Z",
      }],
      pushCalls: [],
      nextRevision: () => "2026-12-05T12:00:00.000Z",
    };
    const registry = createUniversalConnectorRegistry({ providers: [createMockDocsProvider(state)] });
    const { app, sqlite, environment } = createFixture({ registry });
    const now = new Date().toISOString();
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
        providerId: "mock-docs",
        name: "My Docs",
        secrets: { apiToken: "tok_safe_initial_token" },
      }),
    }, environment);
    expect(connRes.status).toBe(201);
    const { connector } = await connRes.json();

    const biBindingRes = await app.request(`/api/v1/connectors/${connector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Bidirectional Inbox",
        direction: "bidirectional",
        notebookId: "nb_connectors_inbox",
        config: {
          folderId: "fld_initial",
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
    expect(state.pushCalls).toHaveLength(0);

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
    expect(state.pushCalls).toHaveLength(0);

    const pushBindingRes = await app.request(`/api/v1/connectors/${connector.id}/bindings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Push Only Inbox",
        direction: "push",
        notebookId: "nb_connectors_inbox",
        config: {
          folderId: "fld_initial",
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
    expect(state.pushCalls).toHaveLength(0);
  });
});
