import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addTableField,
  createDefaultTableDocument,
  createTableBaseDocument,
  markdownToDoc,
  parseTableBaseDocument,
  parseTableDocument,
  serializeTableBaseDocument,
  serializeTableDocument,
  updateTableCell,
} from "@edgeever/shared";
import { restoreJsonMemos } from "./backup-service.ts";
import { duplicateMemoRecord } from "./memo-duplicate-service.ts";
import { listMemos, sharedTableSearch } from "./memo-list-service.ts";
import { restoreMemoRevision } from "./memo-revision-service.ts";
import { createMemoRecord, deleteMemosRecord, getMemoDetail, getMemoDetailRow, updateMemoRecord } from "./memo-service.ts";
import { createAttachmentResource } from "./resource-service.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import { SharedTableStore, sharedTableHeadsHaveMemoId } from "./shared-table-store.ts";
import { readBaseDocument } from "./table-base-service.ts";

// A base note keeps its tables in shared storage and only carries a backup
// projection in the body. These cases cover the storage invariants that broke
// when a body and its tables could disagree: a restore that collides with an
// existing workspace, a copy that shares sub-table ids, a save that is not
// atomic, an unguarded concurrent write, a body that hides missing rows, and a
// body that silently loses tables.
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

  async first(column) {
    const row = this.sqlite.query(this.sql).get(...this.bindings) ?? null;
    if (row === null) return null;
    // D1 returns the named column when `first(column)` is asked for one.
    return column === undefined ? row : (row[column] ?? null);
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

/**
 * The migration text up to (or through) the statement that starts with `marker`.
 * Used to reproduce the state a run leaves behind when it stops between two
 * statements. No shipped applier does that; a leftover `*_next` table is what a
 * manual recovery attempt leaves behind.
 */
const sqlUntil = (path, marker, { include = false } = {}) => {
  const sql = readFileSync(path, "utf8");
  const index = sql.indexOf(marker);
  if (index < 0) throw new Error(`${path} no longer contains "${marker}"`);
  return sql.slice(0, include ? index + marker.length : index);
};

const tableRowCounts = (sqlite) => Object.fromEntries(
  ["ee_table_heads", "ee_table_commits", "ee_table_records", "ee_table_versions", "ee_table_memo_receipts", "ee_table_search"]
    .map((table) => [table, sqlite.query(`SELECT COUNT(*) AS n FROM ${table}`).get().n]),
);

/** `PRAGMA foreign_key_check` rows grouped by the table that holds them. */
const foreignKeyViolationCounts = (sqlite) => {
  const counts = {};
  for (const row of sqlite.query("PRAGMA foreign_key_check").all()) {
    counts[row.table] = (counts[row.table] ?? 0) + 1;
  }
  return counts;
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
      const directory = mkdtempSync(join(tmpdir(), "edgeever-base-integrity-"));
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

const attachmentDocument = () => updateTableCell(
  addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" }),
  "rec_sample",
  "fld_files",
  [{ resourceId: "res_plan", filename: "plan.pdf", mimeType: "application/pdf", byteSize: 9 }],
);

/** Two tables: one with an attachment cell, one plain. */
const baseMarkdown = () => {
  const base = createTableBaseDocument({
    tables: [
      { id: "tbl_tasks", name: "任务", document: attachmentDocument() },
      { id: "tbl_assets", name: "素材", document: createDefaultTableDocument() },
    ],
  });
  return { base, markdown: serializeTableBaseDocument(base) };
};

/** Appends one table to an existing base body. */
const grownMarkdown = (markdown, id, name) => {
  const base = parseTableBaseDocument(markdown);
  return serializeTableBaseDocument({
    ...base,
    tables: [...base.tables, { id, name, content: serializeTableDocument(createDefaultTableDocument()) }],
  });
};

const storedMarkdown = (sqlite, memoId) =>
  sqlite.query("SELECT content_markdown FROM memo_contents WHERE memo_id = ?").get(memoId).content_markdown;

const headsOf = (sqlite, memoId) => sqlite
  .query("SELECT table_id, memo_id, revision FROM ee_table_heads WHERE memo_id = ? ORDER BY table_id")
  .all(memoId);

const recordRows = (sqlite, workspaceId, tableId) => sqlite
  .query("SELECT table_id, record_id, cells_json FROM ee_table_records WHERE workspace_id = ? AND table_id = ? ORDER BY record_id")
  .all(workspaceId, tableId);

/** Rewrites the text cell of the first table, leaving the rest of the base alone. */
const withTaskCell = (base, value) => serializeTableBaseDocument({
  ...base,
  tables: base.tables.map((table, index) => index === 0 ? {
    ...table,
    content: serializeTableDocument(updateTableCell(parseTableDocument(table.content), "rec_sample", "fld_name", value)),
  } : table),
});

/** One revision row, as a save would have written it. */
const seedRevision = (sqlite, memoId, revision, markdown) => sqlite.query(
  `INSERT INTO memo_revisions (
     id, memo_id, revision, title, content_json, content_markdown, content_hash,
     created_by, created_at, tags_json, content_text, shared_table_revision
   ) VALUES (?, ?, ?, '任务', '{"type":"doc","content":[]}', ?, ?, 'owner', ?, '[]', '', NULL)`,
).run(
  `rev_${revision}_${memoId}`, memoId, revision, markdown, `hash-${revision}`,
  new Date(Date.UTC(2026, 0, 1 + revision)).toISOString(),
);

/** The notes the list service's own search SQL would return for `query`. */
const searchHits = (sqlite, workspaceId, query) => {
  const { sql, bindings } = sharedTableSearch(query, workspaceId);
  return sqlite.query(sql).all(...bindings).map((row) => row.memo_id).sort();
};

const searchDocumentText = (sqlite, memoId) =>
  sqlite.query("SELECT content_text FROM memo_search_documents WHERE memo_id = ?").get(memoId)?.content_text ?? "";

/** Writes the base note and registers the attachment its first table points at. */
const arrange = async (adapter, sqlite) => {
  const memo = seedMemo(sqlite);
  sqlite.query(
    `INSERT INTO resources (id, memo_id, object_key, kind, mime_type, filename, byte_size)
     VALUES ('res_plan', ?, 'workspaces/test/plan.pdf', 'attachment', 'application/pdf', 'plan.pdf', 9)`,
  ).run(memo.id);
  const { base, markdown } = baseMarkdown();
  const saved = await updateMemoRecord(adapter, memo.workspace_id, memo.id, { contentMarkdown: markdown }, actor, "owner");
  expect(saved.error).toBeUndefined();
  return { memo, base, markdown };
};

const saveBase = (adapter, memo, input) =>
  updateMemoRecord(adapter, memo.workspace_id, memo.id, input, actor, "owner");

/** A second workspace with an inbox, as a restore into another account creates it. */
const seedWorkspace = (sqlite, workspaceId) => {
  sqlite.query("INSERT INTO workspaces (id, name) VALUES (?, ?)").run(workspaceId, workspaceId);
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name, slug) VALUES (?, ?, 'Inbox', 'inbox')")
    .run(`nb_${workspaceId}`, workspaceId);
  return `nb_${workspaceId}`;
};

/** A second note in the same workspace, with a plain body and no shared tables. */
const seedSiblingMemo = (sqlite, workspaceId) => {
  const notebookId = sqlite.query("SELECT id FROM notebooks WHERE workspace_id = ? AND slug = 'inbox'").get(workspaceId).id;
  const id = `memo_sibling_${Math.random().toString(36).slice(2, 10)}`;
  sqlite.query(
    `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json)
     VALUES (?, ?, ?, 'Sibling', '', '[]')`,
  ).run(id, workspaceId, notebookId);
  sqlite.query(
    `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision)
     VALUES (?, '{"type":"doc","content":[]}', 'Sibling body', 'Sibling body', 'sibling-hash', 1)`,
  ).run(id);
  return { id, workspace_id: workspaceId, notebook_id: notebookId };
};

/**
 * A backup restore inserts the note and its body. A base backup only carries the
 * body projection, so shared storage is still empty and the first edit fills it.
 */
const seedRestoredBase = (sqlite, workspaceId, notebookId, markdown) => {
  const id = `memo_restored_${workspaceId}`;
  sqlite.query(
    `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json)
     VALUES (?, ?, ?, 'Restored base', '', '[]')`,
  ).run(id, workspaceId, notebookId);
  sqlite.query(
    `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision)
     VALUES (?, '{"type":"doc","content":[]}', ?, 'restored', 'restored-hash', 1)`,
  ).run(id, markdown);
  return { id, workspace_id: workspaceId, notebook_id: notebookId };
};

/** A base document that lists more tables than the format allows. */
const oversizedBase = (count) => {
  const tables = Array.from({ length: count }, (_, index) => ({
    id: `tbl_many_${index + 1}`,
    name: `数据表 ${index + 1}`,
    content: serializeTableDocument(createDefaultTableDocument()),
  }));
  return { schemaVersion: 4, tables, activeTableId: tables[0].id };
};

for (const backend of backends) {
  describe(`base storage integrity · ${backend.name}`, () => {
    test("a backup restored into a second workspace keeps both bases editable", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, base, markdown } = await arrange(adapter, state.sqlite);

      // Restoring the same backup into another workspace reuses the client supplied
      // sub-table ids; the second workspace must not collide with the first.
      const notebookId = seedWorkspace(state.sqlite, "ws_other");
      const restored = seedRestoredBase(state.sqlite, "ws_other", notebookId, markdown);
      const firstSave = await saveBase(adapter, restored, { title: "Restored copy", contentMarkdown: markdown });
      expect(firstSave.error).toBeUndefined();

      const shared = state.sqlite
        .query("SELECT workspace_id, memo_id FROM ee_table_heads WHERE table_id = ? ORDER BY workspace_id")
        .all(base.tables[0].id);
      expect(shared.map((row) => row.workspace_id)).toEqual(["ws_default", "ws_other"]);
      expect(shared.map((row) => row.memo_id)).toEqual([memo.id, restored.id]);

      // Every later edit resolves its own head instead of the other workspace's.
      const secondSave = await saveBase(adapter, restored, {
        title: "Restored copy",
        contentMarkdown: grownMarkdown(markdown, "tbl_extra", "追加"),
      });
      expect(secondSave.error).toBeUndefined();
      expect(headsOf(state.sqlite, restored.id)).toHaveLength(4);
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(3);
      // The first workspace still owns its own rows, not the restored copy's.
      expect(recordRows(state.sqlite, "ws_default", "tbl_tasks")).toHaveLength(1);
      expect(recordRows(state.sqlite, "ws_other", "tbl_tasks")).toHaveLength(1);
      expect(recordRows(state.sqlite, "ws_other", "tbl_tasks")[0].cells_json).toContain("res_plan");
      expect(state.sqlite.query("SELECT memo_id FROM ee_table_heads WHERE table_id = 'tbl_tasks' AND workspace_id = 'ws_default'").get().memo_id)
        .toBe(memo.id);
      expect(parseTableBaseDocument((await getMemoDetail(adapter, "ws_other", restored.id)).contentMarkdown)?.tables)
        .toHaveLength(3);
    });

    test("a save that would take over another note's table is refused with 409", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, markdown } = await arrange(adapter, state.sqlite);
      const other = seedSiblingMemo(state.sqlite, memo.workspace_id);
      // A second note in the same workspace whose body claims the first note's table.
      const claim = serializeTableBaseDocument({
        schemaVersion: 4,
        tables: [
          { id: "tbl_tasks", name: "任务", content: parseTableBaseDocument(markdown).tables[0].content },
          { id: "tbl_own", name: "自己的", content: serializeTableDocument(createDefaultTableDocument()) },
        ],
        activeTableId: "tbl_tasks",
      });
      const before = storedMarkdown(state.sqlite, other.id);

      const saved = await updateMemoRecord(adapter, other.workspace_id, other.id, { contentMarkdown: claim }, actor, "owner");

      expect(saved.error).toBe("table_ownership_conflict");
      expect(saved.status).toBe(409);
      // The owner keeps its table and the claimant keeps its untouched body.
      expect(state.sqlite.query("SELECT memo_id FROM ee_table_heads WHERE table_id = 'tbl_tasks'").get().memo_id).toBe(memo.id);
      expect(storedMarkdown(state.sqlite, other.id)).toBe(before);
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM ee_table_heads WHERE memo_id = ?").get(other.id).n).toBe(0);
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM ee_table_heads WHERE memo_id = ?").get(memo.id).n).toBe(3);
    });

    test("creating a base re-keys a sub-table id another note already owns", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, markdown } = await arrange(adapter, state.sqlite);
      const before = {
        heads: headsOf(state.sqlite, memo.id),
        body: storedMarkdown(state.sqlite, memo.id),
        rows: recordRows(state.sqlite, memo.workspace_id, "tbl_tasks"),
      };
      // The same body a template posts twice: one id already belongs to the
      // first note, the other is still free and must survive as given.
      const claim = serializeTableBaseDocument({
        schemaVersion: 4,
        tables: [
          { id: "tbl_tasks", name: "任务", content: parseTableBaseDocument(markdown).tables[0].content },
          { id: "tbl_own", name: "自己的", content: serializeTableDocument(createDefaultTableDocument()) },
        ],
        activeTableId: "tbl_tasks",
      });

      const created = await createMemoRecord(
        adapter, memo.workspace_id, { notebookId: memo.notebook_id, title: "Copy", contentMarkdown: claim }, actor, "owner",
      );

      // The create succeeds with its own tables instead of a 409, and the body
      // it stores is the re-keyed one, so it never names a table it does not own.
      const body = parseTableBaseDocument(storedMarkdown(state.sqlite, created.id));
      expect(body.tables.map((table) => table.name)).toEqual(["任务", "自己的"]);
      expect(body.tables[1].id).toBe("tbl_own");
      expect(body.tables[0].id).toMatch(/^tbl_[0-9a-f-]{36}$/);
      // The active table follows its table to the new id.
      expect(body.activeTableId).toBe(body.tables[0].id);
      // Body, container and rows all carry the re-keyed ids.
      const container = JSON.parse(
        state.sqlite.query("SELECT header_json FROM ee_table_heads WHERE table_id = ?").get(`base:${created.id}`).header_json,
      ).base;
      expect(container.tables.map((table) => table.id)).toEqual(body.tables.map((table) => table.id));
      expect(container.activeTableId).toBe(body.activeTableId);
      expect(headsOf(state.sqlite, created.id).map((head) => head.table_id))
        .toEqual([`base:${created.id}`, ...body.tables.map((table) => table.id)].sort());
      expect(recordRows(state.sqlite, memo.workspace_id, body.tables[0].id)).toHaveLength(1);
      expect(recordRows(state.sqlite, memo.workspace_id, "tbl_own")).toHaveLength(1);
      // The first note keeps every head, its body and its rows untouched.
      expect(headsOf(state.sqlite, memo.id)).toEqual(before.heads);
      expect(storedMarkdown(state.sqlite, memo.id)).toBe(before.body);
      expect(recordRows(state.sqlite, memo.workspace_id, "tbl_tasks")).toEqual(before.rows);
    });

    test("a concurrent save is refused instead of silently losing the slower write", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, markdown } = await arrange(adapter, state.sqlite);
      // Another save lands between this one's plan and its commit.
      const racing = new Proxy(adapter, {
        get(target, property) {
          if (property === "batch") {
            return async (statements) => {
              state.sqlite.query("UPDATE memo_contents SET revision = revision + 1, content_hash = 'competing' WHERE memo_id = ?")
                .run(memo.id);
              return target.batch(statements);
            };
          }
          const value = target[property];
          return typeof value === "function" ? value.bind(target) : value;
        },
      });

      const saved = await updateMemoRecord(racing, memo.workspace_id, memo.id, {
        contentMarkdown: grownMarkdown(markdown, "tbl_lost", "会丢的"),
      }, actor, "owner");

      expect(saved.error).toBe("revision_conflict");
      expect(saved.status).toBe(409);
      // The losing save wrote nothing: neither the body nor a new table.
      expect(state.sqlite.query("SELECT content_hash FROM memo_contents WHERE memo_id = ?").get(memo.id).content_hash).toBe("competing");
      expect(storedMarkdown(state.sqlite, memo.id)).toBe(markdown);
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(3);
    });

    test("a base whose sub-table head went missing is rewritten on the next save", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, markdown } = await arrange(adapter, state.sqlite);
      // Only one sub-table loses its storage; the container and the body stay intact.
      state.sqlite.query("DELETE FROM ee_table_heads WHERE workspace_id = ? AND table_id = 'tbl_assets'").run(memo.workspace_id);
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(2);

      const saved = await saveBase(adapter, memo, { title: "任务与素材", contentMarkdown: markdown });

      expect(saved.error).toBeUndefined();
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(3);
      expect(recordRows(state.sqlite, memo.workspace_id, "tbl_assets")).toHaveLength(1);
      expect(recordRows(state.sqlite, memo.workspace_id, "tbl_tasks")).toHaveLength(1);
      expect(parseTableBaseDocument((await getMemoDetail(adapter, memo.workspace_id, memo.id)).contentMarkdown)?.tables)
        .toHaveLength(2);
    });

    test("a table write that fails leaves the note body uncommitted", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, markdown } = await arrange(adapter, state.sqlite);
      state.sqlite.exec(
        "CREATE TRIGGER tmp_base_fail BEFORE INSERT ON ee_table_heads WHEN NEW.table_id = 'tbl_boom' BEGIN SELECT RAISE(ABORT, 'boom'); END",
      );

      // The body and the tables are one batch, so a failure on any table must
      // roll the body back instead of publishing a note whose tables are missing.
      await expect(saveBase(adapter, memo, { title: "Broken", contentMarkdown: grownMarkdown(markdown, "tbl_boom", "会失败") }))
        .rejects.toThrow(/boom/);

      expect(storedMarkdown(state.sqlite, memo.id)).toBe(markdown);
      expect(state.sqlite.query("SELECT title FROM memos WHERE id = ?").get(memo.id).title).not.toBe("Broken");
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(3);
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM ee_table_heads WHERE table_id = 'tbl_boom'").get().n).toBe(0);
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM ee_table_commits WHERE table_id = 'tbl_boom'").get().n).toBe(0);
    });

    test("a base with more tables than the limit is rejected instead of truncated", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, markdown } = await arrange(adapter, state.sqlite);
      const oversized = serializeTableBaseDocument(oversizedBase(21));
      // The parser caps at 20, so the stored body would silently lose the last one.
      expect(parseTableBaseDocument(oversized).tables).toHaveLength(20);

      const saved = await saveBase(adapter, memo, { contentMarkdown: oversized });

      expect(saved.error).toBe("invalid_table_base");
      expect(saved.status).toBe(400);
      expect(storedMarkdown(state.sqlite, memo.id)).toBe(markdown);
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(3);

      const inbox = state.sqlite.query("SELECT id FROM notebooks WHERE workspace_id = 'ws_default' AND slug = 'inbox'").get().id;
      const before = state.sqlite.query("SELECT COUNT(*) AS n FROM memos").get().n;
      await expect(
        createMemoRecord(adapter, "ws_default", { notebookId: inbox, title: "Too many", contentMarkdown: oversized }, actor, "owner"),
      ).rejects.toThrow(/at most 20 tables/);
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before);
    });

    test("the body and the container agree on the table ids, even for duplicate ids", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo } = await arrange(adapter, state.sqlite);
      // A client can send two tables that claim the same id; the stored form must
      // repair it once, deterministically, so the body and storage never disagree.
      const duplicated = serializeTableBaseDocument({
        schemaVersion: 4,
        tables: [
          { id: "tbl_dup", name: "第一张", content: serializeTableDocument(createDefaultTableDocument()) },
          { id: "tbl_dup", name: "第二张", content: serializeTableDocument(createDefaultTableDocument()) },
        ],
        activeTableId: "tbl_dup",
      });

      const first = await saveBase(adapter, memo, { contentMarkdown: duplicated });
      expect(first.error).toBeUndefined();
      const stored = storedMarkdown(state.sqlite, memo.id);
      const bodyIds = parseTableBaseDocument(stored).tables.map((table) => table.id);
      expect(new Set(bodyIds).size).toBe(2);
      const container = JSON.parse(
        state.sqlite.query("SELECT header_json FROM ee_table_heads WHERE table_id = ?").get(`base:${memo.id}`).header_json,
      ).base;
      expect(container.tables.map((table) => table.id)).toEqual(bodyIds);
      expect(headsOf(state.sqlite, memo.id).map((head) => head.table_id))
        .toEqual([`base:${memo.id}`, ...bodyIds].sort());
      expect(recordRows(state.sqlite, memo.workspace_id, bodyIds[0])).toHaveLength(1);
      expect(recordRows(state.sqlite, memo.workspace_id, bodyIds[1])).toHaveLength(1);

      // Saving the same raw body again resolves to the same ids, so it is a no-op.
      const second = await saveBase(adapter, memo, { contentMarkdown: duplicated });
      expect(second.error).toBeUndefined();
      expect(storedMarkdown(state.sqlite, memo.id)).toBe(stored);
      expect(headsOf(state.sqlite, memo.id).map((head) => head.table_id))
        .toEqual([`base:${memo.id}`, ...bodyIds].sort());
    });

    test("a detail read rebuilds the body from storage when the body lags behind", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, base, markdown } = await arrange(adapter, state.sqlite);
      const taskTable = base.tables[0].id;
      const saved = await saveBase(adapter, memo, { contentMarkdown: withTaskCell(base, "存储为准") });
      expect(saved.error).toBeUndefined();
      // A body that never caught up with its tables, as a failed save, a restore
      // from an older backup or a concurrent write can leave behind.
      state.sqlite.query("UPDATE memo_contents SET content_markdown = ? WHERE memo_id = ?").run(markdown, memo.id);
      expect(recordRows(state.sqlite, memo.workspace_id, taskTable)[0].cells_json).toContain("存储为准");

      const detail = await getMemoDetail(adapter, memo.workspace_id, memo.id);

      const parsed = parseTableBaseDocument(detail.contentMarkdown);
      expect(parsed.tables[0].content).toContain("存储为准");
      expect(parsed.tables[0].content).not.toContain("示例记录");
      expect(parsed.tables).toHaveLength(2);
      // The stored body still lags; only the read is repaired.
      expect(storedMarkdown(state.sqlite, memo.id)).toBe(markdown);
    });

    test("a base with no storage yet still reads its own body", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, markdown } = await arrange(adapter, state.sqlite);
      // A backup restore can land a base body before its tables exist.
      const pending = seedRestoredBase(state.sqlite, memo.workspace_id, memo.notebook_id, markdown);

      const detail = await getMemoDetail(adapter, memo.workspace_id, pending.id);

      expect(detail.contentMarkdown).toBe(markdown);
      expect(parseTableBaseDocument(detail.contentMarkdown).tables).toHaveLength(2);
    });

    test("restoring a revision rolls the tables and the search index back with the body", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, base } = await arrange(adapter, state.sqlite);
      const taskTable = base.tables[0].id;
      const v1 = withTaskCell(base, "v1 cell");
      const v2 = withTaskCell(base, "v2 cell");
      // The newest version also added a table that the older ones never had.
      const v3 = (() => {
        const grown = parseTableBaseDocument(withTaskCell(base, "v3 cell"));
        return serializeTableBaseDocument({
          ...grown,
          tables: [...grown.tables, { id: "tbl_later", name: "后来的", content: serializeTableDocument(createDefaultTableDocument()) }],
        });
      })();
      for (const markdown of [v1, v2, v3]) {
        expect((await saveBase(adapter, memo, { contentMarkdown: markdown })).error).toBeUndefined();
      }
      expect(recordRows(state.sqlite, memo.workspace_id, taskTable)[0].cells_json).toContain("v3 cell");
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(4);
      expect(searchHits(state.sqlite, memo.workspace_id, "v3 cell")).toEqual([memo.id]);
      // Exactly the three revisions a user can pick from.
      state.sqlite.query("DELETE FROM memo_revisions WHERE memo_id = ?").run(memo.id);
      for (const [index, markdown] of [v1, v2, v3].entries()) {
        seedRevision(state.sqlite, memo.id, index + 1, markdown);
      }

      const restored = await restoreMemoRevision(
        adapter, memo.workspace_id, memo.id, `rev_1_${memo.id}`, actor, "owner",
        { getMemoDetail, getMemoDetailRow, updateMemoRecord },
      );

      // The tables, the body, the index and the readable fallback all moved back.
      expect(recordRows(state.sqlite, memo.workspace_id, taskTable)[0].cells_json).toContain("v1 cell");
      expect(recordRows(state.sqlite, memo.workspace_id, taskTable)[0].cells_json).not.toContain("v3 cell");
      expect(searchHits(state.sqlite, memo.workspace_id, "v3 cell")).toEqual([]);
      expect(searchHits(state.sqlite, memo.workspace_id, "v1 cell")).toEqual([memo.id]);
      expect(searchDocumentText(state.sqlite, memo.id)).toContain("v1 cell");
      expect(searchDocumentText(state.sqlite, memo.id)).not.toContain("v3 cell");
      expect(parseTableBaseDocument(storedMarkdown(state.sqlite, memo.id)).tables[0].content).toContain("v1 cell");
      expect(parseTableBaseDocument(restored.contentMarkdown).tables[0].content).toContain("v1 cell");
      // The table that only the newest version had is gone, rows and index alike.
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(3);
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM ee_table_heads WHERE table_id = 'tbl_later'").get().n).toBe(0);
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM ee_table_records WHERE table_id = 'tbl_later'").get().n).toBe(0);
      expect(searchHits(state.sqlite, memo.workspace_id, "后来的")).toEqual([]);
      // The version that was live stays recoverable.
      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM memo_revisions WHERE memo_id = ? AND content_markdown LIKE ?")
        .get(memo.id, "%v3 cell%").n).toBeGreaterThan(0);
    });

    test("a backup restore publishes the base tables and indexes the readable body", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, base, markdown } = await arrange(adapter, state.sqlite);
      const notebookId = seedWorkspace(state.sqlite, "ws_restore");
      const restoredId = "memo_restored_backup";
      const now = new Date().toISOString();

      await restoreJsonMemos(adapter, "ws_restore", [{
        memo: {
          id: restoredId, notebookId, title: "Restored base", excerpt: "", tags: [], isPinned: false,
          isArchived: false, isDeleted: false, revision: 1, createdAt: now, updatedAt: now, deletedAt: null,
          contentJson: { type: "doc", content: [] }, contentMarkdown: markdown, contentText: "", contentHash: "h",
          sourceMemoIds: [], mergeSourceCount: 0, mergedIntoMemoId: null,
        },
        revisions: [],
        resources: [],
      }]);

      // The tables landed with the note, so the first edit finds its storage.
      expect(headsOf(state.sqlite, restoredId)).toHaveLength(3);
      expect(recordRows(state.sqlite, "ws_restore", base.tables[0].id)).toHaveLength(1);
      expect(recordRows(state.sqlite, "ws_restore", base.tables[0].id)[0].cells_json).toContain("res_plan");
      // The envelope alone is unreadable, so the fallback is what gets indexed.
      const restoredRow = state.sqlite.query(
        "SELECT content_text, content_json FROM memo_contents WHERE memo_id = ?",
      ).get(restoredId);
      expect(restoredRow.content_text).toContain("任务");
      const contentText = restoredRow.content_text;
      // The restored row has the same shape a save writes, not an empty doc.
      expect(JSON.parse(restoredRow.content_json).content.length).toBeGreaterThan(0);
      expect(searchDocumentText(state.sqlite, restoredId)).toBe(contentText);
      expect(searchHits(state.sqlite, "ws_restore", "示例记录")).toEqual([restoredId]);

      const detail = await getMemoDetail(adapter, "ws_restore", restoredId);
      expect(parseTableBaseDocument(detail.contentMarkdown).tables).toHaveLength(2);

      // Editing right after the restore updates the restored tables in place.
      const edited = await updateMemoRecord(adapter, "ws_restore", restoredId, {
        contentMarkdown: withTaskCell(parseTableBaseDocument(detail.contentMarkdown), "恢复后编辑"),
      }, actor, "owner");
      expect(edited.error).toBeUndefined();
      expect(headsOf(state.sqlite, restoredId)).toHaveLength(3);
      expect(recordRows(state.sqlite, "ws_restore", base.tables[0].id)).toHaveLength(1);
      expect(recordRows(state.sqlite, "ws_restore", base.tables[0].id)[0].cells_json).toContain("恢复后编辑");
      // The first workspace keeps its own copy of the same sub-table ids.
      expect(recordRows(state.sqlite, memo.workspace_id, base.tables[0].id)[0].cells_json).toContain("res_plan");
      expect(recordRows(state.sqlite, memo.workspace_id, base.tables[0].id)[0].cells_json).not.toContain("恢复后编辑");
    });
  });
}

