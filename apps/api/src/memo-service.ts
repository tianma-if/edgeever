import {
  EMBEDDED_CANVAS_PREVIEW_FILENAME,
  EMBEDDED_CANVAS_SCENE_FILENAME,
  hasPosterDocumentMarker,
  listEmbeddedCanvasResourceIds,
  parsePosterDocument,
  hasWhiteboardDocumentMarker,
  listWhiteboardResourceIds,
  parseWhiteboardDocument,
  HTML_DOCUMENT_MARKER_PREFIX,
  HTML_DOCUMENT_MAX_ROW_BYTES,
  hasHtmlDocumentMarker,
  parseHtmlDocument,
  htmlFallbackMarkdown,
  serializeHtmlDocument,
  WHITEBOARD_PREVIEW_FILENAME,
  WHITEBOARD_SCENE_FILENAME,
  type WhiteboardDocument,
} from "@edgeever/shared";
import {
  createExcerpt,
  DEFAULT_MEMO_TITLE,
  docToMarkdown,
  docToText,
  emptyDoc,
  getImageOnlyDocumentImages,
  markdownToDoc,
  mergeMemoDocs,
  resolveMemoContentDoc,
  resolveMergedMemoTitle,
  isSuspiciousMemoOverwrite,
  SUSPICIOUS_MEMO_OVERWRITE_ERROR,
  SUSPICIOUS_MEMO_OVERWRITE_MESSAGE,
  isMemoEditBindingValid,
  listTableAttachmentResourceIds,
  normalizeTags,
  getTablePageField,
  MemoCreateSchema,
  parseTableDocument,
  validateTableCalculationWrite,
  mergeTableHistory,
  buildTableDocumentMarkdown,
  updateTableCell,
  type TableDocument,
  type TableRecord,
  type TableRowReceipt,
  type MemoDetail,
  type MemoEditSession,
  type MemoSummary,
  type MemoUpdateInput,
  type TiptapDoc,
} from "@edgeever/shared";
import { auditStatement } from "./audit";
import type { AppContext, AuditActor, AuthContext, Bindings } from "./api-context";
import { AppError } from "./app-error";
import { isTableMigrationPausedError } from "./database-errors";
import { clampNumber, createId, isoNow, parseJsonArray } from "./entity-utils";
import { notebookExists, workspaceInboxId } from "./notebook-service";
import { softDeleteMemoStatements } from "./memo-trash-statements";
import { sha256 } from "./hash-utils";
import { getRequiredString } from "./mcp-json-rpc";
import {
  escapeLike,
  mapMemoSummary,
  sharedTableSearch,
  type MemoSummaryRow,
} from "./memo-list-service";
import {
  buildMemoSearchQuery,
  deleteMemoSearchDocumentsStatement,
  upsertMemoSearchDocumentStatement,
} from "./memo-search-index";
import {
  createMemoRevisionStatement as createMemoRevisionStatementService,
  shouldSnapshotMemoRevision as shouldSnapshotMemoRevisionService,
} from "./memo-revision-service";
import { deleteStoredObjects } from "./object-storage";
import { getAuditActor, getWorkspaceId } from "./request-auth";
import {
  assertNotebookAccess,
  memoNotebookAccessSql,
  notebookAccessBinds,
  type NotebookAccess,
} from "./token-notebook-access";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";
import { assertRowPageWrite, rowPageWrites } from "./table-row-pages";
import { SharedTableStore } from "./shared-table-store";
import { TablePropertyHistoryStore } from "./table-property-history";
import { compactSharedMemo, hydrateSharedMemo, hydrateSharedMemoRows, readActiveTableStorage, readSharedMemoMarkdown } from "./table-memo-storage";
import { dropSavedIndexesForMemos } from "./shared-table-index";

// Internal callers can bind a reviewed operation and its receipt to the same
// atomic batch as the existing memo mutation. Never populated from HTTP input.
export type MemoMutationCommit = {
  before: PreparedStatementAdapter[];
  after: (memoId: string) => PreparedStatementAdapter[];
  restoreRevision?: { id: string; revision: number };
  fromRowPage?: boolean;
};


export type MemoDetailRow = MemoSummaryRow & {
  row_table_id?: string | null;
  row_record_id?: string | null;
  content_json: string;
  content_markdown: string;
  content_text: string;
  source_memo_ids: string;
  merge_source_count: number;
  merged_into_memo_id: string | null;
  content_hash: string;
  shared_table_revision?: number | null;
  stored_shared_table_revision?: number | null;
};

type MemoEditSessionRow = {
  id: string;
  memo_id: string;
  actor_type: "user" | "agent";
  actor_id: string | null;
  base_revision: number;
  base_content_hash: string;
  expires_at: string;
};

type WorkspaceIdentityRow = {
  workspace_id: string;
  workspace_name: string;
  is_personal: number;
  user_id: string;
  username: string;
  display_name: string | null;
  role: "owner" | "member";
};

type MemoImportSourceRow = {
  external_id: string;
  memo_id: string;
  source_updated_at: string | null;
};

export const mapMemoDetail = (row: MemoDetailRow): MemoDetail => ({
  ...mapMemoSummary(row),
  ...(row.row_table_id && row.row_record_id ? { rowPage: { tableId: row.row_table_id, recordId: row.row_record_id } } : {}),
  contentJson: parseDoc(row.content_json),
  contentMarkdown: row.content_markdown,
  contentText: row.content_text,
  contentHash: row.content_hash,
  ...(row.shared_table_revision != null ? { sharedTableRevision: row.shared_table_revision } : {}),
  sourceMemoIds: parseJsonArray(row.source_memo_ids),
  mergeSourceCount: row.merge_source_count,
  mergedIntoMemoId: row.merged_into_memo_id,
});

export const getCurrentWorkspaceIdentity = async (db: DatabaseAdapter, auth: AuthContext) => {
  const row = await db.prepare(
    `SELECT w.id AS workspace_id, w.name AS workspace_name, w.is_personal,
            u.id AS user_id, u.username, u.display_name, wm.role
     FROM workspaces w
     INNER JOIN workspace_members wm ON wm.workspace_id = w.id
     INNER JOIN users u ON u.id = wm.user_id
     WHERE w.id = ?
     ORDER BY CASE WHEN u.id = ? THEN 0 ELSE 1 END, wm.created_at ASC
     LIMIT 1`
  ).bind(auth.workspaceId, auth.kind === "user" ? auth.actorId : null).first<WorkspaceIdentityRow>();

  if (!row) {
    throw new AppError("workspace_identity_not_found", "The authenticated workspace has no associated user.", 404);
  }

  return {
    user: {
      id: row.user_id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
    },
    workspace: {
      id: row.workspace_id,
      name: row.workspace_name,
      isPersonal: row.is_personal === 1,
    },
    authorization: {
      kind: auth.kind === "agent" ? "api_token" : "user_session",
      ...(auth.kind === "agent"
        ? {
            tokenName: auth.username,
            scopes: auth.scopes,
            notebookAccess: auth.notebookAccess ?? null,
            notebookAccessLevel: auth.notebookAccessLevel ?? "read",
          }
        : {}),
    },
    dataIsolation: {
      workspaceScoped: true,
      statement:
        "Every notebook and memo returned by this MCP server belongs to this workspace; data from other users is excluded.",
    },
  };
};

const DATE_ONLY_TIME_BOUND = /^\d{4}-\d{2}-\d{2}$/;

export const normalizeSearchTimeBound = (value: string | null | undefined, bound: "after" | "before"): string | null => {
  const raw = value?.trim();
  if (!raw) return null;
  const expanded = DATE_ONLY_TIME_BOUND.test(raw)
    ? bound === "after" ? `${raw}T00:00:00.000Z` : `${raw}T23:59:59.999Z`
    : raw;
  if (Number.isNaN(Date.parse(expanded))) {
    throw new AppError("invalid_params", "Time range must be an ISO 8601 date or date-time.", 400);
  }
  return expanded;
};

export type MemoSearchSummary = MemoSummary & { snippet?: string };

const memoSearchSnippet = (text: string, query: string) => {
  const escapePattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const phraseMatch = new RegExp(escapePattern(query), "iu").exec(text);
  const terms = [...new Set(buildMemoSearchQuery(query).highlightTerms)].slice(0, 12);
  const match = phraseMatch ?? (terms.length
    ? new RegExp(terms.map(escapePattern).join("|"), "iu").exec(text)
    : null);
  if (!match) return undefined;

  // Keep surrogate pairs intact and reserve space for truncation markers.
  let start = Math.max(0, match.index - 80);
  if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start])) start--;
  const prefix = start > 0 ? "…" : "";
  const passage = Array.from(text.slice(start, start + 400)).slice(0, 198).join("");
  const suffix = start + passage.length < text.length ? "…" : "";
  return prefix + passage + suffix;
};

