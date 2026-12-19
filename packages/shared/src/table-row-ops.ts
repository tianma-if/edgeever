import {
  addTableRecord,
  createTableId,
  removeTableRecord,
  TABLE_RECORD_LIMIT,
  updateTableCells,
  type TableDocument,
  type TableHistoryContext,
  type TableRecord,
} from "./table";

/** Insert a new record at a specific 0-based row position while running rules and history. */
export function insertTableRecordAt(
  document: TableDocument,
  index: number,
  id = createTableId("rec"),
  initial: Record<string, unknown> = {},
  context?: Partial<TableHistoryContext>,
): TableDocument {
  if (document.records.length >= TABLE_RECORD_LIMIT || document.records.some((record) => record.id === id)) {
    return document;
  }
  const appended = addTableRecord(document, id, initial, context);
  if (appended === document || appended.records.length <= document.records.length) return appended;
  const inserted = appended.records[appended.records.length - 1]!;
  const clamped = Math.max(0, Math.min(index, document.records.length));
  const records = [...document.records];
  records.splice(clamped, 0, inserted);
  return { ...appended, records };
}

/** Duplicate an existing record immediately below it, copying all writable (non-formula) cell values. */
export function duplicateTableRecord(
  document: TableDocument,
  recordId: string,
  newId = createTableId("rec"),
  context?: Partial<TableHistoryContext>,
): TableDocument {
  const sourceIndex = document.records.findIndex((record) => record.id === recordId);
  if (sourceIndex < 0 || document.records.length >= TABLE_RECORD_LIMIT) return document;
  const source = document.records[sourceIndex]!;
  const initial: Record<string, unknown> = {};
  for (const field of document.fields) {
    if (Object.hasOwn(document.computed ?? {}, field.id)) continue;
    if (Object.hasOwn(source.cells, field.id)) {
      initial[field.id] = structuredClone(source.cells[field.id]);
    }
  }
  return insertTableRecordAt(document, sourceIndex + 1, newId, initial, context);
}

/** Reorder a record before or after another record in document order. */
export function reorderTableRecord(
  document: TableDocument,
  sourceId: string,
  targetId: string,
  after: boolean,
): TableDocument {
  if (sourceId === targetId) return document;
  const from = document.records.findIndex((record) => record.id === sourceId);
  if (from < 0 || !document.records.some((record) => record.id === targetId)) return document;
  const records: TableRecord[] = [...document.records];
  const [moved] = records.splice(from, 1);
  const targetIndex = records.findIndex((record) => record.id === targetId);
  if (targetIndex < 0) return document;
  records.splice(targetIndex + Number(after), 0, moved!);
  if (records.every((record, index) => record.id === document.records[index]?.id)) return document;
  return { ...document, records };
}

/** Remove multiple records by ID in one document update. */
export function removeTableRecords(
  document: TableDocument,
  recordIds: readonly string[],
): TableDocument {
  const ids = new Set(recordIds);
  if (ids.size === 0) return document;
  if (ids.size === 1) return removeTableRecord(document, recordIds[0]!);
  const records = document.records.filter((record) => !ids.has(record.id));
  if (records.length === document.records.length) return document;
  return { ...document, records };
}

/** Update the same field values across multiple records atomically (running rules and history per record). */
export function batchUpdateTableRecords(
  document: TableDocument,
  recordIds: readonly string[],
  values: Record<string, unknown>,
  context?: Partial<TableHistoryContext>,
): TableDocument {
  const ids = new Set(recordIds);
  if (ids.size === 0 || Object.keys(values).length === 0) return document;
  const occurredAt = context?.occurredAt ?? new Date().toISOString();
  let current = document;
  for (const record of document.records) {
    if (!ids.has(record.id)) continue;
    current = updateTableCells(current, record.id, values, { ...context, occurredAt });
  }
  return current;
}
