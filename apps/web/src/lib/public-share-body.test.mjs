import { describe, expect, test } from "bun:test";
import {
  createPosterDocument,
  createDefaultDiagramDocument,
  createDefaultTableDocument,
  diagramFallbackMarkdown,
  markdownToDoc,
  serializeDiagramDocument,
  serializeInfographicDocument,
  serializePosterDocument,
  serializeTableDocument,
  tableFallbackMarkdown,
} from "@edgeever/shared";
import { FRONT_MATTER_LANGUAGE } from "@edgeever/shared";
import { hasCollapsibleCodeBlock, resolvePublicShareBody, resolveReadOnlyNoteBody } from "./public-share-body";

const shareOf = (contentMarkdown, contentJson = markdownToDoc(contentMarkdown)) => ({
  title: "Shared",
  contentJson,
  contentMarkdown,
  tags: [],
  updatedAt: "2026-01-01T00:00:00.000Z",
  memoShareTokens: {},
});

describe("public share body", () => {
  test("shared note rendering prefers a valid Tiptap document", () => {
    const contentJson = markdownToDoc("# From JSON\n\nStructured content.");
    const body = resolveReadOnlyNoteBody(contentJson, "# From Markdown\n\nLegacy content.");
    expect(body.type).toBe("rich-text");
    if (body.type === "rich-text") {
      expect(JSON.stringify(body.content)).toContain("From JSON");
      expect(JSON.stringify(body.content)).not.toContain("Legacy content");
    }
  });

  test("shared note rendering falls back to Markdown when contentJson is invalid", () => {
    const body = resolveReadOnlyNoteBody(
      { type: "doc", content: "invalid" },
      "# Fallback\n\nReadable content.",
    );
    expect(body.type).toBe("rich-text");
    if (body.type === "rich-text") {
      expect(JSON.stringify(body.content)).toContain("Readable content");
    }
  });
  test("renders infographic notes from native syntax instead of exposing their metadata", () => {
    const document = { schemaVersion: 1, syntax: "infographic list-row-simple-horizontal\ndata\n  title Shared graphic\n  items\n    - label First" };
    const body = resolvePublicShareBody(shareOf(serializeInfographicDocument(document)), "share-token");
    expect(body).toEqual({ type: "infographic", infographic: document });
  });

  test("removes an invalid infographic envelope from the readable fallback", () => {
    const markdown = "```infographic\ninvalid syntax\n```\n\n<!-- edgeever-infographic-v1:not-json -->";
    const body = resolvePublicShareBody(shareOf(markdown), "share-token");
    expect(body.type).toBe("rich-text");
    expect(JSON.stringify(body)).not.toContain("edgeever-infographic-v1");
    expect(JSON.stringify(body)).toContain("invalid syntax");
  });

  test("renders poster notes as a canvas instead of exposing the marker", () => {
    const document = { ...createPosterDocument("Poster heading", "Poster subtitle"), previewResourceId: "res_preview" };
    const markdown = serializePosterDocument(document);
    const body = resolvePublicShareBody(shareOf(markdown), "share-token");
    expect(body.type).toBe("poster");
    expect(JSON.stringify(body)).not.toContain("edgeever-poster-v1");
    if (body.type === "poster") {
      expect(body.poster.previewResourceId).toBe("res_preview");
      expect(JSON.stringify(body.fallback)).toContain("Poster heading");
      expect(JSON.stringify(body.fallback)).toContain("\"image\"");
    }
  });

  test("keeps poster notes readable when the canvas payload is unusable", () => {
    const markdown = "Poster heading\n\n<!-- edgeever-poster-v1:not-json -->";
    const body = resolvePublicShareBody(shareOf(markdown), "share-token");
    expect(body.type).toBe("rich-text");
    expect(JSON.stringify(body)).not.toContain("edgeever-poster-v1");
    expect(JSON.stringify(body)).toContain("Poster heading");
  });

  test.each(["mind-map", "flowchart", "architecture"])("renders a %s visual diagram note from IR, not the Mermaid envelope", (kind) => {
    const document = createDefaultDiagramDocument(kind);
    const markdown = serializeDiagramDocument(document);
    const body = resolvePublicShareBody(
      shareOf(markdown, markdownToDoc(diagramFallbackMarkdown(document))),
      "share-token",
    );
    expect(body.type).toBe("diagram");
    if (body.type === "diagram") expect(body.diagram.kind).toBe(kind);
  });

  test("keeps embedded Mermaid in ordinary rich-text notes on the TipTap path", () => {
    const markdown = "# Note\n\n```mermaid\nflowchart LR\n  A-->B\n```\n";
    const body = resolvePublicShareBody(shareOf(markdown), "share-token");
    expect(body.type).toBe("rich-text");
    if (body.type === "rich-text") {
      expect(body.content.content?.some((node) => node.type === "codeBlock" && node.attrs?.language === "mermaid")).toBe(true);
    }
  });

  test("renders a structured table note as the readable markdown table", () => {
    const document = createDefaultTableDocument();
    const body = resolvePublicShareBody(shareOf(serializeTableDocument(document)), "share-token");
    expect(body.type).toBe("rich-text");
    if (body.type === "rich-text") {
      expect(JSON.stringify(body.content)).not.toContain("edgeever-table-v1");
      expect(body.content.content?.some((node) => node.type === "table")).toBe(true);
    }
  });

  test("falls back to the readable table when the structured-table envelope cannot be parsed", () => {
    const markdown = `${tableFallbackMarkdown(createDefaultTableDocument())}\n\n<!-- edgeever-table-v1:not-json -->`;
    const body = resolvePublicShareBody(shareOf(markdown), "share-token");
    expect(body.type).toBe("rich-text");
    if (body.type === "rich-text") {
      expect(JSON.stringify(body.content)).not.toContain("edgeever-table-v1");
      expect(body.content.content?.some((node) => node.type === "table")).toBe(true);
    }
  });

  test("falls back to the Mermaid fence when the visual-diagram IR cannot be parsed", () => {
    const markdown = `${diagramFallbackMarkdown(createDefaultDiagramDocument("mind-map"))}\n\n<!-- edgeever-diagram-v1:not-json -->`;
    const body = resolvePublicShareBody(shareOf(markdown), "share-token");
    expect(body.type).toBe("rich-text");
    if (body.type === "rich-text") {
      expect(JSON.stringify(body.content)).not.toContain("edgeever-diagram-v1");
      expect(body.content.content?.some((node) => node.type === "codeBlock" && node.attrs?.language === "mermaid")).toBe(true);
    }
  });
});

