import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { callMcpTool } from "./index.ts";
import { createMemoRecord, getMemoDetail, getMemoDetailRow, updateMemoRecord } from "./memo-service.ts";
import { listMemos } from "./memo-list-service.ts";
import { duplicateMemoRecord } from "./memo-duplicate-service.ts";
import { restoreMemoRevision } from "./memo-revision-service.ts";
import {
  createDefaultDiagramDocument,
  createHtmlDocument,
  parseHtmlDocument,
  serializeDiagramDocument,
  serializeHtmlDocument,
} from "@edgeever/shared";

class SqliteD1PreparedStatement {
  constructor(db, sql, bindings = []) {
    this.db = db;
    this.sql = sql;
    this.bindings = bindings;
  }
  bind(...bindings) { return new SqliteD1PreparedStatement(this.db, this.sql, bindings); }
  async all() { return { results: this.db.query(this.sql).all(...this.bindings), success: true, meta: {} }; }
  async first(column) {
    const row = this.db.query(this.sql).get(...this.bindings);
    if (row?.content_markdown && this.db.afterMemoRead) {
      const edit = this.db.afterMemoRead;
      delete this.db.afterMemoRead;
      await edit();
    }
    return (column ? row?.[column] : row) ?? null;
  }
  async run() {
    const result = this.db.query(this.sql).run(...this.bindings);
    return { success: true, meta: { changes: result.changes } };
  }
}

class SqliteD1Database {
  constructor(db) { this.db = db; }
  prepare(sql) { return new SqliteD1PreparedStatement(this.db, sql); }
  async batch(statements) {
    return this.db.transaction(() => statements.map((statement) => {
      const result = this.db.query(statement.sql).run(...statement.bindings);
      return { success: true, meta: { changes: result.changes } };
    }))();
  }
}

const ALL_SCOPES = [
  "read:notebooks", "write:notebooks", "read:memos", "write:memos",
  "read:resources", "write:resources", "read:tags", "write:tags", "ai:generate",
];

const setup = (options = {}) => {
  const sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(migration, "utf8"));
  }
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)").run("ws_html", "HTML workspace");
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)").run("ws_other", "Other workspace");
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)").run("nb_html", "ws_html", "Pages");
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)").run("nb_prose", "ws_html", "Prose");
  const auth = {
    kind: "agent", actorType: "agent", actorId: "tok_html", username: "html-agent", displayName: null,
    scopes: options.scopes ?? ALL_SCOPES, workspaceId: "ws_html", role: "member",
    notebookAccess: options.notebookAccess ?? null, notebookAccessLevel: options.notebookAccessLevel ?? "read",
  };
  const context = {
    env: { storage: { db: new SqliteD1Database(sqlite), resources: {} } },
    get: (key) => key === "auth" ? auth : undefined,
  };
  return { sqlite, auth, context, call: (tool, args) => callMcpTool(context, auth, tool, args) };
};

