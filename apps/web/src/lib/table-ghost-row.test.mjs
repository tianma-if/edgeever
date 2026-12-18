import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  addTableRecord,
  getTableViews,
  saveTableViews,
} from "@edgeever/shared";
import {
  buildGhostRowInitialCells,
  buildViewFilterSeedCells,
  findAdjacentTabFieldId,
  findAdjacentWritableFieldId,
  findFirstTabFieldId,
  findFirstWritableGridFieldId,
  findLastTabFieldId,
  GHOST_ROW_RECORD_ID,
  hasMeaningfulGhostCellValue,
  isRecordVisibleInTableView,
  shouldShowGhostRow,
} from "./table-ghost-row.ts";

const makeDocument = () => {
  const fields = [
    { id: "fld_name", name: "Name", type: "text", page: true },
    { id: "fld_status", name: "Status", type: "select", options: ["Todo", "Doing", "Done"] },
    { id: "fld_tags", name: "Tags", type: "multiSelect", options: ["P0", "Web", "Mobile"] },
    { id: "fld_hours", name: "Hours", type: "number" },
    { id: "fld_done", name: "Done", type: "checkbox" },
    { id: "fld_date", name: "Date", type: "date" },
    { id: "fld_calc", name: "Double", type: "number" },
    { id: "fld_cover", name: "Cover", type: "attachment" },
  ];
  return {
    schemaVersion: 3,
    fields,
    views: [{ id: "view_default", name: "Default", match: "all", filters: [], sorts: [] }],
    records: [],
    computed: { fld_calc: "Hours * 2" },
  };
};

describe("shouldShowGhostRow", () => {
  test("shows only when editable, under record limit, and ungrouped", () => {
    expect(shouldShowGhostRow({ readOnly: false, recordLimitReached: false, hasGroupBy: false })).toBe(true);
    expect(shouldShowGhostRow({ readOnly: true, recordLimitReached: false, hasGroupBy: false })).toBe(false);
    expect(shouldShowGhostRow({ readOnly: false, recordLimitReached: true, hasGroupBy: false })).toBe(false);
    expect(shouldShowGhostRow({ readOnly: false, recordLimitReached: false, hasGroupBy: true })).toBe(false);
  });
});

describe("hasMeaningfulGhostCellValue", () => {
  test("validates each field type accurately", () => {
    expect(hasMeaningfulGhostCellValue({ type: "text" }, "")).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "text" }, "   \n\t ")).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "text" }, "Ship ghost row")).toBe(true);

    expect(hasMeaningfulGhostCellValue({ type: "url" }, "  ")).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "url" }, "https://example.com")).toBe(true);

    expect(hasMeaningfulGhostCellValue({ type: "number" }, "")).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "number" }, "   ")).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "number" }, "abc")).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "number" }, "0")).toBe(true);
    expect(hasMeaningfulGhostCellValue({ type: "number" }, 0)).toBe(true);
    expect(hasMeaningfulGhostCellValue({ type: "number" }, 4.5)).toBe(true);
    expect(hasMeaningfulGhostCellValue({ type: "number" }, Number.NaN)).toBe(false);

    expect(hasMeaningfulGhostCellValue({ type: "checkbox" }, false)).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "checkbox" }, null)).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "checkbox" }, true)).toBe(true);

    expect(hasMeaningfulGhostCellValue({ type: "select" }, "")).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "select" }, "Doing")).toBe(true);

    expect(hasMeaningfulGhostCellValue({ type: "date" }, "")).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "date" }, "2026-12-18")).toBe(true);
    expect(hasMeaningfulGhostCellValue({ type: "datetime" }, "2026-12-18T10:00:00.000Z")).toBe(true);

    expect(hasMeaningfulGhostCellValue({ type: "multiSelect" }, [])).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "multiSelect" }, ["P0"])).toBe(true);

    expect(hasMeaningfulGhostCellValue({ type: "attachment" }, [])).toBe(false);
    expect(hasMeaningfulGhostCellValue({ type: "attachment" }, [{
      resourceId: "res_1",
      filename: "cover.png",
      mimeType: "image/png",
      byteSize: 120,
    }])).toBe(true);
  });
});

describe("buildGhostRowInitialCells", () => {
  test("seeds unambiguous exact-match filters when view matches all rules", () => {
    const doc = makeDocument();
    const view = {
      ...getTableViews(doc)[0],
      match: "all",
      filters: [
        { fieldId: "fld_status", operator: "eq", value: "Doing" },
        { fieldId: "fld_tags", operator: "hasAll", values: ["P0", "Web"] },
        { fieldId: "fld_hours", operator: "eq", value: 3 },
        { fieldId: "fld_done", operator: "eq", value: true },
        { fieldId: "fld_calc", operator: "eq", value: 6 },
      ],
    };

    const initial = buildGhostRowInitialCells(doc, view, "fld_name", "New task");
    expect(initial).toEqual({
      fld_status: "Doing",
      fld_tags: ["P0", "Web"],
      fld_hours: 3,
      fld_done: true,
      fld_name: "New task",
    });
  });

  test("seeds single-option select 'in' filter and skips match-any, conflicting, or user-edited fields", () => {
    const doc = makeDocument();
    const anyView = {
      ...getTableViews(doc)[0],
      match: "any",
      filters: [{ fieldId: "fld_status", operator: "eq", value: "Doing" }],
    };
    expect(buildGhostRowInitialCells(doc, anyView, "fld_name", "Task")).toEqual({
      fld_name: "Task",
    });

    const singleInView = {
      ...getTableViews(doc)[0],
      match: "all",
      filters: [
        { fieldId: "fld_status", operator: "in", values: ["Doing"] },
        { fieldId: "fld_hours", operator: "eq", value: 1 },
        { fieldId: "fld_hours", operator: "eq", value: 2 },
      ],
    };
    expect(buildGhostRowInitialCells(doc, singleInView, "fld_name", "Task")).toEqual({
      fld_status: "Doing",
      fld_name: "Task",
    });

    // User directly entering a different value for the filtered field keeps their own value
    expect(buildGhostRowInitialCells(doc, singleInView, "fld_status", "Done")).toEqual({
      fld_status: "Done",
    });

    // Direct view filter seeding (used by Gallery/List/More menu add-record entries)
    expect(buildViewFilterSeedCells(doc, singleInView)).toEqual({
      fld_status: "Doing",
    });
  });
});

