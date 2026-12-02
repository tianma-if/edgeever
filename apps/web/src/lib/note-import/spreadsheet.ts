import { csvParseRows } from "d3-dsv";
import { CELL_TEXT_LIMIT, FIELD_NAME_LIMIT, TABLE_FIELD_LIMIT, TABLE_RECORD_LIMIT, TABLE_SCHEMA_VERSION, type LegacyTableDocument } from "@edgeever/shared/table";
import type { CellObject, WorkBook } from "xlsx";

export type ColumnType = "number" | "text";
export type SheetSource = {
  name: string; rows: string[][]; firstRow: number;
  missingResults: string[]; workbook: boolean;
};
export type SheetMapping = ReturnType<typeof mapSheet>;

const integerId = /^[+-]?\d{16,}$/;
const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const identifier = /编号|号码|编码|条码|邮编|序号|(?:^|[^a-z])(?:id|code|sku|zip)(?:$|[^a-z])/i;
// Number(text) already accounts for sign and exponent. Compare the significant
// decimal digits to catch any precision loss that would be visible on export.
const digits = (text: string) => text.split(/e/i)[0]!.replace(/[^0-9]/g, "").replace(/^0+|0+$/g, "");
const numberValue = (text: string) => {
  if (!numeric.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && digits(String(value)) === digits(text) ? value : null;
};

// SheetJS converts numeric tokens to doubles and absent boolean caches to false.
// Resolve its worksheet part and retain the saved values for those cells.
async function worksheetValues(book: WorkBook, sheetIndex: number, utils: typeof import("xlsx").utils) {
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
  const rows = xml(path).getElementsByTagNameNS("*", "row");
  let r = 0;
  for (const row of Array.from(rows)) {
    if (row.hasAttribute("r")) r = Number(row.getAttribute("r")) - 1;
    let c = 0;
    for (const cell of Array.from(row.getElementsByTagNameNS("*", "c"))) {
      const address = cell.getAttribute("r") || utils.encode_cell({ r, c });
      c = utils.decode_cell(address).c + 1;
      const value = cell.getElementsByTagNameNS("*", "v")[0]?.textContent;
      if (value != null) result.set(address, value);
    }
    r++;
  }
  return result;
}

export async function parseSpreadsheet(file: File) {
  const sheets: SheetSource[] = [], skipped: string[] = [];
  function add(sheet: SheetSource) {
    if (sheet.firstRow > 0) sheets.push(sheet);
    else skipped.push(sheet.name);
  }
  if (/\.csv$/i.test(file.name)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
    let text: string;
    try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
    catch { throw new Error("csvEncoding"); }
    const rows = csvParseRows(text);
    const first = rows.findIndex(row => row.some(value => value !== ""));
    add({ name: file.name.slice(0, -4), rows, firstRow: first + 1, missingResults: [], workbook: false });
  } else if (/\.xlsx$/i.test(file.name)) {
    const { read, utils, SSF } = await import("xlsx");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const book = read(bytes, { cellNF: true, sheetStubs: true, bookFiles: true, cellHTML: false });
    if (book.bookType !== "xlsx") throw new Error("invalidSpreadsheet");
    for (const [index, name] of book.SheetNames.entries()) {
      const ws = book.Sheets[name];
      if (!ws) throw new Error("invalidSpreadsheet");
      const rows: string[][] = [], missingResults: string[] = [];
      let firstRow = 0;
      let savedValues: Map<string, string> | undefined;
      for (const [address, cell] of Object.entries(ws) as [string, CellObject][]) {
        if (address.startsWith("!")) continue;
        const formula = cell.f || cell.F;
        const longInteger = cell.t === "n" && Number.isInteger(cell.v) && Math.abs(Number(cell.v)) >= 1e15;
        const checkBoolean = formula && cell.t === "b" && !cell.v;
        if (longInteger || checkBoolean) savedValues ??= await worksheetValues(book, index, utils);
        const saved = savedValues?.get(address);
        const missing = cell.t === "e" || (formula && (cell.t === "z" || cell.v == null || cell.v === "" || (checkBoolean && !saved)));
        if (missing) missingResults.push(address);
        else if (cell.t === "z" || cell.v == null || cell.v === "") continue;
        const { r, c } = utils.decode_cell(address);
        if (!firstRow || r + 1 < firstRow) firstRow = r + 1;
        const row = rows[r] ??= [];
        const format = typeof cell.z === "string" ? cell.z : "";
        if (missing) row[c] = "";
        else if (cell.t !== "n") row[c] = String(cell.v);
        else if (longInteger && saved && /^\d+$/.test(saved) && format && /^0+$/.test(format)) row[c] = saved.padStart(format.length, "0");
        else if ((format && SSF.is_date(format)) || /^0\d/.test(cell.w ?? "")) row[c] = cell.w ?? String(cell.v);
        else row[c] = longInteger && saved ? saved : String(cell.v);
      }
      add({ name, rows, firstRow, missingResults, workbook: true });
    }
  } else throw new Error("spreadsheetFiles");
  return { sheets, skipped };
}

export function mapSheet(sheet: SheetSource, header: number, overrides: Record<number, ColumnType> = {}) {
  const count = sheet.rows.length - header;
  // Even an oversized worksheet gets a bounded preview. It cannot be written.
  const width = sheet.rows.reduce((max, row, i) => i >= header - 1 ? Math.max(max, row.length) : max, 0);
  const previewWidth = Math.min(width, TABLE_FIELD_LIMIT);
  let normalizedHeader = false;
  const names = Array.from({ length: previewWidth }, (_, i) => {
    const raw = (header && sheet.rows[header - 1]?.[i]) || "";
    const name = raw.replace(/\s+/g, " ").trim();
    if (name !== raw) normalizedHeader = true;
    return name || `Column ${i + 1}`;
  });
  const sample = sheet.rows.slice(header, header + 4).map(row => row.slice(0, previewWidth));
  const types: ColumnType[] = [];
  let error = "";
  const oversized = count > TABLE_RECORD_LIMIT || width > TABLE_FIELD_LIMIT;
  if (oversized) error = "dimensions";
  else if (sheet.name.trim().length > 160) error = "titleLength";
  for (let c = 0; c < previewWidth; c++) {
    const name = names[c]!;
    let hasValue = false, canInfer = !identifier.test(name) && !/(?:Id|ID|Code)$/.test(name), convertible = true;
    let textTooLong = false;
    if (!error && name.length > FIELD_NAME_LIMIT) error = "headerName";
    for (let r = header; r < sheet.rows.length && !oversized; r++) {
      const text = sheet.rows[r]?.[c];
      if (!text) continue;
      hasValue = true;
      if (numberValue(text) === null) convertible = false;
      if (integerId.test(text) || /^[+-]?0\d/.test(text)) canInfer = false;
      if (text.length > CELL_TEXT_LIMIT) textTooLong = true;
    }
    const type = overrides[c] ?? (hasValue && canInfer && convertible ? "number" : "text");
    types.push(type);
    if (!error && type === "text" && textTooLong) error = "cellLength";
    if (!error && type === "number" && !convertible) error = "invalidNumber";
  }
  return { header, count, width, names, types, sample, normalizedHeader, error };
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
