import {
  getTableViewColumns,
  tableDisplayRecord,
  tableDocumentToCsv,
  type NamedTableView,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
} from "@edgeever/shared";

const sanitizeFilename = (raw: string, fallback: string) =>
  (raw.trim() || fallback).replace(/[\\/:*?"<>|]/g, "-").slice(0, 80);

const triggerBlobDownload = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

export function exportTableToCsv(
  document: TableDocument,
  records: TableRecord[],
  title: string,
  fallbackName: string,
) {
  const blob = new Blob([tableDocumentToCsv(document, records)], { type: "text/csv;charset=utf-8" });
  triggerBlobDownload(blob, `${sanitizeFilename(title, fallbackName)}.csv`);
}

const xlsxCellValue = (field: TableField, value: TableCellValue | undefined): string | number | boolean => {
  if (value === null || value === undefined) return "";
  if (field.type === "checkbox") return value === true;
  if (field.type === "number") return typeof value === "number" && Number.isFinite(value) ? value : "";
  if (field.type === "attachment" && Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : item.filename)).filter(Boolean).join("; ");
  }
  if (field.type === "multiSelect" && Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string").join(", ");
  }
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : item.filename)).filter(Boolean).join(", ");
  }
  return String(value);
};

export function buildXlsxRows(
  document: TableDocument,
  records: readonly TableRecord[],
  view?: NamedTableView,
): { headers: string[]; rows: (string | number | boolean)[][]; colWidths: number[] } {
  const byId = new Map(document.fields.map((field) => [field.id, field]));
  const ordered = view
    ? getTableViewColumns(document.fields, view)
      .filter((col) => !col.hidden)
      .map((col) => byId.get(col.fieldId))
      .filter((field): field is TableField => Boolean(field))
    : document.fields;
  const fields = ordered.length > 0 ? ordered : document.fields;
  const headers = fields.map((field) => field.name);
  const widths = headers.map((header) => Math.max(10, Math.min(48, header.length + 4)));
  const rows = records.map((record) => {
    const displayed = tableDisplayRecord(document, record);
    return fields.map((field, index) => {
      const cell = xlsxCellValue(field, displayed.cells[field.id]);
      const len = String(cell).length + 2;
      if (len > widths[index]!) widths[index] = Math.min(48, len);
      return cell;
    });
  });
  return { headers, rows, colWidths: widths };
}

export async function exportTableToXlsx(
  document: TableDocument,
  records: readonly TableRecord[],
  view: NamedTableView | undefined,
  title: string,
  fallbackName: string,
) {
  const XLSX = await import("xlsx");
  const { headers, rows, colWidths } = buildXlsxRows(document, records, view);
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  sheet["!cols"] = colWidths.map((wch) => ({ wch }));
  const workbook = XLSX.utils.book_new();
  const sheetName = sanitizeFilename(title, fallbackName).slice(0, 31) || "Sheet1";
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerBlobDownload(blob, `${sanitizeFilename(title, fallbackName)}.xlsx`);
}
