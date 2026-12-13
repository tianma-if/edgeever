import {
  createExcerpt,
  DEFAULT_MEMO_TITLE,
  docToText,
  markdownToDoc,
  getDiagramSummary,
  getInfographicSummary,
  getPosterSummary,
  getWhiteboardSummary,
  getTableSummary,
  resolveMemoListScope,
  type MemoSummary,
} from "@edgeever/shared";
import { clampNumber, parseJsonArray } from "./entity-utils";
import { buildMemoSearchQuery } from "./memo-search-index";
import { allNotesHiddenIdsSql } from "./notebook-service";
import {
  memoNotebookAccessSql,
  notebookAccessBinds,
  type NotebookAccess,
} from "./token-notebook-access";
import type { DatabaseAdapter } from "./storage-contract";

export type MemoSummaryRow = {
  id: string;
  notebook_id: string;
  title: string | null;
  excerpt: string;
  sort_key?: string;
  content_text?: string | null;
  is_poster?: number;
  is_whiteboard?: number;
  shared_table_count?: number | null;
  content_markdown?: string | null;
  tags_json: string;
  connector_providers_json?: string | null;
  is_pinned: number;
  is_archived: number;
  is_deleted: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
};

type MemoListSortMode = "updated-desc" | "updated-asc" | "created-desc" | "created-asc" | "title-asc" | "title-desc";
type MemoListFilterMode = "all" | "tagged" | "untagged" | "pinned";

type MemoListCursor = {
  sort: MemoListSortMode;
  id: string;
  pinned?: number;
  updatedAt?: string;
  createdAt?: string;
  deletedAt?: string | null;
  title?: string;
  titleKey?: string;
  relaxed?: boolean;
};

export type ListMemosInput = {
  workspaceId: string;
  scope?: string;
  userId?: string;
  includeTotal?: boolean;
  notebookId?: string;
  includeNotebookDescendants?: boolean;
  query?: string;
  tag?: string;
  includeTrash?: boolean;
  sort?: string;
  filter?: string;
  limit?: number;
  cursor?: string;
  notebookAccess?: NotebookAccess;
};

export type ListMemosResult = {
  memos: MemoSummary[];
  totalCount?: number;
  nextCursor: string | null;
};

const DEFAULT_MEMO_LIST_LIMIT = 100;
const MAX_MEMO_LIST_LIMIT = 200;

const memoTableSummary = (row: MemoSummaryRow) => {
  const summary = getTableSummary(row.content_markdown);
  if (summary.tablePreview && row.shared_table_count != null) {
    summary.tablePreview.recordCount = row.shared_table_count;
  }
  return summary;
};

const parseConnectorProviders = (raw: string | null | undefined): string[] =>
  parseJsonArray(raw ?? "[]").filter((item): item is string => typeof item === "string" && item.trim().length > 0);

const CONNECTOR_PROVIDERS_SELECT_SQL = `(SELECT json_group_array(DISTINCT c.provider_id)
  FROM connector_memo_links l
  INNER JOIN connectors c ON c.id = l.connector_id AND c.workspace_id = l.workspace_id
  WHERE l.workspace_id = m.workspace_id AND l.memo_id = m.id) AS connector_providers_json`;

