import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import { listTagSummaries } from "./tag-service.ts";
import { getWorkspaceStats } from "./workspace-stats-service.ts";

class TracedDatabase extends Database {
  reads = [];
  query(sql) {
    if (sql.startsWith("SELECT")) this.reads.push(sql);
    return super.query(sql);
  }
}

const restricted = { restricted: true, readableNotebookIds: ["book-a"], writableNotebookIds: [] };

const withWorkspace = async (run) => {
  const sqlite = new TracedDatabase(":memory:");
  try {
    for (const file of globSync("migrations/*.sql").sort()) sqlite.exec(readFileSync(file, "utf8"));
    sqlite.exec(`
      INSERT INTO workspaces(id, name) VALUES ('ws', 'Notes'), ('other', 'Other');
      INSERT INTO notebooks(id, name, workspace_id) VALUES
        ('book-a', 'A', 'ws'), ('book-b', 'B', 'ws'), ('book-other', 'Other', 'other');
      INSERT INTO memos(id, workspace_id, notebook_id, title, tags_json, is_deleted, updated_at) VALUES
        ('one', 'ws', 'book-a', 'One', '["Alpha","beta"]', 0, '2026-12-01'),
        ('two', 'ws', 'book-b', 'Two', '["beta"]', 0, '2026-12-02'),
        ('gone', 'ws', 'book-a', 'Gone', '["beta","trashed"]', 1, '2026-12-03'),
        ('foreign', 'other', 'book-other', 'Foreign', '["beta","foreign"]', 0, '2026-12-04');
    `);
    await run(sqlite, createSelfHostedStorageAdapter(sqlite, "/tmp/unused-tag-query-plan").db);
  } finally {
    sqlite.close();
  }
};

test("tag summaries and counts cover only live, readable notes in the workspace", async () => {
  await withWorkspace(async (_sqlite, db) => {
    expect(await listTagSummaries(db, "ws")).toEqual([
      { name: "Alpha", memoCount: 1, updatedAt: "2026-12-01" },
      { name: "beta", memoCount: 2, updatedAt: "2026-12-02" },
    ]);
    expect(await listTagSummaries(db, "ws", restricted)).toEqual([
      { name: "Alpha", memoCount: 1, updatedAt: "2026-12-01" },
      { name: "beta", memoCount: 1, updatedAt: "2026-12-01" },
    ]);
    expect((await getWorkspaceStats(db, "ws")).tags.active).toBe(2);
    expect((await getWorkspaceStats(db, "other")).tags.active).toBe(2);
  });
});

// Matching notes by workspace alone reads tags x notes rows, enough to use up D1's daily quota.
test("tag queries look notes up by id, with or without planner statistics", async () => {
  await withWorkspace(async (sqlite, db) => {
    for (const analyzed of [false, true]) {
      if (analyzed) sqlite.exec("ANALYZE");
      sqlite.reads.length = 0;
      for (const access of [undefined, restricted]) {
        await listTagSummaries(db, "ws", access);
        await getWorkspaceStats(db, "ws", access);
      }
      const queries = sqlite.reads.filter((sql) => sql.includes("FROM memo_tags mt"));
      expect(queries).toHaveLength(4);
      for (const sql of queries) {
        const plan = sqlite.query("EXPLAIN QUERY PLAN " + sql);
        const steps = plan.all(...Array(plan.paramsCount).fill(null)).map((step) => step.detail);
        expect(steps.find((step) => /^(SEARCH|SCAN) m\b/.test(step))).toMatch(/^SEARCH m USING .*\(id=\?\)$/);
      }
    }
  });
});
