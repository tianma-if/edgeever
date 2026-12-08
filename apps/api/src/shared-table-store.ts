import { tableStatement, readStoredRecord } from "./table-query-sql";
import {
  cleanTableRecordTimestamp,
  coerceTableCell,
  parseTableDocumentJson,
  tableFallbackMarkdown,
  TABLE_RECORD_LIMIT,
  type TableDocument,
  type TableRecord,
} from "../../../packages/shared/src/table";
import {
  tableAttachments, docToText, markdownToDoc } from "@edgeever/shared";
import { AppError } from "./app-error";
import { indexStatements, type SharedFieldIndex } from "./shared-table-index";
import { SharedTableQuery } from "./shared-table-query";
import type {
  DatabaseAdapter,
  PreparedStatementAdapter,
} from "./storage-contract";

export type SharedHead = {
  workspace_id: string;
  table_id: string;
  /** Owning memo for multi-table bases; NULL for one-table-per-note rows. */
  memo_id?: string | null;
  revision: number;
  schema_revision: number;
  row_count: number;
  max_position: number;
  header_json: string;
  indexes_json: string;
};
export type StoredSharedRecord = {
  record_id: string;
  position: number;
  cells_json: string;
  /** NULL for rows written before 0115 and for rows saved without a timestamp. */
  created_at?: string | null;
  updated_at?: string | null;
};
type SharedCommit = Pick<
  SharedHead,
  "revision" | "schema_revision" | "row_count" | "header_json"
>;
type MutationInput = {
  expectedRevision: number;
  puts?: TableRecord[];
  deletes?: string[];
  header?: TableDocument;
};
type MutationReceipt = {
  revision: number;
  schemaRevision: number;
  recordCount: number;
};
type ChangeCursor = { revision: number; recordId: string };
const receipt = (row: SharedCommit): MutationReceipt => ({
  revision: row.revision,
  schemaRevision: row.schema_revision,
  recordCount: row.row_count,
});
export const tableConflict = () =>
  new AppError(
    "revision_conflict",
    "The table changed; retain the draft and refresh",
    409,
  );
/** A sub-table id already points at another note; never take it over silently. */
export const tableOwnershipConflict = () =>
  new AppError(
    "table_ownership_conflict",
    "This table belongs to another note.",
    409,
  );
const bad = () =>
  new AppError("bad_request", "Invalid table records or metadata", 400);