export const mapMemoSummary = (row: MemoSummaryRow): MemoSummary => {
  const connectorProviders = parseConnectorProviders(row.connector_providers_json);
  return {
    id: row.id,
    notebookId: row.notebook_id,
    title: row.title,
    excerpt:
      row.excerpt ||
      createExcerpt(row.content_text ?? "") ||
      createExcerpt(docToText(markdownToDoc(row.content_markdown ?? ""))),
    ...getDiagramSummary(row.content_markdown),
    ...getInfographicSummary(row.content_markdown),
    ...getPosterSummary(row.content_markdown),
    ...(row.is_poster !== undefined ? { poster: Boolean(row.is_poster) } : {}),
    ...getWhiteboardSummary(row.content_markdown),
    ...(row.is_whiteboard !== undefined ? { whiteboard: Boolean(row.is_whiteboard) } : {}),
    ...memoTableSummary(row),
    tags: parseJsonArray(row.tags_json),
    ...(connectorProviders.length > 0 ? { connectorProviders } : {}),
    isPinned: Boolean(row.is_pinned),
    isArchived: Boolean(row.is_archived),
    isDeleted: Boolean(row.is_deleted),
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
};

const normalizeMemoListSort = (value: string | undefined): MemoListSortMode =>
  value === "updated-asc" ||
  value === "created-desc" ||
  value === "created-asc" ||
  value === "title-asc" ||
  value === "title-desc"
    ? value
    : "updated-desc";

const isTitleSort = (sort: MemoListSortMode): sort is "title-asc" | "title-desc" =>
  sort === "title-asc" || sort === "title-desc";

const normalizeMemoListFilter = (value: string | undefined): MemoListFilterMode =>
  value === "tagged" || value === "untagged" || value === "pinned" ? value : "all";


const encodeMemoListCursor = (
  memo: MemoSummaryRow,
  sort: MemoListSortMode,
  includeTrash: boolean,
  relaxed = false,
) => {
  const cursor: MemoListCursor = { sort, id: memo.id };
  if (includeTrash) cursor.deletedAt = memo.deleted_at;
  else cursor.pinned = memo.is_pinned;

  if (sort === "created-desc" || sort === "created-asc") cursor.createdAt = memo.created_at;
  else if (isTitleSort(sort)) {
    if (memo.sort_key !== undefined) cursor.titleKey = memo.sort_key;
    else cursor.title = (memo.title || DEFAULT_MEMO_TITLE).replace(/[A-Z]/g, letter => letter.toLowerCase());
    cursor.updatedAt = memo.updated_at;
  } else cursor.updatedAt = memo.updated_at;
  if (relaxed) cursor.relaxed = true;

  const bytes = new TextEncoder().encode(JSON.stringify(cursor));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const decodeMemoListCursor = (
  value: string | undefined,
  sort: MemoListSortMode,
): MemoListCursor | null => {
  if (!value) return null;

  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    const cursor = JSON.parse(new TextDecoder().decode(bytes)) as Partial<MemoListCursor>;
    return cursor.sort === sort && typeof cursor.id === "string"
      ? cursor as MemoListCursor
      : null;
  } catch {
    return null;
  }
};

const rawFtsTerms = (value: string) => (value.match(/[\p{L}\p{N}_]+/gu) ?? [])
  .slice(0, 8).map((token) => `"${token}"`);
export const toFtsQuery = (value: string) => buildMemoSearchQuery(value).strict;

export const escapeLike = (value: string) =>
  value.replace(/[\\%_]/g, (character) => `\\${character}`);

export const sharedTableSearch = (query: string, workspaceId?: string) => {
  const terms = [...new Set(rawFtsTerms(query))];
  const scope = workspaceId === undefined ? "(SELECT workspace_id FROM tree LIMIT 1)" : "?";
  const scopeBindings = workspaceId === undefined ? [] : [workspaceId];
  const sql = `SELECT hits.table_id,
    COALESCE(MIN(CASE WHEN hits.term = -1 THEN hits.search_text END), MIN(hits.search_text)) AS search_text
    FROM (
      SELECT r.table_id, r.search_text, -1 AS term FROM ee_table_records r
      WHERE r.workspace_id = ${scope} AND r.search_text LIKE ? ESCAPE '\\'
      ${terms.length ? `UNION ALL
      SELECT r.table_id, r.search_text, term.key
      FROM json_each(?) term CROSS JOIN ee_table_search f ON ee_table_search MATCH term.value
      JOIN ee_table_records r ON r.id = f.rowid WHERE r.workspace_id = ${scope}` : ""}
    ) hits
    JOIN memo_contents tc ON tc.memo_id = hits.table_id AND tc.shared_table_revision IS NOT NULL
    GROUP BY hits.table_id HAVING MIN(hits.term) = -1${terms.length ? ` OR COUNT(DISTINCT hits.term) = ${terms.length}` : ""}`;
  const bindings = [...scopeBindings, `%${escapeLike(query)}%`, ...(terms.length ? [JSON.stringify(terms), ...scopeBindings] : [])];
  return { sql, bindings };
};

export const listMemos = async (
  database: DatabaseAdapter,
  input: ListMemosInput,
): Promise<ListMemosResult> => {
  const notebookId = input.notebookId;
  const query = input.query?.trim();
  const tag = input.tag?.trim();
  const includeTrash = input.includeTrash === true;
  const scope = resolveMemoListScope({ scope: input.scope, notebookId, q: query, tag, trash: includeTrash });
  const allNotesUserId = scope === "all-notes" ? input.userId : undefined;
  const sort = normalizeMemoListSort(input.sort);
  const filter = normalizeMemoListFilter(input.filter);
  const limit = clampNumber(input.limit ?? DEFAULT_MEMO_LIST_LIMIT, 1, MAX_MEMO_LIST_LIMIT);
  const cursor = decodeMemoListCursor(input.cursor, sort);
  const deletedClause = includeTrash ? "m.is_deleted = 1" : "m.is_deleted = 0";
  // A pre-upgrade cursor finishes its original literal-order traversal.
  const indexed = !includeTrash && isTitleSort(sort) && (cursor
    ? cursor.titleKey !== undefined
    : !await database.prepare("SELECT id FROM memo_title_backfill").bind().first());
  const titleSortExpression = indexed ? "f.sort_key" : `LOWER(COALESCE(NULLIF(m.title, ''), '${DEFAULT_MEMO_TITLE}'))`;
  const feedJoin = indexed ? "JOIN memo_title_feed f ON f.id=m.id AND f.workspace_id=m.workspace_id AND f.notebook_id=m.notebook_id" : "";
  const titleSelect = indexed ? "f.sort_key," : "";
  const orderTable = indexed ? "f" : "m";
  const baseConditions = ["m.workspace_id = ?", deletedClause];
  const baseBinds: unknown[] = [input.workspaceId];

  if (allNotesUserId) {
    baseConditions.push(`m.notebook_id NOT IN (${allNotesHiddenIdsSql})`);
    baseBinds.push(allNotesUserId);
  }

  if (notebookId) {
    if (input.includeNotebookDescendants) {
      baseConditions.push(
        `m.notebook_id IN (
           WITH RECURSIVE descendants(id) AS (
             SELECT id
             FROM notebooks
             WHERE workspace_id = ? AND id = ? AND is_deleted = 0

             UNION

             SELECT n.id
             FROM notebooks n
             INNER JOIN descendants d ON n.parent_id = d.id
             WHERE n.workspace_id = ? AND n.is_deleted = 0
           )
           SELECT id FROM descendants
         )`,
      );
      baseBinds.push(input.workspaceId, notebookId, input.workspaceId);
    } else {
      baseConditions.push("m.notebook_id = ?");
      baseBinds.push(notebookId);
    }
  }

  if (input.notebookAccess?.restricted) {
    baseConditions.push(memoNotebookAccessSql("m.notebook_id", input.notebookAccess, "read"));
    baseBinds.push(...notebookAccessBinds(input.notebookAccess, "read"));
  }

  if (tag) {
    baseConditions.push(
      "EXISTS (SELECT 1 FROM memo_tags mt WHERE mt.memo_id = m.id AND mt.workspace_id = ? AND mt.normalized_name = LOWER(?))",
    );
    baseBinds.push(input.workspaceId, tag);
  }

  if (filter === "tagged") baseConditions.push("m.tags_json <> '[]'");
  else if (filter === "untagged") baseConditions.push("m.tags_json = '[]'");
  else if (filter === "pinned") baseConditions.push("m.is_pinned = 1");

  const getOrderBy = () => {
    if (includeTrash) return "m.deleted_at DESC, m.id DESC";
    if (sort === "created-desc") return "m.is_pinned DESC, m.created_at DESC, m.id DESC";
    if (sort === "created-asc") return "m.is_pinned DESC, m.created_at ASC, m.id ASC";
    if (sort === "updated-asc") return "m.is_pinned DESC, m.updated_at ASC, m.id ASC";
    if (isTitleSort(sort)) {
      const direction = sort === "title-desc" ? "DESC" : "ASC";
      return `${orderTable}.is_pinned DESC, ${titleSortExpression} ${direction}, ${orderTable}.updated_at DESC, ${orderTable}.id DESC`;
    }
    return "m.is_pinned DESC, m.updated_at DESC, m.id DESC";
  };

  const cursorConditions = [...baseConditions];
  const cursorBinds = [...baseBinds];
  if (cursor) {
    if (includeTrash) {
      cursorConditions.push("(m.deleted_at < ? OR (m.deleted_at = ? AND m.id < ?))");
      cursorBinds.push(cursor.deletedAt ?? "", cursor.deletedAt ?? "", cursor.id);
    } else if (sort === "created-desc") {
      cursorConditions.push("(m.is_pinned < ? OR (m.is_pinned = ? AND (m.created_at < ? OR (m.created_at = ? AND m.id < ?))))");
      cursorBinds.push(cursor.pinned ?? 0, cursor.pinned ?? 0, cursor.createdAt ?? "", cursor.createdAt ?? "", cursor.id);
    } else if (sort === "created-asc") {
      cursorConditions.push("(m.is_pinned < ? OR (m.is_pinned = ? AND (m.created_at > ? OR (m.created_at = ? AND m.id > ?))))");
      cursorBinds.push(cursor.pinned ?? 0, cursor.pinned ?? 0, cursor.createdAt ?? "", cursor.createdAt ?? "", cursor.id);
    } else if (sort === "updated-asc") {
      cursorConditions.push("(m.is_pinned < ? OR (m.is_pinned = ? AND (m.updated_at > ? OR (m.updated_at = ? AND m.id > ?))))");
      cursorBinds.push(cursor.pinned ?? 0, cursor.pinned ?? 0, cursor.updatedAt ?? "", cursor.updatedAt ?? "", cursor.id);
    } else if (isTitleSort(sort)) {
      const titleOperator = sort === "title-desc" ? "<" : ">";
      cursorConditions.push(
        `(m.is_pinned < ? OR (m.is_pinned = ? AND (${titleSortExpression} ${titleOperator} ? OR (${titleSortExpression} = ? AND (m.updated_at < ? OR (m.updated_at = ? AND m.id < ?))))))`,
      );
      cursorBinds.push(cursor.pinned ?? 0, cursor.pinned ?? 0, cursor.titleKey ?? cursor.title ?? "", cursor.titleKey ?? cursor.title ?? "", cursor.updatedAt ?? "", cursor.updatedAt ?? "", cursor.id);
    } else {
      cursorConditions.push("(m.is_pinned < ? OR (m.is_pinned = ? AND (m.updated_at < ? OR (m.updated_at = ? AND m.id < ?))))");
      cursorBinds.push(cursor.pinned ?? 0, cursor.pinned ?? 0, cursor.updatedAt ?? "", cursor.updatedAt ?? "", cursor.id);
    }
  }

  const pageLimit = limit + 1;
  const finish = (rows: MemoSummaryRow[], totalCount: number | undefined, relaxed = false): ListMemosResult => {
    const page = rows.slice(0, limit);
    return {
      memos: page.map(mapMemoSummary),
      ...(input.includeTotal === false ? {} : { totalCount: totalCount ?? page.length }),
      nextCursor: rows.length > limit
        ? encodeMemoListCursor(page[page.length - 1], sort, includeTrash, relaxed)
        : null,
    };
  };

  if (query) {
    const searchQuery = buildMemoSearchQuery(query);
    const likeQuery = `%${escapeLike(query)}%`;
    const tableMatches = sharedTableSearch(query, input.workspaceId);
    if (searchQuery.strict) {
      const runFtsSearch = async (ftsExpr: string) => {
        const searchPrefix = [ftsExpr, likeQuery, likeQuery, likeQuery, ...tableMatches.bindings];
        const [rows, totalRow] = await Promise.all([
          database.prepare(
            `WITH raw_matches(memo_id, rank) AS (
               SELECT memo_id, bm25(memos_fts)
               FROM memos_fts
               WHERE memos_fts MATCH ?

               UNION ALL

               SELECT m.id, 100.0
               FROM memo_search_documents s
               CROSS JOIN memos m ON m.id = s.memo_id
               INNER JOIN memo_contents c ON c.memo_id = m.id
               WHERE s.segmented_version = 0
                 AND (m.title LIKE ? ESCAPE '\\'
                   OR c.content_text LIKE ? ESCAPE '\\'
                   OR m.tags_json LIKE ? ESCAPE '\\')

               UNION ALL

               SELECT hits.table_id, 100.0 FROM (${tableMatches.sql}) hits
             ),
             search_matches AS (
               SELECT memo_id, MIN(rank) AS rank
               FROM raw_matches
               GROUP BY memo_id
             )
             SELECT m.id, ${titleSelect} m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                    m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, mc.revision,
                    mc.content_text, mc.content_markdown,
                    CASE WHEN mc.shared_table_revision IS NOT NULL THEN (
                      SELECT row_count FROM ee_table_heads WHERE workspace_id = m.workspace_id AND table_id = m.id
                    ) END AS shared_table_count,
                    ${CONNECTOR_PROVIDERS_SELECT_SQL}
             FROM search_matches s
             CROSS JOIN memos m ON m.id = s.memo_id ${feedJoin}
             INNER JOIN memo_contents mc ON mc.memo_id = m.id
             WHERE ${cursorConditions.join(" AND ")}
             ORDER BY ${getOrderBy()}
             LIMIT ?`,
          ).bind(...searchPrefix, ...cursorBinds, pageLimit).all<MemoSummaryRow>(),
          input.includeTotal === false ? Promise.resolve(null) : database.prepare(
            `WITH raw_matches(memo_id) AS (
               SELECT memo_id
               FROM memos_fts
               WHERE memos_fts MATCH ?

               UNION ALL

               SELECT m.id
               FROM memo_search_documents s
               CROSS JOIN memos m ON m.id = s.memo_id
               INNER JOIN memo_contents c ON c.memo_id = m.id
               WHERE s.segmented_version = 0
                 AND (m.title LIKE ? ESCAPE '\\'
                   OR c.content_text LIKE ? ESCAPE '\\'
                   OR m.tags_json LIKE ? ESCAPE '\\')

               UNION ALL

               SELECT table_id FROM (${tableMatches.sql})
             ),
             search_matches AS (
               SELECT memo_id
               FROM raw_matches
               GROUP BY memo_id
             )
             SELECT COUNT(*) AS count
             FROM search_matches s
             CROSS JOIN memos m ON m.id = s.memo_id
             WHERE ${baseConditions.join(" AND ")}`,
          ).bind(...searchPrefix, ...baseBinds).first<{ count: number }>(),
        ]);
        return { rows: rows.results, totalCount: totalRow?.count };
      };

      let usedRelaxed = Boolean(cursor?.relaxed && searchQuery.relaxed);
      let result = await runFtsSearch(usedRelaxed ? searchQuery.relaxed : searchQuery.strict);
      if (!cursor && result.rows.length === 0 && searchQuery.relaxed && searchQuery.relaxed !== searchQuery.strict) {
        usedRelaxed = true;
        result = await runFtsSearch(searchQuery.relaxed);
      }
      return finish(result.rows, result.totalCount, usedRelaxed);
    }

    const searchClause = `(m.title LIKE ? ESCAPE '\\' OR mc.content_text LIKE ? ESCAPE '\\' OR m.tags_json LIKE ? ESCAPE '\\'
      OR m.id IN (SELECT table_id FROM (${tableMatches.sql})))`;
    const searchConditions = [...baseConditions, searchClause];
    const searchBinds = [...baseBinds, likeQuery, likeQuery, likeQuery, ...tableMatches.bindings];
    const searchCursorConditions = [...cursorConditions, searchClause];
    const searchCursorBinds = [...cursorBinds, likeQuery, likeQuery, likeQuery, ...tableMatches.bindings];
    const [rows, totalRow] = await Promise.all([
      database.prepare(
        `SELECT m.id, ${titleSelect} m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, mc.revision,
                mc.content_text, mc.content_markdown,
                  CASE WHEN mc.shared_table_revision IS NOT NULL THEN (
                    SELECT row_count FROM ee_table_heads WHERE workspace_id = m.workspace_id AND table_id = m.id
                  ) END AS shared_table_count,
                  ${CONNECTOR_PROVIDERS_SELECT_SQL}
         FROM memos m ${feedJoin}
         INNER JOIN memo_contents mc ON mc.memo_id = m.id
         WHERE ${searchCursorConditions.join(" AND ")}
         ORDER BY ${getOrderBy()}
         LIMIT ?`,
      ).bind(...searchCursorBinds, pageLimit).all<MemoSummaryRow>(),
      input.includeTotal === false ? Promise.resolve(null) : database.prepare(
        `SELECT COUNT(*) AS count
         FROM memos m
         INNER JOIN memo_contents mc ON mc.memo_id = m.id
         WHERE ${searchConditions.join(" AND ")}`,
      ).bind(...searchBinds).first<{ count: number }>(),
    ]);
    return finish(rows.results, totalRow?.count);
  }

  const readPage = (conditions: string[], binds: unknown[], rowLimit: number) =>
    database.prepare(
      `SELECT m.id, ${titleSelect} m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
              m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, mc.revision,
              mc.content_text, mc.content_markdown,
                  CASE WHEN mc.shared_table_revision IS NOT NULL THEN (
                    SELECT row_count FROM ee_table_heads WHERE workspace_id = m.workspace_id AND table_id = m.id
                  ) END AS shared_table_count,
                  ${CONNECTOR_PROVIDERS_SELECT_SQL}
       FROM memos m ${feedJoin}
       INNER JOIN memo_contents mc ON mc.memo_id = m.id
       WHERE ${conditions.join(" AND ")}
       ORDER BY ${getOrderBy()}
       LIMIT ?`,
    ).bind(...binds, rowLimit).all<MemoSummaryRow>();

  const readRanges = async (ranges: [string, unknown[]][]) => {
    const result: MemoSummaryRow[] = [];
    for (const [condition, binds] of ranges) {
      const page = await readPage([...baseConditions, condition], [...baseBinds, ...binds], pageLimit - result.length);
      result.push(...page.results);
      if (result.length === pageLimit) break;
    }
    return result;
  };

  const readRows = async () => {
    if (allNotesUserId && !isTitleSort(sort)) {
      // Fix the pin partition so either direction can seek into the same time index.
      const created = sort === "created-asc" || sort === "created-desc";
      const column = created ? "created_at" : "updated_at";
      const operator = sort.endsWith("-asc") ? ">" : "<";
      const pinned = cursor?.pinned ?? 1;
      const ranges: [string, unknown[]][] = [cursor
        ? [`m.is_pinned = ? AND (m.${column}, m.id) ${operator} (?, ?)`,
          [pinned, (created ? cursor.createdAt : cursor.updatedAt) ?? "", cursor.id]]
        : ["m.is_pinned = 1", []]];
      if (pinned && filter !== "pinned") ranges.push(["m.is_pinned = 0", []]);
      return readRanges(ranges);
    }
    if (!indexed || !cursor) return (await readPage(cursorConditions, cursorBinds, pageLimit)).results;
    // Each adjacent index range starts at the cursor, including long runs
    // of identical titles. Stop as soon as the lookahead row is present.
    const pinned = cursor.pinned ?? 0;
    const ranges: [string, unknown[]][] = [
      ["f.is_pinned = ? AND f.sort_key = ? AND (f.updated_at, f.id) < (?, ?)",
        [pinned, cursor.titleKey, cursor.updatedAt, cursor.id]],
      [`f.is_pinned = ? AND f.sort_key ${sort === "title-desc" ? "<" : ">"} ?`, [pinned, cursor.titleKey]],
    ];
    if (pinned) ranges.push(["f.is_pinned = 0", []]);
    return readRanges(ranges);
  };

  const [rows, totalRow] = await Promise.all([
    readRows(),
    input.includeTotal === false ? Promise.resolve(null) : database.prepare(
      `SELECT COUNT(*) AS count
       FROM memos m
       WHERE ${baseConditions.join(" AND ")}`,
    ).bind(...baseBinds).first<{ count: number }>(),
  ]);
  return finish(rows, totalRow?.count);
};
