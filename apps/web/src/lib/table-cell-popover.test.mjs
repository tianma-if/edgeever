import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { computePosition } from "@floating-ui/react-dom";
import {
  canInspectTableCellReadOnly,
  clampTableCellTextareaHeight,
  isExpandableTableEditField,
  isSingleLineExpandedField,
  normalizeExpandedCellInput,
  resolveTableCellTextareaKeyAction,
  TABLE_CELL_POPOVER_MAX_WIDTH,
  TABLE_CELL_POPOVER_TEXTAREA_MAX_HEIGHT,
  TABLE_CELL_POPOVER_TEXTAREA_MIN_HEIGHT,
  TABLE_CELL_POPOVER_VIEWPORT_PADDING,
  tableCellPopoverPosition,
} from "./table-cell-popover.ts";

const popoverSize = { width: 416, height: 196 };
const defaultViewport = { x: 0, y: 0, width: 1280, height: 768 };

const positionPopover = (reference, viewport = defaultViewport, size = popoverSize) => {
  const floating = { style: {} };
  return computePosition({}, floating, {
    ...tableCellPopoverPosition,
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
  test("anchors directly over a normal cell in the table grid", async () => {
    const cell = { x: 320, y: 180, width: 160, height: 32 };
    const result = await positionPopover(cell);
    expect(result.y).toBe(cell.y);
    expect(result.x).toBe(cell.x - 4);
    expect(result.x).toBeGreaterThanOrEqual(TABLE_CELL_POPOVER_VIEWPORT_PADDING);
    expect(result.x + popoverSize.width).toBeLessThanOrEqual(defaultViewport.width - TABLE_CELL_POPOVER_VIEWPORT_PADDING);
  });

  test("shifts inside the viewport for cells near the right edge", async () => {
    const cell = { x: 1100, y: 180, width: 160, height: 32 };
    const result = await positionPopover(cell);
    expect(result.x).toBeGreaterThanOrEqual(TABLE_CELL_POPOVER_VIEWPORT_PADDING);
    expect(result.x + popoverSize.width).toBeLessThanOrEqual(defaultViewport.width - TABLE_CELL_POPOVER_VIEWPORT_PADDING);
  });

  test("flips upward and stays inside the viewport for cells near the bottom edge", async () => {
    const cell = { x: 320, y: 710, width: 160, height: 32 };
    const result = await positionPopover(cell);
    expect(result.y).toBeGreaterThanOrEqual(TABLE_CELL_POPOVER_VIEWPORT_PADDING);
    expect(result.y + popoverSize.height).toBeLessThanOrEqual(defaultViewport.height - TABLE_CELL_POPOVER_VIEWPORT_PADDING);
  });

  test("caps maxWidth within available space on narrow viewports", async () => {
    const narrowViewport = { x: 0, y: 0, width: 360, height: 640 };
    const cell = { x: 16, y: 140, width: 160, height: 32 };
    const result = await positionPopover(cell, narrowViewport, { width: 320, height: 180 });
    expect(Number.parseInt(result.floatingStyle.maxWidth, 10)).toBeLessThanOrEqual(TABLE_CELL_POPOVER_MAX_WIDTH);
    expect(Number.parseInt(result.floatingStyle.maxWidth, 10)).toBeLessThanOrEqual(narrowViewport.width - TABLE_CELL_POPOVER_VIEWPORT_PADDING);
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

  test("normalizes single-line pasted newlines and clamps textarea height", () => {
    expect(normalizeExpandedCellInput("line 1\r\nline 2\nline 3", true)).toBe("line 1 line 2 line 3");
    expect(normalizeExpandedCellInput("line 1\nline 2", false)).toBe("line 1\nline 2");
    expect(clampTableCellTextareaHeight(24)).toBe(TABLE_CELL_POPOVER_TEXTAREA_MIN_HEIGHT);
    expect(clampTableCellTextareaHeight(160)).toBe(160);
    expect(clampTableCellTextareaHeight(600)).toBe(TABLE_CELL_POPOVER_TEXTAREA_MAX_HEIGHT);
  });
});

describe("TableEditorPane and TableCellPopover contracts", () => {
  const tableEditorSource = readFileSync(new URL("../components/TableEditorPane.tsx", import.meta.url), "utf8");
  const tableGridSource = readFileSync(new URL("../components/TableGridView.tsx", import.meta.url), "utf8");
  const popoverSource = readFileSync(new URL("../components/TableCellPopover.tsx", import.meta.url), "utf8");

  test("preserves virtualizer mounting for inspected rows and avoids dirty writes on unchanged commits", () => {
    expect(tableGridSource).toContain("if (inspectingIndex !== undefined) indices.add(inspectingIndex);");
    expect(tableEditorSource).toContain("if (currentText !== null && value === currentText)");
    expect(tableEditorSource).toContain("disabled={readOnly && !canInspectReadOnly}");
  });

  test("uses shadcn Tooltip instead of native HTML title attributes", () => {
    expect(popoverSource).toContain("<Tooltip>");
    expect(popoverSource).toContain("<TooltipContent>");
    expect(popoverSource).not.toMatch(/\stitle=/);
  });
});
