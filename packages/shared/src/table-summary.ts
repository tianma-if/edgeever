import type { TableCellValue, TableField, TableRecord } from "./table";
import { isTableTimestamp } from "./table-formula";
import { isCalendarDate } from "./table-view";

export const TABLE_SUMMARY_TYPES = [
  "none",
  "countAll",
  "countEmpty",
  "countNotEmpty",
  "percentEmpty",
  "percentNotEmpty",
  "unique",
  "sum",
  "avg",
  "min",
  "max",
  "earliest",
  "latest",
  "checked",
  "unchecked",
  "percentChecked",
] as const;

export type TableSummaryType = (typeof TABLE_SUMMARY_TYPES)[number];

export const isTableSummaryType = (value: unknown): value is TableSummaryType =>
  typeof value === "string" && (TABLE_SUMMARY_TYPES as readonly string[]).includes(value);

const BASE_SUMMARIES: readonly TableSummaryType[] = [
  "none",
  "countAll",
  "countEmpty",
  "countNotEmpty",
  "percentEmpty",
  "percentNotEmpty",
  "unique",
];

const NUMBER_SUMMARIES: readonly TableSummaryType[] = [
  ...BASE_SUMMARIES,
  "sum",
  "avg",
  "min",
  "max",
];

const DATE_SUMMARIES: readonly TableSummaryType[] = [
  ...BASE_SUMMARIES,
  "earliest",
  "latest",
];

const CHECKBOX_SUMMARIES: readonly TableSummaryType[] = [
  "none",
  "countAll",
  "checked",
  "unchecked",
  "percentChecked",
];

export function eligibleSummaryTypesForField(field: Pick<TableField, "type">): readonly TableSummaryType[] {
  if (field.type === "number") return NUMBER_SUMMARIES;
  if (field.type === "date" || field.type === "datetime") return DATE_SUMMARIES;
  if (field.type === "checkbox") return CHECKBOX_SUMMARIES;
  return BASE_SUMMARIES;
}

export function isCellValueEmpty(field: Pick<TableField, "type">, value: TableCellValue | undefined): boolean {
  if (field.type === "attachment" || field.type === "multiSelect") {
    return !Array.isArray(value) || value.length === 0;
  }
  if (field.type === "checkbox") return value !== true;
  if (field.type === "number") {
    return typeof value !== "number" || !Number.isFinite(value);
  }
  if (Array.isArray(value)) return value.length === 0;
  return value === null || value === undefined || value === "";
}

const uniqueKeyForCell = (field: Pick<TableField, "type">, value: TableCellValue | undefined): string | null => {
  if (isCellValueEmpty(field, value)) return null;
  if (field.type === "attachment" && Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : item.resourceId)).join("\0");
  }
  if (field.type === "multiSelect" && Array.isArray(value)) {
    return [...(value as string[])].sort().join("\0");
  }
  return String(value);
};

export type TableColumnSummaryResult = {
  type: TableSummaryType;
  value: number | string | null;
  formatted: string;
};

const formatNum = (value: number): string => {
  if (!Number.isFinite(value)) return "";
  const rounded = Math.round(value * 100) / 100;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(rounded === 0 ? 0 : rounded);
};

const formatPercent = (part: number, total: number): string => {
  if (total <= 0) return "0%";
  const pct = Math.round((part / total) * 1000) / 10;
  return `${pct}%`;
};

const formatDateShort = (raw: string, isDateTime: boolean): string => {
  if (!isDateTime) return raw;
  const parsed = new Date(raw);
  if (!Number.isFinite(parsed.getTime())) return raw;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
};

