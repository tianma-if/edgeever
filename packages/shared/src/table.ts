import { appendTableHistory, clearTableHistory, parseTableHistory, type TableHistory, type TableHistoryContext } from "./table-history";
export * from "./table-history";
import { createClientUuid } from "./client-id";
import { Base64 } from "js-base64";
import {
  isTableTimestamp, validFormulaShape, isTableFunction, type TableFunction, historyFunctions, formulaUnaryOps, formulaBinaryOps, engineOnlyFormulaOps,
  applyTableRules, calculationFields, checkFormulaDependencies, checkCalculationTypes, evaluateFormula, type Formula, type TableRule,
} from "./table-formula";
export * from "./table-formula";
import {
  cleanTableSelectOptionColors,
  type TableSelectColor,
} from "./table-select-color";
export * from "./table-select-color";
import {
  DEFAULT_TABLE_VIEW_ID, TABLE_VIEW_SCHEMA_VERSION, TABLE_LAYOUT_SCHEMA_VERSION, TABLE_ENGINE_SCHEMA_VERSION, TABLE_VIEW_FILTER_LIMIT,
  TABLE_OPTION_LIMIT, isOptionList, isOptionListOperator, isValidTypedTableFilter, matchesTypedTableFilter, tableViewWeek, tableFilterNeedsValue,
  TABLE_MIN_FIELD_WIDTH, TABLE_MAX_FIELD_WIDTH, TABLE_ROW_HEIGHTS,
  TABLE_GALLERY_CARD_SIZES, TABLE_GALLERY_COVER_FITS, TABLE_CHART_TYPES, TABLE_CHART_AGGREGATIONS, TABLE_CHART_DATE_GRANULARITIES,
  isChartGroupFieldType, tableViewLayoutRequiredFieldIds,
  type TableViewColumn, type TableViewLayout, type NamedTableView, type TableViewFilter, type TableViewOperator, type TableViewSort, type TypedTableFilter,
} from "./table-view";
import { eligibleSummaryTypesForField, isTableSummaryType } from "./table-summary";
import { isGroupableTableFieldType } from "./table-group";

export * from "./table-view";
export * from "./table-capabilities";
export * from "./table-summary";
export * from "./table-group";
export * from "./table-search";
export * from "./table-row-ops";

export const TABLE_SCHEMA_VERSION = 1 as const;
export const TABLE_FIELD_LIMIT = 40;
export const TABLE_RECORD_LIMIT = 2000;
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

type TableData = { functions?: TableFunction[]; history?: TableHistory; historyRef?: number; historySince?: number; fields: TableField[]; records: TableRecord[]; cellEncoding?: "nullable-v1"; rules?: TableRule[]; computed?: Record<string, Formula> };
export type LegacyTableDocument = TableData & { schemaVersion: typeof TABLE_SCHEMA_VERSION; view: TableView };
export type NamedViewTableDocument = TableData & { schemaVersion: typeof TABLE_VIEW_SCHEMA_VERSION | typeof TABLE_LAYOUT_SCHEMA_VERSION | typeof TABLE_ENGINE_SCHEMA_VERSION; views: NamedTableView[] };
export type TableDocument = LegacyTableDocument | NamedViewTableDocument;

const tableEncoding = (document: { cellEncoding?: unknown }) => document.cellEncoding === "nullable-v1"
  ? { cellEncoding: "nullable-v1" as const } : {};
const coerceDocumentCell = (document: TableDocument, field: TableField, value: unknown) =>
  document.cellEncoding === "nullable-v1" && value === null ? null : coerceTableCell(field, value);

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
    if (options.length >= TABLE_OPTION_LIMIT) break;
  }
  return options;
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

const emptyCell = (field: TableField): TableCellValue => coerceTableCell(field, field.type === "checkbox" ? false : null);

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

