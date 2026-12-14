import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

const editorSource = readFileSync(
  new URL("../components/LocalTiptapEditor.tsx", import.meta.url),
  "utf8",
);

describe("mobile TipTap table layout contract", () => {
  test("sizes 1-3 column tables by content with readable minimum widths", () => {
    expect(editorSource).toContain(
      ".edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(-n+3))",
    );
    expect(editorSource).toContain("--mobile-table-min-column-width: 5.5rem;");
    expect(editorSource).toContain("--mobile-table-min-column-width: 6.5rem;");
    expect(editorSource).not.toContain("--mobile-table-column-width: 25cqi;");
  });

  test("expands 4+ column tables to readable column widths and scrolls inside the wrapper", () => {
    expect(editorSource).toContain(
      ".edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(n+4))",
    );
    expect(editorSource).toContain(
      "--mobile-table-column-width: clamp(7.5rem, 38cqi, 12rem);",
    );
    expect(editorSource).toContain("width: max-content;");
    expect(editorSource).toMatch(
      /\.edgeever-editor-content \.tableWrapper \{[\s\S]*?overflow-x: auto;/,
    );
    expect(editorSource).toMatch(
      /\.edgeever-editor-content table \{[\s\S]*?min-width: 100%;/,
    );
  });

  test("avoids splitting words or CJK headers mid-character inside table cells", () => {
    const tableCssStart = editorSource.indexOf(".edgeever-editor-content .tableWrapper");
    const tableCss = editorSource.slice(tableCssStart, tableCssStart + 3600);
    expect(tableCss).toContain("overflow-wrap: break-word;");
    expect(tableCss).toContain("word-break: normal;");
    expect(tableCss).toContain("word-break: keep-all;");
    expect(tableCss).not.toContain("overflow-wrap: anywhere;");
  });
});
