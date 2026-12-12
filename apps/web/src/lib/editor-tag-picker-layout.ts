export type EditorTagPickerTriggerRect = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

export type EditorTagPickerPopoverLayout = {
  bottom?: number;
  left: number;
  maxHeight: number;
  placement: "above" | "below";
  top?: number;
  width: number;
};

export const EDITOR_TAG_PICKER_PANEL_WIDTH = 360;
export const EDITOR_TAG_PICKER_MAX_HEIGHT = 440;
export const EDITOR_TAG_PICKER_MIN_BELOW_HEIGHT = 220;
export const EDITOR_TAG_PICKER_MIN_HEIGHT = 160;
export const EDITOR_TAG_PICKER_ANCHOR_GAP = 6;
export const EDITOR_TAG_PICKER_EDGE_GAP = 12;

export const resolveEditorTagPickerPopoverLayout = (
  triggerRect: EditorTagPickerTriggerRect,
  viewportSize: { height: number; width: number },
): EditorTagPickerPopoverLayout => {
  const maxAvailableWidth = Math.max(0, viewportSize.width - EDITOR_TAG_PICKER_EDGE_GAP * 2);
  const width = Math.min(EDITOR_TAG_PICKER_PANEL_WIDTH, maxAvailableWidth);
  const left = Math.max(
    EDITOR_TAG_PICKER_EDGE_GAP,
    Math.min(triggerRect.left, viewportSize.width - width - EDITOR_TAG_PICKER_EDGE_GAP),
  );
  const belowTop = triggerRect.bottom + EDITOR_TAG_PICKER_ANCHOR_GAP;
  const spaceBelow = viewportSize.height - belowTop - EDITOR_TAG_PICKER_EDGE_GAP;
  const aboveBottomEdge = triggerRect.top - EDITOR_TAG_PICKER_ANCHOR_GAP;
  const spaceAbove = aboveBottomEdge - EDITOR_TAG_PICKER_EDGE_GAP;

  if (spaceBelow >= EDITOR_TAG_PICKER_MIN_BELOW_HEIGHT || spaceBelow >= spaceAbove) {
    return {
      left,
      maxHeight: Math.min(
        EDITOR_TAG_PICKER_MAX_HEIGHT,
        Math.max(EDITOR_TAG_PICKER_MIN_HEIGHT, spaceBelow),
      ),
      placement: "below",
      top: Math.max(EDITOR_TAG_PICKER_EDGE_GAP, belowTop),
      width,
    };
  }

  return {
    bottom: Math.max(EDITOR_TAG_PICKER_EDGE_GAP, viewportSize.height - aboveBottomEdge),
    left,
    maxHeight: Math.min(
      EDITOR_TAG_PICKER_MAX_HEIGHT,
      Math.max(EDITOR_TAG_PICKER_MIN_HEIGHT, spaceAbove),
    ),
    placement: "above",
    width,
  };
};