export const searchMemoSummaries = async (
  db: DatabaseAdapter,
  options: {
    workspaceId: string;
    query?: string | null;
    notebookId?: string | null;
    tags?: string[];
    createdAfter?: string | null;
    createdBefore?: string | null;
    updatedAfter?: string | null;
    updatedBefore?: string | null;
    isPinned?: boolean | null;
    hasResources?: boolean | null;
    poster?: boolean | null;
    limit: number;
    notebookAccess?: NotebookAccess;
  }
): Promise<MemoSearchSummary[]> => {
  const q = options.query?.trim();
  const notebookId = options.notebookId?.trim() || null;
  const tags = normalizeTags(options.tags ?? []);
  const limit = clampNumber(options.limit, 1, 100);
  const filters = ["m.workspace_id = ?", "m.is_deleted = 0"];
  const binds: unknown[] = [options.workspaceId];
  const createdAfter = normalizeSearchTimeBound(options.createdAfter, "after");
  const createdBefore = normalizeSearchTimeBound(options.createdBefore, "before");
  const updatedAfter = normalizeSearchTimeBound(options.updatedAfter, "after");
  const updatedBefore = normalizeSearchTimeBound(options.updatedBefore, "before");

  if (notebookId) {
    filters.push("m.notebook_id = ?");
    binds.push(notebookId);
  }

  if (options.notebookAccess?.restricted) {
    filters.push(memoNotebookAccessSql("m.notebook_id", options.notebookAccess, "read"));
    binds.push(...notebookAccessBinds(options.notebookAccess, "read"));
  }

  for (const tag of tags) {
    filters.push("EXISTS (SELECT 1 FROM memo_tags mt WHERE mt.memo_id = m.id AND mt.workspace_id = ? AND mt.name = ?)");
    binds.push(options.workspaceId, tag);
  }

  if (createdAfter) {
    filters.push("m.created_at >= ?");
    binds.push(createdAfter);
  }

  if (createdBefore) {
    filters.push("m.created_at <= ?");
    binds.push(createdBefore);
  }

  if (updatedAfter) {
    filters.push("m.updated_at >= ?");
    binds.push(updatedAfter);
  }

  if (updatedBefore) {
    filters.push("m.updated_at <= ?");
    binds.push(updatedBefore);
  }

  if (options.isPinned !== null && options.isPinned !== undefined) {
    filters.push("m.is_pinned = ?");
    binds.push(options.isPinned ? 1 : 0);
  }

  if (options.hasResources !== null && options.hasResources !== undefined) {
    filters.push(
      options.hasResources
        ? "EXISTS (SELECT 1 FROM resources r WHERE r.memo_id = m.id AND r.is_deleted = 0)"
        : "NOT EXISTS (SELECT 1 FROM resources r WHERE r.memo_id = m.id AND r.is_deleted = 0)"
    );
  }

  if (typeof options.poster === "boolean") {
    filters.push("(instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) = ?");
    binds.push(options.poster ? 1 : 0);
  }

  if (q) {
    const searchQuery = buildMemoSearchQuery(q);
    const likeQuery = `%${escapeLike(q)}%`;
    const tableMatches = sharedTableSearch(q, options.workspaceId);

    const mapSearchResults = (rows: MemoSummaryRow[]) => rows.map((row) => {
      const memo = mapMemoSummary(row);
      const snippet = memoSearchSnippet(row.content_text ?? "", q);
      return snippet ? { ...memo, snippet } : memo;
    });

    if (searchQuery.strict) {
      const coverageJson = searchQuery.coverageTerms.length
        ? JSON.stringify(searchQuery.coverageTerms)
        : null;
      const runFtsSearch = async (ftsExpr: string, includeCoverage: boolean) => {
        const coverageSql = includeCoverage && coverageJson
          ? `(SELECT COUNT(*) FROM json_each(?) qt WHERE instr(lower(coalesce(m.title, '') || ' ' || c.content_text || ' ' || m.tags_json), qt.value) > 0)`
          : "0";
        const coverageBinds = includeCoverage && coverageJson ? [coverageJson] : [];
        return db
          .prepare(
            `WITH raw_matches(memo_id, rank) AS (
               SELECT memo_id, bm25(memos_fts)
               FROM memos_fts
               WHERE memos_fts MATCH ?

               UNION ALL

               SELECT hits.table_id, 100.0 FROM (${tableMatches.sql}) hits

               UNION ALL

               SELECT m.id, 100.0
               FROM memo_search_documents s
               CROSS JOIN memos m ON m.id = s.memo_id
               INNER JOIN memo_contents c ON c.memo_id = m.id
               WHERE s.segmented_version = 0
                 AND (m.title LIKE ? ESCAPE '\\'
                   OR c.content_text LIKE ? ESCAPE '\\'
                   OR m.tags_json LIKE ? ESCAPE '\\')
             ),
             search_matches AS (
               SELECT memo_id, MIN(rank) AS rank
               FROM raw_matches
               GROUP BY memo_id
             )
             SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                    m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, c.revision,
                    c.content_text, (instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) AS is_poster, (instr(c.content_markdown, '<!-- edgeever-whiteboard-v1:') > 0) AS is_whiteboard, (instr(c.content_markdown, '<!-- edgeever-html-v1:') > 0) AS is_html,
                    ${coverageSql} AS coverage
             FROM search_matches s
             CROSS JOIN memos m ON m.id = s.memo_id
             INNER JOIN memo_contents c ON c.memo_id = m.id
             WHERE ${filters.join(" AND ")}
             ORDER BY coverage DESC, s.rank ASC, m.is_pinned DESC, m.updated_at DESC
             LIMIT ?`,
          )
          .bind(ftsExpr, ...tableMatches.bindings, likeQuery, likeQuery, likeQuery, ...coverageBinds, ...binds, limit)
          .all<MemoSummaryRow>();
      };

      const strictRows = await runFtsSearch(searchQuery.strict, false);
      let combined = strictRows.results;
      if (combined.length < limit && searchQuery.relaxed && searchQuery.relaxed !== searchQuery.strict) {
        const relaxedRows = await runFtsSearch(searchQuery.relaxed, true);
        const seen = new Set(combined.map((row) => row.id));
        combined = [
          ...combined,
          ...relaxedRows.results.filter((row) => !seen.has(row.id)),
        ].slice(0, limit);
      }

      return mapSearchResults(combined);
    }

    const fallbackRows = await db
      .prepare(
        `SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, c.revision,
                c.content_text, (instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) AS is_poster, (instr(c.content_markdown, '<!-- edgeever-whiteboard-v1:') > 0) AS is_whiteboard, (instr(c.content_markdown, '<!-- edgeever-html-v1:') > 0) AS is_html
         FROM memos m
         INNER JOIN memo_contents c ON c.memo_id = m.id
         WHERE ${filters.join(" AND ")}
           AND (m.title LIKE ? ESCAPE '\\'
             OR c.content_text LIKE ? ESCAPE '\\'
             OR m.tags_json LIKE ? ESCAPE '\\'
             OR m.id IN (SELECT table_id FROM (${tableMatches.sql})))
         ORDER BY m.is_pinned DESC, m.updated_at DESC
         LIMIT ?`,
      )
      .bind(...binds, likeQuery, likeQuery, likeQuery, ...tableMatches.bindings, limit)
      .all<MemoSummaryRow>();

    return mapSearchResults(fallbackRows.results);
  }

  const rows = await db
    .prepare(
      `SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
              m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, c.revision,
              c.content_text, (instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) AS is_poster, (instr(c.content_markdown, '<!-- edgeever-whiteboard-v1:') > 0) AS is_whiteboard, (instr(c.content_markdown, '<!-- edgeever-html-v1:') > 0) AS is_html
       FROM memos m
       INNER JOIN memo_contents c ON c.memo_id = m.id
       WHERE ${filters.join(" AND ")}
       ORDER BY m.is_pinned DESC, m.updated_at DESC
       LIMIT ?`
    )
    .bind(...binds, limit)
    .all<MemoSummaryRow>();

  return rows.results.map(mapMemoSummary);
};

export const listMemosForMcp = async (
  db: DatabaseAdapter,
  options: { workspaceId: string; notebookId?: string | null; limit: number; offset: number; includeContent: boolean; includeDeleted: boolean; poster?: boolean | null; notebookAccess?: NotebookAccess }
) => {
  const notebookId = options.notebookId?.trim() || null;
  const limit = clampNumber(options.limit, 1, 100);
  const offset = clampNumber(options.offset, 0, 100_000);
  const pageSize = limit + 1;
  const posterFilter = typeof options.poster === "boolean"
    ? `(instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) = ${options.poster ? 1 : 0}`
    : "1 = 1";
  const deletedFilter = options.includeDeleted ? "1 = 1" : "m.is_deleted = 0";
  const accessFilter = options.notebookAccess?.restricted
    ? `AND ${memoNotebookAccessSql("m.notebook_id", options.notebookAccess, "read")}`
    : "";
  const accessBinds = options.notebookAccess?.restricted
    ? notebookAccessBinds(options.notebookAccess, "read")
    : [];

  if (options.includeContent) {
    const rows = await db
      .prepare(
        `SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, c.revision,
                c.content_json, c.content_markdown, c.content_text, c.content_hash, c.shared_table_revision,
                m.source_memo_ids, m.merge_source_count, m.merged_into_memo_id
         FROM memos m
         INNER JOIN memo_contents_for_read c ON c.memo_id = m.id
         WHERE m.workspace_id = ? AND ${deletedFilter} AND ${posterFilter} ${accessFilter}
           AND (? IS NULL OR m.notebook_id = ?)
         ORDER BY m.updated_at DESC, m.id ASC
         LIMIT ? OFFSET ?`
      )
      .bind(options.workspaceId, ...accessBinds, notebookId, notebookId, pageSize, offset)
      .all<MemoDetailRow>();
    const page = (await hydrateSharedMemoRows(db, options.workspaceId, rows.results.slice(0, limit))).map(mapMemoDetail);

    return {
      memos: page,
      limit,
      offset,
      nextOffset: rows.results.length > limit ? offset + limit : null,
      hasMore: rows.results.length > limit,
    };
  }

  const rows = await db
    .prepare(
      `SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
              m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, c.revision,
              c.content_text, (instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) AS is_poster, (instr(c.content_markdown, '<!-- edgeever-whiteboard-v1:') > 0) AS is_whiteboard, (instr(c.content_markdown, '<!-- edgeever-html-v1:') > 0) AS is_html
       FROM memos m
       INNER JOIN memo_contents c ON c.memo_id = m.id
       WHERE m.workspace_id = ? AND ${deletedFilter} AND ${posterFilter} ${accessFilter}
         AND (? IS NULL OR m.notebook_id = ?)
       ORDER BY m.updated_at DESC, m.id ASC
       LIMIT ? OFFSET ?`
    )
    .bind(options.workspaceId, ...accessBinds, notebookId, notebookId, pageSize, offset)
    .all<MemoSummaryRow>();
  const page = rows.results.slice(0, limit).map(mapMemoSummary);

  return {
    memos: page,
    limit,
    offset,
    nextOffset: rows.results.length > limit ? offset + limit : null,
    hasMore: rows.results.length > limit,
  };
};

export const getMemoDetailRow = async (
  db: DatabaseAdapter,
  workspaceId: string,
  id: string,
  includeDeleted = false
): Promise<MemoDetailRow | null> => {
  const row = await db
    .prepare(
      `SELECT m.*, c.revision, c.content_json, c.content_markdown, c.content_text,
              c.content_hash, c.shared_table_revision, c.stored_shared_table_revision
       FROM memos m
       INNER JOIN memo_contents_for_read c ON c.memo_id = m.id
       WHERE m.id = ? AND m.workspace_id = ? AND (? = 1 OR m.is_deleted = 0)`
    )
    .bind(id, workspaceId, includeDeleted ? 1 : 0)
    .first<MemoDetailRow>();
  return row ? hydrateSharedMemo(db, workspaceId, id, row) : null;
};