function parseTableCalculations(value: Record<string, unknown>, fields: TableField[]): Pick<TableData, "computed" | "rules"> | null {
  if (value.computed === undefined && value.rules === undefined) return {};
  const ids = new Set(fields.map(field => field.id));
  const known = (id: unknown) => typeof id === "string" && ids.has(id);
  function valid(node: unknown, variables?: Set<string>): boolean {
    if (node === null || typeof node === "string" || typeof node === "boolean" || typeof node === "number") return true;
    if (!isRecord(node)) return false;
    if ("call" in node) return value.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION && isTableFunction(node.call)
      && Array.isArray(value.functions) && value.functions.some(fn => JSON.stringify(fn) === JSON.stringify(node.call))
      && Array.isArray(node.args) && node.args.length === node.call.parameters.length && node.args.every(item => valid(item, variables));
    if ("history" in node) return value.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION && known(node.fieldId)
      && historyFunctions.some(name => name === node.history) && (["HISTORY_LOG", "STATUS_PATH", "CHANGE_COUNT"].includes(String(node.history)) || typeof node.match === "string");
    if ("triggerTime" in node) return !!variables && node.triggerTime === true;
    if ("today" in node) return value.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION && node.today === true;
    if ("variable" in node) return typeof node.variable === "string" && !!variables?.has(node.variable);
    if ("field" in node) return known(node.field) && (node.previous === undefined || (!!variables && typeof node.previous === "boolean"));
    if (node.op === "in" || node.op === "notIn") {
      const ref = node.value;
      return value.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION && isOptionList(node.values)
        && isRecord(ref) && fields.some(field => field.id === ref.field && field.type === "select") && valid(ref, variables);
    }
    if (typeof node.op === "string" && (formulaUnaryOps as readonly string[]).includes(node.op)) {
      return (!engineOnlyFormulaOps.has(node.op) || value.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION) && valid(node.value, variables);
    }
    if (node.op === "if") return valid(node.condition, variables) && valid(node.yes, variables) && valid(node.no, variables);
    return typeof node.op === "string" && (formulaBinaryOps as readonly string[]).includes(node.op)
      && (!engineOnlyFormulaOps.has(node.op) || value.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION)
      && valid(node.left, variables) && valid(node.right, variables);
  }
  const config: Pick<TableData, "computed" | "rules"> = {};
  if (value.computed !== undefined) {
    if (!isRecord(value.computed) || !Object.entries(value.computed).every(([id, expression]) => known(id) && validFormulaShape(expression) && valid(expression))) return null;
    config.computed = value.computed as Record<string, Formula>;
    checkFormulaDependencies(config.computed);
  }
  if (value.rules !== undefined) {
    if (!Array.isArray(value.rules)) return null;
    for (const rule of value.rules) {
      const variables = new Set<string>();
      if (!isRecord(rule) || (rule.cascade !== undefined && (typeof rule.cascade !== "boolean" || value.schemaVersion !== TABLE_ENGINE_SCHEMA_VERSION)) || (rule.trigger !== "create" && (!isRecord(rule.trigger) || !known(rule.trigger.field)))
        || !validFormulaShape(rule.condition) || !valid(rule.condition, variables) || !Array.isArray(rule.actions)) return null;
      for (const action of rule.actions) {
        if (!isRecord(action) || !validFormulaShape(action.value) || !valid(action.value, variables)) return null;
        if ("variable" in action) {
          if (typeof action.variable !== "string" || !action.variable.trim()) return null;
          variables.add(action.variable);
        } else if (!known(action.field) || Object.hasOwn(config.computed ?? {}, String(action.field))) return null;
      }
    }
    config.rules = value.rules;
  }
  return config;
}

