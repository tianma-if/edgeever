import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { readGlobalsCss } from "../styles/read-globals-css.mjs";
import { parseHTML } from "linkedom";

describe("safeMarkdownPreview", () => {
  test("preserves heading hierarchy, thematic breaks, and extra blank lines", async () => {
    const previousWindow = globalThis.window;
    const previousDocument = globalThis.document;
    const win = parseHTML("<!DOCTYPE html><html><head></head><body></body></html>");
    globalThis.window = win;
    globalThis.document = win.document;

    try {
      const { safeMarkdownPreview } = await import("./safe-markdown-preview");
      const html = safeMarkdownPreview("# Heading 1\n\n## Heading 2\n\nParagraph 1\n\n\nParagraph 2\n\n---\n\nDone");

      expect(html).toContain("<h1>Heading 1</h1>");
      expect(html).toContain("<h2>Heading 2</h2>");
      expect(html).toContain("<hr>");
      expect(html).toContain("<p>&nbsp;</p>");

      const preview = safeMarkdownPreview([
        ":::tip", "**Body**", "", "```md", ":::warning", ":::", "```", ":::",
      ].join("\n"));
      expect(preview).toContain('<div data-edgeever-callout="tip">');
      expect(preview).toContain("<strong>Body</strong>");
      expect(preview).toContain(":::warning");
      expect(preview).not.toContain('data-edgeever-callout="warning"');
    } finally {
      globalThis.window = previousWindow;
      globalThis.document = previousDocument;
    }
  });

  test("template center preview uses markdown-content styling and shows title variable hint", () => {
    const pane = readFileSync(new URL("../components/TemplatesPane.tsx", import.meta.url), "utf8");
    const dialog = readFileSync(new URL("../components/dialogs/TemplatesDialog.tsx", import.meta.url), "utf8");
    const css = readGlobalsCss();

    expect(pane).toContain('className="markdown-content max-w-none"');
    expect(pane).not.toContain("prose prose-xs");
    expect(pane).toContain('t("templates.titleVariablesHint")');
    expect(dialog).toContain('t("templates.titleVariablesHint")');
    expect(css).toContain(".markdown-content h4");
    expect(css).toContain(".markdown-content h5");
  });
});
