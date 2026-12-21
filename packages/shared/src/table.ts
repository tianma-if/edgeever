import { createClientUuid } from "./client-id";
import { parseView } from "./table-codec";
import {
  applyTableRules,
  calculationFields,
  checkCalculationTypes,
  isTableTimestamp,
} from "./table-formula";
import { isGroupableTableFieldType } from "./table-group";
import { appendTableHistory, clearTableHistory, type TableHistoryContext } from "./table-history";
import {
  attachmentNames,
  cleanName,
  cleanOptions,
  coerceDocumentCell,
  createTableId,
  defaultAutoFillDateValue,
  emptyCell,
  getTablePageField,
  getTableViews,
  isDateLikeFieldType,
  isSelectLikeFieldType,
  TABLE_FIELD_LIMIT,
  TABLE_RECORD_LIMIT,
  TABLE_SCHEMA_VERSION,
  type LegacyTableDocument,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableFilter,
  type TableRecord,
  type TableView,
} from "./table-model";
import { cleanTableSelectOptionColors } from "./table-select-color";
import { eligibleSummaryTypesForField } from "./table-summary";
import {
  isChartGroupFieldType,
  isValidTypedTableFilter,
  matchesTypedTableFilter,
  TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_LAYOUT_SCHEMA_VERSION,
  tableViewLayoutRequiredFieldIds,
  tableViewWeek,
  type TableViewColumn,
  type TableViewFilter,
} from "./table-view";

export * from "./table-history";
export * from "./table-formula";
export * from "./table-select-color";
export * from "./table-view";
export * from "./table-capabilities";
export * from "./table-summary";
export * from "./table-group";
export * from "./table-search";
export * from "./table-row-ops";

export {
  CELL_TEXT_LIMIT,
  clearTableFieldCells,
  coerceTableCell,
  createTableId,
  defaultAutoFillDateValue,
  FIELD_NAME_LIMIT,
  getTablePageField,
  getTableViewColumns,
  getTableViews,
  hasTableFieldValues,
  isDateLikeFieldType,
  isSelectLikeFieldType,
  listTableAttachmentResourceIds,
  TABLE_ATTACHMENT_FILTER_OPERATORS,
  TABLE_ATTACHMENT_LIMIT,
  TABLE_FIELD_LIMIT,
  TABLE_FIELD_TYPES,
  TABLE_FILTER_OPERATORS,
  TABLE_RECORD_LIMIT,
  TABLE_SCHEMA_VERSION,
  tableAttachmentUrl,
  tableFormFields,
  type LegacyTableDocument,
  type NamedViewTableDocument,
  type TableAttachment,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableFieldType,
  type TableFilter,
  type TableFilterOperator,
  type TableRecord,
  type TableSeedLabels,
  type TableSort,
  type TableSummaryPreview,
  type TableView,
} from "./table-model";

export {
  buildTableDocumentMarkdown,
  createDefaultTableDocument,
  createStarterTableDocument,
  getTableSummary,
  hasTableDocumentMarker,
  parseTableDocument,
  parseTableDocumentJson,
  parseTableDocumentMetadata,
  projectLegacyTableDocument,
  saveTableViews,
  serializeTableDocument,
  stripTableDocumentMarker,
  tableDisplayRecord,
  tableDocumentToCsv,
  tableFallbackMarkdown,
  tableMarkdownHeader,
  tableMarkdownRow,
  tablePageEntryFromPrefix,
} from "./table-codec";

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

function fieldVersion(document: TableDocument, type: TableField["type"]): TableDocument {
  if (type === "link" || type === "lookup") {
    return { ...document, fieldModelVersion: 1, schemaVersion: TABLE_ENGINE_SCHEMA_VERSION, views: getTableViews(document) };
  }
  if (type !== "datetime" || document.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION) return document;
  return { ...document, schemaVersion: TABLE_LAYOUT_SCHEMA_VERSION, views: getTableViews(document) };
}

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
    ...fieldVersion(document, field.type),
    fields: [...document.fields, nextField],
    records: document.records.map((record) => ({ ...record, cells: { ...record.cells, [nextField.id]: emptyCell(nextField) } })),
  };
};

export const updateTableField = (document: TableDocument, fieldId: string, patch: Partial<Pick<TableField, "name" | "type" | "options" | "optionColors" | "autoFillNow" | "link" | "lookup">>): TableDocument => {
  const current = document.fields.find((field) => field.id === fieldId);
  if (!current) return document;
  if (current.link && ((patch.type && patch.type !== "link") || (patch.link && patch.link.targetMemoId !== current.link.targetMemoId))
    && document.fields.some(field => field.lookup?.relationFieldId === fieldId)) throw new Error("Field used by a lookup");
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
  for (const key of ["link", "lookup"] as const) {
    if (next.type !== key) delete next[key];
    else if (patch[key]) Object.assign(next, { [key]: patch[key] });
  }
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
    ...fieldVersion(updated, next.type),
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
  if (document.fields.some(field => field.lookup?.relationFieldId === fieldId)) throw new Error("Field used by a lookup");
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
      if (field.type === "lookup" || Object.hasOwn(document.computed ?? {}, field.id)) throw new Error(`Formula field is read-only: ${field.name}`);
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