// Form and structured record tools only need the source, not the editor
// projection. notebookId is included because the table read/write entry points
// authorize via assertMemoAccess, which requires the owning notebook.
export const getTableMemoSource = async (db: DatabaseAdapter, workspaceId: string, memoId: string) => {
  const row = await db.prepare(
    `SELECT m.title, m.tags_json, m.notebook_id AS notebookId, c.content_markdown AS contentMarkdown,
            c.revision, c.shared_table_revision
     FROM memos m INNER JOIN memo_contents_for_read c ON c.memo_id = m.id
     WHERE m.id = ? AND m.workspace_id = ? AND m.is_deleted = 0`,
  ).bind(memoId, workspaceId).first<{
    title: string | null; tags_json: string; notebookId: string; contentMarkdown: string;
    revision: number; shared_table_revision?: number | null;
  }>();
  if (!row || row.shared_table_revision == null) return row;
  return { ...row, contentMarkdown: await readSharedMemoMarkdown(db, workspaceId, memoId, row.shared_table_revision) };
};

export const getSharedMemoWriteState = (db: DatabaseAdapter, workspaceId: string, memoId: string) => db.prepare(
  `SELECT m.id, m.notebook_id, m.title, m.tags_json, c.revision, c.content_hash,
          h.revision AS shared_table_revision, c.shared_table_revision AS memo_shared_revision, h.header_json, h.row_count
   FROM ee_table_activation a JOIN ee_table_heads h ON h.migration_run_id = a.run_id
   JOIN memos m ON m.id = h.table_id AND m.workspace_id = h.workspace_id
   JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = h.workspace_id
   JOIN memo_contents c ON c.memo_id = m.id
   WHERE a.id = 1 AND h.workspace_id = ? AND h.table_id = ? AND m.is_deleted = 0 AND n.is_deleted = 0
     AND (c.shared_table_revision IS NOT NULL OR EXISTS (SELECT 1 FROM ee_table_marked_memos t WHERE t.memo_id = c.memo_id))`,
).bind(workspaceId, memoId).first<{
  id: string; notebook_id: string; title: string | null; tags_json: string; revision: number; content_hash: string;
  shared_table_revision: number; memo_shared_revision: number | null; header_json: string; row_count: number;
}>();

export const readPageRow = async (db: DatabaseAdapter, workspaceId: string, tableId: string, recordId: string) => {
  const current = await getSharedMemoWriteState(db, workspaceId, tableId);
  if (current) {
    let document = JSON.parse(current.header_json) as TableDocument;
    if (document.historyRef !== undefined) document = { ...document, history: await new TablePropertyHistoryStore(db).record(workspaceId, tableId, current.shared_table_revision, recordId, document.historySince ?? 0) };
    const pageField = getTablePageField(document);
    const row = await db.prepare(`SELECT cells_json FROM ee_table_records
      WHERE workspace_id = ? AND table_id = ? AND record_id = ?`)
      .bind(workspaceId, tableId, recordId).first<{ cells_json: string }>();
    if (!row || !pageField) return null;
    const record: TableRecord = { id: recordId, cells: JSON.parse(row.cells_json) };
    return { current, document, pageField, record, notebookId: current.notebook_id, revision: current.revision };
  }
  const memo = await getMemoDetail(db, workspaceId, tableId);
  const document = parseTableDocument(memo?.contentMarkdown);
  const pageField = getTablePageField(document);
  const record = document?.records.find(item => item.id === recordId);
  if (!memo || !document || !pageField || !record) return null;
  return { current: null, document, pageField, record, notebookId: memo.notebookId, revision: memo.revision };
};

export const applySharedMemoRecords = async (
  db: DatabaseAdapter,
  workspaceId: string,
  current: NonNullable<Awaited<ReturnType<typeof getSharedMemoWriteState>>>,
  header: TableDocument,
  changes: { puts: TableRecord[]; deletes: string[]; history?: TableDocument["history"] },
  actor: AuditActor,
  actorLabel: string,
  related?: (receipt: TableRowReceipt) => PreparedStatementAdapter[],
  fromRowPage?: boolean,
): Promise<TableRowReceipt> => {
  const now = isoNow();
  const nextRevision = current.revision + 1;
  const contentHash = await sha256(JSON.stringify([current.content_hash, nextRevision, changes]));
  const receipt = { revision: nextRevision, contentHash, updatedAt: now, tableRevision: current.shared_table_revision + 1 };
  const nextHeader = changes.history ? { ...header, historyRef: current.shared_table_revision + 1, history: undefined } : header;
  const stored = compactSharedMemo(nextHeader);
  const savedRevision = {
    ...current,
    content_json: stored.content_json, content_markdown: stored.content_markdown, content_text: stored.content_text,
  };
  const keepRevision = current.memo_shared_revision == null || await shouldSnapshotMemoRevisionService(db, savedRevision, current.title, current.tags_json, contentHash, now);
  const cas = db.prepare(
    `INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (
       SELECT 1 FROM memo_contents c JOIN memos m ON m.id = c.memo_id
       JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       WHERE m.id = ? AND m.workspace_id = ? AND m.notebook_id = ? AND m.is_deleted = 0 AND n.is_deleted = 0
         AND c.revision = ? AND c.content_hash = ?)`,
  ).bind(current.id, workspaceId, current.notebook_id, current.revision, current.content_hash);
  try {
    await new SharedTableStore(db).apply(workspaceId, current.id, {
      expectedRevision: current.shared_table_revision, ...changes, ...(changes.history ? { header: nextHeader } : {}),
    }, [
      cas,
      ...(keepRevision ? [createMemoRevisionStatementService(db, savedRevision, actorLabel, now)] : []),
      db.prepare(`UPDATE memo_contents SET content_json = ?, content_markdown = ?, content_text = ?,
        content_hash = ?, revision = ?, shared_table_revision = ?, updated_at = ? WHERE memo_id = ?`)
        .bind(stored.content_json, stored.content_markdown, stored.content_text, contentHash,
          nextRevision, current.shared_table_revision + 1, now, current.id),
      db.prepare(`UPDATE memos SET updated_by = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`)
        .bind(actorLabel, now, current.id, workspaceId),
      ...(related?.(receipt) ?? []),
      ...(!fromRowPage ? await rowPageWrites(db, workspaceId, current.id, header, changes.puts, changes.deletes, actor, actorLabel, now) : []),
      upsertMemoSearchDocumentStatement(db, current.id, current.title ?? "", stored.content_text, parseJsonArray(current.tags_json).join(" ")),
      auditStatement(db, actor.actorType, actor.actorId, "memo.update", "memo", current.id, { revision: nextRevision }),
    ]);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const latest = await getSharedMemoWriteState(db, workspaceId, current.id);
    if (!latest || latest.revision !== current.revision || latest.notebook_id !== current.notebook_id) {
      throw new AppError("revision_conflict", "The table changed before the records could be saved", 409);
    }
    throw error;
  }
  return receipt;
};

export const getMemoDetail = async (db: DatabaseAdapter, workspaceId: string, id: string, includeDeleted = false): Promise<MemoDetail | null> => {
  const row = await getMemoDetailRow(db, workspaceId, id, includeDeleted);
  return row ? mapMemoDetail(row) : null;
};

