import type { TableCellValue, TableField, TableFieldType, TableRecord } from "./table";
import { isTableTimestamp } from "./table-formula";
import { isCalendarDate } from "./table-view";

export type TableGroupDirection = "asc" | "desc";

export type TableViewGroup = {
  fieldId: string;
  direction?: TableGroupDirection;
};

export type TableRecordGroup = {
  key: string;
  label: string;
  empty: boolean;
  /** Value to prefill when adding a record directly into this group (undefined if not directly prefillable). */
  seedValue?: TableCellValue;
  /** For multiSelect groups, the ordered list of option tags in this group. */
  tags?: string[];
  records: TableRecord[];
};

export const isGroupableTableFieldType = (type: TableFieldType): boolean => type !== "attachment";

const formatGroupDateTimeDay = (raw: string): string => {
  if (isCalendarDate(raw)) return raw;
  if (!isTableTimestamp(raw)) return raw;
  const parsed = new Date(raw);
  if (!Number.isFinite(parsed.getTime())) return raw;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
};

type GroupMeta = {
  key: string;
  label: string;
  empty: boolean;
  sortKey: number | string;
  seedValue?: TableCellValue;
  tags?: string[];
};

const groupMetaForRecord = (
  field: TableField,
  value: TableCellValue | undefined,
  optionOrder: Map<string, number>,
): GroupMeta => {
  if (field.type === "checkbox") {
    const checked = value === true;
    return {
      key: checked ? "true" : "false",
      label: checked ? "true" : "false",
      empty: false,
      sortKey: checked ? 0 : 1,
      seedValue: checked,
    };
  }
  if (field.type === "select") {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return { key: "", label: "", empty: true, sortKey: Number.MAX_SAFE_INTEGER, seedValue: "" };
    const idx = optionOrder.get(raw);
    return {
      key: `opt:${raw}`,
      label: raw,
      empty: false,
      sortKey: idx !== undefined ? idx : Number.MAX_SAFE_INTEGER - 1,
      seedValue: raw,
    };
  }
  if (field.type === "multiSelect") {
    const items = Array.isArray(value) ? (value as string[]).filter((item) => typeof item === "string" && item.trim()) : [];
    if (items.length === 0) {
      return { key: "", label: "", empty: true, sortKey: Number.MAX_SAFE_INTEGER, seedValue: [], tags: [] };
    }
    const sorted = [...new Set(items)].sort((a, b) => {
      const ia = optionOrder.get(a) ?? Number.MAX_SAFE_INTEGER;
      const ib = optionOrder.get(b) ?? Number.MAX_SAFE_INTEGER;
      return ia - ib || a.localeCompare(b);
    });
    const firstIdx = optionOrder.get(sorted[0]!) ?? Number.MAX_SAFE_INTEGER - 1;
    return {
      key: `multi:${JSON.stringify(sorted)}`,
      label: sorted.join(", "),
      empty: false,
      sortKey: `${String(firstIdx).padStart(6, "0")}:${sorted.join("\0")}`,
      seedValue: sorted,
      tags: sorted,
    };
  }
  if (field.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return { key: "", label: "", empty: true, sortKey: Number.MAX_SAFE_INTEGER, seedValue: null };
    }
    return {
      key: `num:${value}`,
      label: String(value),
      empty: false,
      sortKey: value,
      seedValue: value,
    };
  }
  if (field.type === "datetime") {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return { key: "", label: "", empty: true, sortKey: "", seedValue: "" };
    const day = formatGroupDateTimeDay(raw);
    return { key: `dt:${day}`, label: day, empty: false, sortKey: day };
  }
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return { key: "", label: "", empty: true, sortKey: "", seedValue: "" };
  return {
    key: `val:${raw}`,
    label: raw,
    empty: false,
    sortKey: raw,
    seedValue: raw,
  };
};

export function groupTableRecords(
  field: TableField,
  records: readonly TableRecord[],
  direction: TableGroupDirection = "asc",
): TableRecordGroup[] {
  const optionOrder = new Map((field.options ?? []).map((option, index) => [option, index]));
  const buckets = new Map<string, { meta: GroupMeta; records: TableRecord[] }>();

  for (const record of records) {
    const meta = groupMetaForRecord(field, record.cells[field.id], optionOrder);
    const existing = buckets.get(meta.key);
    if (existing) existing.records.push(record);
    else buckets.set(meta.key, { meta, records: [record] });
  }

  // For select fields, keep configured options visible even if empty only when records exist?
  // Keep only non-empty buckets so grouped tables stay compact and match filters cleanly.
  const dir = direction === "desc" ? -1 : 1;
  return [...buckets.values()]
    .sort((left, right) => {
      if (left.meta.empty !== right.meta.empty) return left.meta.empty ? 1 : -1;
      const a = left.meta.sortKey;
      const b = right.meta.sortKey;
      if (typeof a === "number" && typeof b === "number") {
        return (a - b) * dir || left.meta.label.localeCompare(right.meta.label) * dir;
      }
      return String(a).localeCompare(String(b)) * dir;
    })
    .map(({ meta, records: groupRecords }) => ({
      key: meta.key,
      label: meta.label,
      empty: meta.empty,
      ...(meta.seedValue !== undefined ? { seedValue: meta.seedValue } : {}),
      ...(meta.tags ? { tags: meta.tags } : {}),
      records: groupRecords,
    }));
}
