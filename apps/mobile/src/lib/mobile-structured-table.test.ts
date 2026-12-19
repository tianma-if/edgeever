import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import type { NamedTableView, TableDocument } from "@edgeever/shared/mobile-native";
import {
  buildMobileBoardLanes,
  formatCompactCellValue,
  resolveCompactListFields,
  resolveDefaultMobileDisplayMode,
  resolveGroupedSections,
  resolveMobileGridColumns,
  resolveOrderedModalFields,
  resolveVisibleTableFields,
} from "./mobile-structured-table";

const sampleDoc: TableDocument = {
  schemaVersion: 3,
  fields: [
    { id: "fld_title", name: "任务", type: "text", page: true },
    { id: "fld_status", name: "状态", type: "select", options: ["待开始", "进行中", "已完成"] },
    { id: "fld_amount", name: "预算", type: "number" },
    { id: "fld_done", name: "确认", type: "checkbox" },
    { id: "fld_due", name: "截止", type: "date" },
    { id: "fld_link", name: "链接", type: "url" },
    { id: "fld_hidden", name: "内部备注", type: "text" },
  ],
  records: [
    {
      id: "rec_1",
      cells: {
        fld_title: "重构移动端多维表",
        fld_status: "进行中",
        fld_amount: 1200,
        fld_done: false,
        fld_due: "2026-12-20",
        fld_link: "https://example.com/docs/",
        fld_hidden: "secret",
      },
    },
    {
      id: "rec_2",
      cells: {
        fld_title: "补充单测",
        fld_status: "待开始",
        fld_amount: 300,
        fld_done: true,
        fld_due: "2026-12-21",
        fld_link: "",
        fld_hidden: "",
      },
    },
    {
      id: "rec_3",
      cells: {
        fld_title: "未分类事项",
        fld_status: "",
        fld_amount: null,
        fld_done: false,
        fld_due: "",
        fld_link: "",
        fld_hidden: "",
      },
    },
  ],
  views: [
    {
      id: "default",
      name: "默认",
      match: "all",
      filters: [],
      sorts: [],
      columns: [
        { fieldId: "fld_title", width: 220 },
        { fieldId: "fld_status", width: 140 },
        { fieldId: "fld_amount" },
        { fieldId: "fld_hidden", hidden: true },
      ],
      groupBy: { fieldId: "fld_status", direction: "asc" },
    },
    {
      id: "board_v",
      name: "状态看板",
      match: "all",
      filters: [],
      sorts: [],
      layout: { type: "board", fieldId: "fld_status" },
    },
    {
      id: "list_v",
      name: "清单",
      match: "all",
      filters: [],
      sorts: [],
      layout: { type: "list" },
    },
  ],
};

describe("mobile structured table helpers", () => {
  test("resolves default mobile display mode from view layout", () => {
    const views = sampleDoc.views;
    expect(resolveDefaultMobileDisplayMode(views[0])).toBe("grid");
    expect(resolveDefaultMobileDisplayMode(views[1])).toBe("board");
    expect(resolveDefaultMobileDisplayMode(views[2])).toBe("list");
    expect(resolveDefaultMobileDisplayMode({ ...views[0]!, layout: { type: "gallery" } })).toBe("gallery");
    expect(resolveDefaultMobileDisplayMode({ ...views[0]!, layout: { type: "calendar", fieldId: "fld_due" } })).toBe("grid");
  });

  test("respects view column order and hidden columns", () => {
    const view = sampleDoc.views[0]!;
    const visible = resolveVisibleTableFields(sampleDoc.fields, view);
    expect(visible.map((f) => f.id)).toEqual([
      "fld_title",
      "fld_status",
      "fld_amount",
      "fld_done",
      "fld_due",
      "fld_link",
    ]);
    const orderedForModal = resolveOrderedModalFields(sampleDoc.fields, view);
    expect(orderedForModal[orderedForModal.length - 1]?.id).toBe("fld_hidden");
  });

  test("freezes primary column and clamps widths for mobile grid", () => {
    const spec = resolveMobileGridColumns(sampleDoc, sampleDoc.views[0]);
    expect(spec).not.toBeNull();
    expect(spec!.frozenField.id).toBe("fld_title");
    expect(spec!.frozenWidth).toBeGreaterThanOrEqual(116);
    expect(spec!.frozenWidth).toBeLessThanOrEqual(168);
    expect(spec!.scrollFields.map((f) => f.id)).not.toContain("fld_title");
    expect(spec!.scrollFields.map((f) => f.id)).not.toContain("fld_hidden");
    expect(spec!.totalScrollWidth).toBeGreaterThan(0);
  });

  test("builds compact list layout with title, checkbox, primary select badge and up to 3 meta fields", () => {
    const listLayout = resolveCompactListFields(sampleDoc, sampleDoc.views[0]);
    expect(listLayout).not.toBeNull();
    expect(listLayout!.titleField.id).toBe("fld_title");
    expect(listLayout!.checkboxField?.id).toBe("fld_done");
    expect(listLayout!.primaryBadgeField?.id).toBe("fld_status");
    expect(listLayout!.secondaryFields.map((f) => f.id)).toEqual([
      "fld_amount",
      "fld_due",
      "fld_link",
    ]);
  });

  test("formats compact cell values cleanly", () => {
    expect(formatCompactCellValue(sampleDoc.fields[5]!, "https://example.com/docs/")).toBe("example.com/docs");
    expect(
      formatCompactCellValue(
        { id: "att", name: "附件", type: "attachment" },
        [
          { resourceId: "r1", filename: "a.pdf", mimeType: "application/pdf", byteSize: 10 },
          { resourceId: "r2", filename: "b.png", mimeType: "image/png", byteSize: 20 },
        ],
      ),
    ).toBe("a.pdf +1");
  });

  test("groups records and builds ordered kanban lanes", () => {
    const sections = resolveGroupedSections(sampleDoc, sampleDoc.views[0]!, sampleDoc.records);
    expect(sections).not.toBeNull();
    expect(sections!.map((s) => (s.empty ? "empty" : s.label))).toEqual(["待开始", "进行中", "empty"]);

    const board = buildMobileBoardLanes(sampleDoc, sampleDoc.views[1] as NamedTableView, sampleDoc.records);
    expect(board).not.toBeNull();
    expect(board!.lanes.map((l) => (l.empty ? "empty" : l.label))).toEqual(["待开始", "进行中", "已完成", "empty"]);
    expect(board!.lanes[0]?.records.map((r) => r.id)).toEqual(["rec_2"]);
  });

  test("avoids brand green on non-new-memo mobile table controls", () => {
    const files = [
      "../components/MobileStructuredTableView.tsx",
      "../components/MobileStructuredTableGrid.tsx",
      "../components/MobileStructuredTableViews.tsx",
      "../components/MobileTableRecordModal.tsx",
    ];
    for (const rel of files) {
      const source = readFileSync(new URL(rel, import.meta.url), "utf8");
      expect(source.toLowerCase()).not.toContain("#16a06e");
    }
  });
});
