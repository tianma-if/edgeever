import {
  buildSqliteTitleMatchTierClause,
  createExcerpt,
  DEFAULT_MEMO_TITLE,
  docToText,
  markdownToDoc,
  getDiagramSummary,
  getInfographicSummary,
  getPosterSummary,
  getWhiteboardSummary,
  getTableSummary,
  getTablePageField,
  parseTableDocumentMetadata,
  tablePageEntryFromPrefix,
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
  match_tier?: number;
  search_rank?: number;
};

type MemoListSortMode = "updated-desc" | "updated-asc" | "created-desc" | "created-asc" | "title-asc" | "title-desc";
type MemoListFilterMode = "all" | "tagged" | "untagged" | "pinned";

type MemoListCursor = {
  sort: MemoListSortMode;
  id: string;
  pinned?: number;
  pinnedFirst?: false;
  updatedAt?: string;
  createdAt?: string;
  deletedAt?: string | null;
  title?: string;
  titleKey?: string;
  relaxed?: boolean;
  matchTier?: number;
  searchRank?: number;
};

export type ListMemosInput = {
  workspaceId: string;
  scope?: string;
  userId?: string;
  hideRowPages?: boolean;
  pinnedFirst?: boolean;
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
  pinnedFirst = true,
) => {
  const cursor: MemoListCursor = { sort, id: memo.id };
  if (includeTrash) cursor.deletedAt = memo.deleted_at;
  else if (pinnedFirst) cursor.pinned = memo.is_pinned;
  else cursor.pinnedFirst = false;

  if (sort === "created-desc" || sort === "created-asc") cursor.createdAt = memo.created_at;
  else if (isTitleSort(sort)) {
    if (memo.sort_key !== undefined) cursor.titleKey = memo.sort_key;
    else cursor.title = (memo.title || DEFAULT_MEMO_TITLE).replace(/[A-Z]/g, letter => letter.toLowerCase());
    cursor.updatedAt = memo.updated_at;
  } else cursor.updatedAt = memo.updated_at;
  if (memo.match_tier !== undefined) cursor.matchTier = memo.match_tier;
  if (relaxed) {
    cursor.relaxed = true;
    if (memo.search_rank !== undefined) cursor.searchRank = memo.search_rank;
  }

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
  const pinnedFirst = input.pinnedFirst !== false || includeTrash || Boolean(query) || filter === "pinned";
  const decoded = decodeMemoListCursor(input.cursor, sort);
  const cursor = decoded && (decoded.pinnedFirst !== false) === pinnedFirst ? decoded : null;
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
  const access = input.notebookAccess;
  const sourceAccess = access?.restricted ? memoNotebookAccessSql("p.notebook_id", access, "read") : "1 = 1";
  const sourceBinds = access?.restricted ? notebookAccessBinds(access, "read") : [];
  const liveSource = `p.workspace_id = m.workspace_id AND p.id = m.row_table_id AND m.row_record_id IS NOT NULL
    AND p.is_deleted = 0 AND ${sourceAccess}`;
  const hideRows = input.hideRowPages && (scope || notebookId) && !query && !tag && !includeTrash;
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

  type Range = [string, unknown[]];
  const titleCursorRange = (position: MemoListCursor): Range => {
    const operator = sort === "title-desc" ? "<" : ">";
    const pinned = position.pinned ?? 0;
    const title = position.titleKey ?? position.title ?? "";
    const updatedAt = position.updatedAt ?? "";
    return [
      `(m.is_pinned < ? OR (m.is_pinned = ? AND (${titleSortExpression} ${operator} ? OR (${titleSortExpression} = ? AND (m.updated_at < ? OR (m.updated_at = ? AND m.id < ?))))))`,
      [pinned, pinned, title, title, updatedAt, updatedAt, position.id],
    ];
  };

  const tieCursorRange = (position: MemoListCursor): Range => {
    if (includeTrash) {
      return [
        "(m.deleted_at < ? OR (m.deleted_at = ? AND m.id < ?))",
        [position.deletedAt ?? "", position.deletedAt ?? "", position.id],
      ];
    }
    if (sort === "created-desc") {
      return [
        "(m.is_pinned < ? OR (m.is_pinned = ? AND (m.created_at < ? OR (m.created_at = ? AND m.id < ?))))",
        [position.pinned ?? 0, position.pinned ?? 0, position.createdAt ?? "", position.createdAt ?? "", position.id],
      ];
    }
    if (sort === "created-asc") {
      return [
        "(m.is_pinned < ? OR (m.is_pinned = ? AND (m.created_at > ? OR (m.created_at = ? AND m.id > ?))))",
        [position.pinned ?? 0, position.pinned ?? 0, position.createdAt ?? "", position.createdAt ?? "", position.id],
      ];
    }
    if (sort === "updated-asc") {
      return [
        "(m.is_pinned < ? OR (m.is_pinned = ? AND (m.updated_at > ? OR (m.updated_at = ? AND m.id > ?))))",
        [position.pinned ?? 0, position.pinned ?? 0, position.updatedAt ?? "", position.updatedAt ?? "", position.id],
      ];
    }
    if (isTitleSort(sort)) {
      return titleCursorRange(position);
    }
    return [
      "(m.is_pinned < ? OR (m.is_pinned = ? AND (m.updated_at < ? OR (m.updated_at = ? AND m.id < ?))))",
      [position.pinned ?? 0, position.pinned ?? 0, position.updatedAt ?? "", position.updatedAt ?? "", position.id],
    ];
  };

  const cursorConditions = [...baseConditions];
  const cursorBinds = [...baseBinds];
  if (cursor) {
    const [condition, values] = tieCursorRange(cursor);
    cursorConditions.push(condition);
    cursorBinds.push(...values);
  }

  const pageLimit = limit + 1;
  const finish = async (rows: MemoSummaryRow[], totalCount: number | undefined, relaxed = false): Promise<ListMemosResult> => {
    const page = rows.slice(0, limit);
    const memos = page.map(mapMemoSummary);
    if (input.hideRowPages !== undefined && page.length) {
      const sources = await database.prepare(
        `SELECT m.id AS memo_id, p.id, p.title FROM json_each(?) ids
         CROSS JOIN memos m ON m.id = ids.value CROSS JOIN memos p ON ${liveSource}
         WHERE m.workspace_id = ?`,
      ).bind(JSON.stringify(page.map(row => row.id)), ...sourceBinds, input.workspaceId)
        .all<{ memo_id: string; id: string; title: string | null }>();
      const byMemo = new Map(sources.results.map(row => [row.memo_id, { id: row.id, title: row.title }]));
      for (const memo of memos) {
        const source = byMemo.get(memo.id);
        if (source) memo.rowSource = source;
      }
    }
    return {
      memos,
      ...(input.includeTotal === false ? {} : { totalCount: totalCount ?? page.length }),
      nextCursor: rows.length > limit
        ? encodeMemoListCursor(page[page.length - 1], sort, includeTrash, relaxed, pinnedFirst)
        : null,
    };
  };

  if (query) {
    const searchQuery = buildMemoSearchQuery(query);
    const likeQuery = `%${escapeLike(query)}%`;
    const tableMatches = sharedTableSearch(query, input.workspaceId);
    const strictTitleTokens = searchQuery.groups.flatMap((group) => group.strictTokens);
    const buildSearchRanking = (relaxedMode: boolean, includeRankInOrder: boolean) => {
      const tierClause = buildSqliteTitleMatchTierClause(
        query,
        {
          strictTokens: strictTitleTokens,
          coverageTerms: searchQuery.coverageTerms,
          relaxed: relaxedMode,
        },
        "m.title",
      );
      const orderParts = includeRankInOrder
        ? ["sm.search_rank ASC", "sm.match_tier DESC", getOrderBy()]
        : ["sm.match_tier DESC", getOrderBy()];

      const rankCursorConditions: string[] = [];
      const rankCursorBinds: unknown[] = [];
      if (cursor) {
        const [tieCondition, tieBinds] = tieCursorRange(cursor);
        if (cursor.matchTier !== undefined) {
          if (includeRankInOrder && cursor.searchRank !== undefined) {
            rankCursorConditions.push(
              `(sm.search_rank > ? OR (sm.search_rank = ? AND (sm.match_tier < ? OR (sm.match_tier = ? AND ${tieCondition}))))`,
            );
            rankCursorBinds.push(
              cursor.searchRank,
              cursor.searchRank,
              cursor.matchTier,
              cursor.matchTier,
              ...tieBinds,
            );
          } else {
            rankCursorConditions.push(
              `(sm.match_tier < ? OR (sm.match_tier = ? AND ${tieCondition}))`,
            );
            rankCursorBinds.push(cursor.matchTier, cursor.matchTier, ...tieBinds);
          }
        } else {
          rankCursorConditions.push(tieCondition);
          rankCursorBinds.push(...tieBinds);
        }
      }

      return {
        tierSql: tierClause?.sql ?? "0",
        tierBinds: tierClause?.binds ?? [],
        orderBySql: orderParts.join(", "),
        cursorConditions: rankCursorConditions,
        cursorBinds: rankCursorBinds,
      };
    };

    if (searchQuery.strict) {
      const runFtsSearch = async (ftsExpr: string, relaxedMode: boolean) => {
        const searchPrefix = [ftsExpr, likeQuery, likeQuery, likeQuery, ...tableMatches.bindings];
        const ranking = buildSearchRanking(relaxedMode, relaxedMode);
        const outerWhere = [...baseConditions, ...ranking.cursorConditions];
        const outerBinds = [...baseBinds, ...ranking.cursorBinds];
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
             ),
             scored_matches AS (
               SELECT s.memo_id, s.rank AS search_rank, ${ranking.tierSql} AS match_tier
               FROM search_matches s
               CROSS JOIN memos m ON m.id = s.memo_id
               WHERE m.workspace_id = ? AND ${deletedClause}
             )
             SELECT m.id, ${titleSelect} m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                    m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, mc.revision,
                    mc.content_text, mc.content_markdown,
                    CASE WHEN mc.shared_table_revision IS NOT NULL THEN (
                      SELECT row_count FROM ee_table_heads WHERE workspace_id = m.workspace_id AND table_id = m.id
                    ) END AS shared_table_count,
                    ${CONNECTOR_PROVIDERS_SELECT_SQL},
                    sm.match_tier, sm.search_rank
             FROM scored_matches sm
             CROSS JOIN memos m ON m.id = sm.memo_id ${feedJoin}
             INNER JOIN memo_contents mc ON mc.memo_id = m.id
             WHERE ${outerWhere.join(" AND ")}
             ORDER BY ${ranking.orderBySql}
             LIMIT ?`,
          ).bind(...searchPrefix, ...ranking.tierBinds, input.workspaceId, ...outerBinds, pageLimit).all<MemoSummaryRow>(),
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
      let result = await runFtsSearch(usedRelaxed ? searchQuery.relaxed : searchQuery.strict, usedRelaxed);
      if (!cursor && result.rows.length === 0 && searchQuery.relaxed && searchQuery.relaxed !== searchQuery.strict) {
        usedRelaxed = true;
        result = await runFtsSearch(searchQuery.relaxed, true);
      }
      return finish(result.rows, result.totalCount, usedRelaxed);
    }

    const searchClause = `(m.title LIKE ? ESCAPE '\\' OR mc.content_text LIKE ? ESCAPE '\\' OR m.tags_json LIKE ? ESCAPE '\\'
      OR m.id IN (SELECT table_id FROM (${tableMatches.sql})))`;
    const searchConditions = [...baseConditions, searchClause];
    const searchBinds = [...baseBinds, likeQuery, likeQuery, likeQuery, ...tableMatches.bindings];
    const ranking = buildSearchRanking(false, false);
    const outerWhere = ranking.cursorConditions.length ? ranking.cursorConditions : ["1 = 1"];
    const [rows, totalRow] = await Promise.all([
      database.prepare(
        `WITH scored_matches AS (
           SELECT m.id AS memo_id, 0.0 AS search_rank, ${ranking.tierSql} AS match_tier
           FROM memos m
           INNER JOIN memo_contents mc ON mc.memo_id = m.id
           WHERE ${searchConditions.join(" AND ")}
         )
         SELECT m.id, ${titleSelect} m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, mc.revision,
                mc.content_text, mc.content_markdown,
                  CASE WHEN mc.shared_table_revision IS NOT NULL THEN (
                    SELECT row_count FROM ee_table_heads WHERE workspace_id = m.workspace_id AND table_id = m.id
                  ) END AS shared_table_count,
                  ${CONNECTOR_PROVIDERS_SELECT_SQL},
                  sm.match_tier, sm.search_rank
         FROM scored_matches sm
         CROSS JOIN memos m ON m.id = sm.memo_id ${feedJoin}
         INNER JOIN memo_contents mc ON mc.memo_id = m.id
         WHERE ${outerWhere.join(" AND ")}
         ORDER BY ${ranking.orderBySql}
         LIMIT ?`,
      ).bind(...ranking.tierBinds, ...searchBinds, ...ranking.cursorBinds, pageLimit).all<MemoSummaryRow>(),
      input.includeTotal === false ? Promise.resolve(null) : database.prepare(
        `SELECT COUNT(*) AS count
         FROM memos m
         INNER JOIN memo_contents mc ON mc.memo_id = m.id
         WHERE ${searchConditions.join(" AND ")}`,
      ).bind(...searchBinds).first<{ count: number }>(),
    ]);
    return finish(rows.results, totalRow?.count);
  }

  const enabledEntries = new Map<string, boolean>();
  const checkEntries = async (ids: Array<string | null>) => {
    const missing = [...new Set(ids.filter((id): id is string => !!id && !enabledEntries.has(id)))];
    if (!missing.length) return;
    const readParents = (keys: string[], markdown: string) => database.prepare(
      `SELECT p.id, CASE WHEN h.table_id IS NULL AND c.shared_table_revision IS NULL THEN ${markdown} END AS markdown,
              h.header_json AS header
       FROM json_each(?) ids CROSS JOIN memos p ON p.id = ids.value CROSS JOIN memo_contents c ON c.memo_id = p.id
       LEFT JOIN ee_table_heads h ON h.table_id = p.id AND h.workspace_id = p.workspace_id
         AND (c.shared_table_revision IS NOT NULL OR EXISTS (SELECT 1 FROM ee_table_activation WHERE id = 1))
       WHERE p.workspace_id = ? AND p.is_deleted = 0 AND ${sourceAccess}`,
    ).bind(JSON.stringify(keys), input.workspaceId, ...sourceBinds)
      .all<{ id: string; markdown: string | null; header: string | null }>();
    const parents = await readParents(missing, "substr(c.content_markdown, instr(c.content_markdown, '<!-- edgeever-table-v1:'), 4096)");
    for (const id of missing) enabledEntries.set(id, false);
    const incomplete: string[] = [];
    for (const parent of parents.results) {
      const enabled = parent.header ? Boolean(getTablePageField(JSON.parse(parent.header)))
        : parent.markdown == null ? false : tablePageEntryFromPrefix(parent.markdown);
      if (enabled === null) incomplete.push(parent.id);
      else enabledEntries.set(parent.id, enabled);
    }
    if (incomplete.length) {
      const full = await readParents(incomplete, "c.content_markdown");
      for (const parent of full.results) {
        const table = parent.header ? JSON.parse(parent.header) : parseTableDocumentMetadata(parent.markdown);
        enabledEntries.set(parent.id, Boolean(getTablePageField(table)));
      }
    }
  };

  const parentId = "CASE WHEN m.row_record_id IS NOT NULL THEN m.row_table_id END";
  let visibleCount: number | undefined;
  if (hideRows && input.includeTotal !== false) {
    const groups = await database.prepare(
      `SELECT ${parentId} AS parent, COUNT(*) AS n FROM memos m WHERE ${baseConditions.join(" AND ")} GROUP BY parent`,
    ).bind(...baseBinds).all<{ parent: string | null; n: number }>();
    await checkEntries(groups.results.map(group => group.parent));
    visibleCount = groups.results.reduce((n, group) => group.parent && enabledEntries.get(group.parent) ? n : n + group.n, 0);
  }

  const readPage = (conditions: string[], binds: unknown[], rowLimit: number, ids?: string[]) =>
    database.prepare(
      `SELECT m.id, ${titleSelect} m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
              m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at, mc.revision,
              mc.content_text, mc.content_markdown,
                  CASE WHEN mc.shared_table_revision IS NOT NULL THEN (
                    SELECT row_count FROM ee_table_heads WHERE workspace_id = m.workspace_id AND table_id = m.id
                  ) END AS shared_table_count,
                  ${CONNECTOR_PROVIDERS_SELECT_SQL}
       FROM ${ids ? "json_each(?) picked CROSS JOIN memos m ON m.id = picked.value" : "memos m"} ${feedJoin}
       INNER JOIN memo_contents mc ON mc.memo_id = m.id
       WHERE ${conditions.join(" AND ")}
       ORDER BY ${ids ? "picked.key" : getOrderBy()}
       LIMIT ?`,
    ).bind(...(ids ? [JSON.stringify(ids)] : []), ...binds, rowLimit).all<MemoSummaryRow>();

  // Reuse the pin-prefixed indexes without a migration. SQLite merges the two
  // sorted streams before LIMIT. Each resumes at the same (non-pin) cursor.
  const plainRanges = (after: MemoListCursor | null): Range[] => {
    if (!after) return [["1=1", []]];
    const operator = sort.endsWith("-asc") ? ">" : "<";
    if (isTitleSort(sort)) {
      const key = after.titleKey ?? after.title ?? "";
      return [
        [`${titleSortExpression} = ? AND (${orderTable}.updated_at, ${orderTable}.id) < (?, ?)`,
          [key, after.updatedAt ?? "", after.id]],
        [`${titleSortExpression} ${operator} ?`, [key]],
      ];
    }
    const created = sort.startsWith("created-");
    return [[`(m.${created ? "created_at" : "updated_at"}, m.id) ${operator} (?, ?)`,
      [(created ? after.createdAt : after.updatedAt) ?? "", after.id]]];
  };

  const rangesFor = (cursor: MemoListCursor | null): Range[] => {
    if (!pinnedFirst) return plainRanges(cursor);
    if ((allNotesUserId || hideRows) && !includeTrash && !isTitleSort(sort)) {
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
      return ranges;
    }
    if (!cursor) return [["1=1", []]];
    if (!indexed) return [titleCursorRange(cursor)];
    // Each adjacent index range starts at the cursor, including long runs
    // of identical titles. Stop as soon as the lookahead row is present.
    const pinned = cursor.pinned ?? 0;
    const ranges: [string, unknown[]][] = [
      ["f.is_pinned = ? AND f.sort_key = ? AND (f.updated_at, f.id) < (?, ?)",
        [pinned, cursor.titleKey, cursor.updatedAt ?? "", cursor.id]],
      [`f.is_pinned = ? AND f.sort_key ${sort === "title-desc" ? "<" : ">"} ?`, [pinned, cursor.titleKey]],
    ];
    if (pinned && filter !== "pinned") ranges.push(["f.is_pinned = 0", []]);
    return ranges;
  };

  const readRows = async () => {
    if (pinnedFirst && !hideRows && (!indexed || !cursor) && (!allNotesUserId || isTitleSort(sort))) {
      return (await readPage(cursorConditions, cursorBinds, pageLimit)).results;
    }
    if (pinnedFirst && (!hideRows || visibleCount !== undefined)) {
      const result: MemoSummaryRow[] = [];
      const excluded = [...enabledEntries].filter(([, enabled]) => enabled).map(([id]) => id);
      for (const [condition, values] of rangesFor(cursor)) {
        const conditions = [...baseConditions, condition];
        const binds = [...baseBinds, ...values];
        if (excluded.length) {
          conditions.push("(m.row_record_id IS NULL OR m.row_table_id IS NULL OR m.row_table_id NOT IN (SELECT value FROM json_each(?)))");
          binds.push(JSON.stringify(excluded));
        }
        const page = await readPage(conditions, binds, pageLimit - result.length);
        result.push(...page.results);
        if (result.length === pageLimit) break;
      }
      return result;
    }

    // Advance by the last inspected key, including hidden rows. Fetch bodies
    // only for the visible page and its lookahead.
    const ids: string[] = [];
    let after = cursor;
    let batchSize = Math.max(24, pageLimit);
    while (ids.length < pageLimit) {
      let last: MemoListCursor | null = null;
      for (const [condition, values] of rangesFor(after)) {
        const keys = `SELECT ${orderTable}.id AS id, m.is_pinned AS pinned, m.created_at AS createdAt, ${orderTable}.updated_at AS updatedAt,
                  ${indexed ? "f.sort_key AS titleKey," : isTitleSort(sort) ? titleSortExpression + " AS title," : ""}
                  ${parentId} AS parent
           FROM memos m ${feedJoin}
           WHERE ${baseConditions.join(" AND ")} AND ${condition}`;
        const binds = [...baseBinds, ...values];
        const sql = pinnedFirst ? keys
          : [0, 1].map(pin => `${keys} AND ${orderTable}.is_pinned = ${pin}`).join(" UNION ALL ");
        const direction = sort.endsWith("-asc") ? "ASC" : "DESC";
        const plainOrder = isTitleSort(sort)
          ? `${indexed ? "titleKey" : "title"} ${direction}, updatedAt DESC, id DESC`
          : `${sort.startsWith("created-") ? "createdAt" : "updatedAt"} ${direction}, id ${direction}`;
        const batch = await database.prepare(
          `${sql} ORDER BY ${pinnedFirst ? getOrderBy() : plainOrder} LIMIT ?`,
        ).bind(...(pinnedFirst ? binds : [...binds, ...binds]), batchSize).all<MemoListCursor & { parent: string | null }>();
        if (hideRows) await checkEntries(batch.results.map(row => row.parent));
        for (const row of batch.results) {
          if (!row.parent || !enabledEntries.get(row.parent)) ids.push(row.id);
          if (ids.length === pageLimit) break;
        }
        if (ids.length === pageLimit) break;
        if (batch.results.length === batchSize) {
          last = batch.results[batchSize - 1];
          break;
        }
      }
      if (!last) break;
      after = last;
      batchSize = Math.min(1024, batchSize * 2);
    }
    return ids.length ? (await readPage(baseConditions, baseBinds, pageLimit, ids)).results : [];
  };

  const [rows, totalRow] = await Promise.all([
    readRows(),
    hideRows || input.includeTotal === false ? Promise.resolve(null) : database.prepare(
      `SELECT COUNT(*) AS count
       FROM memos m
       WHERE ${baseConditions.join(" AND ")}`,
    ).bind(...baseBinds).first<{ count: number }>(),
  ]);
  return finish(rows, visibleCount ?? totalRow?.count);
};
