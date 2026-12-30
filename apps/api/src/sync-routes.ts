import { hydrateSharedMemoRows } from "./table-memo-storage";
import { LEGACY_TABLE_HYDRATION_LIMIT, type MemoDetail } from "@edgeever/shared";
import type { Hono } from "hono";
import type { AppContext, AppEnv } from "./api-context";
import { apiError } from "./http-errors";
import { inboxNotebookIdentitySql, mapNotebook, notebookPreferenceUser, notebookVisibility, type NotebookRow } from "./notebook-service";
import { getWorkspaceId, requireScopes } from "./request-auth";
import { resolveRequestNotebookAccess } from "./token-notebook-access";

type MobileSyncChangeRow = {
  id: number | null;
  entity_type: "notebook" | "memo" | null;
  entity_id: string | null;
  operation: "upsert" | "delete" | null;
  server_cursor: number;
  sync_identity: string;
};

export type SyncMemoDetailRow = {
  id: string;
  notebook_id: string;
  title: string | null;
  excerpt: string;
  tags_json: string;
  is_pinned: number;
  is_archived: number;
  is_deleted: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
  content_json: string;
  content_markdown: string;
  content_text: string;
  source_memo_ids: string;
  merge_source_count: number;
  merged_into_memo_id: string | null;
  content_hash: string;
  shared_table_revision?: number | null;
  content_bytes?: number | null;
};

type SyncMemoPageRef = {
  id: string;
  content_bytes: number | null;
};

type SyncRouteDependencies = {
  clampNumber: (value: number, min: number, max: number) => number;
  mapMemoDetail: (row: SyncMemoDetailRow) => MemoDetail;
};

// Cloudflare D1 accepts at most 100 bound parameters per query. Each detail
// query also binds the workspace id, so keep entity batches comfortably below
// that ceiling. A large import can place 200 distinct entities in one change
// page; querying all of them in one IN clause would make sync return HTTP 500.
const SYNC_DETAIL_ID_BATCH_SIZE = 90;

// A sync page carries whole memo bodies. Two hundred imported standard
// documents — a few of them near 1 MB of ProseMirror JSON — produce a 30 MB+
// response, and the Worker running out of memory while serializing it returns
// HTTP 503 / error 1102. Clients page by count (limit=200) and retry the same
// cursor forever, so the page itself has to shrink: keep a page under this
// content budget and let the client ask for the next cursor instead.
// The budget is deliberately well under the response size that still works.
// Each body is parsed into a ProseMirror document on the way out, and parsing
// multiplies the stored bytes many times over, so a page that merely fits in
// the response would still die while building it.
const SYNC_PAGE_CONTENT_BUDGET_BYTES = 2 * 1024 * 1024;

// Always keep the first row so a cursor can never stand still, even when one
// memo body alone exceeds the budget.
const takeWithinContentBudget = <T>(
  rows: T[],
  sizeOf: (row: T) => number,
  budget = SYNC_PAGE_CONTENT_BUDGET_BYTES,
): T[] => {
  const kept: T[] = [];
  let used = 0;
  for (const row of rows) {
    const size = Math.max(0, Number(sizeOf(row)) || 0);
    if (kept.length > 0 && used + size > budget) break;
    used += size;
    kept.push(row);
  }
  return kept;
};

// A deleted memo can outlive its original notebook: users may move every active
// memo to trash and then delete the now-empty notebook. Local mirrors only cache
// active notebooks, so expose the same destination used by restoreMemosRecord
// instead of returning a dangling notebook id.
const syncMemoNotebookIdSql = `CASE
  WHEN EXISTS (
    SELECT 1 FROM notebooks source_notebook
    WHERE source_notebook.id = m.notebook_id
      AND source_notebook.workspace_id = m.workspace_id
      AND source_notebook.is_deleted = 0
  ) THEN m.notebook_id
  ELSE COALESCE((
    SELECT inbox.id FROM notebooks inbox
    WHERE inbox.workspace_id = m.workspace_id
      AND inbox.is_deleted = 0
      AND ${inboxNotebookIdentitySql("inbox")}
    ORDER BY CASE
      WHEN inbox.id = inbox.workspace_id || '_inbox' THEN 0
      WHEN inbox.id = 'nb_inbox' THEN 1
      ELSE 2
    END
    LIMIT 1
  ), m.notebook_id)
END`;

