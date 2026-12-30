import { executeWorkspaceTool } from "./mcp-tool-executor";
import { readMcpTablePage } from "./mcp-table-records";
import { fixtureDatabase, meterD1 } from "./test-fixtures/metered-d1.mjs";
import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { createEdgeEverClient } from "../../../packages/client/src/index.ts";
import { createBackupTableReaders, createEdgeEverZip, parseEdgeEverZip, restoreEdgeEverZip, streamZipEntries } from "@edgeever/shared/backup-archive";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addTableRecord, applyTableView, clearTableDocumentHistory, setTableHistoryTracking, tableFieldHistory, updateTableCell,
  DEFAULT_MEMO_TITLE,
  docToText,
  getTablePageField,
  markdownToDoc,
  parseTableDocument,
  serializeTableDocument,
  setTablePageField,
} from "@edgeever/shared";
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
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter";
import {
  getMemoRevisionRow,
  listMemoRevisions,
  restoreMemoRevision,
} from "./memo-revision-service";
import { SharedTableQuery } from "./shared-table-query";
import { recordProjection, SharedTableStore } from "./shared-table-store";
import { sha256 } from "./hash-utils";
import { appendTableFormSubmission, getTableFormSource } from "./table-form-service";
import { registerSharedTableRoutes } from "./shared-table-routes";
import { registerSyncRoutes } from "./sync-routes";
import { clampNumber } from "./entity-utils";
import { isDemoModeEnabled } from "./demo-mode";
import { registerAiPromptRoutes } from "./ai-prompt-routes";
import { registerBackupRoutes } from "./backup-routes";
import { restoreJsonMemos, restoreJsonNotebooks } from "./backup-service";
import { SharedTableMigration } from "./table-storage-migration";
import { hydrateSharedMemoRows } from "./table-memo-storage";

const actor = { actorType: "user", actorId: "usr_owner" };
const workspace = "ws_default";
const fields = [
  { id: "name", name: "Name", type: "text" },
  { id: "files", name: "Files", type: "attachment" },
];
const records = Array.from({ length: 117 }, (_, i) => ({
  id: `row_${117 - i}`,
  cells: {
    name: `Task ${i}`,
    files:
      i === 0
        ? [
            {
              resourceId: "res_test",
              filename: "附件.pdf",
              mimeType: "application/pdf",
              byteSize: 7,
            },
          ]
        : [],
  },
}));
const tables = [
  { schemaVersion: 1, fields, records, view: { filters: [], sort: null } },
  {
    schemaVersion: 2,
    fields,
    records: records.slice(0, 2),
    views: [
      { id: "view_a", name: "My view", match: "all", filters: [], sorts: [] },
    ],
  },
];

async function seedLegacyMemo(db, document, id) {
  const contentMarkdown = typeof document === "string" ? document : serializeTableDocument(document);
  const doc = markdownToDoc(contentMarkdown);
  const contentJson = JSON.stringify(doc);
  const contentHash = await sha256(contentMarkdown + contentJson);
  await db.batch([
    db
      .prepare(
        "INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, ?, 'nb_inbox', 'Fixture')",
      )
      .bind(id, workspace),
    db
      .prepare(
        "INSERT INTO memo_contents (memo_id, content_markdown, content_json, content_text, content_hash, revision) VALUES (?, ?, ?, ?, ?, 0)",
      )
      .bind(id, contentMarkdown, contentJson, docToText(doc), contentHash),
  ]);
  return { id, contentMarkdown, contentHash, revision: 0 };
}

async function seededInstallation(beforeMigration) {
  const directory = mkdtempSync(join(tmpdir(), "edgeever-table-migration-"));
  const path = join(directory, "data.sqlite");
  const open = () => {
    const sqlite = new Database(path);
    sqlite.exec("PRAGMA foreign_keys = ON");
    return { sqlite, db: createSelfHostedStorageAdapter(sqlite, directory).db };
  };
  const first = open();
  const files = globSync("migrations/*.sql").map(file => file.replaceAll("\\", "/")).sort();
  // Fixture setup is atomic, avoiding a physical fsync per seed statement.
  first.sqlite.transaction(() => {
    for (const file of files.filter((file) => file < "migrations/0100"))
      first.sqlite.exec(readFileSync(file, "utf8"));
  })();
  const memos = await Promise.all(
    tables.map((table, index) =>
      seedLegacyMemo(first.db, table, `fixture_${index}`),
    ),
  );
  first.sqlite.close();
  const upgraded = open();
  upgraded.sqlite.transaction(() => {
    for (const file of files.filter((file) => file >= "migrations/0100" && (!beforeMigration || file < beforeMigration)))
      upgraded.sqlite.exec(readFileSync(file, "utf8"));
  })();
  return {
    ...upgraded,
    memos,
    open,
    cleanup: () => { Bun.gc(true); rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}

test("v4 property history survives legacy migration, atomic edits, cleanup and historical restore", async () => {
  const fixture = await seededInstallation("migrations/0119");
  const { db, sqlite } = fixture;
  try {
    // This is an actual 0118 database upgraded with the new additive migration.
    expect(sqlite.query("SELECT name FROM sqlite_master WHERE name='ee_table_property_history'").get()).toBeNull();
    sqlite.exec(readFileSync("migrations/0119_table_property_history.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0121_table_history_deletion_cycles.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0122_table_history_restorations.sql", "utf8"));
    let table = setTableHistoryTracking({ ...tables[1], fields: [{ id: "state", name: "State", type: "text" }], records: [] }, "state", true);
    table = addTableRecord(table, "task", { state: "new" }, { occurredAt: "2026-12-15T09:00Z", operationId: "create" });
    table = updateTableCell(table, "task", "state", "working", { occurredAt: "2026-12-15T10:00Z", operationId: "work" });
    const seeded = await seedLegacyMemo(db, table, "tracked_table");
    const migration = new SharedTableMigration(db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    await migration.activate();
    const store = new SharedTableStore(db);
    const first = await store.snapshot(workspace, seeded.id);
    expect(first.history).toEqual(table.history);
    expect(JSON.parse((await store.head(workspace, seeded.id)).header_json)).not.toHaveProperty("history");
    const next = updateTableCell(first, "task", "state", "testing", { occurredAt: "2026-12-15T11:00Z", operationId: "test" });
    const before = await getMemoDetail(db, workspace, seeded.id);
    const saved = await updateMemoRecord(db, workspace, seeded.id, { expectedRevision: before.revision, contentMarkdown: serializeTableDocument(next) }, actor, "test");
    expect(saved).toHaveProperty("memo");
    const after = parseTableDocument(saved.memo.contentMarkdown);
    expect(tableFieldHistory(after.history, "task", "state").map(event => event.newValue)).toEqual(["new", "working", "testing"]);
    expect(sqlite.query("SELECT count(*) AS count FROM ee_table_property_history WHERE table_id=?").get(seeded.id).count).toBe(3);
    expect(sqlite.query("SELECT cells_json FROM ee_table_versions WHERE table_id=? ORDER BY revision DESC LIMIT 1").get(seeded.id).cells_json).not.toContain("operationId");
    expect((await store.snapshot(workspace, seeded.id, 1)).history).toEqual(table.history);
    const cleaned = clearTableDocumentHistory(after, [table.history.events[0].id]);
    const clearResult = await updateMemoRecord(db, workspace, seeded.id, { expectedRevision: saved.memo.revision, contentMarkdown: serializeTableDocument(cleaned) }, actor, "test");
    expect(parseTableDocument(clearResult.memo.contentMarkdown).history.events).toHaveLength(2);
    const app = new Hono();
    app.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" }); await next(); });
    registerBackupRoutes(app, { clampNumber, mapMemoDetail, getMemoDetail });
    const client = createEdgeEverClient({ baseUrl: "https://backup.local", fetch: (input, init) => app.fetch(new Request(input, init), { storage: { db } }) });
    const version = await client.getJsonBackupState();
    const read = query => client.getJsonBackupData(version, query);
    const archive = await createEdgeEverZip({
      listNotebooks: () => read({ kind: "notebooks" }), listPrompts: async () => ({ prompts: [] }),
      getPage: async () => ({ memos: [clearResult.memo], resources: [], revisions: [], tableChunks: true, nextOffset: null }),
      ...createBackupTableReaders(read),
    }, { edgeeverVersion: "test", buildId: "property-history" });
    const backup = await parseEdgeEverZip(archive);
    const target = await seededInstallation();
    try {
      const targetMigration = new SharedTableMigration(target.db);
      let state = await targetMigration.start();
      while (state.phase === "copying") state = await targetMigration.advance();
      await targetMigration.activate();
      const targetApp = new Hono();
      targetApp.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" }); await next(); });
      registerBackupRoutes(targetApp, { clampNumber, mapMemoDetail, getMemoDetail, restoreJsonNotebooks, restoreJsonMemos });
      const destination = createEdgeEverClient({ baseUrl: "https://restore.local", fetch: (input, init) => targetApp.fetch(new Request(input, init), { storage: { db: target.db } }) });
      await restoreEdgeEverZip(backup, {
        restoreNotebooks: destination.restoreJsonNotebooks, restoreMemos: destination.restoreJsonMemos,
        restorePrompts: destination.restoreJsonAiPrompts, tableRestore: destination.jsonTableRestore,
        createResourceRestoreSink: async () => { throw new Error("No resources in history fixture"); },
      });
      const restored = parseTableDocument((await getMemoDetail(target.db, workspace, seeded.id)).contentMarkdown);
      expect(restored.history).toEqual(cleaned.history);
      expect(restored.records).toEqual(cleaned.records);
    } finally { target.sqlite.close(); target.cleanup(); }
    const head = await store.head(workspace, seeded.id);
    await store.restore(workspace, seeded.id, 1, head.revision);
    const restored = await store.snapshot(workspace, seeded.id);
    expect(restored.history).toEqual(first.history);
    expect((await store.snapshot(workspace, seeded.id, 1)).history).toEqual(first.history);
    expect(restored.records[0].cells.state).toBe("working");
    expect(sqlite.query("PRAGMA integrity_check").get().integrity_check).toBe("ok");
    expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally { sqlite.close(); fixture.cleanup(); }
}, 30_000);

test("chunked backup restore isolates restored property history from later target edits and deletions", async () => {
  const fixture = await seededInstallation();
  const { db, sqlite } = fixture;
  try {
    const migration = new SharedTableMigration(db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    await migration.activate();
    let backupTable = setTableHistoryTracking({
      schemaVersion: 3, fields: [{ id: "state", name: "State", type: "text" }], records: [],
      views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    }, "state", true);
    backupTable = addTableRecord(backupTable, "task", { state: "new" }, {
      occurredAt: "2026-12-15T09:00Z", operationId: "create",
    });
    backupTable = updateTableCell(backupTable, "task", "state", "working", {
      occurredAt: "2026-12-15T10:00Z", operationId: "backup-edit",
    });
    const created = await createMemoRecord(db, workspace, {
      notebookId: "nb_inbox", title: "Restore boundary",
      contentMarkdown: serializeTableDocument(backupTable),
    }, actor, "test");
    const id = created.id;
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" });
      await next();
    });
    registerBackupRoutes(app, { clampNumber, mapMemoDetail, getMemoDetail, restoreJsonNotebooks, restoreJsonMemos });
    registerSharedTableRoutes(app);
    const client = createEdgeEverClient({
      baseUrl: "https://restore.local",
      fetch: (input, init) => app.fetch(new Request(input, init), { storage: { db } }),
    });
    const current = await getMemoDetail(db, workspace, id);
    const version = await client.getJsonBackupState();
    const read = query => client.getJsonBackupData(version, query);
    const archive = await createEdgeEverZip({
      listNotebooks: () => read({ kind: "notebooks" }),
      listPrompts: async () => ({ prompts: [] }),
      getPage: async () => ({ memos: [current], resources: [], revisions: [], tableChunks: true, nextOffset: null }),
      ...createBackupTableReaders(read),
    }, { edgeeverVersion: "test", buildId: "restore-history-boundary" });
    const parsed = await parseEdgeEverZip(archive);

    const beforeEdit = await getMemoDetail(db, workspace, id);
    const currentDoc = parseTableDocument(beforeEdit.contentMarkdown);
    expect(tableFieldHistory(currentDoc.history, "task", "state").map(event => event.newValue)).toEqual(["new", "working"]);
    const clearedEvent = backupTable.history.events.find(event => event.newValue === "new");
    expect(clearedEvent).toBeDefined();
    let edited = updateTableCell(currentDoc, "task", "state", "testing", {
      occurredAt: "2026-12-15T11:00Z", operationId: "after-backup-edit",
    });
    edited = clearTableDocumentHistory(edited, [clearedEvent.id]);
    const saved = await updateMemoRecord(db, workspace, id, {
      expectedRevision: beforeEdit.revision, contentMarkdown: serializeTableDocument(edited),
    }, actor, "test");
    expect(saved).toHaveProperty("memo");

    const readHistory = async (through, since = 0) => {
      const response = await app.request(`/api/v1/memos/${id}/table/history`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ through, since }),
      }, { storage: { db } });
      expect(response.status).toBe(200);
      return response.json();
    };
    const oldSnapshotBeforeRestore = await readHistory(1);
    expect(oldSnapshotBeforeRestore.history.events.map(event => event.id)).toEqual(backupTable.history.events.map(event => event.id));

    await restoreEdgeEverZip(parsed, {
      restoreNotebooks: client.restoreJsonNotebooks, restoreMemos: client.restoreJsonMemos,
      restorePrompts: client.restoreJsonAiPrompts, tableRestore: client.jsonTableRestore,
      createResourceRestoreSink: async () => { throw new Error("No resources in history fixture"); },
    });
    expect(await readHistory(1)).toEqual(oldSnapshotBeforeRestore);
    const restoredMemo = await getMemoDetail(db, workspace, id);
    const restored = parseTableDocument(restoredMemo.contentMarkdown);
    expect(restored.records[0].cells.state).toBe("working");
    expect(restored.history.deleted).not.toContain(clearedEvent.id);
    expect(tableFieldHistory(restored.history, "task", "state").map(event => event.newValue)).toEqual(["new", "working"]);
    expect(restored.history.events.map(event => event.id)).toEqual(backupTable.history.events.map(event => event.id));

    const restoredRevision = restoredMemo.sharedTableRevision;
    const snapshotBeforeAdvance = await readHistory(restoredRevision);
    expect(snapshotBeforeAdvance.history.events.map(event => event.id)).toEqual(backupTable.history.events.map(event => event.id));
    expect(snapshotBeforeAdvance.history.deleted).toEqual([]);

    const deletedAgain = clearTableDocumentHistory(restored, [clearedEvent.id]);
    const resaved = await updateMemoRecord(db, workspace, id, {
      expectedRevision: restoredMemo.revision, contentMarkdown: serializeTableDocument(deletedAgain),
    }, actor, "test");
    expect(resaved).toHaveProperty("memo");
    const rereadMemo = await getMemoDetail(db, workspace, id);
    const reread = parseTableDocument(rereadMemo.contentMarkdown);
    expect(rereadMemo.sharedTableRevision).toBe(restoredRevision + 1);
    expect(reread.history.deleted).toContain(clearedEvent.id);
    expect(tableFieldHistory(reread.history, "task", "state").map(event => event.newValue)).toEqual(["working"]);
    expect((await readHistory(restoredRevision + 1)).history.deleted).toContain(clearedEvent.id);
    expect(await readHistory(restoredRevision)).toEqual(snapshotBeforeAdvance);
  } finally {
    sqlite.close();
    fixture.cleanup();
  }
}, 30_000);

test("interrupted migration resumes from committed rows and preserves v1 and v2 documents", async () => {
  const installation = await seededInstallation();
  let connection = installation;
  try {
    const migration = new SharedTableMigration(connection.db);
    await migration.start();
    let progress = await migration.advance();
    for (let calls = 0; progress.rowsCopied === 0 && calls < 30; calls++)
      progress = await migration.advance();
    expect(progress.rowsCopied).toBeGreaterThan(0);
    expect(progress.phase).toBe("copying");
    const before = await getMemoDetail(
      connection.db,
      workspace,
      installation.memos[0].id,
    );
    expect(before.contentMarkdown).toBe(installation.memos[0].contentMarkdown);
    connection.sqlite.close();
    connection = installation.open();
    const resumed = new SharedTableMigration(connection.db);
    expect(await resumed.status()).toEqual(progress);
    for (let calls = 0; progress.phase !== "ready" && calls < 30; calls++)
      progress = await resumed.advance();
    expect(progress).toMatchObject({
      phase: "ready",
      tablesCopied: 2,
      rowsCopied: 119,
    });
    expect(await resumed.advance()).toEqual(progress);
    const store = new SharedTableStore(connection.db);
    for (const memo of installation.memos) {
      const snapshot = await store.snapshot(workspace, memo.id);
      expect(snapshot).toEqual({
        ...parseTableDocument(memo.contentMarkdown),
        cellEncoding: "nullable-v1",
      });
      expect(
        (await getMemoDetail(connection.db, workspace, memo.id))
          .contentMarkdown,
      ).toBe(memo.contentMarkdown);
    }
    await resumed.activate();
    for (const memo of installation.memos) {
      const active = await getMemoDetail(connection.db, workspace, memo.id);
      expect(active.sharedTableRevision).toBe(1);
      expect(parseTableDocument(active.contentMarkdown)).toEqual(await store.snapshot(workspace, memo.id));
    }
  } finally {
    connection.sqlite.close();
    installation.cleanup();
  }
});

test("online migration catches edits during copy, behind the scan cursor and immediately before activation", async () => {
  const installation = await seededInstallation();
  const { db, sqlite } = installation;
  const migration = new SharedTableMigration(db);
  const id = installation.memos[0].id;
  try {
    await migration.start();
    let state = await migration.advance();
    while (!state.afterPosition) state = await migration.advance();
    const save = async (document) => {
      const current = await getMemoDetail(db, workspace, id);
      const result = await updateMemoRecord(db, workspace, id, {
        expectedRevision: current.revision, contentMarkdown: serializeTableDocument(document),
      }, actor, "test");
      expect(result.memo).toBeTruthy();
    };
    let document = structuredClone(tables[0]);
    document.records.reverse();
    document.records[0].cells.name = "updated during copy";
    await save(document);
    const early = await seedLegacyMemo(db, tables[1], "000-new-behind-cursor");
    const { runOnlineTableMigration } = await import("./table-storage-migration");
    // Every copy batch races an ordinary write; the baseline must still finish.
    for (let i = 0; i < 8; i++) {
      document.records[1].cells.name = "sync-" + i;
      await save(document);
      await runOnlineTableMigration(db, 1);
    }
    state = await migration.status();
    while (state.phase === "copying") state = await migration.advance();
    document.records.splice(2, 1);
    await save(document);
    await expect(migration.activate()).rejects.toMatchObject({ code: "table_migration_not_ready" });
    for (let i = 0; i < 100 && (await migration.status()).phase !== "active"; i++) {
      await runOnlineTableMigration(db, 1);
    }
    expect((await migration.status()).phase).toBe("active");
    const current = await getMemoDetail(db, workspace, id);
    expect(parseTableDocument(current.contentMarkdown).records).toEqual(parseTableDocument(serializeTableDocument(document)).records);
    expect((await getMemoDetail(db, workspace, early.id)).sharedTableRevision).toBe(1);
  } finally {
    sqlite.close();
    installation.cleanup();
  }
});

