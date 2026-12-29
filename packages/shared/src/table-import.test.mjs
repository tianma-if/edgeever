import { describe, expect, test } from "bun:test";
import {
  importCsvRowsIntoTable,
  isCsvImportableField,
  prepareCsvTableImport,
  suggestCsvColumnMappings,
  TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_RECORD_LIMIT,
  tableDocumentToCsv,
} from "./table.ts";

const makeDocument = () => ({
  schemaVersion: TABLE_ENGINE_SCHEMA_VERSION,
  fields: [
    { id: "fld_name", name: "名称", type: "text", page: true },
    { id: "fld_count", name: "数量", type: "number", trackHistory: true },
    { id: "fld_done", name: "完成", type: "checkbox" },
    { id: "fld_date", name: "日期", type: "date" },
    { id: "fld_dt", name: "时间", type: "datetime" },
    { id: "fld_url", name: "链接", type: "url" },
    { id: "fld_status", name: "状态", type: "select", options: ["待办", "完成"], trackHistory: true },
    { id: "fld_tags", name: "分类", type: "multiSelect", options: ["A", "B", "C"] },
    { id: "fld_attach", name: "附件", type: "attachment" },
    { id: "fld_formula", name: "双倍", type: "number" },
  ],
  computed: {
    fld_formula: { op: "multiply", left: { field: "fld_count" }, right: 2 },
  },
  rules: [
    {
      trigger: "create",
      condition: true,
      actions: [{ field: "fld_status", value: "完成" }],
    },
  ],
  records: [
    {
      id: "rec_1",
      cells: {
        fld_name: "已有记录",
        fld_count: 3,
        fld_done: false,
        fld_date: "2026-01-01",
        fld_dt: "",
        fld_url: "",
        fld_status: "待办",
        fld_tags: ["A"],
        fld_attach: [],
        fld_formula: null,
      },
    },
  ],
  history: { events: [], deleted: [] },
  views: [{ id: "view_default", name: "", match: "all", filters: [], sorts: [] }],
});

describe("table CSV import", () => {
  test("auto-maps importable fields by header name while skipping formula, attachment, and duplicate columns", () => {
    const doc = makeDocument();
    expect(isCsvImportableField(doc, doc.fields[8])).toBe(false);
    expect(isCsvImportableField(doc, doc.fields[9])).toBe(false);
    expect(isCsvImportableField(doc, doc.fields[0])).toBe(true);

    const mappings = suggestCsvColumnMappings(
      [" 名称 ", "数量", "数量", "附件", "双倍", "未知列"],
      doc,
    );
    expect(mappings).toEqual(["fld_name", "fld_count", null, null, null, null]);
  });

  test("validates typed values, round-trips multiSelect semicolon exports, and rejects invalid rows", () => {
    const doc = makeDocument();
    const exported = tableDocumentToCsv(doc, [
      {
        id: "rec_export",
        cells: {
          fld_name: "导入项",
          fld_count: 12.5,
          fld_done: true,
          fld_date: "2026-12-29",
          fld_dt: "2026-12-29T10:30:00.000Z",
          fld_url: "https://example.com/a",
          fld_status: "待办",
          fld_tags: ["A", "C"],
          fld_attach: [],
          fld_formula: null,
        },
      },
    ]);
    const csvLines = exported.replace(/^\uFEFF/, "").split("\n").map((line) => line.split(","));
    const mappings = suggestCsvColumnMappings(csvLines[0], doc);
    const prepared = prepareCsvTableImport({
      document: doc,
      rows: csvLines,
      hasHeader: true,
      columnMappings: mappings,
    });

    expect(prepared.totalErrorCount).toBe(0);
    expect(prepared.totalRows).toBe(1);
    expect(prepared.parsedRows[0]).toEqual({
      fld_name: "导入项",
      fld_count: 12.5,
      fld_done: true,
      fld_date: "2026-12-29",
      fld_dt: "2026-12-29T10:30:00.000Z",
      fld_url: "https://example.com/a",
      fld_status: "待办",
      fld_tags: ["A", "C"],
    });

    const bad = prepareCsvTableImport({
      document: doc,
      rows: [
        ["名称", "数量", "完成", "日期", "链接", "状态"],
        ["正常", "abc", "maybe", "2026-02-30", "ftp://bad", "未知选项"],
      ],
      hasHeader: true,
      columnMappings: ["fld_name", "fld_count", "fld_done", "fld_date", "fld_url", "fld_status"],
    });
    expect(bad.totalErrorCount).toBe(5);
    expect(bad.errors.map((e) => e.code)).toEqual([
      "invalidNumber",
      "invalidCheckbox",
      "invalidDate",
      "invalidUrl",
      "invalidOption",
    ]);
  });

  test("records import history with source='import', skips automation rules, and optionally adds missing options", () => {
    const doc = makeDocument();
    const prepared = prepareCsvTableImport({
      document: doc,
      rows: [
        ["名称", "数量", "状态", "分类"],
        ["新增 A", "5", "进行中", "B, D"],
        ["", "", "", ""],
        ["新增 B", "8", "待办", "A"],
      ],
      hasHeader: true,
      columnMappings: ["fld_name", "fld_count", "fld_status", "fld_tags"],
      createMissingOptions: true,
    });

    expect(prepared.totalErrorCount).toBe(0);
    expect(prepared.skippedEmptyRows).toBe(1);
    expect(prepared.addedOptionsByField).toEqual({
      fld_status: ["进行中"],
      fld_tags: ["D"],
    });

    const next = importCsvRowsIntoTable(doc, prepared, {
      occurredAt: "2026-12-29T15:00:00.000Z",
      operationId: "op_import_1",
    });

    expect(next.records).toHaveLength(3);
    // Automation rule (which forces fld_status -> "完成") must NOT fire during CSV import.
    expect(next.records[1].cells.fld_status).toBe("进行中");
    expect(next.records[2].cells.fld_status).toBe("待办");
    expect(next.fields.find((f) => f.id === "fld_status")?.options).toEqual(["待办", "完成", "进行中"]);
    expect(next.fields.find((f) => f.id === "fld_tags")?.options).toEqual(["A", "B", "C", "D"]);

    const importEvents = next.history?.events ?? [];
    expect(importEvents.length).toBe(4);
    expect(importEvents.every((e) => e.source === "import" && e.operationId === "op_import_1")).toBe(true);
  });

  test("enforces TABLE_RECORD_LIMIT capacity without creating partial records", () => {
    const doc = makeDocument();
    const rows = [["名称"]];
    for (let i = 0; i < TABLE_RECORD_LIMIT; i++) rows.push([`行 ${i}`]);
    const prepared = prepareCsvTableImport({
      document: doc,
      rows,
      hasHeader: true,
      columnMappings: ["fld_name"],
    });
    expect(prepared.recordLimitExceeded).toBe(true);
    expect(importCsvRowsIntoTable(doc, prepared)).toBe(doc);
  });
});
