import { createClientUuid } from "./client-id";
import { mergeTableHistory, type TableHistoryContext, type TableHistoryEvent } from "./table-history";
import {
  CELL_TEXT_LIMIT,
  createTableId,
  defaultAutoFillDateValue,
  emptyCell,
  FIELD_NAME_LIMIT,
  isDateLikeFieldType,
  TABLE_RECORD_LIMIT,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
} from "./table-model";
import { isTableTimestamp } from "./table-formula";
import { isCalendarDate, TABLE_OPTION_LIMIT } from "./table-view";

export const TABLE_CSV_IMPORT_ROW_CAP = 20_000;
const PAGE_TITLE_LIMIT = 160;
const NUMERIC_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const DATE_SLASH_OR_DASH_PATTERN = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const LOCAL_DATETIME_PATTERN = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const URL_PATTERN = /^https?:\/\/\S+$/i;
const CHECKBOX_TRUE = new Set(["true", "1", "yes", "y", "是", "✓", "✔"]);
const CHECKBOX_FALSE = new Set(["false", "0", "no", "n", "否"]);

export type CsvCellErrorCode =
  | "cellLength"
  | "pageTitleLength"
  | "invalidNumber"
  | "invalidCheckbox"
  | "invalidDate"
  | "invalidDatetime"
  | "invalidUrl"
  | "invalidOption"
  | "optionLimit";

export type CsvImportCellError = {
  rowNumber: number;
  columnName: string;
  fieldName: string;
  code: CsvCellErrorCode;
  raw: string;
};

export type PreparedCsvImport = {
  totalRows: number;
  skippedEmptyRows: number;
  mappedFieldCount: number;
  parsedRows: Record<string, TableCellValue>[];
  previewRows: Record<string, TableCellValue>[];
  addedOptionsByField: Record<string, string[]>;
  errors: CsvImportCellError[];
  totalErrorCount: number;
  recordLimitExceeded: boolean;
  rowCapExceeded: boolean;
  capacityLimit: number;
  remainingCapacity: number;
};

export const isCsvImportableField = (document: TableDocument, field: TableField): boolean =>
  field.type !== "attachment" && !Object.hasOwn(document.computed ?? {}, field.id);

export const normalizeCsvHeaderName = (raw: string): string =>
  raw.replace(/\s+/g, " ").trim();

export function suggestCsvColumnMappings(
  headers: readonly string[],
  document: TableDocument,
): (string | null)[] {
  const importable = document.fields.filter((field) => isCsvImportableField(document, field));
  const byNormalized = new Map<string, string>();
  for (const field of importable) {
    const key = normalizeCsvHeaderName(field.name).toLocaleLowerCase();
    if (key && !byNormalized.has(key)) byNormalized.set(key, field.id);
  }
  const used = new Set<string>();
  return headers.map((header) => {
    const key = normalizeCsvHeaderName(header).toLocaleLowerCase();
    const fieldId = key ? byNormalized.get(key) ?? null : null;
    if (!fieldId || used.has(fieldId)) return null;
    used.add(fieldId);
    return fieldId;
  });
}

function normalizeCalendarDate(trimmed: string): string | null {
  if (isCalendarDate(trimmed)) return trimmed;
  const match = DATE_SLASH_OR_DASH_PATTERN.exec(trimmed);
  if (!match) return null;
  const candidate = `${match[1]}-${match[2]!.padStart(2, "0")}-${match[3]!.padStart(2, "0")}`;
  return isCalendarDate(candidate) ? candidate : null;
}

function normalizeDatetime(trimmed: string): string | null {
  if (isTableTimestamp(trimmed)) return trimmed;
  const match = LOCAL_DATETIME_PATTERN.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? "0");
  const ms = Number((match[7] ?? "0").padEnd(3, "0"));
  const datePart = `${match[1]}-${match[2]!.padStart(2, "0")}-${match[3]!.padStart(2, "0")}`;
  if (!isCalendarDate(datePart) || hour > 23 || minute > 59 || second > 59) return null;
  const parsed = new Date(year, month - 1, day, hour, minute, second, ms);
  if (!Number.isFinite(parsed.getTime())) return null;
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) return null;
  return parsed.toISOString();
}