test("only the migration cron advances a Cloudflare checkpoint", async () => {
  const { default: worker } = await import("./index");
  const installation = await seededInstallation();
  try {
    const tick = async cron => {
      const work = [];
      await worker.scheduled({ cron }, { DB: installation.db }, { waitUntil: promise => work.push(promise) });
      await Promise.all(work);
    };
    const migration = new SharedTableMigration(installation.db);
    await tick("15 1 * * *");
    expect((await migration.status()).phase).toBe("legacy");
    await tick("*/5 * * * *");
    expect((await migration.status()).rowsCopied).toBeGreaterThan(0);
  } finally { installation.sqlite.close(); installation.cleanup(); }
});

test("correcting an unreadable table resumes both the initial copy and a frozen replay", async () => {
  const { runOnlineTableMigration } = await import("./table-storage-migration");
  for (const frozen of [false, true]) {
    const installation = await seededInstallation();
    const { db, sqlite } = installation;
    try {
      const migration = new SharedTableMigration(db);
      if (frozen) {
        let state = await migration.start();
        while (state.phase !== "ready") state = await migration.advance();
      }
      const bad = await createMemoRecord(db, workspace, { notebookId: "nb_inbox", contentMarkdown: "<!-- edgeever-table-v1:broken -->" }, actor, "test");
      await expect(runOnlineTableMigration(db, 100)).rejects.toMatchObject({ code: "invalid_legacy_table" });
      const markdown = serializeTableDocument(tables[1]);
      expect((await updateMemoRecord(db, workspace, bad.id, {contentMarkdown: markdown, expectedRevision: bad.revision}, actor, "test")).memo).toBeTruthy();
      if (frozen) {
        await expect(migration.advance({readRows: 1e6, writeRows: 1e6, extraBytes: 0})).rejects.toMatchObject({code: "table_migration_budget_exhausted"});
        expect(sqlite.query("SELECT markdown FROM ee_table_migration_replay WHERE image='target'").get().markdown).toContain(":broken");
      }
      expect((await runOnlineTableMigration(db, 100)).phase).toBe("active");
      const repaired = await getMemoDetail(db, workspace, bad.id);
      expect(repaired.sharedTableRevision).toBe(1);
      expect(parseTableDocument(repaired.contentMarkdown).records).toEqual(parseTableDocument(markdown).records);
    } finally { sqlite.close(); installation.cleanup(); }
  }
});

test("ordinary marker mentions stay writable and table markers following a NUL survive cutover", async () => {
  const { runOnlineTableMigration } = await import("./table-storage-migration");
  const installation = await seededInstallation();
  const { db, sqlite } = installation;
  try {
    const prose = "<!-- intro -->\nExample edgeever-table-v1: in exported files\n<!-- end -->";
    const table = structuredClone(tables[1]);
    table.records[0].cells.name = "before\0after";
    const markdown = serializeTableDocument(table);
    const old = await createMemoRecord(db, workspace, { notebookId: "nb_inbox", contentMarkdown: prose }, actor, "test");
    const legacy = await createMemoRecord(db, workspace, { notebookId: "nb_inbox", contentMarkdown: markdown }, actor, "test");
    expect((await runOnlineTableMigration(db, 100)).phase).toBe("active");
    const another = await createMemoRecord(db, workspace, { notebookId: "nb_inbox", contentMarkdown: prose }, actor, "test");
    expect(another.contentMarkdown).toBe(prose);
    expect((await updateMemoRecord(db, workspace, old.id, {contentMarkdown: prose + "!"}, actor, "test")).memo?.contentMarkdown).toBe(prose + "!");
    const migrated = await getMemoDetail(db, workspace, legacy.id);
    expect(migrated.sharedTableRevision).toBe(1);
    expect(parseTableDocument(migrated.contentMarkdown).records[0].cells.name).toBe("before\0after");
  } finally { sqlite.close(); installation.cleanup(); }
});

test("already-active 0106 databases backfill missed NUL tables across restart and concurrent saves", async () => {
  const { runOnlineTableMigration } = await import("./table-storage-migration");
  const installation = await seededInstallation("migrations/0107");
  let connection = installation;
  const table = structuredClone(tables[0]);
  table.records[0].cells.name = "before\0after";
  const ids = ["nul-a-untouched", "nul-b-edit", "nul-c-racing-save"];
  const restoredIds = ["nul-d-json", "nul-e-zip"];
  const tick = (steps = 1, allowance) => runOnlineTableMigration(connection.db, steps, allowance);
  const detail = id => getMemoDetail(connection.db, workspace, id);
  const copied = id => connection.sqlite.query("SELECT count(*) AS n FROM ee_table_records WHERE table_id=?").get(id).n;
  const save = (db, id) => {
    const next = structuredClone(table);
    next.records[0].cells.name = "edited\0value";
    return updateMemoRecord(db, workspace, id, {expectedRevision: 0, contentMarkdown: serializeTableDocument(next)}, actor, "test");
  };
  const waitForRows = async (id, target) => {
    for (let i = 0; i < 40 && copied(id) < target; i++) await tick();
    expect(copied(id)).toBe(target);
  };
  try {
    for (const id of [...ids, ...restoredIds]) await seedLegacyMemo(connection.db, table, id);
    connection.sqlite.query(`INSERT INTO memo_revisions(id,memo_id,revision,content_json,content_markdown,content_hash)
      SELECT 'old-revision',memo_id,0,content_json,content_markdown,content_hash FROM memo_contents WHERE memo_id=?`).run(ids[0]);
    const prose = await seedLegacyMemo(
      connection.db,
      "text\0 <!-- intro --> edgeever-table-v1: -->",
      "nul-prose",
    );
    // Reproduce the 0106 scan and activate its two matching baseline tables.
    const matches = connection.sqlite.query("SELECT memo_id FROM memo_contents WHERE content_markdown GLOB '*<!--*edgeever-table-v1:*-->*' ORDER BY memo_id").all();
    expect(matches.map(row => row.memo_id)).toEqual(installation.memos.map(memo => memo.id));
    const store = new SharedTableStore(connection.db);
    for (const [i, memo] of installation.memos.entries()) {
      const batch = store.stageLegacyBatch(workspace, memo.id, tables[i], 0, records.length, "original-run");
      await connection.db.batch(batch.statements);
    }
    connection.sqlite.exec("INSERT INTO ee_table_activation VALUES(1,'original-run',2,119)");
    for (const file of globSync("migrations/*.sql").map(file => file.replaceAll("\\", "/")).sort().filter(file => file >= "migrations/0107"))
      connection.sqlite.exec(readFileSync(file, "utf8"));
    expect((await detail(ids[0])).sharedTableRevision).toBeUndefined();
    await waitForRows(ids[0], 25);
    expect((await detail(ids[0])).sharedTableRevision).toBeUndefined();
    expect(parseTableDocument((await detail(ids[0])).contentMarkdown).records).toHaveLength(117);
    expect((await tick(2, {readRows: 1, writeRows: 1})).paused).toBe(true);
    expect(copied(ids[0])).toBe(25);
    connection.sqlite.exec("UPDATE ee_table_backfill SET budget_day='2000-01-01'");
    await tick(1, {readRows: 1, writeRows: 1});
    expect(copied(ids[0])).toBe(50);
    connection.sqlite.close();
    connection = installation.open();
    await waitForRows(ids[1], 25);
    const untouched = await detail(ids[0]);
    expect(untouched.sharedTableRevision).toBe(1);
    expect(untouched.revision).toBe(0);
    expect(parseTableDocument(untouched.contentMarkdown).records).toEqual(parseTableDocument(serializeTableDocument(table)).records);
    const db = connection.db;
    // Let the ordinary save replace the private head after a copier read its source.
    await runOnlineTableMigration({prepare: db.prepare.bind(db), batch: async statements => {
      expect((await save(db, ids[1])).memo?.sharedTableRevision).toBe(1);
      return db.batch(statements);
    }}, 1);
    await waitForRows(ids[2], 100);
    let published = false;
    const racing = {prepare: db.prepare.bind(db), batch: async statements => {
      if (!published) { published = true; await tick(); }
      return db.batch(statements);
    }};
    expect((await save(racing, ids[2])).memo?.sharedTableRevision).toBe(2);
    const restoredTable = {...table, records: table.records.slice(-2)};
    const restoredMarkdown = serializeTableDocument(restoredTable);
    await waitForRows(restoredIds[0], 25);
    const restoredMemo = {...await detail(restoredIds[0]), contentMarkdown: restoredMarkdown, contentJson: markdownToDoc(restoredMarkdown)};
    await restoreJsonMemos(db, workspace, [{memo: restoredMemo, revisions: []}]);
    const {ChunkedTableRestore} = await import("./backup-table-restore");
    const archive = new ChunkedTableRestore(db, workspace, "backfill-restore");
    await archive.start({memo: {...await detail(restoredIds[1]), sharedTableRevision: 1}, snapshots: 1});
    await waitForRows(restoredIds[1], 25);
    await archive.snapshot({ordinal: 0, revision: null, table: {header: {...table, records: []}, rowCount: 2}});
    await archive.rows(0, restoredTable.records.map((record, i) => ({...record, position: i + 1})));
    await archive.publish();
    await tick(100);
    for (const id of restoredIds) {
      const restored = await detail(id);
      expect(restored.sharedTableRevision).toBe(1);
      expect(parseTableDocument(restored.contentMarkdown).records).toEqual(parseTableDocument(restoredMarkdown).records);
    }
    const history = await listMemoRevisions(db, workspace, ids[0], 10, getMemoDetail);
    expect(history.map(row => row.id)).toEqual(["old-revision"]);
    expect(history[0].contentMarkdown).toBe(serializeTableDocument(table));
    for (const id of ids.slice(1)) expect(parseTableDocument((await detail(id)).contentMarkdown).records[0].cells.name).toBe("edited\0value");
    expect((await detail(prose.id)).sharedTableRevision).toBeUndefined();
    expect(connection.sqlite.query("SELECT * FROM ee_table_activation").get()).toEqual({id:1,run_id:"original-run",tables_copied:2,rows_copied:119});
    expect(await tick()).toEqual({phase:"active",tablesCopied:2,rowsCopied:119,tableId:null,afterPosition:0});
  } finally { connection.sqlite.close(); installation.cleanup(); }
});

test("claiming replay images respects the owner's space budget at commit time", async () => {
  const installation = await seededInstallation();
  const { db, sqlite } = installation;
  try {
    const migration = new SharedTableMigration(db);
    let state = await migration.start();
    while (state.phase !== "ready") state = await migration.advance();
    const table = structuredClone(tables[0]);
    table.records[0].cells.name = "updated";
    const id = installation.memos[0].id;
    expect((await updateMemoRecord(db, workspace, id, {contentMarkdown: serializeTableDocument(table)}, actor, "test")).memo).toBeTruthy();
    const unlimited = {readRows: 1e6, writeRows: 1e6, extraBytes: 1e7};
    const step = () => sqlite.query("SELECT step FROM ee_table_migration").get().step;
    const before = step();
    await expect(migration.advance({...unlimited, extraBytes: 0})).rejects.toMatchObject({code: "table_migration_budget_exhausted"});
    expect(step()).toBe(before);
    expect(sqlite.query("SELECT count(*) AS n FROM ee_table_migration_replay").get().n).toBe(0);
    expect(sqlite.query("SELECT memo_id FROM ee_table_migration_dirty").get().memo_id).toBe(id);
    await migration.advance(unlimited);
    expect(sqlite.query("SELECT count(*) AS n FROM ee_table_migration_replay").get().n).toBe(2);
  } finally { sqlite.close(); installation.cleanup(); }
});

test("catch-up handles deleting and recreating a partially copied table and converting another to text", async () => {
  const installation = await seededInstallation();
  const { db, sqlite } = installation;
  const [first, second] = installation.memos;
  const migration = new SharedTableMigration(db);
  try {
    await migration.start();
    let state = await migration.advance();
    while (!state.afterPosition) state = await migration.advance();
    sqlite.query("DELETE FROM memos WHERE id=?").run(first.id);
    await seedLegacyMemo(db, tables[1], first.id);
    while (state.phase === "copying") state = await migration.advance();
    const restored = await updateMemoRecord(db, workspace, second.id, { expectedRevision: second.revision, contentMarkdown: "ordinary note", allowDestructiveOverwrite: true },
      actor, "test", false, { before: [], after: () => [], restoreRevision: { id: "old-text", revision: 0 } });
    expect(restored.memo?.contentMarkdown).toBe("ordinary note");
    const { runOnlineTableMigration } = await import("./table-storage-migration");
    expect(await runOnlineTableMigration(db, 100)).toMatchObject({ phase: "active", tablesCopied: 1, rowsCopied: 2 });
    expect(parseTableDocument((await getMemoDetail(db, workspace, first.id)).contentMarkdown).records).toEqual(
      parseTableDocument(serializeTableDocument(tables[1])).records);
    expect((await getMemoDetail(db, workspace, second.id)).contentMarkdown).toBe("ordinary note");
  } finally {
    sqlite.close();
    installation.cleanup();
  }
});

test("a legacy table save racing another save or the cutover keeps its revision precondition", async () => {
  const installation = await seededInstallation();
  const { db, sqlite } = installation;
  const migration = new SharedTableMigration(db);
  const id = installation.memos[0].id;
  try {
    await migration.start();
    const edit = (database, value, expectedRevision) => {
      const table = structuredClone(tables[0]);
      table.records[0].cells.name = value;
      return updateMemoRecord(database, workspace, id, { expectedRevision, contentMarkdown: serializeTableDocument(table) }, actor, "test");
    };
    const beforeBatch = fn => ({ prepare: db.prepare.bind(db), batch: async statements => {
      await fn();
      return db.batch(statements);
    }});
    expect((await edit(beforeBatch(() => edit(db, "first", 0)), "stale", 0)).error).toBe("revision_conflict");
    let state = await migration.advance();
    while (state.phase === "copying") state = await migration.advance();
    let switched = false;
    const racing = beforeBatch(async () => {
      if (switched) return;
      switched = true;
      const created = await createMemoRecord(beforeBatch(() => migration.activate()), workspace,
        { notebookId: "nb_inbox", contentMarkdown: serializeTableDocument(tables[1]) }, actor, "test");
      expect(created.sharedTableRevision).toBe(1);
    });
    const result = await edit(racing, "at activation", 1);
    expect(result.memo?.revision).toBe(2);
    expect(parseTableDocument((await getMemoDetail(db, workspace, id)).contentMarkdown).records[0].cells.name).toBe("at activation");
  } finally {
    sqlite.close();
    installation.cleanup();
  }
});

test("automatic D1 work retains its checkpoint and legacy writes when its daily migration allowance runs out", async () => {
  const { runOnlineTableMigration } = await import("./table-storage-migration");
  const installation = await seededInstallation();
  const { db, sqlite } = installation;
  try {
    const paused = await runOnlineTableMigration(db, 10, {readRows: 1, writeRows: 1});
    expect(paused.phase).toBe("copying");
    expect(paused.paused).toBe(true);
    const checkpoint = sqlite.query("SELECT step FROM ee_table_migration").get().step;
    await seedLegacyMemo(db, tables[1], "quota-paused-create");
    await runOnlineTableMigration(db, 10, {readRows: 1, writeRows: 1});
    expect(sqlite.query("SELECT step FROM ee_table_migration").get().step).toBe(checkpoint);
    sqlite.exec("UPDATE ee_table_migration SET planned_writes=25000");
    expect(await new SharedTableMigration(db).status()).toMatchObject({ paused: true, reason: "table_migration_budget_exhausted" });
    sqlite.exec("UPDATE ee_table_migration SET budget_day='2000-01-01'");
    expect((await runOnlineTableMigration(db, 100, {readRows: 1000000, writeRows: 25000})).phase).toBe("active");
    expect((await getMemoDetail(db, workspace, "quota-paused-create")).sharedTableRevision).toBe(1);
  } finally {
    sqlite.close();
    installation.cleanup();
  }
});

