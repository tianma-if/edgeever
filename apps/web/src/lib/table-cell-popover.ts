import { flip, offset, shift, size, type ComputePositionConfig } from "@floating-ui/react-dom";
import type { TableField } from "@edgeever/shared";
import { resolveSafeTableUrl } from "./table-url";

export const TABLE_CELL_POPOVER_VIEWPORT_PADDING = 12;
export const TABLE_CELL_POPOVER_MAX_WIDTH = 448;
export const TABLE_CELL_POPOVER_TEXTAREA_MIN_HEIGHT = 72;
export const TABLE_CELL_POPOVER_TEXTAREA_MAX_HEIGHT = 280;

/** Anchor an expanded cell card directly over its cell while keeping it inside the viewport. */
export const tableCellPopoverPosition: Partial<ComputePositionConfig> = {
  placement: "bottom-start",
  strategy: "fixed",
  middleware: [
    offset(({ rects }) => ({
      mainAxis: -rects.reference.height,
      crossAxis: -4,
    })),
    flip({
      padding: TABLE_CELL_POPOVER_VIEWPORT_PADDING,
      fallbackPlacements: ["top-start", "bottom-end", "top-end"],
    }),
    shift({
      padding: TABLE_CELL_POPOVER_VIEWPORT_PADDING,
      crossAxis: true,
    }),
    size({
      padding: TABLE_CELL_POPOVER_VIEWPORT_PADDING,
      apply({ availableWidth, elements }) {
        const width = Math.min(TABLE_CELL_POPOVER_MAX_WIDTH, Math.max(240, Math.floor(availableWidth)));
        elements.floating.style.maxWidth = `${width}px`;
      },
    }),
  ],
};

export const isExpandableTableEditField = (field: TableField) =>
  field.type === "text" || field.type === "url";

export const isSingleLineExpandedField = (field: TableField) =>
  field.type === "url" || Boolean(field.page);

export const canInspectTableCellReadOnly = (field: TableField, text: string) => {
  if (!text) return false;
  if (field.type === "text" || field.type === "select") return true;
  if (field.type === "url") return resolveSafeTableUrl(text) === null;
  return false;
};

export type TableCellKeyAction = "commit" | "cancel" | "prevent-newline" | "none";

export const resolveTableCellTextareaKeyAction = (
  event: {
    key: string;
    shiftKey?: boolean;
    altKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
  },
  singleLine: boolean,
): TableCellKeyAction => {
  if (event.isComposing || event.keyCode === 229) return "none";
  if (event.key === "Escape") return "cancel";
  if (event.key !== "Enter") return "none";
  if (event.shiftKey) return singleLine ? "prevent-newline" : "none";
  if (event.altKey || event.ctrlKey || event.metaKey) return "none";
  return "commit";
};

export const normalizeExpandedCellInput = (value: string, singleLine: boolean) =>
  singleLine ? value.replace(/\r?\n/g, " ") : value;

export const clampTableCellTextareaHeight = (scrollHeight: number) =>
  Math.min(
    TABLE_CELL_POPOVER_TEXTAREA_MAX_HEIGHT,
    Math.max(TABLE_CELL_POPOVER_TEXTAREA_MIN_HEIGHT, Math.ceil(scrollHeight)),
  );
