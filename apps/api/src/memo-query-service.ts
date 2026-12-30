import {
  DEFAULT_MEMO_TITLE,
  emptyDoc,
  getTablePageField,
  normalizeTags,
  parseTableDocument,
  type MemoDetail,
  type MemoSummary,
  type TableDocument,
  type TableRecord,
  type TiptapDoc,
} from "@edgeever/shared";
import type { AuthContext } from "./api-context";
import { AppError } from "./app-error";
import { clampNumber, parseJsonArray } from "./entity-utils";
import {
  escapeLike,
  mapMemoSummary,
  sharedTableSearch,
  type MemoSummaryRow,
} from "./memo-list-service";
import { buildMemoSearchQuery } from "./memo-search-index";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";
import { hydrateSharedMemo, hydrateSharedMemoRows, readSharedMemoMarkdown } from "./table-memo-storage";
import { TablePropertyHistoryStore } from "./table-property-history";
import {
  memoNotebookAccessSql,
  notebookAccessBinds,
  type NotebookAccess,
} from "./token-notebook-access";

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
  table_record_count?: number;
  table_truncated?: boolean;
};

export type ReleasedTableResource = {
  id: string;
  objectKey: string;
  storageConfigId: string;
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

export const parseDoc = (json: string): TiptapDoc => {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? (value as TiptapDoc) : emptyDoc();
  } catch {
    return emptyDoc();
  }
};

export const normalizeMemoTitle = (value: string | null | undefined) => {
  const title = value?.trim();
  return title || DEFAULT_MEMO_TITLE;
};

export const mapMemoDetail = (row: MemoDetailRow): MemoDetail => ({
  ...mapMemoSummary(row),
  ...(row.row_table_id && row.row_record_id ? { rowPage: { tableId: row.row_table_id, recordId: row.row_record_id } } : {}),
  contentJson: parseDoc(row.content_json),
  contentMarkdown: row.content_markdown,
  contentText: row.content_text,
  contentHash: row.content_hash,
  ...(row.shared_table_revision != null ? { sharedTableRevision: row.shared_table_revision } : {}),
  ...(row.table_record_count !== undefined ? { tableRecordCount: row.table_record_count } : {}),
  ...(row.table_truncated ? { tableTruncated: true } : {}),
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
     LIMIT 1`,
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
  },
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
        : "NOT EXISTS (SELECT 1 FROM resources r WHERE r.memo_id = m.id AND r.is_deleted = 0)",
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
                    c.content_text, (instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) AS is_poster, (instr(c.content_markdown, '<!-- edgeever-whiteboard-v1:') > 0) AS is_whiteboard,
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
                c.content_text, (instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) AS is_poster, (instr(c.content_markdown, '<!-- edgeever-whiteboard-v1:') > 0) AS is_whiteboard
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
              c.content_text, (instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) AS is_poster, (instr(c.content_markdown, '<!-- edgeever-whiteboard-v1:') > 0) AS is_whiteboard
       FROM memos m
       INNER JOIN memo_contents c ON c.memo_id = m.id
       WHERE ${filters.join(" AND ")}
       ORDER BY m.is_pinned DESC, m.updated_at DESC
       LIMIT ?`,
    )
    .bind(...binds, limit)
    .all<MemoSummaryRow>();

  return rows.results.map(mapMemoSummary);
};

export const listMemosForMcp = async (
  db: DatabaseAdapter,
  options: { workspaceId: string; notebookId?: string | null; limit: number; offset: number; includeContent: boolean; includeDeleted: boolean; poster?: boolean | null; notebookAccess?: NotebookAccess },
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
         LIMIT ? OFFSET ?`,
      )
      .bind(options.workspaceId, ...accessBinds, notebookId, notebookId, pageSize, offset)
      .all<MemoDetailRow>();
    const page = (await hydrateSharedMemoRows(
      db,
      options.workspaceId,
      rows.results.slice(0, limit),
      { compact: true },
    )).map(mapMemoDetail);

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
              c.content_text, (instr(c.content_markdown, '<!-- edgeever-poster-v1:') > 0) AS is_poster, (instr(c.content_markdown, '<!-- edgeever-whiteboard-v1:') > 0) AS is_whiteboard
       FROM memos m
       INNER JOIN memo_contents c ON c.memo_id = m.id
       WHERE m.workspace_id = ? AND ${deletedFilter} AND ${posterFilter} ${accessFilter}
         AND (? IS NULL OR m.notebook_id = ?)
       ORDER BY m.updated_at DESC, m.id ASC
       LIMIT ? OFFSET ?`,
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
  includeDeleted = false,
  options?: { compactTable?: boolean; maxTableRows?: number },
): Promise<MemoDetailRow | null> => {
  const row = await db
    .prepare(
      `SELECT m.*, c.revision, c.content_json, c.content_markdown, c.content_text,
              c.content_hash, c.shared_table_revision, c.stored_shared_table_revision
       FROM memos m
       INNER JOIN memo_contents_for_read c ON c.memo_id = m.id
       WHERE m.id = ? AND m.workspace_id = ? AND (? = 1 OR m.is_deleted = 0)`,
    )
    .bind(id, workspaceId, includeDeleted ? 1 : 0)
    .first<MemoDetailRow>();
  if (!row) return null;
  return options?.compactTable || options?.maxTableRows !== undefined
    ? hydrateSharedMemo(db, workspaceId, id, row, {
        compact: options?.compactTable,
        maxRows: options?.maxTableRows,
      })
    : hydrateSharedMemo(db, workspaceId, id, row);
};

export const getMemoDetail = async (
  db: DatabaseAdapter,
  workspaceId: string,
  id: string,
  includeDeleted = false,
  options?: { compactTable?: boolean; maxTableRows?: number },
): Promise<MemoDetail | null> => {
  const row = await getMemoDetailRow(db, workspaceId, id, includeDeleted, options);
  return row ? mapMemoDetail(row) : null;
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
          h.revision AS shared_table_revision, c.shared_table_revision AS memo_shared_revision, h.header_json, h.row_count, h.max_position
   FROM ee_table_activation a JOIN ee_table_heads h ON h.migration_run_id = a.run_id
   JOIN memos m ON m.id = h.table_id AND m.workspace_id = h.workspace_id
   JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = h.workspace_id
   JOIN memo_contents c ON c.memo_id = m.id
   WHERE a.id = 1 AND h.workspace_id = ? AND h.table_id = ? AND m.is_deleted = 0 AND n.is_deleted = 0
     AND (c.shared_table_revision IS NOT NULL OR EXISTS (SELECT 1 FROM ee_table_marked_memos t WHERE t.memo_id = c.memo_id))`,
).bind(workspaceId, memoId).first<{
  id: string; notebook_id: string; title: string | null; tags_json: string; revision: number; content_hash: string;
  shared_table_revision: number; memo_shared_revision: number | null; header_json: string; row_count: number; max_position: number;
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

export const getMemosForBulkAction = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoIds: string[],
  deletedState: 0 | 1,
) => {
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
       ORDER BY m.updated_at DESC, m.id ASC`,
    )
    .bind(workspaceId, deletedState, ...uniqueMemoIds)
    .all<MemoSummaryRow>();

  if (rows.results.length !== uniqueMemoIds.length) {
    throw new AppError("missing_memos", "One or more memos cannot be found for this action in the expected state.", 400);
  }

  return rows.results.map(mapMemoSummary);
};
