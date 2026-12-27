import { describe, expect, test } from "bun:test";
import {
  UNSUPPORTED_BLOCK_NODE_TYPE,
  UNSUPPORTED_INLINE_NODE_TYPE,
  UNSUPPORTED_MARK_TYPE,
  prepareNativeEditorContent,
  restoreNativeEditorContent,
} from "./mobile-content-compatibility.ts";
import { docToMarkdown } from "./content.ts";

const futureDocument = {
  type: "doc",
  content: [
    {
      type: "edgeeverThemeBlock",
      attrs: { kind: "warning", futureOption: true },
      content: [{
        type: "paragraph",
        content: [{ type: "text", text: "保留主题块正文" }],
      }],
    },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "带格式文本",
          marks: [
            { type: "futureComment", attrs: { threadId: "thread-1" } },
            { type: "bold" },
          ],
        },
        {
          type: "futureMention",
          attrs: { userId: "user-1", label: "小明" },
        },
      ],
    },
  ],
};

describe("native editor unknown-content compatibility", () => {
  test("replaces unknown block, inline node, and mark with schema-safe placeholders", () => {
    const prepared = prepareNativeEditorContent(futureDocument, "zh-CN");

    expect(prepared.content[0]).toMatchObject({
      type: UNSUPPORTED_BLOCK_NODE_TYPE,
      attrs: {
        originalType: "edgeeverThemeBlock",
        displayLabel: "暂不支持的内容：edgeeverThemeBlock",
      },
    });
    expect(prepared.content[1]?.content?.[0]).toMatchObject({
      type: "text",
      marks: [
        { type: "bold" },
        { type: UNSUPPORTED_MARK_TYPE },
      ],
    });
    expect(prepared.content[1]?.content?.[1]).toMatchObject({
      type: UNSUPPORTED_INLINE_NODE_TYPE,
      attrs: { originalType: "futureMention" },
    });
  });

  test("restores the original JSON exactly before persistence", () => {
    expect(restoreNativeEditorContent(prepareNativeEditorContent(futureDocument)))
      .toEqual(futureDocument);
  });

  test("keeps image galleries native on Android and iOS", () => {
    const galleryDocument = {
      type: "doc",
      content: [{
        type: "edgeeverImageGallery",
        attrs: { layout: "auto" },
        content: [
          { type: "image", attrs: { src: "/one.png" } },
          { type: "image", attrs: { src: "/two.png" } },
        ],
      }],
    };

    expect(prepareNativeEditorContent(galleryDocument)).toEqual(galleryDocument);
    expect(restoreNativeEditorContent(prepareNativeEditorContent(galleryDocument)))
      .toEqual(galleryDocument);
  });

  test("keeps empty links visible and serializable in native editors", () => {
    const document = {
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{ type: "edgeeverEmptyExternalLink", attrs: { href: "https://example.com", title: null } }],
      }],
    };
    expect(prepareNativeEditorContent(document)).toEqual(document);
    expect(docToMarkdown(document)).toBe("[](https://example.com)");
  });

  test("lets native editors render text styles that Markdown leaves out", () => {
    const styledDocument = {
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{
          type: "text",
          text: "带样式文本",
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontSize: "1.25em", color: "#dc2626", backgroundColor: "#fee2e2" } },
          ],
        }],
      }],
    };

    expect(prepareNativeEditorContent(styledDocument)).toEqual(styledDocument);
    expect(restoreNativeEditorContent(prepareNativeEditorContent(styledDocument))).toEqual(styledDocument);
    expect(docToMarkdown(styledDocument)).toBe("**带样式文本**");
  });

  test("labels placeholders in the requested UI locale and defaults to English", () => {
    const labelFor = (locale) => prepareNativeEditorContent(futureDocument, locale).content[0]?.attrs?.displayLabel;
    expect(labelFor("en-US")).toBe("Unsupported content: edgeeverThemeBlock");
    expect(labelFor("ja")).toBe("未対応のコンテンツ: edgeeverThemeBlock");
    expect(labelFor("pl")).toBe("Nieobsługiwana zawartość: edgeeverThemeBlock");
    expect(labelFor("ru")).toBe("Неподдерживаемое содержимое: edgeeverThemeBlock");
    expect(labelFor(undefined)).toBe("Unsupported content: edgeeverThemeBlock");
  });

  test("keeps Markdown generation alive by projecting unknown content to text", () => {
    const markdown = docToMarkdown(futureDocument);
    expect(markdown).toContain("保留主题块正文");
    expect(markdown).toContain("带格式文本");
    expect(markdown).toContain("Unsupported content: futureMention");
  });
});