export type ParseCsvCellResult =
  | { ok: true; value: TableCellValue; missingOptions?: string[] }
  | { ok: false; code: CsvCellErrorCode };

export function parseCsvCellValue(
  field: TableField,
  raw: string,
  options?: { createMissingOptions?: boolean },
): ParseCsvCellResult {
  if (field.type === "text") {
    if (raw.length > CELL_TEXT_LIMIT) return { ok: false, code: "cellLength" };
    if (field.page && raw.trim().length > PAGE_TITLE_LIMIT) return { ok: false, code: "pageTitleLength" };
    return { ok: true, value: raw };
  }

  const trimmed = raw.trim();
  if (field.type === "number") {
    if (!trimmed) return { ok: true, value: null };
    if (!NUMERIC_PATTERN.test(trimmed)) return { ok: false, code: "invalidNumber" };
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? { ok: true, value: parsed } : { ok: false, code: "invalidNumber" };
  }

  if (field.type === "checkbox") {
    if (!trimmed) return { ok: true, value: false };
    const lower = trimmed.toLocaleLowerCase();
    if (CHECKBOX_TRUE.has(lower)) return { ok: true, value: true };
    if (CHECKBOX_FALSE.has(lower)) return { ok: true, value: false };
    return { ok: false, code: "invalidCheckbox" };
  }

  if (field.type === "date") {
    if (!trimmed) return { ok: true, value: "" };
    const normalized = normalizeCalendarDate(trimmed);
    return normalized ? { ok: true, value: normalized } : { ok: false, code: "invalidDate" };
  }

  if (field.type === "datetime") {
    if (!trimmed) return { ok: true, value: "" };
    const normalized = normalizeDatetime(trimmed);
    return normalized ? { ok: true, value: normalized } : { ok: false, code: "invalidDatetime" };
  }

  if (field.type === "url") {
    if (!trimmed) return { ok: true, value: "" };
    if (trimmed.length > CELL_TEXT_LIMIT) return { ok: false, code: "cellLength" };
    if (!URL_PATTERN.test(trimmed)) return { ok: false, code: "invalidUrl" };
    return { ok: true, value: trimmed };
  }

  if (field.type === "select") {
    if (!trimmed) return { ok: true, value: "" };
    const option = normalizeCsvHeaderName(trimmed).slice(0, FIELD_NAME_LIMIT);
    if (!option) return { ok: true, value: "" };
    if (field.options?.includes(option)) return { ok: true, value: option };
    if (options?.createMissingOptions) return { ok: true, value: option, missingOptions: [option] };
    return { ok: false, code: "invalidOption" };
  }

  if (field.type === "multiSelect") {
    if (!trimmed) return { ok: true, value: [] };
    const tokens: string[] = [];
    const seen = new Set<string>();
    for (const part of trimmed.split(/[,，;；]/)) {
      const option = normalizeCsvHeaderName(part).slice(0, FIELD_NAME_LIMIT);
      if (!option || seen.has(option)) continue;
      seen.add(option);
      tokens.push(option);
      if (tokens.length >= TABLE_OPTION_LIMIT) break;
    }
    const existing = new Set(field.options ?? []);
    const missing = tokens.filter((item) => !existing.has(item));
    if (missing.length > 0 && !options?.createMissingOptions) {
      return { ok: false, code: "invalidOption" };
    }
    return { ok: true, value: tokens, ...(missing.length ? { missingOptions: missing } : {}) };
  }

  return { ok: false, code: "invalidOption" };
}

