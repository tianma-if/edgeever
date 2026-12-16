import type { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import type { AppContext, AppEnv } from "./api-context";
import { AppError } from "./app-error";
import { apiError } from "./http-errors";
import { deleteMemosRecord, importMemosRecord } from "./memo-service";
import { getActorLabel, getAuditActor, getWorkspaceId, requireScopes } from "./request-auth";
import {
  assertNotebookAccess,
  resolveRequestNotebookAccess,
} from "./token-notebook-access";

const importSchema = z.object({
  importId: z.uuid(),
  format: z.enum(["evernote", "obsidian", "tolaria", "joplin", "flomo", "notion", "siyuan", "markdown", "spreadsheet", "docx"]),
  notebookId: z.string().trim().min(1),
  items: z.array(z.unknown()).min(1).max(25),
  dryRun: z.boolean().default(false),
  resumeExisting: z.boolean().default(false),
});

const importContext = (context: AppContext) => {
  const auth = context.get("auth");
  return JSON.stringify([auth.workspaceId, auth.actorType, auth.actorId]);
};

type TolariaDuplicateMemo = {
  memoId: string;
  notebookId: string;
  createdAt: string;
  updatedAt: string;
  resourceCount: number;
};
type TolariaDuplicateGroup = {
  title: string;
  sourceUpdatedAt: string | null;
  keep: TolariaDuplicateMemo;
  duplicates: TolariaDuplicateMemo[];
};

/** Duplicates only within the import provenance of this vault format; user notes
 * that merely share a title are never considered unless imported by Tolaria. */
const findNotebookScopeIds = async (context: AppContext, notebookId: string) => {
  const workspaceId = getWorkspaceId(context);
  const rows = await context.env.storage.db.prepare(
    `WITH RECURSIVE scope(id) AS (
       SELECT id FROM notebooks WHERE workspace_id = ? AND id = ? AND is_deleted = 0
       UNION ALL
       SELECT n.id FROM notebooks n JOIN scope s ON n.parent_id = s.id
        WHERE n.workspace_id = ? AND n.is_deleted = 0
     ) SELECT id FROM scope`
  ).bind(workspaceId, notebookId, workspaceId).all<{ id: string }>();
  return new Set(rows.results.map(row => row.id));
};

const findTolariaDuplicateGroups = async (context: AppContext, scopeNotebookIds?: Set<string> | null): Promise<TolariaDuplicateGroup[]> => {
  const workspaceId = getWorkspaceId(context);
  const rows = await context.env.storage.db.prepare(
    `SELECT m.id, m.title, m.notebook_id, m.created_at, m.updated_at,
       (SELECT COUNT(*) FROM resources r WHERE r.memo_id = m.id AND r.is_deleted = 0) AS resource_count,
       (SELECT s.source_updated_at FROM memo_import_sources s
         WHERE s.workspace_id = m.workspace_id AND s.memo_id = m.id AND s.source LIKE 'third-party-tolaria-%'
         ORDER BY s.created_at ASC LIMIT 1) AS source_updated_at
     FROM memos m
     WHERE m.workspace_id = ? AND m.is_deleted = 0
       AND EXISTS (SELECT 1 FROM memo_import_sources s
         WHERE s.workspace_id = m.workspace_id AND s.memo_id = m.id AND s.source LIKE 'third-party-tolaria-%')
     ORDER BY m.created_at ASC, m.id ASC`
  ).bind(workspaceId).all<{
    id: string; title: string | null; notebook_id: string; created_at: string; updated_at: string;
    resource_count: number; source_updated_at: string | null;
  }>();
  const groups = new Map<string, { title: string; sourceUpdatedAt: string | null; entries: TolariaDuplicateMemo[] }>();
  for (const row of rows.results) {
    const title = row.title ?? "";
    const key = JSON.stringify([title, row.source_updated_at]);
    const entry = {
      memoId: row.id, notebookId: row.notebook_id, createdAt: row.created_at, updatedAt: row.updated_at,
      resourceCount: Number(row.resource_count) || 0,
    };
    const group = groups.get(key) ?? { title, sourceUpdatedAt: row.source_updated_at, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()].filter(group => group.entries.length > 1).flatMap(group => {
    const sorted = [...group.entries].sort((a, b) =>
      b.resourceCount - a.resourceCount || a.createdAt.localeCompare(b.createdAt) || a.memoId.localeCompare(b.memoId)
    );
    const duplicates = sorted.slice(1).filter(entry => !scopeNotebookIds || scopeNotebookIds.has(entry.notebookId));
    if (duplicates.length === 0) return [];
    return [{ title: group.title, sourceUpdatedAt: group.sourceUpdatedAt, keep: sorted[0]!, duplicates }];
  });
};

/** Opt-in guard for import requests, including ordinary folder/resource writes. */
export const registerImportContextGuard = (app: Hono<AppEnv>) => {
  app.use("/api/v1/*", async (context, next) => {
    const expected = context.req.header("x-edgeever-import-context");
    if (expected !== undefined && expected !== importContext(context)) {
      return apiError(context, "import_identity_changed", "The import account or workspace changed.", 409);
    }
    return next();
  });
};

/** Native import uses the same business service and permissions as MCP. */
export const registerImportRoutes = (app: Hono<AppEnv>) => {
  app.get("/api/v1/imports/capabilities", (context) => {
    const denied = requireScopes(context, "read:memos");
    if (denied) return denied;
    context.header("Cache-Control", "no-store");
    return context.json({ protocolVersion: 1, maxBatchSize: 25, formats: importSchema.shape.format.options, importContext: importContext(context), accountId: context.get("auth").actorId });
  });
  app.post("/api/v1/imports/tolaria-preview", zValidator("json", z.object({
    importId: z.uuid(),
    notes: z.array(z.object({
      externalId: z.string().trim().min(1).max(512),
      title: z.string(),
      updatedAt: z.string().nullable().optional(),
    })).max(5000),
  })), async (context) => {
    const denied = requireScopes(context, "read:memos");
    if (denied) return denied;
    const input = context.req.valid("json");
    const workspaceId = getWorkspaceId(context);
    const source = `third-party-tolaria-${input.importId}`;
    const [mapped, imported] = await Promise.all([
      context.env.storage.db.prepare(
        `SELECT external_id FROM memo_import_sources WHERE workspace_id = ? AND source = ?`
      ).bind(workspaceId, source).all<{ external_id: string }>(),
      context.env.storage.db.prepare(
        `SELECT m.title, s.source_updated_at
         FROM memo_import_sources s JOIN memos m ON m.id = s.memo_id
         WHERE s.workspace_id = ? AND m.workspace_id = ? AND m.is_deleted = 0
           AND s.source LIKE 'third-party-tolaria-%'`
      ).bind(workspaceId, workspaceId).all<{ title: string | null; source_updated_at: string | null }>(),
    ]);
    const mappedIds = new Set(mapped.results.map(row => row.external_id));
    const importedKeys = new Set(imported.results.map(row => JSON.stringify([row.title ?? "", row.source_updated_at])));
    const existingExternalIds = input.notes.filter(note =>
      mappedIds.has(note.externalId)
      || importedKeys.has(JSON.stringify([note.title, note.updatedAt ?? null]))
    ).map(note => note.externalId);
    context.header("Cache-Control", "no-store");
    return context.json({ existingExternalIds });
  });
  app.get("/api/v1/imports/tolaria-duplicates", async (context) => {
    const denied = requireScopes(context, "read:memos");
    if (denied) return denied;
    context.header("Cache-Control", "no-store");
    const notebookId = context.req.query("notebookId")?.trim() || null;
    const scopeNotebookIds = notebookId ? await findNotebookScopeIds(context, notebookId) : null;
    const groups = await findTolariaDuplicateGroups(context, scopeNotebookIds);
    return context.json({ groups, total: groups.reduce((sum, group) => sum + group.duplicates.length, 0) });
  });
  app.post("/api/v1/imports/tolaria-duplicates/trash", zValidator("json", z.object({
    confirm: z.literal(true),
    notebookId: z.string().trim().min(1).optional(),
    memoIds: z.array(z.string().trim().min(1)).min(1).max(1000),
  })), async (context) => {
    const denied = requireScopes(context, "write:memos");
    if (denied) return denied;
    const input = context.req.valid("json");
    const memoIds = [...new Set(input.memoIds)];
    const scopeNotebookIds = input.notebookId ? await findNotebookScopeIds(context, input.notebookId) : null;
    const groups = await findTolariaDuplicateGroups(context, scopeNotebookIds);
    const allowed = new Set(groups.flatMap(group => group.duplicates.map(memo => memo.memoId)));
    if (memoIds.some(memoId => !allowed.has(memoId))) {
      return apiError(context, "invalid_duplicate_notes", "Only current Tolaria duplicate copies can be cleaned.", 400);
    }
    const notebookAccess = await resolveRequestNotebookAccess(context);
    const rows = await context.env.storage.db.prepare(
      `SELECT id, notebook_id FROM memos WHERE workspace_id = ? AND is_deleted = 0 AND id IN (SELECT value FROM json_each(?))`
    ).bind(getWorkspaceId(context), JSON.stringify(memoIds)).all<{ id: string; notebook_id: string }>();
    for (const row of rows.results) assertNotebookAccess(notebookAccess, "write", row.notebook_id, "clean duplicate notes");
    await deleteMemosRecord(context.env, getWorkspaceId(context), memoIds, false, getAuditActor(context));
    return context.json({ ok: true, trashed: memoIds.length });
  });
  app.post("/api/v1/imports/memos", zValidator("json", importSchema), async (context) => {
    const denied = requireScopes(context, "write:memos");
    if (denied) return denied;
    const input = context.req.valid("json");
    try {
      assertNotebookAccess(
        await resolveRequestNotebookAccess(context),
        "write",
        input.notebookId,
        "import memos",
      );
      return context.json(await importMemosRecord(context.env.storage.db, getWorkspaceId(context), {
        source: `third-party-${input.format}-${input.importId}`,
        notebookId: input.notebookId,
        items: input.items,
        dryRun: input.dryRun,
        resumeExisting: input.resumeExisting,
        actor: getAuditActor(context),
        actorLabel: getActorLabel(context),
        notebookAccess: await resolveRequestNotebookAccess(context),
      }));
    } catch (error) {
      if (error instanceof AppError) return apiError(context, error.code, error.message, error.status);
      throw error;
    }
  });
};
