import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Hono } from "hono";
import { acquireMaintenanceLease, releaseMaintenanceLease } from "./maintenance-lease.ts";
import { listMemos } from "./memo-list-service.ts";
import {
  SEARCH_BACKFILL_LEASE_NAME,
  SEARCH_SEGMENTATION_VERSION,
  backfillSearchDocumentsBatch,
  buildMemoSearchQuery,
  segmentSearchText,
} from "./memo-search-index.ts";
import { createMemoRecord, searchMemoSummaries, updateMemoRecord } from "./memo-service.ts";
import { registerNotebookShareRoutes, registerPublicNotebookShareRoutes } from "./notebook-share-routes.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";

const migrationPaths = globSync("migrations/*.sql").sort();
const openDatabases = [];

afterEach(() => {
  while (openDatabases.length) {
    openDatabases.pop()?.close();
  }
});

const createMigratedDb = (upToExclusive) => {
  const sqlite = new Database(":memory:");
  openDatabases.push(sqlite);
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const paths = upToExclusive
    ? migrationPaths.filter((path) => path < upToExclusive)
    : migrationPaths;
  for (const path of paths) {
    sqlite.exec(readFileSync(path, "utf8"));
  }
  const storage = createSelfHostedStorageAdapter(sqlite, "/tmp/edgeever-search-seg-unused");
  const workspaceId = sqlite.query("SELECT id FROM workspaces ORDER BY id LIMIT 1").get().id;
  const notebookId = sqlite.query("SELECT id FROM notebooks WHERE workspace_id = ? ORDER BY id LIMIT 1").get(workspaceId).id;
  const actor = { actorType: "user", actorId: "usr_owner" };
  return { sqlite, db: storage.db, workspaceId, notebookId, actor };
};