describe("HTML note MCP flow and write guards", () => {
  for (const stage of ["after read", "before batch"]) {
    test(`rejects stale title-only edits without expectedRevision (${stage})`, async () => {
      const { call, context, sqlite } = setup();
      const { memo } = await call("create_html_note", { notebookId: "nb_html", title: "Original", html: "<p>A</p>" });
      const editSource = () => call("update_html_note", { memoId: memo.id, html: "<p>B</p>", expectedRevision: 0 });
      if (stage === "after read") {
        sqlite.afterMemoRead = editSource;
      } else {
        const db = context.env.storage.db;
        const batch = db.batch.bind(db);
        db.batch = async (statements) => {
          db.batch = batch;
          await editSource();
          return batch(statements);
        };
      }
      await expect(call("update_html_note", { memoId: memo.id, title: "Stale" }))
        .rejects.toMatchObject({ code: "revision_conflict", status: 409 });
      expect(await call("get_html_note", { memoId: memo.id }))
        .toMatchObject({ html: "<p>B</p>", memo: { title: "Original", revision: 1 } });
    });
  }

  test("creates, lists, searches, reads, and updates a real sandboxed HTML note", async () => {
    const { sqlite, auth, context, call } = setup();
    const html = [
      "<!doctype html>",
      "<html><head><style>.card{color:#16a06e}</style></head><body>",
      "<main class=\"card\"><h1>交互页面</h1><p>htmlsearchneedle 可检索正文 &amp; 摘要</p>",
      "<script>document.querySelector('.card').dataset.ready = 'yes' </script>",
      "</main></body></html>",
    ].join("\n");
    const created = await call("create_html_note", {
      notebookId: "nb_html", title: "交互页面", html, height: 860, tags: ["html", "演示"],
    });
    expect(created).toMatchObject({
      memo: { title: "交互页面", notebookId: "nb_html", revision: 0 },
      html, height: 860,
    });
    const stored = sqlite.query("SELECT c.content_markdown, c.content_json, c.content_text, m.excerpt FROM memo_contents c JOIN memos m ON m.id = c.memo_id WHERE c.memo_id = ?").get(created.memo.id);
    expect(stored.content_markdown).toMatch(/<!-- edgeever-html-v1:[A-Za-z0-9_-]+ -->/);
    expect(stored.content_markdown).not.toContain("<main class=");
    expect(stored.content_text).toContain("htmlsearchneedle");
    expect(stored.content_text).toContain("可检索正文 & 摘要");
    expect(stored.content_text).not.toContain("document.querySelector");
    expect(stored.content_text).not.toContain("color:#16a06e");
    expect(JSON.parse(stored.content_json)).toMatchObject({ type: "doc" });
    expect(sqlite.query("SELECT COUNT(*) AS count FROM resources").get().count).toBe(0);

    const read = await call("get_html_note", { memoId: created.memo.id });
    expect(read).toMatchObject({ html, height: 860, memo: { id: created.memo.id, title: "交互页面", revision: 0 } });
    const memoRead = await call("get_memo", { memoId: created.memo.id });
    expect(memoRead.memo.html).toBe(true);
    expect(memoRead.memo.contentMarkdown).toContain("<!-- edgeever-html-v1:");
    expect(memoRead.memo.contentText).toContain("htmlsearchneedle");

    const listed = await call("list_memos", {});
    expect(listed.memos).toHaveLength(1);
    expect(listed.memos[0]).toMatchObject({ id: created.memo.id, title: "交互页面", html: true, tags: ["html", "演示"] });
    expect(listed.memos[0].excerpt).toContain("htmlsearchneedle");
    const searched = await call("search_memos", { query: "htmlsearchneedle" });
    expect(searched.memos.map((memo) => memo.id)).toEqual([created.memo.id]);
    expect(searched.memos[0]).toMatchObject({ html: true, title: "交互页面" });

    const replacement = "<!doctype html><html><body><h1>已更新</h1><p>secondneedle</p><script>console.log(2)</script></body></html>";
    const updated = await call("update_html_note", {
      memoId: created.memo.id, expectedRevision: 0, html: replacement, title: "新标题", height: 1040,
    });
    expect(updated).toMatchObject({ html: replacement, height: 1040, memo: { title: "新标题", revision: 1 } });
    expect((await call("get_html_note", { memoId: created.memo.id })).html).toBe(replacement);
    const updatedRow = sqlite.query("SELECT content_markdown, content_text FROM memo_contents WHERE memo_id = ?").get(created.memo.id);
    expect(parseHtmlDocument(updatedRow.content_markdown)).toMatchObject({ html: replacement, height: 1040 });
    expect(updatedRow.content_text).toContain("secondneedle");
    expect(updatedRow.content_text).not.toContain("htmlsearchneedle");
    expect((await call("search_memos", { query: "secondneedle" })).memos[0].id).toBe(created.memo.id);
    expect((await call("search_memos", { query: "htmlsearchneedle" })).memos).toEqual([]);

    await expect(call("update_html_note", { memoId: created.memo.id, expectedRevision: 0, height: 900 }))
      .rejects.toMatchObject({ code: "revision_conflict" });
    expect((await call("get_html_note", { memoId: created.memo.id })).height).toBe(1040);
    await expect(callMcpTool(context, { ...auth, scopes: ["read:memos"] }, "create_html_note", {
      notebookId: "nb_html", title: "No write", html: "<p>x</p>",
    })).rejects.toMatchObject({ code: "forbidden" });
    await expect(callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "get_html_note", { memoId: created.memo.id }))
      .rejects.toMatchObject({ code: "not_found" });
  });

  test("validates create/update inputs without writing partial notes", async () => {
    const { sqlite, call } = setup();
    const count = () => sqlite.query("SELECT COUNT(*) AS count FROM memos").get().count;
    const before = count();
    await expect(call("create_html_note", { notebookId: "nb_html", title: "Empty", html: "  " })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(call("create_html_note", { notebookId: "nb_html", title: "Too tall", html: "<p>x</p>", height: 2401 })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(call("create_html_note", { notebookId: "nb_html", title: "Too low", html: "<p>x</p>", height: 10 })).rejects.toMatchObject({ code: "invalid_params" });
    expect(count()).toBe(before);
    const created = await call("create_html_note", { notebookId: "nb_html", title: "Valid", html: "<p>Keep me</p>" });
    await expect(call("update_html_note", { memoId: created.memo.id, html: " " })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(call("update_html_note", { memoId: created.memo.id, height: 10 })).rejects.toMatchObject({ code: "invalid_params" });
    await expect(call("update_html_note", { memoId: created.memo.id })).rejects.toMatchObject({ code: "invalid_params" });
    expect((await call("get_html_note", { memoId: created.memo.id })).html).toBe("<p>Keep me</p>");
    const prose = await call("create_memo", { notebookId: "nb_prose", title: "Prose", contentMarkdown: "ordinary" });
    await expect(call("get_html_note", { memoId: prose.memo.id })).rejects.toMatchObject({ code: "not_html" });
    await expect(call("update_html_note", { memoId: prose.memo.id, html: "<p>x</p>" })).rejects.toMatchObject({ code: "not_html" });
  });

  test("rejects generic Markdown replacement, invalid envelopes, and merges while preserving source", async () => {
    const { sqlite, call } = setup();
    const before = sqlite.query("SELECT COUNT(*) AS count FROM memos WHERE is_deleted = 0").get().count;
    const html = "<!doctype html><h1>Immutable source</h1><script>window.safe = true</script>";
    const created = await call("create_html_note", { notebookId: "nb_html", title: "Protected", html });
    const originalMarkdown = sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(created.memo.id).content_markdown;

    await expect(call("update_memo", { memoId: created.memo.id, contentMarkdown: "oops" }))
      .rejects.toMatchObject({ code: "html_update_required" });
    const metadata = await call("update_memo", { memoId: created.memo.id, title: "Metadata only", tags: ["kept"], isPinned: true });
    expect(metadata.memo).toMatchObject({ title: "Metadata only", tags: ["kept"], isPinned: true });
    expect(metadata.memo.contentMarkdown).toBe(originalMarkdown);
    expect(parseHtmlDocument(metadata.memo.contentMarkdown).html).toBe(html);

    const prose = await call("create_memo", { notebookId: "nb_prose", title: "Ordinary", contentMarkdown: "ordinary body" });
    await expect(call("update_memo", {
      memoId: prose.memo.id, contentMarkdown: "Readable\n\n<!-- edgeever-html-v1:not-json -->",
    })).rejects.toThrow("Invalid HTML source");
    expect((await call("get_memo", { memoId: prose.memo.id })).memo.contentMarkdown).toBe("ordinary body");

    await expect(call("merge_memos", { memoIds: [created.memo.id, prose.memo.id] }))
      .rejects.toMatchObject({ code: "html_merge_unsupported" });
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memos WHERE is_deleted = 0").get().count).toBe(before + 2);
    expect((await call("get_html_note", { memoId: created.memo.id })).html).toBe(html);
    expect((await call("get_memo", { memoId: prose.memo.id })).memo.contentMarkdown).toBe("ordinary body");
  });

  test("checks notebook grants for HTML note reads and writes", async () => {
    const admin = setup();
    const created = await admin.call("create_html_note", { notebookId: "nb_html", title: "Shared", html: "<p>Grant check</p>" });
    const readOnly = setup({
      notebookAccess: [{ notebookId: "nb_html", read: true, write: false }], notebookAccessLevel: "read",
    });
    // Point the restricted token at the same database and workspace fixture.
    readOnly.context.env.storage.db = admin.context.env.storage.db;
    const restrictedCall = (tool, args) => callMcpTool(readOnly.context, readOnly.auth, tool, args);
    await expect(restrictedCall("create_html_note", { notebookId: "nb_html", title: "Denied", html: "<p>x</p>" }))
      .rejects.toMatchObject({ code: "notebook_access_denied" });
    await expect(restrictedCall("update_html_note", { memoId: created.memo.id, html: "<p>Denied</p>" }))
      .rejects.toMatchObject({ code: "notebook_access_denied" });
    expect((await restrictedCall("get_html_note", { memoId: created.memo.id })).html).toBe("<p>Grant check</p>");
    const noGrant = setup({ notebookAccess: [], notebookAccessLevel: "read" });
    noGrant.context.env.storage.db = admin.context.env.storage.db;
    await expect(callMcpTool(noGrant.context, noGrant.auth, "get_html_note", { memoId: created.memo.id }))
      .rejects.toMatchObject({ code: "notebook_access_denied" });
  });

  test("blocks HTML injection via generic MCP/API writes, ignores whitespace variants, and rejects conflicting markers", async () => {
    const { sqlite, context, call } = setup();
    const db = context.env.storage.db;
    const actor = { actorType: "user", actorId: "usr_1" };
    const validMarkdown = serializeHtmlDocument(createHtmlDocument("<h1>Injected</h1>", 720));
    const encoded = validMarkdown.match(/<!-- edgeever-html-v1:([A-Za-z0-9_-]+) -->/)[1];

    // MCP create_memo and update_memo reject HTML markers.
    await expect(call("create_memo", {
      notebookId: "nb_prose", title: "Injected", contentMarkdown: validMarkdown,
    })).rejects.toMatchObject({ code: "html_update_required", status: 400 });
    await expect(call("create_memo", {
      notebookId: "nb_prose", title: "Malformed", contentMarkdown: "<!-- edgeever-html-v1:not-json -->",
    })).rejects.toMatchObject({ code: "invalid_html", status: 400 });

    const prose = await call("create_memo", { notebookId: "nb_prose", title: "Ordinary", contentMarkdown: "ordinary body" });
    await expect(call("update_memo", {
      memoId: prose.memo.id, contentMarkdown: validMarkdown,
    })).rejects.toMatchObject({ code: "html_update_required", status: 400 });
    await expect(call("update_memo", {
      memoId: prose.memo.id, contentMarkdown: "<!-- edgeever-html-v1:not-json -->",
    })).rejects.toMatchObject({ code: "invalid_html", status: 400 });

    // Generic updateMemoRecord also blocks converting an ordinary note to HTML unless restoring a revision.
    const converted = await updateMemoRecord(db, "ws_html", prose.memo.id, {
      contentMarkdown: validMarkdown,
    }, actor, "owner");
    expect(converted).toMatchObject({ error: "html_update_required", status: 409 });
    expect((await call("get_memo", { memoId: prose.memo.id })).memo.contentMarkdown).toBe("ordinary body");

    // Whitespace-variant markers stay ordinary across list/search/parse.
    const variant = await call("create_memo", {
      notebookId: "nb_prose", title: "Variant", contentMarkdown: `plain\n\n<!--edgeever-html-v1:${encoded}-->`,
    });
    expect(parseHtmlDocument(variant.memo.contentMarkdown)).toBeNull();
    const mcpList = await call("list_memos", {});
    expect(mcpList.memos.find((m) => m.id === variant.memo.id)?.html).toBe(false);
    const mainList = await listMemos(db, { workspaceId: "ws_html" });
    expect(mainList.memos.find((m) => m.id === variant.memo.id)?.html).toBe(false);

    // Conflicting special-note markers and duplicate HTML markers are rejected.
    const diagram = serializeDiagramDocument(createDefaultDiagramDocument("flowchart"));
    await expect(createMemoRecord(db, "ws_html", {
      notebookId: "nb_html", title: "Mixed", contentMarkdown: `${diagram}\n\n${validMarkdown}`,
    }, actor, "owner")).rejects.toMatchObject({ code: "conflicting_note_markers", status: 400 });
    await expect(createMemoRecord(db, "ws_html", {
      notebookId: "nb_html", title: "Duplicate", contentMarkdown: `${validMarkdown}\n\n${validMarkdown}`,
    }, actor, "owner")).rejects.toMatchObject({ code: "invalid_html", status: 400 });

    const created = await createMemoRecord(db, "ws_html", {
      notebookId: "nb_html", title: "Clean HTML", contentMarkdown: validMarkdown,
    }, actor, "owner");
    const mixedUpdate = await updateMemoRecord(db, "ws_html", created.id, {
      contentMarkdown: `${diagram}\n\n${validMarkdown}`,
    }, actor, "owner");
    expect(mixedUpdate).toMatchObject({ error: "conflicting_note_markers", status: 400 });
    expect(sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(created.id).content_markdown).toBe(validMarkdown);

    // Unclosed HTML marker is rejected on write.
    await expect(createMemoRecord(db, "ws_html", {
      notebookId: "nb_html", title: "Unclosed", contentMarkdown: `text\n\n<!-- edgeever-html-v1:${encoded}`,
    }, actor, "owner")).rejects.toMatchObject({ code: "invalid_html", status: 400 });
  });

  test("canonically serializes HTML writes and recomputes forged contentJson/fallback projections", async () => {
    const { sqlite, context } = setup();
    const db = context.env.storage.db;
    const actor = { actorType: "user", actorId: "usr_1" };
    const doc = createHtmlDocument("<h1>Real heading</h1><p>realneedle</p>", 800);
    const canonical = serializeHtmlDocument(doc);
    const marker = canonical.match(/<!-- edgeever-html-v1:[A-Za-z0-9_-]+ -->/)[0];
    const forgedJson = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "fakenote" }] }] };

    const created = await createMemoRecord(db, "ws_html", {
      notebookId: "nb_html",
      title: "Canonical",
      contentMarkdown: `Spoofed fallback\n\n${marker}`,
      contentJson: forgedJson,
    }, actor, "owner");
    const row = sqlite.query("SELECT c.content_markdown, c.content_json, c.content_text, m.excerpt FROM memo_contents c JOIN memos m ON m.id = c.memo_id WHERE c.memo_id = ?").get(created.id);
    expect(row.content_markdown).toBe(canonical);
    expect(row.content_text).toContain("realneedle");
    expect(row.content_text).not.toContain("fakenote");
    expect(row.content_json).not.toContain("fakenote");
    expect(row.excerpt).toContain("Real heading");

    const nextDoc = createHtmlDocument("<p>updatedneedle</p>", 640);
    const nextCanonical = serializeHtmlDocument(nextDoc);
    const nextMarker = nextCanonical.match(/<!-- edgeever-html-v1:[A-Za-z0-9_-]+ -->/)[0];
    const updated = await updateMemoRecord(db, "ws_html", created.id, {
      contentMarkdown: `Another spoof\n\n${nextMarker}`,
      contentJson: forgedJson,
      allowDestructiveOverwrite: true,
    }, actor, "owner");
    expect("memo" in updated).toBe(true);
    const updatedRow = sqlite.query("SELECT content_markdown, content_json, content_text FROM memo_contents WHERE memo_id = ?").get(created.id);
    expect(updatedRow.content_markdown).toBe(nextCanonical);
    expect(updatedRow.content_text).toContain("updatedneedle");
    expect(updatedRow.content_text).not.toContain("fakenote");
    expect(updatedRow.content_json).not.toContain("fakenote");
  });

  test("enforces UTF-8 row size limit for HTML notes with 413 payload_too_large", async () => {
    const { context } = setup();
    const db = context.env.storage.db;
    const actor = { actorType: "user", actorId: "usr_1" };
    // 5,000 bullet lines expand TipTap JSON to ~460 KB via bulletList/listItem
    // nodes while the multi-byte script payload keeps the encoded envelope under
    // 1,500,000 bytes, pushing content_markdown + content_json + content_text
    // over 1,900,000 UTF-8 bytes.
    const manyLines = "<p>- a</p>".repeat(5_000);
    const padding = "😀".repeat(260_000);
    const hugeHtml = `${manyLines}<script>${padding}</script>`;
    const validEnvelope = serializeHtmlDocument(createHtmlDocument(hugeHtml, 720));

    await expect(createMemoRecord(db, "ws_html", {
      notebookId: "nb_html", title: "Too big", contentMarkdown: validEnvelope,
    }, actor, "owner")).rejects.toMatchObject({ code: "payload_too_large", status: 413 });

    const created = await createMemoRecord(db, "ws_html", {
      notebookId: "nb_html", title: "Small", contentMarkdown: serializeHtmlDocument(createHtmlDocument("<p>ok</p>")),
    }, actor, "owner");
    const updateRes = await updateMemoRecord(db, "ws_html", created.id, {
      contentMarkdown: validEnvelope,
      allowDestructiveOverwrite: true,
    }, actor, "owner");
    expect(updateRes).toMatchObject({ error: "payload_too_large", status: 413 });
  });

  test("allows update_html_note to shrink plain text with a title change without weakening ordinary note guard", async () => {
    const { context, call } = setup();
    const db = context.env.storage.db;
    const actor = { actorType: "user", actorId: "usr_1" };
    const longText = "Long readable paragraph content. ".repeat(15);
    const created = await call("create_html_note", {
      notebookId: "nb_html", title: "Text heavy", html: `<p>${longText}</p>`,
    });
    const replaced = await call("update_html_note", {
      memoId: created.memo.id,
      expectedRevision: created.memo.revision,
      title: "Canvas view",
      html: "<canvas id='c'></canvas>",
    });
    expect(replaced.html).toBe("<canvas id='c'></canvas>");

    const prose = await call("create_memo", {
      notebookId: "nb_prose", title: "Long prose", contentMarkdown: longText,
    });
    const blocked = await updateMemoRecord(db, "ws_html", prose.memo.id, {
      title: "Short prose",
      contentMarkdown: "tiny",
    }, actor, "owner");
    expect(blocked).toMatchObject({ error: "suspicious_memo_overwrite" });
  });

  test("enforces read/write scopes, workspace isolation, and revision argument validation", async () => {
    const { context, auth, call, sqlite } = setup();
    const created = await call("create_html_note", { notebookId: "nb_html", title: "Scoped", html: "<h1>范围</h1>" });
    const id = created.memo.id;
    const readOnlyAuth = { ...auth, scopes: ["read:memos"] };
    const writeOnlyAuth = { ...auth, scopes: ["write:memos"] };
    await expect(callMcpTool(context, readOnlyAuth, "update_html_note", { memoId: id, html: "<p>no</p>" }))
      .rejects.toMatchObject({ code: "forbidden" });
    expect(await callMcpTool(context, readOnlyAuth, "get_html_note", { memoId: id }))
      .toMatchObject({ html: "<h1>范围</h1>", height: 720, memo: { revision: 0 } });
    const writeCreated = await callMcpTool(context, writeOnlyAuth, "create_html_note", {
      notebookId: "nb_prose", title: "Write only", html: "<p>写</p>", height: 240,
    });
    expect(writeCreated).toMatchObject({ html: "<p>写</p>", height: 240, memo: { title: "Write only", revision: 0 } });
    await expect(callMcpTool(context, writeOnlyAuth, "get_html_note", { memoId: id }))
      .rejects.toMatchObject({ code: "forbidden" });
    const titled = await callMcpTool(context, writeOnlyAuth, "update_html_note", {
      memoId: id, title: "Renamed", expectedRevision: 0,
    });
    expect(titled).toMatchObject({ html: "<h1>范围</h1>", height: 720, memo: { title: "Renamed", revision: 1 } });
    expect((await callMcpTool(context, readOnlyAuth, "get_html_note", { memoId: id })).memo.title).toBe("Renamed");
    await expect(callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "update_html_note", {
      memoId: id, html: "<p>hack</p>",
    })).rejects.toMatchObject({ code: "not_found" });
    expect((await callMcpTool(context, { ...auth, workspaceId: "ws_other" }, "list_memos", {})).memos).toEqual([]);
    expect((await call("get_html_note", { memoId: id })).html).toBe("<h1>范围</h1>");
    for (const expectedRevision of [-1, 1.5, "0"]) {
      await expect(call("update_html_note", { memoId: id, html: "<p>bad revision</p>", expectedRevision }))
        .rejects.toMatchObject({ code: "invalid_params" });
    }
    expect((await call("get_html_note", { memoId: id })).memo.revision).toBe(1);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memo_contents WHERE content_markdown LIKE ?").get("%bad revision%").count).toBe(0);
  });

  test("rejects malformed HTML envelopes on create and generic updates without persisting them", async () => {
    const { sqlite, call } = setup();
    const before = {
      memos: sqlite.query("SELECT COUNT(*) AS count FROM memos").get().count,
      contents: sqlite.query("SELECT COUNT(*) AS count FROM memo_contents").get().count,
    };
    await expect(call("create_memo", {
      notebookId: "nb_prose", title: "Bad", contentMarkdown: "Readable\n\n<!-- edgeever-html-v1:not-json -->",
    })).rejects.toMatchObject({ code: "invalid_html" });
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memos").get().count).toBe(before.memos);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memo_contents").get().count).toBe(before.contents);

    const html = "<!DOCTYPE HTML><html><body><h1>原标题 \"引号\" --></h1><script>const secret = 'keep-out';</script></body></html>";
    const created = await call("create_html_note", { notebookId: "nb_html", title: "Protected", html, height: 760 });
    const stored = sqlite.query("SELECT content_markdown, content_text, content_json FROM memo_contents WHERE memo_id = ?").get(created.memo.id);
    expect(stored.content_text).toContain("原标题");
    expect(stored.content_text).not.toContain("keep-out");
    expect(stored.content_text).not.toContain("edgeever-html-v1");
    expect(stored.content_markdown.match(/<!-- edgeever-html-v1:/g)).toHaveLength(1);
    expect(stored.content_markdown).not.toContain("keep-out");
    expect(stored.content_json).not.toContain("keep-out");

    const prose = await call("create_memo", { notebookId: "nb_prose", title: "Prose", contentMarkdown: "ordinary body" });
    const replacement = serializeHtmlDocument(createHtmlDocument("<p>replacement</p>", 800));
    await expect(call("update_memo", { memoId: created.memo.id, contentMarkdown: replacement }))
      .rejects.toMatchObject({ code: "html_update_required" });
    await expect(call("update_memo", {
      memoId: prose.memo.id, contentMarkdown: "looks edited\n\n<!-- edgeever-html-v1:broken -->",
    })).rejects.toThrow("Invalid HTML source");
    expect(sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(prose.memo.id).content_markdown).toBe("ordinary body");

    const beforeMerge = sqlite.query("SELECT COUNT(*) AS count FROM memos WHERE is_deleted = 0").get().count;
    for (const memoIds of [[created.memo.id, prose.memo.id], [prose.memo.id, created.memo.id]]) {
      await expect(call("merge_memos", { memoIds })).rejects.toMatchObject({ code: "html_merge_unsupported" });
    }
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memos WHERE is_deleted = 0").get().count).toBe(beforeMerge);
    expect(sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(created.memo.id).content_markdown).toBe(stored.content_markdown);
    expect(parseHtmlDocument((await call("get_memo", { memoId: created.memo.id })).memo.contentMarkdown)).toEqual({
      schemaVersion: 1, html, height: 760,
    });
  });

  test("preserves exact HTML source through move, trash/restore, duplicate, and revision restore", async () => {
    const { sqlite, context, call } = setup();
    const html = "<!DOCTYPE html><html><body><!-- edgeever-html-v1:fake in source --><h1>Keep exact</h1><script>window.x = 1</script></body></html>";
    const created = await call("create_html_note", { notebookId: "nb_html", title: "Keep", html, height: 880 });
    const id = created.memo.id;
    const stored = sqlite.query("SELECT content_markdown, content_text FROM memo_contents WHERE memo_id = ?").get(id);

    expect((await call("move_memos", { notebookId: "nb_prose", memoIds: [id] })).ok).toBe(true);
    expect(await call("get_html_note", { memoId: id })).toMatchObject({
      html, height: 880, memo: { notebookId: "nb_prose" },
    });
    expect(sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(id).content_markdown).toBe(stored.content_markdown);

    expect((await call("trash_memos", { memoIds: [id] })).ok).toBe(true);
    await expect(call("get_html_note", { memoId: id })).rejects.toMatchObject({ code: "not_found" });
    expect((await call("restore_memos", { memoIds: [id] })).ok).toBe(true);
    const restored = await call("get_html_note", { memoId: id });
    expect(restored).toMatchObject({ html, height: 880, memo: { id, notebookId: "nb_prose" } });
    expect((await call("list_memos", {})).memos.find((memo) => memo.id === id)).toMatchObject({
      html: true, title: "Keep", notebookId: "nb_prose",
    });

    const copy = await duplicateMemoRecord(context, id, { title: "Keep copy" }, { actorType: "agent", actorId: "tok_html" }, "html-agent");
    expect(copy.id).not.toBe(id);
    expect(copy.title).toBe("Keep copy");
    expect(copy.contentMarkdown).toBe(stored.content_markdown);
    expect(parseHtmlDocument(copy.contentMarkdown)).toEqual({ schemaVersion: 1, html, height: 880 });
    expect(await call("get_html_note", { memoId: copy.id })).toMatchObject({
      html, height: 880, memo: { title: "Keep copy" },
    });
    expect(sqlite.query("SELECT COUNT(*) AS count FROM resources WHERE memo_id IN (?, ?)").get(id, copy.id).count).toBe(0);

    await call("update_html_note", { memoId: id, expectedRevision: restored.memo.revision, html: "<p>v1</p>", height: 900 });
    const afterFirstUpdate = await call("get_html_note", { memoId: id });
    await call("update_html_note", { memoId: id, expectedRevision: afterFirstUpdate.memo.revision, html: "<p>v2</p>", height: 920 });
    const snapshot = sqlite.query("SELECT id, revision FROM memo_revisions WHERE memo_id = ? ORDER BY revision ASC LIMIT 1").get(id);
    expect(snapshot).toBeTruthy();
    expect(snapshot.revision).toBe(restored.memo.revision);
    const restoredRevision = await restoreMemoRevision(
      context.env.storage.db, "ws_html", id, snapshot.id,
      { actorType: "agent", actorId: "tok_html" }, "html-agent",
      { getMemoDetail, getMemoDetailRow },
    );
    expect(parseHtmlDocument(restoredRevision.contentMarkdown)).toEqual({ schemaVersion: 1, html, height: 880 });
    expect((await call("get_html_note", { memoId: id })).html).toBe(html);
  });

  test("normalizes preview heights and keeps exact source across metadata-only updates", async () => {
    const { sqlite, call } = setup();
    const html = "<!doctype HTML><HTML><BODY><P>大小写 &amp; 实体</P><SCRIPT>const secretWord = 'do-not-index';</SCRIPT></BODY></HTML>";
    const created = await call("create_html_note", { notebookId: "nb_html", title: "Heights", html });
    expect(created).toMatchObject({ html, height: 720, memo: { revision: 0 } });
    const id = created.memo.id;
    const row = sqlite.query("SELECT content_text, content_json FROM memo_contents WHERE memo_id = ?").get(id);
    expect(row.content_text).toContain("大小写 & 实体");
    expect(row.content_text).not.toContain("do-not-index");
    expect(row.content_json).not.toContain("do-not-index");

    expect(await call("update_html_note", { memoId: id, title: "仅标题", expectedRevision: 0 })).toMatchObject({
      html, height: 720, memo: { title: "仅标题", revision: 1 },
    });
    expect(await call("update_html_note", { memoId: id, height: 240, expectedRevision: 1 })).toMatchObject({
      html, height: 240, memo: { revision: 2 },
    });
    expect(await call("update_html_note", { memoId: id, height: 2400, expectedRevision: 2 })).toMatchObject({
      html, height: 2400, memo: { revision: 3 },
    });
    const beforeRejected = sqlite.query("SELECT COUNT(*) AS count FROM memos").get().count;
    for (const height of [239, 2401, 240.5]) {
      await expect(call("update_html_note", { memoId: id, height, expectedRevision: 3 }))
        .rejects.toMatchObject({ code: "invalid_params" });
    }
    await expect(call("create_html_note", { notebookId: "nb_html", title: "Bad height", html: "<p>x</p>", height: 720.5 }))
      .rejects.toMatchObject({ code: "invalid_params" });
    await expect(call("create_html_note", { notebookId: "nb_html", title: "x".repeat(161), html: "<p>x</p>" }))
      .rejects.toMatchObject({ code: "invalid_params" });
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memos").get().count).toBe(beforeRejected);
    expect(await call("get_html_note", { memoId: id })).toMatchObject({
      html, height: 2400, memo: { title: "仅标题", revision: 3 },
    });
    expect(sqlite.query("SELECT content_json, content_text FROM memo_contents WHERE memo_id = ?").get(id).content_json).not.toContain("do-not-index");
  });
});
