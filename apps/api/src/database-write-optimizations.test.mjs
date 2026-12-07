import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { createPosterDocument, serializePosterDocument, parsePosterDocument, markdownToDoc, addTableField, createDefaultTableDocument, serializeTableDocument, updateTableCell, addTableToBase, createTableBaseDocument, serializeTableBaseDocument, parseTableBaseDocument } from "@edgeever/shared";
import {
  acquireMaintenanceLease,
  createMemoEditSession,
  fetchEdgeEverApp,
  mergeMemosRecord,
  updateMemoRecord,
} from "./index.ts";
import { SharedTableMigration } from "./table-storage-migration.ts";

const executionContext = {
  passThroughOnException() {},
  waitUntil() {},
};

const sha256 = async (value) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

class SqlitePreparedStatement {
  constructor(sqlite, sql, bindings = []) {
    this.sqlite = sqlite;
    this.sql = sql;
    this.bindings = bindings;
  }

  bind(...bindings) {
    return new SqlitePreparedStatement(this.sqlite, this.sql, bindings);
  }

  async all() {
    return { results: this.sqlite.query(this.sql).all(...this.bindings) };
  }

  async first() {
    return this.sqlite.query(this.sql).get(...this.bindings) ?? null;
  }

  async run() {
    this.sqlite.query(this.sql).run(...this.bindings);
    return { success: true, meta: {} };
  }
}

class SqliteD1Database {
  constructor(sqlite) {
    this.sqlite = sqlite;
  }

  prepare(sql) {
    return new SqlitePreparedStatement(this.sqlite, sql);
  }

  async batch(statements) {
    const results = [];
    this.sqlite.transaction(() => {
      for (const statement of statements) {
        results.push(this.sqlite.query(statement.sql).run(...statement.bindings));
      }
    })();
    return results;
  }
}

const createDatabase = () => {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const path of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(path, "utf8"));
  }
  return { database: new SqliteD1Database(sqlite), sqlite };
};

const getSeedMemo = (sqlite) => sqlite.query(
  `SELECT m.id, m.workspace_id, m.title, m.tags_json, m.notebook_id, m.is_pinned,
          c.revision, c.content_hash
   FROM memos m
   INNER JOIN memo_contents c ON c.memo_id = m.id
   WHERE m.is_deleted = 0
   ORDER BY m.id
   LIMIT 1`,
).get();

