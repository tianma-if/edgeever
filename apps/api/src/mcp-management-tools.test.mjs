import { describe, expect, spyOn, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { claimPosterRender } from "./poster-render-service";
import { SharedTableMigration } from "./table-storage-migration";
import { registerPosterRenderRoutes } from "./poster-render-routes";
import { PosterRenderEvents } from "./cloudflare-poster-render-events";
import { POSTER_RENDER_AVAILABLE } from "@edgeever/shared/poster-render-events";
import { Hono } from "hono";
import { callMcpTool } from "./index.ts";
import { createPosterDocument, serializePosterDocument, parsePosterDocument, addTableField, parseDiagramDocument, parseInfographicDocument, parseTableDocument, serializeTableDocument, createDefaultTableDocument } from "@edgeever/shared";

class SqliteD1PreparedStatement {
  constructor(db, sql, bindings = []) {
    this.db = db;
    this.sql = sql;
    this.bindings = bindings;
  }

  bind(...bindings) {
    return new SqliteD1PreparedStatement(this.db, this.sql, bindings);
  }

  async all() {
    return { results: this.db.query(this.sql).all(...this.bindings), success: true, meta: {} };
  }

  async first(columnName) {
    const row = this.db.query(this.sql).get(...this.bindings) ?? null;
    if (row === null || columnName === undefined) return row;
    return row[columnName] ?? null;
  }

  async run() {
    const result = this.db.query(this.sql).run(...this.bindings);
    return { results: [], success: true, meta: { changes: result?.changes ?? 0 } };
  }
}

class SqliteD1Database {
  constructor(db) {
    this.db = db;
  }

  prepare(sql) {
    return new SqliteD1PreparedStatement(this.db, sql);
  }

  async batch(statements) {
    return this.db.transaction(() => statements.map((statement) => {
      const result = this.db.query(statement.sql).run(...statement.bindings);
      return { results: [], success: true, meta: { changes: result?.changes ?? 0 } };
    }))();
  }
}

const createFixture = (scopes = ["read:memos", "write:memos"]) => {
  const sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(migration, "utf8"));
  }
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)")
    .run("ws_mcp", "MCP workspace");
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)")
    .run("ws_other", "Other workspace");

  const auth = {
    kind: "agent",
    actorType: "agent",
    actorId: "tok_mcp",
    username: "mcp-agent",
    displayName: null,
    scopes,
    workspaceId: "ws_mcp",
    role: "member",
  };
  const context = {
    env: { storage: { db: new SqliteD1Database(sqlite), resources: {} } },
    get: (key) => key === "auth" ? auth : undefined,
  };
  return { sqlite, auth, context };
};

