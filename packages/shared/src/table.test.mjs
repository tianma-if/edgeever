import { describe, expect, test } from "bun:test";
import { Base64 } from "js-base64";
import { markdownToDoc } from "./content.ts";
import {
  addTableField,
  addTableRecord,
  applyTableView,
  createDefaultTableDocument,
  createStarterTableDocument,
  defaultAutoFillDateValue,
  duplicateTableRecord,
  listTableAttachmentResourceIds,
  tableAttachmentUrl,
  hasTableDocumentMarker,
  parseTableDocument,
  parseTableDocumentMetadata,
  tablePageEntryFromPrefix,
  removeTableField,
  replaceTableView,
  serializeTableDocument,
  stripTableDocumentMarker,
  tableDocumentToCsv,
  tableFallbackMarkdown,
  updateTableCell,
  updateTableField,
  getTablePageField,
  getTableSummary,
  getTableViews,
  isCalendarDate,
  saveTableViews,
  setTablePageField,
} from "./table.ts";

describe("structured table documents", () => {
  test("calendar placement only accepts real days, not timestamps or normalized overflow dates", () => {
    expect(isCalendarDate("2028-02-29")).toBe(true);
    for (const value of ["2026-02-29", "2026-04-31", "2026-12-12T00:00:00Z", "TBD", "", null]) {
      expect(isCalendarDate(value)).toBe(false);
    }
  });

  test("hidden and frozen columns cannot leave a grid inaccessible", () => {
    const seed = createDefaultTableDocument();
    const [grid] = getTableViews(seed);
    const columns = seed.fields.map(({ id }) => ({ fieldId: id, hidden: true }));
    expect(() => saveTableViews(seed, [{ ...grid, columns }])).toThrow();
    columns[0] = { fieldId: seed.fields[0].id, freezeEnd: true };
    const saved = saveTableViews(seed, [{ ...grid, columns }]);
    const restored = parseTableDocument(serializeTableDocument(saved));
    expect(getTableViews(restored)[0].columns).toEqual(columns);
    const removed = removeTableField(restored, seed.fields[0].id);
    expect(getTableViews(parseTableDocument(serializeTableDocument(removed)))[0].columns[0].hidden).toBeUndefined();
    columns[1] = { ...columns[1], freezeEnd: true };
    expect(() => saveTableViews(seed, [{ ...grid, columns }])).toThrow();
    columns[1].hidden = false;
    expect(() => saveTableViews(seed, [{ ...grid, columns }])).toThrow();
  });

  test("row heights upgrade legacy grids and round-trip per view", () => {
    const seed = createDefaultTableDocument();
    const [grid] = getTableViews(seed);
    expect(grid.rowHeight).toBeUndefined();
    for (const rowHeight of ["low", "medium", "high", "extraHigh", "auto"]) {
      const updated = saveTableViews(seed, [{ ...grid, rowHeight }]);
      expect(getTableViews(parseTableDocument(serializeTableDocument(updated)))[0].rowHeight).toBe(rowHeight);
    }
    expect(() => saveTableViews(seed, [{ ...grid, rowHeight: "invalid" }])).toThrow();
  });

  test("layout views upgrade on demand, retain field bindings and never downgrade on removal", () => {
    const seed = createDefaultTableDocument();
    const [grid] = getTableViews(seed);
    const board = { ...grid, id: "board", name: "Board", layout: { type: "board", fieldId: "fld_status" } };
    const calendar = { ...grid, id: "calendar", name: "Calendar", layout: { type: "calendar", fieldId: "fld_date" } };
    expect(saveTableViews(seed, [grid]).schemaVersion).toBe(1);
    const upgraded = saveTableViews(seed, [grid, board, calendar]);
    expect(upgraded.schemaVersion).toBe(3);
    const renamed = updateTableField(upgraded, "fld_status", { name: "Phase" });
    const restored = parseTableDocument(serializeTableDocument(renamed));
    expect(getTableViews(restored)).toEqual([grid, board, calendar]);
    expect(restored.records).toEqual(seed.records);
    expect(() => removeTableField(restored, "fld_date")).toThrow();
    expect(() => updateTableField(restored, "fld_status", { type: "text" })).toThrow();
    expect(saveTableViews(restored, [grid]).schemaVersion).toBe(3);
    expect(() => saveTableViews(seed, [{ ...board, layout: { type: "board", fieldId: "fld_date" } }])).toThrow();
  });

  test("round-trips fields, records, filters, and sort through the markdown envelope", () => {
    const seeded = createDefaultTableDocument();
    const withView = replaceTableView(updateTableCell(seeded, "rec_sample", "fld_name", "阅读清单"), {
      filters: [{ fieldId: "fld_status", operator: "eq", value: "未开始" }],
      sort: { fieldId: "fld_name", direction: "asc" },
    });
    const markdown = serializeTableDocument(withView);
    expect(hasTableDocumentMarker(markdown)).toBe(true);
    expect(stripTableDocumentMarker(markdown)).toBe(tableFallbackMarkdown(withView));
    expect(parseTableDocument(markdown)).toEqual(withView);
    expect(markdownToDoc(tableFallbackMarkdown(withView)).content?.some((node) => node.type === "table")).toBe(true);
    expect(JSON.stringify(markdownToDoc(stripTableDocumentMarker(markdown)))).not.toContain("edgeever-table-v1");
  });

  test("rejects a broken envelope without dropping the readable table", () => {
    const markdown = `${tableFallbackMarkdown(createDefaultTableDocument())}\n\n<!-- edgeever-table-v1:not-json -->`;
    expect(parseTableDocument(markdown)).toBeNull();
    expect(hasTableDocumentMarker(markdown)).toBe(true);
    expect(stripTableDocumentMarker(markdown)).toContain("| 名称 |");
    expect(getTableSummary(markdown)).toEqual({ structuredTable: false });
  });

  test("filters, sorts, and keeps an ordinary markdown table untouched", () => {
    let document = createDefaultTableDocument();
    document = addTableRecord(document, "rec_next");
    document = updateTableCell(document, "rec_next", "fld_name", "已完成的书");
    document = updateTableCell(document, "rec_next", "fld_status", "完成");
    document = updateTableCell(document, "rec_next", "fld_date", "2026-09-01");
    document = replaceTableView(document, {
      filters: [{ fieldId: "fld_name", operator: "contains", value: "书" }],
      sort: { fieldId: "fld_date", direction: "desc" },
    });
    expect(applyTableView(document).map((record) => record.id)).toEqual(["rec_next"]);
    expect(parseTableDocument("| 名称 |\n| --- |\n| 普通表格 |")).toBeNull();
  });

  test("coerces cells when a field type changes and refuses to remove the last field", () => {
    const document = updateTableField(createDefaultTableDocument(), "fld_name", { type: "number" });
    expect(document.records[0]?.cells.fld_name).toBeNull();
    const onlyName = removeTableField(removeTableField(document, "fld_status"), "fld_date");
    expect(removeTableField(onlyName, "fld_name").fields.map((field) => field.id)).toEqual(["fld_name"]);
  });

  test("exports csv for the rows currently in view and escapes commas", () => {
    const document = updateTableCell(createDefaultTableDocument(), "rec_sample", "fld_name", "甲,乙");
    expect(tableDocumentToCsv(document)).toContain('"甲,乙"');
    expect(tableDocumentToCsv(document).charCodeAt(0)).toBe(0xfeff);
  });

  test("summarizes a table note for the memo list", () => {
    expect(getTableSummary(serializeTableDocument(createDefaultTableDocument()))).toEqual({
      structuredTable: true,
      tablePreview: { fieldCount: 3, recordCount: 1, fieldNames: ["名称", "状态", "日期"] },
    });
  });

  test("adds a field onto every existing record", () => {
    const document = addTableField(createDefaultTableDocument(), { id: "fld_url", name: "链接", type: "url" });
    expect(document.records[0]?.cells.fld_url).toBe("");
    expect(document.fields.at(-1)?.name).toBe("链接");
  });

  test("stores attachment references and writes filename links into the readable table", () => {
    const files = [
      { resourceId: "res_brief", filename: "brief.pdf", mimeType: "application/pdf", byteSize: 12 },
      { resourceId: "res_shot", filename: "shot.png", mimeType: "image/png", byteSize: 34 },
    ];
    let document = addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" });
    document = updateTableCell(document, "rec_sample", "fld_files", files);
    expect(document.records[0]?.cells.fld_files).toEqual(files);
    expect(listTableAttachmentResourceIds(document)).toEqual(new Set(["res_brief", "res_shot"]));
    const markdown = tableFallbackMarkdown(document);
    expect(markdown).toContain(`[brief.pdf](${tableAttachmentUrl("res_brief")})`);
    expect(markdown).toContain(`[shot.png](${tableAttachmentUrl("res_shot")})`);
    expect(parseTableDocument(serializeTableDocument(document))?.records[0]?.cells.fld_files).toEqual(files);
    expect(tableDocumentToCsv(document)).toContain("brief.pdf; shot.png");
    const filled = replaceTableView(document, { filters: [{ fieldId: "fld_files", operator: "notEmpty" }], sort: null });
    expect(applyTableView(filled)).toHaveLength(1);
    const empty = updateTableCell(document, "rec_sample", "fld_files", []);
    expect(applyTableView(replaceTableView(empty, { filters: [{ fieldId: "fld_files", operator: "empty" }], sort: null }))).toHaveLength(1);
  });

  test("keeps ten unique attachments and turns a removed attachment field back into text", () => {
    const files = Array.from({ length: 12 }, (_, index) => ({
      resourceId: `res_${index}`,
      filename: `file-${index}.txt`,
      mimeType: "text/plain",
      byteSize: index,
    }));
    files.push({ resourceId: "res_0", filename: "duplicate.txt", mimeType: "text/plain", byteSize: 1 });
    let document = addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" });
    document = updateTableCell(document, "rec_sample", "fld_files", files);
    expect(document.records[0]?.cells.fld_files).toHaveLength(10);
    document = updateTableField(document, "fld_files", { type: "text" });
    expect(document.records[0]?.cells.fld_files).toContain("file-0.txt");
    expect(listTableAttachmentResourceIds(document).size).toBe(0);
  });
});


