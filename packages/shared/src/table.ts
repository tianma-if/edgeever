import { Base64 } from "js-base64";
import {
  DEFAULT_TABLE_VIEW_ID, TABLE_GROUPABLE_FIELD_TYPES, TABLE_LAYOUT_SCHEMA_VERSION,
  TABLE_VIEW_COLUMN_MAX_WIDTH, TABLE_VIEW_COLUMN_MIN_WIDTH, TABLE_VIEW_FILTER_LIMIT, TABLE_VIEW_LAYOUTS,
  TABLE_VIEW_SCHEMA_VERSION,
  isValidTypedTableFilter, matchesTypedTableFilter, tableViewHasEnhancedLayout, tableViewWeek,
  tableFilterNeedsValue,
  type NamedTableView, type TableViewFilter, type TableViewLayout, type TableViewOperator, type TableViewSort, type TypedTableFilter,
} from "./table-view";

export * from "./table-view";

export const TABLE_SCHEMA_VERSION = 1 as const;
export const TABLE_FIELD_LIMIT = 40;
export const TABLE_RECORD_LIMIT = 2000;
export const TABLE_FIELD_TYPES = [
  "text", "number", "checkbox", "date", "select", "multiSelect", "url", "phone", "email", "attachment", "autoNumber",
  "createdTime", "updatedTime", "progress", "rating", "currency", "percent",
] as const;
export const TABLE_FILTER_OPERATORS = ["contains", "eq", "empty", "notEmpty"] as const;
export const TABLE_ATTACHMENT_LIMIT = 10;
export const TABLE_SELECT_OPTION_LIMIT = 50;
/** Pill colors a select / multiSelect option may carry. */
export const TABLE_OPTION_COLORS = ["blue", "teal", "green", "yellow", "orange", "red", "pink", "purple", "gray"] as const;
export const TABLE_ATTACHMENT_FILTER_OPERATORS = ["empty", "notEmpty"] as const;
export const TABLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const TABLE_PHONE_PATTERN = /^[0-9+()\-\s]{3,32}$/;
/** Rating cells are integers from 0 to TABLE_RATING_MAX. */
export const TABLE_RATING_MAX = 5;
/** Field types whose cells are computed on read and always stored as null. */
export const TABLE_COMPUTED_FIELD_TYPES = ["createdTime", "updatedTime"] as const;
/** Field types that store numbers and get numeric display formatting and sorting. */
export const TABLE_NUMERIC_FIELD_TYPES = ["number", "progress", "rating", "currency", "percent"] as const;

export type TableFieldType = (typeof TABLE_FIELD_TYPES)[number];
export type TableFilterOperator = (typeof TABLE_FILTER_OPERATORS)[number];
export type TableOptionColor = (typeof TABLE_OPTION_COLORS)[number];
export type TableComputedFieldType = (typeof TABLE_COMPUTED_FIELD_TYPES)[number];
export type TableNumericFieldType = (typeof TABLE_NUMERIC_FIELD_TYPES)[number];

export const tableFieldIsComputed = (type: TableFieldType): type is TableComputedFieldType =>
  (TABLE_COMPUTED_FIELD_TYPES as readonly string[]).includes(type);

export const tableFieldIsNumeric = (type: TableFieldType): type is TableNumericFieldType =>
  (TABLE_NUMERIC_FIELD_TYPES as readonly string[]).includes(type);
export type TableAttachment = {
  resourceId: string;
  filename: string;
  mimeType: string;
  byteSize: number;
};
export type TableCellValue = string | number | boolean | null | string[] | TableAttachment[];

/** Narrows a cell to its attachment list; multi-select string cells are filtered out. */
export const tableAttachments = (value: TableCellValue | undefined): TableAttachment[] =>
  Array.isArray(value) ? value.filter((item): item is TableAttachment => typeof item === "object" && item !== null) : [];

export type TableField = {
  id: string;
  name: string;
  type: TableFieldType;
  options?: string[];
  /** Option name to pill color; unnamed options fall back to a stable hash color. */
  optionColors?: Record<string, TableOptionColor>;
};

/** Explicit color of an option, or a stable hash color when the user never picked one. */
export const tableOptionColor = (field: TableField, option: string): TableOptionColor => {
  const explicit = field.optionColors?.[option];
  if (explicit && (TABLE_OPTION_COLORS as readonly string[]).includes(explicit)) return explicit;
  let hash = 0;
  for (let index = 0; index < option.length; index += 1) hash = (hash * 31 + option.charCodeAt(index)) % 997;
  return TABLE_OPTION_COLORS[hash % TABLE_OPTION_COLORS.length];
};

export type TableRecord = {
  id: string;
  cells: Record<string, TableCellValue>;
  /** ISO timestamp read by system "createdTime" fields; absent on legacy records. */
  createdAt?: string;
  /** ISO timestamp read by system "updatedTime" fields; absent on legacy records. */
  updatedAt?: string;
};

export type TableFilter = {
  fieldId: string;
  operator: TableFilterOperator;
  value?: string;
};

export type TableSort = {
  fieldId: string;
  direction: "asc" | "desc";
};

export type TableView = {
  filters: TableFilter[];
  sort: TableSort | null;
};

type TableData = { fields: TableField[]; records: TableRecord[]; cellEncoding?: "nullable-v1" };
export type LegacyTableDocument = TableData & { schemaVersion: typeof TABLE_SCHEMA_VERSION; view: TableView };
export type NamedViewTableDocument = TableData & {
  schemaVersion: typeof TABLE_VIEW_SCHEMA_VERSION | typeof TABLE_LAYOUT_SCHEMA_VERSION;
  views: NamedTableView[];
};
export type TableDocument = LegacyTableDocument | NamedViewTableDocument;

const tableEncoding = (document: { cellEncoding?: unknown }) => document.cellEncoding === "nullable-v1"
  ? { cellEncoding: "nullable-v1" as const } : {};