/** Self-hosted fixture with real object storage, for the duplicate path. */
const duplicateFixture = () => {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const path of globSync("migrations/*.sql").sort()) sqlite.exec(readFileSync(path, "utf8"));
  const directory = mkdtempSync(join(tmpdir(), "edgeever-base-duplicate-"));
  cleanups.push(() => {
    sqlite.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const storage = createSelfHostedStorageAdapter(sqlite, directory);
  const auth = { kind: "user", actorType: "user", actorId: "usr_owner", workspaceId: "ws_default", scopes: [], role: "owner" };
  const context = { env: { storage }, get: (key) => (key === "auth" ? auth : undefined) };
  const notebookId = sqlite.query("SELECT id FROM notebooks WHERE workspace_id = 'ws_default' AND slug = 'inbox'").get().id;
  return { sqlite, storage, context, notebookId };
};

describe("base duplication", () => {
  test("a duplicated base gets its own tables, rows and attachment ids", async () => {
    const { sqlite, storage, context, notebookId } = duplicateFixture();
    const source = await createMemoRecord(storage.db, "ws_default", {
      notebookId, title: "Source base", contentMarkdown: "Draft",
    }, actor, "owner");
    const attachment = await createAttachmentResource(context, {
      memoId: source.id,
      filename: "plan.pdf",
      mimeType: "application/pdf",
      bytes: new TextEncoder().encode("%PDF plan"),
      actor,
    });
    const document = updateTableCell(
      addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" }),
      "rec_sample",
      "fld_files",
      [{ resourceId: attachment.id, filename: "plan.pdf", mimeType: "application/pdf", byteSize: 8 }],
    );
    const base = createTableBaseDocument({
      tables: [
        { id: "tbl_tasks", name: "任务", document },
        { id: "tbl_assets", name: "素材", document: createDefaultTableDocument() },
      ],
    });
    const saved = await updateMemoRecord(storage.db, "ws_default", source.id, {
      contentMarkdown: serializeTableBaseDocument(base),
    }, actor, "owner");
    expect(saved.error).toBeUndefined();

    const copy = await duplicateMemoRecord(context, source.id, {}, actor, "owner");

    // The copy has its own table ids, and they are the ones in its container.
    const copyBase = parseTableBaseDocument(copy.contentMarkdown);
    expect(copyBase.tables).toHaveLength(2);
    expect(copyBase.tables.map((table) => table.id)).not.toEqual(base.tables.map((table) => table.id));
    expect(copyBase.tables.every((table) => table.id.startsWith("tbl_"))).toBe(true);
    const copyHeads = headsOf(sqlite, copy.id).map((head) => head.table_id);
    expect(copyHeads).toHaveLength(3);
    expect(copyHeads).toContain(`base:${copy.id}`);
    expect(copyHeads.filter((id) => id.startsWith("tbl_"))).toEqual(copyBase.tables.map((table) => table.id).sort());

    // The attachment was copied and the copied cell points at the new resource.
    const copiedResource = sqlite.query("SELECT id FROM resources WHERE memo_id = ? AND kind = 'attachment'").get(copy.id);
    expect(copiedResource.id).not.toBe(attachment.id);
    const copyRows = copyBase.tables.flatMap((table) => recordRows(sqlite, "ws_default", table.id));
    expect(copyRows).toHaveLength(2);
    expect(copyRows.some((row) => row.cells_json.includes(copiedResource.id))).toBe(true);
    expect(copyRows.every((row) => !row.cells_json.includes(attachment.id))).toBe(true);

    // Editing the source leaves the copy alone, and both keep their own tables.
    const sourceBase = parseTableBaseDocument((await getMemoDetail(storage.db, "ws_default", source.id)).contentMarkdown);
    const edited = await updateMemoRecord(storage.db, "ws_default", source.id, {
      contentMarkdown: serializeTableBaseDocument({
        ...sourceBase,
        tables: sourceBase.tables.map((table) => table.id === base.tables[0].id
          ? {
            ...table,
            content: serializeTableDocument(updateTableCell(
              parseTableDocument(table.content), "rec_sample", "fld_files", [],
            )),
          }
          : table),
      }),
    }, actor, "owner");
    expect(edited.error).toBeUndefined();
    expect(recordRows(sqlite, "ws_default", base.tables[0].id)[0].cells_json).not.toContain(copiedResource.id);
    const copyRowsAfter = copyBase.tables.flatMap((table) => recordRows(sqlite, "ws_default", table.id));
    expect(copyRowsAfter.some((row) => row.cells_json.includes(copiedResource.id))).toBe(true);
    expect(headsOf(sqlite, source.id)).toHaveLength(3);
    expect(headsOf(sqlite, copy.id)).toHaveLength(3);
    expect(sqlite.query("SELECT memo_id FROM ee_table_heads WHERE table_id = ?").get(base.tables[0].id).memo_id).toBe(source.id);
  });

  test("a search attributes each copy's cells to the copy that owns them", async () => {
    const { sqlite, storage, context, notebookId } = duplicateFixture();
    const source = await createMemoRecord(storage.db, "ws_default", {
      notebookId, title: "Source base", contentMarkdown: "Draft",
    }, actor, "owner");
    const base = createTableBaseDocument({
      tables: [{ id: "tbl_tasks", name: "任务", document: createDefaultTableDocument() }],
    });
    const seeded = await updateMemoRecord(storage.db, "ws_default", source.id, {
      contentMarkdown: withTaskCell(base, "alpha"),
    }, actor, "owner");
    expect(seeded.error).toBeUndefined();

    const copy = await duplicateMemoRecord(context, source.id, {}, actor, "owner");
    const copyBase = parseTableBaseDocument(copy.contentMarkdown);
    const edited = await updateMemoRecord(storage.db, "ws_default", copy.id, {
      contentMarkdown: withTaskCell(copyBase, "beta"),
    }, actor, "owner");
    expect(edited.error).toBeUndefined();

    // Each cell value resolves to the note whose head owns the table that holds it.
    const hits = (query) => {
      const { sql, bindings } = sharedTableSearch(query, "ws_default");
      return sqlite.query(sql).all(...bindings);
    };
    const alpha = hits("alpha");
    expect(alpha.map((row) => row.memo_id)).toEqual([source.id]);
    expect(alpha[0].search_text).toContain("alpha");
    const beta = hits("beta");
    expect(beta.map((row) => row.memo_id)).toEqual([copy.id]);
    expect(beta[0].search_text).toContain("beta");

    // The list endpoint embeds the same search, so its page must agree.
    const listedBeta = await listMemos(storage.db, { workspaceId: "ws_default", query: "beta" });
    expect(listedBeta.memos.map((memo) => memo.id)).toEqual([copy.id]);
    const listedAlpha = await listMemos(storage.db, { workspaceId: "ws_default", query: "alpha" });
    expect(listedAlpha.memos.map((memo) => memo.id)).toEqual([source.id]);
  });
});

describe("migration 0114", () => {
  const MIGRATION = "migrations/0114_base_table_heads_workspace_unique.sql";
  const upToBefore0110 = () => {
    const sqlite = new Database(":memory:");
    sqlite.exec("PRAGMA foreign_keys = ON");
    for (const path of globSync("migrations/*.sql").sort()) {
      if (path === MIGRATION) break;
      sqlite.exec(readFileSync(path, "utf8"));
    }
    cleanups.push(() => sqlite.close());
    return sqlite;
  };
  // One table with a commit, a record, its history and a receipt — the rows a
  // rebuild has to carry across.
  const seedLegacyTable = (sqlite, memo) => {
    const header = JSON.stringify({ schemaVersion: 1, fields: [], records: [], views: [] });
    sqlite.query(
      `INSERT INTO ee_table_heads (workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json)
       VALUES (?, 'tbl_legacy', ?, 3, 2, 1, 7, ?, '[]')`,
    ).run(memo.workspace_id, memo.id, header);
    sqlite.query(
      `INSERT INTO ee_table_commits (workspace_id, table_id, revision, schema_revision, row_count, max_position, header_json, mutation_id, mutation_hash)
       VALUES (?, 'tbl_legacy', 3, 2, 1, 7, ?, 'mut_1', 'hash_1')`,
    ).run(memo.workspace_id, header);
    sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, 'tbl_legacy', 'rec_legacy', 7, 1, '{"fld_title":"Legacy cell"}', '{"fld_title":"Legacy cell"}', 'Legacy cell')`,
    ).run(memo.workspace_id);
    sqlite.query(
      `INSERT INTO ee_table_versions (workspace_id, table_id, record_id, revision, position, deleted, cells_json)
       VALUES (?, 'tbl_legacy', 'rec_legacy', 2, 7, 0, '{"fld_title":"Old"}')`,
    ).run(memo.workspace_id);
    sqlite.query(
      `INSERT INTO ee_table_memo_receipts (workspace_id, table_id, actor, mutation_id, request_hash, receipt_json)
       VALUES (?, 'tbl_legacy', 'usr_owner', 'mut_1', 'req_1', '{"revision":3}')`,
    ).run(memo.workspace_id);
    return header;
  };

  test("keeps every existing table, row and history entry when rebuilt", () => {
    const sqlite = upToBefore0110();
    const memo = seedMemo(sqlite);
    const header = seedLegacyTable(sqlite, memo);

    sqlite.exec(readFileSync(MIGRATION, "utf8"));

    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(sqlite.query("SELECT * FROM ee_table_heads WHERE table_id = 'tbl_legacy'").get()).toMatchObject({
      workspace_id: memo.workspace_id, memo_id: memo.id, revision: 3, schema_revision: 2, row_count: 1, max_position: 7,
    });
    expect(sqlite.query("SELECT * FROM ee_table_commits WHERE table_id = 'tbl_legacy'").get()).toMatchObject({
      revision: 3, row_count: 1, max_position: 7, mutation_id: "mut_1", mutation_hash: "hash_1",
    });
    expect(sqlite.query("SELECT * FROM ee_table_records WHERE table_id = 'tbl_legacy'").get()).toMatchObject({
      record_id: "rec_legacy", position: 7, created_revision: 1, search_text: "Legacy cell",
    });
    expect(sqlite.query("SELECT * FROM ee_table_versions WHERE table_id = 'tbl_legacy'").get()).toMatchObject({
      record_id: "rec_legacy", revision: 2, position: 7, deleted: 0,
    });
    expect(sqlite.query("SELECT * FROM ee_table_memo_receipts WHERE table_id = 'tbl_legacy'").get()).toMatchObject({
      actor: "usr_owner", mutation_id: "mut_1", request_hash: "req_1",
    });
    // The search index is rebuilt against the recreated records table.
    expect(sqlite.query("SELECT search_text FROM ee_table_search WHERE rowid = ?").get(
      sqlite.query("SELECT id FROM ee_table_records WHERE table_id = 'tbl_legacy'").get().id,
    ).search_text).toBe("Legacy cell");
    // `table_id` is now unique per workspace, not globally.
    expect(() => sqlite.query(
      `INSERT INTO ee_table_heads (workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json)
       VALUES (?, 'tbl_legacy', NULL, 1, 1, 0, 0, ?, '[]')`,
    ).run(memo.workspace_id, header)).toThrow(/UNIQUE constraint failed/);
    expect(() => sqlite.query(
      `INSERT INTO ee_table_heads (workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json)
       VALUES ('ws_other', 'tbl_legacy', NULL, 1, 1, 0, 0, ?, '[]')`,
    ).run(header)).not.toThrow();
  });

  // A manual recovery can leave that state. The retry must not paper over that
  // residue: the children the interrupted run already moved into their staging
  // tables are gone from under their final names, and dropping the leftover
  // `ee_table_heads_next` to "start clean" would cascade the old heads rows away
  // before the copy reads them.
  test("a partial re-run refuses instead of dropping child rows", () => {
    const sqlite = upToBefore0110();
    const memo = seedMemo(sqlite);
    seedLegacyTable(sqlite, memo);

    // Stop before the heads swap: the children already moved into their staging
    // tables and the old heads table still holds the rows.
    sqlite.exec(sqlUntil(MIGRATION, "DROP TABLE ee_table_heads;"));
    const staged = () => sqlite.query(
      `SELECT (SELECT COUNT(*) FROM ee_table_heads) AS heads,
              (SELECT COUNT(*) FROM ee_table_commits_stage) AS commits,
              (SELECT COUNT(*) FROM ee_table_records_stage) AS records,
              (SELECT COUNT(*) FROM ee_table_versions_stage) AS versions,
              (SELECT COUNT(*) FROM ee_table_memo_receipts_stage) AS receipts`,
    ).get();
    expect(staged()).toEqual({ heads: 1, commits: 1, records: 1, versions: 1, receipts: 1 });
    for (const table of ["ee_table_commits", "ee_table_records", "ee_table_versions", "ee_table_memo_receipts"]) {
      expect(sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toBeNull();
    }

    expect(() => sqlite.exec(readFileSync(MIGRATION, "utf8"))).toThrow(/ee_table_heads_next already exists/);

    // Nothing was dropped on the way to the error.
    expect(staged()).toEqual({ heads: 1, commits: 1, records: 1, versions: 1, receipts: 1 });
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(sqlite.query("SELECT record_id, search_text FROM ee_table_records_stage").get()).toEqual({
      record_id: "rec_legacy", search_text: "Legacy cell",
    });
    expect(sqlite.query("SELECT memo_id FROM ee_table_heads WHERE table_id = 'tbl_legacy'").get()).toEqual({ memo_id: memo.id });
  });
});

// The desktop applier (`crates/desktop-sidecar/src/database.rs`) applies one
// file per `unchecked_transaction()`, on a connection that never runs
// `PRAGMA foreign_keys`, and the pragma is a no-op inside a transaction: every
// migration file runs with foreign keys off. SQLite rewrites a child table's
// `REFERENCES` clause on `ALTER TABLE ... RENAME` only while foreign keys are
// on, so 0113 and 0114 must create the children under the final
// `ee_table_heads` name instead of relying on the rename to point them back.
describe("desktop applier (foreign keys off)", () => {
  const BASE_HEAD = "migrations/0113_base_table_container.sql";
  const WORKSPACE_HEAD = "migrations/0114_base_table_heads_workspace_unique.sql";
  const CHILD_TABLES = ["ee_table_commits", "ee_table_records", "ee_table_versions", "ee_table_memo_receipts"];

  const desktopSqlite = () => {
    const sqlite = new Database(":memory:");
    cleanups.push(() => sqlite.close());
    // The state the applier's connection is in: never enabled, and not
    // enableable from inside the transaction it runs each file in.
    expect(sqlite.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 0 });
    return sqlite;
  };

  /** One transaction per file, exactly what `apply_migrations` does. */
  const applyLikeDesktop = (sqlite, paths) => {
    for (const path of paths) sqlite.transaction(() => sqlite.exec(readFileSync(path, "utf8")))();
  };

  /** The parent name each child table's `REFERENCES` clause resolves to. */
  const parentsOf = (sqlite) => Object.fromEntries(CHILD_TABLES.map((table) => {
    const { sql } = sqlite.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
    return [table, sql.match(/REFERENCES\s+"?(\w+)"?/)?.[1] ?? null];
  }));

  const headersSql = (sqlite) =>
    sqlite.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ee_table_heads'").get().sql;

  const stagingTables = (sqlite) => sqlite.query(
    `SELECT name FROM sqlite_master WHERE type = 'table'
     AND (name LIKE '%\\_next' ESCAPE '\\' OR name LIKE '%\\_stage' ESCAPE '\\') ORDER BY name`,
  ).all();

  /** The pre-0113 shape: one table per note, so `table_id` is the note id. */
  const seedLegacyRows = (sqlite, memo) => {
    const header = JSON.stringify({ schemaVersion: 1, fields: [], records: [], views: [] });
    sqlite.query(
      `INSERT INTO ee_table_heads (workspace_id, table_id, revision, schema_revision, row_count, max_position, header_json, indexes_json)
       VALUES (?, ?, 3, 2, 2, 9, ?, '[]')`,
    ).run(memo.workspace_id, memo.id, header);
    sqlite.query(
      `INSERT INTO ee_table_commits (workspace_id, table_id, revision, schema_revision, row_count, max_position, header_json, mutation_id, mutation_hash)
       VALUES (?, ?, 3, 2, 2, 9, ?, 'mut_1', 'hash_1')`,
    ).run(memo.workspace_id, memo.id, header);
    sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, ?, 'rec_a', 1, 1, '{"f":1}', '{"f":1}', 'Legacy alpha'), (?, ?, 'rec_b', 2, 1, '{"f":2}', '{"f":2}', 'Legacy beta')`,
    ).run(memo.workspace_id, memo.id, memo.workspace_id, memo.id);
    sqlite.query(
      `INSERT INTO ee_table_versions (workspace_id, table_id, record_id, revision, position, deleted, cells_json)
       VALUES (?, ?, 'rec_a', 1, 1, 0, '{"f":1}'), (?, ?, 'rec_b', 1, 2, 0, '{"f":2}')`,
    ).run(memo.workspace_id, memo.id, memo.workspace_id, memo.id);
    sqlite.query(
      `INSERT INTO ee_table_memo_receipts (workspace_id, table_id, actor, mutation_id, request_hash, receipt_json)
       VALUES (?, ?, 'usr_owner', 'mut_1', 'req_1', '{"revision":3}')`,
    ).run(memo.workspace_id, memo.id);
  };

  /** One row in each child table under `tableId`, the way a base write leaves them. */
  const seedChildRows = (sqlite, workspaceId, tableId, suffix) => {
    const header = JSON.stringify(createDefaultTableDocument());
    sqlite.query(
      `INSERT INTO ee_table_commits (workspace_id, table_id, revision, schema_revision, row_count, max_position, header_json, mutation_id, mutation_hash)
       VALUES (?, ?, 1, 1, 1, 1, ?, ?, ?)`,
    ).run(workspaceId, tableId, header, `mut_${suffix}`, `hash_${suffix}`);
    sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, ?, ?, 1, 1, '{"fld_name":"desktop"}', '{"fld_name":"desktop"}', 'desktop')`,
    ).run(workspaceId, tableId, `rec_${suffix}`);
    sqlite.query(
      `INSERT INTO ee_table_versions (workspace_id, table_id, record_id, revision, position, deleted, cells_json)
       VALUES (?, ?, ?, 1, 1, 0, '{"fld_name":"desktop"}')`,
    ).run(workspaceId, tableId, `rec_${suffix}`);
    sqlite.query(
      `INSERT INTO ee_table_memo_receipts (workspace_id, table_id, actor, mutation_id, request_hash, receipt_json)
       VALUES (?, ?, 'usr_owner', ?, 'req_1', '{"revision":1}')`,
    ).run(workspaceId, tableId, `mut_${suffix}`);
  };

  /**
   * A full desktop run over data written before 0113 plus one base written
   * after it: a container, two sub-tables, and a row in all four child tables
   * under each of the three. The pre-0113 table lives in a sibling note so the
   * base note itself owns exactly the container and its two sub-tables.
   */
  const desktopBaseRun = (stopAfter) => {
    const sqlite = desktopSqlite();
    const paths = globSync("migrations/*.sql").sort();
    applyLikeDesktop(sqlite, paths.slice(0, paths.indexOf(BASE_HEAD)));
    const memo = seedMemo(sqlite);
    seedLegacyRows(sqlite, seedSiblingMemo(sqlite, memo.workspace_id));
    // 0113 can only carry the pre-0115 columns, like the released file it
    // replaces, so a replay is measured on a chain that stops before 0115.
    const rest = stopAfter ? paths.slice(0, paths.indexOf(stopAfter) + 1) : paths;
    applyLikeDesktop(sqlite, rest.slice(rest.indexOf(BASE_HEAD)));

    const containerId = SharedTableStore.baseContainerId(memo.id);
    const header = JSON.stringify(createDefaultTableDocument());
    const container = JSON.stringify({
      schemaVersion: 1,
      fields: [],
      records: [],
      views: [],
      base: {
        tables: [{ id: "tbl_tasks", name: "任务" }, { id: "tbl_assets", name: "素材" }],
        activeTableId: "tbl_tasks",
      },
    });
    const insert = sqlite.query(
      `INSERT INTO ee_table_heads (workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json)
       VALUES (?, ?, ?, 1, 1, 0, 0, ?, '[]')`,
    );
    insert.run(memo.workspace_id, containerId, memo.id, container);
    insert.run(memo.workspace_id, "tbl_tasks", memo.id, header);
    insert.run(memo.workspace_id, "tbl_assets", memo.id, header);
    for (const [tableId, suffix] of [[containerId, "container"], ["tbl_tasks", "tasks"], ["tbl_assets", "assets"]]) {
      seedChildRows(sqlite, memo.workspace_id, tableId, suffix);
    }
    return { sqlite, memo, containerId };
  };

  test("a full run leaves every child on ee_table_heads and foreign_key_check clean", async () => {
    const { sqlite, memo, containerId } = desktopBaseRun();

    // Nothing in the chain turned foreign keys on: a file's own `PRAGMA
    // foreign_keys = ON` is a no-op inside the applier's transaction.
    expect(sqlite.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 0 });
    expect(parentsOf(sqlite)).toEqual({
      ee_table_commits: "ee_table_heads",
      ee_table_records: "ee_table_heads",
      ee_table_versions: "ee_table_heads",
      ee_table_memo_receipts: "ee_table_heads",
    });
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(stagingTables(sqlite)).toEqual([]);

    // 0114's shape: workspace-scoped uniqueness, no inline `table_id ... UNIQUE`,
    // and a `memo_id` that may stay NULL.
    expect(headersSql(sqlite)).toContain("PRIMARY KEY(workspace_id,table_id)");
    expect(headersSql(sqlite)).not.toContain("table_id TEXT NOT NULL UNIQUE");
    expect(() => sqlite.query(
      `INSERT INTO ee_table_heads (workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json)
       VALUES (?, 'tbl_unowned', NULL, 1, 1, 0, 0, ?, '[]')`,
    ).run(memo.workspace_id, JSON.stringify(createDefaultTableDocument()))).not.toThrow();

    // The rows written before 0113 came across the rebuild, search index included.
    expect(tableRowCounts(sqlite)).toEqual({
      ee_table_heads: 5, ee_table_commits: 4, ee_table_records: 5,
      ee_table_versions: 5, ee_table_memo_receipts: 4, ee_table_search: 5,
    });
    expect(sqlite.query("SELECT COUNT(*) AS n FROM ee_table_search WHERE ee_table_search MATCH 'Legacy'").get().n).toBe(2);

    // With foreign keys on, a legal write resolves the parent instead of raising
    // `no such table: main.ee_table_heads_next`, and a row whose parent is
    // missing is rejected by the reference itself.
    sqlite.exec("PRAGMA foreign_keys = ON");
    expect(() => sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, 'tbl_tasks', 'rec_new', 2, 1, '{"fld_name":"new"}', '{"fld_name":"new"}', 'new')`,
    ).run(memo.workspace_id)).not.toThrow();
    expect(() => sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, 'tbl_missing', 'rec_orphan', 1, 1, '{}', '{}', 'orphan')`,
    ).run(memo.workspace_id)).toThrow(/FOREIGN KEY constraint failed/);

    // And the store reads the container and its sub-tables back off that schema.
    const store = new SharedTableStore(new D1DatabaseShim(sqlite));
    expect(await store.readBaseContainer(memo.workspace_id, memo.id)).toMatchObject({
      tables: [{ id: "tbl_tasks", name: "任务" }, { id: "tbl_assets", name: "素材" }],
      activeTableId: "tbl_tasks",
    });
    expect((await store.memoHeads(memo.workspace_id, memo.id)).map((head) => head.table_id))
      .toEqual(["tbl_assets", "tbl_tasks"]);
    expect(recordRows(sqlite, memo.workspace_id, "tbl_tasks")).toMatchObject([
      { table_id: "tbl_tasks", record_id: "rec_new" },
      { table_id: "tbl_tasks", record_id: "rec_tasks" },
    ]);
    expect(await store.head(memo.workspace_id, containerId)).toMatchObject({ memo_id: memo.id });
  });

  test("a replay of 0113 keeps every child on ee_table_heads instead of orphaning it", () => {
    const { sqlite } = desktopBaseRun(WORKSPACE_HEAD);
    const before = tableRowCounts(sqlite);
    // A replay of an already completed run is still unsupported (the backfill
    // rewrites `memo_id = table_id`, which no `tbl_...` sub-table can satisfy),
    // but it must not also repoint the children at a parent that does not exist:
    // that turned one broken owner into a violation on every child row.
    expect(sqlite.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 0 });
    sqlite.transaction(() => sqlite.exec(readFileSync(BASE_HEAD, "utf8")))();

    expect(parentsOf(sqlite)).toEqual({
      ee_table_commits: "ee_table_heads",
      ee_table_records: "ee_table_heads",
      ee_table_versions: "ee_table_heads",
      ee_table_memo_receipts: "ee_table_heads",
    });
    expect(tableRowCounts(sqlite)).toEqual(before);
    // Only the heads the backfill rewrote are reported; not one child row is.
    expect(foreignKeyViolationCounts(sqlite)).toEqual({ ee_table_heads: 3 });
    expect(stagingTables(sqlite)).toEqual([]);

    // The children are still usable once foreign keys come back on.
    sqlite.exec("PRAGMA foreign_keys = ON");
    expect(() => sqlite.query(
      `INSERT INTO ee_table_versions (workspace_id, table_id, record_id, revision, position, deleted, cells_json)
       VALUES (?, 'tbl_assets', 'rec_late', 2, 1, 0, '{}')`,
    ).run(sqlite.query("SELECT workspace_id FROM ee_table_heads WHERE table_id = 'tbl_assets'").get().workspace_id)).not.toThrow();
  });
});

