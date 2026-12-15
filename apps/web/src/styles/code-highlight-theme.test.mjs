import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { readGlobalsCss } from "./read-globals-css.mjs";

const globals = readGlobalsCss();
const darkTheme = readFileSync(new URL("./code-highlight-dark.css", import.meta.url), "utf8");

describe("rich-text code highlight themes", () => {
  test("loads the light palette before the scoped dark override", () => {
    const lightImport = '@import "highlight.js/styles/github.css";';
    const darkImport = '@import "./code-highlight-dark.css";';

    expect(globals).toContain(lightImport);
    expect(globals).toContain(darkImport);
    expect(globals.indexOf(darkImport)).toBeGreaterThan(globals.indexOf(lightImport));
  });

  test("scopes GitHub Dark token colors to dark rich-text code blocks", () => {
    expect(darkTheme).toContain(':root:is(.dark:not([data-edgeever-code-highlight]), [data-edgeever-code-highlight="dark"]) .ProseMirror .edgeever-code-block');
    expect(darkTheme).toContain("background: transparent;");

    for (const token of [
      "keyword",
      "title",
      "number",
      "string",
      "built_in",
      "comment",
      "selector-tag",
      "subst",
      "section",
      "bullet",
      "addition",
      "deletion",
    ]) {
      expect(darkTheme).toContain(`.hljs-${token}`);
    }
  });

  test("adapts code copy buttons and read-only Markdown code blocks to theme code-block tokens", () => {
    expect(globals).toContain(':root:is(.dark:not([data-edgeever-code-highlight]), [data-edgeever-code-highlight="dark"]) .ProseMirror .edgeever-code-copy-button');
    expect(globals).toContain("border: 1px solid var(--edgeever-theme-code-block-border, #d9eadf);");
    expect(globals).toContain("background-color: var(--edgeever-theme-code-block-background, #f7fbf8);");
  });

  test("defines shared code block header and peek/hidden collapse styles in light and dark mode", () => {
    expect(globals).toContain(".ProseMirror :is(.edgeever-code-block, .edgeever-notebook-code) .edgeever-code-header");
    expect(globals).toContain('[data-code-collapse-style="peek"] .ProseMirror .edgeever-code-block.is-collapsed .edgeever-code-source');
    expect(globals).toContain('[data-code-collapse-style="hidden"] .ProseMirror .edgeever-code-block.is-collapsed .edgeever-code-source');
    expect(globals).toContain('[data-code-collapse-style="peek"] .edgeever-notebook-code.is-collapsed pre');
    expect(globals).toContain('[data-code-collapse-style="hidden"] .edgeever-notebook-code.is-collapsed pre');
    expect(globals).toContain(':root.dark [data-code-collapse-style="peek"] .ProseMirror .edgeever-code-block.is-collapsed .edgeever-code-source::after');
  });
});
