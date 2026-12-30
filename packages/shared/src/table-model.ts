import { Base64 } from "js-base64";
import { normalizeSourceModifiedAt } from "./resource-timestamps";
import type { Formula, TableFunction, TableRule } from "./table-formula";
import type { TableHistory } from "./table-history";
import type { TableSelectColor } from "./table-select-color";
import {
  DEFAULT_TABLE_VIEW_ID,
  TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_LAYOUT_SCHEMA_VERSION,
  TABLE_OPTION_LIMIT,
  TABLE_VIEW_SCHEMA_VERSION,
  type NamedTableView,
  type TableViewColumn,
} from "./table-view";

export const TABLE_SCHEMA_VERSION = 1 as const;
export const TABLE_FIELD_LIMIT = 40;
export const LEGACY_TABLE_HYDRATION_LIMIT = 2000;
export const TABLE_RECORD_LIMIT = 20000;
export const TABLE_VERSION_WINDOW_CHANGES = 5000;
export const TABLE_VERSION_WINDOW_DAYS = 30;
export const TABLE_FIELD_TYPES = ["text", "number", "checkbox", "date", "datetime", "select", "multiSelect", "url", "attachment"] as const;
export const TABLE_FILTER_OPERATORS = ["contains", "eq", "empty", "notEmpty"] as const;
export const TABLE_ATTACHMENT_LIMIT = 10;
export const TABLE_ATTACHMENT_FILTER_OPERATORS = ["empty", "notEmpty"] as const;

export type TableFieldType = (typeof TABLE_FIELD_TYPES)[number];
export type TableFilterOperator = (typeof TABLE_FILTER_OPERATORS)[number];
export type TableAttachment = {
  resourceId: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  sourceModifiedAt?: string | null;
};
export type TableCellValue = string | number | boolean | null | string[] | TableAttachment[];
export const isSelectLikeFieldType = (type: TableFieldType): boolean => type === "select" || type === "multiSelect";
export const isDateLikeFieldType = (type: TableFieldType): type is "date" | "datetime" => type === "date" || type === "datetime";

