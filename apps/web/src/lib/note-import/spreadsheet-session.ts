import { serializeTableDocument } from "../../../../../packages/shared/src/table";
import type { ImportFile, ImportIndex, ImportNote, ImportSummary } from "@edgeever/shared/note-import/types";
import { buildSpreadsheetTable, mapSheet, parseSpreadsheet, type ColumnType, type SheetSource } from "./spreadsheet";

export type SheetChange = { key: string } & ({ selected: boolean } | { header: number } | { column: number; type: ColumnType });
type Entry = {
  source: SheetSource; note: ImportNote; header: number; overrides: Record<number, ColumnType>;
  selected: boolean; mapping: ReturnType<typeof mapSheet>;
};

export class SpreadsheetSession {
  private entries = new Map<string, Entry>();
  private skipped: string[] = [];
  constructor(private files: ImportFile[], private index: ImportIndex, private id: string) {}

  async scan(signal: AbortSignal, progress: (path: string) => void) {
    for (const { file, path } of this.files) {
      signal.throwIfAborted();
      progress(path);
      const result = await parseSpreadsheet(file);
      this.skipped.push(...result.skipped.map(name => `${path} / ${name}`));
      for (const source of result.sheets) {
        signal.throwIfAborted();
        const key = String(this.entries.size + 1).padStart(6, "0");
        const note: ImportNote = { key, entryKey: key, path: source.workbook ? `${path} / ${source.name}` : path,
          title: source.name, notebookKey: "", tags: [], resources: [] };
        this.entries.set(key, { source, note, header: source.firstRow, overrides: {}, selected: true, mapping: mapSheet(source, source.firstRow) });
        await this.index.put("note", key, note);
      }
    }
    return this.preview();
  }

  private preview() {
    const sheets = Array.from(this.entries, ([key, entry]) => ({
      key, path: entry.note.path, name: entry.source.name, width: entry.source.width, lastRow: entry.source.rows.length,
      missingResults: entry.source.missingResults, workbook: entry.source.workbook, selected: entry.selected, ...entry.mapping,
    }));
    const selected = sheets.filter(sheet => sheet.selected);
    const summary: ImportSummary = { id: this.id, format: "spreadsheet", notebooks: 0, notes: selected.length, resources: 0,
      errors: selected.filter(sheet => sheet.error).length, warnings: selected.filter(sheet => sheet.missingResults.length).length };
    return { ...summary, spreadsheet: { sheets, skipped: this.skipped } };
  }

  async configure(change: SheetChange) {
    const entry = this.entries.get(change.key)!;
    if ("selected" in change) {
      entry.selected = change.selected;
      if (change.selected) await this.index.put("note", change.key, entry.note);
      else await this.index.remove("note", change.key);
    } else {
      if ("header" in change) {
        if (!Number.isInteger(change.header) || change.header < 0 || change.header > entry.source.rows.length) throw new Error("invalidHeader");
        entry.header = change.header;
        entry.overrides = {};
      } else entry.overrides[change.column] = change.type;
      entry.mapping = mapSheet(entry.source, entry.header, entry.overrides);
    }
    return this.preview();
  }

  async readNote(key: string) {
    const entry = this.entries.get(key)!;
    const table = buildSpreadsheetTable(entry.source, entry.mapping);
    return { note: entry.note, contentMarkdown: serializeTableDocument(table) };
  }
}
export type SpreadsheetSummary = Awaited<ReturnType<SpreadsheetSession["scan"]>>;