describe("isRecordVisibleInTableView", () => {
  test("detects when a newly added record stays visible or is hidden by filters/search", () => {
    const base = makeDocument();
    const filteredView = {
      ...getTableViews(base)[0],
      match: "all",
      filters: [{ fieldId: "fld_hours", operator: "gt", value: 5 }],
    };
    const docWithView = saveTableViews(base, [filteredView]);
    const hiddenDoc = addTableRecord(docWithView, "rec_hidden", { fld_name: "Small task", fld_hours: 2 });
    expect(isRecordVisibleInTableView(hiddenDoc, filteredView, "", "rec_hidden")).toBe(false);

    const visibleDoc = addTableRecord(docWithView, "rec_visible", { fld_name: "Large task", fld_hours: 8 });
    expect(isRecordVisibleInTableView(visibleDoc, filteredView, "", "rec_visible")).toBe(true);
    expect(isRecordVisibleInTableView(visibleDoc, filteredView, "unrelated", "rec_visible")).toBe(false);
    expect(isRecordVisibleInTableView(visibleDoc, filteredView, "Large", "rec_visible")).toBe(true);
  });
});

describe("writable grid field helpers", () => {
  test("skips computed fields when locating first or adjacent writable columns", () => {
    const doc = makeDocument();
    expect(findFirstWritableGridFieldId(doc.fields, doc.computed)).toBe("fld_name");
    expect(findFirstWritableGridFieldId([doc.fields[6], doc.fields[0]], doc.computed)).toBe("fld_name");
    expect(findFirstWritableGridFieldId([doc.fields[6]], doc.computed)).toBeNull();

    // fld_date (index 5) -> skip fld_calc (index 6, computed) -> fld_cover (index 7)
    expect(findAdjacentWritableFieldId(doc.fields, doc.computed, "fld_date", 1)).toBe("fld_cover");
    expect(findAdjacentWritableFieldId(doc.fields, doc.computed, "fld_cover", -1)).toBe("fld_date");
    expect(findAdjacentWritableFieldId(doc.fields, doc.computed, "fld_cover", 1)).toBeNull();
    expect(findAdjacentWritableFieldId(doc.fields, doc.computed, "fld_name", -1)).toBeNull();

    // Tab navigation skips both computed and attachment columns
    expect(findFirstTabFieldId([doc.fields[7], doc.fields[6], doc.fields[0]], doc.computed)).toBe("fld_name");
    expect(findLastTabFieldId(doc.fields, doc.computed)).toBe("fld_date");
    expect(findAdjacentTabFieldId(doc.fields, doc.computed, "fld_date", 1)).toBeNull();
    expect(findAdjacentTabFieldId(doc.fields, doc.computed, "fld_done", 1)).toBe("fld_date");
  });
});

describe("ghost row UI contracts", () => {
  const ghostRowSource = readFileSync(new URL("../components/TableGhostRow.tsx", import.meta.url), "utf8");
  const headerMoreMenuSource = readFileSync(new URL("../components/TableHeaderMoreMenu.tsx", import.meta.url), "utf8");
  const viewControlsSource = readFileSync(new URL("../components/TableViewControls.tsx", import.meta.url), "utf8");
  const gallerySource = readFileSync(new URL("../components/TableGalleryView.tsx", import.meta.url), "utf8");
  const listSource = readFileSync(new URL("../components/TableListView.tsx", import.meta.url), "utf8");
  const tableEditorSource = readFileSync(new URL("../components/TableEditorPane.tsx", import.meta.url), "utf8");

  test("marks ghost rows with data-ghost-row instead of data-record-id and avoids native title tooltips", () => {
    expect(GHOST_ROW_RECORD_ID).toBe("__ghost_row__");
    expect(ghostRowSource).toContain("data-ghost-row");
    expect(ghostRowSource).not.toContain("data-record-id");
    expect(ghostRowSource).toContain("<Tooltip>");
    expect(ghostRowSource).toContain("<TooltipContent>");
    expect(ghostRowSource).not.toMatch(/\stitle=/);
  });

  test("moves standalone add-record button out of the top header into gallery, list, and view toolbar", () => {
    expect(tableEditorSource).not.toContain("structuredTable.addRecord");
    expect(headerMoreMenuSource).not.toContain("structuredTable.addRecord");
    expect(viewControlsSource).toContain("structuredTable.addRecord");
    expect(gallerySource).toContain("structuredTable.addRecord");
    expect(listSource).toContain("structuredTable.addRecord");
  });
});
