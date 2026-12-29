import { describe, expect, test } from "bun:test";
import { createEdgeEverDocumentExtensions } from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { getSchema } from "@tiptap/core";
import { selectionToMarkdown } from "./note-image-selection.ts";

const schema = getSchema(createEdgeEverDocumentExtensions({ mathematics: createEdgeEverMathematics() }));

describe("selectionToMarkdown", () => {
  test("returns trimmed markdown source strings directly and rejects blank selections", () => {
    expect(selectionToMarkdown(null)).toBeNull();
    expect(selectionToMarkdown("   \n  ")).toBeNull();
    expect(selectionToMarkdown("## Heading\n\n- item")).toBe("## Heading\n\n- item");
  });

  test("serializes rich-text block and inline selections to Markdown", () => {
    const doc = schema.node("doc", null, [
      schema.node("heading", { level: 2 }, [schema.text("Section Title")]),
      schema.node("paragraph", null, [
        schema.text("Hello "),
        schema.text("world", [schema.marks.bold.create()]),
        schema.text("!"),
      ]),
    ]);
    const fullFragment = doc.slice(0, doc.content.size, true).content;
    expect(selectionToMarkdown(fullFragment)).toBe("## Section Title\n\nHello **world**!");

    // Inline-only fragment inside a paragraph
    const inlineFragment = doc.child(1).content;
    expect(selectionToMarkdown(inlineFragment)).toBe("Hello **world**!");
  });
});
