import { csvParseRows } from "d3-dsv";
import { coerceTableCell, TABLE_FIELD_LIMIT, TABLE_RECORD_LIMIT, TABLE_SCHEMA_VERSION, type LegacyTableDocument } from "../../../../../packages/shared/src/table";
import type { CellObject, WorkBook } from "xlsx";

export type ColumnType = "number" | "text";
export type SheetSource = {
  name: string; rows: string[][]; width: number; firstRow: number;
  missingResults: string[]; workbook: boolean;
};
export type SheetMapping = ReturnType<typeof mapSheet>;

const integerId = /^[+-]?\d{16,}$/;
const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const identifier = /编号|号码|编码|条码|邮编|序号|(?:^|[^a-z])(?:id|code|sku|zip)(?:$|[^a-z])/i;
const numberValue = (text: string) => {
  if (!numeric.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) return null;
  // A decimal longer than JS precision must not silently round into a number.
  const digits = text.split(/[eE]/)[0]!.replace(/[^0-9]/g, "").replace(/^0+|0+$/g, "");
  if ((value === 0 && digits) || (digits.length > 15 && String(value) !== text)) return null;
  return value;
};

// SheetJS returns JS numbers. Consult the original numeric tokens only for long
// integers, before their rounded JS representation can become an identifier.
async function originalNumbers(book: WorkBook, sheetIndex: number, addresses: Set<string>) {
  const { DOMParser } = await import("@xmldom/xmldom");
  const parts = book as WorkBook & {
    Directory: { workbooks: string[] };
    files: Record<string, { content: Uint8Array }>;
    Workbook: { Sheets: { id: string }[] };
  };
  const xml = (path: string) => {
    const entry = parts.files[path.replace(/^\//, "")];
    if (!entry) throw new Error("invalidSpreadsheet");
    return new DOMParser().parseFromString(new TextDecoder().decode(entry.content), "application/xml");
  };
  const workbookPath = parts.Directory.workbooks[0]!;
  const relations = xml(workbookPath.replace(/([^/]+)$/, "_rels/$1.rels"));
  const rid = parts.Workbook.Sheets[sheetIndex]!.id;
  const rel = Array.from(relations.getElementsByTagNameNS("*", "Relationship")).find(item => item.getAttribute("Id") === rid);
  const target = rel?.getAttribute("Target");
  if (!target) throw new Error("invalidSpreadsheet");
  const path = new URL(target, new URL(workbookPath, "https://workbook.invalid")).pathname;
  const result = new Map<string, string>();
  for (const cell of Array.from(xml(path).getElementsByTagNameNS("*", "c"))) {
    const address = cell.getAttribute("r");
    if (!address || !addresses.has(address)) continue;
    const value = cell.getElementsByTagNameNS("*", "v")[0]?.textContent;
    if (value) result.set(address, value);
  }
  if (result.size !== addresses.size) throw new Error("invalidSpreadsheet");
  return result;
}

export async function parseSpreadsheet(file: File) {
  const sheets: SheetSource[] = [], skipped: string[] = [];
  function add(sheet: SheetSource) {
    if (sheet.width) sheets.push(sheet);
    else skipped.push(sheet.name);
  }
  if (/\.csv$/i.test(file.name)) {
    const rows = csvParseRows((await file.text()).replace(/^\uFEFF/, ""));
    const first = rows.findIndex(row => row.some(value => value !== ""));
    add({ name: file.name.slice(0, -4), rows, firstRow: first + 1, width: first < 0 ? 0 : rows.reduce((max, row) => Math.max(max, row.length), 0), missingResults: [], workbook: false });
  } else if (/\.xlsx$/i.test(file.name)) {
    const { read, utils, SSF } = await import("xlsx");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("invalidSpreadsheet");
    const book = read(bytes, { cellNF: true, sheetStubs: true, bookFiles: true, cellHTML: false });
    if (book.bookType !== "xlsx") throw new Error("invalidSpreadsheet");
    for (const [index, name] of book.SheetNames.entries()) {
      const ws = book.Sheets[name];
      if (!ws) throw new Error("invalidSpreadsheet");
      const rows: string[][] = [], missingResults: string[] = [];
      let width = 0, firstRow = Infinity;
      const longNumbers = new Set<string>();
      for (const [address, cell] of Object.entries(ws) as [string, CellObject][]) {
        if (address.startsWith("!")) continue;
        const missing = (cell.f || cell.F || cell.t === "e") && (cell.t === "z" || cell.t === "e" || cell.v == null || cell.v === "");
        if (missing) missingResults.push(address);
        else if (cell.t === "z" || cell.v == null || cell.v === "") continue;
        const { r, c } = utils.decode_cell(address);
        firstRow = Math.min(firstRow, r + 1);
        width = Math.max(width, c + 1);
        const row = rows[r] ??= [];
        if (missing) row[c] = "";
        else if (cell.t === "n" && (SSF.is_date(String(cell.z)) || /^0\d/.test(cell.w ?? ""))) row[c] = cell.w ?? String(cell.v);
        else {
          row[c] = String(cell.v);
          if (cell.t === "n" && Math.abs(Number(cell.v)) >= 1e15 && Number.isInteger(cell.v)) longNumbers.add(address);
        }
      }
      if (longNumbers.size) {
        for (const [address, value] of await originalNumbers(book, index, longNumbers)) {
          const { r, c } = utils.decode_cell(address);
          rows[r]![c] = value;
        }
      }
      add({ name, rows, width, firstRow, missingResults, workbook: true });
    }
  } else throw new Error("spreadsheetFiles");
  return { sheets, skipped };
}

export function mapSheet(sheet: SheetSource, header: number, overrides: Record<number, ColumnType> = {}) {
  const start = header;
  const count = sheet.rows.length - start;
  // Even an oversized worksheet gets a bounded preview. It cannot be written.
  const width = Math.min(sheet.width, TABLE_FIELD_LIMIT);
  let normalizedHeader = false;
  const names = Array.from({ length: width }, (_, i) => {
    const raw = (header && sheet.rows[header - 1]?.[i]) || "";
    const name = raw.replace(/\s+/g, " ").trim();
    if (name !== raw) normalizedHeader = true;
    return name || `Column ${i + 1}`;
  });
  const sample = sheet.rows.slice(start, start + 4);
  const types: ColumnType[] = [];
  let error = "";
  const oversized = count > TABLE_RECORD_LIMIT || sheet.width > TABLE_FIELD_LIMIT;
  if (oversized) error = "dimensions";
  else if (sheet.name.length > 160) error = "titleLength";
  for (let c = 0; c < width; c++) {
    const name = names[c]!;
    let hasValue = false, canInfer = !identifier.test(name) && !/(?:Id|ID|Code)$/.test(name), convertible = true;
    if (!error && name.length > 80) error = "headerName";
    for (let r = start; r < sheet.rows.length && !oversized; r++) {
      const text = sheet.rows[r]?.[c];
      if (!text) continue;
      hasValue = true;
      if (numberValue(text) === null) convertible = false;
      if (integerId.test(text) || /^[+-]?0\d/.test(text)) canInfer = false;
      if (!error && coerceTableCell({ id: "", name, type: "text" }, text) !== text) error = "cellLength";
    }
    const type = overrides[c] ?? (hasValue && canInfer && convertible ? "number" : "text");
    types.push(type);
    if (!error && type === "number" && !convertible) error = "invalidNumber";
  }
  return { header, count, names, types, sample, normalizedHeader, error };
}

export function buildSpreadsheetTable(sheet: SheetSource, map: SheetMapping): LegacyTableDocument {
  if (map.error) throw new Error(map.error);
  const fields = map.names.map((name, c) => ({ id: `fld_${c + 1}`, name, type: map.types[c]! }));
  const start = map.header;
  const records = Array.from({ length: map.count }, (_, i) => ({
    id: `rec_${i + 1}`,
    cells: Object.fromEntries(fields.map((field, c) => {
      const text = sheet.rows[start + i]?.[c] ?? "";
      return [field.id, field.type === "number" ? numberValue(text) : text];
    })),
  }));
  return { schemaVersion: TABLE_SCHEMA_VERSION, fields, records, view: { filters: [], sort: null } };
}