const coerceDocumentCell = (document: TableDocument, field: TableField, value: unknown) =>
  document.cellEncoding === "nullable-v1" && value === null ? null : coerceTableCell(field, value);

export type TableSeedLabels = {
  name?: string;
  status?: string;
  date?: string;
  sample?: string;
  notStarted?: string;
  inProgress?: string;
  done?: string;
};

export type TableSummaryPreview = {
  fieldCount: number;
  recordCount: number;
  fieldNames: string[];
};

const TABLE_MARKER = "edgeever-table-v1";
const TABLE_COMMENT = new RegExp(`<!--\\s*${TABLE_MARKER}:([\\s\\S]*?)\\s*-->`);
export const FIELD_NAME_LIMIT = 80;
export const CELL_TEXT_LIMIT = 2000;
const ATTACHMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const ATTACHMENT_BYTE_LIMIT = 1024 * 1024 * 1024;

const BASE64URL_CHARS = /^[A-Za-z0-9_-]+$/;
type NativeBase64Bytes = Uint8Array<ArrayBuffer> & { toBase64?: (options: { alphabet: "base64url"; omitPadding: true }) => string };
const nativeBase64 = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string, options: { alphabet: "base64url" }) => Uint8Array<ArrayBuffer> };
const tableEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
const tableDecoder = typeof TextDecoder === "function" ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }) : null;
const base64Url = { alphabet: "base64url" } as const;
const encodeBase64Url = (value: string) =>
  tableEncoder && typeof (Uint8Array.prototype as NativeBase64Bytes).toBase64 === "function"
    ? (tableEncoder.encode(value) as NativeBase64Bytes).toBase64!({ ...base64Url, omitPadding: true })
    : Base64.encodeURI(value);
const decodeBase64Url = (value: string) => {
  if (tableDecoder && typeof nativeBase64.fromBase64 === "function" && value.length % 4 !== 1) {
    try {
      const text = tableDecoder.decode(nativeBase64.fromBase64(value, base64Url));
      if (text.charCodeAt(0) !== 0xfeff) return text;
    } catch {
      // Preserve the existing runtime-specific handling of malformed UTF-8.
    }
  }
  return Base64.decode(value);
};