// Record timestamps back the system `createdTime` / `updatedTime` fields. The
// body is only a projection, so a base rebuilt from shared storage reads them
// from `ee_table_records` / `ee_table_versions` (migration 0115).
const CREATED_AT = "2026-01-02T03:04:05.000Z";
const UPDATED_AT = "2026-01-09T10:11:12.000Z";

/** A base whose single record carries exactly `timestamps` and the given text cell. */
const timestampedMarkdown = (timestamps, value = "带时间戳") => {
  const document = updateTableCell(createDefaultTableDocument(), "rec_sample", "fld_name", value);
  return serializeTableBaseDocument(createTableBaseDocument({
    tables: [{
      id: "tbl_timestamps",
      name: "时间",
      document: {
        ...document,
        // `updateTableCell` stamps `updatedAt` with the clock; the cases below
        // need exact values, and an empty `timestamps` means "no timestamp".
        records: document.records.map((record) => {
          const { createdAt, updatedAt, ...rest } = record;
          return { ...rest, ...timestamps };
        }),
      },
    }],
  }));
};

const recordOf = (markdown) => parseTableDocument(parseTableBaseDocument(markdown).tables[0].content).records[0];

describe("record timestamps", () => {
  for (const backend of backends) {
    test(`${backend.name}: a base keeps record timestamps through shared storage`, async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const memo = seedMemo(state.sqlite);
      const store = new SharedTableStore(adapter);

      const saved = await updateMemoRecord(adapter, memo.workspace_id, memo.id, {
        contentMarkdown: timestampedMarkdown({ createdAt: CREATED_AT, updatedAt: CREATED_AT }),
      }, actor, "owner");
      expect(saved.error).toBeUndefined();
      expect(await store.snapshot(memo.workspace_id, "tbl_timestamps")).toMatchObject({
        records: [{ id: "rec_sample", createdAt: CREATED_AT, updatedAt: CREATED_AT }],
      });

      // A body projection that lags behind storage is rebuilt from the tables,
      // so the timestamps have to be readable from there alone.
      state.sqlite.query("UPDATE memo_contents SET content_markdown = ? WHERE memo_id = ?")
        .run(timestampedMarkdown({}), memo.id);
      const rebuilt = await readBaseDocument(store, memo.workspace_id, memo.id);
      expect(rebuilt.incomplete).toBe(false);
      expect(recordOf(serializeTableBaseDocument(rebuilt.document))).toMatchObject({
        id: "rec_sample", createdAt: CREATED_AT, updatedAt: CREATED_AT,
      });
      const detail = await getMemoDetail(adapter, memo.workspace_id, memo.id);
      expect(recordOf(detail.contentMarkdown)).toMatchObject({
        id: "rec_sample", createdAt: CREATED_AT, updatedAt: CREATED_AT,
      });

      // An edit keeps the creation time and moves the update time, in the
      // current table and in the revision history.
      const edited = await saveBase(adapter, memo, {
        contentMarkdown: timestampedMarkdown({ createdAt: CREATED_AT, updatedAt: UPDATED_AT }, "改过"),
      });
      expect(edited.error).toBeUndefined();
      expect(await store.snapshot(memo.workspace_id, "tbl_timestamps")).toMatchObject({
        records: [{ id: "rec_sample", cells: { fld_name: "改过" }, createdAt: CREATED_AT, updatedAt: UPDATED_AT }],
      });
      expect(await store.snapshot(memo.workspace_id, "tbl_timestamps", 1)).toMatchObject({
        records: [{ id: "rec_sample", cells: { fld_name: "带时间戳" }, createdAt: CREATED_AT, updatedAt: CREATED_AT }],
      });

      // A write that carries no timestamps (a partial mutation, an older client)
      // must not clear the ones already stored.
      const plain = await saveBase(adapter, memo, { contentMarkdown: timestampedMarkdown({}, "再改") });
      expect(plain.error).toBeUndefined();
      expect(await store.snapshot(memo.workspace_id, "tbl_timestamps")).toMatchObject({
        records: [{ id: "rec_sample", cells: { fld_name: "再改" }, createdAt: CREATED_AT, updatedAt: UPDATED_AT }],
      });
      expect(recordOf((await getMemoDetail(adapter, memo.workspace_id, memo.id)).contentMarkdown)).toMatchObject({
        id: "rec_sample", createdAt: CREATED_AT, updatedAt: UPDATED_AT,
      });
    });
  }
});

