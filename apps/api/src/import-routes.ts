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
  memoNotebookAccessSql,
  notebookAccessBinds,
  resolveRequestNotebookAccess,
  type NotebookAccess,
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

/**
 * Duplicates are identified by the stable Tolaria path id and original note
 * time/content, never by title alone. One aggregate query avoids per-row
 * correlated subqueries; restricted tokens only ever see readable notebooks.
 */
const findTolariaDuplicateGroups = async (
  context: AppContext,
  notebookAccess?: NotebookAccess,
): Promise<TolariaDuplicateGroup[]> => {
  const workspaceId = getWorkspaceId(context);
  const access = notebookAccess ?? await resolveRequestNotebookAccess(context);
  const rows = await context.env.storage.db.prepare(
    `SELECT m.id, m.title, m.notebook_id, m.created_at, m.updated_at,
       s.external_id, s.content_hash,
       MIN(s.source_updated_at) AS source_updated_at,
       (SELECT COUNT(*) FROM resources r WHERE r.memo_id = m.id AND r.is_deleted = 0) AS resource_count
     FROM memo_import_sources s
     JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id AND m.is_deleted = 0
     LEFT JOIN resources r ON r.memo_id = m.id AND r.is_deleted = 0
     WHERE s.workspace_id = ? AND s.source LIKE 'third-party-tolaria-%'
       AND ${memoNotebookAccessSql("m.notebook_id", access, "read")}
     GROUP BY m.id, m.title, m.notebook_id, m.created_at, m.updated_at, s.external_id, s.content_hash
     ORDER BY MIN(s.created_at) ASC, m.id ASC`
  ).bind(workspaceId, ...notebookAccessBinds(access, "read")).all<{
    id: string; title: string | null; notebook_id: string; created_at: string; updated_at: string;
    external_id: string; content_hash: string | null; source_updated_at: string | null; resource_count: number;
  }>();
  const groups = new Map<string, { title: string; sourceUpdatedAt: string | null; entries: TolariaDuplicateMemo[] }>();
  for (const row of rows.results) {
    const title = row.title ?? "";
    const key = JSON.stringify([row.external_id, title, row.source_updated_at, row.content_hash]);
    const entry = {
      memoId: row.id, notebookId: row.notebook_id, createdAt: row.created_at, updatedAt: row.updated_at,
      resourceCount: Number(row.resource_count) || 0,
    };
    const group = groups.get(key) ?? { title, sourceUpdatedAt: row.source_updated_at, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()].filter(group => group.entries.length > 1).map(group => {
    const sorted = [...group.entries].sort((a, b) =>
      b.resourceCount - a.resourceCount || a.createdAt.localeCompare(b.createdAt) || a.memoId.localeCompare(b.memoId)
    );
    return { title: group.title, sourceUpdatedAt: group.sourceUpdatedAt, keep: sorted[0]!, duplicates: sorted.slice(1) };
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
    const access = await resolveRequestNotebookAccess(context);
    const inputJson = JSON.stringify(input.notes.map(({ externalId, title, updatedAt }) => ({
      externalId, title, updatedAt: updatedAt ?? null,
    })));
    const [mapped, imported] = await Promise.all([
      context.env.storage.db.prepare(
        `SELECT external_id FROM memo_import_sources WHERE workspace_id = ? AND source = ?
           AND external_id IN (SELECT value FROM json_each(?))`
      ).bind(workspaceId, source, inputJson).all<{ external_id: string }>(),
      context.env.storage.db.prepare(
        `SELECT s.memo_id, m.notebook_id, m.title, s.source_updated_at
         FROM memo_import_sources s JOIN memos m ON m.id = s.memo_id
         WHERE s.workspace_id = ? AND m.workspace_id = ? AND m.is_deleted = 0
           AND s.source LIKE 'third-party-tolaria-%'
           AND ${memoNotebookAccessSql("m.notebook_id", access, "read")}`
      ).bind(workspaceId, workspaceId, ...notebookAccessBinds(access, "read")).all<{
        memo_id: string; notebook_id: string; title: string | null; source_updated_at: string | null;
      }>(),
    ]);
    const mappedIds = new Set(mapped.results.map(row => row.external_id));
    const importedNotes = new Map(imported.results.map(row => [row.memo_id, row]));
    const importedKeys = new Set([...importedNotes.values()].map(row => JSON.stringify([row.title ?? "", row.source_updated_at])));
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
    const notebookAccess = await resolveRequestNotebookAccess(context);
    const groups = await findTolariaDuplicateGroups(context, notebookAccess);
    return context.json({ groups, total: groups.reduce((sum, group) => sum + group.duplicates.length, 0) });
  });
  app.post("/api/v1/imports/tolaria-duplicates/trash", zValidator("json", z.object({
    confirm: z.literal(true),
    memoIds: z.array(z.string().trim().min(1)).min(1).max(1000),
  })), async (context) => {
    const denied = requireScopes(context, "write:memos");
    if (denied) return denied;
    const memoIds = [...new Set(context.req.valid("json").memoIds)];
    const groups = await findTolariaDuplicateGroups(context);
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
