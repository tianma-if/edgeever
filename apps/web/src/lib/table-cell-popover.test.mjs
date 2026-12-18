import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { computePosition } from "@floating-ui/react-dom";
import {
  canInspectTableCellReadOnly,
  clampTableCellEditorHeight,
  isExpandableTableEditField,
  isSingleLineExpandedField,
  normalizeExpandedCellInput,
  resolveTableCellTextareaKeyAction,
  TABLE_CELL_EDITOR_BORDER_Y,
  TABLE_CELL_EDITOR_MAX_HEIGHT,
  TABLE_CELL_EDITOR_MIN_HEIGHT,
  TABLE_CELL_EDITOR_VIEWPORT_PADDING,
  TABLE_CELL_POPOVER_MAX_WIDTH,
  TABLE_CELL_POPOVER_VIEWPORT_PADDING,
  tableCellEditorPosition,
  tableCellPopoverPosition,
} from "./table-cell-popover.ts";

const popoverSize = { width: 416, height: 196 };
const defaultViewport = { x: 0, y: 0, width: 1280, height: 768 };

const positionFloating = (config, reference, viewport = defaultViewport, size = popoverSize) => {
  const floating = { style: {} };
  return computePosition({}, floating, {
    ...config,
    platform: {
      getElementRects: () => ({ reference, floating: { x: 0, y: 0, ...size } }),
      getClippingRect: () => viewport,
      getDimensions: () => size,
      getOffsetParent: () => null,
      isElement: () => false,
      getDocumentElement: () => ({}),
      isRTL: () => false,
    },
  }).then((result) => ({ ...result, floatingStyle: floating.style }));
};

describe("table cell popover positioning", () => {
  test("anchors read-only viewer card over a normal cell in the table grid", async () => {
    const cell = { x: 320, y: 180, width: 160, height: 32 };
    const result = await positionFloating(tableCellPopoverPosition, cell);
    expect(result.y).toBe(cell.y);
    expect(result.x).toBe(cell.x - 4);
    expect(result.x).toBeGreaterThanOrEqual(TABLE_CELL_POPOVER_VIEWPORT_PADDING);
    expect(result.x + popoverSize.width).toBeLessThanOrEqual(defaultViewport.width - TABLE_CELL_POPOVER_VIEWPORT_PADDING);
  });

  test("shifts read-only viewer card inside the viewport for cells near the right edge", async () => {
    const cell = { x: 1100, y: 180, width: 160, height: 32 };
    const result = await positionFloating(tableCellPopoverPosition, cell);
    expect(result.x).toBeGreaterThanOrEqual(TABLE_CELL_POPOVER_VIEWPORT_PADDING);
    expect(result.x + popoverSize.width).toBeLessThanOrEqual(defaultViewport.width - TABLE_CELL_POPOVER_VIEWPORT_PADDING);
  });

  test("flips read-only viewer card upward for cells near the bottom edge", async () => {
    const cell = { x: 320, y: 710, width: 160, height: 32 };
    const result = await positionFloating(tableCellPopoverPosition, cell);
    expect(result.y).toBeGreaterThanOrEqual(TABLE_CELL_POPOVER_VIEWPORT_PADDING);
    expect(result.y + popoverSize.height).toBeLessThanOrEqual(defaultViewport.height - TABLE_CELL_POPOVER_VIEWPORT_PADDING);
  });

  test("caps read-only viewer maxWidth within available space on narrow viewports", async () => {
    const narrowViewport = { x: 0, y: 0, width: 360, height: 640 };
    const cell = { x: 16, y: 140, width: 160, height: 32 };
    const result = await positionFloating(tableCellPopoverPosition, cell, narrowViewport, { width: 320, height: 180 });
    expect(Number.parseInt(result.floatingStyle.maxWidth, 10)).toBeLessThanOrEqual(TABLE_CELL_POPOVER_MAX_WIDTH);
    expect(Number.parseInt(result.floatingStyle.maxWidth, 10)).toBeLessThanOrEqual(narrowViewport.width - TABLE_CELL_POPOVER_VIEWPORT_PADDING);
  });

  test("anchors seamless cell editor flush with its cell width and top-left corner", async () => {
    const cell = { x: 320, y: 180, width: 220, height: 40 };
    const result = await positionFloating(tableCellEditorPosition, cell, defaultViewport, { width: 220, height: 40 });
    expect(result.x).toBe(cell.x);
    expect(result.y).toBe(cell.y);
    expect(result.floatingStyle.width).toBe("220px");
  });

  test("expands seamless cell editor upward from cell bottom when near viewport bottom", async () => {
    const cell = { x: 320, y: 710, width: 220, height: 40 };
    const expandedSize = { width: 220, height: 140 };
    const result = await positionFloating(tableCellEditorPosition, cell, defaultViewport, expandedSize);
    expect(result.x).toBe(cell.x);
    expect(result.y + expandedSize.height).toBe(cell.y + cell.height);
    expect(result.y).toBeGreaterThanOrEqual(TABLE_CELL_EDITOR_VIEWPORT_PADDING);
  });

  test("caps seamless cell editor width when cell extends past narrow viewport", async () => {
    const narrowViewport = { x: 0, y: 0, width: 320, height: 640 };
    const cell = { x: 20, y: 140, width: 360, height: 40 };
    const result = await positionFloating(tableCellEditorPosition, cell, narrowViewport, { width: 300, height: 40 });
    expect(Number.parseInt(result.floatingStyle.width, 10)).toBeLessThanOrEqual(narrowViewport.width - TABLE_CELL_EDITOR_VIEWPORT_PADDING);
  });
});

