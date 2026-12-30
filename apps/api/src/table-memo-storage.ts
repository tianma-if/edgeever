import {
  buildTableDocumentMarkdown,
  docToText,
  emptyDoc,
  mergeTableHistory,
  type TableHistory,
  markdownToDoc,
  serializeTableDocument,
  type TableDocument,
} from "@edgeever/shared";
import { TablePropertyHistoryStore } from "./table-property-history";
import { AppError } from "./app-error";
import { SharedTableStore } from "./shared-table-store";
import type { DatabaseAdapter } from "./storage-contract";
import { sqliteTextFromHex } from "./table-query-sql";

export type SharedMemoReference = {
  shared_table_revision?: number | null;
  shared_table_count?: number | null;
  table_record_count?: number;
  table_truncated?: boolean;
  content_markdown: string;
  content_json: string;
  content_text: string;
};

export type TableHydrationOptions = {
  history?: boolean;
  compact?: boolean;
  maxRows?: number;
  truncate?: boolean;
  limitError?: { code: string; message: string; status?: number };
};

const normalizeHydrationOptions = (historyOrOptions: boolean | TableHydrationOptions): TableHydrationOptions =>
  typeof historyOrOptions === "boolean" ? { history: historyOrOptions } : historyOrOptions;

const limitExceededError = (options: TableHydrationOptions) =>
  new AppError(
    options.limitError?.code ?? "table_upgrade_required",
    options.limitError?.message ??
      "This structured table exceeds 2,000 records. Update your client or pass tableRecords=1 / compactTable=1 for paged access.",
    options.limitError?.status ?? 409,
  );

const readTableMeta = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
  revision: number,
  history: boolean,
) =>
  db
    .prepare(
      `SELECT revision, header_json, row_count
       FROM ${history ? "ee_table_commits" : "ee_table_heads"}
       WHERE workspace_id = ? AND table_id = ? AND revision = ?`,
    )
    .bind(workspaceId, memoId, revision)
    .first<{ revision: number; header_json: string; row_count: number }>();

const projectCompactHeader = <T extends SharedMemoReference>(
  row: T,
  headerJson: string,
  rowCount: number,
  truncated = false,
): T => {
  const header = { ...JSON.parse(headerJson) as TableDocument, cellEncoding: "nullable-v1" as const };
  const compact = compactSharedMemo(header);
  return {
    ...row,
    ...compact,
    shared_table_count: rowCount,
    table_record_count: rowCount,
    ...(truncated ? { table_truncated: true } : {}),
  };
};

export const readActiveTableStorage = (
  db: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
) =>
  db
    .prepare(
      `SELECT a.run_id, h.revision
   FROM ee_table_activation a
   LEFT JOIN ee_table_heads h ON h.workspace_id = ? AND h.table_id = ? AND h.migration_run_id = a.run_id
   WHERE a.id = 1`,
    )
    .bind(workspaceId, memoId)
    .first<{ run_id: string; revision: number | null }>();

const project = <T extends SharedMemoReference>(
  row: T,
  table: TableDocument,
): T => {
  const { markdown, fallback } = buildTableDocumentMarkdown(table);
  const contentJson = markdownToDoc(fallback);
  return {
    ...row,
    content_markdown: markdown,
    content_json: JSON.stringify(contentJson),
    content_text: docToText(contentJson),
  };
};

export const hydrateSharedMemo = async <T extends SharedMemoReference>(
  db: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
  row: T,
  historyOrOptions: boolean | TableHydrationOptions = false,
): Promise<T & SharedMemoReference> => {
  if (row.shared_table_revision == null) return row;
  const options = normalizeHydrationOptions(historyOrOptions);
  const history = Boolean(options.history);
  if (options.compact || options.maxRows !== undefined) {
    let meta = await readTableMeta(db, workspaceId, memoId, row.shared_table_revision, history);
    if (!meta && !history) {
      meta = await readTableMeta(db, workspaceId, memoId, row.shared_table_revision, true);
    }
    if (meta) {
      if (options.compact) {
        return projectCompactHeader(row, meta.header_json, meta.row_count, meta.row_count > 0);
      }
      if (options.maxRows !== undefined && meta.row_count > options.maxRows) {
        if (!options.truncate) {
          throw limitExceededError(options);
        }
        const limited = await db
          .prepare(
            `SELECT hex(record_id) AS record_hex, cells_json
             FROM ee_table_records
             WHERE workspace_id = ? AND table_id = ?
             ORDER BY position ASC
             LIMIT ?`,
          )
          .bind(workspaceId, memoId, options.maxRows)
          .all<{ record_hex: string; cells_json: string }>();
        const table: TableDocument = {
          ...JSON.parse(meta.header_json),
          cellEncoding: "nullable-v1",
          records: limited.results.map((item) => ({
            id: sqliteTextFromHex(item.record_hex),
            cells: JSON.parse(item.cells_json),
          })),
        };
        return {
          ...project(row, table),
          shared_table_count: meta.row_count,
          table_record_count: meta.row_count,
          table_truncated: true,
        };
      }
    }
  }
  const table = await new SharedTableStore(db).memoSnapshot(
    workspaceId,
    memoId,
    row.shared_table_revision,
    history,
  );
  return {
    ...project(row, table),
    shared_table_count: table.records.length,
    table_record_count: table.records.length,
  };
};

