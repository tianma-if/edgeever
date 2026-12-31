import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEdgeEverClient } from "../../../packages/client/src/index.ts";
import {
  LEGACY_TABLE_HYDRATION_LIMIT,
  TABLE_RECORD_LIMIT,
  TABLE_VERSION_WINDOW_CHANGES,
  TABLE_VERSION_WINDOW_DAYS,
  markdownToDoc,
  parseTableDocument,
  serializeTableDocument,
} from "@edgeever/shared";
import {
  createBackupTableReaders,
  createEdgeEverZip,
  parseEdgeEverZip,
  restoreEdgeEverZip,
} from "@edgeever/shared/backup-archive";
import { clampNumber } from "./entity-utils";
import { AppError } from "./app-error";
import { sha256, sha256Bytes } from "./hash-utils";
import { listMemos } from "./memo-list-service";
import { registerMemoRoutes } from "./memo-routes";
import { getMemoRevisionRow, listMemoRevisions } from "./memo-revision-service";
import {
  createMemoEditSession,
  createMemoRecord,
  deleteMemosRecord,
  emptyTrashMemosRecord,
  getMemoDetail,
  getMemoDetailRow,
  getSharedMemoWriteState,
  getTableMemoSource,
  mapMemoDetail,
  mergeMemosRecord,
  updateMemoRecord,
} from "./memo-service";
import { executeWorkspaceTool } from "./mcp-tool-executor";
import { registerBackupRoutes } from "./backup-routes";
import { restoreJsonMemos, restoreJsonNotebooks } from "./backup-service";
import { registerInternalShareRoutes } from "./internal-share-routes";
import { registerPublicNotebookShareRoutes } from "./notebook-share-routes";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter";
import { ZipWriter, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js/index-native.js";
import { registerPublicShareRoutes } from "./share-routes";
import { registerSharedTableRoutes } from "./shared-table-routes";
import { SharedTableStore } from "./shared-table-store";
import { registerSyncRoutes } from "./sync-routes";
import { fixtureDatabase, meterD1 } from "./test-fixtures/metered-d1.mjs";

const actor = { actorType: "user", actorId: "usr_owner" };
const ownerAuth = { ...actor, kind: "user", username: "owner", displayName: "Owner", workspaceId: "ws_default", role: "owner", scopes: [] };
const cleanups = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

function createSqliteFixture() {
  const dir = mkdtempSync(join(tmpdir(), "edgeever-20k-"));
  const sqlite = new Database(join(dir, "test.sqlite"));
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const file of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(file, "utf8"));
  }
  sqlite.exec("INSERT OR IGNORE INTO ee_table_activation(id, run_id, tables_copied, rows_copied) VALUES (1, 'init', 0, 0)");
  const storage = createSelfHostedStorageAdapter(sqlite, dir);
  cleanups.push(() => {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { sqlite, db: storage.db, storage, workspace: "ws_default" };
}

async function createMeteredD1(bindings) {
  const wrangler = createRequire(new URL("../../../packages/wrangler/package.json", import.meta.url)).resolve("edgeever-wrangler-cli");
  const { unstable_splitSqlQuery } = await import(wrangler);
  const { Miniflare } = createRequire(wrangler)("miniflare");
  const worker = new Miniflare({
    modules: true,
    scriptPath: join(import.meta.dir, "test-fixtures/metered-d1.mjs"),
    compatibilityDate: "2026-07-14",
    host: "127.0.0.1",
    d1Databases: bindings,
  });
  const migrations = globSync("migrations/*.sql").sort().map((file) => unstable_splitSqlQuery(readFileSync(file, "utf8")));
  cleanups.push(() => worker.dispose());
  return {
    async open(binding) {
      const raw = fixtureDatabase(worker, binding);
      for (const statements of migrations) {
        await raw.batch(statements.map((sql) => raw.prepare(sql)));
      }
      return meterD1(raw);
    },
  };
}

function buildSyntheticTable(rowCount, extraViews = true) {
  const statuses = ["Open", "Active", "Review", "Done"];
  const fields = [
    { id: "title", name: "Title", type: "text" },
    { id: "status", name: "Status", type: "select", options: statuses },
    { id: "score", name: "Score", type: "number" },
  ];
  const views = extraViews
    ? [
        { id: "all", name: "All", match: "all", filters: [], sorts: [] },
        {
          id: "sorted_score",
          name: "Sorted Score",
          match: "all",
          filters: [{ fieldId: "status", operator: "eq", value: "Open" }],
          sorts: [{ fieldId: "score", direction: "desc" }],
        },
        {
          id: "sorted_title",
          name: "Sorted Title",
          match: "all",
          filters: [],
          sorts: [{ fieldId: "title", direction: "asc" }],
        },
      ]
    : [{ id: "all", name: "All", match: "all", filters: [], sorts: [] }];
  const records = Array.from({ length: rowCount }, (_, i) => ({
    id: `rec_${String(i).padStart(5, "0")}`,
    cells: {
      title: `Item ${String((rowCount - i) * 7 % rowCount).padStart(5, "0")} #${i}`,
      status: statuses[i % statuses.length],
      score: (i * 97) % 10000,
    },
  }));
  return { schemaVersion: 3, fields, views, records };
}

/** Seeds a large shared table in chunks so test setup stays fast and mirrors active storage. */
async function seedSharedTableBatched(db, workspace, memoId, title, table) {
  const emptyDoc = { ...table, records: [] };
  const md = serializeTableDocument(emptyDoc);
  const contentJson = JSON.stringify(markdownToDoc(md));
  const contentHash = await sha256(md + contentJson);
  await db.batch([
    db.prepare("INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt) VALUES (?, ?, 'nb_inbox', ?, 'Table')")
      .bind(memoId, workspace, title),
    db.prepare("INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision, shared_table_revision) VALUES (?, ?, ?, ?, ?, 0, 1)")
      .bind(memoId, contentJson, md, "Table", contentHash),
  ]);
  const store = new SharedTableStore(db);
  await db.batch(store.planMemoInitialization(workspace, memoId, emptyDoc, "init"));
  const chunkSize = 200;
  for (let i = 0; i < table.records.length; i += chunkSize) {
    const h = await store.head(workspace, memoId);
    const slice = table.records.slice(i, i + chunkSize);
    await store.apply(workspace, memoId, {
      expectedRevision: h.revision,
      header: emptyDoc,
      puts: slice,
      deletes: [],
    });
  }
  const latestHead = await store.head(workspace, memoId);
  await db.prepare("UPDATE memo_contents SET shared_table_revision = ?, revision = 1 WHERE memo_id = ?")
    .bind(latestHead.revision, memoId).run();
  return latestHead;
}

describe("Structured Table 20k scale, pagination, retention & benchmarks (#1337)", () => {
  test("constants enforce 20,000 limit and 2,000 legacy hydration cap", () => {
    expect(TABLE_RECORD_LIMIT).toBe(20_000);
    expect(LEGACY_TABLE_HYDRATION_LIMIT).toBe(2_000);
    expect(TABLE_VERSION_WINDOW_CHANGES).toBe(5_000);
    expect(TABLE_VERSION_WINDOW_DAYS).toBe(30);
  });

  test("10,000 and 20,000-row SQLite + D1-mock benchmark across multi-table sorted/filtered pages and row writes", async () => {
    const fixture = await createMeteredD1(["SMALL_10K", "LARGE_20K"]);
    const benchReport = {};

    for (const [binding, count] of [["SMALL_10K", 10_000], ["LARGE_20K", 20_000]]) {
      const { db, reset, report } = await fixture.open(binding);
      const workspace = "ws_default";

      // Seed main 9,999 or 19,999 table so inserting 1 row tests reaching 10k / 20k and exceeding 20k limit
      const mainTable = buildSyntheticTable(count - 1, true);
      const mainHead = await seedSharedTableBatched(db, workspace, `tbl_${count}`, `Table ${count}`, mainTable);
      await seedSharedTableBatched(db, workspace, `tbl_${count}_extra1`, "Extra 1", buildSyntheticTable(200, true));
      await seedSharedTableBatched(db, workspace, `tbl_${count}_extra2`, "Extra 2", buildSyntheticTable(200, true));

      const schemaRow = await db.prepare("SELECT COUNT(*) AS cnt FROM sqlite_schema WHERE name GLOB 'ee_table_view_*'").first();
      const store = new SharedTableStore(db);

      // 1. Unsorted page 1 & page 100 (limit 50 max per server query page, includeTotal=false)
      reset();
      const t0 = performance.now();
      const page1 = await store.query(workspace, `tbl_${count}`, { view: mainTable.views[0], limit: 50, includeTotal: false });
      const unsortedP1Ms = Number((performance.now() - t0).toFixed(2));
      const unsortedP1Reads = report().readRows;
      expect(page1.records).toHaveLength(50);
      expect(page1.next).toBeTruthy();

      // Advance ~5000 rows via cursor (99 pages of 50) -> measure cumulative & per-page reads
      let cur = page1.next;
      reset();
      const tSeekStart = performance.now();
      for (let step = 0; step < 99 && cur; step++) {
        const nextPage = await store.query(workspace, `tbl_${count}`, { view: mainTable.views[0], cursor: cur, limit: 50, includeTotal: false });
        cur = nextPage.next;
      }
      const deepSeekMs = Number((performance.now() - tSeekStart).toFixed(2));
      const deepPerPageReads = Math.round(report().readRows / 99);

      // 2. Filtered + Sorted (indexed field score desc, status='Open')
      reset();
      const tSort0 = performance.now();
      const sortedPage1 = await store.query(workspace, `tbl_${count}`, { view: mainTable.views[1], limit: 50, includeTotal: false });
      const filteredSortedP1Ms = Number((performance.now() - tSort0).toFixed(2));
      const filteredSortedP1Reads = report().readRows;
      expect(sortedPage1.records).toHaveLength(50);
      expect(sortedPage1.records[0].cells.status).toBe("Open");
      expect(sortedPage1.records[0].cells.score).toBeGreaterThanOrEqual(sortedPage1.records[1].cells.score);

      reset();
      const sortedPage2 = await store.query(workspace, `tbl_${count}`, { view: mainTable.views[1], cursor: sortedPage1.next, limit: 50, includeTotal: false });
      const filteredSortedP2Reads = report().readRows;
      expect(sortedPage2.records).toHaveLength(50);
      expect(sortedPage1.records[49].cells.score).toBeGreaterThanOrEqual(sortedPage2.records[0].cells.score);

      // 3. Sorted by text asc
      reset();
      const tText0 = performance.now();
      const textPage1 = await store.query(workspace, `tbl_${count}`, { view: mainTable.views[2], limit: 50, includeTotal: false });
      const textSortedP1Ms = Number((performance.now() - tText0).toFixed(2));
      const textSortedP1Reads = report().readRows;
      expect(textPage1.records).toHaveLength(50);

      // 4. Single row mutation via store.apply on 10k / 20k table
      reset();
      const tMut0 = performance.now();
      const mutReceipt = await store.apply(workspace, `tbl_${count}`, {
        expectedRevision: mainHead.revision,
        puts: [{ id: "rec_bench_new", cells: { title: "Bench row", status: "Open", score: 9999 } }],
        deletes: [],
      });
      const rowInsertMs = Number((performance.now() - tMut0).toFixed(2));
      const rowInsertReport = report();
      expect(mutReceipt.recordCount).toBe(count);
      if (count === 20_000) {
        await expect(store.apply(workspace, `tbl_${count}`, {
          expectedRevision: mutReceipt.revision,
          puts: [{ id: "rec_over_limit", cells: { title: "Over limit", status: "Open", score: 1 } }],
          deletes: [],
        })).rejects.toMatchObject({ code: "table_record_limit", status: 409 });
      }

      benchReport[count] = {
        dynamicViewIndexes: schemaRow.cnt,
        unsortedP1Reads,
        unsortedP1Ms,
        deepPerPageReads,
        deepSeekMs,
        filteredSortedP1Reads,
        filteredSortedP1Ms,
        filteredSortedP2Reads,
        textSortedP1Reads,
        textSortedP1Ms,
        rowInsertReadRows: rowInsertReport.readRows,
        rowInsertWriteRows: rowInsertReport.writeRows,
        rowInsertMs,
      };

      // Assert O(log N) / bounded read budget independent of 10k vs 20k table size!
      expect(unsortedP1Reads).toBeLessThan(150);
      expect(deepPerPageReads).toBeLessThan(150);
      expect(filteredSortedP1Reads).toBeLessThan(500);
      expect(filteredSortedP2Reads).toBeLessThan(500);
      expect(textSortedP1Reads).toBeLessThan(150);
      expect(rowInsertReport.readRows).toBeLessThan(50);
    }

    console.log("TABLE_20K_D1_BENCHMARK", JSON.stringify(benchReport));
    // Verify 20k vs 10k read cost stays O(log N) (~flat per page!)
    expect(benchReport[20_000].filteredSortedP1Reads).toBeLessThanOrEqual(benchReport[10_000].filteredSortedP1Reads + 20);
    expect(benchReport[20_000].unsortedP1Reads).toBeLessThanOrEqual(benchReport[10_000].unsortedP1Reads + 20);
  }, 120_000);

  test("rejects >2000 rows without opt-in flags on memo, sync, JSON backup, merge; serves compact metadata, paged operations, and bounded Markdown export", async () => {
    const { db, sqlite } = createSqliteFixture();
    const table2500 = buildSyntheticTable(2_500, false);
    const memoId = "memo_large_2500";
    await seedSharedTableBatched(db, "ws_default", memoId, "Large 2500 Table", table2500);
    const plainMemo = await createMemoRecord(db, "ws_default", { notebookId: "nb_inbox", title: "Plain Note", contentMarkdown: "Hello 20k world" }, actor, "owner");

    const app = new Hono();
    app.use("*", async (c, next) => { c.set("auth", ownerAuth); await next(); });
    app.onError((error, c) => c.json({ error: { code: error instanceof AppError ? error.code : "internal_error", message: error.message } }, error instanceof AppError ? error.status : 500));
    const deps = { clampNumber, mapMemoDetail, getMemoDetail, getMemoDetailRow, getSharedMemoWriteState, getTableMemoSource, listMemos, listMemoRevisions, getMemoRevisionRow, mergeMemos: mergeMemosRecord, restoreJsonMemos, restoreJsonNotebooks, sha256Bytes, updateMemoRecord, deleteMemosRecord, emptyTrashMemosRecord, createMemoRecord, createMemoEditSession, initiateResourceUpload: async () => { throw new Error("unused"); }, initiateResourceRestoreUpload: async () => { throw new Error("unused"); } };
    registerMemoRoutes(app, deps);
    registerSyncRoutes(app, deps);
    registerSharedTableRoutes(app);
    registerBackupRoutes(app, deps);

    const env = { storage: { db } };

    // GET /api/v1/memos/:id fails without compactTable=1, succeeds with compactTable=1
    const rawDetail = await app.request(`/api/v1/memos/${memoId}`, {}, env);
    expect(rawDetail.status).toBe(409);
    expect((await rawDetail.json()).error.code).toBe("table_upgrade_required");

    const compactDetailRes = await app.request(`/api/v1/memos/${memoId}?compactTable=1`, {}, env);
    expect(compactDetailRes.status).toBe(200);
    const compactDetail = (await compactDetailRes.json()).memo;
    expect(compactDetail.tableRecordCount).toBe(2_500);
    expect(compactDetail.tableTruncated).toBe(true);
    expect(compactDetail.sharedTableRevision).toBeGreaterThan(0);
    expect(parseTableDocument(compactDetail.contentMarkdown).records).toEqual([]);

    // Sync bootstrap & changes enforce tableRecords=1 for >2000 tables
    const legacyBoot = await app.request("/api/v1/sync/bootstrap?limit=50", {}, env);
    expect(legacyBoot.status).toBe(409);
    expect((await legacyBoot.json()).error.code).toBe("table_upgrade_required");

    const optInBoot = await app.request("/api/v1/sync/bootstrap?limit=50&tableRecords=1", {}, env);
    expect(optInBoot.status).toBe(200);
    const bootJson = await optInBoot.json();
    const syncedTable = bootJson.memos.find((m) => m.id === memoId);
    expect(syncedTable.tableRecordCount).toBe(2_500);
    expect(syncedTable.tableTruncated).toBe(true);

    const legacyChanges = await app.request("/api/v1/sync/changes?cursor=0&limit=50", {}, env);
    expect(legacyChanges.status).toBe(409);
    expect((await legacyChanges.json()).error.code).toBe("table_upgrade_required");

    const optInChanges = await app.request("/api/v1/sync/changes?cursor=0&limit=50&tableRecords=1", {}, env);
    expect(optInChanges.status).toBe(200);
    expect(optInChanges.headers.get("content-type")).toContain("application/json");

    // Backups: JSON backup rejects >2000 row table; Markdown export safely truncates at 2000 with notice
    const jsonBackup = await app.request("/api/v1/backups/json", {}, env);
    expect(jsonBackup.status).toBe(409);
    expect((await jsonBackup.json()).error.code).toBe("backup_requires_table_chunks");

    const mdExport = await app.request(`/api/v1/exports/markdown?ids=${memoId}`, {}, env);
    expect(mdExport.status).toBe(200);
    const exportedMemo = (await mdExport.json()).memos[0];
    expect(exportedMemo.tableTruncated).toBe(true);
    expect(exportedMemo.tableRecordCount).toBe(2_500);
    expect(parseTableDocument(exportedMemo.contentMarkdown).records).toHaveLength(2_000);
    expect(exportedMemo.contentMarkdown).toContain("truncated to the first 2000 of 2500 records");

    // Merge rejects merging >2000-row table
    const mergeRes = await app.request("/api/v1/memos/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memoIds: [memoId, plainMemo.id], deleteSources: false }),
    }, env);
    expect(mergeRes.status).toBe(409);
    expect((await mergeRes.json()).error.code).toBe("merge_table_limit");

    // Paged /table/query + /table/operations row write on >2000 table
    const q1 = await app.request(`/api/v1/memos/${memoId}/table/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: 50, view: table2500.views[0], includeTotal: true }),
    }, env);
    expect(q1.status).toBe(200);
    const q1Body = await q1.json();
    expect(q1Body.records).toHaveLength(50);
    expect(q1Body.sourceRowCount).toBe(2_500);
    expect(q1Body.next).toBeTruthy();

    const opRes = await app.request(`/api/v1/memos/${memoId}/table/operations?compactTable=1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedRevision: compactDetail.revision,
        operations: [{ op: "add_record", recordId: "rec_ops_new", cells: { title: "Via /table/operations", status: "Open", score: 123 } }],
      }),
    }, env);
    expect(opRes.status).toBe(200);
    const opMemo = (await opRes.json()).memo;
    expect(opMemo.tableRecordCount).toBe(2_501);
    expect(opMemo.tableTruncated).toBe(true);

    // Table edits do NOT create memo_revisions; ordinary notes DO create memo_revisions
    expect(sqlite.query("SELECT COUNT(*) AS cnt FROM memo_revisions WHERE memo_id = ?").get(memoId).cnt).toBe(0);
    await updateMemoRecord(db, "ws_default", plainMemo.id, {
      expectedRevision: plainMemo.revision,
      contentMarkdown: "Updated plain note body",
      updatedAt: new Date(Date.now() + 600_000).toISOString(),
    }, actor, "owner");
    expect(sqlite.query("SELECT COUNT(*) AS cnt FROM memo_revisions WHERE memo_id = ?").get(plainMemo.id).cnt).toBe(1);
  });

  test("MCP get_memo, list_memos(includeContent=true), and row operations work safely on 2,500-row table", async () => {
    const { db } = createSqliteFixture();
    const table2500 = buildSyntheticTable(2_500, false);
    const memoId = "memo_mcp_2500";
    await seedSharedTableBatched(db, "ws_default", memoId, "MCP 2500 Table", table2500);

    const auth = { ...actor, kind: "agent", actorType: "agent", actorId: "tok_mcp", username: "mcp", workspaceId: "ws_default", role: "owner", scopes: ["read:memos", "write:memos"] };
    const ctx = { env: { storage: { db } }, get: (k) => (k === "auth" ? auth : undefined) };

    const got = await executeWorkspaceTool(ctx, auth, "get_memo", { memoId });
    expect(got.memo.tablePreview.recordCount).toBe(2_500);
    expect(got.memo.contentMarkdown.length).toBeLessThan(20_000);

    const listed = await executeWorkspaceTool(ctx, auth, "list_memos", { includeContent: true, limit: 10 });
    const entry = listed.memos.find((m) => m.id === memoId);
    expect(entry.tablePreview.recordCount).toBe(2_500);

    const added = await executeWorkspaceTool(ctx, auth, "add_table_record", {
      memoId,
      expectedRevision: got.memo.revision,
      cells: { title: "MCP Row", status: "Done", score: 500 },
    });
    expect(added.record.cells.title).toBe("MCP Row");

    const updated = await executeWorkspaceTool(ctx, auth, "update_table_record", {
      memoId,
      expectedRevision: added.revision,
      recordId: added.recordId,
      cells: { title: "MCP Row Edited" },
    });
    expect(updated.record.cells.title).toBe("MCP Row Edited");

    const deleted = await executeWorkspaceTool(ctx, auth, "delete_table_record", {
      memoId,
      expectedRevision: updated.revision,
      recordId: added.recordId,
    });
    expect(deleted.deleted).toBe(true);
  });

  test("public memo share, public notebook share, and internal share support /table/query pagination & 2,000 truncation", async () => {
    const { db, sqlite } = createSqliteFixture();
    const table2500 = buildSyntheticTable(2_500, false);
    const memoId = "memo_share_2500";
    await seedSharedTableBatched(db, "ws_default", memoId, "Shared 2500 Table", table2500);

    // Seed owner/recipient user + workspace membership + share records
    sqlite.run("INSERT OR IGNORE INTO users(id, username, password_hash, display_name) VALUES ('usr_owner', 'owner', 'h', 'Owner')");
    sqlite.run("INSERT OR IGNORE INTO workspace_members(workspace_id, user_id, role) VALUES ('ws_default', 'usr_owner', 'owner')");
    sqlite.run("INSERT INTO users(id, username, password_hash, display_name) VALUES ('usr_bob', 'bob', 'h', 'Bob')");
    sqlite.run("INSERT INTO workspaces(id, name, is_personal) VALUES ('ws_bob', 'Bob WS', 1)");
    sqlite.run("INSERT INTO workspace_members(workspace_id, user_id, role) VALUES ('ws_bob', 'usr_bob', 'member')");
    const memoToken = "memo_share_token_12345678901234567890123456";
    const nbToken = "book_share_token_12345678901234567890123456";
    sqlite.run("INSERT INTO memo_shares(id, memo_id, workspace_id, token) VALUES ('ms_1', ?, 'ws_default', ?)", [memoId, memoToken]);
    sqlite.run("INSERT INTO notebook_shares(id, notebook_id, workspace_id, token) VALUES ('ns_1', 'nb_inbox', 'ws_default', ?)", [nbToken]);
    sqlite.run("INSERT INTO internal_memo_shares(id, memo_id, workspace_id, target_user_id, permission) VALUES ('is_1', ?, 'ws_default', 'usr_bob', 'read')", [memoId]);

    const app = new Hono();
    let currentAuth = { kind: "user", actorType: "user", actorId: "usr_bob", username: "bob", workspaceId: "ws_bob", role: "member", scopes: [] };
    app.use("/api/v1/*", async (c, next) => { c.set("auth", currentAuth); await next(); });
    app.onError((error, c) => c.json({ error: { code: error instanceof AppError ? error.code : "internal_error", message: error.message } }, error instanceof AppError ? error.status : 500));
    registerPublicShareRoutes(app);
    registerPublicNotebookShareRoutes(app);
    registerInternalShareRoutes(app);
    const env = { storage: { db } };

    // 1. Public memo share GET compact + GET legacy truncation + POST /table/query
    const pubCompactRes = await app.request(`/api/public/shares/${memoToken}?compactTable=1`, {}, env);
    expect(pubCompactRes.status).toBe(200);
    const pubCompact = await pubCompactRes.json();
    expect(pubCompact.share.tableTruncated).toBe(true);
    expect(pubCompact.share.tableRecordCount).toBe(2_500);
    expect(parseTableDocument(pubCompact.share.contentMarkdown).records).toEqual([]);

    const pubTrunc = await (await app.request(`/api/public/shares/${memoToken}`, {}, env)).json();
    expect(pubTrunc.share.tableTruncated).toBe(true);
    expect(parseTableDocument(pubTrunc.share.contentMarkdown).records).toHaveLength(2_000);

    const pubQ1 = await app.request(`/api/public/shares/${memoToken}/table/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: 50, view: table2500.views[0] }),
    }, env);
    expect(pubQ1.status).toBe(200);
    expect((await pubQ1.json()).records).toHaveLength(50);

    // 2. Public notebook share POST /table/query & compactTable
    const nbDetail = await (await app.request(`/api/public/notebook-shares/${nbToken}/memos/${memoId}?compactTable=1`, {}, env)).json();
    expect(nbDetail.share.tableRecordCount).toBe(2_500);
    expect(nbDetail.share.tableTruncated).toBe(true);
    const nbQ1 = await app.request(`/api/public/notebook-shares/${nbToken}/memos/${memoId}/table/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: 50, view: table2500.views[0] }),
    }, env);
    expect(nbQ1.status).toBe(200);
    expect((await nbQ1.json()).records).toHaveLength(50);

    // 3. Internal share GET + POST /table/query
    const intDetail = await (await app.request(`/api/v1/shared-with-me/memos/${memoId}?compactTable=1`, {}, env)).json();
    expect(intDetail.memo.tableRecordCount).toBe(2_500);
    const intQ1 = await app.request(`/api/v1/shared-with-me/memos/${memoId}/table/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: 50, view: table2500.views[0] }),
    }, env);
    expect(intQ1.status).toBe(200);
    expect((await intQ1.json()).records).toHaveLength(50);
  });

  test("ee_table_versions rolling prune enforces 5,000-change and 30-day window and triggers table_sync_window_expired", async () => {
    const { db, sqlite } = createSqliteFixture();
    const table = buildSyntheticTable(10, false);
    const memoId = "memo_prune";
    const startHead = await seedSharedTableBatched(db, "ws_default", memoId, "Prune Table", table);
    const store = new SharedTableStore(db);

    // Insert 5,200 synthetic version rows across revisions after startHead.revision
    sqlite.transaction(() => {
      const insert = sqlite.query("INSERT INTO ee_table_versions(workspace_id,table_id,record_id,revision,position,deleted,cells_json,created_at) VALUES (?,?,?,?,1,0,?,?)");
      const commit = sqlite.query("INSERT INTO ee_table_commits(workspace_id,table_id,revision,schema_revision,row_count,max_position,header_json) SELECT workspace_id,table_id,?,schema_revision,row_count,max_position,header_json FROM ee_table_heads WHERE table_id=?");
      const startRev = startHead.revision + 1;
      const headRev = startHead.revision + 5_200;
      for (let rev = startRev; rev <= headRev; rev++) {
        insert.run("ws_default", memoId, "rec_00000", rev, JSON.stringify({ title: `v${rev}`, status: "Open", score: rev }), "2026-12-20T00:00:00.000Z");
      }
      commit.run(headRev, memoId);
      sqlite.query("UPDATE ee_table_heads SET revision = ? WHERE table_id = ?").run(headRev, memoId);
    })();

    // Prune via pruneVersionWindow -> should cap remaining versions <= 5,000 and advance delta_floor_revision
    await store.pruneVersionWindow("ws_default", memoId, "2026-12-25T00:00:00.000Z");
    const countAfterCap = sqlite.query("SELECT COUNT(*) AS cnt FROM ee_table_versions WHERE table_id = ?").get(memoId).cnt;
    const floorAfterCap = sqlite.query("SELECT delta_floor_revision AS floor FROM ee_table_heads WHERE table_id = ?").get(memoId).floor;
    expect(countAfterCap).toBeLessThanOrEqual(5_001);
    expect(floorAfterCap).toBeGreaterThan(100);

    // Expired since (< floor) must fail with table_sync_window_expired (409)
    await expect(store.changes("ws_default", memoId, { since: 1 })).rejects.toMatchObject({
      code: "table_sync_window_expired",
      status: 409,
    });

    // Age-based prune (>30 days)
    sqlite.query("UPDATE ee_table_versions SET created_at = '2026-10-01T00:00:00.000Z' WHERE table_id = ? AND revision <= 4500").run(memoId);
    await store.pruneVersionWindow("ws_default", memoId, "2026-12-25T00:00:00.000Z");
    const floorAfterAge = sqlite.query("SELECT delta_floor_revision AS floor FROM ee_table_heads WHERE table_id = ?").get(memoId).floor;
    expect(floorAfterAge).toBeGreaterThanOrEqual(4_500);
  });

  test("lightweight ZIP v3 omits historical table snapshots while parse/restore remain backward compatible with legacy multi-revision v3 ZIPs", async () => {
    const { db, sqlite } = createSqliteFixture();
    const table = buildSyntheticTable(2_200, false);
    const memoId = "memo_zip_2200";
    await seedSharedTableBatched(db, "ws_default", memoId, "ZIP 2200 Table", table);

    // Seed a legacy pre-existing memo_revisions row to prove lightweight ZIP v3 excludes historical table snapshots!
    sqlite.run("INSERT INTO memo_revisions(id,memo_id,revision,title,content_json,content_markdown,content_hash,created_by,shared_table_revision) VALUES ('legacy_r1', ?, 1, 'ZIP 2200', '{}', '', 'h', 'owner', 1)", [memoId]);

    const app = new Hono();
    app.use("*", async (c, next) => { c.set("auth", ownerAuth); await next(); });
    const deps = { clampNumber, mapMemoDetail, getMemoDetail, restoreJsonMemos, restoreJsonNotebooks, sha256Bytes, initiateResourceRestoreUpload: async () => { throw new Error("unused"); } };
    registerBackupRoutes(app, deps);
    const client = createEdgeEverClient({ baseUrl: "https://backup.local", fetch: (input, init) => app.fetch(new Request(input, init), { storage: { db } }) });
    const state = await client.getJsonBackupState();
    expect(state.counts.revisions).toBe(0);
    const read = (q) => client.getJsonBackupData(state, q);

    const zipBlob = await createEdgeEverZip({
      listNotebooks: () => read({ kind: "notebooks" }),
      listPrompts: () => read({ kind: "prompts" }),
      getPage: async (offset, _limit, cursor) => {
        const p = await read({ kind: "memos", tableChunks: "1", after: cursor ?? "" });
        return { ...p, tableChunks: true, totalCount: state.counts.memos, nextOffset: p.nextCursor == null ? null : offset + p.memos.length };
      },
      readRevisions: (id, after) => read({ kind: "revisions", memoId: id, after }),
      ...createBackupTableReaders(read),
      verifyVersion: () => read({ kind: "check" }),
    }, { edgeeverVersion: "2.52.0", buildId: "20k-zip-test" });

    const parsed = await parseEdgeEverZip(zipBlob);
    expect(parsed.manifest.formatVersion).toBe(3);
    expect(parsed.manifest.counts.revisions).toBe(0);
    // Only the current active snapshot exists (no historical tables/<id>/revisions/...)
    expect(parsed.tableSnapshots.get(memoId)).toHaveLength(1);
    expect(parsed.tableSnapshots.get(memoId)[0].revisionId).toBeNull();
    expect(parsed.tableSnapshots.get(memoId)[0].rowCount).toBe(2_200);

    // Restore lightweight v3 ZIP into a fresh fixture
    const target = createSqliteFixture();
    const tApp = new Hono();
    tApp.use("*", async (c, next) => { c.set("auth", ownerAuth); await next(); });
    tApp.onError((error, c) => c.json({ error: { code: error instanceof AppError ? error.code : "internal_error", message: error.message } }, error instanceof AppError ? error.status : 500));
    registerBackupRoutes(tApp, { clampNumber, mapMemoDetail, getMemoDetail, restoreJsonMemos, restoreJsonNotebooks, sha256Bytes, initiateResourceRestoreUpload: async () => { throw new Error("unused"); } });
    const tClient = createEdgeEverClient({ baseUrl: "https://restore.local", fetch: (input, init) => tApp.fetch(new Request(input, init), { storage: { db: target.db } }) });
    await restoreEdgeEverZip(parsed, {
      restoreMemos: tClient.restoreJsonMemos,
      restoreNotebooks: tClient.restoreJsonNotebooks,
      restorePrompts: async () => {},
      tableRestore: tClient.jsonTableRestore,
    });
    const restoredCount = target.sqlite.query("SELECT COUNT(*) AS cnt FROM ee_table_records WHERE table_id = ?").get(memoId).cnt;
    expect(restoredCount).toBe(2_200);

    // Explicitly verify parseEdgeEverZip + restoreEdgeEverZip remain backward-compatible with legacy multi-revision v3 ZIPs!
    const legacyZipWriter = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
    const addLegacy = (name, value) => legacyZipWriter.add(name, new Uint8ArrayReader(new TextEncoder().encode(JSON.stringify(value))));
    const legacyMemoId = "memo_legacy_v3";
    const legacyTableHeader = { schemaVersion: 3, fields: table.fields, views: table.views, records: [] };
    const legacyMemoRecord = {
      id: legacyMemoId,
      notebookId: "nb_inbox",
      title: "Legacy MultiRev Table",
      excerpt: "Table",
      tags: [],
      isPinned: false,
      isArchived: false,
      isDeleted: false,
      revision: 2,
      sharedTableRevision: 2,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
      deletedAt: null,
      contentJson: { type: "doc", content: [] },
      contentMarkdown: "",
      contentText: "",
      contentHash: "h_cur",
      sourceMemoIds: [],
      mergeSourceCount: 0,
      mergedIntoMemoId: null,
    };
    const legacyRevRecord = {
      id: "rev_legacy_1",
      memoId: legacyMemoId,
      revision: 1,
      title: "Legacy MultiRev Table",
      tags: [],
      contentJson: { type: "doc", content: [] },
      contentMarkdown: "",
      contentText: "",
      contentHash: "h_rev1",
      sharedTableRevision: 1,
      createdBy: "owner",
      createdAt: "2026-12-01T00:00:00.000Z",
    };
    await addLegacy("notebooks.json", [{ id: "nb_inbox", parentId: null, name: "Inbox", slug: "inbox", icon: "inbox", color: "#4b5563", sortOrder: 0, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" }]);
    await addLegacy("prompts.json", []);
    await addLegacy(`memos/${legacyMemoId}.json`, { memo: legacyMemoRecord, revisions: [], resources: [] });
    await legacyZipWriter.add("notes/Inbox/Legacy MultiRev Table.md", new Uint8ArrayReader(new TextEncoder().encode("# Legacy MultiRev Table\n")));
    await addLegacy(`revisions/${legacyMemoId}/rev_legacy_1.json`, legacyRevRecord);
    await addLegacy(`tables/${legacyMemoId}/r-rev_legacy_1/snapshot.json`, { header: legacyTableHeader, rowCount: 1, revisionId: "rev_legacy_1" });
    await addLegacy(`tables/${legacyMemoId}/r-rev_legacy_1/000001.json`, [{ id: "r_old", position: 1, cells: { title: "Historic Row", status: "Open", score: 10 } }]);
    await addLegacy(`tables/${legacyMemoId}/current/snapshot.json`, { header: legacyTableHeader, rowCount: 1, revisionId: null });
    await addLegacy(`tables/${legacyMemoId}/current/000001.json`, [{ id: "r_cur", position: 1, cells: { title: "Current Row", status: "Done", score: 99 } }]);
    await addLegacy("manifest.json", {
      format: "edgeever-zip",
      formatVersion: 3,
      schemaVersion: 1,
      edgeeverVersion: "2.50.0",
      buildId: "legacy-v3",
      exportedAt: "2026-12-02T00:00:00.000Z",
      includesTrash: false,
      counts: { notebooks: 1, memos: 1, revisions: 1, resources: 0, prompts: 0 },
    });
    const legacyBlob = new Blob([await legacyZipWriter.close()], { type: "application/zip" });
    const legacyParsed = await parseEdgeEverZip(legacyBlob);
    expect(legacyParsed.tableSnapshots.get(legacyMemoId)).toHaveLength(2);

    const compatTarget = createSqliteFixture();
    const cApp = new Hono();
    cApp.use("*", async (c, next) => { c.set("auth", ownerAuth); await next(); });
    cApp.onError((error, c) => c.json({ error: { code: error instanceof AppError ? error.code : "internal_error", message: error.message } }, error instanceof AppError ? error.status : 500));
    registerBackupRoutes(cApp, { clampNumber, mapMemoDetail, getMemoDetail, restoreJsonMemos, restoreJsonNotebooks, sha256Bytes, initiateResourceRestoreUpload: async () => { throw new Error("unused"); } });
    const cClient = createEdgeEverClient({ baseUrl: "https://compat.local", fetch: (input, init) => cApp.fetch(new Request(input, init), { storage: { db: compatTarget.db } }) });
    await restoreEdgeEverZip(legacyParsed, {
      restoreMemos: cClient.restoreJsonMemos,
      restoreNotebooks: cClient.restoreJsonNotebooks,
      restorePrompts: async () => {},
      tableRestore: cClient.jsonTableRestore,
    });
    const restoredLegacyCur = await getMemoDetail(compatTarget.db, "ws_default", legacyMemoId);
    expect(parseTableDocument(restoredLegacyCur.contentMarkdown).records[0].cells.title).toBe("Current Row");
    const restoredLegacyHist = await getMemoRevisionRow(compatTarget.db, "ws_default", legacyMemoId, "rev_legacy_1");
    expect(parseTableDocument(restoredLegacyHist.content_markdown).records[0].cells.title).toBe("Historic Row");
  }, 20_000);
});