describe("MCP template and AI instruction management", () => {
  test("search snippets expose bounded body matches and preserve summary and access rules", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_search', 'ws_mcp', 'Search')").run();
    const call = (tool, args) => callMcpTool(context, auth, tool, args);
    const create = args => call("create_memo", { notebookId: "nb_search", ...args });
    const body = "行程安排😀。".repeat(200) + "退款将在七个工作日内到账。" + "其他事项😀。".repeat(100);
    const { memo } = await create({ title: "Travel", contentMarkdown: body });
    const summary = (await call("list_memos", {})).memos[0];
    const found = await call("search_memos", { query: "退款" });
    expect(found.memos).toHaveLength(1);
    const { snippet, ...foundSummary } = found.memos[0];
    expect(foundSummary).toEqual(summary);
    expect(snippet).toContain("退款将在七个工作日内到账");
    expect(Array.from(found.memos[0].snippet).length).toBeLessThanOrEqual(200);
    expect(Buffer.from(found.memos[0].snippet).toString()).toBe(found.memos[0].snippet);
    expect(found.memos[0].snippet).toStartWith("…");
    expect(found.memos[0].snippet).toEndWith("…");
    expect(found.memos[0]).not.toHaveProperty("contentText");

    await create({ title: "English", contentMarkdown: "A long introduction. ".repeat(100) + "Refund POLICY applies." });
    const english = (await call("search_memos", { query: "refund policy" })).memos[0];
    expect(english.snippet).toContain("Refund POLICY");
    const tokenMatch = (await call("search_memos", { query: "policy refund" })).memos[0];
    expect(tokenMatch.snippet).toContain("Refund POLICY");
    await create({ title: "Escaping", contentMarkdown: "Ask about refund (policy) here." });
    expect((await call("search_memos", { query: "refund (policy) here" })).memos[0].snippet).toBe("Ask about refund (policy) here.");

    await create({ title: "标题命中", tags: ["标签命中"], contentMarkdown: "Ordinary body." });
    for (const query of ["标题命中", "标签命中"]) {
      const result = (await call("search_memos", { query })).memos;
      expect(result).toHaveLength(1);
      expect(result[0]).not.toHaveProperty("snippet");
      expect(result[0].excerpt).toBeTruthy();
    }
    expect((await call("search_memos", {})).memos.every(item => !("snippet" in item))).toBe(true);
    expect((await call("list_memos", {})).memos.every(item => !("snippet" in item))).toBe(true);
    expect((await callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "search_memos", { query: "退款" })).memos).toEqual([]);
    sqlite.query("UPDATE memos SET is_deleted = 1 WHERE id = ?").run(memo.id);
    expect((await call("search_memos", { query: "退款" })).memos).toEqual([]);
  });

  test("snippet generation uses one bounded search read as result and dataset sizes grow", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_budget', 'ws_mcp', 'Budget')").run();
    const contentMarkdown = "Budget preamble. ".repeat(300) + "budgetneedle refund rules.";
    const db = context.env.storage.db;
    for (const size of [12, 36]) {
      for (let index = sqlite.query("SELECT count(*) AS total FROM memos").get().total; index < size; index++) {
        await callMcpTool(context, auth, "create_memo", { notebookId: "nb_budget", title: String(index), contentMarkdown });
      }
      for (const limit of [1, 5, 10]) {
        const reads = [];
        context.env.storage.db = {
          prepare(sql) {
            const statement = db.prepare(sql);
            return {
              bind(...bindings) {
                const bound = statement.bind(...bindings);
                return { async all() {
                  const result = await bound.all();
                  reads.push({ sql, rows: result.results.length, bodyBytes: result.results.reduce((total, row) => total + Buffer.byteLength(row.content_text ?? ""), 0) });
                  return result;
                } };
              },
            };
          },
        };
        const result = await callMcpTool(context, auth, "search_memos", { query: "budgetneedle", limit });
        expect(reads).toHaveLength(1);
        expect(reads[0].rows).toBe(limit);
        expect(reads[0].bodyBytes).toBe(Buffer.byteLength(contentMarkdown) * limit);
        expect(result.memos).toHaveLength(limit);
        expect(result.memos.every(item => item.snippet.includes("budgetneedle") && Array.from(item.snippet).length <= 200)).toBe(true);
        context.env.storage.db = db;
      }
    }
  });

  test("reads prose bodies as Markdown by default with an opt-in for legacy fields", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_read', 'ws_mcp', 'Reading')").run();
    const call = (tool, args) => callMcpTool(context, auth, tool, args);
    const contentMarkdown = "A **distinctive** prose body.";
    const { memo } = await call("create_memo", { notebookId: "nb_read", title: "Prose", contentMarkdown });
    const { memo: poster } = await call("create_poster_memo", { notebookId: "nb_read", title: "Poster", heading: "Heading" });

    const read = await call("get_memo", { memoId: memo.id });
    const legacy = await call("get_memo", { memoId: memo.id, format: "all" });
    expect(legacy.memo).toMatchObject({ contentJson: expect.any(Object), contentText: "A distinctive prose body.", contentMarkdown });
    const { contentJson, contentText, ...markdownMemo } = legacy.memo;
    expect(read.memo).toEqual(markdownMemo);
    expect(read.memo).toMatchObject({ id: memo.id, revision: memo.revision });

    const page = await call("list_memos", { includeContent: true });
    const legacyPage = await call("list_memos", { includeContent: true, format: "all" });
    expect(page).toEqual({ ...legacyPage, memos: legacyPage.memos.map(item => item.id === memo.id ? markdownMemo : item) });
    expect(page.memos.find(item => item.id === poster.id)).toHaveProperty("contentJson");
    const first = await call("list_memos", { includeContent: true, limit: 1 });
    expect(first).toMatchObject({ hasMore: true, nextOffset: 1 });
    const second = await call("list_memos", { includeContent: true, limit: 1, offset: first.nextOffset });
    expect(second).toMatchObject({ hasMore: false, nextOffset: null });
    expect([...first.memos, ...second.memos]).toEqual(page.memos);

    const summary = await call("list_memos", { format: "all" });
    const search = await call("search_memos", { query: "distinctive" });
    expect(summary).toEqual(await call("list_memos", {}));
    expect(search.memos).toHaveLength(1);
    for (const item of [...summary.memos, ...search.memos]) {
      expect(item).not.toHaveProperty("contentMarkdown");
      expect(item).not.toHaveProperty("contentJson");
      expect(item).not.toHaveProperty("contentText");
    }
    await expect(call("get_memo", { memoId: memo.id, format: "json" })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(call("list_memos", { includeContent: true, format: "json" })).rejects.toMatchObject({ code: "invalid_params" });
  });

  test("returns Markdown-only prose bodies from create_memo and update_memo by default with format=all opt-in", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_write', 'ws_mcp', 'Writing')").run();
    const call = (tool, args) => callMcpTool(context, auth, tool, args);

    const created = await call("create_memo", {
      notebookId: "nb_write",
      title: "Draft",
      contentMarkdown: "Initial **prose** body.",
    });
    expect(created.memo).not.toHaveProperty("contentJson");
    expect(created.memo).not.toHaveProperty("contentText");
    expect(created.memo).toEqual((await call("get_memo", { memoId: created.memo.id })).memo);

    const createdLegacy = await call("create_memo", {
      notebookId: "nb_write",
      title: "Legacy Draft",
      contentMarkdown: "Legacy **prose** body.",
      format: "all",
    });
    expect(createdLegacy.memo).toMatchObject({
      contentJson: expect.any(Object),
      contentText: "Legacy prose body.",
      contentMarkdown: "Legacy **prose** body.",
    });

    const countBeforeInvalidCreate = sqlite.query("SELECT count(*) AS total FROM memos").get().total;
    await expect(call("create_memo", {
      notebookId: "nb_write",
      title: "Bad Format",
      contentMarkdown: "Should not persist.",
      format: "json",
    })).rejects.toMatchObject({ code: "invalid_params" });
    expect(sqlite.query("SELECT count(*) AS total FROM memos").get().total).toBe(countBeforeInvalidCreate);

    const updated = await call("update_memo", {
      memoId: created.memo.id,
      contentMarkdown: "Updated **prose** body.",
    });
    expect(updated.memo).not.toHaveProperty("contentJson");
    expect(updated.memo).not.toHaveProperty("contentText");
    expect(updated.memo).toEqual((await call("get_memo", { memoId: created.memo.id })).memo);

    const updatedLegacy = await call("update_memo", {
      memoId: created.memo.id,
      contentMarkdown: "Updated legacy **prose** body.",
      format: "all",
    });
    expect(updatedLegacy.memo).toMatchObject({
      contentJson: expect.any(Object),
      contentText: "Updated legacy prose body.",
      contentMarkdown: "Updated legacy **prose** body.",
    });

    const revisionBeforeInvalidUpdate = updatedLegacy.memo.revision;
    await expect(call("update_memo", {
      memoId: created.memo.id,
      title: "Should Not Update",
      format: "json",
    })).rejects.toMatchObject({ code: "invalid_params" });
    expect((await call("get_memo", { memoId: created.memo.id })).memo).toMatchObject({
      title: "Draft",
      revision: revisionBeforeInvalidUpdate,
    });

    const { memo: poster } = await call("create_poster_memo", {
      notebookId: "nb_write",
      title: "Poster",
      heading: "Heading",
    });
    const updatedPoster = await call("update_memo", { memoId: poster.id, title: "Poster Renamed" });
    expect(updatedPoster.memo).toMatchObject({ title: "Poster Renamed", contentJson: expect.any(Object) });
  });

  test("Cloudflare recovers a wakeup interrupted after the job was committed", async () => {
    const { sqlite, auth, context } = createFixture(["write:memos", "write:resources"]);
    sqlite.query("INSERT INTO notebooks(id, workspace_id, name) VALUES ('nb_p', 'ws_mcp', 'Posters')").run();
    const { memo } = await callMcpTool(context, auth, "create_poster_memo", { notebookId: "nb_p", title: "Poster", heading: "Title" });
    const input = { workspace: auth.workspaceId, memoId: memo.id, revision: memo.revision };
    const messages = [];
    let failed = false;
    let alarmArmed = false;
    let savedWorkspace;
    const state = {
      blockConcurrencyWhile: async (callback) => callback(),
      storage: {
        transaction: async (callback) => callback({
          getAlarm: async () => alarmArmed ? Date.now() : null,
          put: async (_key, workspace) => { savedWorkspace = workspace; },
          setAlarm: async () => {
            expect(sqlite.query("SELECT id FROM poster_render_jobs").get()).toBeNull();
            alarmArmed = true;
          },
        }),
        get: async () => savedWorkspace,
        deleteAlarm: async () => { alarmArmed = false; },
      },
      getWebSockets() {
        if (!failed) {
          failed = true;
          throw new Error("Delivery interrupted");
        }
        return [{ readyState: WebSocket.OPEN, send: (message) => messages.push(message) }];
      },
    };
    const events = new PosterRenderEvents(state, { DB: context.env.storage.db });
    const report = spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await events.fetch(new Request("https://poster-render.internal/queue", {
        method: "POST", body: JSON.stringify(input),
      }));
      expect(response.status).toBe(200);
      expect((await response.json()).status).toBe("pending");
      expect(report).toHaveBeenCalled();
    } finally {
      report.mockRestore();
    }
    expect(alarmArmed).toBe(true);
    expect(messages).toEqual([]);
    await events.alarm();
    expect(messages).toEqual([POSTER_RENDER_AVAILABLE]);
    expect((await claimPosterRender(context.env.storage.db, auth.workspaceId)).memo_id).toBe(memo.id);
  });

  test("client render queue claims once, saves atomically, isolates workspaces and checks source revision", async () => {
    const { sqlite, auth, context } = createFixture(["read:memos", "write:memos", "write:resources"]);
    sqlite.query("INSERT INTO notebooks(id, workspace_id, name) VALUES ('nb_p', 'ws_mcp', 'Posters')").run();
    const created = await callMcpTool(context, auth, "create_poster_memo", { notebookId: "nb_p", title: "Poster", heading: "Title" });
    const input = { memoId: created.memo.id, expectedRevision: created.memo.revision };
    const pending = await callMcpTool(context, auth, "request_poster_render", input);
    expect(pending.status).toBe("pending");
    expect((await callMcpTool(context, auth, "request_poster_render", input)).id).toBe(pending.id);
    await expect(callMcpTool(context, { ...auth, scopes: ["write:memos"] }, "request_poster_render", input)).rejects.toMatchObject({code:"forbidden"});
    await expect(callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "get_poster_render_job", {jobId: pending.id})).rejects.toMatchObject({code:"not_found"});
    expect(await claimPosterRender(context.env.storage.db, "ws_other")).toBeNull();
    const claim = await claimPosterRender(context.env.storage.db, auth.workspaceId);
    expect(claim.id).toBe(pending.id);
    expect(await claimPosterRender(context.env.storage.db, auth.workspaceId)).toBeNull();
    const app = new Hono();
    app.use("*", async (c,next) => { c.set("auth", {...auth, kind:"user", actorType:"user"}); await next(); });
    registerPosterRenderRoutes(app);
    const complete = body => app.request(`/api/v1/poster-render/${claim.id}/complete`, {method:"POST", headers:{"content-type":"application/json"},body:JSON.stringify(body)},context.env);
    const source = (await callMcpTool(context, auth, "get_poster", {memoId:created.memo.id})).poster;
    expect((await complete({claimToken:"wrong", document:source})).status).toBe(404);
    sqlite.query("INSERT INTO resources(id,memo_id,object_key,kind,mime_type,byte_size) VALUES ('preview', ?, 'preview', 'image', 'image/png', 3)").run(created.memo.id);
    const document = {...source,previewResourceId:"preview"};
    expect((await complete({claimToken:claim.claim_token,document:{...document,background:"#ff0000"}})).status).toBe(400);
    const response = await complete({claimToken:claim.claim_token, document});
    expect(response.status).toBe(200);
    expect((await response.json()).job.status).toBe("completed");
    expect((await complete({claimToken:claim.claim_token,document})).status).toBe(200);
    const saved = await callMcpTool(context, auth, "get_poster", {memoId:created.memo.id});
    expect(saved.poster.previewResourceId).toBe("preview");
    expect(saved.memo.revision).toBe(input.expectedRevision+1);
    const next = await callMcpTool(context,auth,"request_poster_render",{memoId:created.memo.id,expectedRevision:saved.memo.revision,templateId:"folio"});
    const second = await claimPosterRender(context.env.storage.db,auth.workspaceId);
    await callMcpTool(context,auth,"update_poster",{memoId:created.memo.id,expectedRevision:saved.memo.revision,background:"#aabbcc"});
    const conflict = await app.request(`/api/v1/poster-render/${second.id}/complete`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({claimToken:second.claim_token,document:{...document,templateId:"folio"}})},context.env);
    expect(conflict.status).toBe(409);
    sqlite.query("UPDATE poster_render_jobs SET expires_at = '2000-01-01' WHERE id = ?").run(next.id);
    expect((await callMcpTool(context,auth,"get_poster_render_job",{jobId:next.id})).status).toBe("failed");
  });

  test("render commit guard rolls back when an edit arrives after validation", async () => {
    const { sqlite, auth, context } = createFixture(["read:memos", "write:memos", "write:resources"]);
    sqlite.query("INSERT INTO notebooks(id, workspace_id, name) VALUES ('nb_p', 'ws_mcp', 'Posters')").run();
    const created = await callMcpTool(context,auth,"create_poster_memo",{notebookId:"nb_p",title:"Guard",heading:"Guard"});
    const job = await callMcpTool(context,auth,"request_poster_render",{memoId:created.memo.id,expectedRevision:created.memo.revision});
    const [first,second] = await Promise.all([claimPosterRender(context.env.storage.db,auth.workspaceId),claimPosterRender(context.env.storage.db,auth.workspaceId)]);
    expect([first,second].filter(Boolean)).toHaveLength(1);
    const claim = first ?? second;
    const source = (await callMcpTool(context,auth,"get_poster",{memoId:created.memo.id})).poster;
    sqlite.query("INSERT INTO resources(id,memo_id,object_key,kind,mime_type,byte_size) VALUES ('preview', ?, 'preview', 'image', 'image/png', 3)").run(created.memo.id);
    const db = context.env.storage.db, originalBatch = db.batch.bind(db);
    let injected = false;
    db.batch = async statements => {
      if (!injected && statements.some(statement=>statement.sql.includes("commit_guard"))) {
        injected = true;
        await callMcpTool(context,auth,"update_poster",{memoId:created.memo.id,expectedRevision:created.memo.revision,background:"#aabbcc"});
      }
      return originalBatch(statements);
    };
    const app = new Hono();
    app.use("*", async(c,next)=>{c.set("auth",{...auth,kind:"user",actorType:"user"});await next();});
    registerPosterRenderRoutes(app);
    const response = await app.request(`/api/v1/poster-render/${job.id}/complete`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({claimToken:claim.claim_token,document:{...source,previewResourceId:"preview"}})},context.env);
    expect(response.status).toBe(409);
    const saved = await callMcpTool(context,auth,"get_poster",{memoId:created.memo.id});
    expect(saved.poster.background).toBe("#aabbcc");
    expect(saved.poster.previewResourceId).toBeUndefined();
    expect(saved.memo.revision).toBe(created.memo.revision+1);
    expect((await callMcpTool(context,auth,"get_poster_render_job",{jobId:job.id})).status).toBe("rendering");
  });

  test("poster design operations validate image ownership before dry-run or save", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks(id, workspace_id, name) VALUES ('nb_p', 'ws_mcp', 'Posters')").run();
    const created = await callMcpTool(context, auth, "create_poster_memo", { notebookId: "nb_p", title: "Poster", heading: "Title" });
    const other = await callMcpTool(context, auth, "create_poster_memo", { notebookId: "nb_p", title: "Other", heading: "Other" });
    for (const [id, memoId, kind] of [["owned", created.memo.id, "image"], ["foreign", other.memo.id, "image"], ["attachment", created.memo.id, "attachment"]]) {
      sqlite.query("INSERT INTO resources(id,memo_id,object_key,kind,mime_type,byte_size) VALUES (?, ?, ?, ?, 'image/png', 1)").run(id, memoId, id, kind);
    }
    const operation = resourceId => ({ op: "add", element: { id: "image", name: "Image", type: "image", resourceId, x: 0, y: 0, width: 200, height: 100 } });
    const input = { memoId: created.memo.id, expectedRevision: created.memo.revision, operations: [operation("owned")] };
    for (const id of ["foreign", "attachment", "missing"]) {
      await expect(callMcpTool(context, auth, "update_poster", { ...input, dryRun: true, operations: [operation(id)] })).rejects.toMatchObject({ code: "invalid_params" });
    }
    const dry = await callMcpTool(context, auth, "update_poster", { ...input, dryRun: true });
    expect(dry.poster.elements.some(element => element.id === "image")).toBe(true);
    expect((await callMcpTool(context, auth, "get_poster", { memoId: created.memo.id })).poster.elements.some(element => element.id === "image")).toBe(false);
    const saved = await callMcpTool(context, auth, "update_poster", input);
    expect(saved.poster.elements.find(element => element.id === "image").resourceId).toBe("owned");
    await expect(callMcpTool(context, auth, "update_poster", input)).rejects.toMatchObject({ code: "revision_conflict" });
  });

  test("poster preview/export returns actual owned image bytes and never a stale preview", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks(id, workspace_id, name) VALUES ('nb_p', 'ws_mcp', 'Posters')").run();
    const poster = { ...createPosterDocument("Original"), previewResourceId: "preview" };
    const created = await callMcpTool(context, auth, "create_memo", { notebookId: "nb_p", title: "Poster", contentMarkdown: serializePosterDocument(poster) });
    sqlite.query("INSERT INTO resources(id,memo_id,object_key,kind,mime_type,byte_size) VALUES ('preview', ?, 'preview', 'image', 'image/png', 3)").run(created.memo.id);
    let reads = 0;
    context.env.storage.resources.get = async () => { reads++; return { size: 3, body: new Blob([new Uint8Array([1, 2, 3])]).stream(), writeHttpMetadata() {} }; };
    const fullAuth = { ...auth, scopes: [...auth.scopes, "read:resources"] };
    await expect(callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "get_poster_preview", { memoId: created.memo.id })).rejects.toMatchObject({ code: "forbidden" });
    expect(reads).toBe(0);
    const preview = await callMcpTool(context, fullAuth, "get_poster_preview", { memoId: created.memo.id });
    expect(preview).toMatchObject({ available: true, image: { data: "AQID", mimeType: "image/png" } });
    const source = await callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "export_poster", { memoId: created.memo.id, format: "source" });
    expect(JSON.parse(source.content).elements).toEqual(poster.elements);
    const updated = await callMcpTool(context, auth, "update_poster", { memoId: created.memo.id, expectedRevision: created.memo.revision, edits: [{ id: "heading", patch: { text: "Updated" } }] });
    expect(updated.poster.previewResourceId).toBeUndefined();
    expect(await callMcpTool(context, fullAuth, "get_poster_preview", { memoId: created.memo.id })).toMatchObject({ available: false, reason: "browser_render_required" });
    await expect(callMcpTool(context, fullAuth, "export_poster", { memoId: created.memo.id, format: "saved_preview" })).rejects.toMatchObject({ code: "preview_unavailable" });
    expect(reads).toBe(1);
    expect((await callMcpTool(context, auth, "get_poster_capabilities", {})).operations).toContain("add");
  });
  test("poster queries filter before pagination and include existing posters without matching prose titles", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)").run("nb_posters", "ws_mcp", "Posters");
    const create = input => callMcpTool(context, auth, "create_memo", { notebookId: "nb_posters", ...input });
    const first = await create({ title: "精力管理", contentMarkdown: serializePosterDocument(createPosterDocument("精力管理")) });
    const second = await callMcpTool(context, auth, "create_poster_memo", { notebookId: "nb_posters", title: "精力分配", heading: "保护精力" });
    const prose = await create({ title: "精力管理海报说明", contentMarkdown: "这只是普通笔记" });
    const page = await callMcpTool(context, auth, "list_memos", { poster: true, limit: 1 });
    expect(page.memos).toHaveLength(1);
    expect(page.memos[0].poster).toBe(true);
    expect(page.hasMore).toBe(true);
    const next = await callMcpTool(context, auth, "list_memos", { poster: true, limit: 1, offset: page.nextOffset });
    expect(new Set([page.memos[0].id, next.memos[0].id])).toEqual(new Set([first.memo.id, second.memo.id]));
    expect(next.hasMore).toBe(false);
    const full = await callMcpTool(context, auth, "list_memos", { poster: true, includeContent: true });
    expect(full.memos.every(memo => parsePosterDocument(memo.contentMarkdown))).toBe(true);
    const found = await callMcpTool(context, auth, "search_memos", { poster: true, query: "精力" });
    expect(new Set(found.memos.map(memo => memo.id))).toEqual(new Set([first.memo.id, second.memo.id]));
    expect(found.memos.every(memo => memo.poster)).toBe(true);
    const excluded = await callMcpTool(context, auth, "search_memos", { poster: false });
    expect(excluded.memos.map(memo => memo.id)).toEqual([prose.memo.id]);
    expect((await callMcpTool(context, auth, "list_memos", { poster: false })).memos.map(memo => memo.id)).toEqual([prose.memo.id]);
    expect((await callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "search_memos", { poster: true })).memos).toEqual([]);
    expect((await callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "list_memos", { poster: true })).memos).toEqual([]);
  });
  test("creates an actual editable poster from copy without encoded source", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)").run("nb_posters", "ws_mcp", "Posters");
    const input = { notebookId: "nb_posters", title: "时间管理与精力分配", heading: "精力管理大于时间管理", subtitle: "把最好的精力留给最重要的事。", template: "bold", format: "square" };
    const created = await callMcpTool(context, auth, "create_poster_memo", input);
    expect(created.poster).toBe(true);
    const saved = await callMcpTool(context, auth, "get_memo", { memoId: created.memo.id });
    const poster = parsePosterDocument(saved.memo.contentMarkdown);
    expect(poster).toMatchObject({ width: 1080, height: 1080, copy: { title: input.heading, subtitle: input.subtitle } });
    const read = await callMcpTool(context, auth, "get_poster", { memoId: created.memo.id });
    const heading = read.poster.elements.find(element => element.role === "title");
    const updated = await callMcpTool(context, auth, "update_poster", { memoId: created.memo.id, expectedRevision: read.memo.revision, edits: [{ id: heading.id, patch: { text: "保护你的精力" } }] });
    expect(parsePosterDocument(updated.memo.contentMarkdown).copy.title).toBe("保护你的精力");
    await expect(callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "create_poster_memo", input)).rejects.toThrow();
    await expect(callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "create_poster_memo", input)).rejects.toThrow();
    const before = sqlite.query("SELECT COUNT(*) AS count FROM memos").get().count;
    await expect(callMcpTool(context, auth, "create_poster_memo", { ...input, heading: "x".repeat(81) })).rejects.toThrow();
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memos").get().count).toBe(before);
  });
  test("poster tools preserve untouched elements, previews, scopes and revision guards", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)").run("nb_posters", "ws_mcp", "Posters");
    const poster = { ...createPosterDocument("Original"), previewResourceId: "old_preview" };
    const created = await callMcpTool(context, auth, "create_memo", { notebookId: "nb_posters", title: "Poster", contentMarkdown: serializePosterDocument(poster) });
    const read = await callMcpTool(context, auth, "get_poster", { memoId: created.memo.id });
    const heading = read.poster.elements.find(element => element.type === "text");
    const input = { memoId: created.memo.id, expectedRevision: read.memo.revision, edits: [{ id: heading.id, patch: { text: "Updated", fill: "#16A06E" } }] };
    const preview = await callMcpTool(context, auth, "update_poster", { ...input, dryRun: true });
    expect(preview.poster.elements.find(element => element.id === heading.id).text).toBe("Updated");
    expect((await callMcpTool(context, auth, "get_poster", { memoId: created.memo.id })).poster.previewResourceId).toBe("old_preview");
    await expect(callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "update_poster", input)).rejects.toThrow();
    await expect(callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "get_poster", { memoId: created.memo.id })).rejects.toThrow();
    const result = await callMcpTool(context, auth, "update_poster", input);
    expect(result.poster.previewResourceId).toBeUndefined();
    expect(result.poster.elements.filter(element => element.id !== heading.id)).toEqual(read.poster.elements.filter(element => element.id !== heading.id));
    expect(parsePosterDocument(result.memo.contentMarkdown).elements.find(element => element.id === heading.id).text).toBe("Updated");
    await expect(callMcpTool(context, auth, "update_poster", input)).rejects.toThrow();
    await expect(callMcpTool(context, auth, "update_poster", { ...input, expectedRevision: result.memo.revision, edits: [{ id: "missing", patch: { text: "Bad" } }] })).rejects.toThrow();
  });
  test.each([
    ["mind-map", [
      { id: "root", label: "Root" },
      { id: "branch", label: "Branch", parentId: "root" },
    ], []],
    ["flowchart", [
      { id: "start", label: "Start", type: "start" },
      { id: "pay", label: "Pay", type: "process" },
    ], [{ source: "start", target: "pay", label: "Continue" }]],
    ["architecture", [
      { id: "system", label: "System", type: "boundary" },
      { id: "api", label: "API", type: "service", parentId: "system" },
    ], []],
  ])("creates editable %s diagram memos from structured graphs", async (kind, nodes, edges) => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_diagrams", "ws_mcp", "Diagrams");

    const created = await callMcpTool(context, auth, "create_diagram_memo", {
      notebookId: "nb_diagrams",
      title: "Generated diagram",
      kind,
      theme: "brand",
      tags: ["design"],
      nodes,
      edges,
    });

    expect(created).toMatchObject({ diagramKind: kind, memo: { title: "Generated diagram", tags: ["design"] } });
    expect(JSON.stringify(created.memo)).not.toContain("edgeever-diagram-v1");
    expect(created.diagram.nodes[0].layout).toBeUndefined();
    const stored = sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(created.memo.id);
    const diagram = parseDiagramDocument(stored.content_markdown);
    expect(diagram).toMatchObject({ kind, theme: kind === "architecture" ? "brand" : "plain" });
    expect(diagram.nodes.map((node) => node.id)).toEqual(nodes.map((node) => node.id));
    expect(diagram.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBeTrue();
    expect(diagram.nodes.every((node) => node.width > 0 && node.height > 0)).toBeTrue();
    if (kind === "mind-map") expect(diagram.edges).toHaveLength(1);
    if (kind === "flowchart") {
      expect(diagram.edges).toMatchObject([{ id: "edge-1", source: "start", target: "pay" }]);
      expect(diagram.nodes.find((node) => node.id === "start").y)
        .toBeLessThan(diagram.nodes.find((node) => node.id === "pay").y);
    }
    if (kind === "architecture") {
      const boundary = diagram.nodes.find((node) => node.id === "system");
      const api = diagram.nodes.find((node) => node.id === "api");
      expect(boundary.x).toBeLessThan(api.x);
      expect(boundary.y).toBeLessThan(api.y);
      expect(boundary.x + boundary.width).toBeGreaterThan(api.x + api.width);
    }
  });

  test("creates a revenue-share infographic and refuses to overwrite it as markdown", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_graphics", "ws_mcp", "Graphics");
    const created = await callMcpTool(context, auth, "create_infographic_memo", {
      notebookId: "nb_graphics",
      template: "chart-pie-donut-plain-text",
      data: {
        title: "腾讯 2025 年营收占比",
        desc: "图中比例为演示用估算，不代表腾讯官方披露数据。",
        values: [
          { label: "增值服务", value: 52 },
          { label: "金融科技与企业服务", value: 30 },
          { label: "网络广告", value: 16 },
          { label: "其他业务", value: 2 },
        ],
      },
    });
    expect(created).toMatchObject({ infographic: true, template: "chart-pie-donut-plain-text", memo: { title: "腾讯 2025 年营收占比" } });
    expect(JSON.stringify(created.memo)).not.toContain("edgeever-infographic-v1");
    const stored = sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(created.memo.id);
    const infographic = parseInfographicDocument(stored.content_markdown);
    expect(infographic.syntax).toContain("value 52");
    const read = await callMcpTool(context, auth, "get_memo", { memoId: created.memo.id });
    expect(read.infographic).toEqual({ template: "chart-pie-donut-plain-text" });
    expect(read.memo.contentMarkdown).not.toContain("edgeever-infographic-v1");
    await expect(callMcpTool(context, auth, "update_memo", {
      memoId: created.memo.id, contentMarkdown: "# replaced",
    })).rejects.toMatchObject({ code: "infographic_update_required" });
    await expect(callMcpTool(context, auth, "create_infographic_memo", {
      notebookId: "nb_graphics",
      template: "chart-pie-donut-plain-text",
      data: { title: "坏占比", values: [{ label: "甲", value: -5 }] },
    })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "create_infographic_memo", {
      notebookId: "nb_graphics",
      template: "chart-pie-donut-plain-text",
      data: { title: "占比", values: [{ label: "甲", value: 1 }] },
    })).rejects.toMatchObject({ code: "forbidden" });
  });

  test("rejects invalid diagram graphs before creating a memo", async () => {
    const { auth, context } = createFixture();
    await expect(callMcpTool(context, auth, "create_diagram_memo", {
      notebookId: "nb_diagrams",
      kind: "mind-map",
      nodes: [{ id: "root", label: "Root", type: "database" }],
      edges: [],
    })).rejects.toMatchObject({ code: "invalid_params" });
  });

  test("MCP summaries survive storage, shrink at either boundary and never delete the summary subtree", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_map', 'ws_mcp', 'Map')").run();
    const summary = { id: "range", parentId: "root", startNodeId: "a", endNodeId: "b", summaryNodeId: "s" };
    const created = await callMcpTool(context, auth, "create_diagram_memo", {
      notebookId: "nb_map", kind: "mind-map", structure: "logic",
      nodes: [
        { id: "root", label: "Root" },
        ...["a", "b", "c", "s"].map(id => ({ id, parentId: "root", label: id })),
        { id: "detail", label: "Detail", parentId: "s" },
      ],
      summaries: [summary],
    });
    expect(created.diagram.summaries).toEqual([summary]);
    const memoId = created.memo.id;
    const read = (includeLayout = false) => callMcpTool(context, auth, "get_diagram", { memoId, includeLayout });
    const update = async (operations, dryRun = false) => callMcpTool(context, auth, "update_diagram", {
      memoId, expectedRevision: (await read()).memo.revision, operations, dryRun,
    });
    expect((await read()).diagram.summaries).toEqual([summary]);
    const before = await read(true);
    const extend = [{ op: "update_summary", summaryId: "range", changes: { endNodeId: "c" } }];
    expect((await update(extend, true)).diagram.summaries).toEqual([{ ...summary, endNodeId: "c" }]);
    expect((await read()).memo.revision).toBe(before.memo.revision);
    expect((await update(extend)).changes.updatedSummaries).toBe(1);
    const after = await read(true);
    const layoutOf = (graph, id) => graph.diagram.nodes.find(node => node.id === id).layout;
    expect(layoutOf(after, "root")).toEqual(layoutOf(before, "root"));
    expect(layoutOf(after, "s").y).toBeGreaterThan(layoutOf(before, "s").y);
    expect(layoutOf(after, "detail").y).toBeGreaterThan(layoutOf(before, "detail").y);
    await update([{ op: "remove_node", nodeId: "a" }, { op: "remove_node", nodeId: "c" }]);
    const single = { ...summary, startNodeId: "b" };
    expect((await read()).diagram.summaries).toEqual([single]);
    const detached = await update([{ op: "remove_summary", summaryId: "range" }]);
    expect(detached.diagram.summaries).toBeUndefined();
    expect(detached.diagram.nodes.map(node => node.id)).toEqual(["root", "b", "s", "detail"]);
    expect((await update([{ op: "add_summary", summary: single }])).changes.addedSummaries).toBe(1);
    expect((await read()).diagram.summaries).toEqual([single]);
    expect((await update([{ op: "remove_node", nodeId: "b" }])).changes.removedSummaries).toBe(1);
    const remaining = await read();
    expect(remaining.diagram.summaries).toBeUndefined();
    expect(remaining.diagram.nodes.map(node => node.id)).toEqual(["root", "s", "detail"]);
  });

  test("MCP rejects invalid or cyclic summary ranges atomically", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_map', 'ws_mcp', 'Map')").run();
    const summary = { id: "range", parentId: "root", startNodeId: "a", endNodeId: "b", summaryNodeId: "s" };
    const other = { ...summary, id: "second", summaryNodeId: "t" };
    const graph = {
      notebookId: "nb_map", kind: "mind-map", structure: "logic",
      nodes: [
        { id: "root", label: "Root" },
        ...["a", "b", "s", "t"].map(id => ({ id, parentId: "root", label: id })),
        { id: "child", parentId: "a", label: "Child" },
      ],
    };
    const create = (summaries, overrides) => callMcpTool(context, auth, "create_diagram_memo", { ...graph, summaries, ...overrides });
    const invalid = { code: "invalid_params" };
    for (const summaries of [
      {}, [null], [{ ...summary, x: 0 }], [{ ...summary, id: "x".repeat(101) }], [{ ...summary, parentId: "missing" }],
      [{ ...summary, startNodeId: "child" }], [{ ...summary, summaryNodeId: "missing" }], [{ ...summary, summaryNodeId: "a" }],
      [summary, summary], [summary, other], [{ ...summary, startNodeId: "t" }, { ...other, startNodeId: "s" }],
    ]) await expect(create(summaries)).rejects.toMatchObject(invalid);
    await expect(create([summary], { structure: "org" })).rejects.toMatchObject(invalid);
    await expect(create([summary], { kind: "architecture" })).rejects.toMatchObject(invalid);
    const created = await create([summary]);
    const memoId = created.memo.id;
    for (const operation of [
      { op: "update_summary", summaryId: "range", changes: { id: "bad" } },
      { op: "update_summary", summaryId: "range", changes: { startNodeId: "child" } },
      { op: "remove_summary", summaryId: "missing" },
      { op: "add_summary", summary },
      { op: "add_summary", summary: other },
      { op: "remove_node", nodeId: "a" },
    ]) {
      await expect(callMcpTool(context, auth, "update_diagram", {
        memoId, expectedRevision: created.memo.revision,
        operations: [{ op: "update_node", nodeId: "root", changes: { label: "Changed" } }, operation],
      })).rejects.toMatchObject(invalid);
    }
    const unchanged = await callMcpTool(context, auth, "get_diagram", { memoId });
    expect(unchanged.memo.revision).toBe(created.memo.revision);
    expect(unchanged.diagram).toEqual(created.diagram);
  });

  test("reads semantic diagrams without layout by default and applies revision-safe operations", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_diagrams", "ws_mcp", "Diagrams");
    const created = await callMcpTool(context, auth, "create_diagram_memo", {
      notebookId: "nb_diagrams",
      title: "Architecture",
      kind: "architecture",
      nodes: [
        { id: "system", label: "System", type: "boundary" },
        { id: "api", label: "API", type: "service", parentId: "system" },
        { id: "database", label: "Database", type: "database", parentId: "system" },
      ],
      edges: [{ source: "api", target: "database", type: "data" }],
    });

    const semantic = await callMcpTool(context, auth, "get_diagram", { memoId: created.memo.id });
    expect(semantic.diagram.nodes[0].layout).toBeUndefined();
    expect(JSON.stringify(semantic)).not.toContain("edgeever-diagram-v1");
    const genericMemo = await callMcpTool(context, auth, "get_memo", { memoId: created.memo.id });
    expect(genericMemo.diagram.nodes[0].layout).toBeUndefined();
    expect(JSON.stringify(genericMemo)).not.toContain("edgeever-diagram-v1");
    const withLayout = await callMcpTool(context, auth, "get_diagram", { memoId: created.memo.id, includeLayout: true });
    const apiLayout = withLayout.diagram.nodes.find((node) => node.id === "api").layout;
    expect(apiLayout).toMatchObject({ x: expect.any(Number), y: expect.any(Number), width: expect.any(Number), height: expect.any(Number) });

    const operations = [
      { op: "add_node", node: { id: "redis", label: "Redis", type: "database", parentId: "system", resourceIcon: "cache" } },
      { op: "add_edge", edge: { source: "api", target: "redis", type: "data", label: "cache" } },
    ];
    const preview = await callMcpTool(context, auth, "update_diagram", {
      memoId: created.memo.id,
      expectedRevision: semantic.memo.revision,
      operations,
      dryRun: true,
    });
    expect(preview).toMatchObject({ dryRun: true, changes: { addedNodes: 1, addedEdges: 1 } });
    expect((await callMcpTool(context, auth, "get_diagram", { memoId: created.memo.id })).diagram.nodes)
      .toHaveLength(3);

    const updated = await callMcpTool(context, auth, "update_diagram", {
      memoId: created.memo.id,
      expectedRevision: semantic.memo.revision,
      operations,
    });
    expect(updated.memo.revision).toBe(semantic.memo.revision + 1);
    expect(updated.diagram.nodes.find((node) => node.id === "redis")).toMatchObject({ type: "database", parentId: "system" });
    const afterLayout = await callMcpTool(context, auth, "get_diagram", { memoId: created.memo.id, includeLayout: true });
    expect(afterLayout.diagram.nodes.find((node) => node.id === "api").layout).toEqual(apiLayout);

    await expect(callMcpTool(context, auth, "update_diagram", {
      memoId: created.memo.id,
      expectedRevision: semantic.memo.revision,
      operations: [{ op: "remove_node", nodeId: "redis" }],
    })).rejects.toMatchObject({ code: "revision_conflict", status: 409 });
    await expect(callMcpTool(context, auth, "update_memo", {
      memoId: created.memo.id,
      contentMarkdown: "plain text",
    })).rejects.toMatchObject({ code: "diagram_update_required" });

    const stored = sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(created.memo.id);
    expect(parseDiagramDocument(stored.content_markdown).nodes.map((node) => node.id)).toContain("redis");
  });

  // API record writes used to trigger create rules before inputs and change rules once per field.
  for (const version of [3, 4]) test(`MCP creates readable datetime tables and applies record rules atomically (v${version})`, async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_rules', 'ws_mcp', 'Rules')").run();
    const call = (tool, args) => callMcpTool(context, auth, tool, args);
    const created = await call("create_table_memo", {
      notebookId: "nb_rules", title: "Times", fields: [{ name: "Started", type: "datetime" }],
    });
    expect((await call("get_table_records", { memoId: created.memo.id })).fields[0].type).toBe("datetime");
    const document = {
      schemaVersion: version, views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
      ...(version === 4 && { history: { events: [], deleted: [] } }),
      fields: ["quantity", "total", "count"].map(id => ({ id, name: id, type: "number", ...(version === 4 && id !== "total" && { trackHistory: true }) })), records: [],
      computed: { total: { op: "multiply", left: { field: "quantity" }, right: 2 } },
      rules: [
        { trigger: "create", condition: { op: "eq", left: { field: "total" }, right: 4 }, actions: [{ field: "count", value: 1 }] },
        { trigger: { field: "quantity" }, condition: { op: "eq", left: { field: "total" }, right: 8 },
          actions: [{ field: "count", value: { op: "add", left: { field: "count" }, right: 1 } }] },
      ],
    };
    const { memo } = await call("create_memo", { notebookId: "nb_rules", title: "Rules", contentMarkdown: serializeTableDocument(document) });
    const added = await call("add_table_record", { memoId: memo.id, expectedRevision: memo.revision, cells: { quantity: 2, count: 0 } });
    expect(added.record.cells).toMatchObject({ quantity: 2, total: 4, count: 1 });
    const updated = await call("update_table_record", { memoId: memo.id, recordId: added.recordId,
      expectedRevision: added.revision, cells: { quantity: 4, count: 10 } });
    expect(updated.record.cells).toMatchObject({ quantity: 4, total: 8, count: 11 });
    await expect(call("update_table_record", { memoId: memo.id, recordId: added.recordId,
      expectedRevision: updated.revision, cells: { quantity: 8, total: 1 } })).rejects.toMatchObject({ code: "invalid_params", status: 400 });
    const read = await call("get_table_records", { memoId: memo.id });
    expect(read.revision).toBe(updated.revision);
    expect(read.records[0].cells).toMatchObject({ quantity: 4, total: 8, count: 11 });
    if (version === 4) {
      const stored = sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id=?").get(memo.id);
      const { events } = parseTableDocument(stored.content_markdown).history;
      expect(events.filter(event => event.source === "automation")).toHaveLength(2);
      expect(events.filter(event => event.source === "api")).toHaveLength(4);
      expect(new Set(events.map(event => event.operationId)).size).toBe(2);
    }
    const invalid = { ...document, computed: { total: { op: "if", condition: true, yes: 1, no: "wrong" } } };
    await expect(call("create_memo", { notebookId: "nb_rules", contentMarkdown: serializeTableDocument(invalid) }))
      .rejects.toMatchObject({ code: "invalid_table_calculation", status: 400 });
    const pageFormula = { ...document, fields: [...document.fields, { id: "name", name: "Name", type: "text", page: true }],
      computed: { ...document.computed, name: "Computed title" } };
    await expect(call("create_memo", { notebookId: "nb_rules", contentMarkdown: serializeTableDocument(pageFormula) }))
      .rejects.toMatchObject({ code: "invalid_table_calculation", status: 400 });
  });

  test("refuses to replace a structured table through update_memo", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_tables", "ws_mcp", "Tables");
    const created = await callMcpTool(context, auth, "create_memo", {
      notebookId: "nb_tables",
      title: "阅读清单",
      contentMarkdown: serializeTableDocument(createDefaultTableDocument()),
    });
    const read = await callMcpTool(context, auth, "get_memo", { memoId: created.memo.id });
    expect(read.structuredTable).toMatchObject({ fieldCount: 3, recordCount: 1 });
    expect(JSON.stringify(read)).not.toContain("edgeever-table-v1");
    await expect(callMcpTool(context, auth, "update_memo", {
      memoId: created.memo.id,
      contentMarkdown: "plain text",
    })).rejects.toMatchObject({ code: "table_update_required" });
    const stored = sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(created.memo.id);
    expect(parseTableDocument(stored.content_markdown)?.records).toHaveLength(1);
  });

  test("MCP table reads and field previews do not select the editor projection", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_source', 'ws_mcp', 'Tables')").run();
    const call = (tool, args) => callMcpTool(context, auth, tool, args);
    const { memo } = await call("create_memo", {
      notebookId: "nb_source", title: "Table",
      contentMarkdown: serializeTableDocument(createDefaultTableDocument()),
    });
    const adapter = context.env.storage.db;
    const reads = [];
    const prepare = adapter.prepare.bind(adapter);
    adapter.prepare = (sql) => {
      if (/^SELECT[\s\S]*FROM memos m[\s\S]*JOIN memo_contents/i.test(sql.trim())) reads.push(sql);
      return prepare(sql);
    };
    const page = await call("get_table_records", { memoId: memo.id, limit: 1 });
    expect(page.records.map((row) => row.id)).toEqual(["rec_sample"]);
    const preview = await call("update_table_schema", {
      memoId: memo.id, expectedRevision: page.revision, dryRun: true,
      operations: [{ op: "update_field", fieldId: "fld_name", changes: { name: "Task" } }],
    });
    expect(preview.dryRun).toBe(true);
    expect(reads).toHaveLength(2);
    for (const query of reads) {
      expect(query).not.toContain("content_json");
      expect(query).not.toContain("content_text");
    }
  });

  test("reads and mutates records in one structured table without replacing other records", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_tables", "ws_mcp", "Tables");
    const created = await callMcpTool(context, auth, "create_memo", {
      notebookId: "nb_tables",
      title: "阅读清单",
      contentMarkdown: serializeTableDocument(createDefaultTableDocument()),
    });
    const memoId = created.memo.id;
    const first = await callMcpTool(context, auth, "get_table_records", { memoId, limit: 1 });
    expect(first).toMatchObject({ memoId, totalRecords: 1, limit: 1, offset: 0 });
    expect(first.fields.map((field) => field.id)).toEqual(["fld_name", "fld_status", "fld_date"]);
    expect(first.records.map((record) => record.id)).toEqual(["rec_sample"]);

    const added = await callMcpTool(context, auth, "add_table_record", {
      memoId, expectedRevision: first.revision,
      cells: { fld_name: "读一本书", fld_status: "进行中" },
    });
    expect(added.record).toMatchObject({ id: added.recordId, cells: { fld_name: "读一本书", fld_status: "进行中" } });
    const page = await callMcpTool(context, auth, "get_table_records", { memoId, offset: 1, limit: 1 });
    expect(page.records.map((record) => record.id)).toEqual([added.recordId]);
    const byId = await callMcpTool(context, auth, "get_table_records", { memoId, recordId: added.recordId });
    expect(byId.records[0].cells.fld_name).toBe("读一本书");

    const changed = await callMcpTool(context, auth, "update_table_record", {
      memoId, recordId: added.recordId, expectedRevision: added.revision,
      cells: { fld_status: "完成", fld_date: "2026-09-30" },
    });
    expect(changed.record.cells).toMatchObject({ fld_name: "读一本书", fld_status: "完成", fld_date: "2026-09-30" });
    const deleted = await callMcpTool(context, auth, "delete_table_record", {
      memoId, recordId: added.recordId, expectedRevision: changed.revision,
    });
    expect(deleted.deleted).toBe(true);
    const final = await callMcpTool(context, auth, "get_table_records", { memoId });
    expect(final.records.map((record) => record.id)).toEqual(["rec_sample"]);
    const stored = sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(memoId);
    expect(parseTableDocument(stored.content_markdown)?.records.map((record) => record.id)).toEqual(["rec_sample"]);
  });

  test("rejects stale revisions, invalid cells, non-tables, and missing scope for table tools", async () => {
    const { auth, context } = createFixture();
    const sqlite = context.env.storage.db.db;
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_tables", "ws_mcp", "Tables");
    const table = await callMcpTool(context, auth, "create_memo", {
      notebookId: "nb_tables", contentMarkdown: serializeTableDocument(createDefaultTableDocument()),
    });
    const plain = await callMcpTool(context, auth, "create_memo", {
      notebookId: "nb_tables", contentMarkdown: "Plain note",
    });
    const memoId = table.memo.id;
    const revision = table.memo.revision;
    await expect(callMcpTool(context, auth, "add_table_record", {
      memoId, expectedRevision: revision + 1, cells: { fld_name: "stale" },
    })).rejects.toMatchObject({ code: "revision_conflict" });
    await expect(callMcpTool(context, auth, "add_table_record", {
      memoId, expectedRevision: revision, cells: { unknown: "value" },
    })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(callMcpTool(context, auth, "update_table_record", {
      memoId, recordId: "rec_sample", expectedRevision: revision, cells: { fld_status: "not-an-option" },
    })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(callMcpTool(context, auth, "get_table_records", { memoId: plain.memo.id }))
      .rejects.toMatchObject({ code: "not_table" });
    await expect(callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "delete_table_record", {
      memoId, recordId: "rec_sample", expectedRevision: revision,
    })).rejects.toMatchObject({ code: "forbidden" });
    await expect(callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "get_table_records", { memoId }))
      .rejects.toMatchObject({ code: "not_found" });
  });

  test("accepts only attachment resources owned by the target table memo", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_tables", "ws_mcp", "Tables");
    const document = addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" });
    const table = await callMcpTool(context, auth, "create_memo", {
      notebookId: "nb_tables", contentMarkdown: serializeTableDocument(document),
    });
    const other = await callMcpTool(context, auth, "create_memo", {
      notebookId: "nb_tables", contentMarkdown: "Other note",
    });
    sqlite.query("INSERT INTO resources (id, memo_id, object_key, kind, filename, mime_type, byte_size) VALUES (?, ?, ?, 'attachment', ?, ?, ?)")
      .run("res_owned", table.memo.id, "mcp-owned", "notes.pdf", "application/pdf", 123);
    sqlite.query("INSERT INTO resources (id, memo_id, object_key, kind, filename, mime_type, byte_size) VALUES (?, ?, ?, 'attachment', ?, ?, ?)")
      .run("res_other", other.memo.id, "mcp-other", "secret.pdf", "application/pdf", 456);
    await expect(callMcpTool(context, auth, "add_table_record", {
      memoId: table.memo.id, expectedRevision: table.memo.revision,
      cells: { fld_files: ["res_other"] },
    })).rejects.toMatchObject({ code: "invalid_params" });
    const added = await callMcpTool(context, auth, "add_table_record", {
      memoId: table.memo.id, expectedRevision: table.memo.revision,
      cells: { fld_files: ["res_owned"] },
    });
    expect(added.record.cells.fld_files).toEqual([{
      resourceId: "res_owned", filename: "notes.pdf", mimeType: "application/pdf", byteSize: 123,
    }]);
    await callMcpTool(context, auth, "delete_table_record", {
      memoId: table.memo.id, recordId: added.recordId, expectedRevision: added.revision,
    });
    expect(sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_owned'").get().is_deleted).toBe(1);
  });

  test("MCP previews, persists and resets grid operations without rewriting source values", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)").run("nb_grid", "ws_mcp", "Grid");
    const created = await callMcpTool(context, auth, "create_table_memo", {
      notebookId: "nb_grid", title: "Grid", fields: [{ name: "Task", type: "text" }, { name: "Owner", type: "text" }],
    });
    const memoId = created.memo.id;
    const [task, owner] = created.fields.map(field => field.id);
    const read = () => callMcpTool(context, auth, "get_table_records", { memoId });
    const added = await callMcpTool(context, auth, "add_table_record", {
      memoId, expectedRevision: created.revision, cells: { [task]: "Long enough to measure" },
    });
    const viewId = (await read()).views[0].id;
    const operations = [
      { op: "duplicate_field", fieldId: task, name: "Copy" },
      { op: "insert_field", field: { name: "Notes", type: "text" }, targetFieldId: task, position: "left" },
      { op: "move_field", fieldId: owner, targetFieldId: task, position: "left" },
      { op: "update_view_layout", viewId, fieldId: owner, width: 300, hidden: true, freezeThrough: task,
        rowHeight: "auto", sorts: [{ fieldId: task, direction: "desc" }], filters: [{ fieldId: task, operator: "notEmpty" }] },
      { op: "auto_fit_column", fieldId: task },
    ];
    const request = { memoId, expectedRevision: added.revision, operations };
    const preview = await callMcpTool(context, auth, "update_table_schema", { ...request, dryRun: true });
    expect(preview.views[0].rowHeight).toBe("auto");
    expect((await read()).fields).toHaveLength(2);
    const saved = await callMcpTool(context, auth, "update_table_schema", request);
    const result = await read();
    expect(result.views).toEqual(saved.views);
    const [, , copy, notes] = result.fields;
    expect(result.records[0].cells[copy.id]).toBe("Long enough to measure");
    expect(result.views[0].columns).toEqual([{ fieldId: notes.id }, { fieldId: owner, hidden: true, width: 300 },
      { fieldId: task, width: expect.any(Number), freezeEnd: true }, { fieldId: copy.id }]);
    expect(result.views[0].filters).toEqual(operations[3].filters);
    expect(result.views[0].sorts).toEqual(operations[3].sorts);
    await expect(callMcpTool(context, auth, "update_table_schema", request)).rejects.toMatchObject({ code: "revision_conflict" });
    const reset = { op: "update_view_layout", fieldId: owner, width: null, hidden: false, freezeThrough: null, sorts: [], filters: [] };
    await callMcpTool(context, auth, "update_table_schema", { memoId, expectedRevision: saved.revision, operations: [reset] });
    const after = await read();
    expect(after.views[0].columns[1]).toEqual({ fieldId: owner });
    expect(after.views[0].columns[2].freezeEnd).toBeUndefined();
    expect(after.views[0]).toMatchObject({ rowHeight: "auto", filters: [], sorts: [] });
    sqlite.close();
  });

  test("creates a table from a field plan and edits its schema while preserving records", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_tables", "ws_mcp", "Tables");
    const created = await callMcpTool(context, auth, "create_table_memo", {
      notebookId: "nb_tables", title: "客户跟进", tags: ["CRM"],
      fields: [
        { name: "客户", type: "text" },
        { name: "阶段", type: "select", options: ["线索", "洽谈", "成交"] },
      ],
    });
    const memoId = created.memo.id;
    const [customer, stage] = created.fields;
    expect(created.memo.title).toBe("客户跟进");
    expect(JSON.stringify(created.memo)).not.toContain("edgeever-table-v1");
    expect((await callMcpTool(context, auth, "get_table_records", { memoId })).totalRecords).toBe(0);
    const added = await callMcpTool(context, auth, "add_table_record", {
      memoId, expectedRevision: created.revision,
      cells: { [customer.id]: "明月公司", [stage.id]: "洽谈" },
    });

    const operations = [
      { op: "update_field", fieldId: customer.id, changes: { name: "客户名称" } },
      { op: "add_field", field: { name: "金额", type: "number" } },
    ];
    const preview = await callMcpTool(context, auth, "update_table_schema", {
      memoId, expectedRevision: added.revision, operations, dryRun: true,
    });
    expect(preview).toMatchObject({ dryRun: true, changedCellCount: 0, removedAttachmentCount: 0 });
    expect(preview.fields[2].id).toBeNull();
    expect((await callMcpTool(context, auth, "get_table_records", { memoId })).fields).toHaveLength(2);
    const changed = await callMcpTool(context, auth, "update_table_schema", {
      memoId, expectedRevision: added.revision, operations,
    });
    expect(changed.fields.map((field) => field.name)).toEqual(["客户名称", "阶段", "金额"]);
    expect(changed.fields[0].id).toBe(customer.id);
    expect(changed.fields[2].id).toMatch(/^fld_/);
    const after = await callMcpTool(context, auth, "get_table_records", { memoId, recordId: added.recordId });
    expect(after.records[0].cells).toMatchObject({ [customer.id]: "明月公司", [stage.id]: "洽谈" });
    expect(after.records[0].cells[changed.fields[2].id]).toBeNull();
  });

  test("previews destructive schema edits and requires explicit data-change authorization", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_tables", "ws_mcp", "Tables");
    const created = await callMcpTool(context, auth, "create_table_memo", {
      notebookId: "nb_tables", title: "销售线索",
      fields: [
        { name: "名称", type: "text" },
        { name: "状态", type: "select", options: ["新建", "完成"] },
      ],
    });
    const [nameField, statusField] = created.fields;
    const added = await callMcpTool(context, auth, "add_table_record", {
      memoId: created.memo.id, expectedRevision: created.revision,
      cells: { [nameField.id]: "机会 A", [statusField.id]: "完成" },
    });
    const operations = [{ op: "update_field", fieldId: statusField.id, changes: { options: ["新建"] } }];
    const preview = await callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: added.revision, operations, dryRun: true,
    });
    expect(preview.changedCellCount).toBe(1);
    await expect(callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: added.revision, operations,
    })).rejects.toMatchObject({ code: "table_data_changes_required" });
    expect((await callMcpTool(context, auth, "get_table_records", { memoId: created.memo.id, recordId: added.recordId }))
      .records[0].cells[statusField.id]).toBe("完成");
    const changed = await callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: added.revision, operations, allowDataChanges: true,
    });
    expect(changed.changedCellCount).toBe(1);
    const after = await callMcpTool(context, auth, "get_table_records", { memoId: created.memo.id, recordId: added.recordId });
    expect(after.records[0].cells[statusField.id]).toBe("");
    await expect(callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: added.revision,
      operations: [{ op: "remove_field", fieldId: nameField.id }],
    })).rejects.toMatchObject({ code: "revision_conflict" });
    await expect(callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: changed.revision,
      operations: [{ op: "remove_field", fieldId: nameField.id }],
    })).rejects.toMatchObject({ code: "table_data_changes_required" });
  });

  test("rejects invalid table field plans and cross-workspace schema edits", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_tables", "ws_mcp", "Tables");
    await expect(callMcpTool(context, auth, "create_table_memo", {
      notebookId: "nb_tables", title: "Invalid", fields: [{ name: "状态", type: "select" }],
    })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(callMcpTool(context, auth, "create_table_memo", {
      notebookId: "nb_tables", title: "Invalid",
      fields: [{ name: "名称", type: "text" }, { name: "名称", type: "number" }],
    })).rejects.toMatchObject({ code: "invalid_params" });
    const created = await callMcpTool(context, auth, "create_table_memo", {
      notebookId: "nb_tables", title: "Valid", fields: [{ name: "名称", type: "text" }],
    });
    await expect(callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "create_table_memo", {
      notebookId: "nb_tables", title: "Denied", fields: [{ name: "名称", type: "text" }],
    })).rejects.toMatchObject({ code: "forbidden" });
    await expect(callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: created.revision,
      operations: [{ op: "add_field", field: { name: "金额", type: "number" } }],
    })).rejects.toMatchObject({ code: "forbidden" });
    await expect(callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: created.revision,
      operations: [{ op: "remove_field", fieldId: created.fields[0].id }],
    })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: created.revision,
      operations: [{ op: "add_field", field: { name: "金额", type: "number" } }],
    })).rejects.toMatchObject({ code: "not_found" });
  });

  test("previews field removal, releases unused attachments, and converts cell values only when allowed", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_tables", "ws_mcp", "Tables");
    const created = await callMcpTool(context, auth, "create_table_memo", {
      notebookId: "nb_tables", title: "合同",
      fields: [{ name: "预算", type: "text" }, { name: "文件", type: "attachment" }],
    });
    const [budget, file] = created.fields;
    sqlite.query("INSERT INTO resources (id, memo_id, object_key, kind, filename, mime_type, byte_size) VALUES (?, ?, ?, 'attachment', ?, ?, ?)")
      .run("res_contract", created.memo.id, "contract-file", "contract.pdf", "application/pdf", 100);
    const added = await callMcpTool(context, auth, "add_table_record", {
      memoId: created.memo.id, expectedRevision: created.revision,
      cells: { [budget.id]: "1200", [file.id]: ["res_contract"] },
    });
    const changeType = [{ op: "update_field", fieldId: budget.id, changes: { type: "number" } }];
    const typePreview = await callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: added.revision, operations: changeType, dryRun: true,
    });
    expect(typePreview.changedCellCount).toBe(1);
    const converted = await callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: added.revision,
      operations: changeType, allowDataChanges: true,
    });
    const row = await callMcpTool(context, auth, "get_table_records", { memoId: created.memo.id, recordId: added.recordId });
    expect(row.records[0].cells[budget.id]).toBe(1200);

    const removeFile = [{ op: "remove_field", fieldId: file.id }];
    const dropPreview = await callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: converted.revision, operations: removeFile, dryRun: true,
    });
    expect(dropPreview).toMatchObject({ changedCellCount: 1, removedAttachmentCount: 1 });
    expect(sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_contract'").get().is_deleted).toBe(0);
    await callMcpTool(context, auth, "update_table_schema", {
      memoId: created.memo.id, expectedRevision: converted.revision,
      operations: removeFile, allowDataChanges: true,
    });
    expect(sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_contract'").get().is_deleted).toBe(1);
  });

  test("keeps mind-map hierarchy edges consistent when a node is reparented", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)")
      .run("nb_diagrams", "ws_mcp", "Diagrams");
    const created = await callMcpTool(context, auth, "create_diagram_memo", {
      notebookId: "nb_diagrams",
      kind: "mind-map",
      nodes: [
        { id: "root", label: "Root" },
        { id: "left", label: "Left", parentId: "root" },
        { id: "leaf", label: "Leaf", parentId: "left" },
      ],
    });
    const updated = await callMcpTool(context, auth, "update_diagram", {
      memoId: created.memo.id,
      expectedRevision: created.memo.revision,
      operations: [{ op: "update_node", nodeId: "leaf", changes: { parentId: "root" } }],
    });
    expect(updated.diagram.nodes.find((node) => node.id === "leaf").parentId).toBe("root");
    expect(updated.diagram.edges.filter((edge) => edge.target === "leaf")).toMatchObject([
      { source: "root", target: "leaf" },
    ]);
  });

  test("manages note templates within the authenticated workspace", async () => {
    const { sqlite, auth, context } = createFixture();

    const created = await callMcpTool(context, auth, "create_note_template", {
      name: "Weekly review",
      description: "Reusable weekly structure",
      title: "Week of",
      contentMarkdown: "## Progress\n\n- ",
      tags: ["weekly"],
    });
    expect(created.template).toMatchObject({
      name: "Weekly review",
      contentMarkdown: "## Progress\n\n- ",
      tags: ["weekly"],
    });

    sqlite.query(
      `INSERT INTO memo_templates (
         id, workspace_id, name, description, title, content_json, content_markdown, tags_json, created_at, updated_at
       ) VALUES ('template_other', 'ws_other', 'Hidden', NULL, NULL, '{"type":"doc","content":[]}', '', '[]', ?, ?)`,
    ).run(new Date().toISOString(), new Date().toISOString());

    const listed = await callMcpTool(context, auth, "list_note_templates", {});
    expect(listed.templates.map((template) => template.id)).toEqual([created.template.id]);

    const updated = await callMcpTool(context, auth, "update_note_template", {
      templateId: created.template.id,
      name: "Updated weekly review",
      contentMarkdown: "## Outcomes",
    });
    expect(updated.template).toMatchObject({ name: "Updated weekly review", contentMarkdown: "## Outcomes" });

    await expect(callMcpTool(context, auth, "get_note_template", { templateId: "template_other" }))
      .rejects.toMatchObject({ code: "not_found" });
    await expect(callMcpTool(context, auth, "update_note_template", { templateId: created.template.id }))
      .rejects.toMatchObject({ code: "invalid_params" });

    expect(await callMcpTool(context, auth, "delete_note_template", { templateId: created.template.id }))
      .toEqual({ ok: true });
    expect((await callMcpTool(context, auth, "list_note_templates", {})).templates).toEqual([]);
  });

  test("manages custom AI instructions and restores built-ins", async () => {
    const { auth, context } = createFixture();

    const created = await callMcpTool(context, auth, "create_ai_instruction", {
      name: "Decision log",
      description: "Extract decisions",
      instruction: "Return decisions and owners as a Markdown list.",
      resultMode: "append",
    });
    expect(created.instruction).toMatchObject({
      origin: "custom",
      name: "Decision log",
      parameterKind: "none",
      resultMode: "append",
    });

    const updated = await callMcpTool(context, auth, "update_ai_instruction", {
      instructionId: created.instruction.id,
      instruction: "Return decisions, owners, and due dates.",
      parameterKind: "tone",
    });
    expect(updated.instruction).toMatchObject({
      instruction: "Return decisions, owners, and due dates.",
      parameterKind: "tone",
    });

    const restored = await callMcpTool(context, auth, "restore_default_ai_instructions", { locale: "zh-CN" });
    expect(restored.restoredCount).toBeGreaterThan(0);
    expect(restored.instructions).toEqual(expect.arrayContaining([
      expect.objectContaining({ origin: "default" }),
      expect.objectContaining({ id: created.instruction.id }),
    ]));

    expect(await callMcpTool(context, auth, "delete_ai_instruction", { instructionId: created.instruction.id }))
      .toEqual({ ok: true });
    await expect(callMcpTool(context, auth, "get_ai_instruction", { instructionId: created.instruction.id }))
      .rejects.toMatchObject({ code: "not_found" });
  });

  test("enforces memo scopes and demo-mode mutation protection", async () => {
    const readOnly = createFixture(["read:memos"]);
    await expect(callMcpTool(readOnly.context, readOnly.auth, "create_note_template", {
      name: "Denied",
      contentMarkdown: "No",
    })).rejects.toMatchObject({ code: "forbidden" });

    const writeOnly = createFixture(["write:memos"]);
    await expect(callMcpTool(writeOnly.context, writeOnly.auth, "list_ai_instructions", {}))
      .rejects.toMatchObject({ code: "forbidden" });

    const demo = createFixture();
    demo.context.env.EDGE_EVER_DEMO_MODE = "true";
    await expect(callMcpTool(demo.context, demo.auth, "create_ai_instruction", {
      name: "Denied",
      instruction: "No",
    })).rejects.toMatchObject({ code: "forbidden" });
  });

  test("MCP supports full table parity: formulas, general rules, activity history, views, page field, and batch records", async () => {
    const { sqlite, auth, context } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_parity', 'ws_mcp', 'Parity')").run();
    const call = (tool, args) => callMcpTool(context, auth, tool, args);

    // 1. Create v4 table with tracked fields
    const created = await call("create_table_memo", {
      notebookId: "nb_parity",
      title: "Parity Table",
      fields: [
        { name: "Task", type: "text", trackHistory: true },
        { name: "Qty", type: "number", trackHistory: true },
        { name: "Status", type: "select", options: ["Open", "Done"], trackHistory: true },
        { name: "Bonus", type: "number" },
        { name: "Note", type: "text" },
        { name: "Files", type: "attachment" },
      ],
    });
    expect(created.schemaVersion).toBe(4);
    const memoId = created.memo.id;
    let rev = created.revision;
    const idOf = Object.fromEntries(created.fields.map((f) => [f.name, f.id]));

    // 2. Add formula column, general automation rule, page field, and named view
    const setup = await call("update_table_schema", {
      memoId,
      expectedRevision: rev,
      operations: [
        { op: "set_formula", name: "Double", formula: `FIELD("${idOf.Qty}") * 2` },
        { op: "set_formula", name: "Changes", formula: `CHANGE_COUNT("${idOf.Status}")` },
        {
          op: "add_rule",
          rule: {
            trigger: { fieldId: idOf.Status },
            condition: `FIELD("${idOf.Status}") === "Done"`,
            actions: [{ fieldId: idOf.Bonus, formula: `FIELD("${idOf.Qty}") + 5` }],
          },
        },
        { op: "set_page_field", fieldId: idOf.Task },
        {
          op: "upsert_view",
          view: {
            name: "Done Board",
            match: "all",
            filters: [{ fieldId: idOf.Status, operator: "eq", value: "Done" }],
            sorts: [{ fieldId: idOf.Qty, direction: "desc" }],
            layout: { type: "board", fieldId: idOf.Status },
          },
        },
      ],
    });
    rev = setup.revision;
    expect(setup.fields.find((f) => f.name === "Double")).toMatchObject({ type: "number", readOnly: true, formula: `MULTIPLY(FIELD("${idOf.Qty}"), 2)` });
    expect(setup.rules).toHaveLength(1);
    const boardView = setup.views.find((v) => v.name === "Done Board");
    expect(boardView?.layout).toEqual({ type: "board", fieldId: idOf.Status });

    // Row-note title field cannot become a formula
    await expect(call("update_table_schema", {
      memoId,
      expectedRevision: rev,
      operations: [{ op: "set_formula", fieldId: idOf.Task, formula: '"blocked"' }],
    })).rejects.toMatchObject({ status: 400 });

    // 3. Batch record operations (2 adds + 1 update in one atomic revision)
    const batch = await call("batch_table_records", {
      memoId,
      expectedRevision: rev,
      operations: [
        { op: "add_record", recordId: "rec_a", cells: { [idOf.Task]: "A", [idOf.Qty]: 3, [idOf.Status]: "Open", [idOf.Note]: "legacy" } },
        { op: "add_record", recordId: "rec_b", cells: { [idOf.Task]: "B", [idOf.Qty]: 10, [idOf.Status]: "Open" } },
        { op: "update_record", recordId: "rec_b", cells: { [idOf.Status]: "Done" } },
      ],
    });
    rev = batch.revision;
    expect(batch.results).toHaveLength(3);
    const doubleId = setup.fields.find((f) => f.name === "Double").id;
    const changesId = setup.fields.find((f) => f.name === "Changes").id;
    expect(batch.results[2].record.cells).toMatchObject({
      [idOf.Status]: "Done",
      [idOf.Bonus]: 15,
      [doubleId]: 20,
      [changesId]: 2,
    });

    // 4. Read via named view + inspect record activity history
    const viewRead = await call("get_table_records", { memoId, viewId: boardView.id });
    expect(viewRead.totalRecords).toBe(1);
    expect(viewRead.records[0].id).toBe("rec_b");
    expect(viewRead.rules).toHaveLength(1);
    const historyRead = await call("get_table_records", { memoId, recordId: "rec_b", includeHistory: true, historyFieldId: idOf.Status });
    expect(historyRead.history.events.length).toBeGreaterThanOrEqual(2);

    // 5. Convert non-empty text column + empty attachment column to formula (dryRun + allowDataChanges)
    const previewConvert = await call("update_table_schema", {
      memoId,
      expectedRevision: rev,
      dryRun: true,
      operations: [
        { op: "set_formula", fieldId: idOf.Note, formula: `FIELD("${idOf.Qty}") + 1` },
        { op: "set_formula", fieldId: idOf.Files, formula: `FIELD("${idOf.Qty}") * 3` },
      ],
    });
    expect(previewConvert.changedCellCount).toBe(1);
    await expect(call("update_table_schema", {
      memoId,
      expectedRevision: rev,
      operations: [{ op: "set_formula", fieldId: idOf.Note, formula: `FIELD("${idOf.Qty}") + 1` }],
    })).rejects.toMatchObject({ code: "table_data_changes_required" });

    const converted = await call("update_table_schema", {
      memoId,
      expectedRevision: rev,
      allowDataChanges: true,
      operations: [
        { op: "set_formula", fieldId: idOf.Note, formula: `FIELD("${idOf.Qty}") + 1` },
        { op: "set_formula", fieldId: idOf.Files, formula: `FIELD("${idOf.Qty}") * 3` },
      ],
    });
    rev = converted.revision;
    expect(converted.fields.find((f) => f.id === idOf.Note)).toMatchObject({ type: "number", readOnly: true });
    expect(converted.fields.find((f) => f.id === idOf.Files)).toMatchObject({ type: "number", readOnly: true });

    // 6. Remove formula back to regular text, clear history with dryRun guard, update/remove rule & view
    const clearPreview = await call("update_table_schema", {
      memoId,
      expectedRevision: rev,
      dryRun: true,
      operations: [{ op: "clear_history", recordId: "rec_b", fieldId: idOf.Status }],
    });
    expect(clearPreview.clearedHistoryCount).toBeGreaterThanOrEqual(2);
    expect(clearPreview.affectedFormulaFields).toContain("Changes");

    const cleaned = await call("update_table_schema", {
      memoId,
      expectedRevision: rev,
      allowDataChanges: true,
      operations: [
        { op: "remove_formula", fieldId: idOf.Note, type: "text" },
        { op: "clear_history", recordId: "rec_b", fieldId: idOf.Status },
        { op: "remove_rule", ruleIndex: 0 },
        { op: "remove_view", viewId: boardView.id },
      ],
    });
    expect(cleaned.fields.find((f) => f.id === idOf.Note)).toMatchObject({ type: "text", trackHistory: true });
    expect(cleaned.fields.find((f) => f.id === idOf.Note)).not.toHaveProperty("formula");
    expect(cleaned.rules).toHaveLength(0);
    expect(cleaned.views.some((v) => v.id === boardView.id)).toBe(false);
    const afterRead = await call("get_table_records", { memoId, recordId: "rec_b", includeHistory: true, historyFieldId: idOf.Status });
    expect(afterRead.history.events).toHaveLength(0);
    expect(afterRead.records[0].cells[idOf.Note]).toBe("");
    expect(afterRead.records[0].cells[changesId]).toBe(0);
  });

  test("open_table_row_memo opens or creates row memos idempotently and get_table_records reports rowMemoId", async () => {
    const { sqlite, context, auth } = createFixture();
    sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_1', 'ws_mcp', 'Projects')").run();
    sqlite.query("INSERT INTO api_tokens (id, workspace_id, name, token_hash, scopes_json) VALUES ('tok_mcp', 'ws_mcp', 'MCP', 'hash', '[\"read:memos\",\"write:memos\"]')").run();
    const call = (tool, args, overrideAuth = auth) => callMcpTool(context, overrideAuth, tool, args);

    const created = await call("create_table_memo", {
      notebookId: "nb_1",
      title: "Project Tracker",
      fields: [
        { name: "Task", type: "text" },
        { name: "Owner", type: "text" },
      ],
    });
    const memoId = created.memo.id;
    const taskFieldId = created.fields[0].id;
    const ownerFieldId = created.fields[1].id;

    const added = await call("add_table_record", {
      memoId,
      expectedRevision: created.revision,
      cells: { [taskFieldId]: "Ship row memo MCP", [ownerFieldId]: "Alice" },
    });
    const second = await call("add_table_record", {
      memoId,
      expectedRevision: added.revision,
      cells: { [taskFieldId]: "Write docs", [ownerFieldId]: "Bob" },
    });

    // Rejects before a row-memo column is enabled.
    await expect(call("open_table_row_memo", { memoId, recordId: added.recordId }))
      .rejects.toMatchObject({ code: "row_page_not_enabled", status: 404 });

    // Enable row-memo entry on Task column.
    const enabled = await call("update_table_schema", {
      memoId,
      expectedRevision: second.revision,
      operations: [{ op: "set_page_field", fieldId: taskFieldId }],
    });
    expect(enabled.fields.find((field) => field.id === taskFieldId)?.page).toBe(true);

    // Before creating a row memo, records omit rowMemoId.
    const beforeRead = await call("get_table_records", { memoId });
    expect(beforeRead.records[0]).not.toHaveProperty("rowMemoId");
    expect(beforeRead.records[1]).not.toHaveProperty("rowMemoId");

    // Concurrent first open creates exactly one row memo and returns it idempotently.
    const [firstOpen, secondOpen] = await Promise.all([
      call("open_table_row_memo", { memoId, recordId: added.recordId }),
      call("open_table_row_memo", { memoId, recordId: added.recordId }),
    ]);
    expect(firstOpen.memo.id).toBe(secondOpen.memo.id);
    expect([firstOpen.created, secondOpen.created].filter(Boolean)).toHaveLength(1);
    expect(firstOpen.memo.title).toBe("Ship row memo MCP");
    expect(firstOpen.memo.rowPage).toEqual({ tableId: memoId, recordId: added.recordId });
    expect(firstOpen.memo).not.toHaveProperty("contentJson");

    // Reopening returns created=false and supports format="all".
    const reopened = await call("open_table_row_memo", { memoId, recordId: added.recordId, format: "all" });
    expect(reopened.created).toBe(false);
    expect(reopened.memo.id).toBe(firstOpen.memo.id);
    expect(reopened.memo.contentJson).toBeDefined();
    expect(reopened.memo.contentText).toBe("");

    // get_table_records reports rowMemoId only on rows with an active row memo.
    const afterOpen = await call("get_table_records", { memoId });
    expect(afterOpen.records.find((row) => row.id === added.recordId)?.rowMemoId).toBe(firstOpen.memo.id);
    expect(afterOpen.records.find((row) => row.id === second.recordId)).not.toHaveProperty("rowMemoId");

    // Editing the row memo updates its body and syncs the title back to the table.
    const edited = await call("update_memo", {
      memoId: firstOpen.memo.id,
      expectedRevision: firstOpen.memo.revision,
      title: "Ship row memo MCP v2",
      contentMarkdown: "## Notes\n\nDetails here.",
    });
    expect(edited.memo.title).toBe("Ship row memo MCP v2");
    const syncedTable = await call("get_table_records", { memoId, recordId: added.recordId });
    expect(syncedTable.records[0].cells[taskFieldId]).toBe("Ship row memo MCP v2");
    expect(syncedTable.records[0].rowMemoId).toBe(firstOpen.memo.id);

    // Trashing the row memo hides rowMemoId in get_table_records and fails reopen with 409 row_page_trashed.
    await call("trash_memos", { memoIds: [firstOpen.memo.id] });
    const afterTrash = await call("get_table_records", { memoId, recordId: added.recordId });
    expect(afterTrash.records[0]).not.toHaveProperty("rowMemoId");
    await expect(call("open_table_row_memo", { memoId, recordId: added.recordId }))
      .rejects.toMatchObject({ code: "row_page_trashed", status: 409 });

    // Missing record, non-table memo, missing scope, and other workspace are rejected.
    await expect(call("open_table_row_memo", { memoId, recordId: "rec_missing" }))
      .rejects.toMatchObject({ code: "not_found", status: 404 });
    const plain = await call("create_memo", { notebookId: "nb_1", title: "Plain", contentMarkdown: "hi" });
    await expect(call("open_table_row_memo", { memoId: plain.memo.id, recordId: added.recordId }))
      .rejects.toMatchObject({ code: "not_table", status: 400 });
    await expect(call("open_table_row_memo", { memoId, recordId: second.recordId }, { ...auth, scopes: ["read:memos"] }))
      .rejects.toMatchObject({ code: "forbidden", status: 403 });
    await expect(call("open_table_row_memo", { memoId, recordId: second.recordId }, { ...auth, workspaceId: "ws_other" }))
      .rejects.toMatchObject({ code: "not_found", status: 404 });

    // Also works when shared table storage is activated.
    const migration = new SharedTableMigration(context.env.storage.db);
    let state = await migration.start();
    while (state.phase === "copying") state = await migration.advance();
    await migration.activate();
    const sharedOpened = await call("open_table_row_memo", { memoId, recordId: second.recordId });
    expect(sharedOpened.created).toBe(true);
    expect(sharedOpened.memo.title).toBe("Write docs");
    expect(sharedOpened.memo.rowPage).toEqual({ tableId: memoId, recordId: second.recordId });
    const sharedTableRead = await call("get_table_records", { memoId, recordId: second.recordId });
    expect(sharedTableRead.records[0].rowMemoId).toBe(sharedOpened.memo.id);
    const sharedReopened = await call("open_table_row_memo", { memoId, recordId: second.recordId });
    expect(sharedReopened.created).toBe(false);
    expect(sharedReopened.memo.id).toBe(sharedOpened.memo.id);
  });
});