describe("named table views", () => {
  test("an existing v1 view keeps its matches and select sort order after upgrading", () => {
    let old = createDefaultTableDocument();
    old = updateTableField(old, "fld_status", { options: ["Zulu active", "Alpha active", "Other"] });
    old = updateTableCell(old, "rec_sample", "fld_status", "Zulu active");
    old = updateTableCell(addTableRecord(old, "rec_a"), "rec_a", "fld_status", "Alpha active");
    old = updateTableCell(addTableRecord(old, "rec_hidden"), "rec_hidden", "fld_status", "Other");
    old = replaceTableView(old, {
      // V1 select fields supported textual filters and lexicographic order.
      filters: [{ fieldId: "fld_status", operator: "contains", value: "ACTIVE" }],
      sort: { fieldId: "fld_status", direction: "asc" },
    });
    expect(applyTableView(old).map((r) => r.id)).toEqual(["rec_a", "rec_sample"]);
    const [initial] = getTableViews(parseTableDocument(serializeTableDocument(old)));
    expect(saveTableViews(old, [initial])).toEqual(old);
    const changedLegacy = saveTableViews(old, [{ ...initial,
      filters: [{ fieldId: "fld_name", operator: "eq", value: "示例记录" }],
    }]);
    expect(changedLegacy.schemaVersion).toBe(1);
    expect(applyTableView(changedLegacy).map((r) => r.id)).toEqual(["rec_sample"]);
    const next = saveTableViews(old, [initial, { id: "custom", name: "New", match: "all", filters: [],
      sorts: [{ fieldId: "fld_status", direction: "asc" }] }]);
    const decoded = parseTableDocument(serializeTableDocument(next));
    expect(decoded.schemaVersion).toBe(2);
    expect(applyTableView(decoded).map((r) => r.id)).toEqual(applyTableView(old).map((r) => r.id));
    expect(applyTableView(decoded, decoded.records, decoded.views[1]).map((r) => r.id).slice(0, 2))
      .toEqual(["rec_sample", "rec_a"]);
  });

  test("evaluates relative dates, numeric comparisons, boolean values and secondary sorts without changing the source", () => {
    let document = addTableField(createDefaultTableDocument(), { id: "fld_priority", name: "Priority", type: "number" });
    document = addTableField(document, { id: "fld_done", name: "Done", type: "checkbox" });
    for (const [id, priority, date, done] of [
      ["rec_sample", 10, "2026-11-08", false], ["rec_early", 10, "2026-11-02", false],
      ["rec_next", 99, "2026-11-09", false], ["rec_complete", 20, "2026-11-06", true],
      ["rec_empty", null, "2026-11-06", false], ["rec_tie", 10, "2026-11-02", false],
    ]) {
      document = addTableRecord(document, id);
      for (const [field, value] of Object.entries({ fld_priority: priority, fld_date: date, fld_done: done })) {
        document = updateTableCell(document, id, field, value);
      }
    }
    const view = { id: "week", name: "This week", match: "all", filters: [
      { fieldId: "fld_date", operator: "thisWeek" }, { fieldId: "fld_done", operator: "eq", value: false },
      { fieldId: "fld_priority", operator: "gte", value: 10 },
    ], sorts: [{ fieldId: "fld_priority", direction: "desc" }, { fieldId: "fld_date", direction: "asc" }] };
    const current = saveTableViews(document, [...getTableViews(document), view]);
    const week = new Date(2026, 10, 6, 12);
    expect(applyTableView(current, current.records, current.views[1], week).map((r) => r.id))
      .toEqual(["rec_early", "rec_tie", "rec_sample"]);
    expect(applyTableView(current, current.records, { ...current.views[1], match: "any" }, week)).toHaveLength(6);
    expect(current.records.map((r) => r.id)).toEqual(document.records.map((r) => r.id));
    const changed = updateTableField(current, "fld_priority", { type: "text" });
    expect(changed.views[1].filters.map((rule) => rule.fieldId)).toEqual(["fld_date", "fld_done"]);
    expect(removeTableField(changed, "fld_date").views[1].sorts.map((rule) => rule.fieldId)).toEqual(["fld_priority"]);
  });
});

