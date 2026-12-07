import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addTableField,
  addTableToBase,
  createDefaultTableDocument,
  createTableBaseDocument,
  parseTableBaseDocument,
  parseTableDocument,
  serializeTableBaseDocument,
  updateTableCell,
} from "@edgeever/shared";
import { fetchEdgeEverApp } from "./index.ts";
import { listMemos, sharedTableSearch } from "./memo-list-service.ts";
import { createMemoRecord, getMemoDetail, updateMemoRecord } from "./memo-service.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";

// A base note is stored as one Markdown body that wraps a base envelope around the
// existing table markers. Two storage backends run this code in production — Cloudflare
// D1 and the self-hosted SQLite build used by the Docker image — and a version skew can
// hit either one, so every compatibility rule below is exercised against both.
const actor = { actorType: "user", actorId: "user_owner" };

class D1StatementShim {
  constructor(sqlite, sql, bindings = []) {
    this.sqlite = sqlite;
    this.sql = sql;
    this.bindings = bindings;
  }

  bind(...bindings) {
    return new D1StatementShim(this.sqlite, this.sql, bindings);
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

class D1DatabaseShim {
  constructor(sqlite) {
    this.sqlite = sqlite;
  }

  prepare(sql) {
    return new D1StatementShim(this.sqlite, sql);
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

const cleanups = [];
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));

const migratedSqlite = () => {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const path of globSync("migrations/*.sql").sort()) sqlite.exec(readFileSync(path, "utf8"));
  cleanups.push(() => sqlite.close());
  return sqlite;
};

const backends = [
  {
    name: "D1 (Cloudflare adapter contract)",
    open: () => ({ sqlite: migratedSqlite() }),
    adapter: ({ sqlite }) => new D1DatabaseShim(sqlite),
  },
  {
    name: "self-hosted SQLite (Docker image)",
    open: () => {
      const sqlite = migratedSqlite();
      const directory = mkdtempSync(join(tmpdir(), "edgeever-base-compat-"));
      cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
      return { sqlite, directory };
    },
    adapter: ({ sqlite, directory }) => createSelfHostedStorageAdapter(sqlite, directory).db,
  },
];

const seedMemo = (sqlite) => sqlite.query(
  `SELECT m.id, m.workspace_id, m.notebook_id FROM memos m
   INNER JOIN memo_contents c ON c.memo_id = m.id
   WHERE m.is_deleted = 0 ORDER BY m.id LIMIT 1`,
).get();

const ATTACHMENT = [{ resourceId: "res_plan", filename: "plan.pdf", mimeType: "application/pdf", byteSize: 9 }];

const attachmentDocument = () => updateTableCell(
  addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" }),
  "rec_sample",
  "fld_files",
  ATTACHMENT,
);

const baseMarkdown = () => {
  const document = attachmentDocument();
  const base = addTableToBase(
    createTableBaseDocument({ tables: [{ id: "tbl_tasks", name: "任务", document }] }),
    { id: "tbl_assets", name: "素材", document: createDefaultTableDocument() },
  );
  return { base, markdown: serializeTableBaseDocument(base) };
};

const storedMarkdown = (sqlite, memoId) =>
  sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(memoId).content_markdown;

// Base bodies live in shared storage, so the note's Markdown is the hydrated
// view a client sees rather than what is stored in `memo_contents`.
const baseMarkdownOf = async (adapter, memo) =>
  (await getMemoDetail(adapter, memo.workspace_id, memo.id)).contentMarkdown;

const resourceDeleted = (sqlite) =>
  sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_plan'").get()?.is_deleted ?? 0;

/** Writes the base note and registers the attachment it points at. */
const arrange = async (adapter, sqlite) => {
  const memo = seedMemo(sqlite);
  sqlite.query(
    `INSERT INTO resources (id, memo_id, object_key, kind, mime_type, filename, byte_size)
     VALUES ('res_plan', ?, 'workspaces/test/plan.pdf', 'attachment', 'application/pdf', 'plan.pdf', 9)`,
  ).run(memo.id);
  const { base, markdown } = baseMarkdown();
  const saved = await updateMemoRecord(adapter, memo.workspace_id, memo.id, { contentMarkdown: markdown }, actor, "owner");
  expect(saved.memo.contentMarkdown).toContain("edgeever-base-v1");
  return { memo, base, markdown };
};

for (const backend of backends) {
  describe(`structured base storage compatibility · ${backend.name}`, () => {
    test("a legacy client that round-trips the Markdown fallback cannot drop the base", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo } = await arrange(adapter, state.sqlite);

      const rejected = await updateMemoRecord(
        adapter, memo.workspace_id, memo.id, { contentMarkdown: "普通笔记" }, actor, "owner",
      );

      expect(rejected.error).toBe("table_base_update_required");
      expect(rejected.status).toBe(409);
      expect(storedMarkdown(state.sqlite, memo.id)).toContain("edgeever-base-v1");
      expect(parseTableBaseDocument(await baseMarkdownOf(adapter, memo))?.tables).toHaveLength(2);
      expect(resourceDeleted(state.sqlite)).toBe(0);
    });

    test("a note still carrying the envelope in its body upgrades on the next save", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo } = await arrange(adapter, state.sqlite);

      // Rewind to the envelope release: the body holds the envelope and the note has
      // no shared storage rows, which is what an upgraded instance looks like before
      // the first save. Reading must not depend on the container existing.
      const envelope = await baseMarkdownOf(adapter, memo);
      state.sqlite.query("DELETE FROM ee_table_heads WHERE memo_id = ?").run(memo.id);
      state.sqlite.query("UPDATE memo_contents SET content_markdown = ?, shared_table_revision = NULL WHERE memo_id = ?")
        .run(envelope, memo.id);

      const loaded = await getMemoDetail(adapter, memo.workspace_id, memo.id);
      expect(parseTableBaseDocument(loaded.contentMarkdown)?.tables).toHaveLength(2);

      const saved = await updateMemoRecord(
        adapter, memo.workspace_id, memo.id, { contentMarkdown: envelope }, actor, "owner",
      );

      expect(saved.error).toBeUndefined();
      expect(storedMarkdown(state.sqlite, memo.id)).toContain("edgeever-base-v1");
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM ee_table_heads WHERE memo_id = ?").get(memo.id).n).toBe(3);
      expect(parseTableBaseDocument(await baseMarkdownOf(adapter, memo))?.tables).toHaveLength(2);
      expect(resourceDeleted(state.sqlite)).toBe(0);
    });

    test("creating a base writes its tables to shared storage on the first save", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { base, markdown } = baseMarkdown();
      const inbox = state.sqlite.query("SELECT id FROM notebooks WHERE workspace_id = 'ws_default' AND slug = 'inbox'").get().id;

      const created = await createMemoRecord(
        adapter, "ws_default", { notebookId: inbox, title: "Fresh base", contentMarkdown: markdown }, actor, "owner",
      );

      const heads = state.sqlite.query("SELECT table_id, memo_id FROM ee_table_heads WHERE memo_id = ?").all(created.id);
      expect(heads).toHaveLength(base.tables.length + 1);
      expect(heads.filter((row) => row.table_id.startsWith("base:"))).toHaveLength(1);
      expect(heads.every((row) => row.memo_id === created.id)).toBe(true);

      const row = state.sqlite.query("SELECT content_text, content_markdown FROM memo_contents WHERE memo_id = ?").get(created.id);
      // Search indexes the readable fallback, never the base64 envelope.
      expect(row.content_text).not.toContain("edgeever-base-v1");
      expect(row.content_text).toContain("数据表 2");
      // The body keeps the projection so backups and revisions carry the tables.
      expect(parseTableBaseDocument(row.content_markdown)?.tables).toHaveLength(base.tables.length);
      expect(parseTableBaseDocument((await getMemoDetail(adapter, "ws_default", created.id)).contentMarkdown)?.tables)
        .toHaveLength(base.tables.length);
    });

    test("a cell in a sub-table is reachable from the note's search", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo } = await arrange(adapter, state.sqlite);

      const document = updateTableCell(
        addTableField(createDefaultTableDocument(), { id: "fld_note", name: "备注", type: "text" }),
        "rec_sample",
        "fld_note",
        "季度复盘关键词",
      );
      const base = addTableToBase(
        createTableBaseDocument({ tables: [{ id: "tbl_tasks", name: "任务", document }] }),
        { id: "tbl_assets", name: "素材", document: createDefaultTableDocument() },
      );
      const saved = await updateMemoRecord(
        adapter, memo.workspace_id, memo.id, { contentMarkdown: serializeTableBaseDocument(base) }, actor, "owner",
      );
      expect(saved.error).toBeUndefined();

      // Sub-tables sit behind `ee_table_heads.memo_id`, so a match has to resolve to
      // the owning note; without that the search only ever returned single tables.
      const match = sharedTableSearch("季度复盘关键词", memo.workspace_id);
      const rows = await adapter.prepare(match.sql).bind(...match.bindings).all();
      const hits = Array.isArray(rows) ? rows : rows.results;
      expect(hits.map((row) => row.memo_id)).toEqual([memo.id]);

      const { memos } = await listMemos(adapter, { workspaceId: memo.workspace_id, query: "季度复盘关键词" });
      expect(memos.map((row) => row.id)).toContain(memo.id);
    });

    test("a base whose nested table cannot be parsed is rejected before attachments are released", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo } = await arrange(adapter, state.sqlite);

      // Envelope is well formed, one nested table body is not. Without the check the
      // attachment comparison reads that table as "no attachments" and frees res_plan.
      const corrupt = serializeTableBaseDocument({
        schemaVersion: 4,
        tables: [{ id: "tbl_tasks", name: "任务", content: "<!-- edgeever-table-v1:broken -->" }],
        activeTableId: "tbl_tasks",
      });
      const rejected = await updateMemoRecord(
        adapter, memo.workspace_id, memo.id, { contentMarkdown: corrupt }, actor, "owner",
      );

      expect(rejected.error).toBe("invalid_table_base");
      expect(rejected.status).toBe(400);
      expect(storedMarkdown(state.sqlite, memo.id)).toContain("edgeever-base-v1");
      expect(parseTableBaseDocument(await baseMarkdownOf(adapter, memo))?.tables).toHaveLength(2);
      expect(resourceDeleted(state.sqlite)).toBe(0);
    });

    test("a base note reloads every table from shared storage", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo } = await arrange(adapter, state.sqlite);

      // A fresh adapter reads the container and every sub-table back out of shared
      // storage; the note itself keeps no Markdown copy.
      const reopened = backend.adapter(state);
      const reloaded = parseTableBaseDocument(await baseMarkdownOf(reopened, memo));
      expect(reloaded?.tables).toHaveLength(2);
      expect(reloaded?.tables.map((table) => parseTableDocument(table.content)?.records.length)).toEqual([1, 1]);
      expect(storedMarkdown(state.sqlite, memo.id)).toContain("edgeever-base-v1");
      expect(state.sqlite.query(
        "SELECT count(*) AS count FROM ee_table_heads WHERE memo_id = ? AND table_id LIKE 'base:%'",
      ).get(memo.id).count).toBe(1);
    });

    test("a base note whose container lost its payload can still be repaired by a valid write", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo } = await arrange(adapter, state.sqlite);

      // A container without a base payload must not 500 the save, otherwise the note
      // could never be fixed from the client.
      state.sqlite
        .query("UPDATE ee_table_heads SET header_json = ? WHERE table_id = ?")
        .run('{"schemaVersion":1}', `base:${memo.id}`);

      const repaired = serializeTableBaseDocument(
        createTableBaseDocument({ tables: [{ id: "tbl_tasks", name: "任务", document: attachmentDocument() }] }),
      );
      const saved = await updateMemoRecord(
        adapter, memo.workspace_id, memo.id, { contentMarkdown: repaired }, actor, "owner",
      );

      expect(saved.error).toBeUndefined();
      expect(parseTableBaseDocument(await baseMarkdownOf(adapter, memo))?.tables).toHaveLength(1);
      expect(resourceDeleted(state.sqlite)).toBe(0);
    });
  });
}