const parseField = (value: unknown): TableField | null => {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id || value.id.length > 80) return null;
  if (!TABLE_FIELD_TYPES.includes(value.type as TableFieldType)) return null;
  const type = value.type as TableFieldType;
  const field: TableField = { id: value.id, name: cleanName(value.name, "字段"), type };
  if (typeof value.trackHistory === "boolean") field.trackHistory = value.trackHistory;
  if (type === "text" && typeof value.page === "boolean") field.page = value.page;
  if (isDateLikeFieldType(type) && value.autoFillNow === true) field.autoFillNow = true;
  if (isSelectLikeFieldType(type)) {
    field.options = cleanOptions(value.options);
    const optionColors = cleanTableSelectOptionColors(value.optionColors, field.options);
    if (optionColors) field.optionColors = optionColors;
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
          ...(isOptionListOperator(operator) ? { values: rule.values as string[] } :
            tableFilterNeedsValue(operator) && value !== undefined ? { value } : {}),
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
    const parsed: NamedTableView = { id: view.id, name: view.name.trim(), match: view.match, filters, sorts };
    if (view.rowHeight !== undefined) {
      const height = TABLE_ROW_HEIGHTS.find(value => value === view.rowHeight);
      if (!height) return null;
      parsed.rowHeight = height;
    }
    if (view.columns !== undefined) {
      if (!Array.isArray(view.columns) || view.columns.length > fields.length) return null;
      const columns: TableViewColumn[] = [];
      const seen = new Set<string>();
      for (const column of view.columns) {
        if (!isRecord(column) || typeof column.fieldId !== "string" || !fieldIds.has(column.fieldId) || seen.has(column.fieldId)) return null;
        const width = column.width;
        if (width !== undefined && (typeof width !== "number" || !Number.isInteger(width)
          || width < TABLE_MIN_FIELD_WIDTH || width > TABLE_MAX_FIELD_WIDTH)) return null;
        if ((column.hidden !== undefined && typeof column.hidden !== "boolean")
          || (column.freezeEnd !== undefined && typeof column.freezeEnd !== "boolean")
          || (column.summary !== undefined && !isTableSummaryType(column.summary))
          || (column.freezeEnd && (column.hidden || columns.some(item => item.freezeEnd)))) return null;
        seen.add(column.fieldId);
        columns.push({ fieldId: column.fieldId, ...(column.hidden && { hidden: true }),
          ...(column.freezeEnd && { freezeEnd: true }), ...(width !== undefined ? { width } : {}),
          ...(column.summary && column.summary !== "none" ? { summary: column.summary } : {}) });
      }
      if (columns.length === fields.length && columns.every(column => column.hidden)) return null;
      if (columns.length) parsed.columns = columns;
    }
    if (view.groupBy !== undefined) {
      if (!isRecord(view.groupBy) || typeof view.groupBy.fieldId !== "string") return null;
      const groupField = byId.get(view.groupBy.fieldId);
      if (!groupField || !isGroupableTableFieldType(groupField.type)) return null;
      if (view.groupBy.direction !== undefined && view.groupBy.direction !== "asc" && view.groupBy.direction !== "desc") return null;
      parsed.groupBy = { fieldId: view.groupBy.fieldId, ...(view.groupBy.direction ? { direction: view.groupBy.direction } : {}) };
    }
    const layout = view.layout;
    if (layout !== undefined) {
      if (!isRecord(layout) || typeof layout.type !== "string") return null;
      if (layout.type === "board" || layout.type === "calendar") {
        if (typeof layout.fieldId !== "string") return null;
        if (byId.get(layout.fieldId)?.type !== (layout.type === "board" ? "select" : "date")) return null;
        parsed.layout = { type: layout.type, fieldId: layout.fieldId };
      } else if (layout.type === "list") {
        parsed.layout = { type: "list" };
      } else if (layout.type === "gallery") {
        const nextLayout: Extract<TableViewLayout, { type: "gallery" }> = { type: "gallery" };
        if (layout.coverFieldId !== undefined) {
          if (typeof layout.coverFieldId !== "string" || byId.get(layout.coverFieldId)?.type !== "attachment") return null;
          nextLayout.coverFieldId = layout.coverFieldId;
        }
        if (layout.cardSize !== undefined) {
          const cardSize = TABLE_GALLERY_CARD_SIZES.find((size) => size === layout.cardSize);
          if (!cardSize) return null;
          nextLayout.cardSize = cardSize;
        }
        if (layout.coverFit !== undefined) {
          const coverFit = TABLE_GALLERY_COVER_FITS.find((fit) => fit === layout.coverFit);
          if (!coverFit) return null;
          nextLayout.coverFit = coverFit;
        }
        parsed.layout = nextLayout;
      } else if (layout.type === "chart") {
        const chartType = TABLE_CHART_TYPES.find((kind) => kind === layout.chartType);
        const aggregation = TABLE_CHART_AGGREGATIONS.find((agg) => agg === layout.aggregation);
        if (!chartType || !aggregation || typeof layout.groupFieldId !== "string") return null;
        const groupField = byId.get(layout.groupFieldId);
        if (!groupField || !isChartGroupFieldType(groupField.type)) return null;
        const nextLayout: Extract<TableViewLayout, { type: "chart" }> = {
          type: "chart",
          chartType,
          groupFieldId: layout.groupFieldId,
          aggregation,
        };
        if (aggregation === "count") {
          if (layout.valueFieldId !== undefined) return null;
        } else {
          if (typeof layout.valueFieldId !== "string" || byId.get(layout.valueFieldId)?.type !== "number") return null;
          nextLayout.valueFieldId = layout.valueFieldId;
        }
        if (layout.dateGranularity !== undefined) {
          const dateGranularity = TABLE_CHART_DATE_GRANULARITIES.find((unit) => unit === layout.dateGranularity);
          if (!dateGranularity || (groupField.type !== "date" && groupField.type !== "datetime")) return null;
          nextLayout.dateGranularity = dateGranularity;
        }
        parsed.layout = nextLayout;
      } else {
        return null;
      }
    }
    views.push(parsed);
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

/** Append fields created since this view was last arranged in schema order. */
export function getTableViewColumns(fields: TableField[], view?: NamedTableView): TableViewColumn[] {
  const columns = view?.columns ?? [];
  const configured = new Set(columns.map(column => column.fieldId));
  return [...columns, ...fields.filter(field => !configured.has(field.id)).map(field => ({ fieldId: field.id }))];
}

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
  if (document.schemaVersion === TABLE_SCHEMA_VERSION && !first.layout && !first.columns && !first.rowHeight && !first.groupBy && validated.length === 1 && first.id === DEFAULT_TABLE_VIEW_ID && !first.name) {
    const view = legacyViewProjection(first, document.fields);
    if (view) return { ...document, view };
  }
  const schemaVersion = document.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION ? TABLE_ENGINE_SCHEMA_VERSION
    : document.schemaVersion === TABLE_LAYOUT_SCHEMA_VERSION || validated.some(view => view.layout) ? TABLE_LAYOUT_SCHEMA_VERSION : TABLE_VIEW_SCHEMA_VERSION;
  return { schemaVersion, fields: document.fields, records: document.records, views: validated, ...tableEncoding(document),
    ...(document.rules && { rules: document.rules }), ...(document.computed && { computed: document.computed }),
    ...(document.functions && { functions: document.functions }),
    ...(document.history && { history: document.history }), ...(document.historyRef !== undefined && { historyRef: document.historyRef }),
    ...(document.historySince !== undefined && { historySince: document.historySince }) };
};

