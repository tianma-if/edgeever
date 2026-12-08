import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { compareMemoTitleOrder, memoTitleSortKey } from "@edgeever/shared/memo-title";
import { listMemos } from "./memo-list-service.ts";
import { backfillMemoTitleFeed } from "./memo-title-backfill.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";

test("upgrades existing notes in bounded batches and pages consistently throughout backfill and renames", async () => {
  const sqlite = new Database(":memory:");
  try {
    const migrations = globSync("migrations/*.sql").sort();
    const apply = path => sqlite.exec(readFileSync(path, "utf8"));
    migrations.filter(path => path < "migrations/0113").forEach(apply);
    const titles = ["1.", "1.1", "1.2", "1.10", "2.", "2.2", "10.", "一、", "二、", "十、", "十一、", "二十、", "九十九、",
      "（一）", "（二）", "（十）", "第1章", "第一章", "第十章", "", null, "A", "a", "中", "😀", "一二、", "010.", "1234567890123456789012345."];
    const notes = titles.map((title, i) => ({ title, id: `test-${i}`, updatedAt: "2026-12-08", pinned: i === 2 }));
    const { workspace_id: workspaceId } = sqlite.query("SELECT id,workspace_id FROM notebooks LIMIT 1").get();
    const notebook = "test-notebook";
    sqlite.query("INSERT INTO notebooks(id,name,workspace_id) VALUES(?,?,?)").run(notebook,"Order",workspaceId);
    for (const note of notes) {
      sqlite.query("INSERT INTO memos(id,title,notebook_id,workspace_id,is_pinned,updated_at) VALUES(?,?,?,?,?,?)")
        .run(note.id,note.title,notebook,workspaceId,+note.pinned,note.updatedAt);
      sqlite.query("INSERT INTO memo_contents(memo_id,content_json,content_markdown,content_text,content_hash) VALUES(?,'{}','','','')").run(note.id);
    }
    migrations.filter(path => path >= "migrations/0113").forEach(apply);
    const db = createSelfHostedStorageAdapter(sqlite,"/tmp/unused-944").db;
    const rows = () => sqlite.query("SELECT count(*) AS n FROM memo_title_feed").get().n;
    expect(rows()).toBe(0);
    for (const note of notes) expect(sqlite.query("SELECT sort_key FROM memo_title_keys WHERE id=?").get(note.id).sort_key).toBe(memoTitleSortKey(note.title));
    const verify = async (sort, duringUpgrade = false) => {
      const ids = [];
      let cursor;
      do {
        const page = await listMemos(db, { workspaceId, notebookId: notebook, sort, cursor, limit: 3, includeTotal: false });
        ids.push(...page.memos.map(m => m.id));
        cursor = page.nextCursor;
        if (duringUpgrade && ids.length === 3) {
          expect(await backfillMemoTitleFeed(db)).toBe(true);
          expect(rows()).toBe(25);
          expect(await backfillMemoTitleFeed(db)).toBe(false);
        }
        expect(ids.length).toBeLessThanOrEqual(notes.length);
      } while (cursor);
      if (duringUpgrade) {
        const literal = sqlite.query("SELECT id FROM memos WHERE notebook_id=? ORDER BY is_pinned DESC, lower(coalesce(nullif(title,''),'无标题笔记')), updated_at DESC, id DESC").all(notebook);
        expect(ids).toEqual(literal.map(n => n.id));
        return;
      }
      expect(ids).toEqual([...notes].sort((a,b) => Number(b.pinned)-Number(a.pinned) || compareMemoTitleOrder(a,b,sort)).map(n => n.id));
    };
    await verify("title-asc", true);
    notes[0].title = "第二十章";
    sqlite.query("UPDATE memos SET title=? WHERE id=?").run(notes[0].title, notes[0].id);
    await verify("title-desc");
    await verify("title-asc");
  } finally { sqlite.close(); }
});