test("legacy and named table metadata matches full parsing without changing marker bytes", () => {
  const legacy = updateTableCell(createDefaultTableDocument(), "rec_sample", "fld_name", "旧表 🧭\r text");
  const named = saveTableViews(legacy, [getTableViews(legacy)[0], { id: "other", name: "Other", match: "all", filters: [], sorts: [] }]);
  for (const table of [legacy, named]) {
    const raw = JSON.stringify(table);
    const encoded = Base64.encodeURI(raw);
    const markdown = serializeTableDocument(table);
    expect(markdown.endsWith("<!-- edgeever-table-v1:" + encoded + " -->")).toBe(true);
    const wrapped = markdown.replace(encoded, encoded.slice(0, 35) + "\n  " + encoded.slice(35));
    expect(parseTableDocument(wrapped)).toEqual(table);
    expect(parseTableDocumentMetadata(wrapped)).toEqual({ fields: table.fields, recordCount: table.records.length });
  }
});

test("metadata rejects markers the full parser cannot read", () => {
  const legacy = createDefaultTableDocument();
  const marker = (raw) => "<!-- edgeever-table-v1:" + Base64.encodeURI(raw) + " -->";
  const bad = [
    JSON.stringify({ ...legacy, records: [legacy.records[0], legacy.records[0]] }),
    JSON.stringify({ ...legacy, records: [{ id: "bad", cells: { fld_name: { toString: 42 } } }] }).replace('"toString"', '"toStr\\u0069ng"'),
    JSON.stringify({ ...legacy, schemaVersion: 2, views: [] }),
    "\uFEFF" + JSON.stringify(legacy),
  ];
  for (const raw of bad) {
    expect(parseTableDocument(marker(raw))).toBeNull();
    expect(parseTableDocumentMetadata(marker(raw))).toBeNull();
  }
});