export const createMemoEditSession = async (c: AppContext, memoId: string): Promise<MemoEditSession | null> => {
  const current = await c.env.storage.db.prepare(
    `SELECT mc.revision, mc.content_hash, EXISTS (
       SELECT 1 FROM ee_table_activation a JOIN ee_table_heads h ON h.migration_run_id = a.run_id
       WHERE a.id = 1 AND h.workspace_id = m.workspace_id AND h.table_id = m.id
         AND (mc.shared_table_revision IS NOT NULL OR EXISTS (SELECT 1 FROM ee_table_marked_memos t WHERE t.memo_id = mc.memo_id))
     ) AS shared_table
     FROM memo_contents mc JOIN memos m ON m.id = mc.memo_id
     WHERE m.id = ? AND m.workspace_id = ? AND m.is_deleted = 0`,
  ).bind(memoId, getWorkspaceId(c)).first<{ revision: number; content_hash: string; shared_table: number }>();
  if (!current) return null;

  const actor = getAuditActor(c);
  const now = isoNow();
  const existing = await c.env.storage.db.prepare(
    `SELECT id, memo_id, base_revision, base_content_hash, expires_at
     FROM memo_edit_sessions
     WHERE memo_id = ? AND actor_type = ? AND actor_id IS ?
       AND base_revision = ? AND base_content_hash = ? AND expires_at > ?
     ORDER BY updated_at DESC
     LIMIT 1`,
  ).bind(
    memoId,
    actor.actorType,
    actor.actorId,
    current.revision,
    current.content_hash,
    now,
  ).first<{
    id: string;
    memo_id: string;
    base_revision: number;
    base_content_hash: string;
    expires_at: string;
  }>();

  if (existing) {
    return {
      id: existing.id,
      memoId: existing.memo_id,
      baseRevision: existing.base_revision,
      baseContentHash: existing.base_content_hash,
      expiresAt: existing.expires_at,
      ...(current.shared_table ? { sharedTable: true } : {}),
    };
  }

  const session: MemoEditSession = {
    id: createId("edit"),
    memoId,
    baseRevision: current.revision,
    baseContentHash: current.content_hash,
    ...(current.shared_table ? { sharedTable: true } : {}),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString(),
  };

  await c.env.storage.db.batch([
    c.env.storage.db.prepare(`DELETE FROM memo_edit_sessions WHERE expires_at <= ?`).bind(now),
    c.env.storage.db.prepare(
      `INSERT INTO memo_edit_sessions (
         id, memo_id, actor_type, actor_id, base_revision, base_content_hash,
         expires_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      session.id,
      memoId,
      actor.actorType,
      actor.actorId,
      session.baseRevision,
      session.baseContentHash,
      session.expiresAt,
      now,
      now,
    ),
  ]);

  return session;
};

export const deleteMemosRecord = async (
  env: Bindings,
  workspaceId: string,
  memoIds: string[],
  permanent: boolean,
  actor: { actorType: "user" | "agent"; actorId: string | null }
) => {
  const db = env.storage.db;
  const uniqueMemoIds = Array.from(new Set(memoIds));

  if (uniqueMemoIds.length === 0) {
    return 0;
  }

  const placeholders = uniqueMemoIds.map(() => "?").join(", ");
  const memoIdsJson = JSON.stringify(uniqueMemoIds);
  const expectedDeletedState = permanent ? 1 : 0;
  const rows = await db
    .prepare(
      `SELECT id
       FROM memos
       WHERE workspace_id = ? AND is_deleted = ? AND id IN (SELECT value FROM json_each(?))`
    )
    .bind(workspaceId, expectedDeletedState, memoIdsJson)
    .all<{ id: string }>();

  if (rows.results.length !== uniqueMemoIds.length) {
    throw new AppError(
      "missing_memos",
      permanent ? "One or more memos cannot be permanently deleted." : "One or more memos cannot be deleted.",
      400
    );
  }

  const now = isoNow();
  const statements: PreparedStatementAdapter[] = [];

  if (permanent) {
    const resourceRows = await db
      .prepare(
        `SELECT object_key, storage_config_id
         FROM resources
         WHERE memo_id IN (${placeholders})`
      )
      .bind(...uniqueMemoIds)
      .all<{ object_key: string; storage_config_id: string }>();

    if (resourceRows.results.length > 0) {
      await deleteStoredObjects(env, resourceRows.results);
    }

    statements.push(
      ...await dropSavedIndexesForMemos(db, `m.workspace_id = ? AND m.is_deleted = 1 AND m.id IN (${placeholders})`, [workspaceId, ...uniqueMemoIds]),
      db.prepare(`DELETE FROM resources WHERE memo_id IN (${placeholders})`).bind(...uniqueMemoIds),
      db.prepare(`DELETE FROM memo_revisions WHERE memo_id IN (${placeholders})`).bind(...uniqueMemoIds),
      db.prepare(`DELETE FROM memo_contents WHERE memo_id IN (${placeholders})`).bind(...uniqueMemoIds),
      db.prepare(`DELETE FROM memos WHERE workspace_id = ? AND is_deleted = 1 AND id IN (${placeholders})`).bind(workspaceId, ...uniqueMemoIds)
    );

    for (const memoId of uniqueMemoIds) {
      statements.push(auditStatement(db, actor.actorType, actor.actorId, "memo.delete_permanent", "memo", memoId, {}));
    }
  } else {
    statements.push(...softDeleteMemoStatements(db, workspaceId, now,
      `SELECT id FROM memos WHERE id IN (SELECT value FROM json_each(?)) AND workspace_id = ? AND is_deleted = 0`,
      [memoIdsJson, workspaceId],
    ));

    for (const memoId of uniqueMemoIds) {
      statements.push(auditStatement(db, actor.actorType, actor.actorId, "memo.delete", "memo", memoId, {}));
    }
  }

  await db.batch(statements);
  return uniqueMemoIds.length;
};

export const deleteMemoRecord = async (
  env: Bindings,
  workspaceId: string,
  memoId: string,
  permanent: boolean,
  actor: AuditActor,
) => {
  const current = await getMemoDetailRow(env.storage.db, workspaceId, memoId, permanent);

  if (permanent && (!current || current.is_deleted === 0)) {
    throw new AppError("not_found", "Memo not found in trash", 404);
  }

  // Soft deletion historically treats an unknown/already-deleted memo as an idempotent no-op.
  if (!permanent && !current) return;

  await deleteMemosRecord(env, workspaceId, [memoId], permanent, actor);
};

export const getMemosForBulkAction = async (db: DatabaseAdapter, workspaceId: string, memoIds: string[], deletedState: 0 | 1) => {
  const uniqueMemoIds = Array.from(new Set(memoIds));

  if (uniqueMemoIds.length === 0) {
    return [];
  }

  const placeholders = uniqueMemoIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
              m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, c.revision,
              c.content_text
       FROM memos m
       INNER JOIN memo_contents c ON c.memo_id = m.id
       WHERE m.workspace_id = ? AND m.is_deleted = ?
         AND m.id IN (${placeholders})
       ORDER BY m.updated_at DESC, m.id ASC`
    )
    .bind(workspaceId, deletedState, ...uniqueMemoIds)
    .all<MemoSummaryRow>();

  if (rows.results.length !== uniqueMemoIds.length) {
    throw new AppError("missing_memos", "One or more memos cannot be found for this action in the expected state.", 400);
  }

  return rows.results.map(mapMemoSummary);
};

export const restoreMemosRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoIds: string[],
  actor: { actorType: "user" | "agent"; actorId: string | null }
) => {
  const uniqueMemoIds = Array.from(new Set(memoIds));

  if (uniqueMemoIds.length === 0) {
    return 0;
  }

  const placeholders = uniqueMemoIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT m.id, m.notebook_id, m.title, m.tags_json, c.content_text
       FROM memos m
       INNER JOIN memo_contents c ON c.memo_id = m.id
       WHERE m.workspace_id = ? AND m.is_deleted = 1 AND m.id IN (${placeholders})`
    )
    .bind(workspaceId, ...uniqueMemoIds)
    .all<{ id: string; notebook_id: string; title: string | null; tags_json: string; content_text: string }>();

  if (rows.results.length !== uniqueMemoIds.length) {
    throw new AppError("missing_memos", "One or more memos cannot be restored.", 400);
  }

  const notebookIds = Array.from(new Set(rows.results.map((row) => row.notebook_id)));
  const notebookPlaceholders = notebookIds.map(() => "?").join(", ");
  const notebookRows = await db
    .prepare(`SELECT id FROM notebooks WHERE workspace_id = ? AND is_deleted = 0 AND id IN (${notebookPlaceholders})`)
    .bind(workspaceId, ...notebookIds)
    .all<{ id: string }>();
  const activeNotebookIds = new Set(notebookRows.results.map((row) => row.id));

  const needsInbox = rows.results.some((row) => !activeNotebookIds.has(row.notebook_id));

  const inbox = needsInbox
    ? await db.prepare(
      `SELECT id FROM notebooks
       WHERE workspace_id = ? AND is_deleted = 0
         AND (id = ? OR id = 'nb_inbox' OR slug = 'inbox')
       ORDER BY CASE WHEN id = ? THEN 0 WHEN id = 'nb_inbox' THEN 1 ELSE 2 END
       LIMIT 1`,
    ).bind(workspaceId, workspaceInboxId(workspaceId), workspaceInboxId(workspaceId)).first<{ id: string }>()
    : null;
  if (needsInbox && !inbox) {
    throw new AppError("restore_notebook_missing", "Original notebooks were deleted and the default inbox is unavailable.", 409);
  }

  const now = isoNow();
  const statements: PreparedStatementAdapter[] = [];

  for (const row of rows.results) {
    const restoreNotebookId = activeNotebookIds.has(row.notebook_id) ? row.notebook_id : inbox!.id;
    const tags = parseJsonArray(row.tags_json);

    statements.push(
      db
        .prepare(
          `UPDATE memos
           SET notebook_id = ?, is_deleted = 0, deleted_at = NULL, updated_at = ?
           WHERE id = ? AND workspace_id = ? AND is_deleted = 1`
        )
        .bind(restoreNotebookId, now, row.id, workspaceId),
      db
        .prepare(
          `UPDATE resources
           SET is_deleted = 0, deleted_at = NULL, updated_at = ?
           WHERE memo_id = ? AND is_deleted = 1`
        )
        .bind(now, row.id),
      upsertMemoSearchDocumentStatement(db, row.id, row.title, row.content_text, tags.join(" ")),
      auditStatement(db, actor.actorType, actor.actorId, "memo.restore", "memo", row.id, {
        fromNotebookId: row.notebook_id,
        toNotebookId: restoreNotebookId,
      })
    );
  }

  await db.batch(statements);
  return uniqueMemoIds.length;
};

export const restoreMemoRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
  actor: AuditActor,
): Promise<MemoDetail> => {
  const current = await getMemoDetailRow(db, workspaceId, memoId, true);
  if (!current || current.is_deleted === 0) {
    throw new AppError("not_found", "Memo not found in trash", 404);
  }

  await restoreMemosRecord(db, workspaceId, [memoId], actor);
  const memo = await getMemoDetail(db, workspaceId, memoId);
  if (!memo) throw new AppError("not_found", "Memo not found after restore", 404);
  return memo;
};

export const emptyTrashMemosRecord = async (
  env: Bindings,
  workspaceId: string,
  actor: { actorType: "user" | "agent"; actorId: string | null }
) => {
  const db = env.storage.db;
  const countRow = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM memos
       WHERE workspace_id = ? AND is_deleted = 1`
    )
    .bind(workspaceId).first<{ count: number }>();
  const deleted = countRow?.count ?? 0;

  if (deleted === 0) {
    return 0;
  }

  const resourceRows = await db
    .prepare(
      `SELECT r.object_key, r.storage_config_id
       FROM resources r
       INNER JOIN memos m ON m.id = r.memo_id
       WHERE m.workspace_id = ? AND m.is_deleted = 1`
    )
    .bind(workspaceId).all<{ object_key: string; storage_config_id: string }>();

  if (resourceRows.results.length > 0) {
    await deleteStoredObjects(env, resourceRows.results);
  }

  await db.batch([
    ...await dropSavedIndexesForMemos(db, `m.workspace_id = ? AND m.is_deleted = 1`, [workspaceId]),
    db.prepare(`UPDATE resources SET original_memo_id = NULL WHERE original_memo_id IN (SELECT id FROM memos WHERE workspace_id = ? AND is_deleted = 1)`).bind(workspaceId),
    db.prepare(`DELETE FROM resources WHERE memo_id IN (SELECT id FROM memos WHERE workspace_id = ? AND is_deleted = 1)`).bind(workspaceId),
    db.prepare(`DELETE FROM memo_revisions WHERE memo_id IN (SELECT id FROM memos WHERE workspace_id = ? AND is_deleted = 1)`).bind(workspaceId),
    db.prepare(`DELETE FROM memo_contents WHERE memo_id IN (SELECT id FROM memos WHERE workspace_id = ? AND is_deleted = 1)`).bind(workspaceId),
    db.prepare(`DELETE FROM memos WHERE workspace_id = ? AND is_deleted = 1`).bind(workspaceId),
    auditStatement(db, actor.actorType, actor.actorId, "memo.trash_empty", "trash", "memos", { deleted }),
  ]);

  return deleted;
};