export const createTableId = (prefix: "fld" | "rec" | "view") => {
  const uuid = globalThis.crypto?.randomUUID?.();
  const suffix = uuid ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${suffix}`;
};

export const isTableMultiSelectValue = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export const tableAttachmentValues = (value: TableCellValue): TableAttachment[] | null =>
  Array.isArray(value) && !isTableMultiSelectValue(value) ? value : null;

const padClock = (value: number) => String(value).padStart(2, "0");

/** Renders an ISO timestamp as the viewer's local "YYYY-MM-DD HH:mm"; unparsable values fall back to the raw text. */
export const formatTableRecordTime = (value: TableCellValue | undefined) => {
  if (typeof value !== "string" || !value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const date = `${parsed.getFullYear()}-${padClock(parsed.getMonth() + 1)}-${padClock(parsed.getDate())}`;
  return `${date} ${padClock(parsed.getHours())}:${padClock(parsed.getMinutes())}`;
};

export const formatTableProgress = (value: number) => `${Math.round(value)}%`;

export const formatTableRating = (value: number) => `${Math.round(value)}/${TABLE_RATING_MAX}`;

/** Renders a currency amount as "¥1,234.50"; formatting stays manual to avoid relying on Intl in native runtimes. */
export const formatTableCurrency = (value: number) => {
  if (!Number.isFinite(value)) return "";
  const absolute = Math.abs(value).toFixed(2);
  const [integer = "0", fraction = "00"] = absolute.split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const negative = value < 0 && Number(absolute) !== 0;
  return `${negative ? "-" : ""}¥${grouped}.${fraction}`;
};

/** Renders a stored 0–1 fraction as a percentage; percent cells keep the raw fraction in storage. */
export const formatTablePercent = (value: number) => {
  if (!Number.isFinite(value)) return "";
  return `${Number((value * 100).toFixed(2))}%`;
};

export const tableCellDisplayText = (field: TableField, value: TableCellValue | undefined, recordIndex?: number) => {
  if (field.type === "autoNumber") return recordIndex === undefined ? "" : String(recordIndex + 1);
  if (field.type === "multiSelect") return isTableMultiSelectValue(value) ? value.join("; ") : "";
  if (field.type === "attachment") return Array.isArray(value) ? `${value.length}` : "";
  if (field.type === "createdTime" || field.type === "updatedTime") return formatTableRecordTime(value);
  if (field.type === "progress") return typeof value === "number" ? formatTableProgress(value) : "";
  if (field.type === "rating") return typeof value === "number" ? formatTableRating(value) : "";
  if (field.type === "currency") return typeof value === "number" ? formatTableCurrency(value) : "";
  if (field.type === "percent") return typeof value === "number" ? formatTablePercent(value) : "";
  if (typeof value === "boolean") return value ? "✓" : "";
  return String(value ?? "");
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const cleanName = (value: unknown, fallback: string) => {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return (name || fallback).slice(0, FIELD_NAME_LIMIT);
};

const cleanOptions = (value: unknown) => {
  if (!Array.isArray(value)) return [];
  const options: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const option = item.replace(/\s+/g, " ").trim().slice(0, FIELD_NAME_LIMIT);
    if (!option || options.includes(option)) continue;
    options.push(option);
    if (options.length >= TABLE_SELECT_OPTION_LIMIT) break;
  }
  return options;
};

const cleanOptionColors = (value: unknown, options: string[]): Record<string, TableOptionColor> | undefined => {
  if (!isRecord(value)) return undefined;
  const colors: Record<string, TableOptionColor> = {};
  for (const [name, color] of Object.entries(value)) {
    if (!options.includes(name)) continue;
    if (typeof color !== "string" || !(TABLE_OPTION_COLORS as readonly string[]).includes(color)) continue;
    colors[name] = color as TableOptionColor;
  }
  return Object.keys(colors).length ? colors : undefined;
};

/** Drops config keys that do not belong to the field type and normalizes the ones that do. */
export const normalizeTableField = (field: TableField): TableField => {
  const next: TableField = { id: field.id, name: cleanName(field.name, "字段"), type: field.type };
  if (next.type === "select" || next.type === "multiSelect") {
    next.options = cleanOptions(field.options ?? []);
    next.optionColors = cleanOptionColors(field.optionColors, next.options);
  }
  return next;
};

const numericCellValue = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
};

const clampNumber = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Reads an ISO timestamp from serialized JSON; invalid or oversized values are dropped. */
export const cleanTableRecordTimestamp = (value: unknown) => {
  if (typeof value !== "string") return undefined;
  const timestamp = value.trim();
  if (!timestamp || timestamp.length > 40 || !Number.isFinite(Date.parse(timestamp))) return undefined;
  return timestamp;
};

const cleanAttachment = (value: unknown): TableAttachment | null => {
  if (!isRecord(value) || typeof value.resourceId !== "string" || !ATTACHMENT_ID_PATTERN.test(value.resourceId)) return null;
  const filename = cleanName(value.filename, "attachment");
  const mimeType = typeof value.mimeType === "string" ? value.mimeType.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  const byteSize = typeof value.byteSize === "number" ? value.byteSize : Number(value.byteSize);
  if (!Number.isFinite(byteSize) || byteSize < 0) return null;
  return {
    resourceId: value.resourceId,
    filename,
    mimeType,
    byteSize: Math.min(Math.floor(byteSize), ATTACHMENT_BYTE_LIMIT),
  };
};

export const tableAttachmentUrl = (resourceId: string) =>
  `/api/v1/resources/${encodeURIComponent(resourceId)}/blob`;

export const coerceTableCell = (field: TableField, value: unknown): TableCellValue => {
  if (field.type === "attachment") {
    const items = Array.isArray(value) ? value : [];
    const attachments: TableAttachment[] = [];
    for (const item of items) {
      const attachment = cleanAttachment(item);
      if (!attachment || attachments.some((current) => current.resourceId === attachment.resourceId)) continue;
      attachments.push(attachment);
      if (attachments.length >= TABLE_ATTACHMENT_LIMIT) break;
    }
    return attachments;
  }
  if (field.type === "checkbox") {
    return value === true || value === "true" || value === 1 || value === "1";
  }
  if (field.type === "number") {
    if (value === null || value === undefined || value === "") return null;
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) ? number : null;
  }
  if (field.type === "autoNumber" || tableFieldIsComputed(field.type)) return null;
  if (field.type === "multiSelect") {
    const selected: string[] = [];
    const values = Array.isArray(value) ? value : typeof value === "string" && value ? value.split(/[;,]/) : [];
    for (const item of values) {
      if (typeof item !== "string") continue;
      const option = item.trim().slice(0, FIELD_NAME_LIMIT);
      if (option && (field.options?.includes(option) ?? true) && !selected.includes(option)) selected.push(option);
    }
    return selected;
  }
  if (field.type === "progress") {
    const number = numericCellValue(value);
    return number === null ? null : Math.round(clampNumber(number, 0, 100));
  }
  if (field.type === "rating") {
    const number = numericCellValue(value);
    return number === null ? null : Math.round(clampNumber(number, 0, TABLE_RATING_MAX));
  }
  // Currency keeps the raw amount; percent keeps the raw fraction (0.125 renders as 12.5%).
  if (field.type === "currency" || field.type === "percent") return numericCellValue(value);
  if (Array.isArray(value)) {
    return value.map((item) => cleanAttachment(item)?.filename ?? "").filter(Boolean).join(", ").slice(0, CELL_TEXT_LIMIT);
  }
  if (value === null || value === undefined) return "";
  return String(value).slice(0, CELL_TEXT_LIMIT);
};

const emptyCell = (field: TableField): TableCellValue => coerceTableCell(field, field.type === "checkbox" ? false : null);

export const listTableAttachmentResourceIds = (document: TableDocument | null | undefined) => {
  const ids = new Set<string>();
  if (!document) return ids;
  const fields = document.fields.filter((field) => field.type === "attachment");
  if (!fields.length) return ids;
  for (const record of document.records) {
    for (const field of fields) {
      const value = record.cells[field.id];
      if (!Array.isArray(value) || isTableMultiSelectValue(value)) continue;
      for (const attachment of value) ids.add(attachment.resourceId);
    }
  }
  return ids;
};

const parseField = (value: unknown): TableField | null => {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id || value.id.length > 80) return null;
  if (!TABLE_FIELD_TYPES.includes(value.type as TableFieldType)) return null;
  const type = value.type as TableFieldType;
  const field: TableField = { id: value.id, name: cleanName(value.name, "字段"), type };
  if (type === "select" || type === "multiSelect") {
    field.options = cleanOptions(value.options);
    field.optionColors = cleanOptionColors(value.optionColors, field.options);
  }
  return field;
};

const parseView = (value: unknown, fieldIds: Set<string>): TableView => {
  if (!isRecord(value)) return { filters: [], sort: null };
  const filters: TableFilter[] = [];
  if (Array.isArray(value.filters)) {
    for (const item of value.filters) {
      if (!isRecord(item) || typeof item.fieldId !== "string" || !fieldIds.has(item.fieldId)) continue;
      if (!TABLE_FILTER_OPERATORS.includes(item.operator as TableFilterOperator)) continue;
      const filter: TableFilter = { fieldId: item.fieldId, operator: item.operator as TableFilterOperator };
      if (typeof item.value === "string") filter.value = item.value.slice(0, CELL_TEXT_LIMIT);
      filters.push(filter);
      if (filters.length >= TABLE_VIEW_FILTER_LIMIT) break;
    }
  }
  const sort = isRecord(value.sort)
    && typeof value.sort.fieldId === "string"
    && fieldIds.has(value.sort.fieldId)
    && (value.sort.direction === "asc" || value.sort.direction === "desc")
    ? { fieldId: value.sort.fieldId, direction: value.sort.direction as "asc" | "desc" }
    : null;
  return { filters, sort };
};

const parseTableViewColumns = (value: unknown, byId: Map<string, TableField>) => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const columns: NonNullable<NamedTableView["columns"]> = [];
  for (const column of value) {
    if (!isRecord(column) || typeof column.fieldId !== "string" || !byId.has(column.fieldId)
      || seen.has(column.fieldId)) return null;
    seen.add(column.fieldId);
    const parsed: NonNullable<NamedTableView["columns"]>[number] = { fieldId: column.fieldId };
    if (column.hidden !== undefined) {
      if (typeof column.hidden !== "boolean") return null;
      parsed.hidden = column.hidden;
    }
    if (column.width !== undefined) {
      if (typeof column.width !== "number" || !Number.isFinite(column.width)
        || column.width < TABLE_VIEW_COLUMN_MIN_WIDTH || column.width > TABLE_VIEW_COLUMN_MAX_WIDTH) return null;
      parsed.width = Math.round(column.width);
    }
    columns.push(parsed);
  }
  return columns;
};

const parseNamedTableViews = (value: unknown, fields: TableField[]): NamedTableView[] | null => {
  if (!Array.isArray(value) || value.length === 0) return null;
  const byId = new Map(fields.map((field) => [field.id, field]));
  const fieldIds = new Set(byId.keys());
  const viewIds = new Set<string>();
  const views: NamedTableView[] = [];
  for (const view of value) {
    if (!isRecord(view) || typeof view.id !== "string" || !view.id || viewIds.has(view.id)
      || typeof view.name !== "string" || (!view.name.trim() && view.id !== DEFAULT_TABLE_VIEW_ID)
      || (view.match !== "all" && view.match !== "any") || !Array.isArray(view.filters)
      || view.filters.length > TABLE_VIEW_FILTER_LIMIT || !Array.isArray(view.sorts)) return null;
    viewIds.add(view.id);
    const filters: TableViewFilter[] = [];
    for (const rule of view.filters) {
      if (!isRecord(rule) || typeof rule.fieldId !== "string" || typeof rule.operator !== "string") return null;
      const field = byId.get(rule.fieldId);
      if (!field) return null;
      if (rule.legacy === true) {
        const [filter] = parseView({ filters: [rule] }, fieldIds).filters;
        if (!filter) return null;
        filters.push({ ...filter, legacy: true });
      } else {
        const operator = rule.operator as TableViewOperator;
        const value = typeof rule.value === "string" ? rule.value.slice(0, CELL_TEXT_LIMIT)
          : typeof rule.value === "number" || typeof rule.value === "boolean" ? rule.value : undefined;
        const filter: TypedTableFilter = { fieldId: field.id, operator,
          ...(tableFilterNeedsValue(operator) && value !== undefined ? { value } : {}),
          ...(operator === "between" && typeof rule.endValue === "string" ? { endValue: rule.endValue } : {}),
        };
        if (!isValidTypedTableFilter(field, filter)) return null;
        filters.push(filter);
      }
    }
    const sorts: TableViewSort[] = [];
    const seenSorts = new Set<string>();
    for (const rule of view.sorts) {
      if (!isRecord(rule) || typeof rule.fieldId !== "string" || !byId.has(rule.fieldId)
        || seenSorts.has(rule.fieldId) || (rule.direction !== "asc" && rule.direction !== "desc")) return null;
      seenSorts.add(rule.fieldId);
      sorts.push({ fieldId: rule.fieldId, direction: rule.direction, ...(rule.legacy === true ? { legacy: true } : {}) });
    }
    const columns = parseTableViewColumns(view.columns, byId);
    if (columns === null) return null;
    let groupBy: NamedTableView["groupBy"];
    if (view.groupBy !== undefined) {
      if (!isRecord(view.groupBy) || typeof view.groupBy.fieldId !== "string"
        || !byId.has(view.groupBy.fieldId) || (view.groupBy.direction !== "asc" && view.groupBy.direction !== "desc")) return null;
      const field = byId.get(view.groupBy.fieldId)!;
      if (!TABLE_GROUPABLE_FIELD_TYPES.includes(field.type as (typeof TABLE_GROUPABLE_FIELD_TYPES)[number])) return null;
      groupBy = { fieldId: view.groupBy.fieldId, direction: view.groupBy.direction };
    }
    let layout: TableViewLayout | undefined;
    if (view.layout !== undefined) {
      // Unknown layouts from newer clients degrade to the default grid instead of invalidating the document.
      if (typeof view.layout !== "string") return null;
      if ((TABLE_VIEW_LAYOUTS as readonly string[]).includes(view.layout)) layout = view.layout as TableViewLayout;
    }
    if (layout === "kanban" && !groupBy?.fieldId || groupBy && byId.get(groupBy.fieldId)?.type !== "select" && layout === "kanban") return null;
    views.push({
      id: view.id, name: view.name.trim(), match: view.match, filters, sorts,
      ...(columns ? { columns } : {}),
      ...(groupBy ? { groupBy } : {}),
      ...(layout && layout !== "grid" ? { layout } : {}),
    });
  }
  return views;
};

export const getTableViews = (document: TableDocument): NamedTableView[] => document.schemaVersion !== TABLE_SCHEMA_VERSION
  ? document.views
  : [{
    id: DEFAULT_TABLE_VIEW_ID,
    name: "",
    match: "all",
    filters: document.view.filters.map((filter) => ({ ...filter, legacy: true })),
    sorts: document.view.sort ? [{ ...document.view.sort, legacy: true }] : [],
  }];

const legacyViewProjection = (view: NamedTableView, fields: TableField[]): TableView | null => {
  if (view.match !== "all" || view.sorts.length > 1) return null;
  const filters: TableFilter[] = [];
  for (const { fieldId, operator, value } of view.filters) {
    if (operator !== "contains" && operator !== "eq" && operator !== "empty" && operator !== "notEmpty") return null;
    filters.push({ fieldId, operator, ...(value === undefined ? {} : { value: String(value) }) });
  }
  const [sort] = view.sorts;
  if (sort && !sort.legacy && fields.find((field) => field.id === sort.fieldId)?.type === "select") return null;
  return { filters, sort: sort ? { fieldId: sort.fieldId, direction: sort.direction } : null };
};

/** Record consumers using the v1 API see source rows and only a representable default view. */
export const projectLegacyTableDocument = (document: TableDocument): LegacyTableDocument => {
  if (document.schemaVersion === TABLE_SCHEMA_VERSION) return document;
  return {
    schemaVersion: TABLE_SCHEMA_VERSION, fields: document.fields, records: document.records,
    ...tableEncoding(document),
    view: legacyViewProjection(document.views[0]!, document.fields) ?? { filters: [], sort: null },
  };
};

export const saveTableViews = (document: TableDocument, views: NamedTableView[]): TableDocument => {
  const validated = parseNamedTableViews(views, document.fields);
  if (!validated) throw new Error("Invalid table views");
  const first = validated[0]!;
  const requiresLayoutSchema = validated.some(tableViewHasEnhancedLayout);
  if (!requiresLayoutSchema && document.schemaVersion === TABLE_SCHEMA_VERSION
    && validated.length === 1 && first.id === DEFAULT_TABLE_VIEW_ID && !first.name) {
    const view = legacyViewProjection(first, document.fields);
    if (view) return { ...document, view };
  }
  const schemaVersion = document.schemaVersion === TABLE_LAYOUT_SCHEMA_VERSION || requiresLayoutSchema
    ? TABLE_LAYOUT_SCHEMA_VERSION
    : TABLE_VIEW_SCHEMA_VERSION;
  return { schemaVersion, fields: document.fields, records: document.records, views: validated, ...tableEncoding(document) };
};

type TableDocumentMetadata = { fields: TableField[]; recordCount: number };

const decodeTableDocumentMarker = (markdown: string | null | undefined): string | null => {
  const raw = markdown?.match(TABLE_COMMENT)?.[1];
  if (!raw) return null;
  let encoded = raw;
  if (!BASE64URL_CHARS.test(raw)) {
    encoded = raw.replace(/\s+/g, "");
    if (!BASE64URL_CHARS.test(encoded)) return null;
  }
  try {
    return decodeBase64Url(encoded);
  } catch {
    return null;
  }
};

function readTableDocumentJson(json: string | null, includeRecords: true): TableDocument | null;
function readTableDocumentJson(json: string | null, includeRecords: false): TableDocumentMetadata | null;
function readTableDocumentJson(json: string | null, includeRecords: boolean): TableDocument | TableDocumentMetadata | null {
  if (json === null) return null;
  try {
    const value = JSON.parse(json) as Record<string, unknown>;
    if ((value.schemaVersion !== TABLE_SCHEMA_VERSION && value.schemaVersion !== TABLE_VIEW_SCHEMA_VERSION
      && value.schemaVersion !== TABLE_LAYOUT_SCHEMA_VERSION) || !Array.isArray(value.fields) || value.fields.length < 1) return null;
    const fields: TableField[] = [];
    for (const item of value.fields) {
      const field = parseField(item);
      if (!field || fields.some((current) => current.id === field.id)) return null;
      fields.push(field);
    }
    if (!Array.isArray(value.records)) return null;
    const records: TableRecord[] | null = includeRecords ? [] : null;
    // A malformed JSON cell can shadow toString (including an escaped key)
    // and fail coercion. Keep the old validation for those unusual markers.
    const validateCells = includeRecords || /"toString"|\\u/.test(json);
    const recordIds = new Set<string>();
    for (const item of value.records) {
      if (!isRecord(item) || typeof item.id !== "string" || !item.id || item.id.length > 80 || recordIds.has(item.id)) return null;
      recordIds.add(item.id);
      if (!validateCells) continue;
      const rawCells = isRecord(item.cells) ? item.cells : {};
      if (!records) {
        for (const field of fields) coerceTableCell(field, Object.hasOwn(rawCells, field.id) ? rawCells[field.id] : undefined);
        continue;
      }
      const cells: Record<string, TableCellValue> = Object.fromEntries(fields.map((field) => {
        const raw = Object.hasOwn(rawCells, field.id) ? rawCells[field.id] : undefined;
        return [field.id, value.cellEncoding === "nullable-v1" && raw === null ? null : coerceTableCell(field, raw)];
      }));
      const createdAt = cleanTableRecordTimestamp(item.createdAt);
      const updatedAt = cleanTableRecordTimestamp(item.updatedAt);
      records.push({
        id: item.id, cells,
        ...(createdAt ? { createdAt } : {}),
        ...(updatedAt ? { updatedAt } : {}),
      });
    }
    const metadata = { fields, recordCount: value.records.length };
    if (value.schemaVersion === TABLE_SCHEMA_VERSION) {
      return records ? { schemaVersion: TABLE_SCHEMA_VERSION, fields, records, view: parseView(value.view, new Set(fields.map((field) => field.id))), ...tableEncoding(value) } : metadata;
    }
    const views = parseNamedTableViews(value.views, fields);
    if (!views) return null;
    const schemaVersion = value.schemaVersion;
    if (schemaVersion === TABLE_VIEW_SCHEMA_VERSION && views.some(tableViewHasEnhancedLayout)) return null;
    return records ? { schemaVersion, fields, records, views, ...tableEncoding(value) } : metadata;
  } catch {
    return null;
  }
}

export { readTableDocumentJson as parseTableDocumentJson };
export const parseTableDocument = (markdown: string | null | undefined) => readTableDocumentJson(decodeTableDocumentMarker(markdown), true);
export const parseTableDocumentMetadata = (markdown: string | null | undefined) => readTableDocumentJson(decodeTableDocumentMarker(markdown), false);

export const hasTableDocumentMarker = (markdown: string | null | undefined) =>
  Boolean(markdown?.match(TABLE_COMMENT));

export const stripTableDocumentMarker = (markdown: string | null | undefined) =>
  (markdown ?? "").replace(TABLE_COMMENT, "").trimEnd();

const markdownLabel = (value: string) => value.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");

const attachmentNames = (value: TableCellValue) =>
  Array.isArray(value) && !isTableMultiSelectValue(value) ? value.map((item) => item.filename).filter(Boolean) : [];

const markdownCell = (field: TableField, value: TableCellValue, attachmentUrl = tableAttachmentUrl) => {
  if (field.type === "attachment" && Array.isArray(value) && !isTableMultiSelectValue(value)) {
    return value.map((item) => `[${markdownLabel(item.filename)}](${attachmentUrl(item.resourceId)})`).join(" ");
  }
  if (field.type === "multiSelect") return isTableMultiSelectValue(value) ? value.join("; ") : "";
  if (tableFieldIsNumeric(field.type) || tableFieldIsComputed(field.type)) {
    return tableCellDisplayText(field, value).replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
  }
  if (value === null || value === undefined || value === "") return "";
  const text = field.type === "checkbox" ? (value === true ? "true" : "false") : String(value);
  return text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
};

const markdownRow = (cells: string[]) => `| ${cells.join(" | ")} |`;

export const tableMarkdownHeader = (document: TableDocument) => {
  const header = document.fields.map((field) => markdownCell({ ...field, type: "text" }, field.name) || "字段");
  return `${markdownRow(header)}\n${markdownRow(header.map(() => "---"))}`;
};

export const tableMarkdownRow = (document: TableDocument, record: TableRecord, attachmentUrl?: typeof tableAttachmentUrl) =>
  markdownRow(document.fields.map((field) => markdownCell(field, record.cells[field.id] ?? null, attachmentUrl)));

export const tableFallbackMarkdown = (document: TableDocument) =>
  [tableMarkdownHeader(document), ...document.records.map((record) => tableMarkdownRow(document, record))].join("\n");

export const buildTableDocumentMarkdown = (document: TableDocument) => {
  const fallback = tableFallbackMarkdown(document);
  return {
    fallback,
    markdown: `${fallback}\n\n<!-- ${TABLE_MARKER}:${encodeBase64Url(JSON.stringify(document))} -->`,
  };
};

export const serializeTableDocument = (document: TableDocument) => buildTableDocumentMarkdown(document).markdown;

export const createDefaultTableDocument = (labels: TableSeedLabels = {}): LegacyTableDocument => {
  const nameId = "fld_name";
  const statusId = "fld_status";
  const dateId = "fld_date";
  const notStarted = labels.notStarted ?? "未开始";
  const inProgress = labels.inProgress ?? "进行中";
  const done = labels.done ?? "完成";
  return {
    schemaVersion: TABLE_SCHEMA_VERSION,
    fields: [
      { id: nameId, name: labels.name ?? "名称", type: "text" },
      { id: statusId, name: labels.status ?? "状态", type: "select", options: [notStarted, inProgress, done] },
      { id: dateId, name: labels.date ?? "日期", type: "date" },
    ],
    records: [{
      id: "rec_sample",
      cells: {
        [nameId]: labels.sample ?? "示例记录",
        [statusId]: notStarted,
        [dateId]: "",
      },
    }],
    view: { filters: [], sort: null },
  };
};

const csvCell = (field: TableField, value: TableCellValue) => {
  // CSV keeps raw values (no currency/percent formatting) so exports stay importable.
  const text = field.type === "multiSelect" && isTableMultiSelectValue(value)
    ? value.join("; ")
    : Array.isArray(value)
      ? attachmentNames(value).join("; ")
      : value === null || value === undefined ? "" : value === true ? "true" : value === false ? "false" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"` : text;
};