describe("Chinese search segmentation and bounded backfill (#931)", () => {
  test("segments Chinese words and contiguous CJK 2-grams without duplicating 2-char words", () => {
    const segmented = segmentSearchText("OnlyBodyWord 中文检索内容 腾讯云服务器");
    expect(segmented).toContain("OnlyBodyWord");
    expect(segmented).toContain("中文");
    expect(segmented).toContain("检索");
    expect(segmented).toContain("内容");
    expect(segmented).toContain("腾讯");
    expect(segmented).toContain("讯云");
    expect(segmented).toContain("务器");
    // 2-char Segmenter words should not be emitted twice by the 2-gram pass.
    expect(segmented.split(" ").filter((token) => token === "中文")).toHaveLength(1);
    expect(segmented.split(" ").filter((token) => token === "检索")).toHaveLength(1);

    const queryPlan = buildMemoSearchQuery("腾讯云服务器 部署");
    expect(queryPlan.strict).toContain('"腾讯"');
    expect(queryPlan.strict).toContain('"讯云"');
    expect(queryPlan.strict).toContain('"服务"');
    expect(queryPlan.strict).toContain('"务器"');
    expect(queryPlan.strict).toContain('"部署"');
    expect(queryPlan.relaxed).toContain("OR");
    expect(buildMemoSearchQuery("茶").strict).toBe("");
    expect(buildMemoSearchQuery("deploy").relaxed).toBe('"deploy"*');
  });

  test("upgrades pre-0109 databases, keeps legacy rows searchable, and backfills in bounded lease-guarded batches", async () => {
    const { sqlite, db, workspaceId, notebookId, actor } = createMigratedDb("migrations/0109");

    // Seed pre-0109 notes directly in legacy schema.
    for (let i = 0; i < 7; i++) {
      const id = `legacy_${i}`;
      const body = i === 6 ? "腾讯云服务器部署指南" : `普通历史笔记编号 ${i}`;
      sqlite.query(
        `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json)
         VALUES (?, ?, ?, ?, '', '["历史"]')`,
      ).run(id, workspaceId, notebookId, `旧标题 ${i}`);
      sqlite.query(
        `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash)
         VALUES (?, '{"type":"doc","content":[]}', ?, ?, ?)`,
      ).run(id, body, body, `hash_${i}`);
      sqlite.query(
        `INSERT INTO memo_search_documents (memo_id, title, content_text, tags)
         VALUES (?, ?, ?, '历史')`,
      ).run(id, `旧标题 ${i}`, body);
    }

    // Apply 0109 and subsequent schema migrations in place while keeping legacy rows unbackfilled.
    for (const path of migrationPaths.filter((entry) => entry >= "migrations/0109")) {
      sqlite.exec(readFileSync(path, "utf8"));
    }

    const preBackfill = sqlite.query("SELECT COUNT(*) AS count FROM memo_search_documents WHERE segmented_version = 0").get();
    expect(preBackfill.count).toBeGreaterThanOrEqual(7);

    // Legacy rows remain searchable immediately via bounded unsegmented fallback before backfill completes.
    const beforeHits = await listMemos(db, { workspaceId, query: "服务器部署" });
    expect(beforeHits.memos.map((memo) => memo.id)).toEqual(["legacy_6"]);

    // Active maintenance lease blocks overlapping backfill.
    const activeLease = await acquireMaintenanceLease(db, SEARCH_BACKFILL_LEASE_NAME, 60_000);
    expect(activeLease).toBeString();
    const skipped = await backfillSearchDocumentsBatch(db, { limit: 4 });
    expect(skipped).toEqual({ processed: 0, remaining: true, skippedByLease: true });
    await releaseMaintenanceLease(db, SEARCH_BACKFILL_LEASE_NAME, activeLease);

    // Concurrent user edit sets segmented_version = 1 immediately and must not be overwritten.
    await updateMemoRecord(db, workspaceId, "legacy_6", { contentMarkdown: "腾讯云容器服务部署指南" }, actor, "owner");
    const updatedRow = sqlite.query(
      "SELECT segmented_version, segmented_content_text FROM memo_search_documents WHERE memo_id = 'legacy_6'",
    ).get();
    expect(updatedRow.segmented_version).toBe(SEARCH_SEGMENTATION_VERSION);
    expect(updatedRow.segmented_content_text).toContain("容器");

    // Bounded batches backfill remaining segmented_version = 0 rows to completion.
    let batches = 0;
    let totalProcessed = 0;
    while (true) {
      const step = await backfillSearchDocumentsBatch(db, { limit: 3 });
      expect(step.processed).toBeLessThanOrEqual(3);
      totalProcessed += step.processed;
      batches++;
      if (!step.remaining) break;
      expect(batches).toBeLessThan(20);
    }
    expect(totalProcessed).toBeGreaterThanOrEqual(6);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM memo_search_documents WHERE segmented_version = 0").get()).toEqual({ count: 0 });

    // Once clean, backfill does not re-acquire leases or write rows.
    const idle = await backfillSearchDocumentsBatch(db, { limit: 25 });
    expect(idle).toEqual({ processed: 0, remaining: false });
    expect(sqlite.query("SELECT COUNT(*) AS count FROM maintenance_leases WHERE name = ?").get(SEARCH_BACKFILL_LEASE_NAME)).toEqual({ count: 0 });

    // Triggers keep FTS clean when updating and deleting segmented rows.
    expect(sqlite.query("SELECT memo_id FROM memos_fts WHERE memos_fts MATCH '\"容器\" \"部署\"'").all().map((row) => row.memo_id)).toEqual(["legacy_6"]);
    sqlite.query("DELETE FROM memo_search_documents WHERE memo_id = 'legacy_6'").run();
    expect(sqlite.query("SELECT memo_id FROM memos_fts WHERE memos_fts MATCH '\"容器\" \"部署\"'").all()).toEqual([]);
  });

  test("supports Chinese segmentation, out-of-order multi-word queries, and relaxed OR/prefix ranking across workspace, search_memos, and public share search", async () => {
    const { sqlite, db, workspaceId, notebookId, actor } = createMigratedDb();

    const mExact = await createMemoRecord(db, workspaceId, {
      notebookId,
      title: "深度学习与部署实践",
      contentMarkdown: "使用腾讯云服务器部署机器学习与深度学习模型，完成第二季度验收。",
      tags: ["算法"],
    }, actor, "owner");
    const mPartialTwo = await createMemoRecord(db, workspaceId, {
      notebookId,
      title: "深度学习笔记",
      contentMarkdown: "记录深度学习的基础原理和训练经验。",
      tags: ["笔记"],
    }, actor, "owner");
    const mPartialOne = await createMemoRecord(db, workspaceId, {
      notebookId,
      title: "运维记录",
      contentMarkdown: "完成了一次服务器 deployment 演练，以及泡了一杯绿茶。",
      tags: ["运维"],
    }, actor, "owner");
    const mSingleOther = await createMemoRecord(db, workspaceId, {
      notebookId,
      title: "杂项",
      contentMarkdown: "今天去买了一杯绿茶和咖啡。",
      tags: [],
    }, actor, "owner");

    // Backfill default welcome seed memo so every row is segmented_version = 1.
    while ((await backfillSearchDocumentsBatch(db, { limit: 25 })).remaining) {}

    // 1) Workspace listMemos: out-of-order Chinese multi-word strict match
    const wsStrict = await listMemos(db, { workspaceId, query: "部署 深度学习 腾讯" });
    expect(wsStrict.memos.map((m) => m.id)).toEqual([mExact.id]);

    // Relaxed fallback when strict AND returns 0 results, preserving pagination cursor
    const wsRelaxedPage1 = await listMemos(db, { workspaceId, query: "深度学习 deployment", limit: 1 });
    expect(wsRelaxedPage1.memos).toHaveLength(1);
    expect(wsRelaxedPage1.totalCount).toBe(3);
    expect(wsRelaxedPage1.nextCursor).toBeString();
    const wsRelaxedPage2 = await listMemos(db, {
      workspaceId,
      query: "深度学习 deployment",
      limit: 2,
      cursor: wsRelaxedPage1.nextCursor,
    });
    expect(wsRelaxedPage2.memos).toHaveLength(2);
    expect(new Set([wsRelaxedPage1.memos[0].id, ...wsRelaxedPage2.memos.map((m) => m.id)])).toEqual(
      new Set([mExact.id, mPartialTwo.id, mPartialOne.id]),
    );

    // Single CJK character search ("茶" matching "绿茶")
    const wsSingleChar = await listMemos(db, { workspaceId, query: "茶" });
    expect(new Set(wsSingleChar.memos.map((m) => m.id))).toEqual(new Set([mPartialOne.id, mSingleOther.id]));

    // 2) AI search_memos: full match first, then relaxed ordered by coverage + BM25, plus Chinese snippet
    const aiHits = await searchMemoSummaries(db, {
      workspaceId,
      query: "深度学习 腾讯 部署",
      limit: 10,
    });
    expect(aiHits[0].id).toBe(mExact.id);
    expect(aiHits[0].snippet).toContain("深度学习");
    expect(aiHits.map((m) => m.id)).toEqual([mExact.id, mPartialTwo.id]);

    // Prefix relaxation for English query ("deploy" matches "deployment")
    const aiPrefix = await searchMemoSummaries(db, { workspaceId, query: "deploy", limit: 5 });
    expect(aiPrefix.map((m) => m.id)).toContain(mPartialOne.id);

    // 3) Public notebook share search & highlights
    const shareToken = "t".repeat(43);
    sqlite.query(
      `INSERT INTO notebook_shares (id, notebook_id, workspace_id, token) VALUES ('share_1', ?, ?, ?)`,
    ).run(notebookId, workspaceId, shareToken);
    const app = new Hono();
    const environment = { storage: createSelfHostedStorageAdapter(sqlite, "/tmp/edgeever-search-seg-unused") };
    app.use("/api/v1/*", async (c, next) => {
      c.set("auth", { kind: "user", actorType: "user", actorId: "usr_owner", workspaceId, role: "owner", scopes: [], username: "owner" });
      await next();
    });
    registerNotebookShareRoutes(app);
    registerPublicNotebookShareRoutes(app);

    const shareStrict = await (await app.request(
      `/api/public/notebook-shares/${shareToken}/search?q=${encodeURIComponent("腾讯 深度学习")}`,
      {},
      environment,
    )).json();
    expect(shareStrict.memos.map((m) => m.id)).toEqual([mExact.id, mPartialTwo.id]);
    expect(shareStrict.memos[0].highlights).toContain("腾讯");
    expect(shareStrict.memos[0].highlights).toContain("深度学习");

    // Admin share memo picker search
    const adminShare = await (await app.request(
      `/api/v1/notebooks/${notebookId}/share/memos?q=${encodeURIComponent("腾讯云 服务器")}`,
      {},
      environment,
    )).json();
    expect(adminShare.memos.map((m) => m.id)).toEqual([mExact.id]);
  });

  test("avoids full-table LIKE scans once segmented_version = 1 on representative 500-memo dataset", async () => {
    const { sqlite, db, workspaceId, notebookId } = createMigratedDb();

    // Seed 500 memos directly with segmented columns populated (simulating completed backfill).
    sqlite.exec("BEGIN");
    const insertMemo = sqlite.query(
      `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json)
       VALUES (?, ?, ?, ?, '', '[]')`,
    );
    const insertContent = sqlite.query(
      `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash)
       VALUES (?, '{"type":"doc","content":[]}', ?, ?, ?)`,
    );
    const insertDoc = sqlite.query(
      `INSERT INTO memo_search_documents (
         memo_id, title, content_text, tags,
         segmented_version, segmented_title, segmented_content_text, segmented_tags
       ) VALUES (?, ?, ?, '', 1, ?, ?, '')`,
    );
    for (let i = 0; i < 500; i++) {
      const id = `bulk_${String(i).padStart(3, "0")}`;
      const title = i < 2 ? `深度学习部署方案 ${i}` : `日常工作记录 ${i}`;
      const body = i < 2 ? "使用腾讯云服务器部署深度学习集群" : `这是第 ${i} 篇普通备忘录，记录日常琐事与会议安排。`;
      insertMemo.run(id, workspaceId, notebookId, title);
      insertContent.run(id, body, body, `hash_${i}`);
      insertDoc.run(id, title, body, segmentSearchText(title), segmentSearchText(body));
    }
    sqlite.exec("COMMIT");
    while ((await backfillSearchDocumentsBatch(db, { limit: 100 })).remaining) {}

    // Inspect query plan for the unsegmented fallback branch: must seek idx_memo_search_documents_segmented_version_id.
    const fallbackPlan = sqlite.query(
      `EXPLAIN QUERY PLAN
       SELECT m.id, 100.0
       FROM memo_search_documents s
       CROSS JOIN memos m ON m.id = s.memo_id
       INNER JOIN memo_contents c ON c.memo_id = m.id
       WHERE s.segmented_version = 0
         AND (m.title LIKE ? ESCAPE '\\' OR c.content_text LIKE ? ESCAPE '\\' OR m.tags_json LIKE ? ESCAPE '\\')`,
    ).all("%深度学习%", "%深度学习%", "%深度学习%");
    const planText = fallbackPlan.map((row) => row.detail).join("\n");
    expect(planText).toContain("idx_memo_search_documents_segmented_version_id");
    expect(planText).not.toContain("SCAN m");
    expect(planText).not.toContain("SCAN c");

    // Also verify the outer search_matches join starts from search_matches rather than scanning memos.
    const outerJoinPlan = sqlite.query(
      `EXPLAIN QUERY PLAN
       WITH raw_matches(memo_id, rank) AS (
         SELECT memo_id, bm25(memos_fts) FROM memos_fts WHERE memos_fts MATCH ?
         UNION ALL
         SELECT m.id, 100.0
         FROM memo_search_documents s
         CROSS JOIN memos m ON m.id = s.memo_id
         INNER JOIN memo_contents c ON c.memo_id = m.id
         WHERE s.segmented_version = 0 AND m.title LIKE ? ESCAPE '\\'
       ),
       search_matches AS (SELECT memo_id, MIN(rank) AS rank FROM raw_matches GROUP BY memo_id)
       SELECT m.id FROM search_matches s
       CROSS JOIN memos m ON m.id = s.memo_id
       INNER JOIN memo_contents mc ON mc.memo_id = m.id
       WHERE m.workspace_id = ? AND m.is_deleted = 0`,
    ).all('"深度" "学习" "部署"', "%深度学习%", workspaceId);
    const outerPlanText = outerJoinPlan.map((row) => row.detail).join("\n");
    expect(outerPlanText).toContain("idx_memo_search_documents_segmented_version_id");
    expect(outerPlanText).toContain("SEARCH m USING INDEX sqlite_autoindex_memos_1");
    expect(outerPlanText).toContain("SEARCH mc USING COVERING INDEX sqlite_autoindex_memo_contents_1");
    expect(outerPlanText).not.toMatch(/\bSCAN (?:m|mc)\b/);

    // Check actual search results across 500 memos.
    const listRes = await listMemos(db, { workspaceId, query: "深度学习 部署" });
    expect(listRes.memos.map((m) => m.id).sort()).toEqual(["bulk_000", "bulk_001"]);

    const aiRes = await searchMemoSummaries(db, { workspaceId, query: "深度学习 部署", limit: 10 });
    expect(aiRes.map((m) => m.id).sort()).toEqual(["bulk_000", "bulk_001"]);
  });
});
