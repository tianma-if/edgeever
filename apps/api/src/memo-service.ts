import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import { isoNow } from "./entity-utils";
import { getRequiredString } from "./mcp-json-rpc";
import { getMemoDetail } from "./memo-query-service";
import { createMemoRecord } from "./memo-write-service";
import { notebookExists } from "./notebook-service";
import { dropSavedIndexesForMemos } from "./shared-table-index";
import type { DatabaseAdapter } from "./storage-contract";
import { assertNotebookAccess, memoNotebookAccessSql, notebookAccessBinds, type NotebookAccess } from "./token-notebook-access";

export {
  getCurrentWorkspaceIdentity,
  getMemoDetail,
  getMemoDetailRow,
  getMemosForBulkAction,
  getSharedMemoWriteState,
  getTableMemoSource,
  listMemosForMcp,
  mapMemoDetail,
  normalizeSearchTimeBound,
  readPageRow,
  searchMemoSummaries,
  type MemoDetailRow,
  type MemoMutationCommit,
  type MemoSearchSummary,
  type ReleasedTableResource,
} from "./memo-query-service";
export {
  deleteMemoRecord,
  deleteMemosRecord,
  emptyTrashMemosRecord,
  mergeMemosRecord,
  moveMemosRecord,
  moveMemosToNotebook,
  restoreMemoRecord,
  restoreMemosRecord,
} from "./memo-lifecycle-service";
export {
  applySharedMemoRecords,
  createMemoEditSession,
  createMemoRecord,
  updateMemoRecord,
} from "./memo-write-service";

type MemoImportSourceRow = {
  external_id: string;
  memo_id: string;
  source_updated_at: string | null;
};

const normalizeImportSource = (value: string) => {
  const source = value.trim().toLocaleLowerCase("en-US");
  if (source.length > 80 || !/^[a-z0-9._-]+$/.test(source)) {
    throw new AppError(
      "invalid_import_source",
      "source must contain only letters, numbers, dots, underscores, or hyphens and be at most 80 characters",
      400,
    );
  }
  return source;
};

const parseImportDateTime = (value: unknown, field: string) => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || !value.trim() || Number.isNaN(Date.parse(value))) {
    throw new Error(`${field} must be a valid ISO 8601 date-time`);
  }
  return value.trim();
};

const parseMemoImportItem = (value: unknown, index: number) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`items[${index}] must be an object`);
  }

  const item = value as Record<string, unknown>;
  const externalId = getRequiredString(item.externalId, `items[${index}].externalId`);
  if (externalId.length > 512) {
    throw new Error(`items[${index}].externalId must be at most 512 characters`);
  }
  if (item.title !== undefined && typeof item.title !== "string") {
    throw new Error(`items[${index}].title must be a string`);
  }
  const title = typeof item.title === "string" ? item.title.trim() : undefined;
  if (title && title.length > 160) {
    throw new Error(`items[${index}].title must be at most 160 characters`);
  }
  if (item.contentMarkdown !== undefined && typeof item.contentMarkdown !== "string") {
    throw new Error(`items[${index}].contentMarkdown must be a string`);
  }
  if (item.tags !== undefined && (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== "string"))) {
    throw new Error(`items[${index}].tags must be an array of strings`);
  }
  if (Array.isArray(item.tags) && item.tags.length > 100) {
    throw new Error(`items[${index}].tags must contain at most 100 items`);
  }

  return {
    externalId,
    title: title || undefined,
    contentMarkdown: typeof item.contentMarkdown === "string" ? item.contentMarkdown : "",
    tags: Array.isArray(item.tags) ? (item.tags as string[]) : [],
    createdAt: parseImportDateTime(item.createdAt, `items[${index}].createdAt`),
    updatedAt: parseImportDateTime(item.updatedAt, `items[${index}].updatedAt`),
  };
};

const getMemoImportSource = async (db: DatabaseAdapter, workspaceId: string, source: string, externalId: string) =>
  db.prepare(
    `SELECT external_id, memo_id, source_updated_at
     FROM memo_import_sources
     WHERE workspace_id = ? AND source = ? AND external_id = ?`,
  ).bind(workspaceId, source, externalId).first<MemoImportSourceRow>();

/** Tolaria imports are resumable: adopt a note created by an earlier import
 * attempt when the selected vault is submitted under a new stable source id. */
const findResumableTolariaMemo = async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: {
    source: string;
    externalId: string;
    notebookAccess?: NotebookAccess | null;
  },
) => db.prepare(
  `SELECT s.memo_id, s.source_updated_at
   FROM memo_import_sources s INDEXED BY idx_memo_import_sources_tolaria_resume
   JOIN memos m ON m.id = s.memo_id
   WHERE s.workspace_id = ? AND m.workspace_id = ?
     AND m.is_deleted = 0
     AND s.external_id = ?
     AND s.source <> ?
     AND s.source LIKE 'third-party-tolaria-%'
     AND ${memoNotebookAccessSql("m.notebook_id", input.notebookAccess ?? null, "read")}
   ORDER BY s.created_at ASC, s.memo_id ASC
   LIMIT 1`
).bind(workspaceId, workspaceId, input.externalId, input.source, ...notebookAccessBinds(input.notebookAccess ?? null, "read")).first<{ memo_id: string; source_updated_at: string | null }>();