export const tableDocumentToCsv = (
  document: TableDocument,
  records: TableRecord[] = document.records,
  fields: TableField[] = document.fields,
) => {
  const lines = [
    fields.map((field) => csvCell({ ...field, type: "text" }, field.name)),
    ...records.map((record) => fields.map((field) => csvCell(field, record.cells[field.id] ?? null))),
  ];
  return `\uFEFF${lines.map((line) => line.join(",")).join("\n")}`;
};

const cellSortText = (field: TableField, value: TableCellValue) => {
  if (field.type === "attachment") {
    const names = attachmentNames(value);
    return names.length ? `${String(names.length).padStart(4, "0")} ${names.join(" ")}` : null;
  }
  if (field.type === "multiSelect") return isTableMultiSelectValue(value) && value.length ? value.join(" ") : null;
  if (value === null || value === undefined || value === "") return null;
  if (tableFieldIsNumeric(field.type)) return typeof value === "number" ? value : null;
  if (field.type === "checkbox") return value === true ? 1 : 0;
  return String(value);
};

const matchesFilter = (field: TableField, value: TableCellValue, filter: TableFilter) => {
  if (field.type === "attachment") {
    const names = attachmentNames(value);
    const empty = names.length === 0;
    if (filter.operator === "empty") return empty;
    if (filter.operator === "notEmpty") return !empty;
    const expected = (filter.value ?? "").trim().toLocaleLowerCase();
    if (filter.operator === "eq") return names.some((name) => name.toLocaleLowerCase() === expected);
    return names.some((name) => name.toLocaleLowerCase().includes(expected));
  }
  const empty = field.type === "checkbox" ? value !== true : value === null || value === "";
  if (filter.operator === "empty") return empty;
  if (filter.operator === "notEmpty") return !empty;
  if (filter.operator === "eq") {
    if (tableFieldIsNumeric(field.type)) {
      const expected = Number(filter.value);
      return Number.isFinite(expected) && value === expected;
    }
    if (field.type === "checkbox") return (filter.value === "true") === (value === true);
    return String(value ?? "") === (filter.value ?? "");
  }
  return String(value ?? "").toLocaleLowerCase().includes((filter.value ?? "").trim().toLocaleLowerCase());
};