type TableDocumentMetadata = Pick<TableData, "fields" | "computed"> & { recordCount: number };

export const tableFormFields = ({ fields, computed }: Pick<TableData, "fields" | "computed">) =>
  computed ? fields.filter(field => !Object.hasOwn(computed, field.id)) : fields;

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
    if ((value.schemaVersion !== TABLE_SCHEMA_VERSION && value.schemaVersion !== TABLE_VIEW_SCHEMA_VERSION && value.schemaVersion !== TABLE_LAYOUT_SCHEMA_VERSION && value.schemaVersion !== TABLE_ENGINE_SCHEMA_VERSION)
      || !Array.isArray(value.fields) || value.fields.length < 1) return null;
    const fields: TableField[] = [];
    let hasPageField = false;
    for (const item of value.fields) {
      const field = parseField(item);
      if (!field || fields.some((current) => current.id === field.id)) return null;
      if (field.type === "datetime" && Number(value.schemaVersion) < TABLE_LAYOUT_SCHEMA_VERSION) return null;
      if (field.page === true) {
        if (hasPageField) delete field.page;
        else hasPageField = true;
      }
      if (field.trackHistory !== undefined && value.schemaVersion !== TABLE_ENGINE_SCHEMA_VERSION) return null;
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
      records.push({ id: item.id, cells });
    }
    const metadata = { fields, recordCount: value.records.length };
    if ((value.rules !== undefined || value.computed !== undefined) && Number(value.schemaVersion) < TABLE_LAYOUT_SCHEMA_VERSION) return null;
    if (value.schemaVersion === TABLE_SCHEMA_VERSION) {
      return records ? { schemaVersion: TABLE_SCHEMA_VERSION, fields, records, view: parseView(value.view, new Set(fields.map((field) => field.id))), ...tableEncoding(value) } : metadata;
    }
    const views = parseNamedTableViews(value.views, fields);
    if (!views) return null;
    if (value.schemaVersion === TABLE_VIEW_SCHEMA_VERSION && views.some(view => view.layout)) return null;
    if ((value.history !== undefined || value.historyRef !== undefined || value.historySince !== undefined) && value.schemaVersion !== TABLE_ENGINE_SCHEMA_VERSION) return null;
    if (value.historyRef !== undefined && (!Number.isSafeInteger(value.historyRef) || Number(value.historyRef) < 0)) return null;
    if (value.historySince !== undefined && (value.historyRef === undefined || !Number.isSafeInteger(value.historySince)
      || Number(value.historySince) < 0 || Number(value.historySince) > Number(value.historyRef))) return null;
    if (value.functions !== undefined && (value.schemaVersion !== TABLE_ENGINE_SCHEMA_VERSION || !Array.isArray(value.functions)
      || !value.functions.every(isTableFunction) || new Set(value.functions.map(fn => fn.name + "@" + fn.version)).size !== value.functions.length)) return null;
    const functions = value.functions ? { functions: value.functions as TableFunction[] } : {};
    const history = value.history === undefined ? {} : { history: parseTableHistory(value.history) };
    const historyRef = value.historyRef === undefined ? {} : { historyRef: Number(value.historyRef) };
    const historySince = value.historySince === undefined ? {} : { historySince: Number(value.historySince) };
    const config = parseTableCalculations(value, fields);
    if (!config) return null;
    return records ? { schemaVersion: value.schemaVersion, fields, records, views, ...tableEncoding(value), ...config, ...functions, ...history, ...historyRef, ...historySince }
      : config.computed ? { ...metadata, computed: config.computed } : metadata;
  } catch {
    return null;
  }
}

export { readTableDocumentJson as parseTableDocumentJson };
export const parseTableDocument = (markdown: string | null | undefined) => readTableDocumentJson(decodeTableDocumentMarker(markdown), true);
export const parseTableDocumentMetadata = (markdown: string | null | undefined) => readTableDocumentJson(decodeTableDocumentMarker(markdown), false);

// Canonical markers put fields before records. A wide or differently ordered
// header needs the full legacy parser instead of a guess from a truncated field.
export const tablePageEntryFromPrefix = (prefix: string): boolean | null => {
  if (prefix.includes("-->")) return Boolean(getTablePageField(parseTableDocumentMetadata(prefix)));
  const start = `<!-- ${TABLE_MARKER}:`;
  if (!prefix.startsWith(start)) return null;
  try {
    const raw = prefix.slice(start.length);
    const json = decodeBase64Url(raw.slice(0, raw.length - raw.length % 4));
    const end = json.indexOf(',"records":[');
    if (end < 0) return null;
    const header = JSON.parse(json.slice(0, end) + "}");
    if (![TABLE_SCHEMA_VERSION, TABLE_VIEW_SCHEMA_VERSION, TABLE_LAYOUT_SCHEMA_VERSION, TABLE_ENGINE_SCHEMA_VERSION].includes(header.schemaVersion)
      || !Array.isArray(header.fields)) return null;
    const fields = header.fields.map(parseField);
    if (fields.includes(null)) return null;
    return Boolean(getTablePageField({ fields }));
  } catch {
    return null;
  }
};

