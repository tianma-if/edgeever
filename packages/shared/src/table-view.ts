import type { TableCellValue, TableField, TableFieldType, TableFilter, TableSort } from "./table";

export const DEFAULT_TABLE_VIEW_ID = "default";
export const TABLE_VIEW_SCHEMA_VERSION = 2 as const;
export const TABLE_LAYOUT_SCHEMA_VERSION = 3 as const;
export const TABLE_ENGINE_SCHEMA_VERSION = 4 as const;
export const TABLE_VIEW_FILTER_LIMIT = 8;

export const TABLE_VIEW_LAYOUT_TYPES = ["board", "calendar", "gallery", "list", "chart"] as const;
export type TableViewLayoutType = (typeof TABLE_VIEW_LAYOUT_TYPES)[number];
export const TABLE_VIEW_EXTENDED_LAYOUT_TYPES = ["gallery", "list", "chart"] as const;
export type TableViewExtendedLayoutType = (typeof TABLE_VIEW_EXTENDED_LAYOUT_TYPES)[number];
export const TABLE_VIEW_SUPPORTED_LAYOUTS = ["grid", ...TABLE_VIEW_LAYOUT_TYPES] as const;
export type TableViewSupportedLayout = (typeof TABLE_VIEW_SUPPORTED_LAYOUTS)[number];

export const TABLE_GALLERY_CARD_SIZES = ["small", "medium", "large"] as const;
export type TableGalleryCardSize = (typeof TABLE_GALLERY_CARD_SIZES)[number];
export const TABLE_GALLERY_COVER_FITS = ["cover", "contain"] as const;
export type TableGalleryCoverFit = (typeof TABLE_GALLERY_COVER_FITS)[number];

export const TABLE_CHART_TYPES = ["bar", "line", "donut"] as const;
export type TableChartType = (typeof TABLE_CHART_TYPES)[number];
export const TABLE_CHART_AGGREGATIONS = ["count", "sum", "avg"] as const;
export type TableChartAggregation = (typeof TABLE_CHART_AGGREGATIONS)[number];
export const TABLE_CHART_DATE_GRANULARITIES = ["day", "week", "month"] as const;
export type TableChartDateGranularity = (typeof TABLE_CHART_DATE_GRANULARITIES)[number];

export type TableViewLayout =
  | { type: "board"; fieldId: string }
  | { type: "calendar"; fieldId: string }
  | {
    type: "gallery";
    coverFieldId?: string;
    cardSize?: TableGalleryCardSize;
    coverFit?: TableGalleryCoverFit;
  }
  | { type: "list" }
  | {
    type: "chart";
    chartType: TableChartType;
    groupFieldId: string;
    aggregation: TableChartAggregation;
    valueFieldId?: string;
    dateGranularity?: TableChartDateGranularity;
  };

export const isTableViewExtendedLayoutType = (type: string | undefined): type is TableViewExtendedLayoutType =>
  type === "gallery" || type === "list" || type === "chart";

export const isChartGroupFieldType = (type: TableFieldType): boolean =>
  type !== "attachment";

export const tableViewLayoutRequiredFieldIds = (layout: TableViewLayout | undefined): string[] => {
  if (!layout) return [];
  if (layout.type === "board" || layout.type === "calendar") return [layout.fieldId];
  if (layout.type === "chart") {
    return layout.valueFieldId ? [layout.groupFieldId, layout.valueFieldId] : [layout.groupFieldId];
  }
  return [];
};

const TEXT_OPERATORS = ["contains", "notContains", "eq", "neq", "empty", "notEmpty"] as const;
const COMPARISON_OPERATORS = ["eq", "neq", "lt", "lte", "gt", "gte"] as const;
const EMPTY_OPERATORS = ["empty", "notEmpty"] as const;

export const TABLE_VIEW_OPERATORS = {
  text: TEXT_OPERATORS,
  url: TEXT_OPERATORS,
  number: [...COMPARISON_OPERATORS, ...EMPTY_OPERATORS],
  date: ["eq", "lt", "gt", "between", "thisWeek", ...EMPTY_OPERATORS],
  datetime: EMPTY_OPERATORS,
  select: ["in", "notIn", "eq", "neq", ...EMPTY_OPERATORS],
  checkbox: ["eq"],
  attachment: EMPTY_OPERATORS,
} as const;