export const createTableSortKey = (field: TableField, legacy = false) => {
  const options = !legacy && field.type === "select"
    ? new Map((field.options ?? []).map((option, index) => [option, index]))
    : undefined;
  return (value: TableCellValue) => options
    ? typeof value === "string" ? options.get(value) ?? null : null
    : cellSortText(field, value);
};

export type TableRecordGroup = { key: string; records: TableRecord[] };

export const groupTableRecords = (
  document: TableDocument,
  records: TableRecord[],
  group: NamedTableView["groupBy"],
  options: { includeEmpty?: boolean } = {},
): TableRecordGroup[] => {
  if (!group) return [];
  const field = document.fields.find((item) => item.id === group.fieldId);
  if (!field || !TABLE_GROUPABLE_FIELD_TYPES.includes(field.type as (typeof TABLE_GROUPABLE_FIELD_TYPES)[number])) return [];
  const groups = new Map<string, TableRecord[]>();
  if (options.includeEmpty) {
    if (field.type === "select") for (const option of field.options ?? []) groups.set(option, []);
    if (field.type === "checkbox") {
      groups.set("false", []);
      groups.set("true", []);
    }
  }
  const keyFor = (record: TableRecord) => {
    const value = record.cells[field.id] ?? null;
    if (field.type === "checkbox") return value === true ? "true" : "false";
    return typeof value === "string" ? value : "";
  };
  for (const record of records) {
    const key = keyFor(record);
    const groupRecords = groups.get(key);
    if (groupRecords) groupRecords.push(record);
    else groups.set(key, [record]);
  }
  const optionOrder = field.type === "select"
    ? new Map((field.options ?? []).map((option, index) => [option, index]))
    : null;
  const compareKeys = (left: string, right: string) => {
    if (left === "" && right === "") return 0;
    if (left === "") return 1;
    if (right === "") return -1;
    if (optionOrder) {
      const a = optionOrder.get(left) ?? Number.MAX_SAFE_INTEGER;
      const b = optionOrder.get(right) ?? Number.MAX_SAFE_INTEGER;
      if (a !== b) return a - b;
    }
    if (field.type === "checkbox") return Number(left === "true") - Number(right === "true");
    return left.localeCompare(right);
  };
  return [...groups.entries()]
    .sort(([left], [right]) => compareKeys(left, right) * (group.direction === "desc" ? -1 : 1))
    .map(([key, groupRecords]) => ({ key, records: groupRecords }));
};