// The service-level cases above call updateMemoRecord directly. The guard also has to
// hold at the HTTP boundary a real legacy client talks to, so one case drives the actual
// Hono app over the D1 adapter contract.
describe("structured base storage compatibility · HTTP boundary", () => {
  const executionContext = { passThroughOnException() {}, waitUntil() {} };

  test("PATCH with the Markdown fallback is rejected and the base survives", async () => {
    const sqlite = migratedSqlite();
    const database = new D1DatabaseShim(sqlite);
    const memo = seedMemo(sqlite);
    sqlite.query(
      `INSERT INTO resources (id, memo_id, object_key, kind, mime_type, filename, byte_size)
       VALUES ('res_plan', ?, 'workspaces/test/plan.pdf', 'attachment', 'application/pdf', 'plan.pdf', 9)`,
    ).run(memo.id);
    const { markdown } = baseMarkdown();
    await updateMemoRecord(database, memo.workspace_id, memo.id, { contentMarkdown: markdown }, actor, "owner");

    const env = {
      storage: { db: database, resources: {} },
      EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
      EDGE_EVER_DEMO_MODE: "true",
    };
    const call = (path, init) => fetchEdgeEverApp(
      new Request(`https://notes.example.com${path}`, init), env, executionContext,
    );
    const patch = (body) => call(`/api/v1/memos/${memo.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    // Saving content needs the bound edit session a real client also opens first.
    const session = await (await call(`/api/v1/memos/${memo.id}/edit-sessions`, { method: "POST" })).json();
    const current = sqlite.query("SELECT revision, content_hash FROM memo_contents WHERE memo_id = ?").get(memo.id);
    const saveBody = (contentMarkdown) => ({
      contentMarkdown,
      expectedRevision: current.revision,
      expectedContentHash: current.content_hash,
      editSessionId: session.editSession.id,
    });

    const rejected = await patch(saveBody("普通笔记"));
    expect(rejected.status).toBe(409);
    expect(await rejected.text()).toContain("table_base_update_required");
    expect(storedMarkdown(sqlite, memo.id)).toContain("edgeever-base-v1");
    expect(parseTableBaseDocument((await getMemoDetail(database, memo.workspace_id, memo.id)).contentMarkdown)?.tables)
      .toHaveLength(2);
    expect(resourceDeleted(sqlite)).toBe(0);

    const accepted = await patch(saveBody(markdown));
    expect(accepted.status).toBe(200);
  });
});
