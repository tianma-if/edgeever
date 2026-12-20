import { TablePropertyHistoryStore } from "./table-property-history";
import { SharedTableMigration } from "./table-storage-migration";
import { createTableId, isTableFunction, markdownToDoc, parseTableDocument, parseTableDocumentMetadata, parseTableHistory, serializeTableDocument, TABLE_ENGINE_SCHEMA_VERSION, TABLE_HISTORY_MUTATION_LIMIT, TABLE_LAYOUT_SCHEMA_VERSION, TABLE_RECORD_LIMIT, tableFallbackMarkdown, type TableDocument, type TableHistory, type TableRecord, type TableRowReceipt } from "@edgeever/shared";
import { applyMcpTableOperations } from "./mcp-table-tools";
import { AppError } from "./app-error";
import { isoNow } from "./entity-utils";
import { sha256 } from "./hash-utils";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import { z } from "zod";
import type { AppContext, AppEnv } from "./api-context";
import { notFound } from "./http-errors";
import { notebookExists } from "./notebook-service";
import { rowPageTitle } from "./table-row-pages";
import { applySharedMemoRecords, createMemoRecord, getMemoDetail, getSharedMemoWriteState, getTableMemoSource, readPageRow, updateMemoRecord } from "./memo-service";
import { getActorLabel, getAuditActor, getWorkspaceId, requireOwner, requireUser, requireScopes } from "./request-auth";
import { SharedTableStore, tableConflict } from "./shared-table-store";
import {
  assertNotebookAccess,
  hasNotebook,
  resolveRequestNotebookAccess,
} from "./token-notebook-access";

const pageNotebookUnavailable = () => new AppError("row_page_notebook_unavailable", "Choose a writable notebook for new row notes.", 409);
const revision = z.number().int().positive();
const changeSchema = z.object({
  since: revision,
  through: revision.optional(),
  after: z.object({ revision, recordId: z.string().min(1).max(80) }).optional(),
});
const tableQuerySchema = z.object({
  view: z.object({
    match: z.enum(["all", "any"]),
    filters: z.array(z.unknown()),
    sorts: z.array(z.unknown()),
  }),
  revision: revision.optional(),
  cursor: z.string().optional(),
  week: z.tuple([z.string(), z.string()]).optional(),
  includeTotal: z.boolean().optional(),
});

const idSchema = z.string().min(1).max(80);
const TABLE_FUNCTION_MAX_BYTES = 16 * 1024;
const TABLE_FUNCTION_LIST_LIMIT = 500;
const mutationSchema = z.object({
  tableSchemaVersion: z.number().int().optional(),
  expectedRevision: z.number().int().nonnegative(),
  expectedContentHash: z.string().min(1).max(256),
  editSessionId: z.string().min(1).max(128),
  mutationId: z.string().min(1).max(128),
  history: z.object({
    events: z.array(z.unknown()).max(TABLE_HISTORY_MUTATION_LIMIT),
    deleted: z.array(z.string()).max(TABLE_HISTORY_MUTATION_LIMIT),
  }).refine(
    (value) => value.events.length + value.deleted.length <= TABLE_HISTORY_MUTATION_LIMIT,
    "Property history batch exceeds limit",
  ).optional(),
  puts: z.array(z.object({ id: idSchema, cells: z.record(z.string(), z.unknown()) })).max(TABLE_RECORD_LIMIT),
  deletes: z.array(idSchema).max(TABLE_RECORD_LIMIT),
}).refine((input) => input.puts.length + input.deletes.length > 0 || !!input.history);

const available = z.number().int().nonnegative();
const tableOpsSchema = z.object({
  expectedRevision: z.number().int().nonnegative(),
  operations: z.array(z.discriminatedUnion("op", [
    z.object({ op: z.literal("add_record"), recordId: idSchema.optional(), cells: z.record(z.string(), z.unknown()).default({}) }),
    z.object({ op: z.literal("update_record"), recordId: idSchema, cells: z.record(z.string(), z.unknown()) }),
    z.object({ op: z.literal("remove_record"), recordId: idSchema }),
  ])).min(1).max(50),
});

const parseTagsJson = (value: string | null | undefined): string[] => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
};
const operationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("estimate"), cursor: z.object({ memoId: z.string(), copiedRecords: available }).optional() }),
  z.object({ action: z.literal("start"), backupConfirmed: z.literal(true) }),
  z.object({ action: z.literal("advance"), budget: z.object({ readRows: available, writeRows: available, extraBytes: available }) }),
  z.object({ action: z.literal("activate") }),
  z.object({ action: z.literal("abort") }),
]);