describe("hasCollapsibleCodeBlock", () => {
  test("returns false for plain text without code blocks", () => {
    expect(hasCollapsibleCodeBlock(markdownToDoc("# Title\n\nJust a paragraph."), 0)).toBe(false);
  });

  test("checks line counts strictly against minLines", () => {
    const fourLines = markdownToDoc("```ts\n1\n2\n3\n4\n```");
    const fiveLines = markdownToDoc("```ts\n1\n2\n3\n4\n5\n```");
    expect(hasCollapsibleCodeBlock(fourLines, 4)).toBe(false);
    expect(hasCollapsibleCodeBlock(fiveLines, 4)).toBe(true);
    expect(hasCollapsibleCodeBlock(markdownToDoc("```ts\nsingle line\n```"), 0)).toBe(true);
  });

  test("detects nested code blocks inside blockquotes and lists", () => {
    const nested = markdownToDoc("> - item\n>\n>   ```js\n>   a\n>   b\n>   c\n>   ```");
    expect(hasCollapsibleCodeBlock(nested, 2)).toBe(true);
    expect(hasCollapsibleCodeBlock(nested, 4)).toBe(false);
  });

  test("skips mermaid, mmd alias, and front-matter blocks", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "codeBlock", attrs: { language: "mermaid" }, content: [{ type: "text", text: "a\nb\nc\nd\ne" }] },
        { type: "codeBlock", attrs: { language: "mmd" }, content: [{ type: "text", text: "a\nb\nc\nd\ne" }] },
        { type: "codeBlock", attrs: { language: FRONT_MATTER_LANGUAGE }, content: [{ type: "text", text: "a\nb\nc\nd\ne" }] },
      ],
    };
    expect(hasCollapsibleCodeBlock(doc, 0)).toBe(false);
  });
});
