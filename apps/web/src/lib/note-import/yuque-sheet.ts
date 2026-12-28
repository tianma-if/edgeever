import { serializeTableDocument, TABLE_FIELD_LIMIT, TABLE_RECORD_LIMIT } from "@edgeever/shared/table";
import { buildSpreadsheetTable, mapSheet, type SheetSource } from "./spreadsheet";

export type YuqueSheet = {
  name: string; markdown: () => string; rows: number; columns: number;
  formulas: number; missing: number; unsupported: number;
};

const MAX_SHEET_CHARACTERS = 64 * 1024 * 1024;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function decode(body: string, signal: AbortSignal) {
  const { sheet, format } = JSON.parse(body);
  if (format !== "lakesheet" || typeof sheet !== "string" || /[\u0100-\uffff]/.test(sheet)) throw new Error("invalidSheet");
  const bytes = Uint8Array.from(sheet, (ch: string) => ch.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"), { signal });
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > MAX_SHEET_CHARACTERS) {
      await reader.cancel();
      throw new Error("invalidSheet");
    }
  }
  const sheets = JSON.parse(text + decoder.decode());
  if (!Array.isArray(sheets) || !sheets.length) throw new Error("invalidSheet");
  return sheets;
}

function coordinate(key: string, limit: number) {
  if (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= limit) throw new Error("dimensions");
  return Number(key);
}

function worksheet(sheet: unknown): YuqueSheet {
  if (!record(sheet) || !record(sheet.data) || typeof sheet.name !== "string") throw new Error("invalidSheet");
  const rows: string[][] = [];
  const asText: Record<number, "text"> = {};
  let formulas = 0, missing = 0, unsupported = 0, populated = false;
  for (const [r, cells] of Object.entries(sheet.data)) {
    if (!record(cells)) throw new Error("invalidSheet");
    const row = coordinate(r, TABLE_RECORD_LIMIT);
    const values: string[] = [];
    rows[row] = values;
    for (const [c, cell] of Object.entries(cells)) {
      if (!record(cell)) throw new Error("invalidSheet");
      const col = coordinate(c, TABLE_FIELD_LIMIT);
      values[col] = "";
      let value = cell.v;
      if (record(value) && value.class === "formula") {
        formulas++;
        value = value.error ? undefined : value.value;
        if (value == null || value === "" || record(value) || (typeof value === "string" && /^#(?:DIV\/0!|N\/A|REF!|VALUE!|NUM!|NAME\?|NULL!|SPILL!|CALC!)$/i.test(value))) {
          missing++;
          continue;
        }
      } else if (record(value) && value.class === "select" && Array.isArray(value.value) && value.value.every(item => typeof item === "string")) {
        value = value.value.join(", ");
      }
      if (value == null || value === "") continue;
      if (typeof value !== "number" && typeof value !== "string" && typeof value !== "boolean") {
        unsupported++;
        continue;
      }
      if (typeof value === "number" && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
        unsupported++;
        continue;
      }
      if (typeof value !== "number") asText[col] = "text";
      values[col] = String(value);
      populated = true;
    }
  }
  if (!populated) throw new Error("emptySheet");
  const source: SheetSource = { name: sheet.name, rows, firstRow: 1, missingResults: [], workbook: true };
  const mapping = mapSheet(source, 0, asText);
  if (mapping.error) throw new Error(mapping.error);
  const markdown = () => serializeTableDocument(buildSpreadsheetTable(source, mapping));
  return { name: sheet.name, rows: rows.length, columns: mapping.width, formulas, missing, unsupported, markdown };
}

export async function readYuqueSheets(body: string, signal: AbortSignal) {
  const sheets = await decode(body, signal);
  return sheets.map((sheet: unknown) => {
    try {
      return worksheet(sheet);
    } catch {
      return null;
    }
  });
}