export const readSharedMemoMarkdown = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
  revision: number,
) =>
  serializeTableDocument(
    await new SharedTableStore(db).memoSnapshot(
      workspaceId,
      memoId,
      revision,
      false,
    ),
  );

export const compactSharedMemo = (table: TableDocument) => ({
  content_markdown: serializeTableDocument({ ...table, records: [], history: undefined }),
  content_json: JSON.stringify(emptyDoc()),
  content_text: table.fields.map((field) => field.name).join(" "),
});

type StoredProjectionRow = {
  table_id: string;
  revision: number;
  position: number;
  header_json: string | null;
  row_count: number | null;
  record_hex: string | null;
  cells_json: string | null;
};

// Compatibility list, sync and backup requests share a read per group of memo
// references. Each selected table is read once, independent of other tables.
export const hydrateSharedMemoRows = async <
  T extends SharedMemoReference & { id: string; memo_id?: string },
>(
  db: DatabaseAdapter,
  workspaceId: string,
  rows: T[],
  historyOrOptions: boolean | TableHydrationOptions = false,
): Promise<(T & SharedMemoReference)[]> => {
  const options = normalizeHydrationOptions(historyOrOptions);
  const history = Boolean(options.history);
  const referenced = rows.filter((row) => row.shared_table_revision != null);
  if (!referenced.length) return rows;
  const keyOf = (id: string, revision: number | null | undefined) =>
    JSON.stringify([id, revision]);
  const keys = [
    ...new Set(
      referenced.map((row) =>
        keyOf(row.memo_id ?? row.id, row.shared_table_revision),
      ),
    ),
  ];
  const projections = new Map<
    string,
    { table: TableDocument; count: number; truncated?: boolean }
  >();
  const metadata = history ? "ee_table_commits" : "ee_table_heads";

  if (options.compact || options.maxRows !== undefined) {
    const metas = new Map<string, { header_json: string; row_count: number; table_id: string; revision: number }>();
    for (let offset = 0; offset < keys.length; offset += 20) {
      const group = keys.slice(offset, offset + 20).map((key) => JSON.parse(key));
      const { results } = await db
        .prepare(
          `SELECT h.table_id, h.revision, h.header_json, h.row_count
           FROM json_each(?) wanted CROSS JOIN ${metadata} h
           ON h.workspace_id = ? AND h.table_id = json_extract(wanted.value, '$[0]')
            AND h.revision = json_extract(wanted.value, '$[1]')`,
        )
        .bind(JSON.stringify(group), workspaceId)
        .all<{ table_id: string; revision: number; header_json: string; row_count: number }>();
      for (const meta of results) {
        metas.set(keyOf(meta.table_id, meta.revision), meta);
      }
    }
    if (options.compact) {
      return Promise.all(
        rows.map(async (row) => {
          if (row.shared_table_revision == null) return row;
          const id = row.memo_id ?? row.id;
          const meta = metas.get(keyOf(id, row.shared_table_revision));
          if (!meta) return hydrateSharedMemo(db, workspaceId, id, row, { ...options, history: true });
          return projectCompactHeader(row, meta.header_json, meta.row_count, meta.row_count > 0);
        }),
      );
    }
    if (options.maxRows !== undefined) {
      for (const meta of metas.values()) {
        if (meta.row_count > options.maxRows && !options.truncate) {
          throw limitExceededError(options);
        }
      }
    }
  }

  // Filter out oversized tables for the unbounded batch query when `truncate` is enabled;
  // those are fetched below using bounded `LIMIT options.maxRows`.
  const batchKeys: string[] = [];
  const truncatedRows = new Map<string, T & SharedMemoReference>();
  if (options.maxRows !== undefined && options.truncate) {
    for (const row of referenced) {
      const id = row.memo_id ?? row.id;
      const key = keyOf(id, row.shared_table_revision);
      const hydrated = await hydrateSharedMemo(db, workspaceId, id, row, options);
      truncatedRows.set(key, hydrated);
    }
    return rows.map((row) => {
      if (row.shared_table_revision == null) return row;
      return truncatedRows.get(keyOf(row.memo_id ?? row.id, row.shared_table_revision)) ?? row;
    });
  }
  batchKeys.push(...keys);

  // Seek distinct record IDs through the version primary key, then resolve
  // exactly one version for each snapshot. Scanning all versions for every
  // snapshot makes exporting a frequently edited row quadratic in history.
  const recordIds = history ? `, tables AS (SELECT DISTINCT workspace_id, table_id FROM snapshots),
    record_ids(workspace_id, table_id, record_id) AS MATERIALIZED (
      SELECT t.workspace_id, t.table_id, (
        SELECT MIN(v.record_id) FROM ee_table_versions v WHERE v.workspace_id = t.workspace_id AND v.table_id = t.table_id
      ) FROM tables t
      UNION ALL
      SELECT ids.workspace_id, ids.table_id, (
        SELECT MIN(v.record_id) FROM ee_table_versions v
        WHERE v.workspace_id = ids.workspace_id AND v.table_id = ids.table_id AND v.record_id > ids.record_id
      ) FROM record_ids ids WHERE ids.record_id IS NOT NULL
    )` : "";
  const snapshotRecords = history
    ? `snapshots s JOIN record_ids ids ON ids.workspace_id = s.workspace_id AND ids.table_id = s.table_id
       JOIN ee_table_versions r ON r.workspace_id = s.workspace_id AND r.table_id = s.table_id AND r.record_id = ids.record_id
        AND r.revision = (SELECT MAX(v.revision) FROM ee_table_versions v
          WHERE v.workspace_id = ids.workspace_id AND v.table_id = ids.table_id AND v.record_id = ids.record_id AND v.revision <= s.revision)
       WHERE r.deleted = 0`
    : `snapshots s JOIN ee_table_records r ON r.workspace_id = s.workspace_id AND r.table_id = s.table_id`;
  for (let offset = 0; offset < batchKeys.length; offset += 10) {
    const group = batchKeys.slice(offset, offset + 10).map((key) => JSON.parse(key));
    const { results } = await db
      .prepare(
        `WITH RECURSIVE snapshots AS MATERIALIZED (
         SELECT h.workspace_id, h.table_id, h.revision, h.header_json, h.row_count
         FROM json_each(?) wanted CROSS JOIN ${metadata} h
         ON h.workspace_id = ? AND h.table_id = json_extract(wanted.value, '$[0]')
          AND h.revision = json_extract(wanted.value, '$[1]')
       )${recordIds}
       SELECT table_id, revision, 0 AS position, header_json, row_count, NULL AS record_hex, NULL AS cells_json FROM snapshots
       UNION ALL
       SELECT s.table_id, s.revision, r.position, NULL, NULL, hex(r.record_id), r.cells_json
       FROM ${snapshotRecords}
       ORDER BY table_id, revision, position`,
      )
      .bind(JSON.stringify(group), workspaceId)
      .all<StoredProjectionRow>();
    for (const row of results) {
      const key = keyOf(row.table_id, row.revision);
      if (row.header_json !== null) {
        const table: TableDocument = {
          ...JSON.parse(row.header_json),
          cellEncoding: "nullable-v1",
          records: [],
        };
        projections.set(key, { table, count: row.row_count! });
      } else {
        projections
          .get(key)!
          .table.records.push({
            id: sqliteTextFromHex(row.record_hex!),
            cells: JSON.parse(row.cells_json!),
          });
      }
    }
  }
  const groups = new Map<string, { id: string; since: number; tables: TableDocument[] }>();
  for (const [key, { table }] of projections) {
    if (table.historyRef === undefined) continue;
    const [id] = JSON.parse(key) as [string, number];
    const since = table.historySince ?? 0;
    const groupKey = keyOf(id, since);
    const group = groups.get(groupKey) ?? { id, since, tables: [] };
    group.tables.push(table);
    groups.set(groupKey, group);
  }
  const store = new TablePropertyHistoryStore(db);
  for (const group of groups.values()) {
    let since = group.since;
    let history: TableHistory = { events: [], deleted: [] };
    for (const table of group.tables.sort((a, b) => a.historyRef! - b.historyRef!)) {
      const through = table.historyRef!;
      if (through > since) history = mergeTableHistory(history, await store.read(workspaceId, group.id, through, since));
      table.history = history;
      since = through;
    }
  }
  return Promise.all(
    rows.map(async (row) => {
      if (row.shared_table_revision == null) return row;
      const id = row.memo_id ?? row.id;
      const found = projections.get(keyOf(id, row.shared_table_revision));
      if (!found) return hydrateSharedMemo(db, workspaceId, id, row, { ...options, history: true });
      if (found.table.records.length !== found.count)
        throw new AppError(
          "table_history_incomplete",
          "Table snapshot record count does not match its revision",
          409,
        );
      return {
        ...project(row, found.table),
        shared_table_count: found.count,
        table_record_count: found.count,
      };
    }),
  );
};