describe("migration 0115", () => {
  const MIGRATION = "migrations/0115_table_record_timestamps.sql";
  const upToBefore0111 = () => {
    const sqlite = new Database(":memory:");
    sqlite.exec("PRAGMA foreign_keys = ON");
    for (const path of globSync("migrations/*.sql").sort()) {
      if (path === MIGRATION) break;
      sqlite.exec(readFileSync(path, "utf8"));
    }
    cleanups.push(() => sqlite.close());
    return sqlite;
  };

  test("adds the timestamp columns without disturbing the rows already stored", () => {
    const sqlite = upToBefore0111();
    const memo = seedMemo(sqlite);
    const header = JSON.stringify({ schemaVersion: 1, fields: [], records: [], views: [] });
    sqlite.query(
      `INSERT INTO ee_table_heads (workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json)
       VALUES (?, 'tbl_legacy', ?, 1, 1, 1, 3, ?, '[]')`,
    ).run(memo.workspace_id, memo.id, header);
    sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, 'tbl_legacy', 'rec_legacy', 3, 1, '{"fld_name":"Legacy"}', '{"fld_name":"Legacy"}', 'Legacy')`,
    ).run(memo.workspace_id);
    sqlite.query(
      `INSERT INTO ee_table_versions (workspace_id, table_id, record_id, revision, position, deleted, cells_json)
       VALUES (?, 'tbl_legacy', 'rec_legacy', 1, 3, 0, '{"fld_name":"Legacy"}')`,
    ).run(memo.workspace_id);

    sqlite.exec(readFileSync(MIGRATION, "utf8"));

    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
    // Rows written before the migration keep their data and read no timestamp,
    // so the system fields stay empty instead of inventing a value.
    expect(sqlite.query("SELECT * FROM ee_table_records WHERE table_id = 'tbl_legacy'").get()).toMatchObject({
      record_id: "rec_legacy", position: 3, created_revision: 1, search_text: "Legacy",
      created_at: null, updated_at: null,
    });
    expect(sqlite.query("SELECT * FROM ee_table_versions WHERE table_id = 'tbl_legacy'").get()).toMatchObject({
      record_id: "rec_legacy", revision: 1, deleted: 0, created_at: null, updated_at: null,
    });
    // The search index still points at the row it was built for.
    expect(sqlite.query("SELECT search_text FROM ee_table_search WHERE rowid = ?").get(
      sqlite.query("SELECT id FROM ee_table_records WHERE table_id = 'tbl_legacy'").get().id,
    ).search_text).toBe("Legacy");
    // The columns accept a value on the next write.
    sqlite.query("UPDATE ee_table_records SET created_at = ?, updated_at = ? WHERE record_id = 'rec_legacy'")
      .run(CREATED_AT, UPDATED_AT);
    expect(sqlite.query("SELECT created_at, updated_at FROM ee_table_records WHERE record_id = 'rec_legacy'").get())
      .toEqual({ created_at: CREATED_AT, updated_at: UPDATED_AT });
  });
});

// 0113 rebuilds five tables. A manual recovery can leave its `*_next` copies
// behind, and the copy is then the only place some rows exist. The file
// recreates the source table a failed attempt already dropped and folds it back
// in, so a replay continues from any boundary instead of deleting the rows it
// was about to move.
describe("migration 0113", () => {
  const MIGRATION = "migrations/0113_base_table_container.sql";
  const upToBefore0109 = () => {
    const sqlite = new Database(":memory:");
    sqlite.exec("PRAGMA foreign_keys = ON");
    for (const path of globSync("migrations/*.sql").sort()) {
      if (path === MIGRATION) break;
      sqlite.exec(readFileSync(path, "utf8"));
    }
    cleanups.push(() => sqlite.close());
    return sqlite;
  };
  // The pre-0113 shape: one table per note, so `table_id` is the note id.
  const seedLegacyTable = (sqlite, memo) => {
    const header = JSON.stringify({ schemaVersion: 1, fields: [], records: [], views: [] });
    sqlite.query(
      `INSERT INTO ee_table_heads (workspace_id, table_id, revision, schema_revision, row_count, max_position, header_json, indexes_json)
       VALUES (?, ?, 3, 2, 2, 9, ?, '[]')`,
    ).run(memo.workspace_id, memo.id, header);
    sqlite.query(
      `INSERT INTO ee_table_commits (workspace_id, table_id, revision, schema_revision, row_count, max_position, header_json, mutation_id, mutation_hash)
       VALUES (?, ?, 3, 2, 2, 9, ?, 'mut_1', 'hash_1')`,
    ).run(memo.workspace_id, memo.id, header);
    sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, ?, 'rec_a', 1, 1, '{"f":1}', '{"f":1}', 'Legacy alpha')`,
    ).run(memo.workspace_id, memo.id);
    sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, ?, 'rec_b', 2, 1, '{"f":2}', '{"f":2}', 'Legacy beta')`,
    ).run(memo.workspace_id, memo.id);
    sqlite.query(
      `INSERT INTO ee_table_versions (workspace_id, table_id, record_id, revision, position, deleted, cells_json)
       VALUES (?, ?, 'rec_a', 1, 1, 0, '{"f":1}'), (?, ?, 'rec_b', 1, 2, 0, '{"f":2}')`,
    ).run(memo.workspace_id, memo.id, memo.workspace_id, memo.id);
    sqlite.query(
      `INSERT INTO ee_table_memo_receipts (workspace_id, table_id, actor, mutation_id, request_hash, receipt_json)
       VALUES (?, ?, 'usr_owner', 'mut_1', 'req_1', '{"revision":3}')`,
    ).run(memo.workspace_id, memo.id);
  };

  test("a half-applied run can be replayed", () => {
    const reference = upToBefore0109();
    seedLegacyTable(reference, seedMemo(reference));
    reference.exec(readFileSync(MIGRATION, "utf8"));

    const sqlite = upToBefore0109();
    const memo = seedMemo(sqlite);
    seedLegacyTable(sqlite, memo);
    // Stop right after the records table is dropped: its rows now only live in
    // `ee_table_records_stage`, and the search index points at a missing table.
    sqlite.exec(sqlUntil(MIGRATION, "DROP TABLE ee_table_records;", { include: true }));
    expect(sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ee_table_records'").get()).toBeNull();
    expect(sqlite.query("SELECT COUNT(*) AS n FROM ee_table_records_stage").get().n).toBe(2);

    sqlite.exec(readFileSync(MIGRATION, "utf8"));

    expect(tableRowCounts(sqlite)).toEqual(tableRowCounts(reference));
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(sqlite.query("SELECT table_id, memo_id FROM ee_table_heads").all()).toEqual([{ table_id: memo.id, memo_id: memo.id }]);
    expect(sqlite.query("SELECT COUNT(*) AS n FROM ee_table_search WHERE ee_table_search MATCH 'Legacy'").get().n).toBe(2);
    // The replay leaves the next migration a clean schema to rebuild.
    sqlite.exec(readFileSync("migrations/0114_base_table_heads_workspace_unique.sql", "utf8"));
    expect(tableRowCounts(sqlite)).toEqual(tableRowCounts(reference));
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  // The case above replays a run that stopped in the middle, which is the only
  // replay 0113 supports. A run that already *completed* must not be replayed at
  // all: the heads copy writes `memo_id` as NULL and then backfills
  // `memo_id = table_id`, but a `tbl_...` sub-table written after 0113 has no
  // `memos` row to attach to. The two cases below pin what each applier leaves
  // behind ("0113 and 0114 applied, 0115 not" on this tree) so the N+1 foreign
  // key violations and the 409 they cause cannot come back silently.
  /** A completed 0113 + 0114 run holding one base: a container and two sub-tables. */
  const completedBaseRun = () => {
    const sqlite = upToBefore0109();
    sqlite.exec(readFileSync(MIGRATION, "utf8"));
    sqlite.exec(readFileSync("migrations/0114_base_table_heads_workspace_unique.sql", "utf8"));
    const memo = seedMemo(sqlite);
    const header = JSON.stringify(createDefaultTableDocument());
    // The shape `planBaseContainer` writes, with two sub-tables for the note.
    const container = JSON.stringify({
      schemaVersion: 1,
      fields: [],
      records: [],
      views: [],
      base: {
        tables: [{ id: "tbl_tasks", name: "任务" }, { id: "tbl_assets", name: "素材" }],
        activeTableId: "tbl_tasks",
      },
    });
    const insert = sqlite.query(
      `INSERT INTO ee_table_heads (
         workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json
       ) VALUES (?, ?, ?, 1, 1, 0, 0, ?, '[]')`,
    );
    insert.run(memo.workspace_id, SharedTableStore.baseContainerId(memo.id), memo.id, container);
    insert.run(memo.workspace_id, "tbl_tasks", memo.id, header);
    insert.run(memo.workspace_id, "tbl_assets", memo.id, header);
    return { sqlite, memo };
  };

  /** One row in each child table under `tableId`, the way a base write leaves them. */
  const seedChildRows = (sqlite, workspaceId, tableId, suffix) => {
    const header = JSON.stringify(createDefaultTableDocument());
    sqlite.query(
      `INSERT INTO ee_table_commits (workspace_id, table_id, revision, schema_revision, row_count, max_position, header_json, mutation_id, mutation_hash)
       VALUES (?, ?, 1, 1, 1, 1, ?, ?, ?)`,
    ).run(workspaceId, tableId, header, `mut_${suffix}`, `hash_${suffix}`);
    sqlite.query(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, ?, ?, 1, 1, '{"fld_name":"shared"}', '{"fld_name":"shared"}', 'shared')`,
    ).run(workspaceId, tableId, `rec_${suffix}`);
    sqlite.query(
      `INSERT INTO ee_table_versions (workspace_id, table_id, record_id, revision, position, deleted, cells_json)
       VALUES (?, ?, ?, 1, 1, 0, '{"fld_name":"shared"}')`,
    ).run(workspaceId, tableId, `rec_${suffix}`);
    sqlite.query(
      `INSERT INTO ee_table_memo_receipts (workspace_id, table_id, actor, mutation_id, request_hash, receipt_json)
       VALUES (?, ?, 'usr_owner', ?, 'req_1', '{"revision":1}')`,
    ).run(workspaceId, tableId, `mut_${suffix}`);
  };

  /**
   * A completed 0113 + 0114 run whose two workspaces reuse one sub-table id,
   * each with a container head and a row in all four child tables. 0113 made
   * `table_id` globally unique and 0114 only scoped it per workspace, so a
   * replay of 0113 can keep just one of the two `tbl_shared` heads.
   */
  const sharedTableRun = () => {
    const sqlite = upToBefore0109();
    sqlite.exec(readFileSync(MIGRATION, "utf8"));
    sqlite.exec(readFileSync("migrations/0114_base_table_heads_workspace_unique.sql", "utf8"));
    const memoA = seedMemo(sqlite);
    seedWorkspace(sqlite, "ws_two");
    const memoB = seedSiblingMemo(sqlite, "ws_two");
    const header = JSON.stringify(createDefaultTableDocument());
    const container = JSON.stringify({
      schemaVersion: 1,
      fields: [],
      records: [],
      views: [],
      base: { tables: [{ id: "tbl_shared", name: "共享" }], activeTableId: "tbl_shared" },
    });
    const insert = sqlite.query(
      `INSERT INTO ee_table_heads (
         workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json
       ) VALUES (?, ?, ?, 1, 1, 1, 1, ?, '[]')`,
    );
    insert.run(memoA.workspace_id, SharedTableStore.baseContainerId(memoA.id), memoA.id, container);
    insert.run(memoB.workspace_id, SharedTableStore.baseContainerId(memoB.id), memoB.id, container);
    insert.run(memoA.workspace_id, "tbl_shared", memoA.id, header);
    insert.run(memoB.workspace_id, "tbl_shared", memoB.id, header);
    seedChildRows(sqlite, memoA.workspace_id, "tbl_shared", "one");
    seedChildRows(sqlite, memoB.workspace_id, "tbl_shared", "two");
    return { sqlite, memoA, memoB };
  };

  const replay0109 = (sqlite) => sqlite.transaction(() => sqlite.exec(readFileSync(MIGRATION, "utf8")))();

  const headOwners = (sqlite) =>
    sqlite.query("SELECT table_id, memo_id FROM ee_table_heads ORDER BY table_id").all();

  // The read path of the store is adapter independent; the D1 shim already in
  // this file drives it without a temporary resources directory.
  const storeOf = (sqlite) => new SharedTableStore(new D1DatabaseShim(sqlite));

  test("a replay after a completed run rewrites every owner with foreign keys off (desktop applier)", async () => {
    const { sqlite, memo } = completedBaseRun();
    // The desktop applier (`crates/desktop-sidecar/src/database.rs`) never turns
    // `PRAGMA foreign_keys` on, so the backfill succeeds and writes each table
    // id into its own `memo_id`.
    sqlite.exec("PRAGMA foreign_keys = OFF");
    replay0109(sqlite);

    // One container plus two sub-tables: N+1 rows the `memos` table cannot satisfy.
    // Assert both the total and the split, so a child-row violation added later
    // cannot hide behind a filter on `ee_table_heads`.
    const violations = sqlite.query("PRAGMA foreign_key_check").all();
    expect(violations).toHaveLength(3);
    expect(foreignKeyViolationCounts(sqlite)).toEqual({ ee_table_heads: 3 });
    expect(headOwners(sqlite)).toEqual([
      { table_id: `base:${memo.id}`, memo_id: `base:${memo.id}` },
      { table_id: "tbl_assets", memo_id: "tbl_assets" },
      { table_id: "tbl_tasks", memo_id: "tbl_tasks" },
    ]);

    sqlite.exec("PRAGMA foreign_keys = ON");
    const store = storeOf(sqlite);
    // `planMemoBase` reads the head's `memo_id` before it plans the container, so
    // the save dies on the ownership check instead of taking the table over.
    const conflict = await store
      .planMemoBase(
        memo.workspace_id,
        memo.id,
        [
          { id: "tbl_tasks", document: createDefaultTableDocument() },
          { id: "tbl_assets", document: createDefaultTableDocument() },
        ],
        { tables: [{ id: "tbl_tasks", name: "任务" }], activeTableId: "tbl_tasks" },
      )
      .then(() => null, (error) => error);
    expect(conflict?.code).toBe("table_ownership_conflict");
    expect(conflict?.status).toBe(409);

    // Only the owner was rewritten: the container still lists both tables, so
    // this is a broken owner, not lost data.
    expect(await store.readBaseContainer(memo.workspace_id, memo.id)).toMatchObject({
      tables: [{ id: "tbl_tasks", name: "任务" }, { id: "tbl_assets", name: "素材" }],
      activeTableId: "tbl_tasks",
    });
  });

  test("a replay of 0113 drops the workspace-scoped uniqueness that 0114 added", () => {
    const { sqlite } = completedBaseRun();
    const headSql = () =>
      sqlite.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ee_table_heads'").get().sql;
    // 0114 dropped the old inline `table_id ... UNIQUE` and kept only the
    // composite key.
    expect(headSql()).toContain("PRIMARY KEY(workspace_id,table_id)");
    expect(headSql()).not.toContain("table_id TEXT NOT NULL UNIQUE");
    sqlite.exec("PRAGMA foreign_keys = OFF");
    replay0109(sqlite);
    // 0113 rebuilds the head with the inline constraint it predates 0114 with,
    // so replaying it brings back global uniqueness: a second workspace can no
    // longer reuse a table id, which is what silently dropped tables before 0114.
    expect(headSql()).toContain("table_id TEXT NOT NULL UNIQUE");
  });

  test("replaying 0114 with dangling owners and foreign keys on empties the tables", () => {
    const { sqlite, memo } = completedBaseRun();
    seedChildRows(sqlite, memo.workspace_id, "tbl_tasks", "one");
    sqlite.exec("PRAGMA foreign_keys = OFF");
    replay0109(sqlite);
    // The replay keeps the rows; it is the 0114 retry below that loses them.
    expect(tableRowCounts(sqlite)).toMatchObject({
      ee_table_heads: 3, ee_table_commits: 1, ee_table_records: 1,
      ee_table_versions: 1, ee_table_memo_receipts: 1,
    });
    sqlite.exec("PRAGMA foreign_keys = ON");
    // The documented recovery warning: this shape has no `*_next` residue, so
    // 0114's already-exists guard does not fire, and the foreign key silently
    // drops the copy instead of stopping the run. Every child copy is dropped
    // too, because each single `INSERT ... SELECT` loses all of its rows to the
    // same empty heads table.
    sqlite.exec(readFileSync("migrations/0114_base_table_heads_workspace_unique.sql", "utf8"));
    expect(tableRowCounts(sqlite)).toEqual({
      ee_table_heads: 0, ee_table_commits: 0, ee_table_records: 0,
      ee_table_versions: 0, ee_table_memo_receipts: 0, ee_table_search: 0,
    });
    // And nothing reveals it afterwards.
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  test("a replay with two workspaces sharing a table id drops the second workspace and every child row", () => {
    const { sqlite, memoA, memoB } = sharedTableRun();
    // The self-hosted applier runs the whole file with `PRAGMA foreign_keys` on:
    // the heads copy drops the duplicate `tbl_shared`, the backfill then fails
    // for every row, and each child copy is skipped as a single statement.
    let failure;
    try {
      replay0109(sqlite);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeUndefined();

    expect(tableRowCounts(sqlite)).toEqual({
      ee_table_heads: 3, ee_table_commits: 0, ee_table_records: 0,
      ee_table_versions: 0, ee_table_memo_receipts: 0, ee_table_search: 0,
    });
    const owners = sqlite.query(
      "SELECT workspace_id, table_id, memo_id FROM ee_table_heads ORDER BY table_id, workspace_id",
    ).all();
    expect(owners.map((row) => row.table_id)).toEqual([
      `base:${memoA.id}`, `base:${memoB.id}`, "tbl_shared",
    ].sort());
    // The backfill raised, so not a single owner was rewritten.
    expect(owners.every((row) => row.memo_id === null)).toBe(true);
    // Only one `tbl_shared` survived, and it is not `ws_two`'s.
    expect(owners.filter((row) => row.table_id === "tbl_shared")).toHaveLength(1);
    expect(owners.some((row) => row.workspace_id === "ws_two" && row.table_id === "tbl_shared")).toBe(false);
    // The dropped rows leave no violation to find.
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  test("a replay with two workspaces sharing a table id orphans every child row with foreign keys off (desktop applier)", () => {
    const { sqlite, memoA, memoB } = sharedTableRun();
    // The desktop applier never turns `PRAGMA foreign_keys` on.
    sqlite.exec("PRAGMA foreign_keys = OFF");
    replay0109(sqlite);

    // The rows survive, but the duplicate head does not.
    expect(tableRowCounts(sqlite)).toEqual({
      ee_table_heads: 3, ee_table_commits: 2, ee_table_records: 2,
      ee_table_versions: 2, ee_table_memo_receipts: 2, ee_table_search: 2,
    });
    const owners = sqlite.query(
      "SELECT workspace_id, table_id, memo_id FROM ee_table_heads ORDER BY table_id, workspace_id",
    ).all();
    expect(owners.map((row) => row.table_id)).toEqual([
      `base:${memoA.id}`, `base:${memoB.id}`, "tbl_shared",
    ].sort());
    expect(owners.some((row) => row.workspace_id === "ws_two" && row.table_id === "tbl_shared")).toBe(false);

    // Measured: 3 heads plus 4 child rows — exactly the rows of the workspace
    // whose head the rebuild dropped. The children still reference the real
    // `ee_table_heads`, so `ws_one`'s rows keep a resolvable parent and only
    // `ws_two`'s are reported. (Before the migrations built the children under
    // the final parent name, every child row was reported here because the
    // enclosing `REFERENCES ee_table_heads_next` name resolved to nothing.)
    const violations = sqlite.query("PRAGMA foreign_key_check").all();
    expect(violations).toHaveLength(7);
    expect(foreignKeyViolationCounts(sqlite)).toEqual({
      ee_table_heads: 3, ee_table_commits: 1, ee_table_records: 1,
      ee_table_versions: 1, ee_table_memo_receipts: 1,
    });

    // Replaying 0114 does not clean the orphans up: it rebuilds the same child
    // tables and renames the heads with foreign keys still off.
    sqlite.exec(readFileSync("migrations/0114_base_table_heads_workspace_unique.sql", "utf8"));
    expect(tableRowCounts(sqlite)).toEqual({
      ee_table_heads: 3, ee_table_commits: 2, ee_table_records: 2,
      ee_table_versions: 2, ee_table_memo_receipts: 2, ee_table_search: 2,
    });
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toHaveLength(7);
  });

  test("a replay after a completed run leaves every owner NULL with foreign keys on (self-hosted applier)", async () => {
    const { sqlite, memo } = completedBaseRun();
    // The self-hosted applier (`scripts/self-hosted-server.mjs`) turns
    // `PRAGMA foreign_keys` on and runs the whole file through Bun's `db.exec()`
    // inside one transaction: the backfill raises, that one statement is
    // dropped, and the rest of the file still runs.
    let failure;
    try {
      replay0109(sqlite);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeUndefined();
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
    // Measured: the backfill never ran for any row, so the container keeps NULL
    // too, not just the sub-tables the design doc describes.
    expect(headOwners(sqlite)).toEqual([
      { table_id: `base:${memo.id}`, memo_id: null },
      { table_id: "tbl_assets", memo_id: null },
      { table_id: "tbl_tasks", memo_id: null },
    ]);

    const store = storeOf(sqlite);
    // Readers fall back to `COALESCE(memo_id, table_id)`, which now resolves to a
    // `tbl_...` id no note owns: the container still answers by its table id,
    // but the note no longer owns a single sub-table.
    expect(await store.readBaseContainer(memo.workspace_id, memo.id)).toMatchObject({
      tables: [{ id: "tbl_tasks", name: "任务" }, { id: "tbl_assets", name: "素材" }],
      activeTableId: "tbl_tasks",
    });
    expect(await store.memoHeads(memo.workspace_id, memo.id)).toEqual([]);
  });
});

/**
 * A base whose first table carries a named view with a sort, so shared storage
 * creates an index for it; the second table stays plain.
 */
const sortedBaseMarkdown = () => {
  const plain = createDefaultTableDocument();
  const base = createTableBaseDocument({
    tables: [
      {
        id: "tbl_sorted",
        name: "排序",
        document: {
          schemaVersion: 2,
          fields: plain.fields,
          records: plain.records,
          views: [{ id: "view_sorted", name: "按名称", match: "all", filters: [], sorts: [{ fieldId: "fld_name", direction: "asc" }] }],
        },
      },
      { id: "tbl_plain", name: "普通", document: createDefaultTableDocument() },
    ],
  });
  return { base, markdown: serializeTableBaseDocument(base) };
};

/** The `ee_table_view_*` indexes storage currently holds. */
const viewIndexNames = (sqlite) => sqlite
  .query("SELECT name FROM sqlite_schema WHERE type = 'index' AND name GLOB 'ee_table_view_*' ORDER BY name")
  .all()
  .map((row) => row.name);

/** Rewrites the first table so its attachment cell no longer references a file. */
const withoutTaskAttachment = (base) => serializeTableBaseDocument({
  ...base,
  tables: base.tables.map((table, index) => index === 0 ? {
    ...table,
    content: serializeTableDocument(updateTableCell(parseTableDocument(table.content), "rec_sample", "fld_files", [])),
  } : table),
});

for (const backend of backends) {
  describe(`base storage incomplete · ${backend.name}`, () => {
    test("a half-written table is repaired by the next save and cannot be dropped by a stale body", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, markdown } = await arrange(adapter, state.sqlite);
      // A save interrupted between the head write and the row writes: the head
      // claims one row more than storage ever received.
      state.sqlite
        .query("UPDATE ee_table_heads SET row_count = row_count + 1 WHERE workspace_id = ? AND table_id = 'tbl_assets'")
        .run(memo.workspace_id);

      // The body is the only complete copy, so the read must not replace it with
      // a rebuild that silently lost the unreadable table.
      const detail = await getMemoDetail(adapter, memo.workspace_id, memo.id);
      expect(parseTableBaseDocument(detail.contentMarkdown).tables).toHaveLength(2);
      expect(detail.contentJson).toEqual(markdownToDoc(detail.contentMarkdown));

      // A save built from a partial read lists only the readable table. Applying
      // it would delete the missing table's head and rows for good.
      const stale = serializeTableBaseDocument({
        ...parseTableBaseDocument(markdown),
        tables: [parseTableBaseDocument(markdown).tables[0]],
        activeTableId: "tbl_tasks",
      });
      const rejected = await saveBase(adapter, memo, { contentMarkdown: stale });

      expect(rejected.error).toBe("table_storage_incomplete");
      expect(rejected.status).toBe(409);
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(3);
      expect(recordRows(state.sqlite, memo.workspace_id, "tbl_assets")).toHaveLength(1);
      expect(storedMarkdown(state.sqlite, memo.id)).toBe(markdown);

      // The complete body still saves, and it rewrites the half-written table
      // instead of failing on a snapshot it cannot reconstruct.
      const repaired = await saveBase(adapter, memo, { contentMarkdown: markdown });

      expect(repaired.error).toBeUndefined();
      expect(
        state.sqlite.query("SELECT row_count AS n FROM ee_table_heads WHERE workspace_id = ? AND table_id = 'tbl_assets'")
          .get(memo.workspace_id).n,
      ).toBe(recordRows(state.sqlite, memo.workspace_id, "tbl_assets").length);
      expect(parseTableBaseDocument((await getMemoDetail(adapter, memo.workspace_id, memo.id)).contentMarkdown).tables)
        .toHaveLength(2);
    });

    test("a base whose rows are half-written still saves a body that keeps every table", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, base } = await arrange(adapter, state.sqlite);
      state.sqlite
        .query("UPDATE ee_table_heads SET row_count = row_count - 1 WHERE workspace_id = ? AND table_id = 'tbl_tasks'")
        .run(memo.workspace_id);

      const saved = await saveBase(adapter, memo, { contentMarkdown: withTaskCell(base, "修好之后") });

      expect(saved.error).toBeUndefined();
      expect(recordRows(state.sqlite, memo.workspace_id, "tbl_tasks")[0].cells_json).toContain("修好之后");
      expect(
        state.sqlite.query("SELECT row_count AS n FROM ee_table_heads WHERE workspace_id = ? AND table_id = 'tbl_tasks'")
          .get(memo.workspace_id).n,
      ).toBe(recordRows(state.sqlite, memo.workspace_id, "tbl_tasks").length);
      expect(headsOf(state.sqlite, memo.id)).toHaveLength(3);
    });

    test("a legacy head keyed by the note id is not a table the save dropped", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, base } = await arrange(adapter, state.sqlite);
      // One-table-per-note rows key their table by the note id and carry no
      // owner; the base container lists only its own sub-tables.
      state.sqlite.query(
        `INSERT INTO ee_table_heads (
           workspace_id, table_id, memo_id, revision, schema_revision, row_count, max_position, header_json, indexes_json
         ) VALUES (?, ?, NULL, 1, 1, 0, 0, ?, '[]')`,
      ).run(memo.workspace_id, memo.id, JSON.stringify(createDefaultTableDocument()));
      state.sqlite
        .query("UPDATE ee_table_heads SET row_count = row_count + 1 WHERE workspace_id = ? AND table_id = 'tbl_assets'")
        .run(memo.workspace_id);

      const saved = await saveBase(adapter, memo, { contentMarkdown: withTaskCell(base, "旧表不动") });

      expect(saved.error).toBeUndefined();
      expect(recordRows(state.sqlite, memo.workspace_id, "tbl_tasks")[0].cells_json).toContain("旧表不动");
      expect(parseTableBaseDocument(storedMarkdown(state.sqlite, memo.id)).tables).toHaveLength(2);
      // The legacy head is left alone rather than deleted or adopted as a sub-table.
      expect(
        state.sqlite.query("SELECT memo_id FROM ee_table_heads WHERE workspace_id = ? AND table_id = ?")
          .get(memo.workspace_id, memo.id).memo_id,
      ).toBe(null);
    });
  });
}

