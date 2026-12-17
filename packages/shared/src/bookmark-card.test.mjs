import { describe, expect, test } from "bun:test";
import {
  BOOKMARK_CARD_MARKDOWN_MARKER,
  BOOKMARK_CARD_NODE_TYPE,
  bookmarkCardToMarkdown,
  docToMarkdown,
  docToText,
  markdownToDoc,
  normalizeBookmarkCardAttributes,
  parseExternalBookmarkUrl,
  prepareNativeEditorContent,
  resolveMemoContentDoc,
  restoreNativeEditorContent,
} from "./index.ts";

describe("bookmark card schema and helpers", () => {
  test("validates and normalizes external bookmark URLs and metadata", () => {
    expect(parseExternalBookmarkUrl("https://www.example.com/posts/hello")).toEqual({
      url: "https://www.example.com/posts/hello",
      hostname: "example.com",
    });
    expect(parseExternalBookmarkUrl("javascript:alert(1)")).toBeNull();
    expect(parseExternalBookmarkUrl("https://user:pass@example.com/")).toBeNull();

    expect(
      normalizeBookmarkCardAttributes({
        url: "https://docs.edgeever.org/guide",
        title: "  EdgeEver Guide  ",
        description: "  Notes & sync  ",
        faviconUrl: "https://docs.edgeever.org/favicon.ico",
        imageUrl: "javascript:alert(1)",
      }),
    ).toEqual({
      url: "https://docs.edgeever.org/guide",
      title: "EdgeEver Guide",
      description: "Notes & sync",
      faviconUrl: "https://docs.edgeever.org/favicon.ico",
      imageUrl: "",
    });
  });

  test("round-trips through Markdown and preserves rich metadata in contentJson", () => {
    const attrs = normalizeBookmarkCardAttributes({
      url: "https://edgeever.org/blog/release",
      title: "EdgeEver Release",
      description: "Offline-first notes",
      faviconUrl: "https://edgeever.org/favicon.ico",
      imageUrl: "https://edgeever.org/og.png",
    });
    const doc = {
      type: "doc",
      content: [{ type: BOOKMARK_CARD_NODE_TYPE, attrs }],
    };

    const markdown = docToMarkdown(doc);
    expect(markdown).toBe(`[EdgeEver Release](https://edgeever.org/blog/release "${BOOKMARK_CARD_MARKDOWN_MARKER}")`);
    expect(bookmarkCardToMarkdown(attrs)).toBe(markdown);

    const parsed = markdownToDoc(markdown);
    expect(parsed.content[0]?.type).toBe(BOOKMARK_CARD_NODE_TYPE);
    expect(parsed.content[0]?.attrs?.url).toBe("https://edgeever.org/blog/release");
    expect(parsed.content[0]?.attrs?.title).toBe("EdgeEver Release");

    // contentJson retains rich preview fields
    expect(resolveMemoContentDoc(doc, markdown)).toEqual(doc);
    expect(docToText(doc)).toContain("EdgeEver Release");
    expect(docToText(doc)).toContain("Offline-first notes");
  });

  test("stays native in mobile editor schemas without unsupported-content wrapping", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: BOOKMARK_CARD_NODE_TYPE,
          attrs: {
            url: "https://edgeever.org/",
            title: "EdgeEver",
            description: "Notes",
            faviconUrl: "",
            imageUrl: "",
          },
        },
      ],
    };

    expect(prepareNativeEditorContent(doc, "zh-CN")).toEqual(doc);
    expect(restoreNativeEditorContent(prepareNativeEditorContent(doc, "zh-CN"))).toEqual(doc);
  });
});