test("row note entry supports any single text column and stays mutually exclusive", () => {
  let doc = addTableField(createDefaultTableDocument(), { id: "fld_notes", name: "Notes", type: "text" });
  doc = updateTableField(doc, "fld_name", { type: "number" });
  expect(getTablePageField(doc)).toBeNull();
  expect(getTablePageField(setTablePageField(doc, "fld_name"))).toBeNull();

  doc = setTablePageField(doc, "fld_notes");
  expect(getTablePageField(doc)?.id).toBe("fld_notes");
  const roundTrip = parseTableDocument(serializeTableDocument(doc));
  expect(getTablePageField(roundTrip)?.id).toBe("fld_notes");
  expect(getTablePageField(parseTableDocumentMetadata(serializeTableDocument(doc)))?.id).toBe("fld_notes");

  doc = addTableField(doc, { id: "fld_alt", name: "Alt", type: "text", page: true });
  expect(getTablePageField(doc)?.id).toBe("fld_notes");
  expect(doc.fields.find((field) => field.id === "fld_alt")?.page).toBeUndefined();

  doc = setTablePageField(doc, "fld_alt");
  expect(getTablePageField(doc)?.id).toBe("fld_alt");
  expect(doc.fields.find((field) => field.id === "fld_notes")?.page).toBeUndefined();

  const disabled = setTablePageField(doc, null);
  expect(getTablePageField(disabled)).toBeNull();
  expect(disabled.fields.find((field) => field.id === "fld_alt")?.page).toBe(false);

  const duplicateRaw = JSON.stringify({
    ...doc,
    fields: doc.fields.map((field) => field.type === "text" ? { ...field, page: true } : field),
  });
  const parsed = parseTableDocument("<!-- edgeever-table-v1:" + Base64.encodeURI(duplicateRaw) + " -->");
  expect(parsed?.fields.filter((field) => field.page === true).map((field) => field.id)).toEqual(["fld_notes"]);
});