for (const backend of backends) {
  describe(`base attachment release · ${backend.name}`, () => {
    test("clearing an attachment cell releases the file", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, base } = await arrange(adapter, state.sqlite);

      const saved = await saveBase(adapter, memo, { contentMarkdown: withoutTaskAttachment(base) });

      expect(saved.error).toBeUndefined();
      expect(saved.releasedResources.map((resource) => resource.id)).toEqual(["res_plan"]);
      expect(state.sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_plan'").get().is_deleted).toBe(1);
    });

    test("clearing the last reference releases the file even when a table is unreadable", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const { memo, base } = await arrange(adapter, state.sqlite);
      // The table holding the file cannot be rebuilt from storage, but its rows
      // are still there and they are what the release is diffed against.
      state.sqlite
        .query("UPDATE ee_table_heads SET row_count = row_count + 1 WHERE workspace_id = ? AND table_id = 'tbl_tasks'")
        .run(memo.workspace_id);

      const saved = await saveBase(adapter, memo, { contentMarkdown: withoutTaskAttachment(base) });

      expect(saved.error).toBeUndefined();
      expect(saved.releasedResources.map((resource) => resource.id)).toEqual(["res_plan"]);
      expect(state.sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_plan'").get().is_deleted).toBe(1);
    });

    test("a file another table still references is not released", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const memo = seedMemo(state.sqlite);
      state.sqlite.query(
        `INSERT INTO resources (id, memo_id, object_key, kind, mime_type, filename, byte_size)
         VALUES ('res_plan', ?, 'workspaces/test/plan.pdf', 'attachment', 'application/pdf', 'plan.pdf', 9)`,
      ).run(memo.id);
      const base = createTableBaseDocument({
        tables: [
          { id: "tbl_tasks", name: "任务", document: attachmentDocument() },
          { id: "tbl_mirror", name: "镜像", document: attachmentDocument() },
        ],
      });
      expect((await saveBase(adapter, memo, { contentMarkdown: serializeTableBaseDocument(base) })).error).toBeUndefined();
      state.sqlite
        .query("UPDATE ee_table_heads SET row_count = row_count + 1 WHERE workspace_id = ? AND table_id = 'tbl_tasks'")
        .run(memo.workspace_id);

      const saved = await saveBase(adapter, memo, { contentMarkdown: withoutTaskAttachment(base) });

      expect(saved.error).toBeUndefined();
      expect(saved.releasedResources).toEqual([]);
      expect(state.sqlite.query("SELECT is_deleted FROM resources WHERE id = 'res_plan'").get().is_deleted).toBe(0);
      expect(recordRows(state.sqlite, memo.workspace_id, "tbl_mirror")[0].cells_json).toContain("res_plan");
    });
  });
}

