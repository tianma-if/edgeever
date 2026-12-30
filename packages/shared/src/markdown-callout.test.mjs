import { describe, expect, test } from "bun:test";
import { docToMarkdown, docToText, markdownToDoc, resolveMemoContentDoc } from "./content";
import { prepareNativeEditorContent, restoreNativeEditorContent } from "./mobile-content-compatibility";

describe("Markdown callouts (#1297)", () => {
  test.each(["info", "success", "warning", "tip"])("round-trips %s and its body", (variant) => {
    const source = `:::${variant}\n**Title**\n\n- first\n- second\n\n:::`;
    const doc = markdownToDoc(source);
    expect(doc.content[0].type).toBe("callout");
    expect(doc.content[0].attrs.variant).toBe(variant);
    expect(doc.content[0].content.map((node) => node.type)).toEqual(["paragraph", "bulletList"]);
    expect(docToText(doc)).toContain("second");
    expect(docToMarkdown(doc)).toBe(source);
    expect(restoreNativeEditorContent(prepareNativeEditorContent(doc))).toEqual(doc);
    expect(markdownToDoc(docToMarkdown(doc))).toEqual(doc);
  });

  test("keeps adjacent directives and multi-chunk bodies together", () => {
    const source = "before\n:::tip\n" + "body\n\n".repeat(900) + ":::\n:::info\nafter\n:::\nend";
    const doc = markdownToDoc(source.replaceAll("\n", "\r\n"));
    expect(doc.content.map((node) => node.type)).toEqual(["paragraph", "callout", "callout", "paragraph"]);
    expect(doc.content[1].content).toHaveLength(900);
    expect(markdownToDoc(docToMarkdown(doc))).toEqual(doc);
  });

  test.each(["````", "~~~~"])("protects both directions of %s code fences", (fence) => {
    const example = [fence + "md", ":::tip", fence.slice(1), ":::", fence].join("\n");
    const doc = markdownToDoc(example + "\n\n:::warning\n" + example + "\n\nafter\n:::");
    expect(doc.content.map((node) => node.type)).toEqual(["codeBlock", "callout"]);
    expect(doc.content[1].content.map((node) => node.type)).toEqual(["codeBlock", "paragraph"]);
    expect(markdownToDoc(docToMarkdown(doc))).toEqual(doc);
  });

  test.each([":::unknown\nbody\n:::", ":::warning\nunfinished", "text :::info\nbody\n:::",
    ":::tip onclick=bad\nbody\n:::", "    :::info\n    body\n    :::", "> [callout]\n> legacy",
  ])("keeps non-directive text %s", (source) => {
    const doc = markdownToDoc(source);
    expect(doc.content.some((node) => node.type === "callout")).toBe(false);
    expect(docToText(doc)).toContain(source.includes("legacy") ? "legacy" : source.includes("unfinished") ? "unfinished" : "body");
  });

  test("preserves literal delimiters, blank paragraphs and tables on repeated edits", () => {
    const source = ":::tip\n\n\\:::\nmore\n\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n:::";
    const doc = markdownToDoc(source);
    expect(doc.content[0].content.map((node) => node.type)).toEqual(["paragraph", "paragraph", "table"]);
    const saved = docToMarkdown(doc);
    expect(saved).toContain(":::tip\n\n\\:::\nmore\n\n\n|");
    expect(markdownToDoc(saved)).toEqual(doc);
  });

  test("recovers matching legacy paragraphs without replacing newer JSON", () => {
    const source = ":::info\nbody\n\n:::";
    const old = { type: "doc", content: [":::info\nbody", ":::"].map((text) => ({
      type: "paragraph", content: [{ type: "text", text }],
    })) };
    expect(resolveMemoContentDoc(old, source)).toEqual(markdownToDoc(source));
    const newer = markdownToDoc("unrelated **change**");
    expect(resolveMemoContentDoc(newer, source)).toEqual(newer);
    expect(resolveMemoContentDoc(markdownToDoc(source), "old text")).toEqual(markdownToDoc(source));
  });
});