export function prepareCsvTableImport({
  document,
  rows,
  hasHeader,
  columnMappings,
  createMissingOptions = false,
  maxPreviewRows = 5,
  maxErrors = 50,
}: {
  document: TableDocument;
  rows: readonly (readonly string[])[];
  hasHeader: boolean;
  columnMappings: readonly (string | null)[];
  createMissingOptions?: boolean;
  maxPreviewRows?: number;
  maxErrors?: number;
}): PreparedCsvImport {
  const headerRow = hasHeader ? (rows[0] ?? []) : [];
  const startIndex = hasHeader ? 1 : 0;
  const fieldById = new Map(
    document.fields
      .filter((field) => isCsvImportableField(document, field))
      .map((field) => [field.id, field]),
  );

  const columnCount = Math.max(columnMappings.length, headerRow.length, rows[startIndex]?.length ?? 0);
  const mappedColumns: { colIndex: number; columnName: string; field: TableField }[] = [];
  const seenFields = new Set<string>();
  for (let c = 0; c < columnCount; c++) {
    const fieldId = columnMappings[c] ?? null;
    if (!fieldId || seenFields.has(fieldId)) continue;
    const field = fieldById.get(fieldId);
    if (!field) continue;
    seenFields.add(fieldId);
    const headerText = hasHeader ? normalizeCsvHeaderName(headerRow[c] ?? "") : "";
    mappedColumns.push({
      colIndex: c,
      columnName: headerText || `Column ${c + 1}`,
      field,
    });
  }

  const parsedRows: Record<string, TableCellValue>[] = [];
  const errors: CsvImportCellError[] = [];
  let totalErrorCount = 0;
  let skippedEmptyRows = 0;

  const addedOptionsMap = new Map<string, string[]>();
  const addedOptionSets = new Map<string, Set<string>>();
  const optionOverflowReported = new Set<string>();

  for (let r = startIndex; r < rows.length; r++) {
    const rawRow = rows[r] ?? [];
    if (rawRow.every((cell) => cell.trim() === "")) {
      skippedEmptyRows += 1;
      continue;
    }

    const rowNumber = r + 1;
    const mappedCells: Record<string, TableCellValue> = {};

    for (const col of mappedColumns) {
      const raw = rawRow[col.colIndex] ?? "";
      const result = parseCsvCellValue(col.field, raw, { createMissingOptions });
      if (!result.ok) {
        totalErrorCount += 1;
        if (errors.length < maxErrors) {
          errors.push({
            rowNumber,
            columnName: col.columnName,
            fieldName: col.field.name,
            code: result.code,
            raw,
          });
        }
        continue;
      }

      if (result.missingOptions?.length) {
        const existingCount = col.field.options?.length ?? 0;
        const added = addedOptionsMap.get(col.field.id) ?? [];
        const addedSet = addedOptionSets.get(col.field.id) ?? new Set<string>();
        let overflow = false;
        for (const option of result.missingOptions) {
          if (addedSet.has(option)) continue;
          if (existingCount + added.length >= TABLE_OPTION_LIMIT) {
            overflow = true;
            break;
          }
          addedSet.add(option);
          added.push(option);
        }
        if (added.length) {
          addedOptionsMap.set(col.field.id, added);
          addedOptionSets.set(col.field.id, addedSet);
        }
        if (overflow && !optionOverflowReported.has(col.field.id)) {
          optionOverflowReported.add(col.field.id);
          totalErrorCount += 1;
          if (errors.length < maxErrors) {
            errors.push({
              rowNumber,
              columnName: col.columnName,
              fieldName: col.field.name,
              code: "optionLimit",
              raw,
            });
          }
        }
      }

      mappedCells[col.field.id] = result.value;
    }

    parsedRows.push(mappedCells);
  }

  const remainingCapacity = Math.max(0, TABLE_RECORD_LIMIT - document.records.length);
  const addedOptionsByField: Record<string, string[]> = {};
  for (const [fieldId, options] of addedOptionsMap) {
    addedOptionsByField[fieldId] = options;
  }

  return {
    totalRows: parsedRows.length,
    skippedEmptyRows,
    mappedFieldCount: mappedColumns.length,
    parsedRows,
    previewRows: parsedRows.slice(0, maxPreviewRows),
    addedOptionsByField,
    errors,
    totalErrorCount,
    recordLimitExceeded: parsedRows.length > remainingCapacity,
    rowCapExceeded: parsedRows.length > TABLE_CSV_IMPORT_ROW_CAP,
    capacityLimit: TABLE_RECORD_LIMIT,
    remainingCapacity,
  };
}

