import { createDefaultTableDocument, serializeTableDocument } from "@edgeever/shared";
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { listMemos } from "./memo-list-service.ts";
import { backfillMemoTitleFeed } from "./memo-title-backfill.ts";
import { listNotebooks, updateNotebookRecord } from "./notebook-service.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";

class TracedDatabase extends Database {
  reads = [];
  query(sql) {
    if (sql.startsWith("SELECT")) this.reads.push(sql);
    return super.query(sql);
  }
}

test("upgrades an existing workspace and applies the signed-in user's All notes scope before paging", async () => {
  const sqlite = new TracedDatabase(":memory:");
  try {
    const apply = (file) => sqlite.exec(readFileSync(file, "utf8"));
    const files = globSync("migrations/*.sql").sort();
    files.filter((file) => file < "migrations/0117").forEach(apply);
    sqlite.exec(`
      INSERT INTO workspaces(id, name) VALUES ('ws', 'Notes');
      INSERT INTO notebooks(id, name, workspace_id, parent_id) VALUES
        ('parent', 'Journal', 'ws', NULL), ('child', 'Reading', 'ws', 'parent');
      WITH RECURSIVE seed(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seed WHERE i < 320)
      INSERT INTO memos(id, workspace_id, notebook_id, title, is_pinned, created_at, updated_at)
      SELECT 'note-'||i, 'ws', CASE WHEN i%2 THEN 'parent' ELSE 'child' END,
        'Record '||(i%12), i%4<2, '2026-12-'||printf('%02d', i%10+1), '2026-12-'||printf('%02d', i%12+1)
      FROM seed;
      INSERT INTO memo_contents(memo_id, content_json, content_markdown, content_text, content_hash)
        SELECT id, '{}', '', '', '' FROM memos WHERE workspace_id='ws';
    `);
    files.filter((file) => file >= "migrations/0117").forEach(apply);
    const db = createSelfHostedStorageAdapter(sqlite, "/tmp/unused-all-notes").db;
    // Cursors issued before title indexing finishes must retain literal order.
    const literal = { workspaceId: "ws", notebookId: "child", sort: "title-asc", pinnedFirst: false, limit: 7 };
    const beforeIndex = await listMemos(db, literal);
    while (await backfillMemoTitleFeed(db)) {}
    const afterIndex = await listMemos(db, { ...literal, cursor: beforeIndex.nextCursor });
    expect([...beforeIndex.memos, ...afterIndex.memos].map(m => m.id)).toEqual(
      sqlite.query("SELECT id FROM memos WHERE notebook_id='child' ORDER BY lower(title), updated_at DESC, id DESC LIMIT 14").all().map(m => m.id),
    );
    const user = { actorType: "user", actorId: "alice" };
    const input = { workspaceId: "ws", userId: user.actorId, scope: "all-notes" };
    const books = (userId) => listNotebooks(db, "ws", undefined, userId);
    const setHidden = (id, hiddenFromAllNotes) => updateNotebookRecord(db, "ws", id, { hiddenFromAllNotes }, user);
    const count = async (options) => (await listMemos(db, { ...input, limit: 1, ...options })).totalCount;
    const before = (await books("alice")).find((book) => book.id === "parent");
    expect(before.hiddenFromAllNotes).toBe(false);
    expect(await count({})).toBe(320);
    expect(await setHidden("parent", true)).toMatchObject({ hiddenFromAllNotes: true, updatedAt: before.updatedAt });
    expect((await books("alice")).find((book) => book.id === "parent").hiddenFromAllNotes).toBe(true);
    expect((await books("bob")).every((book) => !book.hiddenFromAllNotes)).toBe(true);
    expect(await count({ userId: "bob" })).toBe(320);
    expect(await count({ scope: undefined })).toBe(320);
    expect(await count({ notebookId: "parent" })).toBe(160);
    expect(await count({ notebookId: "parent", includeNotebookDescendants: true })).toBe(320);
    expect(await count({ filter: "pinned" })).toBe(80);
    for (const sort of ["updated-desc", "updated-asc", "created-desc", "created-asc", "title-asc", "title-desc"]) {
      const expected = await listMemos(db, { workspaceId: "ws", notebookId: "child", sort, limit: 200 });
      sqlite.reads.length = 0;
      const ids = [];
      let cursor;
      do {
        const page = await listMemos(db, { ...input, sort, cursor, limit: 23, includeTotal: !cursor });
        expect(page.totalCount).toBe(cursor ? undefined : 160);
        ids.push(...page.memos.map(({ id }) => id));
        expect(ids.length).toBeLessThanOrEqual(160);
        cursor = page.nextCursor;
      } while (cursor);
      expect(ids).toEqual(expected.memos.map(({ id }) => id));
      expect(sqlite.reads.filter((sql) => sql.startsWith("SELECT COUNT(*)"))).toHaveLength(1);
      const queries = new Set(sqlite.reads.filter((sql) => sql.includes("ORDER BY")));
      expect(queries.size).toBeGreaterThan(1);
      for (const sql of queries) {
        const plan = sqlite.query("EXPLAIN QUERY PLAN " + sql);
        const steps = plan.all(...Array(plan.paramsCount).fill(null)).map((step) => step.detail).join("\n");
        expect(steps).toMatch(/SEARCH [mf] USING INDEX (idx_memos_all_notes_|memo_title_workspace_)/);
        expect(steps).not.toContain("TEMP B-TREE FOR ORDER BY");
      }
    }
    expect(await count({ pinnedFirst: false, filter: "pinned" })).toBe(80);
    const firstPinned = await listMemos(db, { ...input, limit: 1 });
    const firstPlain = await listMemos(db, { ...input, pinnedFirst: false, limit: 1, cursor: firstPinned.nextCursor });
    expect(firstPinned.memos[0].isPinned).toBe(true);
    expect(firstPlain.memos[0].isPinned).toBe(false);
    const reset = await listMemos(db, { ...input, limit: 1, cursor: firstPlain.nextCursor });
    expect(reset.memos[0].id).toBe(firstPinned.memos[0].id);
    for (const sort of ["updated-desc", "updated-asc", "created-desc", "created-asc", "title-asc", "title-desc"]) {
      const direction = sort.endsWith("asc") ? "ASC" : "DESC";
      const column = sort.startsWith("updated") ? "updated_at" : "created_at";
      const expected = sqlite.query(sort.startsWith("title")
        ? `SELECT id FROM memo_title_feed WHERE notebook_id='child' ORDER BY sort_key ${direction}, updated_at DESC, id DESC`
        : `SELECT id FROM memos WHERE notebook_id='child' ORDER BY ${column} ${direction}, id ${direction}`).all();
      sqlite.reads.length = 0;
      const ids = [];
      let cursor;
      do {
        const page = await listMemos(db, { ...input, sort, cursor, pinnedFirst: false, limit: 13, includeTotal: !cursor });
        ids.push(...page.memos.map(memo => memo.id));
        expect(ids.length).toBeLessThanOrEqual(expected.length);
        cursor = page.nextCursor;
      } while (cursor);
      expect(ids).toEqual(expected.map(row => row.id));
      const scans = sqlite.reads.filter(sql => sql.includes(" UNION ALL "));
      expect(scans.length).toBeGreaterThan(1);
      expect(sqlite.reads.filter(sql => sql.startsWith("SELECT COUNT(*)"))).toHaveLength(1);
      for (const sql of new Set(scans)) {
        const plan = sqlite.query("EXPLAIN QUERY PLAN " + sql);
        const steps = plan.all(...Array(plan.paramsCount).fill(null)).map(step => step.detail).join("\n");
        expect(steps).toContain("MERGE (UNION ALL)");
        expect(steps).not.toContain("TEMP B-TREE FOR ORDER BY");
      }
    }
    await setHidden("child", true);
    expect(await count({})).toBe(0);
    await setHidden("parent", false);
    expect(await count({})).toBe(160);
    await setHidden("child", false);
    expect(await count({})).toBe(320);
    expect(sqlite.query("SELECT * FROM all_notes_hidden_notebooks").all()).toEqual([]);
    sqlite.exec("UPDATE memos SET row_table_id='note-2', row_record_id='one' WHERE id='note-1'");
    const table = createDefaultTableDocument();
    const enable = (value) => {
      table.fields[0].page = value;
      sqlite.query("UPDATE memo_contents SET content_markdown=? WHERE memo_id='note-2'").run(serializeTableDocument(table));
    };
    enable(true);
    const parentList = async (options) => listMemos(db, {
      ...input, notebookId: "parent", limit: 200, hideRowPages: false, ...options,
    });
    const row = async (options) => (await parentList(options)).memos.find(memo => memo.id === "note-1");
    expect((await row({})).rowSource).toEqual({ id: "note-2", title: "Record 2" });
    expect((await parentList({ hideRowPages: true })).totalCount).toBe(159);
    expect(await row({ hideRowPages: true, pinnedFirst: false })).toBeUndefined();
    sqlite.exec("INSERT INTO memo_tags(memo_id,workspace_id,name,normalized_name) VALUES ('note-1','ws','Row','row')");
    expect((await row({ tag: "Row", hideRowPages: true })).rowSource.id).toBe("note-2");
    sqlite.exec("UPDATE memos SET is_deleted=1 WHERE id='note-1'");
    expect((await row({ includeTrash: true, hideRowPages: true })).rowSource.id).toBe("note-2");
    sqlite.exec("UPDATE memos SET is_deleted=0 WHERE id='note-1'");
    enable(false);
    expect((await row({ hideRowPages: true })).rowSource.id).toBe("note-2");
    enable(true);
    expect(await row({ hideRowPages: true })).toBeUndefined();
    const notebookAccess = { restricted: true, readableNotebookIds: ["parent"], writableNotebookIds: [] };
    expect((await row({ notebookAccess })).rowSource).toBeUndefined();
    expect((await parentList({ notebookAccess, hideRowPages: true })).totalCount).toBe(160);
    sqlite.exec("UPDATE memos SET is_deleted=1 WHERE id='note-2'");
    expect((await row({ hideRowPages: true })).rowSource).toBeUndefined();
    sqlite.exec("UPDATE memos SET is_deleted=0 WHERE id='note-2'");
    expect(await row({ hideRowPages: true })).toBeUndefined();
    sqlite.exec("DELETE FROM memos WHERE id='note-2'");
    expect((await row({ hideRowPages: true })).rowSource).toBeUndefined();
    expect(sqlite.query("SELECT row_table_id FROM memos WHERE id='note-1'").get().row_table_id).toBeNull();
  } finally {
    sqlite.close();
  }
});