describe("database write optimizations", () => {
  test("returns the completed merge when the same source set is retried", async () => {
    const { database, sqlite } = createDatabase();
    const first = getSeedMemo(sqlite);
    const secondId = "memo_merge_retry_source";
    sqlite.query(
      `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json, created_by, updated_by)
       VALUES (?, ?, ?, 'Retry source', 'retry body', '[]', 'user', 'user')`,
    ).run(secondId, first.workspace_id, first.notebook_id);
    sqlite.query(
      `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash)
       VALUES (?, '{"type":"doc","content":[]}', 'retry body', 'retry body', 'retry-hash')`,
    ).run(secondId);

    const input = { memoIds: [first.id, secondId], title: "Idempotent merge" };
    const actor = { actorType: "user", actorId: "user_owner" };
    const completed = await mergeMemosRecord(database, first.workspace_id, input, actor, "owner");
    const retried = await mergeMemosRecord(database, first.workspace_id, input, actor, "owner");

    expect(retried.id).toBe(completed.id);
    expect(retried.sourceMemoIds).toEqual(input.memoIds);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memos WHERE is_deleted = 0 AND title = 'Idempotent merge'").get().count).toBe(1);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM audit_events WHERE action = 'memo.merge' AND entity_id = ?").get(completed.id).count).toBe(1);
    sqlite.close();
  });

  test("persists a photo gallery and keeps it intact when merging with prose", async () => {
    const { database, sqlite } = createDatabase();
    try {
      const seed = getSeedMemo(sqlite);
      const actor = { actorType: "user", actorId: "user_owner" };
      const addMemo = (id, markdown) => {
        sqlite.query(
          `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json, created_by, updated_by)
           VALUES (?, ?, ?, ?, '', '[]', 'user', 'user')`,
        ).run(id, seed.workspace_id, seed.notebook_id, id);
        sqlite.query(
          `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash)
           VALUES (?, ?, ?, '', ?)`,
        ).run(id, JSON.stringify(markdownToDoc(markdown)), markdown, id);
      };
      addMemo("memo_photo_a", "![A](/api/v1/resources/res_a/blob)");
      addMemo("memo_photo_b", "![B](/api/v1/resources/res_b/blob)");
      addMemo("memo_photo_text", "Before\n\n![C](/api/v1/resources/res_c/blob)\n\nAfter");

      const galleryMemo = await mergeMemosRecord(database, seed.workspace_id, { memoIds: ["memo_photo_b", "memo_photo_a"] }, actor, "owner");
      expect(galleryMemo.contentJson.content.map((node) => node.type)).toEqual(["edgeeverImageGallery"]);
      expect(galleryMemo.contentJson.content[0].content.map((node) => node.attrs.alt)).toEqual(["B", "A"]);
      expect(galleryMemo.contentMarkdown).not.toContain("edgeever:merge-divider");

      const mixed = await mergeMemosRecord(database, seed.workspace_id, { memoIds: [galleryMemo.id, "memo_photo_text"] }, actor, "owner");
      expect(mixed.contentJson.content.map((node) => node.type)).toEqual([
        "edgeeverImageGallery", "edgeeverMergeDivider", "paragraph", "image", "paragraph",
      ]);
      expect(mixed.contentJson.content[2].content[0].text).toBe("Before");
      expect(mixed.contentJson.content[4].content[0].text).toBe("After");
    } finally {
      sqlite.close();
    }
  });

  test("reuses a matching live edit session without another insert", async () => {
    const { database, sqlite } = createDatabase();
    const memo = getSeedMemo(sqlite);
    const auth = {
      kind: "user",
      actorType: "user",
      actorId: "user_owner",
      username: "owner",
      displayName: "Owner",
      scopes: [],
      workspaceId: memo.workspace_id,
      role: "owner",
    };
    const context = {
      env: { storage: { db: database, resources: {} } },
      get: (name) => name === "auth" ? auth : undefined,
    };

    const first = await createMemoEditSession(context, memo.id);
    const countAfterFirst = sqlite.query("SELECT COUNT(*) AS count FROM memo_edit_sessions").get().count;
    const second = await createMemoEditSession(context, memo.id);

    expect(second).toEqual(first);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memo_edit_sessions").get().count).toBe(countAfterFirst);
    sqlite.close();
  });

  test("persists literal tilde ranges through Markdown and JSON updates (#698)", async () => {
    const { database, sqlite } = createDatabase();
    try {
      const memo = getSeedMemo(sqlite);
      const actor = { actorType: "user", actorId: "user_owner" };
      const source = "成本 1~2~3 元，10~20, 30~40";
      const first = await updateMemoRecord(database, memo.workspace_id, memo.id,
        { contentMarkdown: source }, actor, "owner");
      expect(first.memo.contentJson.content[0].content).toEqual([{ type: "text", text: source }]);
      const second = await updateMemoRecord(database, memo.workspace_id, memo.id,
        { contentJson: first.memo.contentJson }, actor, "owner");
      const stored = sqlite.query("SELECT content_json, content_markdown FROM memo_contents WHERE memo_id = ?").get(memo.id);
      expect(JSON.parse(stored.content_json)).toEqual(first.memo.contentJson);
      expect(markdownToDoc(stored.content_markdown)).toEqual(first.memo.contentJson);
      expect(second.memo.contentJson).toEqual(first.memo.contentJson);
    } finally {
      sqlite.close();
    }
  });

  test("returns an unchanged memo without revision, audit, or search writes", async () => {
    const { database, sqlite } = createDatabase();
    const memo = getSeedMemo(sqlite);
    const auditCount = sqlite.query("SELECT COUNT(*) AS count FROM audit_events").get().count;
    const searchRow = sqlite.query(
      "SELECT id, title, content_text, tags FROM memo_search_documents WHERE memo_id = ?",
    ).get(memo.id);

    const result = await updateMemoRecord(
      database,
      memo.workspace_id,
      memo.id,
      { title: memo.title },
      { actorType: "user", actorId: "user_owner" },
      "owner",
    );

    expect(result.memo.revision).toBe(memo.revision);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM audit_events").get().count).toBe(auditCount);
    expect(sqlite.query(
      "SELECT id, title, content_text, tags FROM memo_search_documents WHERE memo_id = ?",
    ).get(memo.id)).toEqual(searchRow);
    sqlite.close();
  });

  test("keeps a structured table intact and retires an attachment removed from it", async () => {
    const { database, sqlite } = createDatabase();
    const memo = getSeedMemo(sqlite);
    let document = addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" });
    document = updateTableCell(document, "rec_sample", "fld_files", [{
      resourceId: "res_table_file",
      filename: "brief.pdf",
      mimeType: "application/pdf",
      byteSize: 12,
    }]);
    sqlite.query(
      `INSERT INTO resources (id, memo_id, object_key, kind, mime_type, filename, byte_size)
       VALUES ('res_table_file', ?, 'workspaces/test/brief.pdf', 'attachment', 'application/pdf', 'brief.pdf', 12)`,
    ).run(memo.id);
    const actor = { actorType: "user", actorId: "user_owner" };
    const saved = await updateMemoRecord(
      database,
      memo.workspace_id,
      memo.id,
      { contentMarkdown: serializeTableDocument(document) },
      actor,
      "owner",
    );
    expect(saved.memo.contentMarkdown).toContain("edgeever-table-v1");

    const replaced = await updateMemoRecord(
      database,
      memo.workspace_id,
      memo.id,
      { contentMarkdown: "普通笔记" },
      actor,
      "owner",
    );
    expect(replaced.error).toBe("table_update_required");
    expect(sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(memo.id).content_markdown).toContain("edgeever-table-v1");

    const removed = await updateMemoRecord(
      database,
      memo.workspace_id,
      memo.id,
      { contentMarkdown: serializeTableDocument(updateTableCell(document, "rec_sample", "fld_files", [])) },
      actor,
      "owner",
    );
    expect(removed.releasedResources?.map((resource) => resource.id)).toEqual(["res_table_file"]);
    expect(sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_table_file'").get().is_deleted).toBe(1);
    sqlite.close();
  });

  test("keeps a structured base intact when a legacy client saves only the markdown fallback", async () => {
    const { database, sqlite } = createDatabase();
    const memo = getSeedMemo(sqlite);
    const actor = { actorType: "user", actorId: "user_owner" };
    const document = updateTableCell(
      addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" }),
      "rec_sample",
      "fld_files",
      [{ resourceId: "res_base_file", filename: "plan.pdf", mimeType: "application/pdf", byteSize: 9 }],
    );
    let base = createTableBaseDocument({ tables: [{ id: "tbl_first", name: "任务", document }] });
    base = addTableToBase(base, { id: "tbl_second", name: "素材", document: createDefaultTableDocument() });
    sqlite.query(
      `INSERT INTO resources (id, memo_id, object_key, kind, mime_type, filename, byte_size)
       VALUES ('res_base_file', ?, 'workspaces/test/plan.pdf', 'attachment', 'application/pdf', 'plan.pdf', 9)`,
    ).run(memo.id);

    const markdown = serializeTableBaseDocument(base);
    const saved = await updateMemoRecord(database, memo.workspace_id, memo.id, { contentMarkdown: markdown }, actor, "owner");
    expect(saved.memo.contentMarkdown).toContain("edgeever-base-v1");

    const legacy = await updateMemoRecord(
      database,
      memo.workspace_id,
      memo.id,
      { contentMarkdown: "普通笔记" },
      actor,
      "owner",
    );
    expect(legacy.error).toBe("table_base_update_required");
    expect(legacy.status).toBe(409);
    // Base bodies live in shared storage now, so the note keeps no markdown copy.
    expect(sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(memo.id).content_markdown).toContain("edgeever-base-v1");
    const storedBase = parseTableBaseDocument(saved.memo.contentMarkdown);
    expect(storedBase.tables).toHaveLength(2);
    expect(sqlite.query("SELECT table_id FROM ee_table_heads WHERE memo_id = ? AND table_id NOT LIKE 'base:%' ORDER BY table_id").all(memo.id).map((row) => row.table_id))
      .toEqual(storedBase.tables.map((table) => table.id).sort());

    const invalid = await updateMemoRecord(
      database,
      memo.workspace_id,
      memo.id,
      { contentMarkdown: "<!-- edgeever-base-v1:broken -->\n\n正文" },
      actor,
      "owner",
    );
    expect(invalid.error).toBe("invalid_table_base");
    expect(invalid.status).toBe(400);

    const withoutTable = await updateMemoRecord(
      database,
      memo.workspace_id,
      memo.id,
      { contentMarkdown: serializeTableBaseDocument({ ...base, tables: base.tables.slice(1), activeTableId: "tbl_second" }) },
      actor,
      "owner",
    );
    expect(withoutTable.memo.contentMarkdown).toContain("edgeever-base-v1");
    expect(withoutTable.memo.contentMarkdown).not.toContain("res_base_file");
    sqlite.close();
  });

  test("rejects a base whose nested table cannot be parsed before releasing attachments", async () => {
    const { database, sqlite } = createDatabase();
    const memo = getSeedMemo(sqlite);
    const actor = { actorType: "user", actorId: "user_owner" };
    const document = updateTableCell(
      addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" }),
      "rec_sample",
      "fld_files",
      [{ resourceId: "res_kept_file", filename: "plan.pdf", mimeType: "application/pdf", byteSize: 9 }],
    );
    const base = createTableBaseDocument({ tables: [{ id: "tbl_first", name: "任务", document }] });
    sqlite.query(
      `INSERT INTO resources (id, memo_id, object_key, kind, mime_type, filename, byte_size)
       VALUES ('res_kept_file', ?, 'workspaces/test/plan.pdf', 'attachment', 'application/pdf', 'plan.pdf', 9)`,
    ).run(memo.id);
    const markdown = serializeTableBaseDocument(base);
    await updateMemoRecord(database, memo.workspace_id, memo.id, { contentMarkdown: markdown }, actor, "owner");

    // A base envelope is well formed, but the nested table body no longer parses. Saving it
    // would make the attachment comparison see a table without attachments and release
    // res_kept_file, so the write has to fail before that comparison.
    const corrupt = serializeTableBaseDocument({
      schemaVersion: 4,
      tables: [{ id: "tbl_first", name: "任务", content: "<!-- edgeever-table-v1:broken -->" }],
      activeTableId: "tbl_first",
    });

    const rejected = await updateMemoRecord(
      database,
      memo.workspace_id,
      memo.id,
      { contentMarkdown: corrupt },
      actor,
      "owner",
    );
    expect(rejected.error).toBe("invalid_table_base");
    expect(rejected.status).toBe(400);
    expect(sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(memo.id).content_markdown).toContain("edgeever-base-v1");
    expect(sqlite.query("SELECT count(*) AS count FROM ee_table_heads WHERE memo_id = ? AND table_id NOT LIKE 'base:%'").get(memo.id).count).toBe(1);
    expect(sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_kept_file'").get().is_deleted).toBe(0);
    sqlite.close();
  });

  test("protects new poster source from legacy contentJson edits and stale revisions", async () => {
    const { database, sqlite } = createDatabase();
    const memo = getSeedMemo(sqlite), actor = { actorType: "user", actorId: "user_owner" };
    const first = await updateMemoRecord(database, memo.workspace_id, memo.id, { contentMarkdown: serializePosterDocument(createPosterDocument("Poster")) }, actor, "owner");
    expect(parsePosterDocument(first.memo.contentMarkdown)).not.toBeNull();
    const legacy = await updateMemoRecord(database, memo.workspace_id, memo.id, { contentJson: markdownToDoc("legacy editor changed preview") }, actor, "owner");
    expect(legacy.error).toBe("poster_update_required");
    const next = await updateMemoRecord(database, memo.workspace_id, memo.id, { expectedRevision: first.memo.revision, expectedContentHash: first.memo.contentHash, contentMarkdown: serializePosterDocument(createPosterDocument("New design")) }, actor, "owner");
    expect(parsePosterDocument(next.memo.contentMarkdown).elements[1].text).toBe("New design");
    const stale = await updateMemoRecord(database, memo.workspace_id, memo.id, { expectedRevision: first.memo.revision, expectedContentHash: first.memo.contentHash, contentMarkdown: first.memo.contentMarkdown }, actor, "owner");
    expect(stale.error).toBeTruthy();
    expect(parsePosterDocument(sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(memo.id).content_markdown).elements[1].text).toBe("New design");
    sqlite.close();
  });

  test("allows only one live maintenance lease owner", async () => {
    const { database, sqlite } = createDatabase();
    const first = await acquireMaintenanceLease(database, "demo-reset-test", 60_000);
    const second = await acquireMaintenanceLease(database, "demo-reset-test", 60_000);

    expect(first).toStartWith("lease_");
    expect(second).toBeNull();

    sqlite.query(
      "UPDATE maintenance_leases SET expires_at = '2000-01-01T00:00:00.000Z' WHERE name = 'demo-reset-test'",
    ).run();
    expect(await acquireMaintenanceLease(database, "demo-reset-test", 60_000)).toStartWith("lease_");
    sqlite.close();
  });

  test("does not report a demo reset as successful when another reset owns the lease", async () => {
    const { database, sqlite } = createDatabase();
    expect(await acquireMaintenanceLease(database, "demo-reset", 60_000)).toStartWith("lease_");

    const response = await fetchEdgeEverApp(
      new Request("https://notes.example.com/api/v1/demo/reset", { method: "POST" }),
      {
        storage: { db: database, resources: {} },
        EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
        EDGE_EVER_DEMO_MODE: "true",
      },
      executionContext,
    );

    expect(response.status).toBe(409);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await response.json()).toMatchObject({
      error: { code: "demo_reset_in_progress" },
    });
    sqlite.close();
  });

  test("does not rewrite current demo seed data while listing notebooks", async () => {
    const { database, sqlite } = createDatabase();
    const resources = {
      put: async () => {},
    };
    const request = () => fetchEdgeEverApp(
      new Request("https://notes.example.com/api/v1/notebooks"),
      {
        storage: { db: database, resources },
        EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
        EDGE_EVER_DEMO_MODE: "true",
      },
      executionContext,
    );

    expect((await request()).status).toBe(200);
    expect(sqlite.query(
      "SELECT COUNT(*) AS count FROM memos WHERE id IN ('memo_demo_overview', 'memo_demo_overview_en')",
    ).get().count).toBe(2);

    const changesAfterSeed = sqlite.query("SELECT total_changes() AS count").get().count;
    expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(200);
    expect(sqlite.query("SELECT total_changes() AS count").get().count).toBe(changesAfterSeed);

    sqlite.query("UPDATE memos SET title = 'Changed demo title' WHERE id = 'memo_demo_overview'").run();
    const changesBeforeRepair = sqlite.query("SELECT total_changes() AS count").get().count;
    expect((await request()).status).toBe(200);
    expect(sqlite.query("SELECT title FROM memos WHERE id = 'memo_demo_overview'").get().title).not.toBe("Changed demo title");
    expect(sqlite.query("SELECT total_changes() AS count").get().count).toBeGreaterThan(changesBeforeRepair);

    const changesAfterRepair = sqlite.query("SELECT total_changes() AS count").get().count;
    expect((await request()).status).toBe(200);
    expect(sqlite.query("SELECT total_changes() AS count").get().count).toBe(changesAfterRepair);
    sqlite.close();
  });

  test("reseeds the demo after a reset on shared table storage", async () => {
    const { database, sqlite } = createDatabase();
    const env = {
      storage: { db: database, resources: { put: async () => {}, delete: async () => {} } },
      EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
      EDGE_EVER_DEMO_MODE: "true",
    };
    const request = (path, method = "GET") => fetchEdgeEverApp(
      new Request(`https://notes.example.com/api/v1/${path}`, { method }), env, executionContext,
    );
    expect((await request("notebooks")).status).toBe(200);
    const migration = new SharedTableMigration(database);
    await migration.start();
    while ((await migration.advance()).phase !== "ready") {}
    await migration.activate();
    expect((await request("demo/reset", "POST")).status).toBe(200);
    const detail = await (await request("memos/memo_demo_table")).json();
    expect(detail.memo.sharedTableRevision).toBe(1);
    expect(detail.memo.tablePreview.recordCount).toBeGreaterThan(0);
    sqlite.close();
  });

  test("resets note typography and body font fields on demo reset", async () => {
    const { database, sqlite } = createDatabase();
    sqlite.query(
      `INSERT INTO users (
         id, username, password_hash, display_name,
         note_body_font, note_prose_font_size, note_prose_line_height,
         note_prose_palette, note_prose_custom_css, note_prose_custom_colors
       ) VALUES (
         'user_demo_prose', 'admin', 'scrypt$placeholder', 'Demo',
         'wenkai', 20, '2', 'violet', 'p { color: red; }', '{}'
       )`,
    ).run();
    const env = {
      storage: { db: database, resources: { put: async () => {}, delete: async () => {} } },
      EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
      EDGE_EVER_DEMO_MODE: "true",
    };
    const response = await fetchEdgeEverApp(
      new Request("https://notes.example.com/api/v1/demo/reset", { method: "POST" }),
      env,
      executionContext,
    );
    expect(response.status).toBe(200);
    const row = sqlite.query(
      `SELECT note_body_font, note_prose_font_size, note_prose_line_height,
              note_prose_palette, note_prose_custom_css, note_prose_custom_colors
       FROM users WHERE id = 'user_demo_prose'`,
    ).get();
    expect(row).toEqual({
      note_body_font: null,
      note_prose_font_size: null,
      note_prose_line_height: null,
      note_prose_palette: null,
      note_prose_custom_css: null,
      note_prose_custom_colors: null,
    });
    sqlite.close();
  });

  test("touches API tokens at most once per hour", async () => {
    const { database, sqlite } = createDatabase();
    const token = "edgeever_api_test_token";
    const recent = new Date(Date.now() - 5 * 60_000).toISOString();
    sqlite.query(
      `INSERT INTO api_tokens (
         id, workspace_id, name, token_hash, token_value, scopes_json, last_used_at
       ) VALUES ('tok_touch_test', 'ws_default', 'Touch test', ?, ?, '["read:notebooks"]', ?)`,
    ).run(await sha256(token), token, recent);

    const request = () => fetchEdgeEverApp(
      new Request("https://notes.example.com/api/v1/notebooks", {
        headers: { Authorization: `Bearer ${token}` },
      }),
      { storage: { db: database, resources: {} }, EDGE_EVER_AUTH_PASSWORD: "configured" },
      executionContext,
    );

    expect((await request()).status).toBe(200);
    expect(sqlite.query("SELECT last_used_at FROM api_tokens WHERE id = 'tok_touch_test'").get().last_used_at).toBe(recent);

    const stale = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    sqlite.query("UPDATE api_tokens SET last_used_at = ? WHERE id = 'tok_touch_test'").run(stale);
    expect((await request()).status).toBe(200);
    expect(sqlite.query("SELECT last_used_at FROM api_tokens WHERE id = 'tok_touch_test'").get().last_used_at).not.toBe(stale);
    sqlite.close();
  });

  test("touches login sessions at most once per hour", async () => {
    const { database, sqlite } = createDatabase();
    const token = "edgeever_session_test_token";
    const recent = new Date(Date.now() - 5 * 60_000).toISOString();
    const now = new Date().toISOString();
    sqlite.query(
      `INSERT INTO users (id, username, password_hash, display_name)
       VALUES ('user_touch_test', 'touch-test', 'scrypt$placeholder', 'Touch Test')`,
    ).run();
    sqlite.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role)
       VALUES ('ws_default', 'user_touch_test', 'owner')`,
    ).run();
    sqlite.query(
      `INSERT INTO sessions (
         id, user_id, token_hash, device_id, expires_at, created_at, last_seen_at
       ) VALUES ('session_touch_test', 'user_touch_test', ?, 'test-device', ?, ?, ?)`,
    ).run(await sha256(token), new Date(Date.now() + 60 * 60_000).toISOString(), now, recent);

    const request = () => fetchEdgeEverApp(
      new Request("https://notes.example.com/api/v1/notebooks", {
        headers: { Authorization: `Bearer ${token}` },
      }),
      { storage: { db: database, resources: {} }, EDGE_EVER_AUTH_PASSWORD: "configured" },
      executionContext,
    );

    expect((await request()).status).toBe(200);
    expect(sqlite.query("SELECT last_seen_at FROM sessions WHERE id = 'session_touch_test'").get().last_seen_at).toBe(recent);

    const stale = new Date(Date.now() - 61 * 60_000).toISOString();
    sqlite.query("UPDATE sessions SET last_seen_at = ? WHERE id = 'session_touch_test'").run(stale);
    expect((await request()).status).toBe(200);
    expect(sqlite.query("SELECT last_seen_at FROM sessions WHERE id = 'session_touch_test'").get().last_seen_at).not.toBe(stale);
    sqlite.close();
  });
});
