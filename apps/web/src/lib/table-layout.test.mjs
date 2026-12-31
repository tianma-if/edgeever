import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { readGlobalsCss } from "../styles/read-globals-css.mjs";

const globals = readGlobalsCss();
const mobileEditor = readFileSync(new URL("../styles/mobile-markdown-editor.css", import.meta.url), "utf8");
const iosEditor = readFileSync(new URL("../../../ios/EditorSource/src/styles.css", import.meta.url), "utf8");
const htmlExport = readFileSync(new URL("../styles/note-html-export.css", import.meta.url), "utf8");
const noteProse = readFileSync(new URL("../styles/note-prose.css", import.meta.url), "utf8");
const editorThemeBase = readFileSync(new URL("../styles/editor-themes/base.css", import.meta.url), "utf8");
const publishLayout = readFileSync(new URL("../styles/publish-layout.css", import.meta.url), "utf8");
const androidEditor = readFileSync(new URL("../../../mobile/src/components/LocalTiptapEditor.tsx", import.meta.url), "utf8");

describe("responsive table layout contracts", () => {
  test("globals.css sizes tables with up to 8 columns by content on wide containers without per-cell :has()", () => {
    expect(globals).not.toContain("min-width: 42rem !important;");
    expect(globals).not.toContain("calc((100vw - 3rem) / 3)");
    expect(globals).toContain(".ProseMirror .tableWrapper");
    expect(globals).toContain("container-type: inline-size;");
    expect(globals).not.toContain("--mobile-table-column-width: 100cqi;");
    expect(globals).not.toContain("--mobile-table-column-width: 50cqi;");
    expect(globals).not.toContain("--mobile-table-column-width: calc(100cqi / 3);");
    expect(globals).not.toContain("--mobile-table-column-width: 25cqi;");
    // Checking a table's column count for every cell stalls large editable tables.
    expect(globals).not.toMatch(/table[^,{]*:has\([^,{]*colgroup[^,{]*\) (?:td|th)\b/);
    // Tables with up to 8 columns (or no colgroup) distribute widths by
    // content on wide containers in both the editor and the reader.
    expect(globals).toContain(".ProseMirror table:has(> colgroup > col:first-child:nth-last-child(-n+8))");
    expect(globals).toContain(".markdown-content table:has(> colgroup > col:first-child:nth-last-child(-n+8))");
    expect(globals).toContain(".markdown-content table:not(:has(colgroup))");
    expect(globals).toContain("table-layout: auto;");
    expect(globals).toContain("width: auto !important;");
    expect(globals).toContain("min-width: 0 !important;");
  });

  test("globals.css protects readable column widths on narrow containers and scrolls 4+ columns horizontally", () => {
    expect(globals).toContain("@container (max-width: 36rem)");
    expect(globals).toContain(".ProseMirror table:has(> colgroup > col:first-child:nth-last-child(2))");
    expect(globals).toContain("--mobile-table-min-column-width: 5.5rem;");
    expect(globals).toContain(".ProseMirror table:has(> colgroup > col:first-child:nth-last-child(3))");
    expect(globals).toContain("--mobile-table-min-column-width: 6.5rem;");
    expect(globals).toContain(".ProseMirror table:has(> colgroup > col:first-child:nth-last-child(n+4))");
    expect(globals).toContain(".markdown-content table:has(> colgroup > col:first-child:nth-last-child(n+4))");
    expect(globals).toContain("--mobile-table-column-width: clamp(7.5rem, 38cqi, 12rem);");
    expect(globals).toContain("--mobile-table-min-column-width: clamp(7rem, 34cqi, 11rem);");
  });

  test("mobile-markdown-editor.css and iOS editor size 1-3 columns by content and scroll 4+ columns with readable width", () => {
    for (const css of [mobileEditor, iosEditor]) {
      const tableStart = css.indexOf(".tableWrapper");
      const tableSection = css.slice(tableStart, tableStart + 3600);
      expect(css).not.toContain("calc((100vw - 3rem) / 3)");
      expect(tableSection).not.toContain("--mobile-table-column-width: 25cqi;");
      expect(tableSection).not.toContain("overflow-wrap: anywhere;");
      expect(tableSection).toContain("container-type: inline-size;");
      expect(tableSection).toContain("col:first-child:nth-last-child(-n+3)");
      expect(tableSection).toContain("--mobile-table-min-column-width: 5.5rem;");
      expect(tableSection).toContain("--mobile-table-min-column-width: 6.5rem;");
      expect(tableSection).toContain("col:first-child:nth-last-child(n+4)");
      expect(tableSection).toContain("--mobile-table-column-width: clamp(7.5rem, 38cqi, 12rem);");
      expect(tableSection).toContain("width: max-content;");
      expect(tableSection).toContain("overflow-wrap: break-word;\n  word-break: normal;");
      expect(tableSection).toContain("word-break: keep-all;");
    }
  });

  test("wide tables with 9+ columns expand and scroll smoothly inside wrapper", () => {
    expect(globals).toContain(".tableWrapper {\n  --mobile-table-column-width: clamp(7.5rem, 38cqi, 12rem);");
    expect(globals).toContain(".ProseMirror table:has(> colgroup > col:first-child:nth-last-child(n+9))");
    expect(globals).toContain(".markdown-content table:has(> colgroup > col:first-child:nth-last-child(n+9))");
    expect(globals).toContain("width: max-content;");
    expect(globals).toMatch(/\.ProseMirror \.tableWrapper[\s\S]*?overflow-x: auto;/);
    expect(mobileEditor).toMatch(/\.edgeever-mobile-tiptap-content \.tableWrapper[\s\S]*?overflow-x: auto;/);
  });

  test("narrow editor, reader, and HTML export keep tables inside the wrapper with readable cells", () => {
    expect(globals).toMatch(/\.tableWrapper \{[\s\S]*?max-width: 100%;/);
    expect(globals).toMatch(/\.tableWrapper \{[\s\S]*?overflow-x: auto;/);
    expect(globals).toContain("min-width: 0;");
    expect(htmlExport).toContain("@media (max-width: 640px)");
    expect(htmlExport).toContain("min-width: 7rem;");
  });

  test("globals.css defers off-screen layout for large tables and multi-table notes on screen only", () => {
    expect(globals).toContain(".edgeever-note-rich-editor .tableWrapper:has(> table > tbody > tr:nth-child(100))");
    expect(globals).toContain(".edgeever-note-rich-editor:has(.tableWrapper ~ .tableWrapper ~ .tableWrapper ~ .tableWrapper) .tableWrapper");
    expect(globals).toContain("content-visibility: auto;");
  });

  test("table cells avoid collapsing CJK headers into single-character wraps", () => {
    expect(globals).toContain("overflow-wrap: break-word;\n  word-break: normal;");
    expect(globals).not.toContain("overflow-wrap: anywhere;");
    expect(globals).toMatch(/\.ProseMirror th,\s*\.markdown-content th\s*\{[\s\S]*?word-break:\s*keep-all;/);
  });

  test("markdown tables omit row hover highlighting and align zebra striping below header rows", () => {
    for (const css of [globals, noteProse, editorThemeBase, publishLayout, mobileEditor, iosEditor, androidEditor]) {
      expect(css).not.toContain("tbody tr:hover");
    }

    expect(globals).toContain(".ProseMirror tbody:where(:has(> tr:first-child > th)) > tr:nth-child(2n+3) > td");
    expect(globals).toContain("background: #fafafa;");
    expect(globals).not.toContain("background: #f1f5f9;");
    expect(globals).toContain("background: rgb(255 255 255 / 0.03);");
  });
});
