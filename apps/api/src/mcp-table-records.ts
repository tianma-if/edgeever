import {
  applyTableView, getTableViews, isRelativeDateOperator, parseTableDocument, TABLE_RECORD_LIMIT,
  tableDisplayRecord, type NamedTableView, type TableDocument, type TableRecord,
} from "@edgeever/shared";
import { AppError } from "./app-error";
import type { AuditActor } from "./api-context";
import type { McpToolDependencies } from "./mcp-tool-service";
import { applyMcpTableOperations } from "./mcp-table-tools";
import { applySharedMemoRecords } from "./memo-write-service";
import { jsonCell } from "./shared-table-index";
import { bindQueryValue, readStoredRecord, sqlLiteral, tableStatement } from "./table-query-sql";
import { compileView } from "./table-record-query";
import { tableConflict, type StoredSharedRecord } from "./shared-table-store";
import { TablePropertyHistoryStore } from "./table-property-history";
import type { DatabaseAdapter } from "./storage-contract";

type Readers = Pick<McpToolDependencies, "getSharedMemoWriteState" | "getTableMemoSource" | "clampNumber">;
type Head = NonNullable<Awaited<ReturnType<Readers["getSharedMemoWriteState"]>>>;
type Page = { recordId: string | null; viewId: string | null; offset: number; limit: number; includeHistory: boolean };

export const isCurrentHead = (head: Head) =>
  head.memo_shared_revision == null || head.memo_shared_revision === head.shared_table_revision;

export function assertSameHead(head: Head, latest: Head | null) {
  if (!latest || !isCurrentHead(latest) || latest.revision !== head.revision ||
      latest.shared_table_revision !== head.shared_table_revision || latest.notebook_id !== head.notebook_id ||
      latest.content_hash !== head.content_hash) throw tableConflict();
}

function selectView(document: TableDocument, viewId: string | null) {
  const view = viewId ? getTableViews(document).find(item => item.id === viewId) : undefined;
  if (viewId && !view) throw new AppError("not_found", `Table view not found: ${viewId}`, 404);
  return view;
}

const toRecord = (row: StoredSharedRecord): TableRecord => ({
  id: readStoredRecord(row).record_id, cells: JSON.parse(row.cells_json),
});

export async function readSharedRecordsById(db: DatabaseAdapter, workspace: string, id: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await tableStatement(db)`SELECT hex(record_id) AS record_id, position, cells_json FROM ee_table_records
    WHERE workspace_id=${workspace} AND table_id=${id} AND record_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`
    .all<StoredSharedRecord>();
  return rows.results.map(toRecord);
}

export type NormalizedTableRecordOp =
  | { op: "add_record"; recordId: string; cells: Record<string, unknown> }
  | { op: "update_record"; recordId: string; cells: Record<string, unknown> }
  | { op: "remove_record"; recordId: string };

/**
 * Executes 1..100 row mutations (`add_record` / `update_record` / `remove_record`)
 * directly on `SharedTableStore` by reading only the touched record IDs instead of
 * hydrating and re-serializing all 20,000 table rows.
 */