const formatLocalTableDate = (now: Date) =>
  `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

export const defaultAutoFillDateValue = (type: "date" | "datetime", now = new Date()): string =>
  type === "datetime" ? now.toISOString() : formatLocalTableDate(now);

export type TableField = {
  id: string;
  name: string;
  type: TableFieldType;
  options?: string[];
  optionColors?: Record<string, TableSelectColor>;
  page?: boolean;
  trackHistory?: boolean;
  autoFillNow?: boolean;
};

export type TableRecord = {
  id: string;
  cells: Record<string, TableCellValue>;
};

export type TableQueryRequest = {
  view: {
    match: "all" | "any";
    filters: unknown[];
    sorts: unknown[];
  };
  revision?: number;
  cursor?: string;
  week?: [string, string];
  includeTotal?: boolean;
};

export type TableQueryPage = {
  revision: number;
  schemaRevision: number;
  generation: string | null;
  positions: number[];
  sourceRowCount: number;
  matchedRowCount?: number;
  header: TableDocument;
  records: TableRecord[];
  next: string | null;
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

export type TableData = {
  functions?: TableFunction[];
  history?: TableHistory;
  historyRef?: number;
  historySince?: number;
  fields: TableField[];
  records: TableRecord[];
  cellEncoding?: "nullable-v1";
  rules?: TableRule[];
  computed?: Record<string, Formula>;
};
export type LegacyTableDocument = TableData & { schemaVersion: typeof TABLE_SCHEMA_VERSION; view: TableView };
export type NamedViewTableDocument = TableData & { schemaVersion: typeof TABLE_VIEW_SCHEMA_VERSION | typeof TABLE_LAYOUT_SCHEMA_VERSION | typeof TABLE_ENGINE_SCHEMA_VERSION; views: NamedTableView[] };
export type TableDocument = LegacyTableDocument | NamedViewTableDocument;
export type TableDocumentMetadata = Pick<TableData, "fields" | "computed"> & { recordCount: number };

export const tableEncoding = (document: { cellEncoding?: unknown }) => document.cellEncoding === "nullable-v1"
  ? { cellEncoding: "nullable-v1" as const } : {};

export type TableSeedLabels = {
  name?: string;
  status?: string;
  date?: string;
  effort?: string;
  cover?: string;
  sample?: string;
  sampleRows?: readonly [string, string, string];
  notStarted?: string;
  inProgress?: string;
  done?: string;
};

export type TableSummaryPreview = {
  fieldCount: number;
  recordCount: number;
  fieldNames: string[];
};

export const TABLE_MARKER = "edgeever-table-v1";
export const TABLE_COMMENT = new RegExp(`<!--\\s*${TABLE_MARKER}:([\\s\\S]*?)\\s*-->`);
export const FIELD_NAME_LIMIT = 80;
export const CELL_TEXT_LIMIT = 2000;
const ATTACHMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const ATTACHMENT_BYTE_LIMIT = 1024 * 1024 * 1024;

export const BASE64URL_CHARS = /^[A-Za-z0-9_-]+$/;
type NativeBase64Bytes = Uint8Array<ArrayBuffer> & { toBase64?: (options: { alphabet: "base64url"; omitPadding: true }) => string };
const nativeBase64 = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string, options: { alphabet: "base64url" }) => Uint8Array<ArrayBuffer> };
const tableEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
const tableDecoder = typeof TextDecoder === "function" ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }) : null;
const base64Url = { alphabet: "base64url" } as const;

export const encodeBase64Url = (value: string) =>
  tableEncoder && typeof (Uint8Array.prototype as NativeBase64Bytes).toBase64 === "function"
    ? (tableEncoder.encode(value) as NativeBase64Bytes).toBase64!({ ...base64Url, omitPadding: true })
    : Base64.encodeURI(value);

export const decodeBase64Url = (value: string) => {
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

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const cleanName = (value: unknown, fallback: string) => {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return (name || fallback).slice(0, FIELD_NAME_LIMIT);
};

export const cleanOptions = (value: unknown) => {
  if (!Array.isArray(value)) return [];
  const options: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const option = item.replace(/\s+/g, " ").trim().slice(0, FIELD_NAME_LIMIT);
    if (!option || options.includes(option)) continue;
    options.push(option);
    if (options.length >= TABLE_OPTION_LIMIT) break;
  }
  return options;
};

export const cleanAttachment = (value: unknown): TableAttachment | null => {
  if (!isRecord(value) || typeof value.resourceId !== "string" || !ATTACHMENT_ID_PATTERN.test(value.resourceId)) return null;
  const filename = cleanName(value.filename, "attachment");
  const mimeType = typeof value.mimeType === "string" ? value.mimeType.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  const byteSize = typeof value.byteSize === "number" ? value.byteSize : Number(value.byteSize);
  if (!Number.isFinite(byteSize) || byteSize < 0) return null;
  const sourceModifiedAt = normalizeSourceModifiedAt(value.sourceModifiedAt);
  return {
    resourceId: value.resourceId,
    filename,
    mimeType,
    byteSize: Math.min(Math.floor(byteSize), ATTACHMENT_BYTE_LIMIT),
    ...(sourceModifiedAt ? { sourceModifiedAt } : {}),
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
  if (field.type === "multiSelect") {
    if (Array.isArray(value)) return cleanOptions(value);
    if (typeof value === "string" && value.trim()) return cleanOptions(value.split(/[,，]/));
    return [];
  }
  if (field.type === "checkbox") {
    return value === true || value === "true" || value === 1 || value === "1";
  }
  if (field.type === "number") {
    if (value === null || value === undefined || value === "") return null;
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) ? number : null;
  }
  if (Array.isArray(value)) {
    const texts = value.map((item) => typeof item === "string" ? item : (cleanAttachment(item)?.filename ?? "")).filter(Boolean);
    return (field.type === "select" ? (texts[0] ?? "") : texts.join(", ")).slice(0, CELL_TEXT_LIMIT);
  }
  if (value === null || value === undefined) return "";
  return String(value).slice(0, CELL_TEXT_LIMIT);
};

export const coerceDocumentCell = (document: TableDocument, field: TableField, value: unknown) =>
  document.cellEncoding === "nullable-v1" && value === null ? null : coerceTableCell(field, value);

export const emptyCell = (field: TableField): TableCellValue => coerceTableCell(field, field.type === "checkbox" ? false : null);

export const hasTableFieldValues = (document: TableDocument, fieldId: string): boolean => {
  const field = document.fields.find((item) => item.id === fieldId);
  if (!field) return false;
  return document.records.some((record) => {
    const value = record.cells[fieldId];
    if (field.type === "attachment" || field.type === "multiSelect") return Array.isArray(value) && value.length > 0;
    if (field.type === "checkbox") return value === true;
    return value !== null && value !== undefined && value !== "";
  });
};

export const clearTableFieldCells = (document: TableDocument, fieldId: string): TableDocument => {
  const field = document.fields.find((item) => item.id === fieldId);
  if (!field) return document;
  const blank = emptyCell(field);
  return {
    ...document,
    records: document.records.map((record) => ({
      ...record,
      cells: { ...record.cells, [fieldId]: Array.isArray(blank) ? [] : blank },
    })),
  };
};

export const listTableAttachmentResourceIds = (document: TableDocument | null | undefined) => {
  const ids = new Set<string>();
  if (!document) return ids;
  const fields = document.fields.filter((field) => field.type === "attachment");
  if (!fields.length) return ids;
  for (const record of document.records) {
    for (const field of fields) {
      const value = record.cells[field.id];
      if (!Array.isArray(value)) continue;
      for (const attachment of value) if (typeof attachment !== "string") ids.add(attachment.resourceId);
    }
  }
  return ids;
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

/** Append fields created since this view was last arranged in schema order. */
export function getTableViewColumns(fields: TableField[], view?: NamedTableView): TableViewColumn[] {
  const columns = view?.columns ?? [];
  const configured = new Set(columns.map(column => column.fieldId));
  return [...columns, ...fields.filter(field => !configured.has(field.id)).map(field => ({ fieldId: field.id }))];
}

export const tableFormFields = ({ fields, computed }: Pick<TableData, "fields" | "computed">) =>
  computed ? fields.filter(field => !Object.hasOwn(computed, field.id)) : fields;

export const getTablePageField = (table: { fields: TableField[] } | null | undefined): TableField | null =>
  table?.fields.find((field) => field.type === "text" && field.page === true) ?? null;

export const attachmentNames = (value: TableCellValue) =>
  Array.isArray(value) ? value.map((item) => typeof item === "string" ? item : item.filename).filter(Boolean) : [];
