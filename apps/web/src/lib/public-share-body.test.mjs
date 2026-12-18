import { describe, expect, test } from "bun:test";
import {
  createDefaultDiagramDocument,
  createHtmlDocument,
  createDefaultTableDocument,
  diagramFallbackMarkdown,
  markdownToDoc,
  serializeDiagramDocument,
  serializeHtmlDocument,
  serializeInfographicDocument,
  serializeTableDocument,
  tableFallbackMarkdown,
} from "@edgeever/shared";
import { FRONT_MATTER_LANGUAGE } from "@edgeever/shared";
import { hasCollapsibleCodeBlock, resolvePublicShareBody } from "./public-share-body";

const shareOf = (contentMarkdown, contentJson = markdownToDoc(contentMarkdown)) => ({
  title: "Shared",
  contentJson,
  contentMarkdown,
  tags: [],
  updatedAt: "2026-01-01T00:00:00.000Z",
  memoShareTokens: {},
});

describe("public share body", () => {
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

  test("shares HTML notes through the parsed document payload, never as rich text", () => {
    const html = "<!doctype html><html><body><h1>Shared page</h1><script>window.x = 1</script></body></html>";
    const body = resolvePublicShareBody(shareOf(serializeHtmlDocument(createHtmlDocument(html, 880))), "share-token");
    expect(body).toEqual({ type: "html", html, height: 880 });
    expect(JSON.stringify(body)).not.toContain("edgeever-html-v1");
  });

  test("falls back to readable text when an HTML envelope is invalid", () => {
    const markdown = "Readable *fallback*\n\n<!-- edgeever-html-v1:not-json -->";
    const body = resolvePublicShareBody(shareOf(markdown), "share-token");
    expect(body.type).toBe("rich-text");
    if (body.type === "rich-text") {
      const text = JSON.stringify(body.content);
      expect(text).toContain("Readable");
      expect(text).toContain("fallback");
      expect(text).not.toContain("edgeever-html-v1");
    }
  });

  test("ignores whitespace-variant HTML markers and strips unclosed HTML markers", () => {
    const canonical = serializeHtmlDocument(createHtmlDocument("<h1>Hidden</h1>", 720));
    const encoded = canonical.match(/<!-- edgeever-html-v1:([A-Za-z0-9_-]+) -->/)?.[1];
    const variant = `Ordinary note\n\n<!--edgeever-html-v1:${encoded}-->`;
    const variantBody = resolvePublicShareBody(shareOf(variant), "share-token");
    expect(variantBody.type).toBe("rich-text");

    const unclosed = `Readable prefix\n\n<!-- edgeever-html-v1:${encoded}`;
    const unclosedBody = resolvePublicShareBody(shareOf(unclosed), "share-token");
    expect(unclosedBody.type).toBe("rich-text");
    if (unclosedBody.type === "rich-text") {
      const text = JSON.stringify(unclosedBody.content);
      expect(text).toContain("Readable prefix");
      expect(text).not.toContain("edgeever-html-v1");
    }
  });

  test("never shares malformed schema versions or heights as HTML and preserves valid source verbatim", () => {
    const marker = (payload) => "<!-- edgeever-html-v1:" + Buffer.from(JSON.stringify(payload), "utf8").toString("base64url") + " -->";
    const fallbackDoc = markdownToDoc("Readable *fallback*");
    for (const payload of [
      { schemaVersion: 2, html: "<h1>hidden</h1>", height: 720 },
      { schemaVersion: 1, html: "<h1>hidden</h1>", height: 2401 },
      { schemaVersion: 1, html: "", height: 720 },
    ]) {
      const markdown = "Readable *fallback*\n\n" + marker(payload);
      const body = resolvePublicShareBody(shareOf(markdown, fallbackDoc), "share-token");
      expect(body.type).toBe("rich-text");
      const text = JSON.stringify(body);
      expect(text).toContain("Readable");
      expect(text).not.toContain("edgeever-html-v1");
      expect(text).not.toContain("hidden");
    }
    const html = "<!DOCTYPE html><html><body><p>quote ' and close --></p><script>window.x = 1</script></body></html>";
    const body = resolvePublicShareBody(shareOf(serializeHtmlDocument(createHtmlDocument(html, 960))), "share-token");
    expect(body).toEqual({ type: "html", html, height: 960 });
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
