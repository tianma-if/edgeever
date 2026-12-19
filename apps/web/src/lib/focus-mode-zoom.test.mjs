import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEFAULT_FOCUS_ZOOM,
  MAX_FOCUS_ZOOM,
  MIN_FOCUS_ZOOM,
  clampFocusZoom,
  formatFocusZoomPercent,
  isFocusZoomResetShortcut,
  isFocusZoomWheelGesture,
  stepFocusZoom,
} from "./focus-mode-zoom.ts";

describe("focus mode zoom", () => {
  test("steps cleanly by 10% without floating point drift and clamps within bounds", () => {
    let zoom = DEFAULT_FOCUS_ZOOM;
    zoom = stepFocusZoom(zoom, -100);
    expect(zoom).toBe(1.1);
    zoom = stepFocusZoom(zoom, -100);
    expect(zoom).toBe(1.2);
    expect(formatFocusZoomPercent(zoom)).toBe("120%");

    zoom = stepFocusZoom(zoom, 100);
    expect(zoom).toBe(1.1);
    expect(formatFocusZoomPercent(stepFocusZoom(zoom, 100))).toBe("100%");

    expect(stepFocusZoom(1.2, 0)).toBe(1.2);
    expect(clampFocusZoom(99)).toBe(MAX_FOCUS_ZOOM);
    expect(clampFocusZoom(0.05)).toBe(MIN_FOCUS_ZOOM);
    expect(clampFocusZoom(Number.NaN)).toBe(DEFAULT_FOCUS_ZOOM);
  });

  test("recognizes Ctrl+Wheel on all platforms and Cmd+Wheel on Apple platforms", () => {
    expect(isFocusZoomWheelGesture({ deltaY: -120, ctrlKey: true }, "Win32")).toBe(true);
    expect(isFocusZoomWheelGesture({ deltaY: 120, ctrlKey: true }, "MacIntel")).toBe(true);
    expect(isFocusZoomWheelGesture({ deltaY: -120, metaKey: true }, "MacIntel")).toBe(true);
    expect(isFocusZoomWheelGesture({ deltaY: -120, metaKey: true }, "Win32")).toBe(false);
    expect(isFocusZoomWheelGesture({ deltaY: -120, ctrlKey: false, metaKey: false }, "Win32")).toBe(false);
    expect(isFocusZoomWheelGesture({ deltaY: 0, ctrlKey: true }, "Win32")).toBe(false);
    expect(isFocusZoomWheelGesture({ deltaY: -120, ctrlKey: true, altKey: true }, "Win32")).toBe(false);
  });

  test("recognizes Ctrl+0 / Cmd+0 reset shortcut without interfering with Shift/Alt/IME", () => {
    expect(isFocusZoomResetShortcut({ key: "0", code: "Digit0", ctrlKey: true }, "Win32")).toBe(true);
    expect(isFocusZoomResetShortcut({ key: "0", code: "Numpad0", ctrlKey: true }, "Linux x86_64")).toBe(true);
    expect(isFocusZoomResetShortcut({ key: "0", code: "Digit0", metaKey: true }, "MacIntel")).toBe(true);
    expect(isFocusZoomResetShortcut({ key: "0", code: "Digit0", ctrlKey: true }, "MacIntel")).toBe(true);
    expect(isFocusZoomResetShortcut({ key: "0", code: "Digit0", metaKey: true }, "Win32")).toBe(false);
    expect(isFocusZoomResetShortcut({ key: "0", code: "Digit0", ctrlKey: true, shiftKey: true }, "Win32")).toBe(false);
    expect(isFocusZoomResetShortcut({ key: "0", code: "Digit0", ctrlKey: true, altKey: true }, "Win32")).toBe(false);
    expect(isFocusZoomResetShortcut({ key: "0", code: "Digit0", ctrlKey: true, isComposing: true }, "Win32")).toBe(false);
  });

  test("wires focus zoom into EditorPane with non-passive wheel listener and zoom indicator", () => {
    const source = [
      readFileSync(new URL("../components/EditorPane.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("../components/editor/useEditorFocusZoomAndLayout.ts", import.meta.url), "utf8"),
      readFileSync(new URL("../components/editor/EditorPaneCanvas.tsx", import.meta.url), "utf8"),
    ].join("\n");
    expect(source).toContain("addEventListener(\"wheel\", handleFocusZoomWheel, { passive: false })");
    expect(source).toContain("isFocusZoomResetShortcut");
    expect(source).toContain("data-focus-zoom-indicator");
    expect(source).toContain("zoom: focusZoom");
  });
});