for (const backend of backends) {
  describe(`base view index cleanup · ${backend.name}`, () => {
    test("removing a table from a base drops that table's saved view index", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const memo = seedMemo(state.sqlite);
      const { markdown } = sortedBaseMarkdown();
      const saved = await saveBase(adapter, memo, { contentMarkdown: markdown });
      expect(saved.error).toBeUndefined();
      expect(viewIndexNames(state.sqlite)).toHaveLength(1);

      // The remaining table has no view sort, so the dropped index is the only one.
      const withoutSorted = serializeTableBaseDocument({
        ...parseTableBaseDocument(markdown),
        tables: [parseTableBaseDocument(markdown).tables[1]],
        activeTableId: "tbl_plain",
      });
      const trimmed = await saveBase(adapter, memo, { contentMarkdown: withoutSorted });

      expect(trimmed.error).toBeUndefined();
      expect(headsOf(state.sqlite, memo.id).map((head) => head.table_id)).toEqual([`base:${memo.id}`, "tbl_plain"]);
      expect(viewIndexNames(state.sqlite)).toEqual([]);
    });

    test("permanently deleting a base drops the saved view indexes of its tables", async () => {
      const state = backend.open();
      const adapter = backend.adapter(state);
      const memo = seedMemo(state.sqlite);
      const { markdown } = sortedBaseMarkdown();
      expect((await saveBase(adapter, memo, { contentMarkdown: markdown })).error).toBeUndefined();
      expect(viewIndexNames(state.sqlite)).toHaveLength(1);
      const env = { storage: { db: adapter } };

      await deleteMemosRecord(env, memo.workspace_id, [memo.id], false, actor);
      await deleteMemosRecord(env, memo.workspace_id, [memo.id], true, actor);

      expect(state.sqlite.query("SELECT COUNT(*) AS n FROM ee_table_heads WHERE memo_id = ?").get(memo.id).n).toBe(0);
      expect(viewIndexNames(state.sqlite)).toEqual([]);
    });
  });
}


