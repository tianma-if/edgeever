import {
  checkFormulaDependencies,
  engineOnlyFormulaOps,
  evaluateFormula,
  formulaBinaryOps,
  formulaUnaryOps,
  historyFunctions,
  isTableFunction,
  validFormulaShape,
  type Formula,
  type TableFunction,
} from "./table-formula";
import { isGroupableTableFieldType } from "./table-group";
import { parseTableHistory } from "./table-history";
import {
  attachmentNames,
  BASE64URL_CHARS,
  CELL_TEXT_LIMIT,
  cleanName,
  cleanOptions,
  coerceTableCell,
  decodeBase64Url,
  encodeBase64Url,
  getTablePageField,
  isDateLikeFieldType,
  isRecord,
  isSelectLikeFieldType,
  TABLE_COMMENT,
  TABLE_FIELD_TYPES,
  TABLE_FILTER_OPERATORS,
  TABLE_MARKER,
  TABLE_SCHEMA_VERSION,
  tableAttachmentUrl,
  tableEncoding,
  type LegacyTableDocument,
  type TableAttachment,
  type TableCellValue,
  type TableData,
  type TableDocument,
  type TableDocumentMetadata,
  type TableField,
  type TableFieldType,
  type TableFilter,
  type TableFilterOperator,
  type TableRecord,
  type TableSeedLabels,
  type TableSummaryPreview,
  type TableView,
} from "./table-model";
import { cleanTableSelectOptionColors } from "./table-select-color";
import { isTableSummaryType } from "./table-summary";
import {
  DEFAULT_TABLE_VIEW_ID,
  isChartGroupFieldType,
  isOptionList,
  isOptionListOperator,
  isValidTypedTableFilter,
  TABLE_CHART_AGGREGATIONS,
  TABLE_CHART_DATE_GRANULARITIES,
  TABLE_CHART_TYPES,
  TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_GALLERY_CARD_SIZES,
  TABLE_GALLERY_COVER_FITS,
  TABLE_LAYOUT_SCHEMA_VERSION,
  TABLE_MAX_FIELD_WIDTH,
  TABLE_MIN_FIELD_WIDTH,
  TABLE_ROW_HEIGHTS,
  TABLE_VIEW_FILTER_LIMIT,
  TABLE_VIEW_SCHEMA_VERSION,
  tableFilterNeedsValue,
  type NamedTableView,
  type TableViewColumn,
  type TableViewFilter,
  type TableViewLayout,
  type TableViewOperator,
  type TableViewSort,
  type TypedTableFilter,
} from "./table-view";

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

const cleanRelationConfig = (value: unknown): TableField["link"] | undefined => {
  if (!isRecord(value) || typeof value.targetMemoId !== "string" || !value.targetMemoId.trim()) return undefined;
  const targetMemoId = value.targetMemoId.trim().slice(0, 80);
  const displayFieldId = typeof value.displayFieldId === "string" && value.displayFieldId.trim()
    ? value.displayFieldId.trim().slice(0, 80)
    : undefined;
  return displayFieldId ? { targetMemoId, displayFieldId } : { targetMemoId };
};

const cleanLookupConfig = (value: unknown): TableField["lookup"] | undefined => {
  if (!isRecord(value) || typeof value.relationFieldId !== "string" || typeof value.targetFieldId !== "string") return undefined;
  const relationFieldId = value.relationFieldId.trim().slice(0, 80);
  const targetFieldId = value.targetFieldId.trim().slice(0, 80);
  if (!relationFieldId || !targetFieldId) return undefined;
  return { relationFieldId, targetFieldId };
};

const parseField = (value: unknown): TableField | null => {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id || value.id.length > 80) return null;
  const type = value.type as TableFieldType;
  if (!TABLE_FIELD_TYPES.includes(type)) return null;
  const field: TableField = { id: value.id, name: cleanName(value.name, "字段"), type };
  if (type === "link") field.link = cleanRelationConfig(value.link);
  if (type === "lookup") field.lookup = cleanLookupConfig(value.lookup);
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

export const parseView = (value: unknown, fieldIds: Set<string>): TableView => {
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
    if (value.fieldModelVersion !== undefined && value.fieldModelVersion !== 1) return null;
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
    if (fields.some(field => (field.type === "link" && !field.link) ||
      (field.type === "lookup" && !fields.some(source => source.type === "link" && source.id === field.lookup?.relationFieldId)))) return null;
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
