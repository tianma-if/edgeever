import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const readSource = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");
const headingSource = readSource("./CodeBlockHeading.tsx");
const mermaidSource = readSource("./MermaidCodeBlock.tsx");
const siteSource = readSource("./NotebookSiteCodeBlock.tsx");

describe("code block heading", () => {
  test("filters synchronously so an immediate Enter uses the current query", () => {
    expect(headingSource).not.toContain("useDeferredValue");
    expect(headingSource).toContain("searchCodeBlockLanguages(query, plainTextLabel)");
  });

  test("uses the same bounded tooltip content for editable and read-only descriptions", () => {
    expect(headingSource).toContain(
      'const DESCRIPTION_TOOLTIP_CONTENT_CLASS = "max-w-[min(32rem,calc(100vw-2rem))] break-words"',
    );
    expect(headingSource.match(/className=\{DESCRIPTION_TOOLTIP_CONTENT_CLASS\}/g)).toHaveLength(2);
  });

  test("keeps raw language for front matter dispatch and unknown language labels", () => {
    expect(siteSource).toContain("getNotebookSiteCodeBlockKind(rawLanguage)");
    expect(siteSource).toContain("language={rawLanguage}");
    expect(mermaidSource.match(/language=\{rawLanguage\}/g)).toHaveLength(2);
  });
});