export const applyTableView = (
  document: TableDocument, records = document.records, view = getTableViews(document)[0]!, now = new Date(),
) => {
  const fields = new Map(document.fields.map((field) => [field.id, field]));
  const week = view.filters.some((filter) => filter.operator === "thisWeek") ? tableViewWeek(now) : undefined;
  const filtered = records.filter((record) => {
    const matches = (filter: TableViewFilter) => {
      const field = fields.get(filter.fieldId);
      if (!field) return filter.legacy === true;
      const value = record.cells[filter.fieldId] ?? null;
      return filter.legacy ? matchesFilter(field, value, filter) : matchesTypedTableFilter(field, value, filter, week);
    };
    return view.filters.length === 0 || (view.match === "all" ? view.filters.every(matches) : view.filters.some(matches));
  });
  const sorts = view.sorts.flatMap((rule) => {
    const field = fields.get(rule.fieldId);
    if (!field) return [];
    return [{ field, direction: rule.direction === "desc" ? -1 : 1, key: createTableSortKey(field, rule.legacy === true) }];
  });
  if (!sorts.length) return filtered;
  return filtered.sort((left, right) => {
    for (const { field, direction, key } of sorts) {
      const a = key(left.cells[field.id] ?? null);
      const b = key(right.cells[field.id] ?? null);
      if (a === null && b === null) continue;
      if (a === null) return 1;
      if (b === null) return -1;
      const compare = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));
      if (compare) return compare * direction;
    }
    return 0;
  });
};