test("reads a complete entry field from a legacy marker prefix and defers wide headers", () => {
  const table = createDefaultTableDocument();
  const prefix = () => serializeTableDocument(table).split("\n\n").at(-1).slice(0, 4096);
  table.records = Array.from({ length: 200 }, (_, i) => ({ id: String(i), cells: { fld_name: "内容".repeat(100) } }));
  table.fields[0].page = true;
  for (const schemaVersion of [1, 2, 3, 4]) {
    table.schemaVersion = schemaVersion;
    expect(tablePageEntryFromPrefix(prefix())).toBe(true);
  }
  table.schemaVersion = 1;
  table.fields[0].page = false;
  expect(tablePageEntryFromPrefix(prefix())).toBe(false);
  table.fields = Array.from({ length: 100 }, (_, i) => ({ id: String(i), name: "长字段名".repeat(10), type: "text", page: i === 99 }));
  expect(tablePageEntryFromPrefix(prefix())).toBeNull();
  expect(getTablePageField(parseTableDocumentMetadata(serializeTableDocument(table))).id).toBe("99");
});

test("v3 layouts and datetime fields preserve mutually exclusive row note columns", () => {
  let doc = addTableField(createDefaultTableDocument(), { id: "fld_notes", name: "Notes", type: "text" });
  doc = addTableField(doc, { id: "fld_started", name: "Started", type: "datetime" });
  doc = setTablePageField(doc, "fld_name");
  const grid = getTableViews(doc)[0];
  doc = saveTableViews(doc, [grid, { ...grid, id: "board", name: "Board", layout: { type: "board", fieldId: "fld_status" } }]);
  doc = updateTableCell(doc, "rec_sample", "fld_started", "2026-12-15T09:00:00+08:00");
  const roundTrip = parseTableDocument(serializeTableDocument(doc));
  expect(roundTrip.schemaVersion).toBe(3);
  expect(getTablePageField(roundTrip)?.id).toBe("fld_name");
  expect(getTableViews(roundTrip)[1].layout).toEqual({ type: "board", fieldId: "fld_status" });
  expect(roundTrip.records).toEqual(doc.records);
  const changed = updateTableField(roundTrip, "fld_name", { type: "number" });
  expect(getTablePageField(changed)).toBeNull();
  expect(changed.schemaVersion).toBe(3);
  expect(getTablePageField(setTablePageField(changed, "fld_notes"))?.id).toBe("fld_notes");
});

