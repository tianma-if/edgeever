import { describe, expect, test } from "bun:test";
import {
  addTableField,
  addTableRecord,
  applyTableView,
  batchUpdateTableRecords,
  computeTableColumnSummary,
  createDefaultTableDocument,
  detectTableCapabilities,
  duplicateTableRecord,
  filterTableRecordsBySearch,
  groupTableRecords,
  insertTableRecordAt,
  introducedTableCapabilities,
  parseTableDocument,
  removeTableField,
  removeTableRecords,
  reorderTableRecord,
  resolveRelativeDateRange,
  saveTableViews,
  serializeTableDocument,
  updateTableCell,
  updateTableField,
} from "./table";

describe("multiSelect field, grouping, summaries, quick search, row ops, and extended date filters", () => {
  test("serializes, parses, coerces, and converts multiSelect fields cleanly", () => {
    let doc = createDefaultTableDocument();
    doc = addTableField(doc, {
      id: "fld_tags",
      name: "标签",
      type: "multiSelect",
      options: ["前端", "后端", "紧急"],
      optionColors: { 前端: "blue", 紧急: "rose" },
    });
    doc = updateTableCell(doc, "rec_sample", "fld_tags", ["前端", "紧急", "前端"]);
    const roundTrip = parseTableDocument(serializeTableDocument(doc));
    expect(roundTrip).not.toBeNull();
    expect(roundTrip.fields.find((f) => f.id === "fld_tags")?.type).toBe("multiSelect");
    expect(roundTrip.records[0].cells.fld_tags).toEqual(["前端", "紧急"]);
    expect([...detectTableCapabilities(roundTrip)]).toContain("multiSelect");

    // Convert multiSelect -> select retains first tag; select -> multiSelect wraps in array
    const asSelect = updateTableField(roundTrip, "fld_tags", { type: "select" });
    expect(asSelect.records[0].cells.fld_tags).toBe("前端");
    const backToMulti = updateTableField(asSelect, "fld_tags", { type: "multiSelect" });
    expect(backToMulti.records[0].cells.fld_tags).toEqual(["前端"]);
  });

  test("filters multiSelect with hasAny, hasAll, hasNone, empty, notEmpty", () => {
    let doc = createDefaultTableDocument();
    doc = addTableField(doc, { id: "fld_tags", name: "标签", type: "multiSelect", options: ["A", "B", "C"] });
    doc = updateTableCell(doc, "rec_sample", "fld_tags", ["A", "B"]);
    doc = addTableRecord(doc, "rec_2", { fld_name: "Row 2", fld_tags: ["B", "C"] });
    doc = addTableRecord(doc, "rec_3", { fld_name: "Row 3", fld_tags: [] });

    const runFilter = (operator, values) => {
      const view = {
        id: "v1",
        name: "Filter",
        match: "all",
        filters: [{ fieldId: "fld_tags", operator, ...(values ? { values } : {}) }],
        sorts: [],
      };
      return applyTableView(doc, doc.records, view).map((r) => r.id);
    };

    expect(runFilter("hasAny", ["A", "C"])).toEqual(["rec_sample", "rec_2"]);
    expect(runFilter("hasAll", ["A", "B"])).toEqual(["rec_sample"]);
    expect(runFilter("hasNone", ["A"])).toEqual(["rec_2", "rec_3"]);
    expect(runFilter("empty")).toEqual(["rec_3"]);
    expect(runFilter("notEmpty")).toEqual(["rec_sample", "rec_2"]);
  });

  test("filters date and datetime with relative ranges and comparisons", () => {
    let doc = createDefaultTableDocument();
    doc = addTableField(doc, { id: "fld_dt", name: "更新时间", type: "datetime" });
    const now = new Date(2026, 11, 18, 12, 0, 0); // 2026-12-18 local noon
    const toLocalIso = (y, m, d, h = 10) => new Date(y, m - 1, d, h, 0, 0).toISOString();

    doc = updateTableCell(doc, "rec_sample", "fld_date", "2026-12-18");
    doc = updateTableCell(doc, "rec_sample", "fld_dt", toLocalIso(2026, 12, 18, 10));
    doc = addTableRecord(doc, "rec_yest", { fld_name: "Yest", fld_date: "2026-12-17", fld_dt: toLocalIso(2026, 12, 17, 10) });
    doc = addTableRecord(doc, "rec_tom", { fld_name: "Tom", fld_date: "2026-12-19", fld_dt: toLocalIso(2026, 12, 19, 10) });
    doc = addTableRecord(doc, "rec_old", { fld_name: "Old", fld_date: "2026-11-01", fld_dt: toLocalIso(2026, 11, 1, 10) });

    expect(resolveRelativeDateRange("today", now)).toEqual(["2026-12-18", "2026-12-18"]);
    expect(resolveRelativeDateRange("yesterday", now)).toEqual(["2026-12-17", "2026-12-17"]);
    expect(resolveRelativeDateRange("tomorrow", now)).toEqual(["2026-12-19", "2026-12-19"]);
    expect(resolveRelativeDateRange("past7Days", now)).toEqual(["2026-12-12", "2026-12-18"]);
    expect(resolveRelativeDateRange("thisMonth", now)).toEqual(["2026-12-01", "2026-12-31"]);

    const check = (fieldId, operator, extra = {}) => {
      const view = {
        id: "v1",
        name: "Test",
        match: "all",
        filters: [{ fieldId, operator, ...extra }],
        sorts: [],
      };
      return applyTableView(doc, doc.records, view, now).map((r) => r.id);
    };

    expect(check("fld_date", "today")).toEqual(["rec_sample"]);
    expect(check("fld_date", "yesterday")).toEqual(["rec_yest"]);
    expect(check("fld_date", "tomorrow")).toEqual(["rec_tom"]);
    expect(check("fld_date", "past7Days")).toEqual(["rec_sample", "rec_yest"]);
    expect(check("fld_date", "thisMonth")).toEqual(["rec_sample", "rec_yest", "rec_tom"]);

    expect(check("fld_dt", "today")).toEqual(["rec_sample"]);
    expect(check("fld_dt", "gt", { value: "2026-12-18" })).toEqual(["rec_tom"]);
    expect(check("fld_dt", "between", { value: "2026-12-17", endValue: "2026-12-18" })).toEqual(["rec_sample", "rec_yest"]);
  });

  test("groups records, computes column summaries, and persists view groupBy/summary", () => {
    let doc = createDefaultTableDocument();
    doc = addTableField(doc, { id: "fld_score", name: "分数", type: "number" });
    doc = addTableField(doc, { id: "fld_done", name: "完成", type: "checkbox" });
    doc = updateTableCell(doc, "rec_sample", "fld_score", 10);
    doc = updateTableCell(doc, "rec_sample", "fld_done", true);
    doc = addTableRecord(doc, "rec_2", { fld_name: "B", fld_status: "进行中", fld_score: 20, fld_done: false });
    doc = addTableRecord(doc, "rec_3", { fld_name: "C", fld_status: "", fld_score: null, fld_done: true });

    const withView = saveTableViews(doc, [{
      id: "default",
      name: "",
      match: "all",
      filters: [],
      sorts: [],
      groupBy: { fieldId: "fld_status", direction: "asc" },
      columns: [
        { fieldId: "fld_name" },
        { fieldId: "fld_status" },
        { fieldId: "fld_date" },
        { fieldId: "fld_score", summary: "sum" },
        { fieldId: "fld_done", summary: "percentChecked" },
      ],
    }]);

    expect(introducedTableCapabilities(doc, withView).sort()).toEqual(["columnSummary", "groupBy"]);
    const roundTrip = parseTableDocument(serializeTableDocument(withView));
    expect(roundTrip.schemaVersion).toBe(2);
    if (roundTrip.schemaVersion !== 1) {
      expect(roundTrip.views[0].groupBy).toEqual({ fieldId: "fld_status", direction: "asc" });
      expect(roundTrip.views[0].columns?.find((c) => c.fieldId === "fld_score")?.summary).toBe("sum");
    }

    const groups = groupTableRecords(roundTrip.fields.find((f) => f.id === "fld_status"), roundTrip.records, "asc");
    expect(groups.map((g) => g.label)).toEqual(["未开始", "进行中", ""]);
    expect(groups[2].empty).toBe(true);

    const scoreField = roundTrip.fields.find((f) => f.id === "fld_score");
    expect(computeTableColumnSummary(scoreField, roundTrip.records, "sum")?.value).toBe(30);
    expect(computeTableColumnSummary(scoreField, roundTrip.records, "avg")?.value).toBe(15);
    expect(computeTableColumnSummary(scoreField, roundTrip.records, "countEmpty")?.value).toBe(1);

    const doneField = roundTrip.fields.find((f) => f.id === "fld_done");
    expect(computeTableColumnSummary(doneField, roundTrip.records, "checked")?.value).toBe(2);
    expect(computeTableColumnSummary(doneField, roundTrip.records, "percentChecked")?.formatted).toBe("66.7%");

    // Deleting grouped field clears groupBy cleanly
    const removed = removeTableField(roundTrip, "fld_status");
    if (removed.schemaVersion !== 1) {
      expect(removed.views[0].groupBy).toBeUndefined();
    }
  });

  test("supports quick search and row ops (insert, duplicate, reorder, batch update/remove)", () => {
    let doc = createDefaultTableDocument();
    doc = addTableRecord(doc, "rec_2", { fld_name: "Alpha Task", fld_status: "进行中" });
    doc = insertTableRecordAt(doc, 1, "rec_mid", { fld_name: "Middle Item", fld_status: "完成" });
    expect(doc.records.map((r) => r.id)).toEqual(["rec_sample", "rec_mid", "rec_2"]);

    doc = duplicateTableRecord(doc, "rec_mid", "rec_mid_copy");
    expect(doc.records.map((r) => r.id)).toEqual(["rec_sample", "rec_mid", "rec_mid_copy", "rec_2"]);
    expect(doc.records[2].cells.fld_name).toBe("Middle Item");

    doc = reorderTableRecord(doc, "rec_2", "rec_sample", false);
    expect(doc.records.map((r) => r.id)).toEqual(["rec_2", "rec_sample", "rec_mid", "rec_mid_copy"]);

    doc = batchUpdateTableRecords(doc, ["rec_mid", "rec_mid_copy"], { fld_status: "未开始" });
    expect(doc.records.find((r) => r.id === "rec_mid")?.cells.fld_status).toBe("未开始");
    expect(doc.records.find((r) => r.id === "rec_mid_copy")?.cells.fld_status).toBe("未开始");

    expect(filterTableRecordsBySearch(doc.fields, doc.records, "alpha 进行中").map((r) => r.id)).toEqual(["rec_2"]);

    doc = removeTableRecords(doc, ["rec_mid", "rec_mid_copy"]);
    expect(doc.records.map((r) => r.id)).toEqual(["rec_2", "rec_sample"]);
  });
});