export const registerSharedTableRoutes = (app: Hono<AppEnv>) => {
  app.get("/api/v1/table-functions", async c => {
    const denied = requireUser(c);
    if (denied) return denied;
    const rows = await c.env.storage.db.prepare("SELECT definition FROM ee_table_functions WHERE workspace_id=? ORDER BY name,version DESC LIMIT ?")
      .bind(getWorkspaceId(c), TABLE_FUNCTION_LIST_LIMIT).all<{ definition: string }>();
    return c.json({ functions: rows.results.map(row => JSON.parse(row.definition)) });
  });
  app.post("/api/v1/table-functions", zValidator("json", z.object({
    name: z.string(), version: z.number().int().positive(), parameters: z.array(z.string()), body: z.unknown(),
  })), async c => {
    const denied = requireUser(c);
    if (denied) return denied;
    const fn = c.req.valid("json");
    if (!isTableFunction(fn)) throw new AppError("invalid_params", "A function must be a pure expression of its parameters", 400);
    const definition = JSON.stringify(fn);
    if (new TextEncoder().encode(definition).byteLength > TABLE_FUNCTION_MAX_BYTES) {
      throw new AppError("invalid_params", "Function definition exceeds the size limit", 400);
    }
    const workspace = getWorkspaceId(c);
    const published = await c.env.storage.db.prepare(`INSERT INTO ee_table_functions(workspace_id,name,version,definition)
      SELECT ?1,?2,?3,?4 WHERE ?3 = (SELECT COALESCE(MAX(version),0)+1 FROM ee_table_functions WHERE workspace_id=?1 AND name=?2)
      ON CONFLICT DO NOTHING RETURNING version`).bind(workspace, fn.name, fn.version, definition).first();
    if (!published) throw new AppError("revision_conflict", "Reload the function library and publish the next version", 409);
    return c.json({ published: fn }, 201);
  });

  app.get("/api/v1/admin/table-storage", async (c) => {
    const denied = requireOwner(c);
    if (denied) return denied;
    return c.json({ progress: await new SharedTableMigration(c.env.storage.db).status() });
  });
  app.post("/api/v1/admin/table-storage", zValidator("json", operationSchema), async (c) => {
    const denied = requireOwner(c);
    if (denied) return denied;
    const input = c.req.valid("json");
    const migration = new SharedTableMigration(c.env.storage.db);
    if (input.action === "estimate") return c.json({ estimate: await migration.estimate(input.cursor) });
    if (input.action === "start") return c.json({ progress: await migration.start() });
    if (input.action === "abort") return c.json({ progress: await migration.beginRollback() });
    if (input.action === "activate") return c.json({ progress: await migration.activate() });
    try {
      return c.json({ progress: await migration.advance(input.budget) });
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "table_migration_budget_exhausted") throw error;
      return c.json({ paused: true, reason: error.code, progress: await migration.status() });
    }
  });

  const authorize = async (c: AppContext, id: string) => {
    const denied = requireScopes(c, "read:memos");
    if (denied) return denied;
    const current = await getSharedMemoWriteState(
      c.env.storage.db,
      getWorkspaceId(c),
      id,
    );
    if (!current) return notFound(c, "Shared table not found");
    assertNotebookAccess(
      await resolveRequestNotebookAccess(c),
      "read",
      current.notebook_id,
      "read this table",
    );
    return null;
  };

  app.post(
    "/api/v1/memos/:id/table/query",
    zValidator("json", tableQuerySchema),
    async (c) => {
      const id = c.req.param("id");
      const denied = await authorize(c, id);
      if (denied) return denied;
      const store = new SharedTableStore(c.env.storage.db);
      return c.json(
        await store.query(getWorkspaceId(c), id, c.req.valid("json")),
      );
    },
  );

  app.post(
    "/api/v1/memos/:id/table/changes",
    zValidator("json", changeSchema),
    async (c) => {
      const id = c.req.param("id");
      const denied = await authorize(c, id);
      if (denied) return denied;
      const store = new SharedTableStore(c.env.storage.db);
      return c.json(
        await store.changes(getWorkspaceId(c), id, c.req.valid("json")),
      );
    },
  );
  const pageNotebook = async (c: AppContext, change?: { notebookId: string | null }) => {
    const denied = requireScopes(c, "read:memos", "write:memos");
    if (denied) return denied;
    const db = c.env.storage.db;
    const workspace = getWorkspaceId(c);
    const id = c.req.param("id");
    const table = await db.prepare(`SELECT m.notebook_id, m.page_notebook_id, mc.revision, mc.shared_table_revision,
        CASE WHEN mc.shared_table_revision IS NULL THEN mc.content_markdown END AS content_markdown
      FROM memos m JOIN memo_contents_for_read mc ON mc.memo_id = m.id
      JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id AND n.is_deleted = 0
      WHERE m.workspace_id = ? AND m.id = ? AND m.is_deleted = 0`)
      .bind(workspace, id).first<{ notebook_id: string; page_notebook_id: string | null; revision: number; shared_table_revision: number | null; content_markdown: string | null }>();
    if (!table) return notFound(c, "Table not found");
    const access = await resolveRequestNotebookAccess(c);
    assertNotebookAccess(access, "write", table.notebook_id, "configure row notes");
    if (table.shared_table_revision == null && !parseTableDocumentMetadata(table.content_markdown)) return notFound(c, "Table not found");
    const notebookId = change ? change.notebookId : table.page_notebook_id;
    if (notebookId && (!hasNotebook(access, "write", notebookId) || !await notebookExists(db, workspace, notebookId))) {
      throw pageNotebookUnavailable();
    }
    if (change) {
      const saved = await db.prepare(`UPDATE memos SET page_notebook_id = ?
        WHERE workspace_id = ? AND id = ? AND notebook_id = ? AND is_deleted = 0
        AND EXISTS (SELECT 1 FROM memo_contents WHERE memo_id = ? AND revision = ?)
        AND (? IS NULL OR EXISTS (SELECT 1 FROM notebooks WHERE workspace_id = ? AND id = ? AND is_deleted = 0))
        RETURNING id`).bind(notebookId, workspace, id, table.notebook_id, id, table.revision, notebookId, workspace, notebookId).first();
      if (!saved) throw tableConflict();
    }
    return c.json({ notebookId });
  };
  app.get("/api/v1/memos/:id/table/page-notebook", c => pageNotebook(c));
  app.put("/api/v1/memos/:id/table/page-notebook", zValidator("json", z.object({ notebookId: idSchema.nullable() })),
    c => pageNotebook(c, c.req.valid("json")));

  app.post("/api/v1/memos/:id/table/page", zValidator("json", z.object({ recordId: idSchema })), async (c) => {
    const denied = requireScopes(c, "read:memos", "write:memos");
    if (denied) return denied;
    const db = c.env.storage.db;
    const workspace = getWorkspaceId(c);
    const tableId = c.req.param("id");
    const { recordId } = c.req.valid("json");
    const access = await resolveRequestNotebookAccess(c);
    const row = await readPageRow(db, workspace, tableId, recordId);
    if (!row) return notFound(c, "Table row not found");
    assertNotebookAccess(access, "write", row.notebookId, "open a table row");
    const linked = async () => {
      const page = await db.prepare(`SELECT m.id, m.notebook_id, m.is_deleted, n.is_deleted AS notebook_deleted
        FROM memos m JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
        WHERE m.workspace_id = ? AND m.row_table_id = ? AND m.row_record_id = ?`)
        .bind(workspace, tableId, recordId).first<{ id: string; notebook_id: string; is_deleted: number; notebook_deleted: number }>();
      if (!page) return null;
      assertNotebookAccess(access, "read", page.notebook_id, "read the linked note");
      if (page.is_deleted || page.notebook_deleted) throw new AppError("row_page_trashed", "Restore the note from trash to reopen it.", 409);
      const memo = await getMemoDetail(db, workspace, page.id);
      if (!memo) throw new AppError("not_found", "Note not found", 404);
      return memo;
    };
    const existing = await linked();
    if (existing) return c.json({ memo: existing });
    const destination = () => db.prepare("SELECT page_notebook_id FROM memos WHERE workspace_id = ? AND id = ?")
      .bind(workspace, tableId).first<{ page_notebook_id: string | null }>();
    const configured = (await destination())?.page_notebook_id ?? null;
    const notebookId = configured ?? row.notebookId;
    if (!hasNotebook(access, "write", notebookId)) throw pageNotebookUnavailable();
    const title = rowPageTitle(row.record.cells[row.pageField.id]);
    try {
      const memo = await createMemoRecord(db, workspace, { notebookId, title }, getAuditActor(c), getActorLabel(c), id => [
        db.prepare(`INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (
          SELECT 1 FROM memos m JOIN memo_contents mc ON mc.memo_id = m.id
          WHERE m.workspace_id = ? AND m.id = ? AND m.notebook_id = ? AND m.is_deleted = 0 AND mc.revision = ? AND m.page_notebook_id IS ?)`)
          .bind(workspace, tableId, row.notebookId, row.revision, configured),
        db.prepare("UPDATE memos SET row_table_id = ?, row_record_id = ? WHERE workspace_id = ? AND id = ?")
          .bind(tableId, recordId, workspace, id),
      ]);
      return c.json({ memo }, 201);
    } catch (error) {
      const winner = await linked();
      if (winner) return c.json({ memo: winner });
      if (configured && !await notebookExists(db, workspace, configured)) throw pageNotebookUnavailable();
      if ((await destination())?.page_notebook_id !== configured) throw tableConflict();
      const latest = await readPageRow(db, workspace, tableId, recordId);
      if (!latest || latest.revision !== row.revision || latest.notebookId !== row.notebookId) throw tableConflict();
      throw error;
    }
  });

  app.post("/api/v1/memos/:id/table/history", zValidator("json", z.object({
    since: z.number().int().nonnegative().default(0), through: revision,
    after: z.object({ revision: z.number().int().nonnegative(), kind: z.number().int().min(0).max(1), eventId: idSchema }).optional(),
  })), async c => {
    const denied = requireScopes(c, "read:memos");
    if (denied) return denied;
    const workspace = getWorkspaceId(c), id = c.req.param("id"), input = c.req.valid("json");
    const current = await getSharedMemoWriteState(c.env.storage.db, workspace, id);
    if (!current) return notFound(c, "Shared table not found");
    assertNotebookAccess(await resolveRequestNotebookAccess(c), "read", current.notebook_id, "read property history");
    if (input.through > current.shared_table_revision) throw tableConflict();
    const commit = await c.env.storage.db.prepare(
      `SELECT header_json FROM ee_table_commits WHERE workspace_id = ? AND table_id = ? AND revision = ?`,
    ).bind(workspace, id, input.through).first<{ header_json: string }>();
    if (!commit) throw tableConflict();
    const snapshot = JSON.parse(commit.header_json) as TableDocument;
    const historySince = snapshot.historyRef !== undefined ? snapshot.historySince ?? 0 : 0;
    const since = Math.max(input.since, historySince);
    if (since > input.through) throw tableConflict();
    return c.json(await new TablePropertyHistoryStore(c.env.storage.db).page(workspace, id, input.through, since, input.after));
  });

  app.patch("/api/v1/memos/:id/table/records", zValidator("json", mutationSchema), async (c) => {
    const denied = requireScopes(c, "write:memos");
    if (denied) return denied;
    const db = c.env.storage.db;
    const workspaceId = getWorkspaceId(c);
    const id = c.req.param("id");
    const current = await getSharedMemoWriteState(db, workspaceId, id);
    if (!current) return notFound(c, "Shared table not found");
    assertNotebookAccess(await resolveRequestNotebookAccess(c), "write", current.notebook_id, "edit this table");
    const input = c.req.valid("json");
    const actor = getAuditActor(c);
    const actorId = JSON.stringify([actor.actorType, actor.actorId]);
    const requestHash = await sha256(JSON.stringify([input.expectedRevision, input.expectedContentHash, input.puts, input.deletes, ...(input.history ? [input.history] : [])]));
    const readReceipt = async () => {
      const saved = await db.prepare(`SELECT request_hash, receipt_json FROM ee_table_memo_receipts
        WHERE workspace_id = ? AND table_id = ? AND actor = ? AND mutation_id = ?`)
        .bind(workspaceId, id, actorId, input.mutationId).first<{ request_hash: string; receipt_json: string }>();
      if (!saved) return null;
      if (saved.request_hash !== requestHash) throw new AppError("idempotency_conflict", "This mutation ID was already used for different records", 409);
      return JSON.parse(saved.receipt_json) as TableRowReceipt;
    };
    const replay = await readReceipt();
    if (replay) return c.json({ receipt: replay });
    const header = JSON.parse(current.header_json) as TableDocument;
    // Legacy row requests have no schema version and cannot preserve layout-dependent edits.
    let parsedHistory: TableHistory | undefined;
    if (input.history) {
      if (header.schemaVersion !== TABLE_ENGINE_SCHEMA_VERSION) throw new AppError("bad_request", "Property history requires an upgraded table", 400);
      try {
        parsedHistory = parseTableHistory(input.history);
        const tracked = new Set(header.fields.filter(field => field.trackHistory).map(field => field.id));
        if (parsedHistory.events.some(event => !tracked.has(event.fieldId) || event.actor !== undefined)) throw new Error("Untracked field or unverified actor");
      } catch { throw new AppError("bad_request", "Invalid property history", 400); }
    }
    if (header.schemaVersion >= TABLE_LAYOUT_SCHEMA_VERSION && input.tableSchemaVersion !== header.schemaVersion) {
      throw new AppError("content_conflict", "Update your client and reload the table before editing records", 409);
    }
    if (current.revision !== input.expectedRevision || current.content_hash !== input.expectedContentHash) {
      throw new AppError("revision_conflict", "The table changed before the draft could sync", 409);
    }
    const now = isoNow();
    const sessionBinds = [input.editSessionId, id, actor.actorType, actor.actorId, current.revision, current.content_hash, now];
    const sessionSql = `SELECT 1 FROM memo_edit_sessions WHERE id = ? AND memo_id = ? AND actor_type = ? AND actor_id IS ?
      AND base_revision = ? AND base_content_hash = ? AND expires_at > ?`;
    try {
      if (!await db.prepare(sessionSql).bind(...sessionBinds).first()) {
        throw new AppError("edit_session_conflict", "The edit session is stale or belongs to another note", 409);
      }
      const receipt = await applySharedMemoRecords(db, workspaceId, current, header,
        { puts: input.puts as TableRecord[], deletes: input.deletes, ...(parsedHistory ? { history: parsedHistory } : {}) }, actor, getActorLabel(c), (receipt) => [
          db.prepare(`INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (${sessionSql})`).bind(...sessionBinds),
          db.prepare(`UPDATE memo_edit_sessions SET base_revision = ?, base_content_hash = ?, updated_at = ? WHERE id = ?`)
            .bind(receipt.revision, receipt.contentHash, receipt.updatedAt, input.editSessionId),
          db.prepare(`INSERT INTO ee_table_memo_receipts(workspace_id,table_id,actor,mutation_id,request_hash,receipt_json)
            VALUES(?,?,?,?,?,?)`).bind(workspaceId, id, actorId, input.mutationId, requestHash, JSON.stringify(receipt)),
        ]);
      return c.json({ receipt });
    } catch (error) {
      const replay = await readReceipt();
      if (replay) return c.json({ receipt: replay });
      throw error;
    }
  });

  app.post("/api/v1/memos/:id/table/operations", zValidator("json", tableOpsSchema), async (c) => {
    const denied = requireScopes(c, "read:memos", "write:memos");
    if (denied) return denied;
    const db = c.env.storage.db;
    const workspaceId = getWorkspaceId(c);
    const memoId = c.req.param("id");
    const input = c.req.valid("json");
    const memo = await getTableMemoSource(db, workspaceId, memoId);
    if (!memo) return notFound(c, "Table memo not found");
    assertNotebookAccess(await resolveRequestNotebookAccess(c), "write", memo.notebookId, "edit this table");
    const document = parseTableDocument(memo.contentMarkdown);
    if (!document) throw new AppError("not_table", "Memo is not a structured table", 400);
    if (memo.revision !== input.expectedRevision) {
      throw new AppError("revision_conflict", "The table changed before your edit could be saved", 409);
    }
    const normalizedOps = input.operations.map((op) =>
      op.op === "add_record"
        ? { op: "add_record" as const, recordId: op.recordId ?? createTableId("rec"), cells: op.cells }
        : op.op === "remove_record"
          ? { op: "remove_record" as const, recordId: op.recordId }
          : { op: "update_record" as const, recordId: op.recordId, cells: op.cells },
    );
    const { document: next } = await applyMcpTableOperations(db, memoId, document, normalizedOps);
    const result = await updateMemoRecord(db, workspaceId, memoId, {
      expectedRevision: input.expectedRevision,
      contentMarkdown: serializeTableDocument(next),
      contentJson: markdownToDoc(tableFallbackMarkdown(next)),
      tags: parseTagsJson(memo.tags_json),
    }, getAuditActor(c), getActorLabel(c));
    if (!("memo" in result)) throw new AppError(result.error, result.message, result.status ?? 409);
    return c.json({ memo: result.memo });
  });

};