test("gallery, list, and chart layouts round-trip, validate field constraints, and clean optional bindings", () => {
  let doc = addTableField(createDefaultTableDocument(), { id: "fld_cover", name: "Cover", type: "attachment" });
  doc = addTableField(doc, { id: "fld_amount", name: "Amount", type: "number" });
  const [grid] = getTableViews(doc);
  const gallery = {
    ...grid,
    id: "gallery",
    name: "Gallery",
    layout: { type: "gallery", coverFieldId: "fld_cover", cardSize: "large", coverFit: "contain" },
  };
  const list = { ...grid, id: "list", name: "List", layout: { type: "list" } };
  const barChart = {
    ...grid,
    id: "chart_bar",
    name: "Status Chart",
    layout: { type: "chart", chartType: "bar", groupFieldId: "fld_status", aggregation: "sum", valueFieldId: "fld_amount" },
  };
  const dateChart = {
    ...grid,
    id: "chart_date",
    name: "Timeline Trend",
    layout: { type: "chart", chartType: "line", groupFieldId: "fld_date", aggregation: "count", dateGranularity: "month" },
  };

  const saved = saveTableViews(doc, [grid, gallery, list, barChart, dateChart]);
  expect(saved.schemaVersion).toBe(3);
  const restored = parseTableDocument(serializeTableDocument(saved));
  expect(getTableViews(restored)).toEqual([grid, gallery, list, barChart, dateChart]);

  // Required chart bindings cannot be removed or changed to incompatible types.
  expect(() => removeTableField(restored, "fld_status")).toThrow();
  expect(() => removeTableField(restored, "fld_amount")).toThrow();
  expect(() => updateTableField(restored, "fld_amount", { type: "text" })).toThrow();
  expect(() => updateTableField(restored, "fld_status", { type: "attachment" })).toThrow();

  // Changing date field to text keeps the chart valid by stripping dateGranularity.
  const dateToText = updateTableField(restored, "fld_date", { type: "text" });
  expect(getTableViews(dateToText).find((v) => v.id === "chart_date")?.layout).toEqual({
    type: "chart",
    chartType: "line",
    groupFieldId: "fld_date",
    aggregation: "count",
  });

  // Changing or deleting gallery coverFieldId clears the optional cover cleanly.
  const coverChanged = updateTableField(restored, "fld_cover", { type: "text" });
  expect(getTableViews(coverChanged).find((v) => v.id === "gallery")?.layout).toEqual({
    type: "gallery",
    cardSize: "large",
    coverFit: "contain",
  });
  const coverRemoved = removeTableField(restored, "fld_cover");
  expect(getTableViews(coverRemoved).find((v) => v.id === "gallery")?.layout).toEqual({
    type: "gallery",
    cardSize: "large",
    coverFit: "contain",
  });

  // Invalid configurations are rejected.
  expect(() => saveTableViews(doc, [{ ...gallery, layout: { type: "gallery", coverFieldId: "fld_name" } }])).toThrow();
  expect(() => saveTableViews(doc, [{ ...gallery, layout: { type: "gallery", cardSize: "huge" } }])).toThrow();
  expect(() => saveTableViews(doc, [{ ...barChart, layout: { type: "chart", chartType: "bar", groupFieldId: "fld_cover", aggregation: "count" } }])).toThrow();
  expect(() => saveTableViews(doc, [{ ...barChart, layout: { type: "chart", chartType: "bar", groupFieldId: "fld_status", aggregation: "count", valueFieldId: "fld_amount" } }])).toThrow();
  expect(() => saveTableViews(doc, [{ ...barChart, layout: { type: "chart", chartType: "donut", groupFieldId: "fld_status", aggregation: "avg" } }])).toThrow();
  expect(() => saveTableViews(doc, [{ ...barChart, layout: { type: "chart", chartType: "bar", groupFieldId: "fld_status", aggregation: "count", dateGranularity: "day" } }])).toThrow();
});

