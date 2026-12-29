import { describe, expect, test } from "bun:test";
import {
  getEditorScrollProgress,
  resetEditorScrollPosition,
  restoreEditorScrollProgress,
} from "./editor-mode-scroll.ts";

describe("editor mode scroll anchoring", () => {
  test("transfers relative position between differently sized editors", () => {
    const richEditor = { clientHeight: 600, scrollHeight: 3000, scrollTop: 1200 };
    const markdownEditor = { clientHeight: 700, scrollHeight: 4700, scrollTop: 0 };

    const progress = getEditorScrollProgress(richEditor);
    expect(progress).toBe(0.5);
    expect(restoreEditorScrollProgress(markdownEditor, progress)).toBe(true);
    expect(markdownEditor.scrollTop).toBe(2000);
  });

  test("clamps stale positions and tolerates missing scroll elements", () => {
    const editor = { clientHeight: 500, scrollHeight: 1500, scrollTop: 0 };

    expect(getEditorScrollProgress(null)).toBe(0);
    expect(restoreEditorScrollProgress(null, 0.5)).toBe(false);
    restoreEditorScrollProgress(editor, 2);
    expect(editor.scrollTop).toBe(1000);
    restoreEditorScrollProgress(editor, -1);
    expect(editor.scrollTop).toBe(0);
  });

  test("resets scroll positions across rich, markdown, and plain-text containers", () => {
    const rich = { scrollTop: 420 };
    const markdown = { scrollTop: 180 };
    const mobile = { scrollTop: 95 };

    expect(resetEditorScrollPosition(null, undefined)).toBe(false);
    expect(resetEditorScrollPosition(rich, null, markdown, mobile)).toBe(true);
    expect(rich.scrollTop).toBe(0);
    expect(markdown.scrollTop).toBe(0);
    expect(mobile.scrollTop).toBe(0);
  });
});