export async function executeSharedTableRecordOperations(
  db: DatabaseAdapter,
  workspace: string,
  memoId: string,
  current: Head,
  header: TableDocument,
  operations: readonly { op: string; recordId: string; cells?: unknown }[],
  actor: AuditActor,
  actorLabel: string,
  readers: Pick<Readers, "getSharedMemoWriteState">,
) {
  const touchedIds = [...new Set(operations.map((op) => op.recordId))];
  const records = await readSharedRecordsById(db, workspace, memoId, touchedIds);
  const existingHistory = header.historyRef !== undefined
    ? await new TablePropertyHistoryStore(db).records(workspace, memoId, header.historyRef, touchedIds, header.historySince ?? 0)
    : undefined;
  assertSameHead(current, await readers.getSharedMemoWriteState(db, workspace, memoId));

  const document: TableDocument = { ...header, cellEncoding: "nullable-v1", records, ...(existingHistory ? { history: existingHistory } : {}) };
  const next = (await applyMcpTableOperations(db, memoId, document, operations)).document;
  const oldById = new Map(records.map((row) => [row.id, row]));
  const nextById = new Map(next.records.map((row) => [row.id, row]));
  const puts = next.records.filter((row) => {
    const previous = oldById.get(row.id);
    return !previous || JSON.stringify(row.cells) !== JSON.stringify(previous.cells);
  });
  const deletes = records.filter((row) => !nextById.has(row.id)).map((row) => row.id);
  const netDelta = next.records.length - records.length;
  if (current.row_count + netDelta > TABLE_RECORD_LIMIT) {
    throw new AppError("table_record_limit", "Table record limit reached", 409);
  }
  const knownEvents = new Set(existingHistory?.events.map((event) => event.id));
  const knownDeleted = new Set(existingHistory?.deleted);
  const historyDelta = next.history ? {
    events: next.history.events.filter((event) => !knownEvents.has(event.id)),
    deleted: next.history.deleted.filter((eventId) => !knownDeleted.has(eventId)),
  } : undefined;
  const hasHistory = Boolean(historyDelta && (historyDelta.events.length > 0 || historyDelta.deleted.length > 0));
  const receipt =
    puts.length || deletes.length || hasHistory
      ? await applySharedMemoRecords(
          db,
          workspace,
          current,
          header,
          { puts, deletes, ...(hasHistory ? { history: historyDelta } : {}) },
          actor,
          actorLabel,
        )
      : null;
  return {
    document: next,
    revision: receipt ? receipt.revision : current.revision,
    receipt,
  };
}

// Cache only positions, never cells, auth decisions or in-flight requests. A cold
// worker can rebuild the ordering with one narrow scan, including the exact total.
const orders = new WeakMap<DatabaseAdapter, Map<string, number[]>>();
const maxOrders = 32;

async function viewPositions(db: DatabaseAdapter, workspace: string, head: Head, header: TableDocument, view?: NamedTableView) {
  const now = new Date();
  const day = view?.filters.some(rule => isRelativeDateOperator(rule.operator)) ? now.toDateString() : null;
  const key = JSON.stringify([workspace, head.id, head.revision, head.shared_table_revision, head.content_hash, view?.id, day]);
  const cache = orders.get(db) ?? new Map<string, number[]>();
  const cached = cache.get(key);
  if (cached) return { positions: cached };
  // Day boundaries for timestamps follow the local MCP calendar. Keep the
  // entire predicate together for "any" views and legacy filter semantics.
  const local = day !== null || view?.filters.some(rule => rule.legacy ||
    header.fields.some(field => field.id === rule.fieldId && field.type === "datetime"));
  const params: unknown[] = [workspace, head.id];
  const predicate = !local && view?.filters.length ? compileView(
    header, { ...view, sorts: [] }, undefined, f => jsonCell("r.cells_json", f.id),
    value => bindQueryValue(params, value), undefined, undefined, f => jsonCell("r.normalized_json", f.id),
  ).predicate : "1";
  // MCP uses localeCompare and stable ties. Select only the necessary cells, preserving
  // JSON types, then use the same comparator as the document-backed implementation.
  const fields = view ? [...new Set([...view.sorts, ...(local ? view.filters : [])].map(rule => rule.fieldId))] : [];
  const projection = fields.length
    ? ", json_array(" + fields.map(id => "r.cells_json -> " + sqlLiteral("$." + JSON.stringify(id))).join(",") + ") AS view_cells"
    : "";
  const rows = await db.prepare(`SELECT r.position${projection} FROM ee_table_records r
    WHERE r.workspace_id=?1 AND r.table_id=?2 AND ${predicate} ORDER BY r.position`).bind(...params)
    .all<{ position: number; view_cells: string }>();
  const positions = view && fields.length
    ? applyTableView(header, rows.results.map(row => {
        const values = JSON.parse(row.view_cells);
        return { id: String(row.position), cells: Object.fromEntries(fields.map((id, i) => [id, values[i]])) };
      }), local ? view : { ...view, filters: [] }, now).map(row => Number(row.id))
    : rows.results.map(row => row.position);
  return { positions, remember: () => {
    if (positions.length > TABLE_RECORD_LIMIT) return;
    if (cache.size >= maxOrders) cache.delete(cache.keys().next().value!);
    cache.set(key, positions);
    orders.set(db, cache);
  } };
}