test("starter table document ships ready for table, board, calendar, gallery, list, and chart views", () => {
  const starter = createStarterTableDocument({
    name: "名称",
    status: "状态",
    date: "日期",
    effort: "预计工时",
    cover: "封面",
    notStarted: "未开始",
    inProgress: "进行中",
    done: "已完成",
    sampleRows: ["整理设计方案", "收集封面素材", "上线验收复盘"],
  }, new Date("2026-06-15T12:00:00.000Z"));

  expect(starter.schemaVersion).toBe(1);
  expect(starter.fields.map((f) => [f.id, f.type])).toEqual([
    ["fld_name", "text"],
    ["fld_status", "select"],
    ["fld_date", "date"],
    ["fld_effort", "number"],
    ["fld_cover", "attachment"],
  ]);
  expect(getTablePageField(starter)?.id).toBe("fld_name");
  expect(starter.fields[1].options).toEqual(["未开始", "进行中", "已完成"]);
  expect(starter.fields[1].optionColors).toEqual({
    未开始: "gray",
    进行中: "blue",
    已完成: "green",
  });
  expect(starter.records).toHaveLength(3);
  expect(starter.records.map((r) => r.cells.fld_status)).toEqual(["已完成", "进行中", "未开始"]);
  expect(starter.records.every((r) => isCalendarDate(r.cells.fld_date))).toBe(true);
  expect(starter.records.map((r) => r.cells.fld_effort)).toEqual([2, 5, 3]);
  const restored = parseTableDocument(serializeTableDocument(starter));
  expect(restored).toEqual(starter);
});