describe("table cell popover field classification", () => {
  test("expands text and url fields during editing and keeps specialized fields inline", () => {
    expect(isExpandableTableEditField({ id: "f1", name: "Title", type: "text" })).toBe(true);
    expect(isExpandableTableEditField({ id: "f2", name: "Page", type: "text", page: true })).toBe(true);
    expect(isExpandableTableEditField({ id: "f3", name: "Link", type: "url" })).toBe(true);
    expect(isExpandableTableEditField({ id: "f4", name: "Score", type: "number" })).toBe(false);
    expect(isExpandableTableEditField({ id: "f5", name: "Date", type: "date" })).toBe(false);
    expect(isExpandableTableEditField({ id: "f6", name: "Status", type: "select", options: ["A"] })).toBe(false);
    expect(isExpandableTableEditField({ id: "f7", name: "Done", type: "checkbox" })).toBe(false);
    expect(isExpandableTableEditField({ id: "f8", name: "Files", type: "attachment" })).toBe(false);
  });

  test("keeps url and row-page title fields single-line while allowing multiline text", () => {
    expect(isSingleLineExpandedField({ id: "f1", name: "Body", type: "text" })).toBe(false);
    expect(isSingleLineExpandedField({ id: "f2", name: "Page", type: "text", page: true })).toBe(true);
    expect(isSingleLineExpandedField({ id: "f3", name: "Link", type: "url" })).toBe(true);
  });

  test("allows read-only inspection for non-empty text, select, and non-link url cells", () => {
    expect(canInspectTableCellReadOnly({ id: "f1", name: "Title", type: "text" }, "A very long title")).toBe(true);
    expect(canInspectTableCellReadOnly({ id: "f1", name: "Title", type: "text" }, "")).toBe(false);
    expect(canInspectTableCellReadOnly({ id: "f2", name: "Status", type: "select", options: ["Long option"] }, "Long option")).toBe(true);
    expect(canInspectTableCellReadOnly({ id: "f3", name: "Link", type: "url" }, "https://example.com")).toBe(false);
    expect(canInspectTableCellReadOnly({ id: "f3", name: "Link", type: "url" }, "example.com/no-scheme")).toBe(true);
    expect(canInspectTableCellReadOnly({ id: "f4", name: "Score", type: "number" }, "95")).toBe(false);
  });
});