async function sharedPage(
  db: DatabaseAdapter, workspace: string, head: Head, page: Page, { getSharedMemoWriteState, clampNumber }: Readers,
) {
  const document: TableDocument = { ...JSON.parse(head.header_json), cellEncoding: "nullable-v1" };
  const view = selectView(document, page.viewId);
  if (document.computed && document.historyRef !== undefined) return null;
  if (!page.recordId && view && [...view.filters, ...view.sorts].some(rule => Object.hasOwn(document.computed ?? {}, rule.fieldId))) return null;
  const sql = tableStatement(db);
  let totalRecords = head.row_count;
  let records: TableRecord[];
  let remember: (() => void) | undefined;
  if (page.recordId) {
    records = await readSharedRecordsById(db, workspace, head.id, [page.recordId]);
    totalRecords = 1;
  } else if (!view?.filters.length && !view?.sorts.length && head.max_position === head.row_count) {
    // Positions start at 1. Only dense tables can seek directly from an offset.
    const rows = await sql`SELECT hex(record_id) AS record_id, position, cells_json FROM ee_table_records
      WHERE workspace_id=${workspace} AND table_id=${head.id} AND position>${page.offset}
      ORDER BY position LIMIT ${page.limit}`.all<StoredSharedRecord>();
    records = rows.results.map(toRecord);
  } else {
    const order = await viewPositions(db, workspace, head, document, view);
    remember = order.remember;
    totalRecords = order.positions.length;
    const positions = order.positions.slice(page.offset, page.offset + page.limit);
    const rows = positions.length ? (await sql`SELECT hex(record_id) AS record_id, position, cells_json FROM ee_table_records
      WHERE workspace_id=${workspace} AND table_id=${head.id}
      AND position IN (SELECT value FROM json_each(${JSON.stringify(positions)}))`.all<StoredSharedRecord>()).results : [];
    const byPosition = new Map(rows.map(row => [row.position, toRecord(row)]));
    if (byPosition.size !== positions.length) throw tableConflict();
    records = positions.map(position => byPosition.get(position)!);
  }
  // A concurrent edit, move or delete must not mix the old header with new rows.
  assertSameHead(head, await getSharedMemoWriteState(db, workspace, head.id));
  remember?.();
  if (page.recordId && !records.length) throw new AppError("not_found", "Table record not found", 404);
  return {
    document, revision: head.revision, totalRecords, offset: clampNumber(page.offset, 0, totalRecords),
    pageRecords: records.map(row => tableDisplayRecord(document, row)),
  };
}

export async function readMcpTablePage(
  db: DatabaseAdapter, workspace: string, id: string, page: Page,
  authorize: (memo: { notebookId: string }) => void, readers: Readers,
) {
  if (!page.includeHistory) {
    const head = await readers.getSharedMemoWriteState(db, workspace, id);
    if (head && isCurrentHead(head)) {
      authorize({ notebookId: head.notebook_id });
      const result = await sharedPage(db, workspace, head, page, readers);
      if (result) return result;
    }
  }
  const memo = await readers.getTableMemoSource(db, workspace, id);
  if (!memo) throw new AppError("not_found", "Memo not found", 404);
  authorize(memo);
  const document = parseTableDocument(memo.contentMarkdown);
  if (!document) throw new AppError("not_table", "Memo is not a structured table", 400);
  const view = selectView(document, page.viewId);
  const record = page.recordId ? document.records.find(row => row.id === page.recordId) : undefined;
  if (page.recordId && !record) throw new AppError("not_found", "Table record not found", 404);
  const displayed = (record ? [record] : document.records).map(row => tableDisplayRecord(document, row));
  const rows = !record && view ? applyTableView(document, displayed, view) : displayed;
  const offset = readers.clampNumber(page.offset, 0, rows.length);
  return {
    document, revision: memo.revision, totalRecords: rows.length, offset,
    pageRecords: record ? rows : rows.slice(offset, offset + page.limit),
  };
}
