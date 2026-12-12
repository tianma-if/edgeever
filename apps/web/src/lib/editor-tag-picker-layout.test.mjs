import { describe, expect, test } from "bun:test";
import {
  EDITOR_TAG_PICKER_ANCHOR_GAP,
  EDITOR_TAG_PICKER_EDGE_GAP,
  EDITOR_TAG_PICKER_MAX_HEIGHT,
  EDITOR_TAG_PICKER_PANEL_WIDTH,
  resolveEditorTagPickerPopoverLayout,
} from "./editor-tag-picker-layout.ts";

describe("resolveEditorTagPickerPopoverLayout", () => {
  test("positions the tag input panel directly below the add-tag trigger on desktop", () => {
    expect(
      resolveEditorTagPickerPopoverLayout(
        { left: 320, top: 56, bottom: 84, right: 440 },
        { width: 1440, height: 900 },
      ),
    ).toEqual({
      left: 320,
      maxHeight: EDITOR_TAG_PICKER_MAX_HEIGHT,
      placement: "below",
      top: 84 + EDITOR_TAG_PICKER_ANCHOR_GAP,
      width: EDITOR_TAG_PICKER_PANEL_WIDTH,
    });
  });

  test("keeps the panel below the trigger without overlapping it on shorter viewports", () => {
    const layout = resolveEditorTagPickerPopoverLayout(
      { left: 200, top: 232, bottom: 260, right: 320 },
      { width: 1024, height: 600 },
    );

    expect(layout.placement).toBe("below");
    expect(layout.top).toBe(260 + EDITOR_TAG_PICKER_ANCHOR_GAP);
    expect(layout.maxHeight).toBe(600 - (260 + EDITOR_TAG_PICKER_ANCHOR_GAP) - EDITOR_TAG_PICKER_EDGE_GAP);
    expect(layout.bottom).toBeUndefined();
  });

  test("clamps the horizontal position inside both viewport edges", () => {
    const rightClamped = resolveEditorTagPickerPopoverLayout(
      { left: 1200, top: 56, bottom: 84, right: 1320 },
      { width: 1440, height: 900 },
    );
    expect(rightClamped.left).toBe(1440 - EDITOR_TAG_PICKER_PANEL_WIDTH - EDITOR_TAG_PICKER_EDGE_GAP);

    const leftClamped = resolveEditorTagPickerPopoverLayout(
      { left: -40, top: 56, bottom: 84, right: 80 },
      { width: 1440, height: 900 },
    );
    expect(leftClamped.left).toBe(EDITOR_TAG_PICKER_EDGE_GAP);
  });

  test("flips above the trigger only when there is insufficient space below", () => {
    const layout = resolveEditorTagPickerPopoverLayout(
      { left: 240, top: 540, bottom: 568, right: 360 },
      { width: 1280, height: 600 },
    );

    expect(layout.placement).toBe("above");
    expect(layout.top).toBeUndefined();
    expect(layout.bottom).toBe(600 - (540 - EDITOR_TAG_PICKER_ANCHOR_GAP));
    expect(layout.maxHeight).toBe(EDITOR_TAG_PICKER_MAX_HEIGHT);
  });

  test("shrinks width to fit narrow viewports while preserving viewport edge padding", () => {
    const layout = resolveEditorTagPickerPopoverLayout(
      { left: 20, top: 64, bottom: 92, right: 140 },
      { width: 320, height: 700 },
    );

    expect(layout.width).toBe(320 - EDITOR_TAG_PICKER_EDGE_GAP * 2);
    expect(layout.left).toBe(EDITOR_TAG_PICKER_EDGE_GAP);
  });
});