const withSharedCellEncoding = (document: TableDocument): TableDocument => ({
  ...document,
  cellEncoding: "nullable-v1",
});
export function tableHeader(document: TableDocument): TableDocument {
  const h = parseTableDocumentJson(
    JSON.stringify({ ...document, records: [] }),
    true,
  );
  if (!h) throw bad();
  return h;
}
export function normalizeSharedRecord(
  header: TableDocument,
  record: TableRecord,
): TableRecord {
  if (
    !record ||
    typeof record.id !== "string" ||
    !record.id ||
    record.id.length > 80 ||
    !record.cells ||
    typeof record.cells !== "object"
  )
    throw bad();
  // Record timestamps are client supplied (they back the system createdTime /
  // updatedTime fields) and must survive storage, or a base rebuilt from shared
  // storage reads empty system fields. Invalid values are dropped rather than
  // rejected, matching how the body parses them.
  const createdAt = cleanTableRecordTimestamp(record.createdAt);
  const updatedAt = cleanTableRecordTimestamp(record.updatedAt);
  return {
    id: record.id,
    cells: Object.fromEntries(
      header.fields.map((f) => {
        const value = Object.hasOwn(record.cells, f.id)
          ? record.cells[f.id]
          : undefined;
        return [f.id, value === null ? null : coerceTableCell(f, value)];
      }),
    ),
    ...(createdAt ? { createdAt } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}
export function recordProjection(header: TableDocument, record: TableRecord) {
  return {
    cells: JSON.stringify(record.cells),
    normalized: JSON.stringify(
      Object.fromEntries(
        header.fields.map((f) => {
          const v = record.cells[f.id];
          return [
            f.id,
            f.type === "attachment"
              ? tableAttachments(v).map((a) => a.filename.toLocaleLowerCase())
              : String(v ?? "").toLocaleLowerCase(),
          ];
        }),
      ),
    ),
    search: recordSearchText(header, record),
  };
}
const recordSearchText = (header: TableDocument, record: TableRecord) =>
  docToText(
    markdownToDoc(tableFallbackMarkdown({ ...header, records: [record] })),
  );

/**
 * Index names a head still holds. Identifiers cannot be bound, so a name that
 * does not look like one this store generates is skipped rather than inlined.
 */
const savedIndexNames = (indexesJson: string) => {
  try {
    const parsed: unknown = JSON.parse(indexesJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      const name = (entry as { name?: unknown }).name;
      return typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? [name] : [];
    });
  } catch {
    return [];
  }
};

/** Ids of the attachment fields a stored head declares. */
const attachmentFieldIds = (headerJson: string): string[] => {
  try {
    const parsed: unknown = JSON.parse(headerJson);
    const fields = (parsed as { fields?: unknown } | null)?.fields;
    if (!Array.isArray(fields)) return [];
    return fields.flatMap((field) => {
      const { id, type } = field as { id?: unknown; type?: unknown };
      return type === "attachment" && typeof id === "string" && id ? [id] : [];
    });
  } catch {
    return [];
  }
};

/**
 * Attachment ids a stored record row references. Cells are keyed by field id, so
 * only fields the head declares as attachments are read; a multi-select array
 * that happens to hold objects is never mistaken for a file.
 */
const recordAttachmentIds = (cellsJson: string, fieldIds: string[]): string[] => {
  if (fieldIds.length === 0) return [];
  let cells: unknown;
  try {
    cells = JSON.parse(cellsJson);
  } catch {
    return [];
  }
  if (!cells || typeof cells !== "object" || Array.isArray(cells)) return [];
  const ids: string[] = [];
  for (const fieldId of fieldIds) {
    const cell = (cells as Record<string, unknown>)[fieldId] as Parameters<typeof tableAttachments>[0];
    for (const attachment of tableAttachments(cell)) {
      if (typeof attachment.resourceId === "string" && attachment.resourceId) ids.push(attachment.resourceId);
    }
  }
  return ids;
};

type PreparedSnapshot = { header: TableDocument; records: TableRecord[] };
const prepareSnapshot = (document: TableDocument): PreparedSnapshot => {
  const header = tableHeader(document);
  if (!Array.isArray(document.records)) throw bad();
  const records = document.records.map((r) => normalizeSharedRecord(header, r));
  if (new Set(records.map((r) => r.id)).size !== records.length)
    throw bad();
  return { header, records };
};

/** Stores current records and the changes needed to reconstruct earlier revisions. */
type MemoIdProbeDb = { prepare: (sql: string) => { all: <T>() => Promise<{ results: T[] }> } };

// Bases add `ee_table_heads.memo_id` in migration 0113. Search runs before that
// migration on a database that is still upgrading, so attribute a match through
// `table_id` until the column exists instead of failing the whole query.
const memoIdSupport = new WeakMap<object, Promise<boolean>>();
export const sharedTableHeadsHaveMemoId = (db: MemoIdProbeDb): Promise<boolean> => {
  const cached = memoIdSupport.get(db as object);
  if (cached) return cached;
  return Promise.resolve()
    .then(() => db
      .prepare("SELECT COUNT(*) AS found FROM pragma_table_info('ee_table_heads') WHERE name = 'memo_id'")
      .all<{ found: number }>())
    .then((result) => {
      const found = Number(result?.results?.[0]?.found ?? 0) > 0;
      // Only remember a positive answer: a long-lived instance can be probed
      // before 0113 runs, and it has to see the column once the migration lands.
      if (found) memoIdSupport.set(db as object, Promise.resolve(true));
      return found;
    })
    .catch(() => false);
};

export class SharedTableStore {
  private readonly sql: ReturnType<typeof tableStatement>;
  constructor(readonly db: DatabaseAdapter) {
    this.sql = tableStatement(db);
  }
  async head(workspace: string, id: string) {
    const h = await this
      .sql`SELECT h.* FROM ee_table_heads h JOIN memos m ON m.id=COALESCE(h.memo_id,h.table_id) AND m.workspace_id=h.workspace_id
   JOIN notebooks n ON n.id=m.notebook_id AND n.workspace_id=m.workspace_id
   WHERE h.workspace_id=${workspace} AND h.table_id=${id} AND m.is_deleted=0 AND n.is_deleted=0`.first<SharedHead>();
    if (!h) throw new AppError("not_found", "Table not found", 404);
    return { ...h, workspace_id: workspace, table_id: id };
  }
  /**
   * The memo a table head belongs to, or null when this workspace has no head
   * for the id. A create has to know this before it accepts a client supplied
   * sub-table id: a head another note owns is re-keyed, never taken over.
   * Unlike `head()`, no join filters the row out, so a soft-deleted owner still
   * counts as the owner.
   */
  async tableOwner(workspace: string, tableId: string): Promise<string | null> {
    const row = await this
      .sql`SELECT memo_id FROM ee_table_heads WHERE workspace_id=${workspace} AND table_id=${tableId}`.first<{ memo_id: string | null }>();
    return row?.memo_id ?? null;
  }
  /**
   * Container rows keep the note's table list. They use a namespaced id so a
   * note that used to hold a single table keeps its own head untouched.
   */
  static baseContainerId(memoId: string) {
    return `base:${memoId}`;
  }
  /** Every table head owned by a memo; the base container row is excluded. */
  async memoHeads(workspace: string, memoId: string) {
    const rows = (await this
      .sql`SELECT h.* FROM ee_table_heads h JOIN memos m ON m.id=COALESCE(h.memo_id,h.table_id) AND m.workspace_id=h.workspace_id
   JOIN notebooks n ON n.id=m.notebook_id AND n.workspace_id=m.workspace_id
   WHERE h.workspace_id=${workspace} AND COALESCE(h.memo_id,h.table_id)=${memoId} AND h.table_id<>${SharedTableStore.baseContainerId(memoId)} AND m.is_deleted=0 AND n.is_deleted=0
   ORDER BY h.table_id`.all<SharedHead>()).results;
    return rows;
  }
  /**
   * Attachment resource ids referenced by the stored rows of every sub-table a
   * memo owns. Attachment cells live in the rows, not in the container payload,
   * so this is the only complete list a save can diff against: a body read that
   * came back incomplete still leaves the rows intact, and a file another table
   * of the same note still shows must never be released.
   */
  async attachmentResourceIds(workspace: string, memoId: string) {
    const rows = (await this
      .sql`SELECT h.header_json AS header_json, r.cells_json AS cells_json
   FROM ee_table_heads h
   JOIN ee_table_records r ON r.workspace_id=h.workspace_id AND r.table_id=h.table_id
   WHERE h.workspace_id=${workspace} AND h.memo_id=${memoId}`.all<{ header_json: string; cells_json: string }>()).results;
    const ids = new Set<string>();
    for (const row of rows) {
      for (const resourceId of recordAttachmentIds(row.cells_json, attachmentFieldIds(row.header_json))) {
        ids.add(resourceId);
      }
    }
    return ids;
  }
  /** Raw head row, without the note join `head()` performs. */
  private async headRow(workspace: string, id: string) {
    return this
      .sql`SELECT * FROM ee_table_heads WHERE workspace_id=${workspace} AND table_id=${id}`.first<SharedHead>();
  }
  private guard(h: SharedHead) {
    return this.sql`INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS(
   SELECT 1 FROM ee_table_heads h JOIN memos m ON m.id=COALESCE(h.memo_id,h.table_id) AND m.workspace_id=h.workspace_id
   JOIN notebooks n ON n.id=m.notebook_id AND n.workspace_id=m.workspace_id
   WHERE h.workspace_id=${h.workspace_id} AND h.table_id=${h.table_id} AND h.revision=${h.revision} AND m.is_deleted=0 AND n.is_deleted=0
   )`;
  }
  private async batch(h: SharedHead, statements: PreparedStatementAdapter[]) {
    try {
      await this.db.batch([this.guard(h), ...statements]);
    } catch (error) {
      const current = await this.head(h.workspace_id, h.table_id);
      if (current.revision !== h.revision) throw tableConflict();
      throw error;
    }
  }
  commitStatements(
    h: SharedHead,
    header: TableDocument,
    rowCount: number,
    maxPosition: number,
    indexes: SharedFieldIndex[],
    schema = h.schema_revision,
  ) {
    const revision = h.revision + 1,
      json = JSON.stringify(header);
    return [
      this
        .sql`UPDATE ee_table_heads SET revision=${revision},schema_revision=${schema},row_count=${rowCount},max_position=${maxPosition},header_json=${json},indexes_json=${JSON.stringify(indexes)}
   WHERE workspace_id=${h.workspace_id} AND table_id=${h.table_id}`,
      this
        .sql`INSERT INTO ee_table_commits(workspace_id,table_id,revision,schema_revision,row_count,max_position,header_json)
    VALUES(${h.workspace_id},${h.table_id},${revision},${schema},${rowCount},${maxPosition},${json})`,
    ];
  }
  private rowStatement(
    workspace: string,
    id: string,
    record: TableRecord,
    position: number,
    revision: number,
    header: TableDocument,
  ) {
    const p = recordProjection(header, record);
    return this
      .sql`INSERT INTO ee_table_records(workspace_id,table_id,record_id,position,created_revision,cells_json,normalized_json,search_text,created_at,updated_at)
   VALUES(${workspace},${id},${record.id},${position},${revision},${p.cells},${p.normalized},${p.search},${record.createdAt ?? null},${record.updatedAt ?? null}) ON CONFLICT(workspace_id,table_id,record_id) DO UPDATE SET
   position=excluded.position,created_revision=excluded.created_revision,cells_json=excluded.cells_json,normalized_json=excluded.normalized_json,search_text=excluded.search_text,
   created_at=COALESCE(ee_table_records.created_at,excluded.created_at),updated_at=COALESCE(excluded.updated_at,ee_table_records.updated_at)`;
  }
  private versionStatement(
    workspace: string,
    id: string,
    record: TableRecord,
    position: number,
    revision: number,
    deleted = 0,
  ) {
    return this
      .sql`INSERT INTO ee_table_versions(workspace_id,table_id,record_id,revision,position,deleted,cells_json,created_at,updated_at)
   VALUES(${workspace},${id},${record.id},${revision},${position},${deleted},${JSON.stringify(record.cells)},${record.createdAt ?? null},${record.updatedAt ?? null})`;
  }
  private initialPlan(
    workspace: string,
    id: string,
    prepared: PreparedSnapshot,
    /** Owning note; sub-tables of a base are not keyed by their own id. */
    memoId = id,
  ) {
    const { header, records } = prepared,
      plan = indexStatements(this.db, workspace, id, header, []),
      json = JSON.stringify(header);
    const head: SharedHead = {
      workspace_id: workspace,
      table_id: id,
      memo_id: memoId,
      revision: 1,
      schema_revision: 1,
      row_count: records.length,
      max_position: records.length,
      header_json: json,
      indexes_json: JSON.stringify(plan.next),
    };
    const statements = [
      this
        .sql`INSERT INTO ee_table_heads(workspace_id,table_id,memo_id,revision,schema_revision,row_count,max_position,header_json,indexes_json)
   VALUES(${workspace},${id},${memoId},1,1,${records.length},${records.length},${json},${head.indexes_json})`,
      this.initialCommit(head),
      ...plan.statements,
      ...this.initialRows(workspace, id, header, records, 0),
    ];
    return { head, statements };
  }
  private initialCommit(h: SharedHead) {
    return this
      .sql`INSERT INTO ee_table_commits(workspace_id,table_id,revision,schema_revision,row_count,max_position,header_json)
    VALUES(${h.workspace_id},${h.table_id},1,1,${h.row_count},${h.max_position},${h.header_json})`;
  }
  private initialRows(
    workspace: string,
    id: string,
    header: TableDocument,
    records: TableRecord[],
    after: number,
  ) {
    return records.flatMap((record, index) => {
      const position = after + index + 1;
      return [
        this.rowStatement(workspace, id, record, position, 1, header),
        this.versionStatement(workspace, id, record, position, 1),
      ];
    });
  }
  stageLegacyBatch(
    workspace: string,
    id: string,
    document: TableDocument,
    after: number,
    limit: number,
    migrationRunId: string,
  ) {
    const header = tableHeader(document);
    const end = Math.min(after + limit, document.records.length);
    const records = document.records
      .slice(after, end)
      .map((record) => normalizeSharedRecord(header, record));
    const statements: PreparedStatementAdapter[] = [];
    if (after === 0) {
      const json = JSON.stringify(header);
      statements.push(this
        .sql`INSERT INTO ee_table_heads(workspace_id,table_id,memo_id,revision,schema_revision,row_count,max_position,header_json,migration_run_id)
    VALUES(${workspace},${id},${id},1,1,${document.records.length},${document.records.length},${json},${migrationRunId})`);
    }
    statements.push(...this.initialRows(workspace, id, header, records, after));
    for (const [index, record] of records.entries()) {
      const position = after + index + 1,
        cells = JSON.stringify(record.cells);
      statements.push(this
        .sql`INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (
    SELECT 1 FROM ee_table_records WHERE workspace_id=${workspace} AND table_id=${id} AND position=${position}
       AND record_id=${record.id} AND cells_json=${cells})`);
    }
    if (end === document.records.length) {
      const indexes = indexStatements(this.db, workspace, id, header, []);
      statements.push(
        this
          .sql`INSERT INTO ee_table_commits(workspace_id,table_id,revision,schema_revision,row_count,max_position,header_json)
    SELECT workspace_id,table_id,revision,schema_revision,row_count,max_position,header_json FROM ee_table_heads
    WHERE workspace_id=${workspace} AND table_id=${id}`,
        ...indexes.statements,
        this
          .sql`UPDATE ee_table_heads SET indexes_json=${JSON.stringify(indexes.next)} WHERE workspace_id=${workspace} AND table_id=${id}`,
      );
    }
    return { statements, end };
  }
  // Before activation revision 1 is private to the copier. Patch only rows
  // that differ between the two fixed images, removing their old positions
  // before inserting any replacements so swaps work across batch boundaries.
  stageLegacyChanges(h: SharedHead, before: TableDocument, target: TableDocument | null, offset: number, limit: number) {
    const sql = this.sql;
    const workspace = h.workspace_id, id = h.table_id;
    const next = target?.records ?? [];
    const fieldsChanged = JSON.stringify(before.fields) !== JSON.stringify(target?.fields);
    const changed = (index: number) => fieldsChanged || JSON.stringify(before.records[index]) !== JSON.stringify(next[index]);
    const deletes = before.records.filter((_, index) => changed(index));
    const puts = next.flatMap((row, index) => changed(index) ? [{ row, position: index + 1 }] : []);
    const end = Math.min(offset + limit, deletes.length + puts.length);
    const complete = end === deletes.length + puts.length;
    const statements: PreparedStatementAdapter[] = [];
    const header = target && tableHeader(target);
    let newIndexes = 0;
    for (let i = offset; i < end; i++) {
      if (i < deletes.length) {
        const key = deletes[i].id;
        statements.push(sql`DELETE FROM ee_table_records WHERE workspace_id=${workspace} AND table_id=${id} AND record_id=${key}`,
          sql`DELETE FROM ee_table_versions WHERE workspace_id=${workspace} AND table_id=${id} AND record_id=${key} AND revision=1`);
      } else {
        const { row, position } = puts[i - deletes.length];
        const record = normalizeSharedRecord(header!, row);
        statements.push(this.rowStatement(workspace, id, record, position, 1, header!),
          this.versionStatement(workspace, id, record, position, 1),
          sql`INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM ee_table_records WHERE workspace_id=${workspace} AND table_id=${id} AND position=${position} AND record_id=${row.id} AND cells_json=${JSON.stringify(record.cells)})`);
      }
    }
    if (complete) {
      const indexes: SharedFieldIndex[] = JSON.parse(h.indexes_json);
      if (header) {
        const plan = indexStatements(this.db, workspace, id, header, indexes);
        newIndexes = plan.next.filter(index => !indexes.some(existing => existing.name === index.name)).length;
        const json = JSON.stringify(header);
        statements.push(...plan.statements,
          sql`UPDATE ee_table_heads SET header_json=${json},row_count=${next.length},max_position=${next.length},indexes_json=${JSON.stringify(plan.next)} WHERE workspace_id=${workspace} AND table_id=${id}`,
          sql`UPDATE ee_table_commits SET header_json=${json},row_count=${next.length},max_position=${next.length} WHERE workspace_id=${workspace} AND table_id=${id} AND revision=1`);
      } else {
        statements.push(...indexes.map(index => this.db.prepare(`DROP INDEX ${index.name}`)),
          sql`DELETE FROM ee_table_heads WHERE workspace_id=${workspace} AND table_id=${id}`);
      }
    }
    return { statements, end, complete, newIndexes };
  }
  committedHead(
    h: SharedHead,
    header: TableDocument,
    count: number,
    max: number,
    indexes: SharedFieldIndex[],
    schema = h.schema_revision,
  ) {
    return {
      ...h,
      revision: h.revision + 1,
      schema_revision: schema,
      row_count: count,
      max_position: max,
      header_json: JSON.stringify(header),
      indexes_json: JSON.stringify(indexes),
    };
  }
  async query(workspace: string, id: string, input: unknown) {
    const page = JSON.parse(
      await new SharedTableQuery(this.db, workspace).query(
        workspace,
        id,
        input,
      ),
    );
    page.header = withSharedCellEncoding(page.header);
    return page;
  }
  async apply(
    workspace: string,
    id: string,
    input: MutationInput,
    related: PreparedStatementAdapter[] = [],
    previousRecords?: TableRecord[],
  ): Promise<MutationReceipt> {
    const plan = await this.planApply(workspace, id, input, related, previousRecords);
    await this.batch(plan.head, plan.statements);
    return plan.receipt;
  }

  /**
   * The work of `apply`, returned as statements instead of being committed, so a
   * caller can put a table change and the note body in the same batch.
   */
  private async planApply(
    workspace: string,
    id: string,
    input: MutationInput,
    related: PreparedStatementAdapter[] = [],
    previousRecords?: TableRecord[],
  ) {
    const h = await this.head(workspace, id);
    if (h.revision !== input.expectedRevision) throw tableConflict();
    const old = JSON.parse(h.header_json) as TableDocument,
      header = input.header ? tableHeader(input.header) : old;
    const oldTypes = new Map(old.fields.map((field) => [field.id, field.type]));
    const shapeChanged =
      old.fields.length !== header.fields.length ||
      header.fields.some((field) => oldTypes.get(field.id) !== field.type);
    const fieldsChanged =
      JSON.stringify(old.fields) !== JSON.stringify(header.fields);
    const schema = h.schema_revision + Number(fieldsChanged);
    const puts = (input.puts ?? []).map((r) =>
        normalizeSharedRecord(header, r),
      ),
      deletes = input.deletes ?? [],
      ids = [...puts.map((r) => r.id), ...deletes];
    if (new Set(ids).size !== ids.length) throw bad();
    const rows = ids.length
      ? (
          await this
            .sql`SELECT hex(record_id) AS record_id,position,cells_json,created_at,updated_at FROM ee_table_records WHERE workspace_id=${workspace} AND table_id=${id}
   AND record_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`.all<StoredSharedRecord>()
        ).results.map(readStoredRecord)
      : [];
    const byId = new Map(rows.map((row) => [row.record_id, row]));
    let count = h.row_count,
      max = h.max_position;
    const revision = h.revision + 1,
      statements: PreparedStatementAdapter[] = [];
    for (const record of puts) {
      const previous = byId.get(record.id),
        position = previous?.position ?? ++max;
      // A single-record PUT carries no timestamps, but its version row still has
      // to describe the record it snapshots, so fall back to the stored values.
      const versioned = previous
        ? {
            ...record,
            createdAt: record.createdAt ?? previous.created_at ?? undefined,
            updatedAt: record.updatedAt ?? previous.updated_at ?? undefined,
          }
        : record;
      if (!previous) count++;
      statements.push(
        this.rowStatement(workspace, id, record, position, revision, header),
        this.versionStatement(workspace, id, versioned, position, revision),
      );
    }
    for (const recordId of deletes) {
      const row = byId.get(recordId);
      if (!row) continue;
      count--;
      statements.push(
        this
          .sql`DELETE FROM ee_table_records WHERE workspace_id=${workspace} AND table_id=${id} AND record_id=${recordId}`,
        this.versionStatement(
          workspace,
          id,
          { id: recordId, cells: JSON.parse(row.cells_json) },
          row.position,
          revision,
          1,
        ),
      );
    }
    if (count > Math.max(TABLE_RECORD_LIMIT, h.row_count))
      throw new AppError(
        "table_record_limit",
        "Table record limit reached",
        409,
      );
    if (fieldsChanged && previousRecords) {
      const changed = new Set(ids);
      for (const record of previousRecords) {
        if (changed.has(record.id)) continue;
        const searchText = recordSearchText(header, record);
        if (searchText !== recordSearchText(old, record)) {
          statements.push(this
            .sql`UPDATE ee_table_records SET search_text = ${searchText}
            WHERE workspace_id = ${workspace} AND table_id = ${id} AND record_id = ${record.id}`);
        }
      }
    } else if (fieldsChanged) {
      const changed = new Set(ids);
      let after = 0;
      for (;;) {
        const page = (
          await this
            .sql`SELECT hex(record_id) AS record_id,position,cells_json,search_text FROM ee_table_records
     WHERE workspace_id=${workspace} AND table_id=${id} AND position>${after} ORDER BY position LIMIT 50`.all<
            StoredSharedRecord & { search_text: string }
          >()
        ).results.map(readStoredRecord);
        if (!page.length) break;
        for (const row of page)
          if (!changed.has(row.record_id)) {
            const previous = {
              id: row.record_id,
              cells: JSON.parse(row.cells_json),
            };
            const updated = shapeChanged
              ? normalizeSharedRecord(header, previous)
              : previous;
            if (
              updated !== previous &&
              JSON.stringify(updated.cells) !== row.cells_json
            ) {
              statements.push(
                this.rowStatement(
                  workspace,
                  id,
                  updated,
                  row.position,
                  revision,
                  header,
                ),
                this.versionStatement(
                  workspace,
                  id,
                  updated,
                  row.position,
                  revision,
                ),
              );
              continue;
            }
            const search = recordSearchText(header, updated);
            if (search !== row.search_text)
              statements.push(
                this
                  .sql`UPDATE ee_table_records SET search_text=${search} WHERE workspace_id=${workspace} AND table_id=${id} AND record_id=${row.record_id}`,
              );
          }
        after = page.at(-1)!.position;
      }
    }
    const plan = indexStatements(
      this.db,
      workspace,
      id,
      header,
      JSON.parse(h.indexes_json),
    );
    return {
      head: h,
      statements: [
        ...statements,
        ...plan.statements,
        ...this.commitStatements(h, header, count, max, plan.next, schema),
        ...related,
      ],
      receipt: receipt(
        this.committedHead(h, header, count, max, plan.next, schema),
      ),
    };
  }
  planMemoInitialization(
    workspace: string,
    id: string,
    document: TableDocument,
    runId: string,
  ) {
    const plan = this.initialPlan(workspace, id, prepareSnapshot(document));
    return [
      ...plan.statements,
      this
        .sql`UPDATE ee_table_heads SET migration_run_id = ${runId} WHERE workspace_id = ${workspace} AND table_id = ${id}`,
    ];
  }

  async saveMemoDocument(
    workspace: string,
    id: string,
    expectedRevision: number,
    current: TableDocument | null,
    next: TableDocument,
    related: PreparedStatementAdapter[],
  ) {
    const plan = await this.planMemoDocument(
      workspace,
      id,
      expectedRevision,
      current,
      next,
      related,
    );
    await this.batch(plan.head, plan.statements);
  }

  /**
   * `saveMemoDocument` as statements, so the note body and its table commit in
   * one batch instead of two sequential writes.
   */
  private async planMemoDocument(
    workspace: string,
    id: string,
    expectedRevision: number,
    current: TableDocument | null,
    next: TableDocument,
    related: PreparedStatementAdapter[],
  ) {
    if (!current) {
      const head = await this.head(workspace, id);
      if (head.revision !== expectedRevision) throw tableConflict();
      return this.planReplaceSnapshot(head, next, related);
    }
    const oldById = new Map(
      current.records.map((record) => [record.id, record]),
    );
    const nextIds = new Set(next.records.map((record) => record.id));
    const deletes = current.records
      .filter((record) => !nextIds.has(record.id))
      .map((record) => record.id);
    const appendOrder = [
      ...current.records.filter((record) => nextIds.has(record.id)),
      ...next.records.filter((record) => !oldById.has(record.id)),
    ];
    if (
      next.records.some((record, index) => appendOrder[index]?.id !== record.id)
    ) {
      const head = await this.head(workspace, id);
      if (head.revision !== expectedRevision) throw tableConflict();
      return this.planReplaceSnapshot(head, next, related);
    }
    const puts = next.records.filter((record) => {
      const previous = oldById.get(record.id);
      if (!previous) return true;
      const fieldIds = Object.keys(record.cells);
      return (
        fieldIds.length !== Object.keys(previous.cells).length ||
        fieldIds.some(
          (fieldId) =>
            JSON.stringify(previous.cells[fieldId]) !==
            JSON.stringify(record.cells[fieldId]),
        )
      );
    });
    return this.planApply(
      workspace,
      id,
      { expectedRevision, puts, deletes, header: tableHeader(next) },
      related,
      current.records,
    );
  }

  /** Container row for a multi-table base: the table list lives in header_json.base. */
  async readBaseContainer(workspace: string, memoId: string) {
    const head = await this.sql`SELECT * FROM ee_table_heads
      WHERE workspace_id=${workspace} AND table_id=${SharedTableStore.baseContainerId(memoId)}`.first<SharedHead>();
    if (!head) return null;
    try {
      const parsed = JSON.parse(head.header_json) as { base?: unknown };
      return parsed.base ?? null;
    } catch {
      return null;
    }
  }

  private async planBaseContainer(workspace: string, memoId: string, base: unknown) {
    const header = JSON.stringify({ schemaVersion: 1, fields: [], records: [], views: [], base });
    const containerId = SharedTableStore.baseContainerId(memoId);
    const head = await this
      .sql`SELECT memo_id FROM ee_table_heads WHERE workspace_id=${workspace} AND table_id=${containerId}`.first<{ memo_id: string | null }>();
    if (!head) {
      return [this.sql`INSERT INTO ee_table_heads(workspace_id,table_id,memo_id,revision,schema_revision,row_count,max_position,header_json,indexes_json)
        VALUES(${workspace},${containerId},${memoId},1,1,0,0,${header},'[]')`];
    }
    if (head.memo_id != null && head.memo_id !== memoId) throw tableOwnershipConflict();
    return [this.sql`UPDATE ee_table_heads SET memo_id=${memoId}, header_json=${header}
      WHERE workspace_id=${workspace} AND table_id=${containerId}`];
  }

  /**
   * Every statement a base save needs, so the note body and all of its tables can
   * commit in one batch. A sub-table id is client supplied, so a head that is
   * already owned by a different note is a conflict instead of being taken over.
   * The container row is planned last: a failed save never publishes a table list
   * pointing at content that was not stored.
   */
  async planMemoBase(
    workspace: string,
    memoId: string,
    tables: { id: string; document: TableDocument }[],
    base: unknown,
  ): Promise<PreparedStatementAdapter[]> {
    const heads = await this.memoHeads(workspace, memoId);
    const owned = new Map(heads.map((head) => [head.table_id, head]));
    const statements: PreparedStatementAdapter[] = [];
    for (const table of tables) {
      const head = owned.get(table.id) ?? (await this.headRow(workspace, table.id));
      if (head?.memo_id != null && head.memo_id !== memoId) throw tableOwnershipConflict();
      if (!head) {
        // A sub-table id is not a note id, so the head has to be created with the
        // owning note up front; the generic initializer would key it by table id.
        statements.push(
          ...this.initialPlan(workspace, table.id, prepareSnapshot(table.document), memoId).statements,
        );
        continue;
      }
      if (head.memo_id == null) {
        // Legacy rows keyed a table by its note id and have no separate owner;
        // adopting the note keeps `memo_id` the single source of ownership.
        statements.push(
          this.sql`UPDATE ee_table_heads SET memo_id=${memoId} WHERE workspace_id=${workspace} AND table_id=${table.id}`,
        );
      }
      // A head whose row_count disagrees with the rows actually stored is a
      // half-written table (an interrupted save). It cannot be diffed, so the
      // submitted document rewrites it instead of failing the whole save.
      const current = await this.snapshotFromHead(head).catch((error: unknown) => {
        if (error instanceof AppError && error.code === "table_history_incomplete") return null;
        throw error;
      });
      statements.push(
        ...(
          await this.planMemoDocument(workspace, table.id, head.revision, current, table.document, [])
        ).statements,
      );
    }
    const keep = new Set(tables.map((table) => table.id));
    for (const head of heads) {
      // Legacy single-table rows (memo_id NULL, keyed by the note id) are left
      // alone; only sub-tables this note owns are dropped when they leave the base.
      if (keep.has(head.table_id) || head.memo_id !== memoId) continue;
      // The head's indexes are not cascaded with it, and a leftover index would
      // keep pointing at rows this delete removes.
      for (const name of savedIndexNames(head.indexes_json)) {
        statements.push(this.db.prepare(`DROP INDEX IF EXISTS ${name}`));
      }
      statements.push(
        this.sql`DELETE FROM ee_table_heads WHERE workspace_id=${workspace} AND table_id=${head.table_id}`,
      );
    }
    statements.push(...(await this.planBaseContainer(workspace, memoId, base)));
    return statements;
  }

  /** Commits `planMemoBase` on its own; callers that also write a note body batch it instead. */
  async saveMemoBase(
    workspace: string,
    memoId: string,
    tables: { id: string; document: TableDocument }[],
    base: unknown,
  ) {
    await this.db.batch(await this.planMemoBase(workspace, memoId, tables, base));
  }

  async changes(
    workspace: string,
    id: string,
    input: { since: number; through?: number; after?: ChangeCursor },
  ) {
    const h = await this.head(workspace, id),
      revision = input.through ?? h.revision;
    if (
      !Number.isSafeInteger(input.since) ||
      !Number.isSafeInteger(revision) ||
      input.since < 1 ||
      input.since > revision ||
      revision > h.revision
    )
      throw tableConflict();
    const end =
      revision === h.revision
        ? h
        : await this
            .sql`SELECT revision,schema_revision,row_count,header_json FROM ee_table_commits
   WHERE workspace_id=${workspace} AND table_id=${id} AND revision=${revision}`.first<SharedCommit>();
    if (!end) throw tableConflict();
    const after = input.after ?? { revision: input.since, recordId: "" };
    if (
      input.after &&
      (!Number.isSafeInteger(after.revision) ||
        after.revision <= input.since ||
        after.revision > revision ||
        typeof after.recordId !== "string")
    )
      throw tableConflict();
    const rows = (
      await this
        .sql`SELECT hex(record_id) AS record_id,revision,position,deleted,cells_json FROM ee_table_versions
   WHERE workspace_id=${workspace} AND table_id=${id} AND revision>${input.since} AND revision<=${revision}
    AND (revision,record_id)>(${after.revision},${after.recordId})
   ORDER BY revision,ee_table_versions.record_id LIMIT 51`.all<
        StoredSharedRecord & { revision: number; deleted: number }
      >()
    ).results.map(readStoredRecord);
    const page = rows.slice(0, 50),
      last = page.at(-1);
    return {
      ...receipt(end),
      header: withSharedCellEncoding(JSON.parse(end.header_json)),
      changes: page.map((row) =>
        row.deleted
          ? {
              revision: row.revision,
              id: row.record_id,
              deleted: true as const,
            }
          : {
              revision: row.revision,
              id: row.record_id,
              position: row.position,
              cells: JSON.parse(row.cells_json),
              deleted: false as const,
            },
      ),
      next:
        rows.length > 50 && last
          ? { revision: last.revision, recordId: last.record_id }
          : null,
    };
  }
  private snapshotResult(
    commit: Pick<SharedHead, "revision" | "header_json" | "row_count">,
    rows: StoredSharedRecord[],
    limit = 50,
  ) {
    const visible = rows.slice(0, limit);
    return {
      revision: commit.revision,
      header: withSharedCellEncoding(JSON.parse(commit.header_json)),
      rowCount: commit.row_count,
      records: visible.map((r) => ({
        id: r.record_id,
        cells: JSON.parse(r.cells_json),
        ...(r.created_at ? { createdAt: r.created_at } : {}),
        ...(r.updated_at ? { updatedAt: r.updated_at } : {}),
      })),
      next: rows.length > limit ? visible.at(-1)!.position : null,
    };
  }
  private async currentSnapshotPage(
    h: SharedHead,
    after = 0,
    allowHidden = false,
  ) {
    const limit = allowHidden ? 100 : 50;
    // Read the page and check visibility/revision in the same statement. The
    // LEFT JOIN distinguishes an empty page from a changed or deleted table.
    const page = await this
      .sql`SELECT hex(p.record_id) AS record_id,p.position,p.cells_json,p.created_at,p.updated_at
   FROM ee_table_heads h JOIN memos m ON m.id=COALESCE(h.memo_id,h.table_id) AND m.workspace_id=h.workspace_id
   LEFT JOIN notebooks n ON n.id=m.notebook_id AND n.workspace_id=m.workspace_id
   LEFT JOIN (
     SELECT record_id,position,cells_json,created_at,updated_at FROM ee_table_records
     WHERE workspace_id=${h.workspace_id} AND table_id=${h.table_id} AND position>${after} AND position<=${h.max_position}
     ORDER BY position LIMIT ${limit + 1}
   ) p ON 1=1
   WHERE h.workspace_id=${h.workspace_id} AND h.table_id=${h.table_id} AND h.revision=${h.revision}
     AND (${Number(allowHidden)} = 1 OR (m.is_deleted=0 AND n.is_deleted=0)) ORDER BY p.position`.all<StoredSharedRecord>();
    if (!page.results.length) {
      await this.head(h.workspace_id, h.table_id);
      throw tableConflict();
    }
    const rows = page.results
      .filter((row) => row.position !== null)
      .map(readStoredRecord);
    return this.snapshotResult(h, rows, limit);
  }
  private async historicalSnapshotPage(
    commit: SharedHead,
    after = 0,
    limit = 50,
  ) {
    const { workspace_id: workspace, table_id: id, revision } = commit;
    const rows = (
      await this
        .sql`SELECT hex(v.record_id) AS record_id,v.position,v.cells_json,v.created_at,v.updated_at FROM ee_table_versions v
   WHERE v.workspace_id=${workspace} AND v.table_id=${id} AND v.position>${after} AND v.revision<=${revision} AND v.deleted=0
   AND v.revision=(SELECT max(latest.revision) FROM ee_table_versions latest
    WHERE latest.workspace_id=v.workspace_id AND latest.table_id=v.table_id AND latest.record_id=v.record_id AND latest.revision<=${revision})
   ORDER BY v.position LIMIT ${limit + 1}`.all<StoredSharedRecord>()
    ).results.map(readStoredRecord);
    return this.snapshotResult(commit, rows, limit);
  }
  private async collectSnapshot(
    readPage: (
      after?: number,
    ) => Promise<ReturnType<SharedTableStore["snapshotResult"]>>,
  ): Promise<TableDocument> {
    const first = await readPage();
    let next = first.next;
    const records = first.records;
    while (next !== null) {
      const page = await readPage(next);
      records.push(...page.records);
      next = page.next;
    }
    if (records.length !== first.rowCount)
      throw new AppError(
        "table_history_incomplete",
        "Snapshot record count does not match its revision",
        409,
      );
    return { ...first.header, records };
  }
  async snapshot(
    workspace: string,
    id: string,
    revision?: number,
  ): Promise<TableDocument> {
    const h = await this.head(workspace, id);
    if (revision === undefined) {
      return this.collectSnapshot((after) =>
        this.currentSnapshotPage(h, after),
      );
    }
    // An explicit revision is immutable, including an explicit current head.
    const commit = await this.sql`SELECT * FROM ee_table_commits
      WHERE workspace_id=${workspace} AND table_id=${id} AND revision=${revision}`.first<SharedHead>();
    if (!commit) throw tableConflict();
    return this.collectSnapshot((after) =>
      this.historicalSnapshotPage(commit, after),
    );
  }
  /**
   * Snapshot of a head that was already resolved, including one owned by a base
   * note whose `table_id` is not a note id (so `head()` would not find it).
   */
  private snapshotFromHead(h: SharedHead) {
    return this.collectSnapshot((after) => this.currentSnapshotPage(h, after));
  }
  // Callers have already scoped and authorized the memo, including trash and history reads.
  async memoSnapshot(
    workspace: string,
    id: string,
    revision: number,
    history: boolean,
  ) {
    if (!history) {
      const current = await this.sql`SELECT * FROM ee_table_heads
        WHERE workspace_id = ${workspace} AND table_id = ${id} AND revision = ${revision}`.first<SharedHead>();
      if (current)
        return this.collectSnapshot((after) =>
          this.currentSnapshotPage(current, after, true),
        );
    }
    const commit = await this.sql`SELECT * FROM ee_table_commits
      WHERE workspace_id = ${workspace} AND table_id = ${id} AND revision = ${revision}`.first<SharedHead>();
    if (!commit) throw tableConflict();
    return this.collectSnapshot((after) =>
      this.historicalSnapshotPage(commit, after, 100),
    );
  }

  async restore(
    workspace: string,
    id: string,
    revision: number,
    expectedRevision: number,
  ) {
    const h = await this.head(workspace, id);
    if (h.revision !== expectedRevision) throw tableConflict();
    return this.replaceSnapshot(
      h,
      await this.snapshot(workspace, id, revision),
    );
  }
  async planMemoSnapshotRestore(
    workspace: string,
    id: string,
    runId: string,
    snapshots: TableDocument[],
  ) {
    const previous = await this
      .sql`SELECT * FROM ee_table_heads WHERE workspace_id = ${workspace} AND table_id = ${id} AND migration_run_id = ${runId}`.first<SharedHead>();
    const statements: PreparedStatementAdapter[] = [];
    const revisions: number[] = [];
    let head = previous;
    let current = previous
      ? (
          await this
            .sql`SELECT hex(record_id) AS record_id, position, cells_json FROM ee_table_records
      WHERE workspace_id = ${workspace} AND table_id = ${id}`.all<StoredSharedRecord>()
        ).results.map(readStoredRecord)
      : [];
    if (previous)
      statements.push(this
        .sql`INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (
      SELECT 1 FROM ee_table_heads WHERE workspace_id = ${workspace} AND table_id = ${id} AND revision = ${previous.revision})`);
    for (const snapshot of snapshots) {
      const prepared = prepareSnapshot(snapshot);
      const plan = head
        ? this.replacementPlan(head, prepared, current)
        : this.initialPlan(workspace, id, prepared);
      statements.push(...plan.statements);
      head = plan.head;
      revisions.push(head.revision);
      current = prepared.records.map((record, index) => ({
        record_id: record.id,
        position: index + 1,
        cells_json: JSON.stringify(record.cells),
      }));
    }
    statements.push(
      this
        .sql`UPDATE ee_table_heads SET migration_run_id = ${runId} WHERE workspace_id = ${workspace} AND table_id = ${id}`,
    );
    return { statements, revisions };
  }

  private replacementPlan(
    h: SharedHead,
    prepared: PreparedSnapshot,
    current: StoredSharedRecord[],
  ) {
    const { header, records } = prepared,
      revision = h.revision + 1;
    // Full replacement is reserved for explicit history/backup restore, never ordinary edits.
    const statements: PreparedStatementAdapter[] = [
      this
        .sql`DELETE FROM ee_table_records WHERE workspace_id=${h.workspace_id} AND table_id=${h.table_id}`,
    ];
    const ids = new Set(records.map((r) => r.id));
    for (const row of current)
      if (!ids.has(row.record_id))
        statements.push(
          this.versionStatement(
            h.workspace_id,
            h.table_id,
            { id: row.record_id, cells: JSON.parse(row.cells_json) },
            row.position,
            revision,
            1,
          ),
        );
    records.forEach((r, i) =>
      statements.push(
        this.rowStatement(
          h.workspace_id,
          h.table_id,
          r,
          i + 1,
          revision,
          header,
        ),
        this.versionStatement(h.workspace_id, h.table_id, r, i + 1, revision),
      ),
    );
    const plan = indexStatements(
      this.db,
      h.workspace_id,
      h.table_id,
      header,
      JSON.parse(h.indexes_json),
    );
    statements.push(
      ...plan.statements,
      ...this.commitStatements(
        h,
        header,
        records.length,
        records.length,
        plan.next,
        h.schema_revision + 1,
      ),
    );
    return {
      statements,
      head: this.committedHead(
        h,
        header,
        records.length,
        records.length,
        plan.next,
        h.schema_revision + 1,
      ),
    };
  }
  private async replaceSnapshot(
    h: SharedHead,
    document: TableDocument,
    related: PreparedStatementAdapter[] = [],
  ) {
    const plan = await this.planReplaceSnapshot(h, document, related);
    await this.batch(h, plan.statements);
    return plan.head;
  }
  /** `replaceSnapshot` as statements, so a caller can batch it with a note body. */
  private async planReplaceSnapshot(
    h: SharedHead,
    document: TableDocument,
    related: PreparedStatementAdapter[] = [],
  ) {
    const prepared = prepareSnapshot(document),
      current = (
        await this
          .sql`SELECT hex(record_id) AS record_id,position,cells_json FROM ee_table_records
   WHERE workspace_id=${h.workspace_id} AND table_id=${h.table_id}`.all<StoredSharedRecord>()
      ).results.map(readStoredRecord);
    const plan = this.replacementPlan(h, prepared, current);
    return { head: plan.head, statements: [...plan.statements, ...related] };
  }
}
