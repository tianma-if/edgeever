import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  TABLE_VIEW_PRESET_KINDS,
  buildNewTableView,
  eligibleTableViewFields,
  nextTableViewName,
  tableViewLayoutKind,
} from "./table-view-presets.ts";

describe("table view preset helpers", () => {
  test("resolves layout kind for grid, board, and calendar views", () => {
    expect(TABLE_VIEW_PRESET_KINDS).toEqual(["grid", "board", "calendar"]);
    expect(tableViewLayoutKind({})).toBe("grid");
    expect(tableViewLayoutKind({ layout: { type: "board", fieldId: "status" } })).toBe("board");
    expect(tableViewLayoutKind({ layout: { type: "calendar", fieldId: "due" } })).toBe("calendar");
  });

  test("filters eligible non-computed fields for board and calendar layouts", () => {
    const fields = [
      { id: "title", name: "任务", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["待处理", "已完成"] },
      { id: "computedStatus", name: "进度摘要", type: "select", options: ["待处理", "已完成"], computed: true },
      { id: "priority", name: "优先级", type: "select", options: ["高", "低"] },
      { id: "due", name: "截止日期", type: "date" },
      { id: "computedDate", name: "推导日期", type: "date", computed: true },
    ];
    expect(eligibleTableViewFields(fields, "board").map((field) => field.id)).toEqual(["status", "priority"]);
    expect(eligibleTableViewFields(fields, "calendar").map((field) => field.id)).toEqual(["due"]);
  });

  test("generates unique auto-incrementing view names without colliding with default or existing labels", () => {
    expect(nextTableViewName("表格", [{ name: "" }], "默认视图")).toBe("表格");
    expect(nextTableViewName("表格", [{ name: "" }], "表格")).toBe("表格 2");
    expect(nextTableViewName("看板", [{ name: "看板" }, { name: "看板 3" }], "默认视图")).toBe("看板 2");
    expect(nextTableViewName("Board", [{ name: "board" }, { name: "BOARD 2" }], "Default view")).toBe("Board 3");
  });

  test("builds grid, board, and calendar view definitions cleanly", () => {
    const existing = [{ name: "默认视图" }, { name: "看板" }];
    expect(buildNewTableView({
      id: "view_grid",
      kind: "grid",
      baseName: "表格",
      views: existing,
      defaultViewLabel: "默认视图",
    })).toEqual({
      id: "view_grid",
      name: "表格",
      match: "all",
      filters: [],
      sorts: [],
    });

    expect(buildNewTableView({
      id: "view_board",
      kind: "board",
      fieldId: "status",
      baseName: "看板",
      views: existing,
      defaultViewLabel: "默认视图",
    })).toEqual({
      id: "view_board",
      name: "看板 2",
      match: "all",
      filters: [],
      sorts: [],
      layout: { type: "board", fieldId: "status" },
    });

    expect(buildNewTableView({
      id: "view_cal",
      kind: "calendar",
      fieldId: "due",
      baseName: "日历",
      views: existing,
      defaultViewLabel: "默认视图",
    })).toEqual({
      id: "view_cal",
      name: "日历",
      match: "all",
      filters: [],
      sorts: [],
      layout: { type: "calendar", fieldId: "due" },
    });
  });

  test("TableViewControls uses a popover preset grid and layout-specific tab icons", () => {
    const source = readFileSync(new URL("../components/TableViewControls.tsx", import.meta.url), "utf8");
    expect(source).toContain("PopoverContent");
    expect(source).toContain("TABLE_VIEW_PRESET_KINDS");
    expect(source).toContain("SquareKanban");
    expect(source).toContain("CalendarDays");
    expect(source).toContain("tableViewLayoutKind(view)");
    expect(source).toContain("structuredTable.views.boardNeedsField");
    expect(source).toContain("structuredTable.views.calendarNeedsField");
    expect(source).not.toContain('mode === "new"');
  });
});
