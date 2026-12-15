import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { readGlobalsCss } from "./read-globals-css.mjs";

const readSource = (relativePath) => (
  relativePath === "./globals.css" ? readGlobalsCss() : readFileSync(new URL(relativePath, import.meta.url), "utf8")
);

const TASK_ITEM_LAYOUT_SOURCES = [
  ["./globals.css", '.ProseMirror ul[data-type="taskList"] li[data-checked]'],
  ["./mobile-markdown-editor.css", '.edgeever-mobile-tiptap-content ul[data-type="taskList"] li[data-checked]'],
  ["./note-html-export.css", '.edgeever-html-content ul[data-type="taskList"] li[data-checked]'],
  ["./note-print.css", '.edgeever-print-content ul[data-type="taskList"] li[data-checked]'],
  ["../../../mobile/src/components/LocalTiptapEditor.tsx", '.edgeever-editor-content ul[data-type="taskList"] li[data-checked]'],
  ["../../../ios/EditorSource/src/styles.css", '.ProseMirror ul[data-type="taskList"] li[data-checked]'],
];

describe("task list layout contract", () => {
  test.each(TASK_ITEM_LAYOUT_SOURCES)("uses TipTap's live task-item marker in %s", (relativePath, selector) => {
    const source = readSource(relativePath);
    const selectorStart = source.indexOf(selector);

    expect(selectorStart).toBeGreaterThanOrEqual(0);
    expect(source.slice(selectorStart, selectorStart + selector.length + 160)).toMatch(/display:\s*flex/);
  });

  test("iOS editor resets task-item paragraph top margin so checkbox and text align", () => {
    const source = readSource("../../../ios/EditorSource/src/styles.css");
    const paragraphRule = '.ProseMirror ul[data-type="taskList"] li[data-checked] > div > p';
    const start = source.indexOf(paragraphRule);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(source.slice(start, start + paragraphRule.length + 100)).toMatch(/margin:\s*0\s*;/);
  });
});