export function computeTableColumnSummary(
  field: Pick<TableField, "id" | "type">,
  records: readonly TableRecord[],
  summaryType: TableSummaryType,
): TableColumnSummaryResult | null {
  if (summaryType === "none") return null;
  const total = records.length;
  if (summaryType === "countAll") {
    return { type: summaryType, value: total, formatted: String(total) };
  }
  if (summaryType === "checked" || summaryType === "unchecked" || summaryType === "percentChecked") {
    let checkedCount = 0;
    for (const row of records) {
      if (row.cells[field.id] === true) checkedCount += 1;
    }
    if (summaryType === "checked") return { type: summaryType, value: checkedCount, formatted: String(checkedCount) };
    if (summaryType === "unchecked") {
      const unchecked = total - checkedCount;
      return { type: summaryType, value: unchecked, formatted: String(unchecked) };
    }
    return {
      type: summaryType,
      value: total > 0 ? checkedCount / total : 0,
      formatted: formatPercent(checkedCount, total),
    };
  }
  if (
    summaryType === "countEmpty"
    || summaryType === "countNotEmpty"
    || summaryType === "percentEmpty"
    || summaryType === "percentNotEmpty"
  ) {
    let emptyCount = 0;
    for (const row of records) {
      if (isCellValueEmpty(field, row.cells[field.id])) emptyCount += 1;
    }
    const notEmptyCount = total - emptyCount;
    if (summaryType === "countEmpty") return { type: summaryType, value: emptyCount, formatted: String(emptyCount) };
    if (summaryType === "countNotEmpty") return { type: summaryType, value: notEmptyCount, formatted: String(notEmptyCount) };
    if (summaryType === "percentEmpty") {
      return {
        type: summaryType,
        value: total > 0 ? emptyCount / total : 0,
        formatted: formatPercent(emptyCount, total),
      };
    }
    return {
      type: summaryType,
      value: total > 0 ? notEmptyCount / total : 0,
      formatted: formatPercent(notEmptyCount, total),
    };
  }
  if (summaryType === "unique") {
    const keys = new Set<string>();
    for (const row of records) {
      const key = uniqueKeyForCell(field, row.cells[field.id]);
      if (key !== null) keys.add(key);
    }
    return { type: summaryType, value: keys.size, formatted: String(keys.size) };
  }
  if (summaryType === "sum" || summaryType === "avg" || summaryType === "min" || summaryType === "max") {
    const numbers: number[] = [];
    for (const row of records) {
      const raw = row.cells[field.id];
      if (typeof raw === "number" && Number.isFinite(raw)) numbers.push(raw);
    }
    if (numbers.length === 0) return { type: summaryType, value: null, formatted: "—" };
    if (summaryType === "sum") {
      const sum = numbers.reduce((acc, item) => acc + item, 0);
      return { type: summaryType, value: sum, formatted: formatNum(sum) };
    }
    if (summaryType === "avg") {
      const avg = numbers.reduce((acc, item) => acc + item, 0) / numbers.length;
      return { type: summaryType, value: avg, formatted: formatNum(avg) };
    }
    const extreme = summaryType === "min" ? Math.min(...numbers) : Math.max(...numbers);
    return { type: summaryType, value: extreme, formatted: formatNum(extreme) };
  }
  if (summaryType === "earliest" || summaryType === "latest") {
    const isDateTime = field.type === "datetime";
    let bestRaw: string | null = null;
    let bestTime: number | null = null;
    for (const row of records) {
      const raw = row.cells[field.id];
      if (typeof raw !== "string" || !raw) continue;
      if (isDateTime) {
        if (!isTableTimestamp(raw)) continue;
        const ms = Date.parse(raw);
        if (bestTime === null || (summaryType === "earliest" ? ms < bestTime : ms > bestTime)) {
          bestTime = ms;
          bestRaw = raw;
        }
      } else {
        if (!isCalendarDate(raw)) continue;
        if (bestRaw === null || (summaryType === "earliest" ? raw < bestRaw : raw > bestRaw)) {
          bestRaw = raw;
        }
      }
    }
    if (!bestRaw) return { type: summaryType, value: null, formatted: "—" };
    return { type: summaryType, value: bestRaw, formatted: formatDateShort(bestRaw, isDateTime) };
  }
  return null;
}
