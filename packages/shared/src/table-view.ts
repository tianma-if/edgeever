import type { TableCellValue, TableField, TableFieldType, TableFilter, TableSort } from "./table";
import type { TableViewGroup } from "./table-group";
import type { TableSummaryType } from "./table-summary";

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
export const TABLE_RELATIVE_DATE_OPERATORS = [
  "today",
  "yesterday",
  "tomorrow",
  "thisWeek",
  "past7Days",
  "next7Days",
  "thisMonth",
] as const;
export type TableRelativeDateOperator = (typeof TABLE_RELATIVE_DATE_OPERATORS)[number];
const DATE_OPERATORS = [
  "eq",
  "lt",
  "gt",
  "between",
  ...TABLE_RELATIVE_DATE_OPERATORS,
  ...EMPTY_OPERATORS,
] as const;
const MULTI_SELECT_OPERATORS = ["hasAny", "hasAll", "hasNone", ...EMPTY_OPERATORS] as const;

export const TABLE_VIEW_OPERATORS = {
  text: TEXT_OPERATORS,
  url: TEXT_OPERATORS,
  number: [...COMPARISON_OPERATORS, ...EMPTY_OPERATORS],
  date: DATE_OPERATORS,
  datetime: DATE_OPERATORS,
  select: ["in", "notIn", "eq", "neq", ...EMPTY_OPERATORS],
  multiSelect: MULTI_SELECT_OPERATORS,
  checkbox: ["eq"],
  attachment: EMPTY_OPERATORS,
  link: EMPTY_OPERATORS,
  lookup: EMPTY_OPERATORS,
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
export type TableViewColumn = {
  fieldId: string;
  width?: number;
  hidden?: boolean;
  freezeEnd?: boolean;
  summary?: TableSummaryType;
};
export const TABLE_ROW_HEIGHTS = ["low", "medium", "high", "extraHigh", "auto"] as const;
export type TableRowHeight = typeof TABLE_ROW_HEIGHTS[number];
export type NamedTableView = {
  rowHeight?: TableRowHeight;
  columns?: TableViewColumn[];
  layout?: TableViewLayout;
  groupBy?: TableViewGroup;
  id: string;
  /** Empty only for the inherited, localized default view. */
  name: string;
  match: "all" | "any";
  filters: TableViewFilter[];
  sorts: TableViewSort[];
};

export const isRelativeDateOperator = (operator: string): operator is TableRelativeDateOperator =>
  (TABLE_RELATIVE_DATE_OPERATORS as readonly string[]).includes(operator);

export const tableFilterNeedsValue = (operator: TableViewOperator) =>
  operator !== "empty" && operator !== "notEmpty" && !isRelativeDateOperator(operator);

export const isOptionListOperator = (operator: TableViewOperator) =>
  operator === "in" || operator === "notIn" || operator === "hasAny" || operator === "hasAll" || operator === "hasNone";

export const isCalendarDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

const isIsoDateTimeValue = (value: unknown): value is string =>
  typeof value === "string" && isCalendarDate(value.slice(0, 10))
  && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)
  && Number.isFinite(Date.parse(value));

const isDateOrTimestamp = (value: unknown): value is string =>
  isCalendarDate(value) || isIsoDateTimeValue(value);

const comparableDateTimeOrder = (start: string, end: string): boolean => {
  if (isCalendarDate(start) && isCalendarDate(end)) return end >= start;
  const startMs = isCalendarDate(start) ? Date.parse(`${start}T00:00:00.000Z`) : Date.parse(start);
  const endMs = isCalendarDate(end) ? Date.parse(`${end}T23:59:59.999Z`) : Date.parse(end);
  return Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs;
};

export const TABLE_OPTION_LIMIT = 40;
export const isOptionList = (values: unknown): values is string[] =>
  Array.isArray(values) && values.length > 0 && values.length <= TABLE_OPTION_LIMIT
  && values.every(value => typeof value === "string" && value.trim() && value.length <= 80)
  && new Set(values).size === values.length;

export const isValidTypedTableFilter = (field: TableField, filter: TypedTableFilter) => {
  if (!(TABLE_VIEW_OPERATORS[field.type] as readonly string[]).includes(filter.operator)) return false;
  if (isOptionListOperator(filter.operator)) return isOptionList(filter.values);
  if (!tableFilterNeedsValue(filter.operator)) return true;
  if (field.type === "checkbox") return typeof filter.value === "boolean";
  if (field.type === "number") return typeof filter.value === "number" && Number.isFinite(filter.value);
  if (field.type === "date") {
    if (!isCalendarDate(filter.value)) return false;
    return filter.operator !== "between" || (isCalendarDate(filter.endValue) && filter.endValue >= filter.value);
  }
  if (field.type === "datetime") {
    if (!isDateOrTimestamp(filter.value)) return false;
    return filter.operator !== "between" || (isDateOrTimestamp(filter.endValue) && comparableDateTimeOrder(filter.value, filter.endValue));
  }
  return typeof filter.value === "string" && filter.value.trim().length > 0;
};

const localDayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const offsetLocalDay = (now: Date, deltaDays: number) =>
  localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + deltaDays));

export const tableViewWeek = (now: Date) => {
  const start = new Date(now);
  start.setDate(now.getDate() - (now.getDay() + 6) % 7);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return [localDayKey(start), localDayKey(end)] as const;
};

export const resolveRelativeDateRange = (
  operator: TableRelativeDateOperator,
  now: Date = new Date(),
): readonly [string, string] => {
  if (operator === "today") {
    const day = localDayKey(now);
    return [day, day];
  }
  if (operator === "yesterday") {
    const day = offsetLocalDay(now, -1);
    return [day, day];
  }
  if (operator === "tomorrow") {
    const day = offsetLocalDay(now, 1);
    return [day, day];
  }
  if (operator === "thisWeek") return tableViewWeek(now);
  if (operator === "past7Days") return [offsetLocalDay(now, -6), localDayKey(now)];
  if (operator === "next7Days") return [localDayKey(now), offsetLocalDay(now, 6)];
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return [localDayKey(first), localDayKey(last)];
};

const localDayBoundsMs = (ymd: string): readonly [number, number] => {
  const [year, month, day] = ymd.split("-").map(Number);
  return [
    new Date(year!, month! - 1, day!, 0, 0, 0, 0).getTime(),
    new Date(year!, month! - 1, day!, 23, 59, 59, 999).getTime(),
  ];
};

const matchesDateTimeFilter = (
  value: TableCellValue,
  filter: TypedTableFilter,
  range: readonly [string, string] | undefined,
): boolean => {
  if (!isIsoDateTimeValue(value)) return false;
  const cellMs = Date.parse(value);
  const cellDay = localDayKey(new Date(cellMs));
  if (isRelativeDateOperator(filter.operator)) {
    return Boolean(range && cellDay >= range[0] && cellDay <= range[1]);
  }
  const expected = typeof filter.value === "string" ? filter.value : "";
  if (filter.operator === "eq") {
    return isCalendarDate(expected) ? cellDay === expected : isIsoDateTimeValue(expected) && cellMs === Date.parse(expected);
  }
  if (filter.operator === "lt") {
    return isCalendarDate(expected) ? cellDay < expected : isIsoDateTimeValue(expected) && cellMs < Date.parse(expected);
  }
  if (filter.operator === "gt") {
    return isCalendarDate(expected) ? cellDay > expected : isIsoDateTimeValue(expected) && cellMs > Date.parse(expected);
  }
  if (filter.operator === "between") {
    const end = filter.endValue ?? "";
    if (isCalendarDate(expected) && isCalendarDate(end)) {
      return cellDay >= expected && cellDay <= end;
    }
    const startMs = isCalendarDate(expected) ? localDayBoundsMs(expected)[0] : Date.parse(expected);
    const endMs = isCalendarDate(end) ? localDayBoundsMs(end)[1] : Date.parse(end);
    return Number.isFinite(startMs) && Number.isFinite(endMs) && cellMs >= startMs && cellMs <= endMs;
  }
  return false;
};

export const matchesTypedTableFilter = (
  field: TableField,
  value: TableCellValue,
  filter: TypedTableFilter,
  week: readonly [string, string] | undefined,
  now?: Date,
) => {
  const empty = value === null || value === "" || (Array.isArray(value) && value.length === 0);
  const expected = filter.value;
  if (filter.operator === "empty") return empty;
  if (filter.operator === "notEmpty") return !empty;
  if (field.type === "multiSelect") {
    const selected = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
    const target = filter.values ?? [];
    if (target.length === 0) return false;
    if (filter.operator === "hasAny") return target.some((option) => selected.includes(option));
    if (filter.operator === "hasAll") return target.every((option) => selected.includes(option));
    if (filter.operator === "hasNone") return !target.some((option) => selected.includes(option));
    return false;
  }
  if (field.type === "datetime") {
    const range = isRelativeDateOperator(filter.operator)
      ? (filter.operator === "thisWeek" && week ? week : resolveRelativeDateRange(filter.operator, now))
      : undefined;
    return matchesDateTimeFilter(value, filter, range);
  }
  if (field.type === "date" && !isCalendarDate(value)) return false;
  if (isRelativeDateOperator(filter.operator)) {
    const range = filter.operator === "thisWeek" && week ? week : resolveRelativeDateRange(filter.operator, now);
    return typeof value === "string" && value >= range[0] && value <= range[1];
  }
  switch (filter.operator) {
    case "in":
    case "notIn": return !!filter.values?.length && filter.values.includes(String(value ?? "")) === (filter.operator === "in");
    case "eq": return value === expected;
    case "neq": return value !== expected;
    case "contains":
    case "notContains": {
      const contains = String(value ?? "").toLocaleLowerCase().includes(String(expected).trim().toLocaleLowerCase());
      return filter.operator === "contains" ? contains : !contains;
    }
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