test("field add, type change and removal preserve old values in history", async () => {
  const installation = await seededInstallation();
  try {
    const migration = new SharedTableMigration(installation.db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    const store = new SharedTableStore(installation.db);
    const id = installation.memos[1].id;
    const { records: current, ...header } = await store.snapshot(workspace, id);
    await store.apply(workspace, id, {
      expectedRevision: 1,
      header: {
        ...header,
        fields: [...fields, { id: "count", name: "Count", type: "text" }],
        records: [],
      },
      puts: [{ ...current[0], cells: { ...current[0].cells, count: "42" } }],
    });
    const { records: added, ...nextHeader } = await store.snapshot(
      workspace,
      id,
    );
    expect(added.map((row) => row.cells.count)).toEqual(["42", ""]);
    await store.apply(workspace, id, {
      expectedRevision: 2,
      header: {
        ...nextHeader,
        fields: [fields[0], { id: "count", name: "Count", type: "number" }],
        records: [],
      },
    });
    const converted = await store.snapshot(workspace, id);
    expect(converted.records.map((row) => row.cells)).toEqual([
      { name: "Task 0", count: 42 },
      { name: "Task 1", count: null },
    ]);
    await store.restore(workspace, id, 1, 3);
    expect((await store.snapshot(workspace, id)).records).toEqual(current);
    expect((await store.snapshot(workspace, id, 2)).records).toEqual(added);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("D1 applies the schema and resumes guarded batches with saved-view indexes", async () => {
  const { createRequire } = await import("node:module");
  const requireWrangler = createRequire(
    new URL("../../../packages/wrangler/package.json", import.meta.url),
  );
  const wrangler = requireWrangler.resolve("edgeever-wrangler-cli");
  const { unstable_splitSqlQuery } = await import(wrangler);
  const { Miniflare } = createRequire(wrangler)("miniflare");
  const miniflare = new Miniflare({
    modules: true,
    script: "export default {};",
    compatibilityDate: "2026-07-14",
    d1Databases: { DB: "edgeever-table-storage-test" },
  });
  try {
    const db = await miniflare.getD1Database("DB");
    const files = globSync("migrations/*.sql").map(file => file.replaceAll("\\", "/")).sort();
    const apply = (file) =>
      db.batch(
        unstable_splitSqlQuery(readFileSync(file, "utf8")).map((sql) =>
          db.prepare(sql),
        ),
      );
    for (const file of files.filter((name) => name < "migrations/0100"))
      await apply(file);
    const table = {
      ...tables[1],
      records,
      views: [
        {
          id: "by_name",
          name: "By name",
          match: "all",
          filters: [],
          sorts: [{ fieldId: "name", direction: "asc" }],
        },
      ],
    };
    const memo = await seedLegacyMemo(db, table, "d1_fixture");
    for (const file of files.filter((name) => name >= "migrations/0100"))
      await apply(file);
    const migration = new SharedTableMigration(db);
    await migration.start();
    await Promise.all([migration.advance(), migration.advance()]);
    const resumed = new SharedTableMigration(db);
    let status = await resumed.status();
    while (status.phase === "copying") status = await resumed.advance();
    expect(status).toMatchObject({
      phase: "ready",
      tablesCopied: 1,
      rowsCopied: 117,
    });
    const store = new SharedTableStore(db);
    const first = await store.query(workspace, memo.id, {
      view: table.views[0],
      includeTotal: true,
    });
    expect(first.sourceRowCount).toBe(117);
    expect(first.matchedRowCount).toBe(117);
    expect(first.records[0].id).toBe("row_117");
    const second = await store.query(workspace, memo.id, {
      view: table.views[0],
      cursor: first.next,
    });
    expect(second.records).toHaveLength(50);
    expect((await store.snapshot(workspace, memo.id)).records).toEqual(records);
    await resumed.activate();
    const current = await getMemoDetail(db, workspace, memo.id);
    const edited = parseTableDocument(current.contentMarkdown);
    edited.records[2].cells.name = "D1 edit after activation";
    const saved = await updateMemoRecord(
      db,
      workspace,
      memo.id,
      {
        expectedRevision: current.revision,
        contentMarkdown: serializeTableDocument(edited),
      },
      actor,
      "test",
    );
    expect(saved.memo.revision).toBe(current.revision + 1);
    expect(
      (await store.changes(workspace, memo.id, { since: 1 })).changes,
    ).toMatchObject([
      { id: edited.records[2].id, cells: edited.records[2].cells },
    ]);
    expect(
      parseTableDocument(
        (await getMemoDetail(db, workspace, memo.id)).contentMarkdown,
      ).records,
    ).toEqual(edited.records);
  } finally {
    await miniflare.dispose();
  }
}, 30_000);

test("reading a full 2,000-record current snapshot fits the D1 free invocation query budget", async () => {
  const installation = await seededInstallation();
  try {
    const wide = Array.from({ length: 2000 }, (_, index) => ({
      id: `wide_${index}`,
      cells: { name: `Record ${index}`, files: [] },
    }));
    const memo = await createMemoRecord(
      installation.db,
      workspace,
      {
        notebookId: "nb_inbox",
        contentMarkdown: serializeTableDocument({
          ...tables[0],
          records: wide,
        }),
      },
      actor,
      "test",
    );
    const migration = new SharedTableMigration(installation.db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    let reads = 0;
    const budgeted = {
      prepare: (sql) => {
        expect(sql).not.toContain("ee_table_versions");
        if (++reads > 50)
          throw new Error("D1 free invocation query budget exhausted");
        return installation.db.prepare(sql);
      },
      batch: (statements) => installation.db.batch(statements),
    };
    expect(
      (await new SharedTableStore(budgeted).snapshot(workspace, memo.id))
        .records,
    ).toEqual(wide);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("canceling a staged migration preserves legacy bodies and concurrent creates", async () => {
  const installation = await seededInstallation();
  try {
    const migration = new SharedTableMigration(installation.db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    const id = installation.memos[0].id;
    const created = await createMemoRecord(
        installation.db,
        workspace,
        {
          notebookId: "nb_inbox",
          contentMarkdown: serializeTableDocument(tables[0]),
        },
        actor,
        "test",
      );
    expect(created.id).toBeTruthy();
    const store = new SharedTableStore(installation.db);
    status = await migration.beginRollback();
    while (status.phase === "rolling_back") status = await migration.advance();
    expect(status.phase).toBe("legacy");
    const legacy = await getMemoDetail(installation.db, workspace, id);
    expect(legacy.contentMarkdown).toBe(installation.memos[0].contentMarkdown);
    expect(legacy.revision).toBe(installation.memos[0].revision);
    expect(
      (
        await getMemoDetail(
          installation.db,
          workspace,
          installation.memos[1].id,
        )
      ).contentMarkdown,
    ).toBe(installation.memos[1].contentMarkdown);
    await expect(store.snapshot(workspace, id)).rejects.toMatchObject({
      status: 404,
    });
    expect(
      await createMemoRecord(
        installation.db,
        workspace,
        {
          notebookId: "nb_inbox",
          contentMarkdown: serializeTableDocument(tables[0]),
        },
        actor,
        "test",
      ),
    ).toHaveProperty("id");
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("merges the current shared records with an ordinary memo", async () => {
  const installation = await seededInstallation();
  try {
    const { db } = installation;
    const migration = new SharedTableMigration(db);
    await migration.start();
    while ((await migration.advance()).phase === "copying") {}
    await migration.activate();
    const create = (contentMarkdown) => createMemoRecord(db, workspace, { notebookId: "nb_inbox", contentMarkdown }, actor, "test");
    const table = await create(serializeTableDocument({ ...tables[0], records: [{ id: "row", cells: { name: "Only row in shared storage" } }] }));
    const note = await create("Ordinary note body");
    const merged = await mergeMemosRecord(db, workspace, { memoIds: [table.id, note.id] }, actor, "test");
    expect(merged.contentText).toContain("Only row in shared storage");
    expect(merged.contentText).toContain("Ordinary note body");
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("permanent delete and empty trash remove only the affected saved view indexes", async () => {
  const installation = await seededInstallation();
  try {
    const { db, sqlite } = installation;
    const migration = new SharedTableMigration(db);
    await migration.start();
    while ((await migration.advance()).phase === "copying") {}
    await migration.activate();
    const sorted = { ...tables[1], views: [{ ...tables[1].views[0], sorts: [{ fieldId: "name", direction: "asc" }] }] };
    const create = () => createMemoRecord(db, workspace, { notebookId: "nb_inbox", contentMarkdown: serializeTableDocument(sorted) }, actor, "test");
    const first = await create();
    const second = await create();
    const keep = await create();
    const indexName = (id) => JSON.parse(sqlite.query("SELECT indexes_json FROM ee_table_heads WHERE table_id = ?").get(id).indexes_json)[0].name;
    const indexes = () => sqlite.query("SELECT name FROM sqlite_schema WHERE type = 'index' AND name GLOB 'ee_table_view_*'").all().map(({ name }) => name);
    const names = [first.id, second.id, keep.id].map(indexName);
    const env = { storage: { db } };
    await deleteMemosRecord(env, workspace, [first.id, second.id], false, actor);
    expect(indexes()).toEqual(expect.arrayContaining(names));
    await deleteMemosRecord(env, workspace, [first.id], true, actor);
    expect(indexes()).not.toContain(names[0]);
    await emptyTrashMemosRecord(env, workspace, actor);
    expect(indexes()).toEqual([names[2]]);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("ordinary memo saves after cutover persist only changed shared records", async () => {
  const installation = await seededInstallation();
  const { db, sqlite, memos } = installation;
  try {
    const migration = new SharedTableMigration(db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    expect((await migration.activate()).phase).toBe("active");
    const memo = memos[0];
    const document = parseTableDocument(memo.contentMarkdown);
    document.records[1].cells.name = "Updated through ordinary memo save";
    const saved = await updateMemoRecord(
      db,
      workspace,
      memo.id,
      {
        expectedRevision: memo.revision,
        contentMarkdown: serializeTableDocument(document),
      },
      actor,
      "test",
    );
    expect(parseTableDocument(saved.memo.contentMarkdown).records).toEqual(
      document.records,
    );
    expect(
      parseTableDocument(
        (await getMemoDetail(db, workspace, memo.id)).contentMarkdown,
      ).records,
    ).toEqual(document.records);
    expect(
      (await new SharedTableStore(db).changes(workspace, memo.id, { since: 1 }))
        .changes,
    ).toMatchObject([
      {
        id: document.records[1].id,
        deleted: false,
        cells: document.records[1].cells,
      },
    ]);
    const stored = sqlite
      .query(
        "SELECT content_markdown, shared_table_revision FROM memo_contents WHERE memo_id = ?",
      )
      .get(memo.id);
    expect(stored.shared_table_revision).toBe(2);
    expect(stored.content_markdown).not.toContain(
      "Updated through ordinary memo save",
    );
  } finally {
    sqlite.close();
    installation.cleanup();
  }
});

test("backup reads current and historical shared rows in version-bound chunks", async () => {
  const installation = await seededInstallation();
  try {
    const { db, memos } = installation;
    const migration = new SharedTableMigration(db);
    await migration.start();
    while ((await migration.advance()).phase === "copying") {}
    await migration.activate();
    const app = new Hono();
    app.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" }); await next(); });
    registerBackupRoutes(app, { clampNumber: (value, min, max) => Math.min(max, Math.max(min, value)), mapMemoDetail, getMemoDetail });
    const env = { storage: { db } };
    const id = memos[0].id;
    const before = await getMemoDetail(db, workspace, id);
    const edit = parseTableDocument(before.contentMarkdown);
    edit.records[0].cells.name = "Current value";
    expect((await updateMemoRecord(db, workspace, id, { expectedRevision: before.revision, contentMarkdown: serializeTableDocument(edit) }, actor, "test")).memo).toBeTruthy();
    const stateBeforeLegacy = await (await app.request("/api/v1/backups/state", {}, env)).json();
    const emptyHistory = await (await app.request(`/api/v1/backups/data?${new URLSearchParams({ identity: stateBeforeLegacy.identity, revision: stateBeforeLegacy.backupRevision, kind: "revisions", memoId: id })}`, {}, env)).json();
    expect(emptyHistory.revisions).toEqual([]);
    await db.prepare(`INSERT INTO memo_revisions(id,memo_id,revision,title,content_json,content_markdown,content_hash,created_by,shared_table_revision)
      VALUES('legacy-rev-1', ?, 1, 'Fixture', '{"type":"doc","content":[]}', '', 'legacy-hash', 'test', 1)`).bind(id).run();
    const state = await (await app.request("/api/v1/backups/state", {}, env)).json();
    const read = (input) => app.request(`/api/v1/backups/data?${new URLSearchParams({ identity: state.identity, revision: state.backupRevision, ...input })}`, {}, env);
    const catalog = await (await read({ kind: "memos", tableChunks: "1" })).json();
    expect(catalog.memos.find((memo) => memo.id === id)).toMatchObject({ sharedTableRevision: 2, contentMarkdown: "" });
    const history = await (await read({ kind: "revisions", memoId: id })).json();
    const [revision] = history.revisions;
    expect(revision).toMatchObject({ sharedTableRevision: 1, contentMarkdown: "" });
    for (const [series, name] of [[{}, "Current value"], [{ revisionId: revision.id }, records[0].cells.name]]) {
      const rows = [];
      let after = "";
      do {
        const page = await read({ kind: "table", memoId: id, after, ...series });
        expect(page.status).toBe(200);
        const result = await page.json();
        expect(result.rows.length).toBeLessThanOrEqual(25);
        rows.push(...result.rows);
        after = result.nextCursor;
      } while (after !== null);
      rows.sort((a, b) => a.position - b.position);
      expect(rows.map((row) => row.id)).toEqual(records.map((row) => row.id));
      expect(rows[0].cells.name).toBe(name);
    }
    await db.prepare("UPDATE memos SET title = 'Changed during backup' WHERE id = ?").bind(id).run();
    expect((await read({ kind: "table", memoId: id })).status).toBe(409);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("publishes a chunked restore only when every snapshot is complete and the destination is unchanged", async () => {
  const installation = await seededInstallation();
  try {
    const { db, memos } = installation;
    const migration = new SharedTableMigration(db);
    await migration.start();
    while ((await migration.advance()).phase === "copying") {}
    await migration.activate();
    const app = new Hono();
    app.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" }); await next(); });
    app.onError((error, c) => c.json({ error: { code: error.code, message: error.message } }, error.status ?? 500));
    registerBackupRoutes(app, { clampNumber: (value, min, max) => Math.min(max, Math.max(min, value)), mapMemoDetail, getMemoDetail });
    const env = { storage: { db } };
    const id = memos[0].id;
    const before = await getMemoDetail(db, workspace, id);
    const memo = { ...before, title: "Restored", contentMarkdown: "", contentText: "", contentJson: markdownToDoc("") };
    const revision = { id: "restored-history", memoId: id, revision: 1, title: "History", tags: [], createdAt: before.createdAt,
      createdBy: "backup", contentMarkdown: "", contentText: "", contentJson: memo.contentJson, contentHash: "history", sharedTableRevision: 1 };
    const snapshots = [
      { ordinal: 0, revision, table: { header: { ...tables[0], records: [] }, rowCount: 2 } },
      { ordinal: 1, revision: null, table: { header: { ...tables[1], records: [] }, rowCount: 1 } },
    ];
    const send = (restoreId, input) => app.request(`/api/v1/restores/json/tables/${restoreId}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    }, env);
    const stage = async (restoreId) => {
      expect((await send(restoreId, { action: "start", memo, snapshots: 2 })).status).toBe(200);
      for (const snapshot of snapshots) expect((await send(restoreId, { action: "snapshot", ...snapshot })).status).toBe(200);
      const put = { action: "rows", ordinal: 0, rows: [
        { ...records[0], position: 5 }, { ...records[1], position: 8 },
      ] };
      expect((await send(restoreId, put)).status).toBe(200);
      expect((await send(restoreId, put)).status).toBe(200);
    };
    const lastRow = { action: "rows", ordinal: 1, rows: [{ ...records[1], position: 8 }] };
    const interrupted = crypto.randomUUID();
    await stage(interrupted);
    expect((await send(interrupted, { action: "publish" })).status).toBe(409);
    expect((await getMemoDetail(db, workspace, id)).contentMarkdown).toBe(before.contentMarkdown);
    expect((await send(interrupted, { action: "cancel" })).status).toBe(200);
    expect((await send(interrupted, lastRow)).status).toBe(404);

    const concurrent = crypto.randomUUID();
    await stage(concurrent);
    expect((await send(concurrent, lastRow)).status).toBe(200);
    await db.prepare("UPDATE memos SET title = 'Destination changed' WHERE id = ?").bind(id).run();
    expect((await send(concurrent, { action: "publish" })).status).toBe(409);
    expect((await getMemoDetail(db, workspace, id)).title).toBe("Destination changed");
    await db.prepare("UPDATE ee_table_restore_jobs SET updated_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(concurrent).run();

    const successful = crypto.randomUUID();
    await stage(successful);
    expect(await db.prepare("SELECT id FROM ee_table_restore_jobs WHERE id = ?").bind(concurrent).first()).toBeNull();
    expect((await send(successful, lastRow)).status).toBe(200);
    const publish = await send(successful, { action: "publish" });
    expect(publish.status).toBe(200);
    expect((await send(successful, { action: "publish" })).status).toBe(200);
    const current = await getMemoDetail(db, workspace, id);
    expect(current.title).toBe("Restored");
    expect(parseTableDocument(current.contentMarkdown).records).toEqual([records[1]]);
    const historical = await getMemoRevisionRow(db, workspace, id, revision.id);
    expect(parseTableDocument(historical.content_markdown).records).toEqual(records.slice(0, 2));
    expect((await new SharedTableStore(db).changes(workspace, id, { since: current.sharedTableRevision - 1 })).changes.some((row) => row.id === records[0].id && row.deleted)).toBe(true);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("chunked backup round-trips legacy data beyond the table editor's add-record limit", async () => {
  const installation = await seededInstallation();
  try {
    const { db } = installation;
    const legacy = {
      ...tables[0],
      fields: fields.slice(0, 1),
      records: Array.from({ length: 2_001 }, (_, i) => ({ id: `existing-${i}`, cells: { name: `Value ${i}` } })),
    };
    const { id } = await seedLegacyMemo(db, legacy, "legacy-over-editor-limit");
    const automated = {
      schemaVersion: 3,
      fields: [
        { id: "status", name: "Status", type: "select", options: ["open", "done"] },
        { id: "due", name: "Due", type: "date" },
        { id: "stamp", name: "Finished", type: "datetime" },
        { id: "count", name: "Count", type: "number" },
        { id: "result", name: "Result", type: "number" },
      ],
      views: [
        { ...tables[1].views[0], layout: { type: "board", fieldId: "status" } },
        { ...tables[1].views[0], id: "calendar", name: "Calendar", layout: { type: "calendar", fieldId: "due" } },
      ],
      records: [{ id: "task", cells: { status: "done", due: "2026-12-12", stamp: "2026-12-12T03:00:00.000Z", count: 1, result: null } }],
      computed: { result: { op: "multiply", left: { field: "count" }, right: 2 } },
      rules: [{ trigger: "create", condition: true, actions: [
        { field: "stamp", value: { triggerTime: true } },
        { field: "count", value: { op: "add", left: { field: "count" }, right: 1 } },
      ] }],
    };
    const automationId = "automated-table-backup";
    await seedLegacyMemo(db, automated, automationId);
    const migration = new SharedTableMigration(db);
    await migration.start();
    while ((await migration.advance()).phase === "copying") {}
    await migration.activate();
    const beforeBackup = parseTableDocument((await getMemoDetail(db, workspace, automationId)).contentMarkdown);
    expect(beforeBackup).toMatchObject(automated);
    const app = new Hono();
    app.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" }); await next(); });
    app.onError((error, c) => c.json({ error: { code: error.code, message: error.message } }, error.status ?? 500));
    registerBackupRoutes(app, {
      clampNumber: (value, min, max) => Math.min(max, Math.max(min, value)), mapMemoDetail, getMemoDetail,
      restoreJsonMemos, restoreJsonNotebooks,
    });
    const client = createEdgeEverClient({
      baseUrl: "https://backup.local",
      fetch: (input, init) => app.fetch(new Request(input, init), { storage: { db } }),
    });
    const state = await client.getJsonBackupState();
    const read = (query) => client.getJsonBackupData(state, query);
    const archive = await createEdgeEverZip({
      listNotebooks: () => read({ kind: "notebooks" }),
      listPrompts: () => read({ kind: "prompts" }),
      getPage: async () => {
        const page = await read({ kind: "memos", tableChunks: "1" });
        return { ...page, tableChunks: state.tableChunks, totalCount: state.counts.memos, nextOffset: null };
      },
      readTable: (memoId, _revisionId, after) => read({ kind: "table", memoId, after }),
    }, { edgeeverVersion: "2.31.2", buildId: "legacy-table-backup-test" });
    const parsed = await parseEdgeEverZip(archive);
    expect(parsed.tableSnapshots.get(id)[0].rowCount).toBe(2_001);
    expect(parsed.tableSnapshots.get(automationId)[0].rowCount).toBe(1);
    const env = { storage: { db } };
    await deleteMemosRecord(env, workspace, [id, automationId], false, actor);
    await deleteMemosRecord(env, workspace, [id, automationId], true, actor);
    expect(await getMemoDetail(db, workspace, automationId)).toBeFalsy();
    await restoreEdgeEverZip(parsed, {
      restoreNotebooks: client.restoreJsonNotebooks, restoreMemos: client.restoreJsonMemos,
      restorePrompts: async () => {}, tableRestore: client.jsonTableRestore,
      createResourceRestoreSink: () => { throw new Error("No resource blobs were exported"); },
    });
    const restoredAutomation = await getMemoDetail(db, workspace, automationId);
    expect(parseTableDocument(restoredAutomation.contentMarkdown)).toEqual(beforeBackup);
    const restored = await getMemoDetail(db, workspace, id);
    expect(parseTableDocument(restored.contentMarkdown).records).toEqual(legacy.records);
    const document = parseTableDocument(restored.contentMarkdown);
    document.records[0].cells.name = "An edited legacy row";
    const result = await updateMemoRecord(db, workspace, id, {
      expectedRevision: restored.revision, contentMarkdown: serializeTableDocument(document),
    }, actor, "test");
    expect(parseTableDocument(result.memo.contentMarkdown).records[0].cells.name).toBe("An edited legacy row");
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
}, 30_000);

test("new tables and memo history use shared revisions after activation", async () => {
  const installation = await seededInstallation();
  try {
    const { db, sqlite } = installation;
    const migration = new SharedTableMigration(db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    await migration.activate();
    const created = await createMemoRecord(
      db,
      workspace,
      {
        notebookId: "nb_inbox",
        contentMarkdown: serializeTableDocument(tables[1]),
      },
      actor,
      "test",
    );
    expect(
      sqlite
        .query(
          "SELECT shared_table_revision FROM memo_contents WHERE memo_id = ?",
        )
        .get(created.id).shared_table_revision,
    ).toBe(1);
    const changed = parseTableDocument(created.contentMarkdown);
    changed.records[0].cells.name = "Current after save";
    await updateMemoRecord(
      db,
      workspace,
      created.id,
      {
        expectedRevision: created.revision,
        contentMarkdown: serializeTableDocument(changed),
      },
      actor,
      "test",
    );
    const revision = sqlite
      .query(
        "SELECT id, shared_table_revision FROM memo_revisions WHERE memo_id = ?",
      )
      .get(created.id);
    expect(revision).toBeNull();
    const store = new SharedTableStore(db);
    expect((await store.snapshot(workspace, created.id, 1)).records).toEqual(
      tables[1].records,
    );
    await store.restore(workspace, created.id, 1, 2);
    const restored = await store.snapshot(workspace, created.id);
    expect(restored.records).toEqual(
      tables[1].records,
    );
    expect(
      (
        await new SharedTableStore(db).changes(workspace, created.id, {
          since: 2,
        })
      ).changes.find(row => row.id === tables[1].records[0].id).cells.name,
    ).toBe(tables[1].records[0].cells.name);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

for (const version of [3, 4]) test(`an active table form appends one record without reading the current table snapshot (v${version})`, async () => {
  const installation = await seededInstallation();
  try {
    const { db, memos } = installation;
    const formId = "automated-form";
    await seedLegacyMemo(db, {
      schemaVersion: version,
      ...(version === 4 && { history: { events: [], deleted: [] } }),
      fields: [fields[0], { id: "status", name: "Status", type: "select", options: ["Submitted"], ...(version === 4 && { trackHistory: true }) },
        { id: "stamp", name: "Submitted at", type: "datetime" }, { id: "summary", name: "Summary", type: "text" }],
      views: [{ ...tables[1].views[0], layout: { type: "board", fieldId: "status" } }],
      computed: { summary: { field: "name" } },
      rules: [{ trigger: "create", condition: { op: "eq", left: { field: "summary" }, right: "Form task" },
        actions: [{ field: "status", value: "Submitted" }, { field: "stamp", value: { triggerTime: true } }] }],
      records: [],
    }, formId);
    expect((await getTableFormSource(db, workspace, formId)).document.fields.map(field => field.id)).not.toContain("summary");
    const migration = new SharedTableMigration(db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    await migration.activate();
    const id = memos[0].id;
    const queries = [];
    const tracked = {
      prepare: (sql) => {
        queries.push(sql);
        return db.prepare(sql);
      },
      batch: (statements) => db.batch(statements),
    };
    await appendTableFormSubmission(
      tracked,
      {
        memo_id: id,
        workspace_id: workspace,
        created_by: actor.actorId,
        fields_json: JSON.stringify([{ fieldId: "name", required: true }]),
      },
      { name: "Published form response" },
      new Map(),
    );
    await appendTableFormSubmission(tracked, {
      memo_id: formId, workspace_id: workspace, created_by: actor.actorId,
      fields_json: JSON.stringify([{ fieldId: "name", required: true }, { fieldId: "summary", required: true }]),
    }, { name: "Form task", summary: "Not a formula result" }, new Map());
    expect((await getTableFormSource(db, workspace, formId)).document.fields.map(field => field.id)).not.toContain("summary");
    const submitted = parseTableDocument((await getMemoDetail(db, workspace, formId)).contentMarkdown);
    expect(submitted.records).toHaveLength(1);
    expect(submitted.records[0].cells.summary).not.toBe("Not a formula result");
    expect(submitted.records[0].cells).toMatchObject({ name: "Form task", status: "Submitted", stamp: expect.stringMatching(/T.*Z$/) });
    expect(submitted.computed).toEqual({ summary: { field: "name" } });
    if (version === 4) {
      expect(submitted.history.events).toHaveLength(1);
      expect(submitted.history.events[0]).toMatchObject({ fieldId: "status", source: "automation", newValue: "Submitted" });
    }
    const shared = new SharedTableStore(db);
    const head = await shared.head(workspace, formId);
    const invalidHeader = { ...JSON.parse(head.header_json), computed: { summary: { op: "add", left: 1, right: "wrong" } } };
    await expect(shared.apply(workspace, formId, { expectedRevision: head.revision, header: invalidHeader, puts: [], deletes: [] }))
      .rejects.toMatchObject({ code: "invalid_table_calculation", status: 400 });
    const projectedSearch = recordProjection(submitted, submitted.records[0]);
    expect(projectedSearch.search.match(/Form task/g)).toHaveLength(1);
    const query = new SharedTableQuery(db, workspace);
    for (const view of [
      { match: "all", filters: [{ fieldId: "summary", operator: "eq", value: "Form task" }], sorts: [] },
      { match: "all", filters: [], sorts: [{ fieldId: "summary", direction: "asc" }] },
    ]) await expect(query.query(workspace, formId, { view })).rejects.toMatchObject({ code: "table_formula_query_not_supported", status: 400 });
    expect(
      queries.some((query) =>
        /ORDER BY (?:p\.)?position|c\.content_json/.test(query),
      ),
    ).toBe(false);
    const delta = await new SharedTableStore(db).changes(workspace, id, {
      since: 1,
    });
    expect(delta.changes).toMatchObject([
      { deleted: false, cells: { name: "Published form response", files: [] } },
    ]);
    const current = parseTableDocument(
      (await getMemoDetail(db, workspace, id)).contentMarkdown,
    );
    expect(current.records).toHaveLength(records.length + 1);
    expect(current.records.at(-1).id).toBe(delta.changes[0].id);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("legacy sync and the default backup entry read current shared records and revision snapshots", async () => {
  const installation = await seededInstallation();
  try {
    const { db } = installation;
    const migration = new SharedTableMigration(db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    await migration.activate();
    const created = await createMemoRecord(
      db,
      workspace,
      {
        notebookId: "nb_inbox",
        contentMarkdown: serializeTableDocument(tables[1]),
      },
      actor,
      "test",
    );
    const changed = parseTableDocument(created.contentMarkdown);
    changed.records[0].cells.name = "Visible in sync and backup";
    await updateMemoRecord(
      db,
      workspace,
      created.id,
      {
        expectedRevision: created.revision,
        contentMarkdown: serializeTableDocument(changed),
      },
      actor,
      "test",
    );
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("auth", {
        kind: "user",
        actorId: actor.actorId,
        workspaceId: workspace,
        role: "owner",
      });
      await next();
    });
    const common = {
      clampNumber: (n, min, max) =>
        Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min,
      mapMemoDetail,
    };
    registerSyncRoutes(app, common);
    registerSharedTableRoutes(app);
    registerBackupRoutes(app, { ...common, getMemoDetail });
    const get = async (url) => {
      const response = await app.request(url, undefined, { storage: { db } });
      expect(response.status).toBe(200);
      return response.json();
    };
    const deltaResponse = await app.request(
      `/api/v1/memos/${created.id}/table/changes`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ since: 1 }),
      },
      { storage: { db } },
    );
    expect(deltaResponse.status).toBe(200);
    expect((await deltaResponse.json()).changes).toMatchObject([
      { id: changed.records[0].id, cells: changed.records[0].cells },
    ]);
    const snapshot = await get("/api/v1/sync/bootstrap?limit=20");
    expect(
      parseTableDocument(
        snapshot.memos.find((memo) => memo.id === created.id).contentMarkdown,
      ).records,
    ).toEqual(changed.records);
    const sync = await get("/api/v1/sync/changes?cursor=0&limit=50");
    expect(
      parseTableDocument(
        sync.changes.find((change) => change.entityId === created.id).memo
          .contentMarkdown,
      ).records,
    ).toEqual(changed.records);
    const { identity, backupRevision } = await get("/api/v1/backups/state");
    const backup = await get(
      `/api/v1/backups/data?kind=memos&limit=25&identity=${encodeURIComponent(identity)}&revision=${backupRevision}`,
    );
    expect(
      parseTableDocument(
        backup.memos.find((memo) => memo.id === created.id).contentMarkdown,
      ).records,
    ).toEqual(changed.records);
    expect(
      backup.revisions.filter((revision) => revision.memoId === created.id),
    ).toEqual([]);
    await db
      .prepare(
        `INSERT INTO memo_revisions(id,memo_id,revision,title,content_json,content_markdown,content_hash,created_by,shared_table_revision)
         VALUES('legacy-rev-sync', ?, 1, 'Fixture', '{"type":"doc","content":[]}', '', 'legacy-hash', 'test', 1)`,
      )
      .bind(created.id)
      .run();
    const { identity: legacyIdentity, backupRevision: legacyBackupRevision } = await get("/api/v1/backups/state");
    const legacyBackup = await get(
      `/api/v1/backups/data?kind=memos&limit=25&identity=${encodeURIComponent(legacyIdentity)}&revision=${legacyBackupRevision}`,
    );
    expect(
      parseTableDocument(
        legacyBackup.revisions.find((revision) => revision.memoId === created.id)
          .contentMarkdown,
      ).records,
    ).toEqual(tables[1].records);
    const exportedMemo = backup.memos.find((memo) => memo.id === created.id);
    const exportedRevisions = legacyBackup.revisions.filter(
      (revision) => revision.memoId === created.id,
    );
    const newRecords = { ...changed, records: changed.records.slice(0, 1) };
    const beforeRestore = await getMemoDetail(db, workspace, created.id);
    await updateMemoRecord(
      db,
      workspace,
      created.id,
      {
        expectedRevision: beforeRestore.revision,
        contentMarkdown: serializeTableDocument(newRecords),
      },
      actor,
      "test",
    );
    await restoreJsonMemos(db, workspace, [
      { memo: exportedMemo, revisions: exportedRevisions },
    ]);
    expect(
      parseTableDocument(
        (await getMemoDetail(db, workspace, created.id)).contentMarkdown,
      ).records,
    ).toEqual(changed.records);
    const listed = await listMemoRevisions(db, workspace, created.id, 10, getMemoDetail);
    expect(listed).toHaveLength(1);
    expect(
      parseTableDocument(
        (
          await getMemoRevisionRow(db, workspace, created.id, listed[0].id)
        ).content_markdown,
      ).records,
    ).toEqual(tables[1].records);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

for (const storage of ["legacy", "shared"]) {
  test(`${storage} row pages only write back explicit changes to the normalized title`, async () => {
    const { db, sqlite, cleanup } = await seededInstallation();
    try {
      const row = { id: "task", cells: { name: "Task 1" } };
      const table = { ...tables[1], fields: [{ ...fields[0], page: true }], records: [row] };
      const { id } = await seedLegacyMemo(db, table, "row_titles");
      if (storage === "shared") {
        const migration = new SharedTableMigration(db);
        let state = await migration.start();
        while (state.phase === "copying") state = await migration.advance();
        await migration.activate();
      }
      const note = await createMemoRecord(db, workspace, { notebookId: "nb_inbox" }, actor, "test");
      const save = input => updateMemoRecord(db, workspace, note.id, input, actor, "test");
      const readTable = () => getMemoDetail(db, workspace, id);
      const before = await readTable();
      expect(before.sharedTableRevision != null).toBe(storage === "shared");
      for (const [stored, change] of [
        ["", { tags: ["tag-only"] }],
        [null, { contentMarkdown: "Body only" }],
        ["  ", { title: "", contentMarkdown: "Same default title" }],
        ["  Task 1  ", { title: "Task 1", tags: ["same-title"] }],
        ["Task 1", { title: "Task 1", contentMarkdown: "Same title" }],
      ]) {
        sqlite.query("UPDATE memos SET row_table_id = ?, row_record_id = ?, title = ? WHERE id = ?")
          .run(id, row.id, stored, note.id);
        const { memo } = await save(change);
        if (change.tags) expect(memo.tags).toEqual(change.tags);
        if (change.contentMarkdown) expect(memo.contentMarkdown).toBe(change.contentMarkdown);
        const after = await readTable();
        expect(after.contentMarkdown).toBe(before.contentMarkdown);
        expect(after.revision).toBe(before.revision);
        expect(after.sharedTableRevision).toBe(before.sharedTableRevision);
      }
      const cell = async () => parseTableDocument((await readTable()).contentMarkdown).records[0].cells.name;
      expect((await save({ title: "  Renamed  " })).memo.title).toBe("Renamed");
      expect(await cell()).toBe("Renamed");
      expect((await save({ title: "" })).memo.title).toBe(DEFAULT_MEMO_TITLE);
      expect(await cell()).toBe("");
    } finally {
      sqlite.close();
      cleanup();
    }
  });

  // Linked-note renames bypassed automation only after shared storage activation.
  test(`${storage} row note renames apply rules and roll back invalid actions with the note`, async () => {
    const { db, sqlite, cleanup } = await seededInstallation();
    try {
      const document = { schemaVersion: 3, fields: [{ id: "name", name: "Name", type: "text", page: true },
        { id: "count", name: "Count", type: "number" }],
        views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
        records: [{ id: "task", cells: { name: "Original", count: 0 } }],
        rules: [{ trigger: { field: "name" }, condition: true, actions: [
          { field: "count", value: { op: "add", left: { field: "count" }, right: 1 } },
          { field: "name", value: { op: "if", condition: { op: "eq", left: { field: "name" }, right: "Replace" }, yes: "Automated", no: { field: "name" } } },
        ] }],
      };
      await seedLegacyMemo(db, document, "automated_page");
      if (storage === "shared") {
        const migration = new SharedTableMigration(db);
        let state = await migration.start();
        while (state.phase === "copying") state = await migration.advance();
        await migration.activate();
      }
      const note = await createMemoRecord(db, workspace, { notebookId: "nb_inbox", title: "Original" }, actor, "test");
      sqlite.query("UPDATE memos SET row_table_id = 'automated_page', row_record_id = 'task' WHERE id = ?").run(note.id);
      const changed = await updateMemoRecord(db, workspace, note.id, { title: "Replace" }, actor, "test");
      expect(changed.memo.title).toBe("Automated");
      const read = async () => parseTableDocument((await getMemoDetail(db, workspace, "automated_page")).contentMarkdown);
      expect((await read()).records[0].cells).toEqual({ name: "Automated", count: 1 });
      await updateMemoRecord(db, workspace, note.id, { contentMarkdown: "Only the body" }, actor, "test");
      expect((await read()).records[0].cells.count).toBe(1);
      const invalid = await read();
      invalid.rules[0].actions[0].value = "wrong";
      // Simulate an older readable configuration. A failed rename must not save the note either.
      if (storage === "shared") sqlite.query("UPDATE ee_table_heads SET header_json = ? WHERE table_id = 'automated_page'")
        .run(JSON.stringify({ ...invalid, records: [] }));
      else sqlite.query("UPDATE memo_contents SET content_markdown = ? WHERE memo_id = 'automated_page'").run(serializeTableDocument(invalid));
      const failed = await updateMemoRecord(db, workspace, note.id, { title: "Rejected" }, actor, "test");
      expect(failed).toMatchObject({ error: "invalid_table_calculation", status: 400 });
      expect((await getMemoDetail(db, workspace, note.id)).title).toBe("Automated");
      expect((await read()).records[0].cells.count).toBe(1);
    } finally { sqlite.close(); cleanup(); }
  });

  test(`${storage} row notes work on any single text column and switching columns preserves existing note titles`, async () => {
    const { db, sqlite, cleanup } = await seededInstallation();
    try {
      const table = {
        schemaVersion: 1,
        fields: [
          { id: "code", name: "Code", type: "number" },
          { id: "title", name: "Title", type: "text", page: true },
          { id: "alt", name: "Alt", type: "text" },
        ],
        records: [{ id: "row_1", cells: { code: 42, title: "Second column note", alt: "" } }],
        view: { filters: [], sort: null },
      };
      const { id } = await seedLegacyMemo(db, table, "non_first_page");
      if (storage === "shared") {
        const migration = new SharedTableMigration(db);
        let state = await migration.start();
        while (state.phase === "copying") state = await migration.advance();
        await migration.activate();
      }
      const app = new Hono();
      app.use("*", async (c, next) => {
        c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" });
        await next();
      });
      app.onError((error, c) => c.json({ error: { code: error.code, message: error.message } }, error.status ?? 500));
      registerSharedTableRoutes(app);
      const client = createEdgeEverClient({
        baseUrl: "http://edgeever.test",
        fetch: (input, init) => app.fetch(new Request(input, init), { storage: { db } }),
      });

      const opened = (await client.openTablePage(id, "row_1")).memo;
      expect(opened.title).toBe("Second column note");
      expect(opened.rowPage).toEqual({ tableId: id, recordId: "row_1" });

      const renamedInNote = (await updateMemoRecord(db, workspace, opened.id, {
        expectedRevision: opened.revision, title: "Updated from note", contentMarkdown: "Body text",
      }, actor, "test")).memo;
      const readTable = async () => parseTableDocument((await getMemoDetail(db, workspace, id)).contentMarkdown);
      let current = await readTable();
      expect(current.records[0].cells).toEqual({ code: 42, title: "Updated from note", alt: "" });

      // Older client save omits `page` on the non-first column; server preserves it and syncs the edited title.
      const legacySave = structuredClone(current);
      delete legacySave.fields[1].page;
      legacySave.records[0].cells.title = "Updated from table";
      await updateMemoRecord(db, workspace, id, { contentMarkdown: serializeTableDocument(legacySave) }, actor, "test");
      expect((await getMemoDetail(db, workspace, opened.id)).title).toBe("Updated from table");
      current = await readTable();
      expect(getTablePageField(current)?.id).toBe("title");

      // Switching to another text column with an empty cell must not bulk-overwrite existing linked note titles.
      const switched = setTablePageField(current, "alt");
      await updateMemoRecord(db, workspace, id, { contentMarkdown: serializeTableDocument(switched) }, actor, "test");
      expect((await getMemoDetail(db, workspace, opened.id)).title).toBe("Updated from table");
      current = await readTable();
      expect(getTablePageField(current)?.id).toBe("alt");

      // Subsequent edits on the newly selected column and note rename sync with the new column.
      const editedAlt = structuredClone(current);
      editedAlt.records[0].cells.alt = "Switched column title";
      await updateMemoRecord(db, workspace, id, { contentMarkdown: serializeTableDocument(editedAlt) }, actor, "test");
      const afterAltEdit = await getMemoDetail(db, workspace, opened.id);
      expect(afterAltEdit.title).toBe("Switched column title");

      await updateMemoRecord(db, workspace, opened.id, {
        expectedRevision: afterAltEdit.revision, title: "Final note title",
      }, actor, "test");
      current = await readTable();
      expect(current.records[0].cells).toEqual({ code: 42, title: "Updated from table", alt: "Final note title" });
      expect((await getMemoDetail(db, workspace, opened.id)).contentText).toBe("Body text");
      expect(renamedInNote.id).toBe(opened.id);
    } finally {
      sqlite.close();
      cleanup();
    }
  });
}

test("0116 upgrades active tables, opens a row once and restores the same note through the default ZIP", async () => {
  const source = await seededInstallation("migrations/0116");
  const target = await seededInstallation();
  const json = await seededInstallation();
  try {
    const id = "legacy_pages";
    const longTitle = "长".repeat(161);
    await seedLegacyMemo(source.db, { ...tables[1], records: [
      { ...records[0], cells: { name: longTitle, files: [] } }, records[1],
    ] }, id);
    for (const { db } of [source, target, json]) {
      const migration = new SharedTableMigration(db);
      await migration.start();
      while ((await migration.advance()).phase === "copying") {}
      await migration.activate();
    }
    const before = await getMemoDetail(source.db, workspace, id);
    source.sqlite.exec(readFileSync("migrations/0116_table_row_pages.sql", "utf8"));
    source.sqlite.exec(readFileSync("migrations/0124_table_page_notebook.sql", "utf8"));
    source.sqlite.exec(readFileSync("migrations/0129_resource_source_modified_at.sql", "utf8"));
    source.sqlite.close();
    Object.assign(source, source.open());
    const { db, sqlite } = source;
    expect(await getMemoDetail(db, workspace, id)).toEqual(before);
    const makeClient = (database) => {
      const app = new Hono();
      app.use("*", async (c, next) => {
        c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" });
        await next();
      });
      app.onError((error, c) => c.json({ error: { code: error.code, message: error.message } }, error.status ?? 500));
      registerSharedTableRoutes(app);
      registerAiPromptRoutes(app, { isDemoMode: env => isDemoModeEnabled(env.EDGE_EVER_DEMO_MODE) });
      registerBackupRoutes(app, {
        clampNumber, mapMemoDetail, getMemoDetail, restoreJsonMemos, restoreJsonNotebooks,
      });
      return createEdgeEverClient({
        baseUrl: "https://backup.local",
        fetch: (input, init) => app.fetch(new Request(input, init), { storage: { db: database } }),
      });
    };
    const client = makeClient(db);
    const destination = makeClient(target.db);
    const record = records[1];
    const open = () => client.openTablePage(id, record.id);
    await expect(open()).rejects.toMatchObject({ status: 404 });
    const table = parseTableDocument(before.contentMarkdown);
    expect(table.records[0].cells.name).toBe(longTitle);
    table.fields[0].page = true;
    const enabled = await updateMemoRecord(db, workspace, id, {
      expectedRevision: before.revision, contentMarkdown: serializeTableDocument(table),
    }, actor, "test");
    expect(enabled.memo.sharedTableRevision).toBeGreaterThan(before.sharedTableRevision);
    const count = () => sqlite.query("SELECT count(*) AS n FROM memos").get().n;
    const start = count();
    await expect(client.openTablePage(id, table.records[0].id)).rejects.toMatchObject({ code: "row_page_title_invalid" });
    expect(count()).toBe(start);
    expect(await client.getTablePageNotebook(id)).toEqual({ notebookId: null });
    await expect(client.setTablePageNotebook(id, "absent")).rejects.toMatchObject({ code: "row_page_notebook_unavailable" });
    sqlite.query("INSERT INTO notebooks(id, name, workspace_id) VALUES ('row_book', 'Row notes', ?)").run(workspace);
    await client.setTablePageNotebook(id, "row_book");
    sqlite.exec("UPDATE notebooks SET is_deleted = 1 WHERE id = 'row_book'");
    await expect(open()).rejects.toMatchObject({ code: "row_page_notebook_unavailable" });
    expect(count()).toBe(start);
    sqlite.exec("UPDATE notebooks SET is_deleted = 0 WHERE id = 'row_book'");
    const [first, second] = await Promise.all([open(), open()]);
    expect(first.memo.notebookId).toBe("row_book");
    await client.setTablePageNotebook(id, null);
    expect((await open()).memo.id).toBe(first.memo.id);
    await client.setTablePageNotebook(id, "row_book");
    expect(first.memo.id).toBe(second.memo.id);
    expect(count()).toBe(start + 1);
    expect(first.memo.rowPage).toEqual({ tableId: id, recordId: record.id });
    expect(first.memo.title).toBe(record.cells.name);
    const edit = await updateMemoRecord(db, workspace, first.memo.id, {
      expectedRevision: first.memo.revision, title: "Edited in note", contentMarkdown: "Independent body",
    }, actor, "test");
    expect(edit.memo.contentText).toBe("Independent body");
    const getTable = async (database) => parseTableDocument((await getMemoDetail(database, workspace, id)).contentMarkdown);
    expect((await getTable(db)).records[1].cells.name).toBe("Edited in note");
    const stale = await updateMemoRecord(db, workspace, id, {
      expectedRevision: enabled.memo.revision, contentMarkdown: serializeTableDocument(table),
    }, actor, "test");
    expect(stale.error).toBe("revision_conflict");
    expect((await client.getJsonBackupPage()).memos.find(memo => memo.id === first.memo.id).rowPage).toEqual(first.memo.rowPage);
    const version = await client.getJsonBackupState();
    const read = query => client.getJsonBackupData(version, query);
    const page = await client.getJsonBackupPage(0, 50);
    const exported = page.memos.filter(memo => memo.id === id || memo.id === first.memo.id);
    expect(exported.find(memo => memo.id === id).pageNotebookId).toBe("row_book");
    const jsonClient = makeClient(json.db);
    await jsonClient.restoreJsonNotebooks((await read({ kind: "notebooks" })).notebooks.filter(book => book.id === "row_book"));
    await jsonClient.restoreJsonMemos(exported.map(memo => ({
      memo, revisions: page.revisions.filter(item => item.memoId === memo.id),
      resources: page.resources.filter(item => item.memoId === memo.id),
    })));
    expect(await jsonClient.getTablePageNotebook(id)).toEqual({ notebookId: "row_book" });
    expect((await jsonClient.openTablePage(id, record.id)).memo.id).toBe(first.memo.id);
    const archive = await createEdgeEverZip({
      listNotebooks: () => read({ kind: "notebooks" }),
      listPrompts: () => read({ kind: "prompts" }),
      getPage: async (offset, _limit, cursor) => {
        const page = await read({ kind: "memos", tableChunks: "1", after: cursor ?? "" });
        return { ...page, tableChunks: true, totalCount: version.counts.memos, nextOffset: page.nextCursor == null ? null : offset + page.memos.length };
      },
      readRevisions: (memoId, after) => read({ kind: "revisions", memoId, after }),
      ...createBackupTableReaders(read),
      verifyVersion: () => read({ kind: "check" }),
    }, { edgeeverVersion: "2.52.0", buildId: "row-page-test" });
    await restoreEdgeEverZip(await parseEdgeEverZip(archive), {
      restoreMemos: destination.restoreJsonMemos,
      restoreNotebooks: destination.restoreJsonNotebooks,
      restorePrompts: destination.restoreJsonAiPrompts,
      tableRestore: destination.jsonTableRestore,
    });
    expect(await destination.getTablePageNotebook(id)).toEqual({ notebookId: "row_book" });
    const restored = (await destination.openTablePage(id, record.id)).memo;
    expect(restored.id).toBe(first.memo.id);
    expect(restored.contentText).toBe("Independent body");
    const renamed = await getTable(target.db);
    expect(renamed.records[0].cells.name).toBe(longTitle);
    delete renamed.fields[0].page;
    renamed.records[1].cells.name = "After restore";
    await updateMemoRecord(target.db, workspace, id, { contentMarkdown: serializeTableDocument(renamed) }, actor, "test");
    expect(await destination.getTablePageNotebook(id)).toEqual({ notebookId: "row_book" });
    const reopened = (await destination.openTablePage(id, record.id)).memo;
    expect(reopened.title).toBe("After restore");
    expect((await getTable(target.db)).fields[0].page).toBe(true);
    expect(reopened.contentText).toBe("Independent body");
    const atLimit = longTitle.slice(0, 160);
    renamed.records[0].cells.name = atLimit;
    await updateMemoRecord(target.db, workspace, id, { contentMarkdown: serializeTableDocument(renamed) }, actor, "test");
    expect((await destination.openTablePage(id, renamed.records[0].id)).memo.title).toBe(atLimit);
    const env = { storage: { db: target.db } };
    await deleteMemosRecord(env, workspace, [id], false, actor);
    await deleteMemosRecord(env, workspace, [id], true, actor);
    const detached = await getMemoDetail(target.db, workspace, reopened.id);
    expect(detached.rowPage).toBeUndefined();
    expect(detached.contentText).toBe("Independent body");
    expect(target.sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    for (const installation of [source, target, json]) {
      installation.sqlite.close();
      installation.cleanup();
    }
  }
});

test("bound row writes replay a lost response and reject stale drafts without changing the successor", async () => {
  const installation = await seededInstallation();
  try {
    const { db, memos } = installation;
    const layout = {
      schemaVersion: 3,
      fields: [...fields, { id: "status", name: "Status", type: "select", options: ["Open", "Done"] },
        { id: "stamp", name: "Changed", type: "datetime" }, { id: "count", name: "Transitions", type: "number" }],
      records: records.slice(1, 3).map(row => ({ ...row, cells: { ...row.cells, status: "Open", stamp: "2026-12-12T01:00:00.000Z", count: 1 } })),
      rules: [{ trigger: { field: "status" }, condition: true, actions: [
        { field: "stamp", value: { triggerTime: true } },
        { field: "count", value: { op: "add", left: { field: "count" }, right: 1 } },
      ] }],
      views: [{ ...tables[1].views[0], layout: { type: "board", fieldId: "status" } }],
    };
    await seedLegacyMemo(db, layout, "layout_table");
    const migration = new SharedTableMigration(db);
    let phase = await migration.start();
    while (phase.phase === "copying") phase = await migration.advance();
    await migration.activate();
    const app = new Hono();
    const auth = { ...actor, kind: "user", workspaceId: workspace, scopes: [], role: "owner" };
    app.use("*", async (c, next) => { c.set("auth", auth); await next(); });
    app.onError((error, c) => c.json({ error: { code: error.code } }, error.status ?? 500));
    registerSharedTableRoutes(app);
    const id = memos[0].id;
    const getSession = (target = id) => createMemoEditSession({ get: () => auth, env: { storage: { db } } }, target);
    const session = await getSession();
    const base = { expectedRevision: session.baseRevision, expectedContentHash: session.baseContentHash };
    const command = { ...base, mutationId: "first-row-edit", puts: [{ ...records[1], cells: { ...records[1].cells, name: "Original receipt" } }], deletes: [] };
    const send = async (input, binding = session, target = id) => {
      const res = await app.request(`/api/v1/memos/${target}/table/records`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, editSessionId: binding.id }),
      }, { storage: { db } });
      return { status: res.status, body: await res.json() };
    };
    const [first, concurrent] = await Promise.all([send(command), send(command)]);
    expect(first.status).toBe(200);
    expect(concurrent).toEqual(first);
    const current = await getSession();
    expect((await send({ ...command, expectedRevision: current.baseRevision, expectedContentHash: current.baseContentHash,
      mutationId: "delete-row", puts: [], deletes: [records[2].id] }, current)).status).toBe(200);
    expect(await send(command, await getSession())).toEqual(first);
    expect((await send({ ...command, mutationId: "stale-draft" })).status).toBe(409);
    expect((await send({ ...command, puts: [], deletes: [records[1].id] })).status).toBe(409);
    expect((await new SharedTableStore(db).changes(workspace, id, { since: 1 })).changes.map(({ id, deleted }) => ({ id, deleted })))
      .toEqual([{ id: records[1].id, deleted: false }, { id: records[2].id, deleted: true }]);
    const boardSession = await getSession("layout_table");
    const secondSession = await getSession("layout_table");
    expect(secondSession.baseRevision).toBe(boardSession.baseRevision);
    expect(secondSession.baseContentHash).toBe(boardSession.baseContentHash);
    const readBoard = async () => parseTableDocument((await getMemoDetail(db, workspace, "layout_table")).contentMarkdown);
    const original = await readBoard();
    const moved = { ...original.records[0], cells: { ...original.records[0].cells, status: "Done", stamp: "2026-12-12T03:00:00.000Z", count: 2 } };
    const edit = {
      expectedRevision: boardSession.baseRevision, expectedContentHash: boardSession.baseContentHash,
      mutationId: "move-card", deletes: [], puts: [moved],
    };
    expect((await send(edit, boardSession, "layout_table")).body.error.code).toBe("content_conflict");
    expect((await send({ ...edit, tableSchemaVersion: 2 }, boardSession, "layout_table")).status).toBe(409);
    const move = { ...edit, tableSchemaVersion: 3 };
    const receipt = await send(move, boardSession, "layout_table");
    expect(receipt.status).toBe(200);
    expect(await send(move, boardSession, "layout_table")).toEqual(receipt);
    for (const row of original.records) {
      const stale = { ...move, mutationId: `second-${row.id}`, puts: [{ ...row, cells: { ...row.cells, name: "Second device" } }] };
      expect((await send(stale, secondSession, "layout_table")).status).toBe(409);
    }
    expect(await readBoard()).toEqual({ ...original, records: [moved, original.records[1]] });
    const changes = await new SharedTableStore(db).changes(workspace, "layout_table", { since: 1 });
    expect(changes.changes.map(row => row.cells.status)).toEqual(["Done"]);
    const history = await listMemoRevisions(db, workspace, "layout_table", 10, getMemoDetail, false);
    expect(history).toEqual([]);
    const snapshotRev1 = await new SharedTableStore(db).snapshot(workspace, "layout_table", 1);
    expect(snapshotRev1).toEqual(original);
    const currentDetail = await getMemoDetail(db, workspace, "layout_table");
    await updateMemoRecord(db, workspace, "layout_table", {
      expectedRevision: currentDetail.revision, contentMarkdown: serializeTableDocument(snapshotRev1),
    }, actor, "test");
    expect(await readBoard()).toEqual(original);
    expect(await send(move, boardSession, "layout_table")).toEqual(receipt);
    expect(await readBoard()).toEqual(original);
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("the owner can estimate and advance migration while a budget pause preserves the checkpoint", async () => {
  const installation = await seededInstallation();
  try {
    const { db } = installation;
    const app = new Hono();
    let role = "member";
    app.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role }); await next(); });
    app.onError((error, c) => c.json({ error: { code: error.code } }, error.status ?? 500));
    registerSharedTableRoutes(app);
    const send = async (payload) => {
      const response = await app.request("/api/v1/admin/table-storage", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      }, { storage: { db } });
      return { status: response.status, data: await response.json() };
    };
    const budget = { readRows: 100000, writeRows: 100000, extraBytes: 10000000 };
    expect((await send({ action: "estimate" })).status).toBe(403);
    role = "owner";
    const estimate = await send({ action: "estimate" });
    expect(estimate.data.estimate).toMatchObject({ tables: 2, records: 119, next: null });
    expect((await send({ action: "activate" })).status).toBe(409);
    const started = (await send({ action: "start", backupConfirmed: true })).data.progress;
    expect(started.phase).toBe("copying");
    const noReadAllowance = await send({ action: "advance", budget: { ...budget, readRows: 0 } });
    expect(noReadAllowance.data).toMatchObject({ paused: true, progress: started });
    const scan = await send({ action: "advance", budget });
    expect(scan.data.progress.rowsCopied).toBe(0);
    const paused = await send({ action: "advance", budget: { ...budget, writeRows: 1 } });
    expect(paused.data).toMatchObject({ paused: true, progress: scan.data.progress });
    const resumed = await send({ action: "advance", budget });
    expect(resumed.data.progress.rowsCopied).toBeGreaterThan(0);
    const aborting = (await send({ action: "abort" })).data.progress;
    expect(aborting.phase).toBe("rolling_back");
    const abortPaused = await send({ action: "advance", budget: { ...budget, writeRows: 1 } });
    expect(abortPaused.data).toMatchObject({ paused: true, progress: aborting });
  } finally {
    installation.sqlite.close();
    installation.cleanup();
  }
});

test("active D1 backfill scans sparse legacy memos once and stops after publishing", async () => {
  const { createRequire } = await import("node:module");
  const wrangler = createRequire(new URL("../../../packages/wrangler/package.json", import.meta.url)).resolve("edgeever-wrangler-cli");
  const { unstable_splitSqlQuery } = await import(wrangler);
  const { Miniflare } = createRequire(wrangler)("miniflare");
  const { build } = await import("esbuild");
  const bundle = await build({
    entryPoints: [join(import.meta.dir, "test-fixtures/table-backfill-worker.mjs")],
    bundle: true, write: false, platform: "browser", format: "esm", conditions: ["workerd", "worker", "browser"],
  });
  const files = globSync("migrations/*.sql").map(file => file.replaceAll("\\", "/")).sort();
  const sql = file => unstable_splitSqlQuery(readFileSync(file, "utf8"));
  const table = structuredClone(tables[0]);
  table.records[0].cells.name = "before\0after";
  const markdown = serializeTableDocument(table);
  const worker = new Miniflare({
    modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-07-14", d1Databases: ["SMALL", "LARGE"],
    bindings: {MARKDOWN: markdown, BEFORE: files.filter(f => f < "migrations/0107").map(sql), AFTER: files.filter(f => f >= "migrations/0107").map(sql)},
  });
  const reads = [];
  try {
    for (const size of ["small", "large"]) {
      const response = await worker.dispatchFetch("http://fixture/" + size);
      expect(response.status).toBe(200);
      const {state, revision, records, backfill, idle} = await response.json();
      expect(state.backfillPending).toBeUndefined();
      expect(revision).toBe(1);
      expect(records).toEqual(parseTableDocument(markdown).records);
      expect(idle.readRows).toBeLessThanOrEqual(4);
      expect(idle.writeRows).toBe(0);
      reads.push(backfill.readRows);
    }
    expect(reads[1] - reads[0]).toBeGreaterThanOrEqual(300);
    expect(reads[1] - reads[0]).toBeLessThan(300 * 4);
    console.log("D1 backfill reads (100 and 400 ordinary memos)", reads);
  } finally { await worker.dispose(); }
}, 30_000);

async function meteredD1Fixture(d1Databases) {
  const { createRequire } = await import("node:module");
  const wrangler = createRequire(new URL("../../../packages/wrangler/package.json", import.meta.url)).resolve("edgeever-wrangler-cli");
  const { unstable_splitSqlQuery } = await import(wrangler);
  const { Miniflare } = createRequire(wrangler)("miniflare");
  const worker = new Miniflare({
    modules: true, scriptPath: join(import.meta.dir, "test-fixtures/metered-d1.mjs"),
    compatibilityDate: "2026-07-14", host: "127.0.0.1", d1Databases,
  });
  const migrations = globSync("migrations/*.sql").map(file => file.replaceAll("\\", "/")).sort().map(file => unstable_splitSqlQuery(readFileSync(file, "utf8")));
  return {
    async open(binding) {
      const raw = fixtureDatabase(worker, binding);
      for (const statements of migrations) await raw.batch(statements.map(sql => raw.prepare(sql)));
      return meterD1(raw);
    },
    dispose: () => worker.dispose(),
  };
}

test("MCP shared pages detect concurrent changes, handle position gaps and retain history semantics", async () => {
  const fixture = await seededInstallation();
  const { db } = fixture;
  try {
    const tracked = setTableHistoryTracking({ ...tables[1], fields: [fields[0]], records: [] }, "name", true);
    const historyMemo = await seedLegacyMemo(db, addTableRecord(tracked, "task", { name: "before" }), "mcp_history");
    const migration = new SharedTableMigration(db);
    let state = await migration.start();
    while (state.phase === "copying") state = await migration.advance();
    await migration.activate();
    const { id } = fixture.memos[0];
    const store = new SharedTableStore(db);
    const page = { recordId: null, viewId: null, offset: 1, limit: 2, includeHistory: false };
    let changed = false;
    const readers = { clampNumber, getTableMemoSource, getSharedMemoWriteState: async (...args) => {
      const head = await getSharedMemoWriteState(...args);
      if (!changed) {
        changed = true;
        await store.apply(workspace, id, { expectedRevision: head.shared_table_revision, deletes: [records[0].id], puts: [] });
      }
      return head;
    } };
    await expect(readMcpTablePage(db, workspace, id, page, () => {}, readers)).rejects.toMatchObject({ code: "revision_conflict" });
    const sparse = await readMcpTablePage(db, workspace, id, page, () => {}, readers);
    expect(sparse.totalRecords).toBe(records.length - 1);
    expect(sparse.pageRecords).toEqual(records.slice(2, 4));
    const auth = { ...actor, kind: "user", workspaceId: workspace, scopes: ["read:memos", "write:memos"], role: "owner" };
    const call = (tool, args) => executeWorkspaceTool(
      { env: { storage: { db } }, get: key => key === "auth" ? auth : undefined }, auth, tool,
      { memoId: historyMemo.id, recordId: "task", ...args },
    );
    const saved = await call("update_table_record", { expectedRevision: 0, cells: { name: "after" } });
    const withHistory = await call("get_table_records", { includeHistory: true });
    expect(withHistory.history.totalEvents).toBe(2);
    expect(withHistory.records).toEqual([saved.record]);
    expect((await call("get_table_records", {})).records).toEqual(withHistory.records);
  } finally {
    fixture.sqlite.close();
    fixture.cleanup();
  }
});

test("MCP shared record lookups, paging, saved-view polls and updates bound cumulative D1 reads", async () => {
  const fixture = await meteredD1Fixture(["SMALL", "LARGE"]);
  try {
    for (const [binding, count] of [["SMALL", 250], ["LARGE", 500]]) {
      const { db, report, reset } = await fixture.open(binding);
      const pending = { id: "pending", name: "Pending", match: "all", filters: [{ fieldId: "name", operator: "empty" }], sorts: [] };
      const sorted = { ...pending, name: "Sorted", id: "sorted", filters: [{ fieldId: "score", operator: "gte", value: 2 }],
        sorts: [{ fieldId: "name", direction: "asc" }] };
      const table = { schemaVersion: 2, fields: [fields[0], { id: "score", name: "Score", type: "number" }], views: [pending, sorted],
        records: Array.from({ length: count }, (_, i) => ({ id: `row_${i}`, cells: { name: ["é", "B", "a", "中"][i % 4], score: i } })) };
      const { id: memoId } = await seedLegacyMemo(db, table, "mcp_budget");
      const migration = new SharedTableMigration(db);
      let state = await migration.start();
      while (state.phase === "copying") state = await migration.advance();
      await migration.activate();
      const auth = { kind: "agent", actorId: "tok_test", actorType: "agent", username: "test", workspaceId: workspace, scopes: ["read:memos", "write:memos"] };
      const call = (tool, args, token = auth) => executeWorkspaceTool(
        { env: { storage: { db } }, get: key => key === "auth" ? token : undefined }, token, tool, { memoId, ...args },
      );
      const read = args => call("get_table_records", args);
      reset();
      const one = await read({ recordId: "row_7", viewId: "pending" });
      expect(one.records).toEqual([table.records[7]]);
      expect(one.totalRecords).toBe(1);
      expect(report().readRows).toBeLessThan(40);
      reset();
      const last = await read({ offset: count - 5, limit: 10 });
      expect(last.records).toEqual(table.records.slice(-5));
      expect(last.totalRecords).toBe(count);
      expect(report().readRows).toBeLessThan(50);
      reset();
      const expected = applyTableView(table, table.records, sorted);
      for (let offset = 0; offset < count; offset += 50) {
        const page = await read({ viewId: "sorted", offset, limit: 50 });
        expect(page.records).toEqual(expected.slice(offset, offset + 50));
        expect(page.totalRecords).toBe(expected.length);
      }
      expect(report().readRows).toBeLessThan(7 * count);
      reset();
      expect((await read({ viewId: "pending" })).totalRecords).toBe(0);
      expect(report().readRows).toBeLessThan(count + 40);
      reset();
      for (let i = 0; i < 8; i++) expect((await read({ viewId: "pending" })).records).toEqual([]);
      expect(report().readRows).toBeLessThan(8 * 30);
      await expect(call("get_table_records", { viewId: "pending" }, { ...auth, notebookAccess: [] })).rejects.toMatchObject({ status: 403 });
      await expect(read({ viewId: "removed", recordId: "row_7" })).rejects.toMatchObject({ status: 404 });
      await expect(read({ recordId: "missing" })).rejects.toMatchObject({ status: 404 });
      reset();
      const updated = await call("batch_table_records", { expectedRevision: one.revision, operations: [
        { op: "update_record", recordId: "row_7", cells: { name: "" } },
        { op: "update_record", recordId: "row_8", cells: { score: 1000 } },
      ] });
      expect(report().readRows).toBeLessThan(120);
      const changed = await read({ viewId: "pending" });
      expect(changed.revision).toBe(updated.revision);
      expect(changed.records.map(row => row.id)).toEqual(["row_7"]);
      expect((await read({ recordId: "row_8" })).records[0].cells.score).toBe(1000);
      expect((await read({ offset: count + 20 })).offset).toBe(count);
      const edit = { recordId: "row_7", expectedRevision: updated.revision, cells: { name: "done" } };
      reset();
      await expect(call("update_table_record", edit, { ...auth, notebookAccess: [] })).rejects.toMatchObject({ status: 403 });
      await expect(call("update_table_record", { ...edit, expectedRevision: one.revision })).rejects.toMatchObject({ code: "revision_conflict" });
      await expect(call("batch_table_records", { expectedRevision: updated.revision, operations: [
        { op: "update_record", recordId: "row_7", cells: edit.cells },
        { op: "update_record", recordId: "missing", cells: edit.cells },
      ] })).rejects.toMatchObject({ status: 404 });
      expect((await read({ viewId: "pending" })).totalRecords).toBe(1);
      expect(report().writeRows).toBe(0);
      reset();
      const saved = await call("update_table_record", edit);
      expect(saved.record.cells).toEqual({ name: "done", score: 7 });
      expect(report().readRows).toBeLessThan(100);
      expect((await read({ viewId: "pending" })).records).toEqual([]);
    }
  } finally {
    await fixture.dispose();
  }
}, 60_000);

test("local D1 meters cumulative migration, saved-view pages, deltas and backups as rows and history grow", async () => {
  const fixture = await meteredD1Fixture(["SMALL", "LARGE"]);
  const results = [];
  try {
    for (const [binding, count] of [["SMALL", 250], ["LARGE", 500]]) {
      const { db, report, reset } = await fixture.open(binding);
      const schema = Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, name: `Field ${i}`, type: i === 0 ? "number" : "text" }));
      const view = { id: "numeric", name: "Numeric", match: "all", filters: [{ fieldId: "f0", operator: "gte", value: count / 4 }], sorts: [{ fieldId: "f0", direction: "asc" }] };
      const table = { schemaVersion: 2, fields: schema, views: [view], records: Array.from({ length: count }, (_, i) => ({
        id: `record_${i}`, cells: Object.fromEntries(schema.map(({ id }, f) => [id, f ? `Row ${i} value ${f}` : i])),
      })) };
      const { id } = await seedLegacyMemo(db, table, `budget_${count}`);
      const sizeBefore = report().maxBytes;
      const migration = new SharedTableMigration(db);
      const estimate = await migration.estimate();
      reset();
      let state = await migration.start();
      while (state.phase === "copying") state = await migration.advance();
      await migration.activate();
      const migrationCost = report();
      expect(migrationCost.readRows).toBeLessThanOrEqual(estimate.readRows);
      expect(migrationCost.writeRows).toBeLessThanOrEqual(estimate.writeRows);
      expect(migrationCost.maxBytes - sizeBefore).toBeLessThanOrEqual(estimate.extraBytes);
      const store = new SharedTableStore(db);
      reset();
      let cursor;
      let returned = 0;
      let pages = 0;
      do {
        const page = await store.query(workspace, id, { view, ...(cursor ? { cursor } : {}), includeTotal: true });
        returned += page.records.length;
        cursor = page.next;
        pages++;
      } while (cursor);
      expect(returned).toBe(count - Math.ceil(count / 4));
      const paginationReads = report().readRows;
      reset();
      await store.snapshot(workspace, id);
      const snapshotReads = report().readRows;
      for (let i = 0; i < 8; i++) {
        const memo = await getMemoDetail(db, workspace, id);
        const document = parseTableDocument(memo.contentMarkdown);
        document.records[0].cells.f1 = `Edition ${i}`;
        const edited = await updateMemoRecord(db, workspace, id, {
          expectedRevision: memo.revision, contentMarkdown: serializeTableDocument(document),
          updatedAt: new Date(Date.UTC(2026, 10, 28, 0, i * 6)).toISOString(),
        }, actor, "test");
        expect(edited.memo).toBeTruthy();
      }
      reset();
      await store.snapshot(workspace, id);
      expect(report().readRows).toBe(snapshotReads);
      reset();
      const delta = await store.changes(workspace, id, { since: 8 });
      expect(delta.changes).toHaveLength(1);
      const deltaReads = report().readRows;
      reset();
      const app = new Hono();
      app.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" }); await next(); });
      registerBackupRoutes(app, { clampNumber: (value, min, max) => Math.min(max, Math.max(min, value)), mapMemoDetail, getMemoDetail });
      const env = { storage: { db } };
      const backupState = await (await app.request("/api/v1/backups/state", {}, env)).json();
      const response = await app.request(`/api/v1/backups/data?kind=memos&limit=1&identity=${encodeURIComponent(backupState.identity)}&revision=${backupState.backupRevision}`, {}, env);
      expect(response.status).toBe(200);
      const backup = await response.json();
      expect(backup.revisions).toEqual([]);
      const backupReads = report().readRows;
      await db.prepare(`INSERT INTO memo_revisions(id,memo_id,revision,title,content_json,content_markdown,content_hash,created_by,shared_table_revision)
        VALUES('legacy-rev-5', ?, 5, 'Fixture', '{"type":"doc","content":[]}', '', 'legacy-hash', 'test', 5)`).bind(id).run();
      const legacyState = await (await app.request("/api/v1/backups/state", {}, env)).json();
      const legacyBackup = await (await app.request(`/api/v1/backups/data?kind=memos&limit=1&identity=${encodeURIComponent(legacyState.identity)}&revision=${legacyState.backupRevision}`, {}, env)).json();
      const historical = legacyBackup.revisions.find(({ revision }) => revision === 5);
      expect(historical).toBeDefined();
      reset();
      const historicalMemo = await getMemoRevisionRow(db, workspace, id, historical.id);
      expect(parseTableDocument(historicalMemo.content_markdown).records[0].cells.f1).toBe("Edition 3");
      const historyReads = report().readRows;
      reset();
      const restored = await restoreMemoRevision(db, workspace, id, historical.id, actor, "test", { getMemoDetail, getMemoDetailRow, updateMemoRecord });
      expect(parseTableDocument(restored.contentMarkdown).records[0].cells.f1).toBe("Edition 3");
      const restoreCost = report();
      results.push({ count, pages, migrationReads: migrationCost.readRows, migrationWrites: migrationCost.writeRows,
        extraBytes: migrationCost.maxBytes - sizeBefore, paginationReads, snapshotReads, deltaReads, backupReads,
        historyReads, restoreReads: restoreCost.readRows, restoreWrites: restoreCost.writeRows });

      if (count === 250) {
        const one = await createMemoRecord(db, workspace, {
          notebookId: "nb_inbox", contentMarkdown: serializeTableDocument(setTableHistoryTracking({ ...table, records: table.records.slice(0, 1) }, "f0", true)),
        }, actor, "test");
        const snapshots = [];
        for (let revision = 1; revision <= 80; revision++) {
          const event = { id: String(revision), recordId: "record_0", fieldId: "f0", fieldName: "F0",
            oldValue: revision - 1, newValue: revision, occurredAt: "2026-12-15T10:00Z", operationId: String(revision), source: "api", parents: [] };
          await store.apply(workspace, one.id, { expectedRevision: revision, puts: [{ id: "record_0", cells: { f0: revision } }],
            history: { events: [event], deleted: [] } });
          snapshots.push({ id: one.id, shared_table_revision: revision + 1, content_markdown: "", content_json: "", content_text: "" });
        }
        const historyCosts = [];
        for (const length of [20, 40, 80]) {
          reset();
          const archive = await hydrateSharedMemoRows(db, workspace, snapshots.slice(0, length), true);
          expect(archive.map(({ content_markdown }) => parseTableDocument(content_markdown).records[0].cells.f0)).toEqual(Array.from({ length }, (_, index) => index + 1));
          expect(parseTableDocument(archive.at(-1).content_markdown).history.events).toHaveLength(length);
          historyCosts.push(report().readRows);
        }
        console.log("Shared table archive reads at 20, 40 and 80 revisions", historyCosts);
        expect(historyCosts[2]).toBeLessThan(historyCosts[1] * 2.5);
        expect(historyCosts[2]).toBeLessThan(2_000);
      }
    }
    console.log("Shared table D1 metrics", JSON.stringify(results));
    expect(results[1].paginationReads).toBeLessThan(results[0].paginationReads * 2.5);
    expect(results[1].deltaReads).toBe(results[0].deltaReads);
    expect(results[1].backupReads).toBeLessThan(results[0].backupReads * 2.5);
  } finally {
    await fixture.dispose();
  }
}, 120_000);

test("the default ZIP pipeline exports and atomically restores table histories larger than a D1 query result", async () => {
  console.time("Chunked backup fixture");
  const fixture = await meteredD1Fixture(["SOURCE", "TARGET"]);
  const databases = {};
  try {
    for (const binding of ["SOURCE", "TARGET"]) {
      const metered = await fixture.open(binding);
      const { db } = metered;
      const migrator = new SharedTableMigration(db);
      await migrator.start();
      while ((await migrator.advance()).phase === "copying") {}
      await migrator.activate();
      const app = new Hono();
      app.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" }); await next(); });
      app.onError((error, c) => c.json({ error: { code: error.code, message: error.message } }, error.status ?? 500));
      registerBackupRoutes(app, {
        clampNumber: (value, min, max) => Math.min(max, Math.max(min, value)), mapMemoDetail, getMemoDetail,
        restoreJsonMemos, restoreJsonNotebooks,
      });
      const transport = { responses: 0, maxResponse: 0, maxRequest: 0, maxCurrentRequest: 0, rowChunks: 0, archiveCellBytes: 0 };
      const archivedPages = new Set();
      const client = createEdgeEverClient({
        baseUrl: "https://backup.local",
        fetch: async (input, init) => {
          const request = new Request(input, init);
          if (typeof init?.body === "string") {
            const size = Buffer.byteLength(init.body);
            transport.maxRequest = Math.max(transport.maxRequest, size);
            const payload = JSON.parse(init.body);
            if (payload.action === "rows" && payload.ordinal === 0) {
              transport.maxCurrentRequest = Math.max(transport.maxCurrentRequest, size);
            }
          }
          const response = await app.fetch(request, { storage: { db } });
          const text = await response.text();
          transport.responses++;
          transport.maxResponse = Math.max(transport.maxResponse, Buffer.byteLength(text));
          if (new URL(request.url).searchParams.get("kind") === "table" && response.ok) {
            if (!archivedPages.has(request.url)) {
              archivedPages.add(request.url);
              transport.rowChunks++;
              transport.archiveCellBytes += JSON.parse(text).rows.reduce((total, row) => total + Buffer.byteLength(JSON.stringify(row.cells)), 0);
            }
          }
          return new Response(text, { status: response.status, headers: response.headers });
        },
      });
      databases[binding] = { ...metered, client, transport };
    }
    const source = databases.SOURCE;
    const target = databases.TARGET;
    const longFields = Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, name: `Field ${i}`, type: "text" }));
    const schema = [...longFields, { id: "file", name: "File", type: "attachment" }];
    const file = { resourceId: "archive-attachment", filename: "local.txt", mimeType: "text/plain", byteSize: 4 };
    const table = {
      schemaVersion: 2, fields: schema, views: [{ id: "all", name: "All", match: "all", filters: [], sorts: [] }],
      records: Array.from({ length: 500 }, (_, row) => ({
        // Both the 25-row snapshot cursor and the 256-change cursor land on an isolated surrogate.
        id: row < 24 ? `large-row-${row}` : row === 24 ? "\ud800"
          : row < 255 ? `\ud800-${row}` : row === 255 ? "\ud801" : `\uffff-${row}`,
        cells: { ...Object.fromEntries(longFields.map(({ id }) => [id, `${row} ${id} ` + "abcde".repeat(398)])), file: row === 0 ? [file] : [] },
      })),
    };
    const memo = await createMemoRecord(source.db, workspace, {
      notebookId: "nb_inbox", title: "Wide synthetic table", contentMarkdown: serializeTableDocument(table),
    }, actor, "test");
    await source.db.prepare(`INSERT INTO resources(id,memo_id,bucket_name,object_key,kind,mime_type,filename,byte_size)
      VALUES(?,?, 'edgeever-resources','fixture-object','attachment','text/plain','local.txt',4)`).bind(file.resourceId, memo.id).run();
    // A long-lived table can have many snapshot references to mostly unchanged rows.
    // Give each historical revision its own commit and a distinct value in the first row.
    for (let revision = 1; revision <= 7; revision++) {
      if (revision > 1) {
        const edited = { ...table.records[0], cells: { ...table.records[0].cells, f0: `Version ${revision} ` + "abcde".repeat(398) } };
        const row = recordProjection(table, edited);
        await source.db.batch([
          source.db.prepare(`INSERT INTO ee_table_commits(workspace_id,table_id,revision,schema_revision,row_count,max_position,header_json)
            SELECT workspace_id,table_id,?,schema_revision,row_count,max_position,header_json FROM ee_table_heads WHERE table_id = ?`).bind(revision, memo.id),
          source.db.prepare(`INSERT INTO ee_table_versions(workspace_id,table_id,record_id,revision,position,deleted,cells_json)
            VALUES(?,?,?,?,1,0,?)`).bind(workspace, memo.id, edited.id, revision, row.cells),
          source.db.prepare("UPDATE ee_table_records SET cells_json=?, normalized_json=?, search_text=? WHERE workspace_id=? AND table_id=? AND position=1")
            .bind(row.cells, row.normalized, row.search, workspace, memo.id),
        ]);
      }
      if (revision <= 6) {
        await source.db.prepare(`INSERT INTO memo_revisions(id,memo_id,revision,title,content_json,content_markdown,content_hash,created_by,shared_table_revision)
          VALUES(?,?,?,'History','{"type":"doc","content":[]}', '', 'historic','user',?)`).bind(`history-${revision}`, memo.id, revision, revision).run();
      }
    }
    await source.db.batch([
      source.db.prepare("UPDATE ee_table_heads SET revision=7 WHERE table_id=?").bind(memo.id),
      source.db.prepare("UPDATE memo_contents SET revision=7, shared_table_revision=7 WHERE memo_id=?").bind(memo.id),
    ]);
    const state = await source.client.getJsonBackupState();
    expect(state.tableChunks).toBe(true);
    const snapshotReads = { current: 0, historical: 0 };
    const changePageReads = [];
    const read = async (query) => {
      if (query.kind === "tableChanges") {
        const before = source.report().readRows;
        const page = await source.client.getJsonBackupData(state, query);
        changePageReads.push(source.report().readRows - before);
        return page;
      }
      if (query.kind === "table") snapshotReads[query.revisionId ? "historical" : "current"]++;
      return source.client.getJsonBackupData(state, query);
    };
    const exportSource = {
      listNotebooks: () => read({ kind: "notebooks" }),
      listPrompts: () => read({ kind: "prompts" }),
      getPage: async (offset, _limit, cursor) => {
        const page = await read({ kind: "memos", tableChunks: "1", after: cursor ?? "" });
        return { ...page, tableChunks: true, totalCount: state.counts.memos, nextOffset: page.nextCursor == null ? null : offset + page.memos.length };
      },
      readRevisions: (memoId, after) => read({ kind: "revisions", memoId, after }),
      ...createBackupTableReaders(read),
      verifyVersion: () => read({ kind: "check" }),
      getResourceResponse: async () => new Response("test"),
    };
    source.reset();
    console.timeEnd("Chunked backup fixture");
    console.time("Chunked backup export");
    const zipped = await createEdgeEverZip(exportSource, { edgeeverVersion: "2.31.2", buildId: "chunk-backup-test" });
    console.timeEnd("Chunked backup export");
    console.time("Chunked backup ZIP verification");
    const exported = source.report();
    const parsed = await parseEdgeEverZip(zipped);
    expect(parsed.manifest.formatVersion).toBe(3);
    expect(parsed.manifest.counts.revisions).toBe(0);
    expect(parsed.tableSnapshots.get(memo.id).map((snapshot) => [snapshot.rowCount, snapshot.rowPaths.length])).toEqual([[500, 20]]);
    expect(source.transport.archiveCellBytes).toBeGreaterThan(7_000_000);
    expect(source.transport.maxResponse).toBeLessThan(1_000_000);
    expect(source.transport.rowChunks).toBe(20);
    expect(snapshotReads).toEqual({ current: 40, historical: 0 });
    expect(changePageReads).toHaveLength(0);
    expect(exported.readRows).toBeLessThan(25_000);
    const markdown = [];
    await streamZipEntries(zipped, ({ name }) => name.endsWith("/Wide synthetic table.md") ? {
      write: (chunk) => { markdown.push(Buffer.from(chunk)); },
    } : undefined);
    const readable = Buffer.concat(markdown).toString();
    expect(readable).toContain("| Field 0 | Field 1");
    expect(readable).toContain("Version 7");
    expect(readable).toContain("Wide%20synthetic%20table.assets/local.txt");
    expect(readable).toContain("499 f0");
    expect(readable).not.toContain("<!-- edgeever-table-v1:");

    const importedBytes = [];
    target.reset();
    console.timeEnd("Chunked backup ZIP verification");
    console.time("Chunked backup restore");
    await restoreEdgeEverZip(parsed, {
      restoreMemos: target.client.restoreJsonMemos,
      restoreNotebooks: target.client.restoreJsonNotebooks,
      restorePrompts: async () => {},
      tableRestore: target.client.jsonTableRestore,
      createResourceRestoreSink: async (id) => {
        expect(id).toBe(file.resourceId);
        return { write: async (chunk) => importedBytes.push(Buffer.from(chunk)), close: async () => {}, abort: async () => {} };
      },
    });
    console.timeEnd("Chunked backup restore");
    console.time("Chunked backup data verification");
    const imported = target.report();
    expect(Buffer.concat(importedBytes).toString()).toBe("test");
    expect(target.transport.maxRequest).toBeLessThan(1_000_000);
    expect(target.transport.maxCurrentRequest).toBeGreaterThan(0);
    expect(target.transport.maxCurrentRequest).toBeLessThanOrEqual(263_000);
    expect((await target.db.prepare("SELECT COUNT(*) AS count FROM ee_table_restore_rows").first()).count).toBe(0);
    const restored = await getMemoDetail(target.db, workspace, memo.id);
    const document = parseTableDocument(restored.contentMarkdown);
    expect(document.records).toHaveLength(500);
    expect(document.records[0].cells.f0).toStartWith("Version 7");
    expect(document.records[0].cells.file).toEqual([file]);
    expect(document.records[24].id).toBe("\ud800");
    expect(document.records[255].id).toBe("\ud801");
    expect(document.records.at(-1)).toEqual(table.records.at(-1));
    expect(await getMemoRevisionRow(target.db, workspace, memo.id, "history-5")).toBeNull();
    const persisted = await target.db.prepare("SELECT count(*) AS count FROM ee_table_versions WHERE workspace_id = ? AND table_id = ?").bind(workspace, memo.id).first();
    expect(persisted.count).toBe(500);
    expect(imported.readRows).toBeLessThan(50_000);
    expect(imported.maxBytes).toBeLessThan(100_000_000);
    console.timeEnd("Chunked backup data verification");
    console.log("Chunked backup D1 measurements", JSON.stringify({ export: source.transport, import: target.transport, reads: exported.readRows, changePageReads, restoreReadRows: imported.readRows, restoreWriteRows: imported.writeRows, restorePeakBytes: imported.maxBytes }));
  } finally {
    await fixture.dispose();
  }
}, 300_000);

test("exporting retained single-row snapshots with a replacement ID at every revision scales with history length", async () => {
  const fixture = await meteredD1Fixture(["DB"]);
  try {
    const { db, reset, report } = await fixture.open("DB");
    const row = revision => ({ id: `row-${revision}`, cells: { name: `value-${revision}` } });
    const { id } = await seedLegacyMemo(db, { ...tables[0], fields: [fields[0]], records: [row(1)] }, "churn");
    const migration = new SharedTableMigration(db);
    await migration.start();
    while ((await migration.advance()).phase === "copying") {}
    await migration.activate();
    const store = new SharedTableStore(db);
    const app = new Hono();
    app.use("*", async (c, next) => { c.set("auth", { ...actor, kind: "user", workspaceId: workspace, role: "owner" }); await next(); });
    registerBackupRoutes(app, { clampNumber: (v, min, max) => Math.min(max, Math.max(min, v)), mapMemoDetail, getMemoDetail });
    const client = createEdgeEverClient({ baseUrl: "https://backup.local", fetch: (input, init) => app.fetch(new Request(input, init), { storage: { db } }) });
    let previous = 0;
    const costs = [];
    for (const count of [25, 50, 100, 200]) {
      for (let revision = previous + 1; revision <= count; revision++) {
        if (revision > 1) await store.apply(workspace, id, { expectedRevision: revision - 1, puts: [row(revision)], deletes: [row(revision - 1).id] });
        await db.prepare(`INSERT INTO memo_revisions(id,memo_id,revision,title,content_json,content_markdown,content_hash,created_by,shared_table_revision)
          VALUES(?,?,?,'History','{"type":"doc","content":[]}', '', 'historic','user',?)`).bind(`history-${revision}`, id, revision, revision).run();
      }
      previous = count;
      await db.prepare("UPDATE memo_contents SET shared_table_revision=?,revision=? WHERE memo_id=?").bind(count, count, id).run();
      reset();
      const version = await client.getJsonBackupState();
      let historyPages = 0;
      const read = query => {
        if (query.revisionId || query.kind === "tableChanges") historyPages++;
        return client.getJsonBackupData(version, query);
      };
      const archive = await createEdgeEverZip({
        listNotebooks: () => read({ kind: "notebooks" }), listPrompts: () => read({ kind: "prompts" }),
        getPage: async () => ({ ...await read({ kind: "memos", tableChunks: "1" }), tableChunks: true, totalCount: version.counts.memos, nextOffset: null }),
        readRevisions: (memoId, after) => read({ kind: "revisions", memoId, after }),
        ...createBackupTableReaders(read),
        verifyVersion: () => read({ kind: "check" }),
      }, { edgeeverVersion: "test", buildId: "churn" });
      costs.push({ count, historyPages, reads: report().readRows });
      const restored = [];
      await restoreEdgeEverZip(await parseEdgeEverZip(archive), {
        restoreNotebooks: async () => {}, restorePrompts: async () => {}, restoreMemos: async () => {},
        tableRestore: {
          check: async () => {}, start: async () => {}, snapshot: async () => {}, publish: async () => {},
          rows: async (_job, ordinal, rows) => { (restored[ordinal] ??= []).push(...rows); },
        },
      });
      expect(restored).toEqual([[{ ...row(count), position: count }]]);
    }
    console.log("Replacement history ZIP costs", JSON.stringify(costs));
    for (const cost of costs) {
      expect(cost.historyPages).toBe(0);
      expect(cost.reads).toBeLessThan(80 + cost.count * 2);
    }
  } finally {
    await fixture.dispose();
  }
}, 180_000);

test("D1 title-index backfill and cursor traversal grow linearly with note count", async () => {
  const { backfillMemoTitleFeed } = await import("./memo-title-backfill");
  const { listMemos } = await import("./memo-list-service");
  const fixture = await meteredD1Fixture(["SMALL", "LARGE"]);
  try {
    for (const [binding, size] of [["SMALL", 100], ["LARGE", 400]]) {
      const { db, report, reset } = await fixture.open(binding);
      await db.batch([
        db.prepare("INSERT INTO notebooks(id, name, workspace_id) VALUES('test-sort','Sort','ws_default')"),
        db.prepare(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<?)
          INSERT INTO memos(id,title,workspace_id,notebook_id) SELECT printf('ord_%05d',i),
          CASE WHEN i%2=0 THEN 'Tie' ELSE printf('%d. Header',i) END,'ws_default','test-sort' FROM seq`).bind(size),
        db.prepare(`INSERT INTO memo_contents(memo_id,content_json,content_text,content_markdown,content_hash)
          SELECT id,'{}','','','' FROM memos WHERE notebook_id='test-sort'`),
        db.prepare("DELETE FROM memo_title_feed"),
        db.prepare("INSERT OR REPLACE INTO memo_title_backfill(id) VALUES(1)"),
      ]);
      reset();
      while (await backfillMemoTitleFeed(db)) {}
      const backfill = report();
      expect(backfill.readRows).toBeLessThan((size + 25) * 12);
      expect(backfill.writeRows).toBeLessThan((size + 25) * 8);
      reset();
      let cursor;
      let total = 0;
      do {
        const page = await listMemos(db, { workspaceId: workspace, notebookId: "test-sort",
          sort: "title-asc", limit: 10, includeTotal: false, cursor });
        cursor = page.nextCursor;
        total += page.memos.length;
      } while (cursor && total <= size);
      expect(total).toBe(size);
      expect(report().readRows).toBeLessThan(size * 10);
      console.log("D1 title order", {size, backfillReads: backfill.readRows, backfillWrites: backfill.writeRows, pageReads: report().readRows});
    }
  } finally { await fixture.dispose(); }
}, 30_000);

test("D1 preserves literal title cursors across backfill and skips the unpinned range for pinned lists", async () => {
  const { listMemos } = await import("./memo-list-service");
  const { backfillMemoTitleFeed } = await import("./memo-title-backfill");
  const fixture = await meteredD1Fixture(["CURSORS"]);
  try {
    const { db, reset } = await fixture.open("CURSORS");
    const table = setTablePageField(tables[0], tables[0].fields[0].id);
    await db.batch([
      db.prepare("INSERT INTO notebooks(id,name,workspace_id) VALUES('legacy','Legacy','ws_default')"),
      db.prepare(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<36)
        INSERT INTO memos(id,title,workspace_id,notebook_id,is_pinned,row_table_id,row_record_id,updated_at)
        SELECT 'old'||i, CASE i%4 WHEN 0 THEN '' WHEN 1 THEN 'Task 10' ELSE 'Task 2' END,
          'ws_default','legacy',i%2=0,CASE WHEN i%5=0 THEN 'old1' END,CASE WHEN i%5=0 THEN 'r'||i END,
          '2026-01-01T00:00:00Z' FROM seq`),
      db.prepare(`INSERT INTO memo_contents(memo_id,content_json,content_text,content_markdown,content_hash)
        SELECT id,'{}','',CASE WHEN id='old1' THEN ? ELSE '' END,'' FROM memos WHERE notebook_id='legacy'`).bind(serializeTableDocument(table)),
      db.prepare("INSERT OR IGNORE INTO memo_title_backfill(id) VALUES(1)"),
    ]);
    const ids = page => page.memos.map(memo => memo.id);
    const encode = cursor => Buffer.from(JSON.stringify(cursor)).toString("base64url");
    const cases = [];
    for (const sort of ["title-asc", "title-desc"]) {
      for (const filter of ["all", "pinned"]) {
        const input = { workspaceId: workspace, notebookId: "legacy", sort, filter };
        const expected = ids(await listMemos(db, { ...input, limit: 50 })).filter(id => Number(id.slice(3)) % 5 !== 0);
        const first = await listMemos(db, { ...input, limit: 3, hideRowPages: true });
        expect(first.totalCount).toBe(expected.length);
        const literal = JSON.parse(Buffer.from(first.nextCursor, "base64url").toString());
        expect(Object.keys(literal).sort()).toEqual(["id", "pinned", "sort", "title", "updatedAt"]);
        cases.push({ input, expected, first });
      }
    }
    while (await backfillMemoTitleFeed(db)) {}
    for (const { input, expected, first } of cases) {
      const seen = ids(first);
      let cursor = first.nextCursor;
      while (cursor && seen.length <= expected.length) {
        const page = await listMemos(db, { ...input, cursor, hideRowPages: true, includeTotal: false, limit: 3 });
        seen.push(...ids(page));
        cursor = page.nextCursor;
      }
      expect(seen).toEqual(expected);
      expect(cursor).toBeNull();
      if (input.filter === "pinned") {
        const indexed = await listMemos(db, { ...input, limit: 1 });
        reset();
        const tail = await listMemos(db, { ...input, cursor: indexed.nextCursor, includeTotal: false, limit: 50 });
        const queries = reset().length;
        console.log("Pinned title queries", input.sort, queries);
        expect(queries).toBe(2);
        expect([...ids(indexed), ...ids(tail)]).toEqual(ids(await listMemos(db, { ...input, limit: 50 })));
      }
      const partial = encode({ sort: input.sort, id: "old3" });
      const normalized = encode({ sort: input.sort, id: "old3", pinned: 0, title: "", updatedAt: "" });
      const literalPage = await listMemos(db, { ...input, cursor: normalized, limit: 50 });
      const hidden = await listMemos(db, { ...input, cursor: partial, hideRowPages: true, includeTotal: false, limit: 50 });
      expect(ids(hidden)).toEqual(ids(literalPage).filter(id => Number(id.slice(3)) % 5 !== 0));
    }
  } finally { await fixture.dispose(); }
}, 30_000);

test("D1 filters dense row pages before each sorted page and counts visible notes once", async () => {
  const { listMemos } = await import("./memo-list-service");
  const { backfillMemoTitleFeed } = await import("./memo-title-backfill");
  const fixture = await meteredD1Fixture(["SMALL", "LARGE"]);
  try {
    for (const [binding, size] of [["SMALL", 100], ["LARGE", 400]]) {
      const { db, report, reset } = await fixture.open(binding);
      await db.batch([
        db.prepare("INSERT INTO notebooks(id,name,workspace_id) VALUES('dense','Dense','ws_default')"),
        db.prepare(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<?)
          INSERT INTO memos(id,title,workspace_id,notebook_id,is_pinned,row_table_id,row_record_id)
          SELECT 'n'||i,'Title '||(i%11),'ws_default','dense',i%3=0,
            CASE WHEN i%10<>0 THEN 'n10' END, CASE WHEN i%10<>0 THEN 'r'||i END FROM seq`).bind(size),
        db.prepare(`INSERT INTO memo_contents(memo_id,content_json,content_text,content_markdown,content_hash)
          SELECT id,'{}','','','' FROM memos WHERE notebook_id='dense'`),
      ]);
      const table = setTablePageField(tables[0], tables[0].fields[0].id);
      await db.prepare("UPDATE memo_contents SET content_markdown=? WHERE memo_id='n10'").bind(serializeTableDocument(table)).run();
      while (await backfillMemoTitleFeed(db)) {}
      const otherCount = (await listMemos(db, { workspaceId: workspace, scope: "all-notes", userId: "alice", limit: 1 })).totalCount - size;
      for (const allNotes of [false, true]) {
        for (const sort of ["updated-desc", "updated-asc", "created-desc", "created-asc", "title-asc", "title-desc"]) {
          const input = { workspaceId: workspace, sort, ...(allNotes ? { scope: "all-notes", userId: "alice" } : { notebookId: "dense" }) };
          const visible = size / 10 + (allNotes ? otherCount : 0);
          const ids = [];
          let cursor;
          reset();
          do {
            const page = await listMemos(db, { ...input, hideRowPages: true, limit: 5, includeTotal: !cursor, cursor });
            expect(page.totalCount).toBe(cursor ? undefined : visible);
            ids.push(...page.memos.map(m => m.id));
            cursor = page.nextCursor;
          } while (cursor && ids.length <= visible);
          const reads = report().readRows;
          console.log("Dense row notes", allNotes ? "all" : "notebook", size, sort, reads);
          expect(ids).toHaveLength(visible);
          expect(new Set(ids).size).toBe(visible);
          expect(ids.filter(id => /^n[0-9]+$/.test(id)).every(id => id.endsWith("0"))).toBe(true);
          expect(reads).toBeLessThan(size * 15);
        }
      }
    }
  } finally { await fixture.dispose(); }
}, 60_000);

test("D1 seeks visible notes with scoped legacy parents and excluded tables", async () => {
  const { listMemos } = await import("./memo-list-service");
  const { backfillMemoTitleFeed } = await import("./memo-title-backfill");
  const fixture = await meteredD1Fixture(["DB"]);
  try {
    const { db, report, reset } = await fixture.open("DB");
    const table = setTablePageField(tables[0], "name");
    const large = serializeTableDocument({ ...table, records: records.map(r => ({ ...r, cells: { name: "x".repeat(500) } })) });
    await db.batch([
      db.prepare("INSERT INTO notebooks(id,name,workspace_id) VALUES('inside','Inside','ws_default'),('outside','Outside','ws_default')"),
      db.prepare("INSERT INTO all_notes_hidden_notebooks VALUES('alice','outside')"),
      db.prepare(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<12)
        INSERT INTO memos(id,title,workspace_id,notebook_id) SELECT 'p'||i,'Table '||i,'ws_default','inside' FROM seq`),
      db.prepare(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<240)
        INSERT INTO memos(id,title,workspace_id,notebook_id,is_pinned,row_table_id,row_record_id)
        SELECT 'r'||i,'Title '||(i%11),'ws_default','inside',i%3=0,
          CASE WHEN i%10<>0 THEN 'p'||(1+i%12) END, CASE WHEN i%10<>0 THEN 'r'||i END FROM seq`),
      db.prepare(`INSERT INTO memo_contents(memo_id,content_json,content_text,content_markdown,content_hash)
        SELECT id,'{}','',CASE WHEN id='p1' THEN ? WHEN id LIKE 'p%' THEN ? ELSE '' END,''
        FROM memos WHERE notebook_id='inside'`).bind(large, serializeTableDocument(table)),
    ]);
    for (const outside of [0, 120]) {
      if (outside) await db.batch([
        db.prepare(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<?)
          INSERT INTO memos(id,title,workspace_id,notebook_id) SELECT 'x'||i,'Excluded','ws_default','outside' FROM seq`).bind(outside),
        db.prepare(`INSERT INTO memos(id,title,workspace_id,notebook_id,row_table_id,row_record_id)
          SELECT 'y'||id,'Excluded row','ws_default','outside',id,'one' FROM memos WHERE notebook_id='outside'`),
        db.prepare(`INSERT INTO memo_contents(memo_id,content_json,content_text,content_markdown,content_hash)
          SELECT id,'{}','',CASE WHEN id LIKE 'x%' THEN ? ELSE '' END,'' FROM memos WHERE notebook_id='outside'`).bind(large),
      ]);
      while (await backfillMemoTitleFeed(db)) {}
      for (const all of [false, true]) {
        for (const sort of ["updated-desc", "updated-asc", "created-desc", "created-asc", "title-asc", "title-desc"]) {
          const input = { workspaceId: workspace, sort, ...(all ? { scope: "all-notes", userId: "alice" } : { notebookId: "inside" }) };
          const expected = [];
          let cursor;
          do {
            const page = await listMemos(db, { ...input, limit: 100, cursor, includeTotal: false });
            expected.push(...page.memos.map(m => m.id).filter(id => !/^r\d+$/.test(id) || id.endsWith("0")));
            cursor = page.nextCursor;
          } while (cursor);
          const ids = [], reads = [];
          do {
            reset();
            const page = await listMemos(db, { ...input, hideRowPages: true, limit: 5, cursor, includeTotal: !cursor });
            reads.push(report().readRows);
            expect(page.totalCount).toBe(cursor ? undefined : expected.length);
            ids.push(...page.memos.map(m => m.id));
            cursor = page.nextCursor;
          } while (cursor && ids.length <= expected.length);
          expect(ids).toEqual(expected);
          expect(new Set(ids).size).toBe(ids.length);
          const totalReads = reads.reduce((sum, n) => sum + n, 0);
          console.log("Scoped D1", outside, all ? "all" : "book", sort, reads.join(","), totalReads);
          expect(totalReads).toBeLessThan(all ? 5500 : 2500);
        }
      }
    }
  } finally { await fixture.dispose(); }
}, 120_000);

test("workspace function versions are immutable, isolated and require interactive auth", async () => {
  const fixture = await seededInstallation();
  try {
    const app = new Hono();
    let workspaceId = workspace, kind = "user";
    app.onError((error, c) => c.json({ error: error.message }, error.status ?? 500));
    app.use("*", async (c, next) => {
      c.set("auth", { kind, workspaceId, actorId: actor.actorId, role: "owner" });
      await next();
    });
    registerSharedTableRoutes(app);
    const request = body => app.request("/api/v1/table-functions", body ? {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    } : {}, { storage: { db: fixture.db } });
    const fn = { name: "Scale", version: 1, parameters: ["x"], body: { field: "x" } };
    expect((await request(fn)).status).toBe(201);
    expect((await request({ ...fn, body: 3 })).status).toBe(409);
    expect((await request({ ...fn, version: 3 })).status).toBe(409);
    expect((await request({ ...fn, version: 2, body: { triggerTime: true } })).status).toBe(400);
    const second = { ...fn, version: 2, body: 3 };
    expect((await request(second)).status).toBe(201);
    expect(await (await request()).json()).toEqual({ functions: [second, fn] });
    workspaceId = "other";
    expect(await (await request()).json()).toEqual({ functions: [] });
    kind = "token";
    expect((await request()).status).toBe(403);
    expect((await request(fn)).status).toBe(403);
  } finally {
    fixture.sqlite.close();
    fixture.cleanup();
  }
});

import { TablePropertyHistoryStore } from "./table-property-history";

test("mixed restored and new event IDs use SQLite ordering across page boundaries", async () => {
  const fixture = await seededInstallation();
  try {
    const migration = new SharedTableMigration(fixture.db);
    let status = await migration.start();
    while (status.phase === "copying") status = await migration.advance();
    await migration.activate();
    const table = "fixture_0";
    const store = new TablePropertyHistoryStore(fixture.db);
    const direct = [...Array.from({ length: 49 }, (_, i) => String(i)), "😀"];
    const restored = "\uE000";
    const event = id => ({ id, recordId: "r", fieldId: "f", fieldName: "State", oldValue: null, newValue: id,
      occurredAt: "2026-12-15T10:00Z", operationId: "import", source: "import", parents: [] });
    await fixture.db.batch([
      ...store.plan(workspace, table, 1, { events: [event(restored)], deleted: [] }),
      ...store.plan(workspace, table, 2, { events: direct.map(event), deleted: [] }),
      fixture.db.prepare("INSERT INTO ee_table_property_history_restorations VALUES (?, ?, ?, 2)").bind(workspace, table, restored),
    ]);
    const first = await store.page(workspace, table, 2, 1);
    expect(first.history.events).toHaveLength(50);
    expect(first.next?.eventId).toBe(restored);
    const second = await store.page(workspace, table, 2, 1, first.next);
    expect(second.history.events.map(event => event.id)).toEqual(["😀"]);
    expect(second.next).toBeNull();
  } finally { fixture.sqlite.close(); fixture.cleanup(); }
});

test("D1 property history keysets keep cumulative reads linear even within one revision", async () => {
  const { createRequire } = await import("node:module");
  const wrangler = createRequire(new URL("../../../packages/wrangler/package.json", import.meta.url)).resolve("edgeever-wrangler-cli");
  const { Miniflare } = createRequire(wrangler)("miniflare");
  const { unstable_splitSqlQuery } = await import(wrangler);
  const worker = new Miniflare({ modules: true, script: "export default {};", d1Databases: { DB: "history-budget" } });
  try {
    const db = await worker.getD1Database("DB");
    await db.prepare("CREATE TABLE ee_table_heads(workspace_id TEXT, table_id TEXT, PRIMARY KEY(workspace_id,table_id))").run();
    const migration = readFileSync("migrations/0119_table_property_history.sql", "utf8").split("ALTER TABLE")[0]
      + "\n" + readFileSync("migrations/0122_table_history_restorations.sql", "utf8");
    await db.batch(unstable_splitSqlQuery(migration).map(statement => db.prepare(statement)));
    let reads = 0;
    const store = new TablePropertyHistoryStore({ prepare: sql => ({ bind: (...args) => ({
      all: async () => {
        const page = await db.prepare(sql).bind(...args).all();
        reads += page.meta.rows_read;
        return page;
      },
    }) }) });
    for (const count of [100, 1000]) {
      const table = String(count);
      await db.prepare("INSERT INTO ee_table_heads VALUES ('w',?)").bind(table).run();
      await db.prepare(`WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<?)
        INSERT INTO ee_table_property_history SELECT 'w',?,CAST(n AS TEXT),1,'r','f',
        json_object('id',CAST(n AS TEXT),'recordId','r','fieldId','f','fieldName','state','oldValue',null,
          'newValue',n,'occurredAt','2026-12-15T10:00Z','operationId','op','source','user','parents',json_array()) FROM ids`).bind(count, table).run();
      await db.prepare("INSERT INTO ee_table_property_history_deletions SELECT workspace_id, table_id, event_id, 2 FROM ee_table_property_history WHERE table_id=? AND event_id%5=0").bind(table).run();
      reads = 0;
      const result = await store.read("w", table, 2);
      expect(result.events).toHaveLength(count * 0.8);
      expect(result.deleted).toHaveLength(count * 0.2);
      expect(reads).toBeLessThan(count * 4);
    }
  } finally {
    await worker.dispose();
  }
}, 30000);

for (const storage of ["legacy", "shared"]) test(`${storage} rejects stale or rewritten property history even at the latest memo revision`, async () => {
  const fixture = await seededInstallation();
  const { db } = fixture;
  try {
    let table = setTableHistoryTracking({ ...tables[1], fields: [{ id: "state", name: "State", type: "text" }], records: [] }, "state", true);
    table = addTableRecord(table, "task", { state: "new" });
    table = updateTableCell(table, "task", "state", "working");
    const { id } = await seedLegacyMemo(db, table, "cleanup");
    if (storage === "shared") {
      const migration = new SharedTableMigration(db);
      let status = await migration.start();
      while (status.phase === "copying") status = await migration.advance();
      await migration.activate();
    }
    const before = await getMemoDetail(db, workspace, id);
    const cleared = clearTableDocumentHistory(table, [table.history.events[0].id]);
    const save = (document, revision) => updateMemoRecord(db, workspace, id, {
      expectedRevision: revision, contentMarkdown: serializeTableDocument(document),
    }, actor, "test");
    const { memo } = await save(cleared, before.revision);
    const current = parseTableDocument(memo.contentMarkdown);
    for (const history of [
      table.history,
      undefined,
      { events: [], deleted: current.history.deleted },
      { ...current.history, events: [{ ...current.history.events[0], newValue: "rewritten" }] },
    ]) {
      expect(await save({ ...current, history }, memo.revision)).toMatchObject({ error: "content_conflict", status: 409 });
      expect((await getMemoDetail(db, workspace, id)).revision).toBe(memo.revision);
    }
    const edited = updateTableCell(current, "task", "state", "done");
    const accepted = await save(edited, memo.revision);
    expect(parseTableDocument(accepted.memo.contentMarkdown).history).toEqual(edited.history);
  } finally {
    fixture.sqlite.close();
    fixture.cleanup();
  }
});

test("table-functions route enforces payload size limit", async () => {
  const fixture = await seededInstallation();
  try {
    const app = new Hono();
    app.onError((error, c) => c.json({ error: error.message }, error.status ?? 500));
    app.use("*", async (c, next) => {
      c.set("auth", { kind: "user", workspaceId: workspace, actorId: actor.actorId, role: "owner" });
      await next();
    });
    registerSharedTableRoutes(app);
    const oversized = { name: "Huge", version: 1, parameters: ["x"], body: "a".repeat(20_000) };
    const response = await app.request("/api/v1/table-functions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(oversized),
    }, { storage: { db: fixture.db } });
    expect(response.status).toBe(400);
  } finally {
    fixture.sqlite.close();
    fixture.cleanup();
  }
});

test("full memo table writes reject forged actor or untracked history events symmetrically with PATCH", async () => {
  const fixture = await seededInstallation();
  const { db } = fixture;
  try {
    let table = setTableHistoryTracking({ ...tables[1], fields: [{ id: "state", name: "State", type: "text" }, { id: "note", name: "Note", type: "text" }], records: [] }, "state", true);
    table = addTableRecord(table, "task", { state: "new", note: "hello" });
    const forgedCreate = {
      ...table,
      history: { ...table.history, events: [{ ...table.history.events[0], actor: { id: "forged-admin" } }] },
    };
    await expect(createMemoRecord(db, workspace, {
      notebookId: "nb_inbox", title: "forged", contentMarkdown: serializeTableDocument(forgedCreate),
    }, actor, "test")).rejects.toThrow("unverified actor");

    const created = await createMemoRecord(db, workspace, {
      notebookId: "nb_inbox", title: "valid", contentMarkdown: serializeTableDocument(table),
    }, actor, "test");
    const createdDoc = parseTableDocument(created.contentMarkdown);
    const knownIds = new Set(createdDoc.history.events.map(event => event.id));
    const edited = updateTableCell(createdDoc, "task", "state", "done");
    const forgedUpdate = {
      ...edited,
      history: {
        ...edited.history,
        events: edited.history.events.map(event => !knownIds.has(event.id) ? { ...event, actor: { id: "spoof" } } : event),
      },
    };
    expect(await updateMemoRecord(db, workspace, created.id, {
      expectedRevision: created.revision, contentMarkdown: serializeTableDocument(forgedUpdate),
    }, actor, "test")).toMatchObject({ error: "invalid_table_calculation", status: 400 });

    const untrackedUpdate = {
      ...edited,
      history: {
        ...edited.history,
        events: edited.history.events.map(event => !knownIds.has(event.id) ? { ...event, fieldId: "note", fieldName: "Note", parents: [] } : event),
      },
    };
    expect(await updateMemoRecord(db, workspace, created.id, {
      expectedRevision: created.revision, contentMarkdown: serializeTableDocument(untrackedUpdate),
    }, actor, "test")).toMatchObject({ error: "invalid_table_calculation", status: 400 });
  } finally {
    fixture.sqlite.close();
    fixture.cleanup();
  }
});