export const addTableField = (document: TableDocument, field: TableField): TableDocument => {
  if (document.fields.length >= TABLE_FIELD_LIMIT || document.fields.some((item) => item.id === field.id)) return document;
  const nextField = normalizeTableField(field);
  return {
    ...document,
    fields: [...document.fields, nextField],
    records: document.records.map((record) => ({ ...record, cells: { ...record.cells, [nextField.id]: emptyCell(nextField) } })),
  };
};

export type TableFieldPatch = Partial<Pick<TableField, "name" | "type" | "options" | "optionColors">>;

export const updateTableField = (document: TableDocument, fieldId: string, patch: TableFieldPatch): TableDocument => {
  const current = document.fields.find((field) => field.id === fieldId);
  if (!current) return document;
  const next = normalizeTableField({
    id: current.id,
    name: patch.name === undefined ? current.name : cleanName(patch.name, current.name),
    type: patch.type ?? current.type,
    options: patch.options ?? current.options,
    optionColors: patch.optionColors ?? current.optionColors,
  });
  const fields = document.fields.map((field) => field.id === fieldId ? next : field);
  const records = document.records.map((record) => ({
    ...record,
    cells: { ...record.cells, [fieldId]: coerceDocumentCell(document, next, record.cells[fieldId]) },
  }));
  if (document.schemaVersion === TABLE_SCHEMA_VERSION) return { ...document, fields, records };
  const views = document.views.map((view) => {
    const groupBy = view.groupBy?.fieldId === fieldId
      && !TABLE_GROUPABLE_FIELD_TYPES.includes(next.type as (typeof TABLE_GROUPABLE_FIELD_TYPES)[number])
      ? undefined
      : view.groupBy;
    // A kanban is only valid while its grouping field exists and stays a single select.
    // Editing any other field must keep the saved layout untouched.
    const groupField = groupBy
      ? groupBy.fieldId === fieldId
        ? next
        : fields.find((field) => field.id === groupBy.fieldId)
      : undefined;
    const layout = view.layout === "kanban" && (!groupBy || groupField?.type !== "select") ? "grid" : view.layout;
    return {
      ...view,
      ...(layout ? { layout } : {}),
      groupBy,
      filters: view.filters.filter((rule) => rule.fieldId !== fieldId || rule.legacy || isValidTypedTableFilter(next, rule)),
    };
  });
  return { ...document, fields, records, views };
};

