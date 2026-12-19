import {
  getTablePageField,
  getTableViewColumns,
  isCalendarDate,
  type NamedTableView,
  type TableAttachment,
  type TableCellValue,
  type TableField,
  type TableRecord,
  type TableViewColumn,
} from "@edgeever/shared";

export type CardFieldFormatLabels = {
  checked: string;
  unchecked: string;
  attachmentCount: (count: number) => string;
};

const IMAGE_EXTENSION_PATTERN = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/i;

const pad2 = (value: number) => String(value).padStart(2, "0");

const formatLocalDateTime = (date: Date) =>
  `${String(date.getFullYear()).padStart(4, "0")}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

const orderedVisibleFields = (
  fields: readonly TableField[],
  viewColumns?: readonly TableViewColumn[],
): TableField[] => {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const columns = getTableViewColumns(
    [...fields],
    viewColumns ? ({ columns: [...viewColumns] } as NamedTableView) : undefined,
  );
  const seen = new Set<string>();
  const visible: TableField[] = [];
  for (const column of columns) {
    if (column.hidden || seen.has(column.fieldId)) continue;
    const field = byId.get(column.fieldId);
    if (!field) continue;
    seen.add(column.fieldId);
    visible.push(field);
  }
  return visible;
};

export function resolveCardTitleField(
  fields: readonly TableField[],
  viewColumns?: readonly TableViewColumn[],
): TableField | null {
  if (fields.length === 0) return null;
  const pageField = getTablePageField({ fields: [...fields] });
  if (pageField) return pageField;
  const visible = orderedVisibleFields(fields, viewColumns);
  return visible.find((field) => field.type === "text") ?? visible[0] ?? fields[0] ?? null;
}

export function resolveCardSummaryFields(
  fields: readonly TableField[],
  viewColumns: readonly TableViewColumn[] | undefined,
  excludeFieldIds: readonly string[],
): TableField[] {
  const excluded = new Set(excludeFieldIds);
  return orderedVisibleFields(fields, viewColumns).filter((field) => !excluded.has(field.id));
}

export function isImageTableAttachment(attachment: TableAttachment): boolean {
  if (attachment.mimeType.trim().toLowerCase().startsWith("image/")) return true;
  return IMAGE_EXTENSION_PATTERN.test(attachment.filename.trim());
}

export function findFirstCardCoverImage(
  record: TableRecord,
  coverFieldId: string | undefined,
  fields: readonly TableField[],
): TableAttachment | null {
  if (!coverFieldId) return null;
  const field = fields.find((item) => item.id === coverFieldId);
  if (!field || field.type !== "attachment") return null;
  const value = record.cells[coverFieldId];
  if (!Array.isArray(value)) return null;
  return value.find((attachment): attachment is TableAttachment => typeof attachment !== "string" && isImageTableAttachment(attachment)) ?? null;
}

export function isCardCellEmpty(field: TableField, value: TableCellValue): boolean {
  if (field.type === "attachment") return !Array.isArray(value) || value.length === 0;
  if (field.type === "multiSelect") return !Array.isArray(value) || value.length === 0;
  if (field.type === "checkbox") return value !== true;
  if (field.type === "number") {
    if (typeof value === "number") return !Number.isFinite(value);
    return value === null || value === undefined || String(value).trim() === "";
  }
  if (Array.isArray(value)) return value.length === 0;
  return value === null || value === undefined || String(value).trim() === "";
}

export function formatCardFieldValue(
  field: TableField,
  value: TableCellValue,
  labels: CardFieldFormatLabels,
): string {
  if (field.type === "attachment") {
    if (!Array.isArray(value) || value.length === 0) return "";
    return labels.attachmentCount(value.length);
  }
  if (field.type === "checkbox") {
    if (value === true) return labels.checked;
    if (value === false) return labels.unchecked;
    return "";
  }
  if (value === null || value === undefined || value === "") return "";
  if (field.type === "number") {
    if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
    return String(value).trim();
  }
  if (field.type === "datetime") {
    const raw = String(value).trim();
    if (!raw) return "";
    if (isCalendarDate(raw)) return raw;
    if (/[T:]/.test(raw)) {
      const parsed = new Date(raw);
      if (Number.isFinite(parsed.getTime())) return formatLocalDateTime(parsed);
    }
    return raw;
  }
  if (field.type === "date" || field.type === "url") {
    return String(value).trim();
  }
  if (field.type === "multiSelect") {
    if (!Array.isArray(value) || value.length === 0) return "";
    return value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).join(", ");
  }
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : item.filename)).filter(Boolean).join(", ");
  }
  return String(value).replace(/\s+/g, " ").trim();
}