export type TableViewOperator = (typeof TABLE_VIEW_OPERATORS)[keyof typeof TABLE_VIEW_OPERATORS][number];
export type TypedTableFilter = {
  fieldId: string;
  operator: TableViewOperator;
  value?: string | number | boolean;
  values?: string[];
  endValue?: string;
  legacy?: never;
};
export type TableViewFilter = TypedTableFilter | (TableFilter & { legacy: true });
export type TableViewSort = TableSort & { legacy?: true };
export const TABLE_MIN_FIELD_WIDTH = 80;
export const TABLE_MAX_FIELD_WIDTH = 1200;
export type TableViewColumn = { fieldId: string; width?: number; hidden?: boolean; freezeEnd?: boolean };
export const TABLE_ROW_HEIGHTS = ["low", "medium", "high", "extraHigh", "auto"] as const;
export type TableRowHeight = typeof TABLE_ROW_HEIGHTS[number];
export type NamedTableView = {
  rowHeight?: TableRowHeight;
  columns?: TableViewColumn[];
  layout?: TableViewLayout;
  id: string;
  /** Empty only for the inherited, localized default view. */
  name: string;
  match: "all" | "any";
  filters: TableViewFilter[];
  sorts: TableViewSort[];
};

export const tableFilterNeedsValue = (operator: TableViewOperator) =>
  operator !== "empty" && operator !== "notEmpty" && operator !== "thisWeek";

export const isCalendarDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export const TABLE_OPTION_LIMIT = 40;
export const isOptionList = (values: unknown): values is string[] =>
  Array.isArray(values) && values.length > 0 && values.length <= TABLE_OPTION_LIMIT
  && values.every(value => typeof value === "string" && value.trim() && value.length <= 80)
  && new Set(values).size === values.length;

export const isValidTypedTableFilter = (field: TableField, filter: TypedTableFilter) => {
  if (!(TABLE_VIEW_OPERATORS[field.type] as readonly string[]).includes(filter.operator)) return false;
  if (filter.operator === "in" || filter.operator === "notIn") return isOptionList(filter.values);
  if (!tableFilterNeedsValue(filter.operator)) return true;
  if (field.type === "checkbox") return typeof filter.value === "boolean";
  if (field.type === "number") return typeof filter.value === "number" && Number.isFinite(filter.value);
  if (field.type === "date") {
    if (!isCalendarDate(filter.value)) return false;
    return filter.operator !== "between" || (isCalendarDate(filter.endValue) && filter.endValue >= filter.value);
  }
  return typeof filter.value === "string" && filter.value.trim().length > 0;
};

const localDayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const tableViewWeek = (now: Date) => {
  const start = new Date(now);
  start.setDate(now.getDate() - (now.getDay() + 6) % 7);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return [localDayKey(start), localDayKey(end)] as const;
};

export const matchesTypedTableFilter = (
  field: TableField, value: TableCellValue, filter: TypedTableFilter, week: readonly [string, string] | undefined,
) => {
  const empty = value === null || value === "" || (Array.isArray(value) && value.length === 0);
  const expected = filter.value;
  if (field.type === "date" && !isCalendarDate(value) && filter.operator !== "empty" && filter.operator !== "notEmpty") return false;
  switch (filter.operator) {
    case "empty": return empty;
    case "notEmpty": return !empty;
    case "in":
    case "notIn": return !!filter.values?.length && filter.values.includes(String(value ?? "")) === (filter.operator === "in");
    case "eq": return value === expected;
    case "neq": return value !== expected;
    case "contains":
    case "notContains": {
      const contains = String(value ?? "").toLocaleLowerCase().includes(String(expected).trim().toLocaleLowerCase());
      return filter.operator === "contains" ? contains : !contains;
    }
    case "thisWeek": return Boolean(week && typeof value === "string" && value >= week[0] && value <= week[1]);
    case "between": return typeof value === "string" && typeof expected === "string"
      && value >= expected && value <= (filter.endValue ?? "");
    default: {
      if (empty) return false;
      if (typeof value === "number" && typeof expected === "number"
        || typeof value === "string" && typeof expected === "string") {
        if (filter.operator === "lt") return value < expected;
        if (filter.operator === "lte") return value <= expected;
        if (filter.operator === "gt") return value > expected;
        if (filter.operator === "gte") return value >= expected;
      }
      return false;
    }
  }
};
