import { describe, expect, test } from "bun:test";
import {
  HTML_DOCUMENT_MAX_SOURCE_LENGTH,
  createHtmlDocument,
  docToText,
  htmlFallbackMarkdown,
  markdownToDoc,
  parseHtmlDocument,
} from "@edgeever/shared";
import { getHtmlFileTitle, isHtmlFile, readHtmlFile } from "./html-file-import.ts";

describe("single-file HTML import", () => {
  test("accepts .html and .htm file names case-insensitively", () => {
    expect(isHtmlFile({ name: "page.html" })).toBe(true);
    expect(isHtmlFile({ name: "page.HTM" })).toBe(true);
    expect(isHtmlFile({ name: " page.htm " })).toBe(true);
    expect(isHtmlFile({ name: "page.htm.txt" })).toBe(false);
    expect(isHtmlFile({ name: "page.md" })).toBe(false);
  });

  test("uses the file name without its extension as a bounded note title", () => {
    expect(getHtmlFileTitle(" landing page.html ")).toBe("landing page");
    expect(getHtmlFileTitle("legacy.HTM")).toBe("legacy");
    expect(getHtmlFileTitle(`${"a".repeat(200)}.html`)).toHaveLength(160);
  });

  test("keeps exact source inside a native HTML note envelope without tags", async () => {
    const html = "<!doctype html>\r\n<html><head><style>.x{color:red}</style></head><body><p>Visible HTML fallback &amp; text</p><script>if (a < b) go()</script><!-- edgeever-html-v1:inside --></body></html>";
    const result = await readHtmlFile({ name: "demo.html", text: async () => `\uFEFF${html}` });
    expect(result.title).toBe("demo");
    expect(result.tags).toEqual([]);
    expect(parseHtmlDocument(result.contentMarkdown)).toEqual({ schemaVersion: 1, html, height: 720 });
    expect(result.contentMarkdown).toContain("<!-- edgeever-html-v1:");
    expect(result.contentMarkdown).not.toContain("<style>.x");

    // Local/offline creation uses contentJson directly; it must be the readable
    // HTML fallback, never Markdown parsed from the envelope itself.
    const expectedJson = markdownToDoc(htmlFallbackMarkdown(createHtmlDocument(html)));
    expect(result.contentJson).toEqual(expectedJson);
    const contentText = docToText(result.contentJson);
    expect(contentText).toBe(docToText(expectedJson));
    expect(contentText).toContain("Visible HTML fallback & text");
    expect(contentText).not.toContain("if (a < b)");
    expect(contentText).not.toContain("color:red");
    expect(contentText).not.toContain("edgeever-html-v1:");
    expect(contentText).not.toContain("bm90");
    expect(contentText).not.toContain("data:application/json");
  });

  test("empty file stems stay safe and leave the display title to the app fallback", async () => {
    for (const name of [".html", "   .HTM "]) {
      expect(isHtmlFile({ name })).toBe(true);
      expect(getHtmlFileTitle(name)).toBe("");
      const result = await readHtmlFile({ name, text: async () => "<p>Visible fallback</p>" });
      expect(result.title).toBe("");
      expect(result.contentMarkdown).toContain("<!-- edgeever-html-v1:");
      expect(docToText(result.contentJson)).toBe("Visible fallback");
    }
  });

  test("rejects empty, whitespace-only and oversized HTML files", async () => {
    await expect(readHtmlFile({ name: "empty.html", text: async () => "" })).rejects.toThrow("Empty HTML file");
    await expect(readHtmlFile({ name: "blank.htm", text: async () => " \n\t " })).rejects.toThrow("Empty HTML file");
    await expect(readHtmlFile({
      name: "huge.html",
      text: async () => `<p>${"x".repeat(HTML_DOCUMENT_MAX_SOURCE_LENGTH)}</p>`,
    })).rejects.toThrow();
    await expect(readHtmlFile({
      name: "huge-envelope.html",
      text: async () => `<p>${"字".repeat(520_000)}</p>`,
    })).rejects.toThrow();
  });
});