/**
 * Append validated CSV rows to a structured table in one batch.
 * Records property history with `source: "import"` and skips automation rules
 * so bulk imports do not trigger cascading rule side effects.
 */
export function importCsvRowsIntoTable(
  document: TableDocument,
  prepared: Pick<PreparedCsvImport, "parsedRows" | "addedOptionsByField" | "totalErrorCount" | "recordLimitExceeded" | "rowCapExceeded">,
  context?: Partial<TableHistoryContext>,
): TableDocument {
  if (
    prepared.totalErrorCount > 0
    || prepared.recordLimitExceeded
    || prepared.rowCapExceeded
    || prepared.parsedRows.length === 0
    || document.records.length + prepared.parsedRows.length > TABLE_RECORD_LIMIT
  ) {
    return document;
  }

  const hasAddedOptions = Object.keys(prepared.addedOptionsByField).length > 0;
  const fields = hasAddedOptions
    ? document.fields.map((field) => {
        const added = prepared.addedOptionsByField[field.id];
        if (!added?.length) return field;
        return {
          ...field,
          options: [...(field.options ?? []), ...added].slice(0, TABLE_OPTION_LIMIT),
        };
      })
    : document.fields;

  const occurredAt = context?.occurredAt && isTableTimestamp(context.occurredAt)
    ? context.occurredAt
    : new Date().toISOString();
  const operationId = context?.operationId || createClientUuid();
  const parsedNow = new Date(occurredAt);
  const now = Number.isFinite(parsedNow.getTime()) ? parsedNow : new Date();
  const computed = document.computed ?? {};
  const trackedFields = fields.filter((field) => field.trackHistory && !Object.hasOwn(computed, field.id));
  if (trackedFields.length && document.history === undefined && document.historyRef !== undefined) {
    throw new Error("Load property history before editing this table");
  }

  const existingIds = new Set(document.records.map((record) => record.id));
  const newRecords: TableRecord[] = [];
  const historyEvents: TableHistoryEvent[] = [];

  for (const mappedCells of prepared.parsedRows) {
    let recordId = createTableId("rec");
    while (existingIds.has(recordId)) {
      recordId = createTableId("rec");
    }
    existingIds.add(recordId);

    const cells: Record<string, TableCellValue> = {};
    for (const field of fields) {
      if (Object.hasOwn(computed, field.id)) {
        cells[field.id] = emptyCell(field);
      } else if (Object.hasOwn(mappedCells, field.id)) {
        const value = mappedCells[field.id]!;
        cells[field.id] = document.cellEncoding === "nullable-v1" && value === null ? null : value;
      } else if (field.autoFillNow && isDateLikeFieldType(field.type)) {
        cells[field.id] = defaultAutoFillDateValue(field.type, now);
      } else {
        cells[field.id] = emptyCell(field);
      }
    }

    newRecords.push({ id: recordId, cells });

    for (const field of trackedFields) {
      const newValue = cells[field.id] ?? null;
      if (newValue === null || newValue === "" || (Array.isArray(newValue) && newValue.length === 0)) continue;
      historyEvents.push({
        id: createClientUuid(),
        recordId,
        fieldId: field.id,
        fieldName: field.name,
        oldValue: null,
        newValue: structuredClone(newValue),
        occurredAt,
        operationId,
        source: "import",
        parents: [],
        ...(field.options ? { options: [...field.options] } : {}),
        ...(context?.actor ? { actor: { ...context.actor } } : {}),
      });
    }
  }

  const nextHistory = trackedFields.length || document.history !== undefined
    ? mergeTableHistory(document.history ?? { events: [], deleted: [] }, { events: historyEvents, deleted: [] })
    : undefined;

  return {
    ...document,
    fields,
    records: [...document.records, ...newRecords],
    ...(nextHistory ? { history: nextHistory } : {}),
  };
}