export const removeTableField = (document: TableDocument, fieldId: string): TableDocument => {
  if (document.fields.length <= 1 || !document.fields.some((field) => field.id === fieldId)) return document;
  const fields = document.fields.filter((field) => field.id !== fieldId);
  const fieldIds = new Set(fields.map((field) => field.id));
  const records = document.records.map((record) => ({
    ...record,
    cells: Object.fromEntries(Object.entries(record.cells).filter(([id]) => fieldIds.has(id))),
  }));
  if (document.schemaVersion !== TABLE_SCHEMA_VERSION) return {
    ...document, fields, records,
    views: document.views.map((view) => ({
      ...view,
      columns: view.columns?.filter((column) => column.fieldId !== fieldId),
      groupBy: view.groupBy?.fieldId === fieldId ? undefined : view.groupBy,
      layout: view.layout === "kanban" && view.groupBy?.fieldId === fieldId ? "grid" : view.layout,
      filters: view.filters.filter((filter) => filter.fieldId !== fieldId),
      sorts: view.sorts.filter((sort) => sort.fieldId !== fieldId),
    })),
  };
  return {
    ...document, fields, records,
    view: {
      filters: document.view.filters.filter((filter) => filter.fieldId !== fieldId),
      sort: document.view.sort?.fieldId === fieldId ? null : document.view.sort,
    },
  };
};

export type AddTableRecordOptions = { id?: string; now?: string };

export const addTableRecord = (
  document: TableDocument,
  idOrOptions: string | AddTableRecordOptions = createTableId("rec"),
  options: { now?: string } = {},
): TableDocument => {
  const requested = typeof idOrOptions === "string" ? { id: idOrOptions, now: options.now } : idOrOptions;
  const id = requested.id ?? createTableId("rec");
  if (document.records.length >= TABLE_RECORD_LIMIT || document.records.some((record) => record.id === id)) return document;
  const timestamp = requested.now ?? options.now ?? new Date().toISOString();
  const cells: Record<string, TableCellValue> = {};
  for (const field of document.fields) cells[field.id] = emptyCell(field);
  return {
    ...document,
    records: [...document.records, { id, cells, createdAt: timestamp, updatedAt: timestamp }],
  };
};

export const updateTableCell = (
  document: TableDocument,
  recordId: string,
  fieldId: string,
  value: unknown,
  options: { now?: string } = {},
): TableDocument => {
  const field = document.fields.find((item) => item.id === fieldId);
  // System and computed cells are projections; writing them would persist values the parser drops.
  if (!field || field.type === "autoNumber" || tableFieldIsComputed(field.type)) return document;
  const timestamp = options.now ?? new Date().toISOString();
  return {
    ...document,
    records: document.records.map((record) => record.id === recordId
      ? { ...record, cells: { ...record.cells, [fieldId]: coerceDocumentCell(document, field, value) }, updatedAt: timestamp }
      : record),
  };
};

export type InsertTableRecordOptions = { id?: string; now?: string; cells?: Record<string, unknown> };

/** Inserts a blank record at `index` (clamped) and copies any provided cell values through validation. */
export const insertTableRecord = (
  document: TableDocument,
  index: number,
  options: InsertTableRecordOptions = {},
): TableDocument => {
  if (document.records.length >= TABLE_RECORD_LIMIT) return document;
  const id = options.id ?? createTableId("rec");
  if (document.records.some((record) => record.id === id)) return document;
  const timestamp = options.now ?? new Date().toISOString();
  const cells: Record<string, TableCellValue> = {};
  for (const field of document.fields) cells[field.id] = emptyCell(field);
  const position = Math.max(0, Math.min(Math.trunc(index), document.records.length));
  const inserted: TableDocument = {
    ...document,
    records: [
      ...document.records.slice(0, position),
      { id, cells, createdAt: timestamp, updatedAt: timestamp },
      ...document.records.slice(position),
    ],
  };
  if (!options.cells) return inserted;
  return Object.entries(options.cells).reduce(
    (current, [fieldId, value]) => updateTableCell(current, id, fieldId, value, { now: timestamp }),
    inserted,
  );
};

/** Copies every storable cell of `recordId` into a new record placed right after it. */
export const duplicateTableRecord = (
  document: TableDocument,
  recordId: string,
  options: { id?: string; now?: string } = {},
): TableDocument => {
  const index = document.records.findIndex((record) => record.id === recordId);
  if (index < 0) return document;
  const source = document.records[index]!;
  const cells: Record<string, unknown> = {};
  for (const field of document.fields) {
    if (field.type === "autoNumber" || tableFieldIsComputed(field.type)) continue;
    cells[field.id] = source.cells[field.id];
  }
  return insertTableRecord(document, index + 1, { ...options, cells });
};

export const removeTableRecord = (document: TableDocument, recordId: string): TableDocument => ({
  ...document,
  records: document.records.filter((record) => record.id !== recordId),
});

export const replaceTableView = (document: LegacyTableDocument, view: TableView): LegacyTableDocument => ({
  ...document,
  view: parseView(view, new Set(document.fields.map((field) => field.id))),
});

export const getTableSummary = (markdown: string | null | undefined): {
  structuredTable: boolean;
  tablePreview?: TableSummaryPreview;
} => {
  const document = parseTableDocumentMetadata(markdown);
  if (!document) return { structuredTable: false };
  return {
    structuredTable: true,
    tablePreview: {
      fieldCount: document.fields.length,
      recordCount: document.recordCount,
      fieldNames: document.fields.map((field) => field.name).filter(Boolean).slice(0, 4),
    },
  };
};