// Keep active notebook snapshots self-contained even if historical data has an
// active child whose parent was deleted. The server remains authoritative; the
// mirror simply presents that orphan as a root notebook.
const syncNotebookParentIdSql = `CASE
  WHEN n.parent_id IS NULL OR EXISTS (
    SELECT 1 FROM notebooks parent_notebook
    WHERE parent_notebook.id = n.parent_id
      AND parent_notebook.workspace_id = n.workspace_id
      AND parent_notebook.is_deleted = 0
  ) THEN n.parent_id
  ELSE NULL
END`;

const splitSyncDetailIds = (ids: string[]) => {
  const batches: string[][] = [];
  for (let index = 0; index < ids.length; index += SYNC_DETAIL_ID_BATCH_SIZE) {
    batches.push(ids.slice(index, index + SYNC_DETAIL_ID_BATCH_SIZE));
  }
  return batches;
};

// A NULL body column would otherwise make the whole sum NULL, which the budget
// would read as zero and happily ship an oversized page.
const syncMemoContentBytesSql = `COALESCE(length(mc.content_json), 0)
  + COALESCE(length(mc.content_markdown), 0)
  + COALESCE(length(mc.content_text), 0)`;

export const registerSyncRoutes = (
  app: Hono<AppEnv>,
  dependencies: SyncRouteDependencies,
) => {
  // Full-sync protocols assume a complete workspace snapshot; a
  // notebook-restricted token would silently produce a partial one.
  const denyRestricted = async (context: AppContext) => {
    const notebookAccess = await resolveRequestNotebookAccess(context);
    return notebookAccess.restricted
      ? apiError(
          context,
          "notebook_access_denied",
          "This API token is restricted to specific notebooks and cannot sync the whole workspace. Update the token's notebook access in EdgeEver settings.",
          403,
        )
      : null;
  };

  app.get("/api/v1/sync/bootstrap", async (context) => {
    const denied = requireScopes(context, "read:notebooks", "read:memos");
    if (denied) return denied;
    const restricted = await denyRestricted(context);
    if (restricted) return restricted;

    const workspaceId = getWorkspaceId(context);
    const limit = dependencies.clampNumber(Number(context.req.query("limit") ?? 100), 1, 200);
    const afterId = context.req.query("afterId")?.trim() ?? "";
    // Initial metadata is needed once; later pages can use the first snapshot.
    // Keep the historical response for clients that do not opt out.
    const includeMetadata = !afterId || context.req.query("includeMetadata") !== "0";
    const visibility = notebookVisibility(notebookPreferenceUser(context.get("auth")));
    const [notebookRows, memoRows, totalRow, cursorRow] = await Promise.all([
      includeMetadata ? context.env.storage.db.prepare(
        `SELECT n.id, ${visibility.select} ${syncNotebookParentIdSql} AS parent_id, n.name, n.slug, n.icon, n.color, n.text_color, n.color_target, n.is_bold, n.icon_inverted, n.row_inverted, n.sort_order,
                n.created_at, n.updated_at, COUNT(m.id) AS memo_count, MAX(m.updated_at) AS last_memo_updated_at
         FROM notebooks n
         LEFT JOIN memos m ON m.notebook_id = n.id AND m.workspace_id = n.workspace_id AND m.is_deleted = 0
         WHERE n.workspace_id = ? AND n.is_deleted = 0
         GROUP BY n.id, n.parent_id, n.name, n.slug, n.icon, n.color, n.text_color, n.color_target, n.is_bold, n.icon_inverted, n.row_inverted, n.sort_order, n.created_at, n.updated_at
         ORDER BY n.sort_order ASC, n.name ASC`,
      ).bind(...visibility.binds, workspaceId).all<NotebookRow>() : Promise.resolve({ results: [] as NotebookRow[] }),
      // Bootstrap must not pull bodies it is about to discard: selecting the
      // full page first made D1 transfer the whole unbudgeted page (~30 MB in
      // the #1137 repro) into Worker memory before the budget trimmed it.
      // Read ids and sizes only, then hydrate the kept ids below.
      context.env.storage.db.prepare(
        `SELECT m.id AS id, ${syncMemoContentBytesSql} AS content_bytes
         FROM memos m
         INNER JOIN memo_contents_for_read mc ON mc.memo_id = m.id
         WHERE m.workspace_id = ? AND m.id > ?
         ORDER BY m.id ASC
         LIMIT ?`,
      ).bind(workspaceId, afterId, limit + 1).all<SyncMemoPageRef>(),
      includeMetadata ? context.env.storage.db.prepare(
        `SELECT COUNT(*) AS count FROM memos WHERE workspace_id = ?`,
      ).bind(workspaceId).first<{ count: number }>() : Promise.resolve(null),
      context.env.storage.db.prepare(
        `SELECT w.created_at AS sync_identity,
                COALESCE((
                  SELECT MAX(c.id)
                  FROM mobile_sync_changes c
                  WHERE c.workspace_id = w.id
                ), 0) AS cursor
         FROM workspaces w
         WHERE w.id = ?`,
      ).bind(workspaceId).first<{ cursor: number; sync_identity: string }>(),
    ]);
    const requested = memoRows.results.slice(0, limit);
    // Bootstrap ships whole bodies too, so a page that would exceed the
    // Worker's memory headroom is cut short and the client continues from
    // nextAfterId instead of retrying a response that cannot be built.
    const budgeted = takeWithinContentBudget(requested, (row) => row.content_bytes ?? 0);
    const detailRows: SyncMemoDetailRow[] = [];
    for (const batch of splitSyncDetailIds(budgeted.map((row) => row.id))) {
      const placeholders = batch.map(() => "?").join(", ");
      const details = await context.env.storage.db.prepare(
        `SELECT m.id, ${syncMemoNotebookIdSql} AS notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, mc.revision,
                mc.content_json, mc.content_markdown, mc.content_text, mc.content_hash, mc.shared_table_revision,
                m.source_memo_ids, m.merge_source_count, m.merged_into_memo_id, m.row_table_id, m.row_record_id
         FROM memos m
         INNER JOIN memo_contents_for_read mc ON mc.memo_id = m.id
         WHERE m.workspace_id = ? AND m.id IN (${placeholders})`,
      ).bind(workspaceId, ...batch).all<SyncMemoDetailRow>();
      detailRows.push(...details.results);
    }
    // Restore page order: the IN query returns rows in whatever order D1 picks.
    const detailsById = new Map(detailRows.map((row) => [row.id, row]));
    const ordered = budgeted
      .map((row) => detailsById.get(row.id))
      .filter((row): row is SyncMemoDetailRow => row !== undefined);
    const useTableRecords = context.req.query("tableRecords") === "1" || context.req.query("compactTable") === "1";
    const page = useTableRecords
      ? await hydrateSharedMemoRows(context.env.storage.db, workspaceId, ordered, { compact: true })
      : await hydrateSharedMemoRows(context.env.storage.db, workspaceId, ordered, { maxRows: LEGACY_TABLE_HYDRATION_LIMIT });
    return context.json({
      notebooks: notebookRows.results.map(mapNotebook),
      memos: page.map(dependencies.mapMemoDetail),
      snapshotCursor: cursorRow?.cursor ?? 0,
      syncIdentity: cursorRow?.sync_identity,
      ...(includeMetadata ? { totalCount: totalRow?.count ?? page.length } : {}),
      nextAfterId: memoRows.results.length > limit || budgeted.length < requested.length
        ? page.at(-1)?.id ?? null
        : null,
    });
  });

  app.get("/api/v1/sync/changes", async (context) => {
    const denied = requireScopes(context, "read:notebooks", "read:memos");
    if (denied) return denied;
    const restricted = await denyRestricted(context);
    if (restricted) return restricted;

    const workspaceId = getWorkspaceId(context);
    const cursor = dependencies.clampNumber(
      Number(context.req.query("cursor") ?? 0),
      0,
      Number.MAX_SAFE_INTEGER,
    );
    const limit = dependencies.clampNumber(Number(context.req.query("limit") ?? 100), 1, 200);
    const rows = await context.env.storage.db.prepare(
      `WITH workspace_state AS (
         SELECT w.created_at AS sync_identity,
                COALESCE((
                  SELECT MAX(c.id)
                  FROM mobile_sync_changes c
                  WHERE c.workspace_id = w.id
                ), 0) AS server_cursor
         FROM workspaces w
         WHERE w.id = ?
       ), page_changes AS (
         SELECT id, entity_type, entity_id, operation
         FROM mobile_sync_changes
         WHERE workspace_id = ? AND id > ?
         ORDER BY id ASC
         LIMIT ?
       )
       SELECT c.id, c.entity_type, c.entity_id, c.operation,
              s.server_cursor, s.sync_identity
       FROM workspace_state s
       LEFT JOIN page_changes c ON 1 = 1
       ORDER BY c.id ASC`,
    ).bind(workspaceId, workspaceId, cursor, limit + 1).all<MobileSyncChangeRow>();
    const cursorRow = rows.results[0];
    const rawChanges = rows.results.filter((row): row is MobileSyncChangeRow & {
      id: number;
      entity_type: "notebook" | "memo";
      entity_id: string;
      operation: "upsert" | "delete";
    } => row.id !== null && row.entity_type !== null && row.entity_id !== null && row.operation !== null);
    const rawPage = rawChanges.slice(0, limit);
    const latestPageChanges = new Map<string, (typeof rawPage)[number]>();
    for (const change of rawPage) {
      latestPageChanges.set(`${change.entity_type}:${change.entity_id}`, change);
    }
    const compactedPage = Array.from(latestPageChanges.values()).sort((left, right) => left.id - right.id);
    const upsertMemoIds = Array.from(new Set(compactedPage
      .filter((change) => change.entity_type === "memo" && change.operation === "upsert")
      .map((change) => change.entity_id)));
    const contentBytesById = new Map<string, number>();
    for (const batch of splitSyncDetailIds(upsertMemoIds)) {
      const placeholders = batch.map(() => "?").join(", ");
      const sizes = await context.env.storage.db.prepare(
        `SELECT mc.memo_id AS memo_id,
                ${syncMemoContentBytesSql} AS content_bytes
         FROM memo_contents_for_read mc
         WHERE mc.memo_id IN (${placeholders})`,
      ).bind(...batch).all<{ memo_id: string; content_bytes: number | null }>();
      for (const row of sizes.results) {
        contentBytesById.set(row.memo_id, Number(row.content_bytes) || 0);
      }
    }
    // Trim the page before loading bodies so a page that exceeds the Worker's
    // memory headroom never pays for the bodies it cannot ship. Notebooks
    // carry no body and are always kept.
    const page = takeWithinContentBudget(
      compactedPage,
      (change) => (change.entity_type === "memo" ? contentBytesById.get(change.entity_id) ?? 0 : 0),
    );
    const memoIds = Array.from(new Set(page
      .filter((change) => change.entity_type === "memo" && change.operation === "upsert")
      .map((change) => change.entity_id)));
    const notebookIds = Array.from(new Set(page
      .filter((change) => change.entity_type === "notebook" && change.operation === "upsert")
      .map((change) => change.entity_id)));
    const visibility = notebookVisibility(notebookPreferenceUser(context.get("auth")));
    const [memoRowBatches, notebookRowBatches] = await Promise.all([
      Promise.all(splitSyncDetailIds(memoIds).map((batch) => {
        const placeholders = batch.map(() => "?").join(", ");
        return context.env.storage.db.prepare(
          `SELECT m.id, ${syncMemoNotebookIdSql} AS notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                  m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, mc.revision,
                  mc.content_json, mc.content_markdown, mc.content_text, mc.content_hash, mc.shared_table_revision,
                  m.source_memo_ids, m.merge_source_count, m.merged_into_memo_id, m.row_table_id, m.row_record_id
           FROM memos m
           INNER JOIN memo_contents_for_read mc ON mc.memo_id = m.id
           WHERE m.workspace_id = ? AND m.id IN (${placeholders})`,
        ).bind(workspaceId, ...batch).all<SyncMemoDetailRow>();
      })),
      Promise.all(splitSyncDetailIds(notebookIds).map((batch) => {
        const placeholders = batch.map(() => "?").join(", ");
        return context.env.storage.db.prepare(
          `SELECT n.id, ${visibility.select} ${syncNotebookParentIdSql} AS parent_id, n.name, n.slug, n.icon, n.color, n.text_color, n.color_target, n.is_bold, n.icon_inverted, n.row_inverted, n.sort_order,
                  n.created_at, n.updated_at, COUNT(m.id) AS memo_count, MAX(m.updated_at) AS last_memo_updated_at
           FROM notebooks n
           LEFT JOIN memos m ON m.notebook_id = n.id AND m.workspace_id = n.workspace_id AND m.is_deleted = 0
           WHERE n.workspace_id = ? AND n.is_deleted = 0 AND n.id IN (${placeholders})
         GROUP BY n.id, n.parent_id, n.name, n.slug, n.icon, n.color, n.text_color, n.color_target, n.is_bold, n.icon_inverted, n.row_inverted, n.sort_order, n.created_at, n.updated_at`,
        ).bind(...visibility.binds, workspaceId, ...batch).all<NotebookRow>();
      })),
    ]);
    const memoRows = memoRowBatches.flatMap((batch) => batch.results);
    const useTableRecords = context.req.query("tableRecords") === "1" || context.req.query("compactTable") === "1";
    const projected = useTableRecords
      ? await hydrateSharedMemoRows(context.env.storage.db, workspaceId, memoRows, { compact: true })
      : await hydrateSharedMemoRows(context.env.storage.db, workspaceId, memoRows, { maxRows: LEGACY_TABLE_HYDRATION_LIMIT });
    const memosById = new Map(projected.map((row) => [row.id, dependencies.mapMemoDetail(row)]));
    const notebooksById = new Map(notebookRowBatches
      .flatMap((batch) => batch.results)
      .map((row) => [row.id, mapNotebook(row)]));
    const changes = page.map((change) => {
      if (change.entity_type === "memo") {
        const memo = change.operation === "upsert" ? memosById.get(change.entity_id) ?? null : null;
        return {
          cursor: change.id,
          entityType: change.entity_type,
          entityId: change.entity_id,
          operation: memo ? "upsert" as const : "delete" as const,
          notebook: null,
          memo,
          ...(useTableRecords && memo?.sharedTableRevision != null ? { tableRecords: true as const } : {}),
        };
      }
      const notebook = change.operation === "upsert"
        ? notebooksById.get(change.entity_id) ?? null
        : null;
      return {
        cursor: change.id,
        entityType: change.entity_type,
        entityId: change.entity_id,
        operation: notebook ? "upsert" as const : "delete" as const,
        notebook,
        memo: null,
      };
    });

    return context.json({
      changes,
      cursor: page.at(-1)?.id ?? cursor,
      hasMore: rawChanges.length > limit || page.length < compactedPage.length,
      serverCursor: cursorRow?.server_cursor ?? 0,
      syncIdentity: cursorRow?.sync_identity,
    });
  });
};