const discardUnlinkedImportedMemo = async (db: DatabaseAdapter, workspaceId: string, memoId: string) => {
  await db.batch([
    ...await dropSavedIndexesForMemos(db, "m.id = ? AND m.workspace_id = ?", [memoId, workspaceId]),
    db.prepare(`DELETE FROM memo_revisions WHERE memo_id = ?`).bind(memoId),
    db.prepare(`DELETE FROM memo_contents WHERE memo_id = ?`).bind(memoId),
    db.prepare(`DELETE FROM memos WHERE id = ? AND workspace_id = ?`).bind(memoId, workspaceId),
  ]);
};

export const importMemosRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: {
    source: string;
    notebookId: string;
    items: unknown;
    dryRun: boolean;
    resumeExisting?: boolean;
    actor: { actorType: "user" | "agent"; actorId: string | null };
    actorLabel: string;
    notebookAccess?: NotebookAccess;
  },
) => {
  const source = normalizeImportSource(input.source);
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 25) {
    throw new AppError("invalid_import_items", "items must contain between 1 and 25 memos", 400);
  }
  if (!(await notebookExists(db, workspaceId, input.notebookId))) {
    throw new AppError("not_found", "Import destination notebook not found in the authenticated user's workspace.", 404);
  }
  if (input.notebookAccess?.restricted) {
    assertNotebookAccess(input.notebookAccess, "write", input.notebookId, "import memos");
  }

  // A deduplicated memo outside the token's readable notebooks must not leak
  // its body (or even its existence) through the skip result.
  const dedupResult = async (
    index: number,
    externalId: string | null,
    memoId: string,
    sourceUpdatedAt: string | null,
    reason = "already_imported",
  ): Promise<Record<string, unknown>> => {
    const memo = await getMemoDetail(db, workspaceId, memoId, true);
    if (memo && input.notebookAccess?.restricted) {
      const denied = !input.notebookAccess.readableNotebookIds.includes(memo.notebookId);
      if (denied) {
        return { index, externalId, status: "skipped", reason: "notebook_access_denied" };
      }
    }
    return {
      index,
      externalId,
      status: "skipped",
      reason,
      memo,
      sourceUpdatedAt,
    };
  };

  const results: Array<Record<string, unknown>> = [];

  for (const [index, rawItem] of input.items.entries()) {
    let externalId: string | null = null;
    let createdMemoId: string | null = null;

    try {
      const item = parseMemoImportItem(rawItem, index);
      externalId = item.externalId;
      const existing = await getMemoImportSource(db, workspaceId, source, externalId);
      if (existing) {
        results.push(await dedupResult(index, externalId, existing.memo_id, existing.source_updated_at));
        continue;
      }

      if (input.resumeExisting && !input.dryRun && source.startsWith("third-party-tolaria-")) {
        const adopted = await findResumableTolariaMemo(db, workspaceId, {
          source,
          externalId,
          notebookAccess: input.notebookAccess,
        });
        if (adopted) {
          const now = isoNow();
          await db.prepare(
            `INSERT OR IGNORE INTO memo_import_sources (
               workspace_id, source, external_id, memo_id, source_updated_at, content_hash, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(workspaceId, source, externalId, adopted.memo_id, adopted.source_updated_at, null, now, now).run();
          results.push(await dedupResult(index, externalId, adopted.memo_id, adopted.source_updated_at, "resumed"));
          continue;
        }
      }

      if (input.dryRun) {
        results.push({ index, externalId, status: "would_create" });
        continue;
      }

      const memo = await createMemoRecord(db, workspaceId, {
        notebookId: input.notebookId,
        title: item.title,
        contentMarkdown: item.contentMarkdown,
        tags: item.tags,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      }, input.actor, input.actorLabel);
      createdMemoId = memo.id;
      const now = isoNow();
      await db.batch([
        db.prepare(
          `INSERT INTO memo_import_sources (
             workspace_id, source, external_id, memo_id, source_updated_at, content_hash, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(workspaceId, source, externalId, memo.id, item.updatedAt ?? null, memo.contentHash, now, now),
        auditStatement(db, input.actor.actorType, input.actor.actorId, "memo.import", "memo", memo.id, {
          source,
          externalId,
          notebookId: input.notebookId,
        }),
      ]);
      results.push({ index, externalId, status: "created", memo });
    } catch (error) {
      if (createdMemoId) {
        await discardUnlinkedImportedMemo(db, workspaceId, createdMemoId);
        const winner = externalId ? await getMemoImportSource(db, workspaceId, source, externalId) : null;
        if (winner) {
          results.push(await dedupResult(index, externalId, winner.memo_id, winner.source_updated_at));
          continue;
        }
      }

      results.push({
        index,
        externalId,
        status: "failed",
        error: error instanceof Error ? error.message : "Import failed",
      });
    }
  }

  const count = (status: string) => results.filter((result) => result.status === status).length;
  return {
    dryRun: input.dryRun,
    source,
    notebookId: input.notebookId,
    total: results.length,
    created: count("created"),
    skipped: count("skipped"),
    failed: count("failed"),
    wouldCreate: count("would_create"),
    results,
  };
};
