import type { TableCellValue, TableField, TableRecord } from "./table";

const cellSearchText = (field: TableField, value: TableCellValue | undefined): string => {
  if (value === null || value === undefined || value === "") return "";
  if (field.type === "checkbox") return value === true ? "true" : "false";
  if (field.type === "attachment" && Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : item.filename)).join(" ");
  }
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : item.filename)).join(" ");
  }
  return String(value);
};

export function matchesTableQuickSearch(
  fields: readonly TableField[],
  record: TableRecord,
  query: string,
): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  const terms = needle.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = fields
    .map((field) => cellSearchText(field, record.cells[field.id]))
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function filterTableRecordsBySearch(
  fields: readonly TableField[],
  records: readonly TableRecord[],
  query: string,
): TableRecord[] {
  const needle = query.trim();
  if (!needle) return [...records];
  return records.filter((record) => matchesTableQuickSearch(fields, record, needle));
}