export const moveMemosToNotebook = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoIds: string[],
  notebookId: string,
  actor: { actorType: "user" | "agent"; actorId: string | null },
  actorLabel: string
) => {
  const uniqueMemoIds = Array.from(new Set(memoIds));

  if (uniqueMemoIds.length === 0) {
    return 0;
  }

  const placeholders = uniqueMemoIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT id, notebook_id, tags_json
       FROM memos
       WHERE workspace_id = ? AND is_deleted = 0 AND id IN (${placeholders})`
    )
    .bind(workspaceId, ...uniqueMemoIds)
    .all<{ id: string; notebook_id: string; tags_json: string }>();

  if (rows.results.length !== uniqueMemoIds.length) {
    throw new AppError("missing_memos", "One or more memos cannot be moved.", 400);
  }

  const now = isoNow();
  const statements: PreparedStatementAdapter[] = [
    db
      .prepare(
        `UPDATE memos
         SET notebook_id = ?, updated_by = ?, updated_at = ?
         WHERE workspace_id = ? AND is_deleted = 0 AND id IN (${placeholders})`
      )
      .bind(notebookId, actorLabel, now, workspaceId, ...uniqueMemoIds),
  ];

  for (const row of rows.results) {
    statements.push(
      auditStatement(db, actor.actorType, actor.actorId, "memo.move", "memo", row.id, {
        fromNotebookId: row.notebook_id,
        toNotebookId: notebookId,
        learning: { version: 1, workspaceId, fromNotebookId: row.notebook_id, toNotebookId: notebookId,
          beforeTags: JSON.parse(row.tags_json), afterTags: JSON.parse(row.tags_json) },
      })
    );
  }

  await db.batch(statements);
  return uniqueMemoIds.length;
};

export const moveMemosRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoIds: string[],
  notebookId: string,
  actor: AuditActor,
  actorLabel: string,
) => {
  if (!(await notebookExists(db, workspaceId, notebookId))) {
    throw new AppError("not_found", "Target notebook not found", 404);
  }
  return moveMemosToNotebook(db, workspaceId, memoIds, notebookId, actor, actorLabel);
};

export const mergeMemosRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: { memoIds: string[]; notebookId?: string; title?: string },
  actor: { actorType: "user" | "agent"; actorId: string | null },
  actorLabel: string,
  commit?: MemoMutationCommit,
) => {
  const uniqueMemoIds = Array.from(new Set(input.memoIds));

  if (uniqueMemoIds.length < 2) {
    throw new AppError("bad_request", "At least two memos are required to merge.", 400);
  }

  const placeholders = uniqueMemoIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
              m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, c.revision,
              c.content_json, c.content_markdown, c.content_text, c.content_hash, c.shared_table_revision,
              m.source_memo_ids, m.merge_source_count, m.merged_into_memo_id
       FROM memos m
       INNER JOIN memo_contents_for_read c ON c.memo_id = m.id
       WHERE m.workspace_id = ? AND m.id IN (${placeholders})`
    )
    .bind(workspaceId, ...uniqueMemoIds)
    .all<MemoDetailRow>();

  if (rows.results.length !== uniqueMemoIds.length) {
    throw new AppError("missing_memos", "One or more memos cannot be merged.", 400);
  }

  const activeRows = rows.results.filter((row) => !row.is_deleted);
  if (activeRows.length !== uniqueMemoIds.length) {
    // A desktop outbox retry can arrive after the first merge committed but
    // before the client acknowledged its local placeholder. When every source
    // now points at the same live merge result, return that result instead of
    // treating the retry as a new merge. This makes the operation recoverable
    // after a lost response without ever creating a second server-side memo.
    const mergedTargetIds = new Set(
      rows.results
        .filter((row) => row.is_deleted && row.merged_into_memo_id)
        .map((row) => row.merged_into_memo_id as string),
    );
    if (!commit && activeRows.length === 0 && mergedTargetIds.size === 1) {
      const [mergedTargetId] = mergedTargetIds;
      const completedMerge = await getMemoDetail(db, workspaceId, mergedTargetId);
      const completedSourceIds = new Set(completedMerge?.sourceMemoIds ?? []);
      if (
        completedMerge
        && completedMerge.sourceMemoIds.length === uniqueMemoIds.length
        && uniqueMemoIds.every((memoId) => completedSourceIds.has(memoId))
      ) {
        return completedMerge;
      }
    }
    throw new AppError("missing_memos", "One or more memos cannot be merged.", 400);
  }

  if (activeRows.some((row) => hasHtmlDocumentMarker(row.content_markdown))) {
    throw new AppError(
      "html_merge_unsupported",
      "HTML notes cannot be merged into another note. Keep the original HTML source and duplicate the note instead.",
      409,
    );
  }

  if (input.notebookId && !(await notebookExists(db, workspaceId, input.notebookId))) {
    throw new AppError("not_found", "Target notebook not found", 404);
  }

  const byId = new Map((await hydrateSharedMemoRows(db, workspaceId, activeRows)).map((row) => [row.id, row]));
  const ordered = uniqueMemoIds.map((memoId) => byId.get(memoId)!);
  const notebookId = input.notebookId ?? ordered[0].notebook_id;
  const title = resolveMergedMemoTitle(input.title, ordered);
  const sourceDocs = ordered.map((memo) => {
    const contentJson = parseDoc(memo.content_json);
    const doc = resolveMemoContentDoc(contentJson, memo.content_markdown);
    if (!docToText(doc).trim() && memo.content_text.trim() && !getImageOnlyDocumentImages(doc)) {
      throw new AppError("merge_content_unavailable", "One or more memo bodies could not be recovered safely.", 409);
    }
    return doc;
  });
  const contentJson = mergeMemoDocs(sourceDocs);
  const mergedMarkdown = docToMarkdown(contentJson);
  const contentText = docToText(contentJson);
  const tags = Array.from(new Set(ordered.flatMap((memo) => parseJsonArray(memo.tags_json))));
  const excerpt = createExcerpt(contentText || title);
  const contentHash = await sha256(mergedMarkdown + JSON.stringify(contentJson));
  const newMemoId = createId("memo");
  const now = isoNow();

  await db.batch([
    ...(commit?.before ?? []),
    db
      .prepare(
        `INSERT INTO memos (
          id, workspace_id, notebook_id, title, excerpt, tags_json, source_memo_ids, merge_source_count,
          created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        newMemoId,
        workspaceId,
        notebookId,
        title,
        excerpt,
        JSON.stringify(tags),
        JSON.stringify(uniqueMemoIds),
        uniqueMemoIds.length,
        actorLabel,
        actorLabel,
        now,
        now
      ),
    db
      .prepare(
        `INSERT INTO memo_contents (
          memo_id, content_json, content_markdown, content_text, content_hash, revision, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(newMemoId, JSON.stringify(contentJson), mergedMarkdown, contentText, contentHash, now, now),
    upsertMemoSearchDocumentStatement(db, newMemoId, title, contentText, tags.join(" ")),
    db
      .prepare(
        `UPDATE memos
         SET is_deleted = 1, deleted_at = ?, merged_into_memo_id = ?, merged_at = ?, updated_at = ?
         WHERE workspace_id = ? AND id IN (${placeholders})`
      )
      .bind(now, newMemoId, now, now, workspaceId, ...uniqueMemoIds),
    db.prepare(`DELETE FROM memo_shares WHERE workspace_id = ? AND memo_id IN (${placeholders})`).bind(workspaceId, ...uniqueMemoIds),
    deleteMemoSearchDocumentsStatement(db, uniqueMemoIds),
    db
      .prepare(
        `UPDATE resources
         SET original_memo_id = COALESCE(original_memo_id, memo_id),
             memo_id = ?,
             updated_at = ?
         WHERE memo_id IN (${placeholders})`
      )
      .bind(newMemoId, now, ...uniqueMemoIds),
    auditStatement(db, actor.actorType, actor.actorId, "memo.merge", "memo", newMemoId, {
      sourceMemoIds: uniqueMemoIds,
    }),
    ...(commit?.after(newMemoId) ?? []),
  ]);

  const memo = await getMemoDetail(db, workspaceId, newMemoId);

  if (!memo) {
    throw new AppError("not_found", "Merged memo not found after create.", 404);
  }

  return memo;
};

// The activation guard aborts the entire legacy transaction. Re-plan it once
// against shared storage, retaining the original edit-session preconditions.
const retryAtTableCutover = <Args extends unknown[], T>(write: (...args: Args) => Promise<T>) =>
  async (...args: Args): Promise<T> => {
    try { return await write(...args); }
    catch (error) {
      if (!(error instanceof AppError && error.code === "table_migration_in_progress") && !isTableMigrationPausedError(error)) throw error;
      return write(...args);
    }
  };

const OTHER_SPECIAL_NOTE_MARKER = /<!--\s*edgeever-(diagram|infographic|poster|whiteboard|table)-v1:/;
const utf8Encoder = new TextEncoder();

type HtmlWriteResolution =
  | { isHtml: false }
  | { isHtml: true; contentMarkdown: string; contentJson: TiptapDoc; contentText: string }
  | { error: string; message: string; status: number };

const resolveHtmlWrite = (
  markdown: string,
  options: { allowNewHtml: boolean },
): HtmlWriteResolution => {
  if (!hasHtmlDocumentMarker(markdown)) return { isHtml: false };
  if (OTHER_SPECIAL_NOTE_MARKER.test(markdown)) {
    return {
      error: "conflicting_note_markers",
      message: "A note cannot combine HTML with other special note formats.",
      status: 400,
    };
  }
  if (markdown.split(HTML_DOCUMENT_MARKER_PREFIX).length - 1 > 1) {
    return { error: "invalid_html", message: "Invalid HTML source.", status: 400 };
  }
  const document = parseHtmlDocument(markdown);
  if (!document) {
    return { error: "invalid_html", message: "Invalid HTML source.", status: 400 };
  }
  if (!options.allowNewHtml) {
    return {
      error: "html_update_required",
      message: "Ordinary notes cannot be converted to HTML notes.",
      status: 409,
    };
  }
  let contentMarkdown: string;
  try {
    contentMarkdown = serializeHtmlDocument(document);
  } catch {
    return {
      error: "payload_too_large",
      message: "HTML note exceeds the maximum storage row size.",
      status: 413,
    };
  }
  const contentJson = markdownToDoc(htmlFallbackMarkdown(document));
  const contentJsonText = JSON.stringify(contentJson);
  const contentText = docToText(contentJson);
  const rowBytes =
    utf8Encoder.encode(contentMarkdown).byteLength
    + utf8Encoder.encode(contentJsonText).byteLength
    + utf8Encoder.encode(contentText).byteLength;
  if (rowBytes > HTML_DOCUMENT_MAX_ROW_BYTES) {
    return {
      error: "payload_too_large",
      message: "HTML note exceeds the maximum storage row size.",
      status: 413,
    };
  }
  return { isHtml: true, contentMarkdown, contentJson, contentText };
};

export const createMemoRecord = retryAtTableCutover(async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: { notebookId: string; title?: string; contentJson?: unknown; contentMarkdown?: string; tags?: string[]; createdAt?: string; updatedAt?: string },
  actor: { actorType: "user" | "agent"; actorId: string | null },
  actorLabel: string,
  /** Statements committed in the same batch as the new memo. */
  after?: (memoId: string) => PreparedStatementAdapter[],
): Promise<MemoDetail> => {
  // Reject a missing notebook before the batch. The memo insert is a SELECT
  // from notebooks, so a bad id used to write orphan content and then fail
  // the read-back as a generic 500.
  if (!(await notebookExists(db, workspaceId, input.notebookId))) {
    throw new AppError("not_found", "Notebook not found", 404);
  }
  const tags = normalizeTags(input.tags);
  const rawContentMarkdown = input.contentMarkdown ?? "";
  const htmlWrite = resolveHtmlWrite(rawContentMarkdown, { allowNewHtml: true });
  if ("error" in htmlWrite) {
    throw new AppError(htmlWrite.error, htmlWrite.message, htmlWrite.status);
  }
  const contentMarkdown = htmlWrite.isHtml ? htmlWrite.contentMarkdown : rawContentMarkdown;
  const contentJson = htmlWrite.isHtml
    ? htmlWrite.contentJson
    : input.contentJson && typeof input.contentJson === "object"
      ? input.contentJson as TiptapDoc
      : markdownToDoc(contentMarkdown);
  const contentText = htmlWrite.isHtml ? htmlWrite.contentText : docToText(contentJson);
  const title = normalizeMemoTitle(input.title);
  const excerpt = createExcerpt(contentText);
  const contentHash = await sha256(contentMarkdown + JSON.stringify(contentJson));
  const id = createId("memo");
  const table = parseTableDocument(contentMarkdown);
  if (table) {
    try {
      validateTableCalculationWrite(table);
      if (table.history) {
        const tracked = new Set(table.fields.filter(field => field.trackHistory).map(field => field.id));
        if (table.history.events.some(event => !tracked.has(event.fieldId) || event.actor !== undefined)) {
          throw new Error("Property history contains an untracked field or unverified actor");
        }
      }
    } catch (error) { throw new AppError("invalid_table_calculation", error instanceof Error ? error.message : String(error), 400); }
  }
  const activeTable = table ? await readActiveTableStorage(db, workspaceId, id) : null;
  const stored = table && activeTable ? compactSharedMemo({ ...table, ...(table.history ? { historyRef: 1 } : {}) }) : {
    content_json: JSON.stringify(contentJson), content_markdown: contentMarkdown, content_text: contentText,
  };
  const initialTable = table && activeTable
    ? new SharedTableStore(db).planMemoInitialization(workspaceId, id, table, activeTable.run_id)
    : [];
  const now = isoNow();
  const createdAt = input.createdAt ?? now;
  const updatedAt = input.updatedAt ?? now;

  await db.batch([
    db
      .prepare(
        `INSERT INTO memos (
          id, workspace_id, notebook_id, title, excerpt, tags_json, created_by, updated_by, created_at, updated_at
        ) SELECT ?, ?, id, ?, ?, ?, ?, ?, ?, ? FROM notebooks WHERE id = ? AND workspace_id = ? AND is_deleted = 0`
      )
      .bind(id, workspaceId, title, excerpt, JSON.stringify(tags), actorLabel, actorLabel, createdAt, updatedAt, input.notebookId, workspaceId),
    db
      .prepare(
        `INSERT INTO memo_contents (
          memo_id, content_json, content_markdown, content_text, content_hash, revision, shared_table_revision, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .bind(id, stored.content_json, stored.content_markdown, stored.content_text, contentHash, activeTable ? 1 : null, createdAt, updatedAt),
    ...initialTable,
    upsertMemoSearchDocumentStatement(db, id, title, stored.content_text, tags.join(" ")),
    auditStatement(db, actor.actorType, actor.actorId, "memo.create", "memo", id, {
      notebookId: input.notebookId,
    }),
    ...(after?.(id) ?? []),
  ]);

  const memo = await getMemoDetail(db, workspaceId, id);

  if (!memo) {
    throw new Error("Memo was created but could not be read.");
  }

  return memo;
});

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
     WHERE workspace_id = ? AND source = ? AND external_id = ?`
  ).bind(workspaceId, source, externalId).first<MemoImportSourceRow>();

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
      reason: "already_imported",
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
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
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

export type ReleasedTableResource = {
  id: string;
  objectKey: string;
  storageConfigId: string;
};

export const updateMemoRecord = retryAtTableCutover(async (
  db: DatabaseAdapter,
  workspaceId: string,
  id: string,
  input: MemoUpdateInput,
  actor: { actorType: "user" | "agent"; actorId: string | null },
  actorLabel: string,
  requireEditSession = false,
  commit?: MemoMutationCommit,
): Promise<
  | { memo: MemoDetail; releasedResources?: ReleasedTableResource[]; error?: never; message?: never; status?: never; details?: never }
  | { error: string; message: string; status?: number; details?: Record<string, unknown> }
> => {
  const current = await getMemoDetailRow(db, workspaceId, id);

  if (!current) {
    return { error: "not_found", message: "Memo not found" };
  }

  if (input.expectedRevision !== undefined && input.expectedRevision !== current.revision) {
    return {
      error: "revision_conflict",
      message: "Memo was updated elsewhere. Reload before saving.",
      status: 409,
      details: {
        expectedRevision: input.expectedRevision,
        currentRevision: current.revision,
      },
    };
  }

  const hasDocumentUpdate = input.contentJson !== undefined || input.contentMarkdown !== undefined;
  let editSession: MemoEditSessionRow | null = null;

  if (requireEditSession && hasDocumentUpdate) {
    if (!input.editSessionId || !input.expectedContentHash || input.expectedRevision === undefined) {
      return {
        error: "edit_session_required",
        message: "A bound edit session is required to save note content.",
        status: 428,
      };
    }

    if (input.expectedContentHash !== current.content_hash) {
      return {
        error: "content_conflict",
        message: "Note content changed after this edit session started.",
        status: 409,
      };
    }

    editSession = await db.prepare(
      `SELECT id, memo_id, actor_type, actor_id, base_revision, base_content_hash, expires_at
       FROM memo_edit_sessions
       WHERE id = ? AND memo_id = ? AND actor_type = ? AND actor_id IS ? AND expires_at > ?`,
    )
      .bind(input.editSessionId, id, actor.actorType, actor.actorId, isoNow())
      .first<MemoEditSessionRow>();

    if (
      !editSession ||
      !isMemoEditBindingValid(
        { memoId: id, revision: current.revision, contentHash: current.content_hash },
        {
          id: editSession.id,
          memoId: editSession.memo_id,
          baseRevision: editSession.base_revision,
          baseContentHash: editSession.base_content_hash,
        },
        {
          editSessionId: input.editSessionId,
          memoId: id,
          expectedRevision: input.expectedRevision,
          expectedContentHash: input.expectedContentHash,
        },
      )
    ) {
      return {
        error: "edit_session_conflict",
        message: "The edit session is stale or belongs to another note.",
        status: 409,
      };
    }
  }

  const isPinned = input.isPinned ?? Boolean(current.is_pinned);
  const hasContentUpdate =
    input.notebookId !== undefined ||
    input.title !== undefined ||
    input.contentJson !== undefined ||
    input.contentMarkdown !== undefined ||
    input.tags !== undefined ||
    input.createdAt !== undefined ||
    input.updatedAt !== undefined;
  const now = isoNow();
  const updatedAt = input.updatedAt ?? now;

  if (!hasContentUpdate) {
    if (input.isPinned === undefined || isPinned === Boolean(current.is_pinned)) {
      if (commit) await db.batch([...commit.before, ...commit.after(id)]);
      const memo = await getMemoDetail(db, workspaceId, id);

      if (!memo) {
        return { error: "not_found", message: "Memo not found after update" };
      }

      return { memo };
    }

    await db.batch([
      ...(commit?.before ?? []),
      db
        .prepare(
          `UPDATE memos
           SET is_pinned = ?, updated_by = ?, updated_at = ?, created_at = COALESCE(?, created_at)
           WHERE id = ? AND workspace_id = ? AND is_deleted = 0`
        )
        .bind(isPinned ? 1 : 0, actorLabel, updatedAt, input.createdAt ?? null, id, workspaceId),
      auditStatement(db, actor.actorType, actor.actorId, isPinned ? "memo.pin" : "memo.unpin", "memo", id, {}),
      ...(commit?.after(id) ?? []),
    ]);

    const memo = await getMemoDetail(db, workspaceId, id);

    if (!memo) {
      return { error: "not_found", message: "Memo not found after update" };
    }

    return { memo };
  }

  const currentContentJson = parseDoc(current.content_json);
  let contentMarkdown =
    input.contentMarkdown !== undefined
      ? input.contentMarkdown
      : input.contentJson !== undefined
        ? docToMarkdown(input.contentJson)
        : current.content_markdown;
  const currentIsHtml = hasHtmlDocumentMarker(current.content_markdown);
  let contentJson =
    input.contentJson !== undefined
      ? input.contentJson
      : input.contentMarkdown !== undefined && !hasHtmlDocumentMarker(contentMarkdown)
        ? markdownToDoc(contentMarkdown)
        : currentContentJson;
  let contentText = hasDocumentUpdate ? docToText(contentJson) : current.content_text;
  const currentTitle = normalizeMemoTitle(current.title);
  let title = input.title === undefined ? currentTitle : normalizeMemoTitle(input.title);
  const titleChanged = input.title !== undefined && title !== currentTitle;
  if (hasPosterDocumentMarker(current.content_markdown) && !parsePosterDocument(contentMarkdown)) {
    return { error: "poster_update_required", message: "Poster source must be edited on a supported client.", status: 409 };
  }
  if (hasPosterDocumentMarker(contentMarkdown) && !parsePosterDocument(contentMarkdown)) {
    return { error: "invalid_poster", message: "Invalid poster source.", status: 400 };
  }
  if (hasWhiteboardDocumentMarker(current.content_markdown) && !parseWhiteboardDocument(contentMarkdown)) {
    return { error: "whiteboard_update_required", message: "Whiteboard source must be edited on a supported client.", status: 409 };
  }
  if (hasWhiteboardDocumentMarker(contentMarkdown) && !parseWhiteboardDocument(contentMarkdown)) {
    return { error: "invalid_whiteboard", message: "Invalid whiteboard source.", status: 400 };
  }
  if (hasDocumentUpdate) {
    if (currentIsHtml && !hasHtmlDocumentMarker(contentMarkdown)) {
      return { error: "html_update_required", message: "HTML source must be edited on a supported client or with update_html_note.", status: 409 };
    }
    const htmlWrite = resolveHtmlWrite(contentMarkdown, {
      allowNewHtml: currentIsHtml || Boolean(commit?.restoreRevision),
    });
    if ("error" in htmlWrite) {
      if (currentIsHtml && htmlWrite.error === "invalid_html") {
        return { error: "html_update_required", message: "HTML source must be edited on a supported client or with update_html_note.", status: 409 };
      }
      return htmlWrite;
    }
    if (htmlWrite.isHtml) {
      contentMarkdown = htmlWrite.contentMarkdown;
      contentJson = htmlWrite.contentJson;
      contentText = htmlWrite.contentText;
    }
  } else if (currentIsHtml && !parseHtmlDocument(contentMarkdown)) {
    return { error: "html_update_required", message: "HTML source must be edited on a supported client or with update_html_note.", status: 409 };
  }
  if (
    !input.allowDestructiveOverwrite &&
    isSuspiciousMemoOverwrite(current.title, current.content_text, title, contentText)
  ) {
    return {
      error: SUSPICIOUS_MEMO_OVERWRITE_ERROR,
      message: SUSPICIOUS_MEMO_OVERWRITE_MESSAGE,
    };
  }
  const tags = input.tags === undefined ? parseJsonArray(current.tags_json) : normalizeTags(input.tags);
  const excerpt = createExcerpt(contentText);
  const notebookId = input.notebookId ?? current.notebook_id;
  const currentTable = parseTableDocument(current.content_markdown);
  const nextTable = parseTableDocument(contentMarkdown);
  if (hasDocumentUpdate && nextTable && !commit?.restoreRevision) {
    // Full-document writes must include every previous event or its explicit cleanup marker.
    // Restores use their own revision-bound path. Never let a stale client resurrect cleared history.
    if (currentTable?.history) {
      const conflict = { error: "content_conflict", message: "Table history changed. Reload the table before saving.", status: 409 } as const;
      if (!nextTable.history) return conflict;
      try {
        const merged = mergeTableHistory(currentTable.history, nextTable.history);
        const acceptedIds = new Set(merged.events.map(event => event.id));
        if (acceptedIds.size !== nextTable.history.events.length || merged.deleted.length !== nextTable.history.deleted.length
          || nextTable.history.events.some(event => !acceptedIds.has(event.id))) return conflict;
      } catch {
        return conflict;
      }
    }
    try {
      validateTableCalculationWrite(nextTable, currentTable);
      if (nextTable.history) {
        const knownIds = new Set(currentTable?.history?.events.map(event => event.id));
        const tracked = new Set(nextTable.fields.filter(field => field.trackHistory).map(field => field.id));
        if (nextTable.history.events.some(event => !knownIds.has(event.id) && (!tracked.has(event.fieldId) || event.actor !== undefined))) {
          throw new Error("Property history contains an untracked field or unverified actor");
        }
      }
    }
    catch (error) { return { error: "invalid_table_calculation", message: error instanceof Error ? error.message : String(error), status: 400 }; }
  }
  const page = current.row_table_id && current.row_record_id && titleChanged && !currentTable
    ? await readPageRow(db, workspaceId, current.row_table_id, current.row_record_id) : null;
  let pageEdit: TableDocument | null = null;
  if (page) {
    try {
      pageEdit = updateTableCell({ ...page.document, records: page.current ? [page.record] : page.document.records },
        page.record.id, page.pageField.id, input.title?.trim() ?? "");
      title = normalizeMemoTitle(String(pageEdit.records.find(row => row.id === page.record.id)!.cells[page.pageField.id] ?? ""));
      if (!MemoCreateSchema.shape.title.safeParse(title).success) throw new Error("The row title exceeds the note title limit");
    } catch (error) {
      return { error: "invalid_table_calculation", message: error instanceof Error ? error.message : String(error), status: 400 };
    }
  }
  const currentPageField = getTablePageField(currentTable);
  const preservedPageField = currentPageField ? nextTable?.fields.find((field) => field.id === currentPageField.id) : undefined;
  if (!commit?.restoreRevision && currentPageField && nextTable && !getTablePageField(nextTable)
    && preservedPageField?.type === "text" && preservedPageField.page === undefined) {
    // Older clients omit the flag. An explicit false still switches pages off.
    preservedPageField.page = true;
    contentMarkdown = buildTableDocumentMarkdown(nextTable).markdown;
  }
  if (!commit?.restoreRevision && currentTable && !nextTable) {
    return {
      error: "table_update_required",
      message: "Structured table content must stay a structured table.",
      status: 409,
    };
  }
  if (!commit?.restoreRevision && currentTable && nextTable && nextTable.schemaVersion < currentTable.schemaVersion) {
    return {
      error: "content_conflict",
      message: "This table uses named views. Update your client and reload the table before saving.",
      status: 409,
    };
  }
  const activeTable = hasDocumentUpdate && nextTable ? await readActiveTableStorage(db, workspaceId, id) : null;
  const currentWhiteboard = parseWhiteboardDocument(current.content_markdown);
  const nextWhiteboard = parseWhiteboardDocument(contentMarkdown);
  const contentHash = hasDocumentUpdate ? await sha256(contentMarkdown + JSON.stringify(contentJson)) : current.content_hash;
  const unchanged =
    notebookId === current.notebook_id
    && !titleChanged
    && JSON.stringify(tags) === current.tags_json
    && isPinned === Boolean(current.is_pinned)
    && contentHash === current.content_hash
    && input.createdAt === undefined
    && input.updatedAt === undefined;

  if (unchanged) {
    if (commit) await db.batch([...commit.before, ...commit.after(id)]);
    return { memo: mapMemoDetail(current) };
  }

  const sharedRevision = activeTable
    ? (activeTable.revision ?? 0) + 1
    : nextTable ? current.shared_table_revision ?? null : null;
  const stored = sharedRevision !== null && nextTable ? compactSharedMemo({ ...nextTable, ...(nextTable.history ? { historyRef: sharedRevision, ...(commit?.restoreRevision && activeTable?.revision != null ? { historySince: activeTable.revision } : {}) } : {}) }) : {
    content_json: JSON.stringify(contentJson), content_markdown: contentMarkdown, content_text: contentText,
  };
  const nextRevision = current.revision + 1;
  const migratedRevision = currentTable && current.stored_shared_table_revision == null ? activeTable?.revision : null;
  const historySource = migratedRevision == null ? current : { ...current, shared_table_revision: migratedRevision };
  const revisionStatements = (migratedRevision != null || commit?.restoreRevision ||
    await shouldSnapshotMemoRevisionService(db, current, title, JSON.stringify(tags), contentHash, updatedAt))
    ? [createMemoRevisionStatementService(db, historySource, actorLabel, updatedAt)]
    : [];

  // Shared revisions can still reference a removed attachment after the current row changes.
  const removedAttachmentIds = !activeTable && current.shared_table_revision == null && currentTable && nextTable
    ? [...listTableAttachmentResourceIds(currentTable)].filter((resourceId) => !listTableAttachmentResourceIds(nextTable).has(resourceId))
    : [];
  const releasedResources = removedAttachmentIds.length
    ? await db.prepare(
      `SELECT id, object_key, storage_config_id
       FROM resources
       WHERE memo_id = ? AND is_deleted = 0 AND id IN (${removedAttachmentIds.map(() => "?").join(", ")})`,
    ).bind(id, ...removedAttachmentIds).all<ReleasedTableResource & { object_key: string; storage_config_id: string }>()
    : { results: [] };
  const currentDoc = parseDoc(current.content_json);
  const nextEmbeddedCanvasIds = hasDocumentUpdate && !nextTable && !nextWhiteboard
    ? listEmbeddedCanvasResourceIds(contentJson)
    : [];
  const currentEmbeddedCanvasIds = hasDocumentUpdate && !nextTable && !nextWhiteboard
    ? listEmbeddedCanvasResourceIds(currentDoc)
    : [];
  const releasedWhiteboardRows = hasDocumentUpdate && nextWhiteboard
    ? await collectReleasedWhiteboardResources(
      db,
      id,
      current.updated_at,
      currentWhiteboard,
      nextWhiteboard,
      revisionStatements.length > 0,
    )
    : [];
  const releasedEmbeddedCanvasRows = hasDocumentUpdate && !nextTable && !nextWhiteboard
    && (nextEmbeddedCanvasIds.length > 0 || currentEmbeddedCanvasIds.length > 0)
    ? await collectReleasedEmbeddedCanvasResources(
      db,
      id,
      current.updated_at,
      currentEmbeddedCanvasIds,
      nextEmbeddedCanvasIds,
      revisionStatements.length > 0,
    )
    : [];
  const releasedResourceRows = [
    ...(releasedResources.results ?? []).map((row) => ({
      id: row.id,
      objectKey: row.object_key,
      storageConfigId: row.storage_config_id,
    })),
    ...releasedWhiteboardRows,
    ...releasedEmbeddedCanvasRows,
  ];
  const releaseResourceStatements = releasedResourceRows.map((resource) => db.prepare(
    `UPDATE resources SET is_deleted = 1, deleted_at = ?, updated_at = ? WHERE id = ? AND memo_id = ? AND is_deleted = 0`,
  ).bind(updatedAt, updatedAt, resource.id, id));
  const editSessionStatements = editSession
    ? [
        db.prepare(
          `UPDATE memo_edit_sessions
           SET base_revision = ?, base_content_hash = ?, updated_at = ?
           WHERE id = ? AND memo_id = ? AND base_revision = ? AND base_content_hash = ?`,
        ).bind(nextRevision, contentHash, updatedAt, editSession.id, id, current.revision, current.content_hash),
      ]
    : requireEditSession
      ? [
          db.prepare(
            `UPDATE memo_edit_sessions
             SET base_revision = ?, base_content_hash = ?, updated_at = ?
             WHERE memo_id = ? AND actor_type = ? AND actor_id IS ?
               AND base_revision = ? AND base_content_hash = ? AND expires_at > ?`,
          ).bind(
            nextRevision,
            contentHash,
            updatedAt,
            id,
            actor.actorType,
            actor.actorId,
            current.revision,
            current.content_hash,
            updatedAt,
          ),
        ]
      : [];

  const statements = [
    ...(commit?.before ?? []),
    ...revisionStatements,
    ...releaseResourceStatements,
    db
      .prepare(
        `UPDATE memos
         SET notebook_id = ?, title = ?, excerpt = ?, tags_json = ?, is_pinned = ?, updated_by = ?, updated_at = ?, created_at = COALESCE(?, created_at)
         WHERE id = ? AND workspace_id = ? AND is_deleted = 0
           AND EXISTS (SELECT 1 FROM notebooks n WHERE n.id = ? AND n.workspace_id = ? AND n.is_deleted = 0)`
      )
      .bind(notebookId, title, excerpt, JSON.stringify(tags), isPinned ? 1 : 0, actorLabel, updatedAt, input.createdAt ?? null, id, workspaceId, notebookId, workspaceId),
    db
      .prepare(
        `UPDATE memo_contents
         SET content_json = ?, content_markdown = ?, content_text = ?, content_hash = ?,
             revision = ?, shared_table_revision = ?, updated_at = ?, created_at = COALESCE(?, created_at)
         WHERE memo_id = ?`
      )
      .bind(stored.content_json, stored.content_markdown, stored.content_text, contentHash, nextRevision, sharedRevision, updatedAt, input.createdAt ?? null, id),
    upsertMemoSearchDocumentStatement(db, id, title, stored.content_text, tags.join(" ")),
    ...editSessionStatements,
    auditStatement(db, actor.actorType, actor.actorId, commit?.restoreRevision ? "memo.revision_restore" : "memo.update", "memo", id, {
      ...(commit?.restoreRevision ? { revisionId: commit.restoreRevision.id, restoredRevision: commit.restoreRevision.revision } : {}),
      revision: nextRevision,
      learning: { version: 1, workspaceId, fromNotebookId: current.notebook_id, toNotebookId: notebookId,
        beforeTags: JSON.parse(current.tags_json), afterTags: tags },
    }),
    ...(commit?.after(id) ?? []),
  ];
  if (currentTable && !commit?.fromRowPage) {
    const remaining = new Set(nextTable?.records.map(row => row.id));
    const deleted = currentTable.records.filter(row => !remaining.has(row.id)).map(row => row.id);
    const effectiveTable = nextTable ?? currentTable;
    const effectivePageField = getTablePageField(effectiveTable);
    const switchedPageField = !commit?.restoreRevision && Boolean(effectivePageField) && currentPageField?.id !== effectivePageField?.id;
    let syncedRows = nextTable?.records ?? [];
    if (switchedPageField) {
      syncedRows = [];
    } else if (!commit?.restoreRevision && effectivePageField && nextTable) {
      const previousCells = new Map(currentTable.records.map((row) => [row.id, row.cells[effectivePageField.id]]));
      syncedRows = nextTable.records.filter((row) => previousCells.get(row.id) !== row.cells[effectivePageField.id]);
    }
    statements.push(...await rowPageWrites(db, workspaceId, id, effectiveTable,
      syncedRows, deleted, actor, actorLabel, updatedAt));
  }
  // Recheck inside the atomic batch in case another edit landed after the initial read.
  const guardRevision = currentIsHtml || !!current.row_table_id || sharedRevision !== null
    || current.shared_table_revision != null || !!currentTable || !!nextTable;
  if (guardRevision) {
    statements.unshift(db.prepare(
      `INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (
        SELECT 1 FROM memos m JOIN memo_contents c ON c.memo_id = m.id
        JOIN notebooks n ON n.id = ? AND n.workspace_id = m.workspace_id AND n.is_deleted = 0
        WHERE m.id = ? AND m.workspace_id = ? AND m.is_deleted = 0 AND c.revision = ? AND c.content_hash = ?)`,
    ).bind(notebookId, id, workspaceId, current.revision, current.content_hash));
  }
  try {
    if (page && current.row_table_id) {
      await assertRowPageWrite(db, workspaceId, actor, new Set([page.notebookId]));
      if (page.current) {
        const record = pageEdit!.records.find(row => row.id === page.record.id)!;
        const knownEvents = new Set(page.document.history?.events.map(event => event.id));
        const knownDeleted = new Set(page.document.history?.deleted);
        const historyDelta = pageEdit!.history ? {
          events: pageEdit!.history.events.filter(event => !knownEvents.has(event.id)),
          deleted: pageEdit!.history.deleted.filter(eventId => !knownDeleted.has(eventId)),
        } : undefined;
        const hasHistoryDelta = !!historyDelta && (historyDelta.events.length > 0 || historyDelta.deleted.length > 0);
        await applySharedMemoRecords(db, workspaceId, page.current, page.document, { puts: [record], deletes: [], ...(hasHistoryDelta ? { history: historyDelta } : {}) },
          actor, actorLabel, () => statements, true);
      } else {
        const next = pageEdit!;
        const { markdown, fallback } = buildTableDocumentMarkdown(next);
        const saved = await updateMemoRecord(db, workspaceId, current.row_table_id, {
          expectedRevision: page.revision, contentMarkdown: markdown, contentJson: markdownToDoc(fallback),
        }, actor, actorLabel, false, { before: statements, after: () => [], fromRowPage: true });
        if ("error" in saved) return saved;
      }
    } else if (activeTable && nextTable && activeTable.revision !== null) {
      await new SharedTableStore(db).saveMemoDocument(workspaceId, id, activeTable.revision, currentTable, nextTable, statements, Boolean(commit?.restoreRevision));
    } else {
      const initialization = activeTable && nextTable
        ? new SharedTableStore(db).planMemoInitialization(workspaceId, id, nextTable, activeTable.run_id)
        : [];
      await db.batch([...statements, ...initialization]);
    }
  } catch (error) {
    if (error instanceof AppError && error.code === "revision_conflict") {
      return { error: error.code, message: error.message, status: error.status };
    }
    if (guardRevision) {
      const latest = await db.prepare(`SELECT revision FROM memo_contents WHERE memo_id = ?`).bind(id).first<number>("revision");
      if (latest !== current.revision) return { error: "revision_conflict", message: "Memo was updated elsewhere. Reload before saving.", status: 409 };
    }
    // The backfill can publish revision 1 after this save planned to insert it.
    // Re-plan against that revision with the original memo preconditions.
    if (activeTable?.revision === null && (await readActiveTableStorage(db, workspaceId, id))?.revision != null)
      throw new AppError("table_migration_in_progress", "Shared records became active during this save", 409);
    throw error;
  }

  if (sharedRevision !== null) {
    return { memo: mapMemoDetail({
      ...current,
      title, notebook_id: notebookId, tags_json: JSON.stringify(tags), excerpt, is_pinned: Number(isPinned),
      content_text: contentText, content_json: JSON.stringify(contentJson), content_markdown: contentMarkdown,
      content_hash: contentHash, revision: nextRevision, shared_table_revision: sharedRevision,
      updated_at: updatedAt, created_at: input.createdAt ?? current.created_at,
    }), releasedResources: releasedResourceRows };
  }
  const memo = await getMemoDetail(db, workspaceId, id);

  if (!memo) {
    return { error: "not_found", message: "Memo not found after update" };
  }

  return { memo, releasedResources: releasedResourceRows };
});

const parseDoc = (json: string): TiptapDoc => {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? (value as TiptapDoc) : emptyDoc();
  } catch {
    return emptyDoc();
  }
};

const normalizeMemoTitle = (value: string | null | undefined) => {
  const title = value?.trim();
  return title || DEFAULT_MEMO_TITLE;
};

/**
 * Releases unreferenced internal snapshot resources (standalone whiteboard or
 * embedded canvas snapshots) while keeping active resources, retained
 * `memo_revisions` snapshots, and concurrent uploads started after the latest
 * known boundary.
 */
const collectReleasedSnapshotResources = async (
  db: DatabaseAdapter,
  memoId: string,
  currentUpdatedAt: string,
  filenames: readonly [string, string],
  currentIdsList: readonly string[],
  nextIdsList: readonly string[],
  keepsCurrentRevision: boolean,
  extractRevisionIds: (revision: { content_json: string; content_markdown: string }) => readonly string[],
): Promise<ReleasedTableResource[]> => {
  const [{ results: candidates }, { results: revisions }] = await Promise.all([
    db.prepare(
      `SELECT id, object_key, storage_config_id, created_at
       FROM resources
       WHERE memo_id = ? AND is_deleted = 0 AND filename IN (?, ?)`,
    ).bind(memoId, filenames[0], filenames[1])
      .all<ReleasedTableResource & { object_key: string; storage_config_id: string; created_at: string }>(),
    db.prepare(
      `SELECT content_json, content_markdown
       FROM memo_revisions
       WHERE memo_id = ?`,
    ).bind(memoId).all<{ content_json: string; content_markdown: string }>(),
  ]);
  if (!candidates.length) return [];

  const protectedIds = new Set<string>(nextIdsList);
  const currentIds = new Set<string>(currentIdsList);
  if (keepsCurrentRevision) {
    for (const resourceId of currentIds) protectedIds.add(resourceId);
  }
  for (const revision of revisions) {
    for (const resourceId of extractRevisionIds(revision)) {
      protectedIds.add(resourceId);
    }
  }

  let releaseCutoff = currentUpdatedAt;
  for (const row of candidates) {
    if (protectedIds.has(row.id) && row.created_at > releaseCutoff) {
      releaseCutoff = row.created_at;
    }
  }

  return candidates
    .filter((row) => !protectedIds.has(row.id) && (row.created_at <= releaseCutoff || currentIds.has(row.id)))
    .map((row) => ({ id: row.id, objectKey: row.object_key, storageConfigId: row.storage_config_id }));
};

const collectReleasedWhiteboardResources = (
  db: DatabaseAdapter,
  memoId: string,
  currentUpdatedAt: string,
  currentWhiteboard: WhiteboardDocument | null,
  nextWhiteboard: WhiteboardDocument,
  keepsCurrentRevision: boolean,
) =>
  collectReleasedSnapshotResources(
    db,
    memoId,
    currentUpdatedAt,
    [WHITEBOARD_SCENE_FILENAME, WHITEBOARD_PREVIEW_FILENAME],
    listWhiteboardResourceIds(currentWhiteboard),
    listWhiteboardResourceIds(nextWhiteboard),
    keepsCurrentRevision,
    (revision) => listWhiteboardResourceIds(parseWhiteboardDocument(revision.content_markdown)),
  );

const collectReleasedEmbeddedCanvasResources = (
  db: DatabaseAdapter,
  memoId: string,
  currentUpdatedAt: string,
  currentIds: readonly string[],
  nextIds: readonly string[],
  keepsCurrentRevision: boolean,
) =>
  collectReleasedSnapshotResources(
    db,
    memoId,
    currentUpdatedAt,
    [EMBEDDED_CANVAS_SCENE_FILENAME, EMBEDDED_CANVAS_PREVIEW_FILENAME],
    currentIds,
    nextIds,
    keepsCurrentRevision,
    (revision) => listEmbeddedCanvasResourceIds(parseDoc(revision.content_json)),
  );