test("date and datetime fields support opt-in autoFillNow without touching existing or duplicated rows", () => {
  let doc = createDefaultTableDocument();
  doc = addTableField(doc, { id: "fld_due", name: "Due", type: "date" });
  doc = addTableField(doc, { id: "fld_created_day", name: "Created Day", type: "date", autoFillNow: true });
  doc = addTableField(doc, { id: "fld_created_at", name: "Created At", type: "datetime", autoFillNow: true });
  doc = addTableField(doc, { id: "fld_text_ignored", name: "Text", type: "text", autoFillNow: true });

  expect(doc.fields.find((f) => f.id === "fld_due")?.autoFillNow).toBeUndefined();
  expect(doc.fields.find((f) => f.id === "fld_created_day")?.autoFillNow).toBe(true);
  expect(doc.fields.find((f) => f.id === "fld_created_at")?.autoFillNow).toBe(true);
  expect(doc.fields.find((f) => f.id === "fld_text_ignored")?.autoFillNow).toBeUndefined();
  // Existing row stays empty when autoFillNow fields are added.
  expect(doc.records[0].cells.fld_created_day).toBe("");
  expect(doc.records[0].cells.fld_created_at).toBe("");

  const roundTrip = parseTableDocument(serializeTableDocument(doc));
  expect(roundTrip?.fields.find((f) => f.id === "fld_created_day")?.autoFillNow).toBe(true);
  expect(roundTrip?.fields.find((f) => f.id === "fld_created_at")?.autoFillNow).toBe(true);
  expect(roundTrip?.fields.find((f) => f.id === "fld_due")?.autoFillNow).toBeUndefined();

  const moment = new Date(2026, 11, 19, 14, 30, 0, 0);
  const expectedDate = defaultAutoFillDateValue("date", moment);
  const expectedDateTime = defaultAutoFillDateValue("datetime", moment);

  doc = addTableRecord(doc, "rec_auto", { fld_name: "Auto row" }, { occurredAt: moment.toISOString() });
  const autoRow = doc.records.find((r) => r.id === "rec_auto");
  expect(autoRow?.cells.fld_due).toBe("");
  expect(autoRow?.cells.fld_created_day).toBe(expectedDate);
  expect(autoRow?.cells.fld_created_at).toBe(expectedDateTime);

  // Explicit initial values (including empty string) are never overwritten.
  doc = addTableRecord(
    doc,
    "rec_explicit",
    { fld_name: "Manual row", fld_created_day: "2026-01-01", fld_created_at: "" },
    { occurredAt: moment.toISOString() },
  );
  const explicitRow = doc.records.find((r) => r.id === "rec_explicit");
  expect(explicitRow?.cells.fld_created_day).toBe("2026-01-01");
  expect(explicitRow?.cells.fld_created_at).toBe("");

  // Duplicating a row preserves its existing date values (including blanks).
  doc = duplicateTableRecord(doc, "rec_explicit", "rec_dup", { occurredAt: new Date(2027, 0, 5, 9, 0).toISOString() });
  const dupRow = doc.records.find((r) => r.id === "rec_dup");
  expect(dupRow?.cells.fld_created_day).toBe("2026-01-01");
  expect(dupRow?.cells.fld_created_at).toBe("");

  // Switching date <-> datetime keeps autoFillNow; switching to text strips it; toggling false strips it.
  const toDateTime = updateTableField(doc, "fld_created_day", { type: "datetime" });
  expect(toDateTime.fields.find((f) => f.id === "fld_created_day")?.autoFillNow).toBe(true);
  const turnedOff = updateTableField(toDateTime, "fld_created_day", { autoFillNow: false });
  expect(turnedOff.fields.find((f) => f.id === "fld_created_day")?.autoFillNow).toBeUndefined();
  const toText = updateTableField(doc, "fld_created_day", { type: "text" });
  expect(toText.fields.find((f) => f.id === "fld_created_day")?.autoFillNow).toBeUndefined();
});

test("table attachments preserve valid sourceModifiedAt timestamps and omit invalid ones (#1319)", () => {
  let document = addTableField(createDefaultTableDocument(), { id: "fld_files", name: "附件", type: "attachment" });
  document = updateTableCell(document, "rec_sample", "fld_files", [
    {
      resourceId: "res_timed",
      filename: "spec.pdf",
      mimeType: "application/pdf",
      byteSize: 1024,
      sourceModifiedAt: "2024-03-15T08:30:00.000Z",
    },
    {
      resourceId: "res_invalid",
      filename: "legacy.bin",
      mimeType: "application/octet-stream",
      byteSize: 16,
      sourceModifiedAt: "not-a-date",
    },
  ]);
  const decoded = parseTableDocument(serializeTableDocument(document));
  expect(decoded.records[0]?.cells.fld_files).toEqual([
    {
      resourceId: "res_timed",
      filename: "spec.pdf",
      mimeType: "application/pdf",
      byteSize: 1024,
      sourceModifiedAt: "2024-03-15T08:30:00.000Z",
    },
    {
      resourceId: "res_invalid",
      filename: "legacy.bin",
      mimeType: "application/octet-stream",
      byteSize: 16,
    },
  ]);
});
