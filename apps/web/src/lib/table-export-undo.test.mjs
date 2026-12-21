import { describe, expect, test } from "bun:test";
import {
  addTableField,
  addTableRecord,
  createDefaultTableDocument,
  defaultTableHistoryTracking,
  updateTableCell,
} from "@edgeever/shared";
import { buildXlsxRows } from "./table-export";
import { EMPTY_TABLE_UNDO_STATE, pushTableUndo, stepTableRedo, stepTableUndo } from "./table-undo";

describe("table XLSX export rows and multi-step undo/redo", () => {
  test("buildXlsxRows formats multiSelect, numbers, checkboxes, and respects hidden columns", () => {
    let doc = createDefaultTableDocument();
    doc = addTableField(doc, { id: "fld_tags", name: "标签", type: "multiSelect", options: ["前端", "后端"] });
    doc = addTableField(doc, { id: "fld_hours", name: "工时", type: "number" });
    doc = addTableField(doc, { id: "fld_done", name: "完成", type: "checkbox" });
    doc = updateTableCell(doc, "rec_sample", "fld_tags", ["前端", "后端"]);
    doc = updateTableCell(doc, "rec_sample", "fld_hours", 4.5);
    doc = updateTableCell(doc, "rec_sample", "fld_done", true);

    const view = {
      id: "default",
      name: "",
      match: "all",
      filters: [],
      sorts: [],
      columns: [
        { fieldId: "fld_name" },
        { fieldId: "fld_tags" },
        { fieldId: "fld_hours" },
        { fieldId: "fld_done" },
        { fieldId: "fld_status", hidden: true },
        { fieldId: "fld_date", hidden: true },
      ],
    };
    const { headers, rows } = buildXlsxRows(doc, doc.records, view);
    expect(headers).toEqual(["名称", "标签", "工时", "完成"]);
    expect(rows).toEqual([["示例记录", "前端, 后端", 4.5, true]]);
  });

  test("multi-step undo and redo preserve v4 property history cleanup", () => {
    const v0 = defaultTableHistoryTracking(createDefaultTableDocument());
    const v1 = updateTableCell(v0, "rec_sample", "fld_name", "Step 1");
    const v2 = addTableRecord(v1, "rec_2", { fld_name: "Step 2" });

    let stack = EMPTY_TABLE_UNDO_STATE;
    stack = pushTableUndo(stack, v0);
    stack = pushTableUndo(stack, v1);

    const undo1 = stepTableUndo(stack, v2);
    expect(undo1).not.toBeNull();
    expect(undo1.nextDocument.records.length).toBe(1);
    expect(undo1.nextDocument.records[0].cells.fld_name).toBe("Step 1");

    const undo2 = stepTableUndo(undo1.nextState, undo1.nextDocument);
    expect(undo2).not.toBeNull();
    expect(undo2.nextDocument.records[0].cells.fld_name).toBe("示例记录");
    // Added history events from Step 1 are recorded in deleted so server history integrity holds
    expect(undo2.nextDocument.history.deleted.length).toBeGreaterThan(0);

    const redo1 = stepTableRedo(undo2.nextState, undo2.nextDocument);
    expect(redo1).not.toBeNull();
    expect(redo1.nextDocument.records[0].cells.fld_name).toBe("Step 1");
    const redo2 = stepTableRedo(redo1.nextState, redo1.nextDocument);
    expect(redo2.nextDocument.history.deleted).toEqual(undo2.nextDocument.history.deleted);
    expect(redo2.nextDocument.history.events).toHaveLength(v2.history.events.length);
    const fresh = redo1.nextDocument.history.events[0].id;
    expect(redo2.nextDocument.history.events.some(event => event.id === fresh)).toBe(true);
    expect(redo2.nextDocument.history.deleted).not.toContain(fresh);
  });
});