export const hasTableDocumentMarker = (markdown: string | null | undefined) =>
  Boolean(markdown?.match(TABLE_COMMENT));

export const stripTableDocumentMarker = (markdown: string | null | undefined) =>
  (markdown ?? "").replace(TABLE_COMMENT, "").trimEnd();

const markdownLabel = (value: string) => value.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");

const attachmentNames = (value: TableCellValue) =>
  Array.isArray(value) ? value.map((item) => typeof item === "string" ? item : item.filename).filter(Boolean) : [];

const markdownCell = (field: TableField, value: TableCellValue, attachmentUrl = tableAttachmentUrl) => {
  if (field.type === "attachment" && Array.isArray(value)) {
    return value.filter((item): item is TableAttachment => typeof item !== "string").map((item) => `[${markdownLabel(item.filename)}](${attachmentUrl(item.resourceId)})`).join(" ");
  }
  if (field.type === "multiSelect" && Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string").join(", ").replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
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

export function tableDisplayRecord(document: TableDocument, record: TableRecord): TableRecord {
  const { computed } = document;
  if (!computed || !Object.keys(computed).length) return record;
  const cells = { ...record.cells };
  for (const field of Object.keys(computed)) {
    try { cells[field] = evaluateFormula({ field }, record, computed, undefined, document.history); }
    catch (error) { cells[field] = String(error); }
  }
  return { ...record, cells };
}

export const tableMarkdownRow = (document: TableDocument, record: TableRecord, attachmentUrl?: typeof tableAttachmentUrl) => {
  const { cells } = tableDisplayRecord(document, record);
  return markdownRow(document.fields.map((field) => markdownCell(field, cells[field.id] ?? null, attachmentUrl)));
};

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

const formatSeedDay = (base: Date, offsetDays: number) => {
  const target = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-${String(target.getDate()).padStart(2, "0")}`;
};

/**
 * Richer starter table for interactive UI creation so every view (table, board,
 * calendar, gallery, list, chart) immediately demonstrates its purpose out of the box.
 */
export const createStarterTableDocument = (labels: TableSeedLabels = {}, now = new Date()): LegacyTableDocument => {
  const nameId = "fld_name";
  const statusId = "fld_status";
  const dateId = "fld_date";
  const effortId = "fld_effort";
  const coverId = "fld_cover";
  const notStarted = labels.notStarted ?? "未开始";
  const inProgress = labels.inProgress ?? "进行中";
  const done = labels.done ?? "完成";
  const [row1, row2, row3] = labels.sampleRows ?? [
    "梳理本周重点目标",
    "收集灵感与参考封面",
    "复盘进度与下阶段排期",
  ];
  return {
    schemaVersion: TABLE_SCHEMA_VERSION,
    fields: [
      { id: nameId, name: labels.name ?? "名称", type: "text", page: true },
      {
        id: statusId,
        name: labels.status ?? "状态",
        type: "select",
        options: [notStarted, inProgress, done],
        optionColors: { [notStarted]: "gray", [inProgress]: "blue", [done]: "green" },
      },
      { id: dateId, name: labels.date ?? "日期", type: "date" },
      { id: effortId, name: labels.effort ?? "预计工时", type: "number" },
      { id: coverId, name: labels.cover ?? "封面", type: "attachment" },
    ],
    records: [
      {
        id: "rec_sample_1",
        cells: {
          [nameId]: row1,
          [statusId]: done,
          [dateId]: formatSeedDay(now, 0),
          [effortId]: 2,
          [coverId]: [],
        },
      },
      {
        id: "rec_sample_2",
        cells: {
          [nameId]: row2,
          [statusId]: inProgress,
          [dateId]: formatSeedDay(now, 2),
          [effortId]: 5,
          [coverId]: [],
        },
      },
      {
        id: "rec_sample_3",
        cells: {
          [nameId]: row3,
          [statusId]: notStarted,
          [dateId]: formatSeedDay(now, 5),
          [effortId]: 3,
          [coverId]: [],
        },
      },
    ],
    view: { filters: [], sort: null },
  };
};

const csvCell = (value: TableCellValue) => {
  const text = Array.isArray(value)
    ? attachmentNames(value).join("; ")
    : value === null || value === undefined ? "" : value === true ? "true" : value === false ? "false" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"` : text;
};

export const tableDocumentToCsv = (document: TableDocument, records: TableRecord[] = document.records) => {
  const lines = [
    document.fields.map((field) => csvCell(field.name)),
    ...records.map((record) => {
      const { cells } = tableDisplayRecord(document, record);
      return document.fields.map((field) => csvCell(cells[field.id] ?? null));
    }),
  ];
  return `\uFEFF${lines.map((line) => line.join(",")).join("\n")}`;
};

const cellSortText = (field: TableField, value: TableCellValue) => {
  if (field.type === "attachment") {
    const names = attachmentNames(value);
    return names.length ? `${String(names.length).padStart(4, "0")} ${names.join(" ")}` : null;
  }
  if (field.type === "multiSelect") {
    const items = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
    return items.length ? items.join(", ") : null;
  }
  if (value === null || value === undefined || value === "") return null;
  if (field.type === "datetime") return isTableTimestamp(value) ? Date.parse(value) : null;
  if (field.type === "number") return typeof value === "number" ? value : null;
  if (field.type === "checkbox") return value === true ? 1 : 0;
  return String(value);
};

const matchesFilter = (field: TableField, value: TableCellValue, filter: TableFilter) => {
  if (field.type === "attachment" || field.type === "multiSelect") {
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
    if (field.type === "number") {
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
      return filter.legacy ? matchesFilter(field, value, filter) : matchesTypedTableFilter(field, value, filter, week, now);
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

export const getTablePageField = (table: { fields: TableField[] } | null | undefined): TableField | null =>
  table?.fields.find((field) => field.type === "text" && field.page === true) ?? null;

/** Validate new configuration without making older readable documents impossible to restore. */
export const validateTableCalculationWrite = (document: TableDocument, previous?: TableDocument | null) => {
  const config = (table: TableDocument) => JSON.stringify([table.fields, table.computed, table.rules, table.functions]);
  if (previous && config(document) === config(previous)) return;
  if (document.computed || document.rules) checkCalculationTypes(document.fields, document.computed ?? {}, document.rules ?? []);
  if (document.fields.some(field => field.trackHistory && Object.hasOwn(document.computed ?? {}, field.id))) throw new Error("Formula fields cannot track history");
  const page = getTablePageField(document);
  if (page && Object.hasOwn(document.computed ?? {}, page.id)) throw new Error("A row note title cannot be a formula field");
};

export const setTablePageField = (document: TableDocument, fieldId: string | null): TableDocument => {
  if (fieldId !== null) {
    const target = document.fields.find((field) => field.id === fieldId);
    if (!target || target.type !== "text") return document;
    if (Object.hasOwn(document.computed ?? {}, fieldId)) throw new Error("A row note title cannot be a formula field");
  }
  return {
    ...document,
    fields: document.fields.map((field) => {
      if (field.id === fieldId) return { ...field, page: true };
      if (field.page === true) {
        if (fieldId === null) return { ...field, page: false };
        const { page: _page, ...rest } = field;
        return rest;
      }
      if (field.page === false && fieldId !== null) {
        const { page: _page, ...rest } = field;
        return rest;
      }
      return field;
    }),
  };
};

export const addTableField = (document: TableDocument, field: TableField): TableDocument => {
  if (document.fields.length >= TABLE_FIELD_LIMIT || document.fields.some((item) => item.id === field.id)) return document;
  const hasOptions = isSelectLikeFieldType(field.type);
  const options = hasOptions ? cleanOptions(field.options ?? []) : undefined;
  const optionColors = hasOptions ? cleanTableSelectOptionColors(field.optionColors, options ?? []) : undefined;
  const nextField: TableField = {
    ...field,
    ...(hasOptions ? { options: options ?? [] } : { options: undefined }),
    ...(optionColors ? { optionColors } : { optionColors: undefined }),
  };
  if (!hasOptions) {
    delete nextField.options;
    delete nextField.optionColors;
  } else if (!optionColors) {
    delete nextField.optionColors;
  }
  if (nextField.type !== "text" || (nextField.page === true && getTablePageField(document))) delete nextField.page;
  if (!isDateLikeFieldType(nextField.type) || nextField.autoFillNow !== true) delete nextField.autoFillNow;
  return {
    ...(field.type === "datetime" ? { ...document, schemaVersion: document.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION, views: getTableViews(document) } : document),
    fields: [...document.fields, nextField],
    records: document.records.map((record) => ({ ...record, cells: { ...record.cells, [nextField.id]: emptyCell(nextField) } })),
  };
};

export const updateTableField = (document: TableDocument, fieldId: string, patch: Partial<Pick<TableField, "name" | "type" | "options" | "optionColors" | "autoFillNow">>): TableDocument => {
  const current = document.fields.find((field) => field.id === fieldId);
  if (!current) return document;
  if (patch.type && patch.type !== current.type && calculationFields(document).has(fieldId)) {
    throw new Error(`Field used by a formula or automation: ${current.name}`);
  }
  if (patch.type && patch.type !== current.type) {
    const blocked = getTableViews(document).some((view) => {
      const layout = view.layout;
      if (!layout) return false;
      if ((layout.type === "board" || layout.type === "calendar") && layout.fieldId === fieldId) return true;
      if (layout.type === "chart") {
        if (layout.groupFieldId === fieldId && !isChartGroupFieldType(patch.type!)) return true;
        if (layout.valueFieldId === fieldId && patch.type !== "number") return true;
      }
      return false;
    });
    if (blocked) throw new Error("Change the view layout before changing this field type");
  }
  const next: TableField = {
    ...current,
    name: patch.name === undefined ? current.name : cleanName(patch.name, current.name),
    type: patch.type ?? current.type,
  };
  if (isSelectLikeFieldType(next.type)) {
    next.options = cleanOptions(patch.options ?? current.options ?? []);
    const mergedColors = patch.optionColors !== undefined ? patch.optionColors : current.optionColors;
    const cleanedColors = cleanTableSelectOptionColors(mergedColors, next.options);
    if (cleanedColors) next.optionColors = cleanedColors;
    else delete next.optionColors;
  } else {
    delete next.options;
    delete next.optionColors;
  }
  if (next.type !== "text") delete next.page;
  if (isDateLikeFieldType(next.type)) {
    const nextAutoFill = patch.autoFillNow !== undefined ? patch.autoFillNow : current.autoFillNow;
    if (nextAutoFill === true) next.autoFillNow = true;
    else delete next.autoFillNow;
  } else {
    delete next.autoFillNow;
  }
  const validSummaries = new Set(eligibleSummaryTypesForField(next));
  const updated = document.schemaVersion !== TABLE_SCHEMA_VERSION && next.type !== current.type
    ? { ...document, views: document.views.map((view) => {
      let layout = view.layout;
      if (layout?.type === "gallery" && layout.coverFieldId === fieldId && next.type !== "attachment") {
        const { coverFieldId: _coverFieldId, ...rest } = layout;
        layout = rest;
      } else if (layout?.type === "chart" && layout.groupFieldId === fieldId && next.type !== "date" && next.type !== "datetime" && layout.dateGranularity !== undefined) {
        const { dateGranularity: _dateGranularity, ...rest } = layout;
        layout = rest;
      }
      const columns = view.columns?.map((column) =>
        column.fieldId === fieldId && column.summary && !validSummaries.has(column.summary)
          ? (({ summary: _s, ...rest }) => rest)(column) : column);
      const keepGroup = !(view.groupBy?.fieldId === fieldId && !isGroupableTableFieldType(next.type));
      const { groupBy: _droppedGroup, ...viewWithoutGroup } = view;
      return {
        ...(keepGroup ? view : viewWithoutGroup),
        ...(layout ? { layout } : {}),
        ...(columns ? { columns } : {}),
        filters: view.filters.filter((rule) => rule.fieldId !== fieldId || rule.legacy || isValidTypedTableFilter(next, rule)),
      };
    }) }
    : document;
  return {
    ...(next.type === "datetime" ? { ...updated, schemaVersion: document.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION, views: getTableViews(updated) } : updated),
    fields: document.fields.map((field) => field.id === fieldId ? next : field),
    records: document.records.map((record) => ({
      ...record,
      cells: { ...record.cells, [fieldId]: coerceDocumentCell(document, next, record.cells[fieldId]) },
    })),
  };
};

function remainingColumns(columns: TableViewColumn[], fieldId: string, count: number) {
  const remaining = columns.filter(column => column.fieldId !== fieldId);
  if (remaining.length === count && remaining.every(column => column.hidden)) {
    remaining[0] = { ...remaining[0]!, hidden: false };
  }
  return remaining;
}

export const removeTableField = (document: TableDocument, fieldId: string): TableDocument => {
  if (calculationFields(document).has(fieldId)) throw new Error(`Field used by a formula or automation: ${fieldId}`);
  if (getTableViews(document).some((view) => tableViewLayoutRequiredFieldIds(view.layout).includes(fieldId))) {
    throw new Error("Change the view layout before deleting this field");
  }
  if (document.fields.length <= 1 || !document.fields.some((field) => field.id === fieldId)) return document;
  const fields = document.fields.filter((field) => field.id !== fieldId);
  const fieldIds = new Set(fields.map((field) => field.id));
  const records = document.records.map((record) => ({
    ...record,
    cells: Object.fromEntries(Object.entries(record.cells).filter(([id]) => fieldIds.has(id))),
  }));
  if (document.schemaVersion !== TABLE_SCHEMA_VERSION) return {
    ...document, fields, records,
    views: document.views.map((view) => {
      let layout = view.layout;
      if (layout?.type === "gallery" && layout.coverFieldId === fieldId) {
        const { coverFieldId: _coverFieldId, ...rest } = layout;
        layout = rest;
      }
      const { groupBy: _removedGroup, ...viewWithoutGroup } = view;
      return {
        ...(view.groupBy?.fieldId === fieldId ? viewWithoutGroup : view),
        ...(layout ? { layout } : {}),
        ...(view.columns && { columns: remainingColumns(view.columns, fieldId, fields.length) }),
        filters: view.filters.filter((filter) => filter.fieldId !== fieldId),
        sorts: view.sorts.filter((sort) => sort.fieldId !== fieldId),
      };
    }),
  };
  return {
    ...document, fields, records,
    view: {
      filters: document.view.filters.filter((filter) => filter.fieldId !== fieldId),
      sort: document.view.sort?.fieldId === fieldId ? null : document.view.sort,
    },
  };
};

export const setTableHistoryTracking = (document: TableDocument, fieldId: string, enabled: boolean): TableDocument => {
  if (!document.fields.some(field => field.id === fieldId)) throw new Error("Unknown history field");
  if (enabled && Object.hasOwn(document.computed ?? {}, fieldId)) throw new Error("Formula fields cannot track history");
  return { ...document, schemaVersion: TABLE_ENGINE_SCHEMA_VERSION, views: getTableViews(document),
    fields: document.fields.map(field => field.id === fieldId ? { ...field, trackHistory: enabled } : field),
    history: document.history ?? { events: [], deleted: [] } };
};

export const clearTableDocumentHistory = (document: TableDocument, eventIds: readonly string[]): TableDocument => ({
  ...document, history: clearTableHistory(document.history ?? { events: [], deleted: [] }, eventIds),
});

/** Default ordinary fields to tracked when a table upgrades to v4, without overriding explicit opt-outs. */
export const defaultTableHistoryTracking = (document: TableDocument): TableDocument => ({
  ...document, schemaVersion: TABLE_ENGINE_SCHEMA_VERSION, views: getTableViews(document),
  fields: document.fields.map(field => {
    if (Object.hasOwn(document.computed ?? {}, field.id)) {
      if (!field.trackHistory) return field;
      const next = { ...field };
      delete next.trackHistory;
      return next;
    }
    return field.trackHistory === undefined ? { ...field, trackHistory: true } : field;
  }),
  history: document.history ?? { events: [], deleted: [] },
});

const recordOperationContext = (context?: Partial<TableHistoryContext>): TableHistoryContext => ({
  occurredAt: context?.occurredAt ?? new Date().toISOString(), operationId: context?.operationId ?? createClientUuid(),
  source: context?.source ?? "user", ...(context?.actor ? { actor: context.actor } : {}),
});
const editTableRecord = (document: TableDocument, previous: TableRecord | null, edited: TableRecord, context: TableHistoryContext) => {
  const tracked = new Set(document.fields.filter(field => field.trackHistory && !Object.hasOwn(document.computed ?? {}, field.id)).map(field => field.id));
  let history = document.history ?? { events: [], deleted: [] };
  if (tracked.size && document.history === undefined && document.historyRef !== undefined) throw new Error("Load property history before editing this table");
  if (tracked.size) history = appendTableHistory(history, document.fields, tracked, previous, edited, context);
  const row = document.rules?.length ? applyTableRules(document.fields, document.rules, document.computed ?? {}, previous, edited,
    context.occurredAt, document.cellEncoding === "nullable-v1", (before, after) => {
      if (tracked.size) history = appendTableHistory(history, document.fields, tracked, before, after, { ...context, source: "automation" });
    }, () => history, document.history) : edited;
  return { row, ...(document.history !== undefined || tracked.size ? { history } : {}) };
};

export const addTableRecord = (document: TableDocument, id = createTableId("rec"), initial: Record<string, unknown> = {}, context?: Partial<TableHistoryContext>): TableDocument => {
  if (document.records.length >= TABLE_RECORD_LIMIT || document.records.some(record => record.id === id)) return document;
  const operation = recordOperationContext(context);
  const parsedNow = new Date(operation.occurredAt);
  const now = Number.isFinite(parsedNow.getTime()) ? parsedNow : new Date();
  const cells: Record<string, TableCellValue> = {};
  for (const field of document.fields) {
    if (Object.hasOwn(initial, field.id)) {
      cells[field.id] = coerceDocumentCell(document, field, initial[field.id]);
    } else if (field.autoFillNow && isDateLikeFieldType(field.type) && !Object.hasOwn(document.computed ?? {}, field.id)) {
      cells[field.id] = defaultAutoFillDateValue(field.type, now);
    } else {
      cells[field.id] = emptyCell(field);
    }
  }
  const { row, history } = editTableRecord(document, null, { id, cells }, operation);
  return { ...document, records: [...document.records, row], ...(history ? { history } : {}) };
};

export const updateTableCells = (document: TableDocument, recordId: string, values: Record<string, unknown>, context?: Partial<TableHistoryContext>): TableDocument => {
  let history = document.history;
  const operation = recordOperationContext(context);
  const records = document.records.map(record => {
    if (record.id !== recordId) return record;
    const cells = { ...record.cells };
    for (const field of document.fields) {
      if (!Object.hasOwn(values, field.id)) continue;
      if (Object.hasOwn(document.computed ?? {}, field.id)) throw new Error(`Formula field is read-only: ${field.name}`);
      cells[field.id] = coerceDocumentCell(document, field, values[field.id]);
    }
    const result = editTableRecord(document, record, { ...record, cells }, operation);
    history = result.history;
    return result.row;
  });
  return { ...document, records, ...(history ? { history } : {}) };
};

export const updateTableCell = (document: TableDocument, recordId: string, fieldId: string, value: unknown, context?: Partial<TableHistoryContext>): TableDocument =>
  document.fields.some(field => field.id === fieldId) ? updateTableCells(document, recordId, { [fieldId]: value }, context) : document;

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