describe("table cell popover keyboard and sizing helpers", () => {
  test("commits on Enter, allows Shift+Enter newlines in multiline fields, and respects IME composition", () => {
    expect(resolveTableCellTextareaKeyAction({ key: "Enter" }, false)).toBe("commit");
    expect(resolveTableCellTextareaKeyAction({ key: "Enter", shiftKey: true }, false)).toBe("none");
    expect(resolveTableCellTextareaKeyAction({ key: "Enter", shiftKey: true }, true)).toBe("prevent-newline");
    expect(resolveTableCellTextareaKeyAction({ key: "Enter", isComposing: true }, false)).toBe("none");
    expect(resolveTableCellTextareaKeyAction({ key: "Enter", keyCode: 229 }, false)).toBe("none");
    expect(resolveTableCellTextareaKeyAction({ key: "Escape" }, false)).toBe("cancel");
    expect(resolveTableCellTextareaKeyAction({ key: "Escape", isComposing: true }, false)).toBe("none");
  });

  test("normalizes single-line pasted newlines and sizes editor height to cell and content bounds", () => {
    expect(normalizeExpandedCellInput("line 1\r\nline 2\nline 3", true)).toBe("line 1 line 2 line 3");
    expect(normalizeExpandedCellInput("line 1\nline 2", false)).toBe("line 1\nline 2");
    expect(clampTableCellEditorHeight(24, 40, 900)).toEqual({
      height: 40 - TABLE_CELL_EDITOR_BORDER_Y,
      overflows: false,
      expanded: false,
    });
    expect(clampTableCellEditorHeight(36, 88, 900)).toEqual({
      height: 88 - TABLE_CELL_EDITOR_BORDER_Y,
      overflows: false,
      expanded: false,
    });
    expect(clampTableCellEditorHeight(140, 40, 900)).toEqual({
      height: 140,
      overflows: false,
      expanded: true,
    });
    expect(clampTableCellEditorHeight(600, 40, 900)).toEqual({
      height: TABLE_CELL_EDITOR_MAX_HEIGHT,
      overflows: true,
      expanded: true,
    });
    expect(clampTableCellEditorHeight(400, 420, 320)).toEqual({
      height: 320 - TABLE_CELL_EDITOR_VIEWPORT_PADDING * 2 - TABLE_CELL_EDITOR_BORDER_Y,
      overflows: true,
      expanded: false,
    });
    expect(clampTableCellEditorHeight(10, 0, 900)).toEqual({
      height: TABLE_CELL_EDITOR_MIN_HEIGHT,
      overflows: false,
      expanded: false,
    });
  });
});

describe("TableEditorPane and TableCellPopover contracts", () => {
  const tablePersistenceSource = readFileSync(new URL("../components/useTablePersistence.ts", import.meta.url), "utf8");
  const tableRecordCellSource = readFileSync(new URL("../components/TableRecordCell.tsx", import.meta.url), "utf8");
  const tableGridSource = readFileSync(new URL("../components/TableGridView.tsx", import.meta.url), "utf8");
  const popoverSource = readFileSync(new URL("../components/TableCellPopover.tsx", import.meta.url), "utf8");

  test("preserves virtualizer mounting for inspected rows and avoids dirty writes on unchanged commits", () => {
    expect(tableGridSource).toContain("if (inspectingIndex !== undefined) indices.add(inspectingIndex);");
    expect(tablePersistenceSource).toContain("if (currentText !== null && value === currentText)");
    expect(tableRecordCellSource).toContain("disabled={readOnly && !canInspectReadOnly}");
  });

  test("uses shadcn Tooltip instead of native HTML title attributes", () => {
    expect(popoverSource).toContain("<Tooltip>");
    expect(popoverSource).toContain("<TooltipContent>");
    expect(popoverSource).not.toMatch(/\stitle=/);
  });
});
