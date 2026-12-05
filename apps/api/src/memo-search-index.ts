import {
  buildMemoSearchQuery,
  segmentSearchText,
  type MemoSearchQueryPlan,
  type SearchQueryGroup,
} from "@edgeever/shared/search-segmentation";
import { acquireMaintenanceLease, releaseMaintenanceLease } from "./maintenance-lease";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";

export { buildMemoSearchQuery, segmentSearchText, type MemoSearchQueryPlan, type SearchQueryGroup };

export const SEARCH_SEGMENTATION_VERSION = 1;
export const SEARCH_BACKFILL_LEASE_NAME = "search-segmentation-backfill";
export const SEARCH_BACKFILL_DEFAULT_LIMIT = 25;
const SEARCH_BACKFILL_LEASE_MS = 30_000;

export const upsertMemoSearchDocumentStatement = (
  database: DatabaseAdapter,
  memoId: string,
  title: string | null,
  contentText: string,
  tags: string,
): PreparedStatementAdapter => database.prepare(
  `INSERT INTO memo_search_documents (
     memo_id, title, content_text, tags,
     segmented_version, segmented_title, segmented_content_text, segmented_tags
   )
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(memo_id) DO UPDATE SET
     title = excluded.title,
     content_text = excluded.content_text,
     tags = excluded.tags,
     segmented_version = excluded.segmented_version,
     segmented_title = excluded.segmented_title,
     segmented_content_text = excluded.segmented_content_text,
     segmented_tags = excluded.segmented_tags`,
).bind(
  memoId,
  title,
  contentText,
  tags,
  SEARCH_SEGMENTATION_VERSION,
  segmentSearchText(title),
  segmentSearchText(contentText),
  segmentSearchText(tags),
);

export const deleteMemoSearchDocumentsStatement = (
  database: DatabaseAdapter,
  memoIds: string[],
): PreparedStatementAdapter => {
  const placeholders = memoIds.map(() => "?").join(", ");
  return database.prepare(
    `DELETE FROM memo_search_documents WHERE memo_id IN (${placeholders})`,
  ).bind(...memoIds);
};

export type SearchBackfillResult = {
  processed: number;
  remaining: boolean;
  skippedByLease?: boolean;
};

/**
 * Incrementally backfills legacy `segmented_version = 0` rows in bounded batches
 * guarded by a shared `maintenance_leases` row so remote D1 stays within limits.
 */
export const backfillSearchDocumentsBatch = async (
  db: DatabaseAdapter,
  options: { limit?: number; leaseMs?: number } = {},
): Promise<SearchBackfillResult> => {
  const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? SEARCH_BACKFILL_DEFAULT_LIMIT)));
  const leaseMs = options.leaseMs ?? SEARCH_BACKFILL_LEASE_MS;

  const hasPending = await db.prepare(
    `SELECT 1 AS pending FROM memo_search_documents WHERE segmented_version = 0 LIMIT 1`,
  ).first<{ pending: number }>();
  if (!hasPending) {
    return { processed: 0, remaining: false };
  }

  const leaseOwnerId = await acquireMaintenanceLease(db, SEARCH_BACKFILL_LEASE_NAME, leaseMs);
  if (!leaseOwnerId) {
    return { processed: 0, remaining: true, skippedByLease: true };
  }

  try {
    const rows = await db.prepare(
      `SELECT id, memo_id, title, content_text, tags
       FROM memo_search_documents
       WHERE segmented_version = 0
       ORDER BY id ASC
       LIMIT ?`,
    ).bind(limit).all<{
      id: number;
      memo_id: string;
      title: string | null;
      content_text: string;
      tags: string;
    }>();

    if (!rows.results.length) {
      return { processed: 0, remaining: false };
    }

    const statements = rows.results.map((row) =>
      db.prepare(
        `UPDATE memo_search_documents
         SET segmented_version = ?,
             segmented_title = ?,
             segmented_content_text = ?,
             segmented_tags = ?
         WHERE id = ? AND segmented_version = 0`,
      ).bind(
        SEARCH_SEGMENTATION_VERSION,
        segmentSearchText(row.title),
        segmentSearchText(row.content_text),
        segmentSearchText(row.tags),
        row.id,
      ),
    );
    await db.batch(statements);

    let remaining = false;
    if (rows.results.length === limit) {
      const more = await db.prepare(
        `SELECT 1 AS pending FROM memo_search_documents WHERE segmented_version = 0 LIMIT 1`,
      ).first<{ pending: number }>();
      remaining = Boolean(more);
    }

    return { processed: rows.results.length, remaining };
  } finally {
    await releaseMaintenanceLease(db, SEARCH_BACKFILL_LEASE_NAME, leaseOwnerId).catch(() => undefined);
  }
};

/**
 * Triggers one bounded background backfill via `executionCtx.waitUntil` when
 * running in an environment that supplies an ExecutionContext (e.g. Cloudflare Workers).
 */
export const scheduleSearchBackfillFromContext = (context: {
  env?: { storage?: { db?: DatabaseAdapter } };
  executionCtx?: { waitUntil?: (promise: Promise<unknown>) => void };
}) => {
  const db = context.env?.storage?.db;
  if (!db || typeof db.prepare !== "function") return;
  try {
    const executionCtx = context.executionCtx;
    if (!executionCtx || typeof executionCtx.waitUntil !== "function") return;
    executionCtx.waitUntil(
      backfillSearchDocumentsBatch(db).catch(() => undefined),
    );
  } catch {
    // Hono throws when accessing `context.executionCtx` in direct `app.request()` calls.
  }
};