describe("upgrade from a single-table instance", () => {
  test("a note saved before 0113 keeps its head, rows and revision after 0113-0115", () => {
    const sqlite = new Database(":memory:");
    sqlite.exec("PRAGMA foreign_keys = ON");
    const paths = globSync("migrations/*.sql").sort();
    const cut = paths.findIndex((path) => path.includes("0113_base_table_container"));
    expect(cut).toBeGreaterThan(0);
    for (const path of paths.slice(0, cut)) sqlite.exec(readFileSync(path, "utf8"));

    const workspace = "ws_upgrade";
    const notebook = "nb_upgrade";
    const memo = "memo_upgrade";
    sqlite.run("INSERT INTO workspaces (id, name) VALUES (?, ?)", [workspace, "W"]);
    sqlite.run("INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)", [notebook, workspace, "N"]);
    sqlite.run("INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, ?, ?, ?)", [memo, workspace, notebook, "T"]);
    sqlite.run(
      "INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision) VALUES (?, ?, ?, ?, ?, ?)",
      [memo, "{}", "# T", "T", "hash", 7],
    );
    sqlite.run(
      `INSERT INTO ee_table_heads (workspace_id, table_id, revision, schema_revision, row_count, max_position, header_json, indexes_json, migration_run_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [workspace, memo, 7, 1, 1, 0, JSON.stringify([{ id: "fld_a", name: "A", type: "text" }]), "[]", null],
    );
    sqlite.run(
      `INSERT INTO ee_table_records (workspace_id, table_id, record_id, position, created_revision, cells_json, normalized_json, search_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [workspace, memo, "rec_1", 0, 7, JSON.stringify({ fld_a: "x" }), JSON.stringify({ fld_a: "x" }), "x"],
    );

    for (const path of paths.slice(cut)) sqlite.exec(readFileSync(path, "utf8"));

    const head = sqlite.query("SELECT * FROM ee_table_heads WHERE table_id = ?").get(memo);
    expect(head).toMatchObject({ table_id: memo, memo_id: memo, revision: 7, row_count: 1 });
    expect(sqlite.query("SELECT COUNT(*) AS n FROM ee_table_records WHERE table_id = ?").get(memo).n).toBe(1);
    expect(sqlite.query("SELECT revision FROM memo_contents WHERE memo_id = ?").get(memo).revision).toBe(7);
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toHaveLength(0);
    sqlite.close();
  });

  test("a probe made before 0113 sees memo_id once the migration lands", async () => {
    const sqlite = new Database(":memory:");
    sqlite.exec("PRAGMA foreign_keys = ON");
    const paths = globSync("migrations/*.sql").sort();
    const cut = paths.findIndex((path) => path.includes("0113_base_table_container"));
    expect(cut).toBeGreaterThan(0);
    for (const path of paths.slice(0, cut)) sqlite.exec(readFileSync(path, "utf8"));

    const adapter = {
      prepare: (sql) => ({
        all: async () => ({ results: sqlite.query(sql).all() }),
      }),
    };
    expect(await sharedTableHeadsHaveMemoId(adapter)).toBe(false);

    for (const path of paths.slice(cut)) sqlite.exec(readFileSync(path, "utf8"));

    expect(await sharedTableHeadsHaveMemoId(adapter)).toBe(true);
    sqlite.close();
  });
});
