import { describe, expect, test } from "bun:test";
import { getSchema } from "@tiptap/core";
import {
  docToMarkdown,
  markdownToDoc,
  MAX_CODE_BLOCK_TITLE_LENGTH,
  normalizeCodeBlockTitle,
  parseCodeBlockFenceInfo,
  formatCodeBlockFenceInfo,
  resolveMemoContentDoc,
} from "./index.ts";
import { createEdgeEverDocumentExtensions } from "./document-extensions.ts";
import { createEdgeEverMarkdownMathematics } from "./mathematics-markdown.ts";

describe("code block fence info", () => {
  test("parses language and quoted title while keeping the language intact", () => {
    expect(parseCodeBlockFenceInfo("python")).toEqual({ language: "python", title: null });
    expect(parseCodeBlockFenceInfo('python title="example.py"')).toEqual({
      language: "python",
      title: "example.py",
    });
    expect(parseCodeBlockFenceInfo('python title=\'example.py\'')).toEqual({
      language: "python",
      title: "example.py",
    });
    expect(parseCodeBlockFenceInfo('title="only a description"')).toEqual({
      language: null,
      title: "only a description",
    });
    expect(parseCodeBlockFenceInfo("python title=demo.py")).toEqual({
      language: "python",
      title: "demo.py",
    });
    expect(parseCodeBlockFenceInfo("python title=\"a &quot;b&quot; &amp; c\"")).toEqual({
      language: "python",
      title: 'a "b" & c',
    });
    expect(parseCodeBlockFenceInfo("js {1,3}")).toEqual({ language: "js", title: null });
    expect(parseCodeBlockFenceInfo("")).toEqual({ language: null, title: null });
    expect(parseCodeBlockFenceInfo(null)).toEqual({ language: null, title: null });
  });

  test("formats titles so quotes, entities, backslashes and backticks survive round trips", () => {
    const title = '示例 "A" & B \\ `code` </tag>';
    const info = formatCodeBlockFenceInfo("python", title);
    expect(info).toBe('python title="示例 &quot;A&quot; &amp; B &#92; &#96;code&#96; &lt;/tag&gt;"');
    expect(parseCodeBlockFenceInfo(info)).toEqual({ language: "python", title });
    expect(formatCodeBlockFenceInfo("python", "   ")).toBe("python");
    expect(formatCodeBlockFenceInfo("", "demo.py")).toBe('title="demo.py"');
    expect(formatCodeBlockFenceInfo('python title="old.py"', "new.py")).toBe(
      'python title="new.py"',
    );
    expect(formatCodeBlockFenceInfo('python title="old.py"', null)).toBe(
      'python title="old.py"',
    );
  });

  test("normalizes title whitespace and caps length without splitting surrogate pairs", () => {
    expect(normalizeCodeBlockTitle("  a\nb\tc  ")).toBe("a b c");
    expect(normalizeCodeBlockTitle("x".repeat(MAX_CODE_BLOCK_TITLE_LENGTH + 10)).length).toBe(
      MAX_CODE_BLOCK_TITLE_LENGTH,
    );
    expect(normalizeCodeBlockTitle("😀".repeat(100))).toBe("😀".repeat(100));
    const truncated = normalizeCodeBlockTitle(`${"a".repeat(MAX_CODE_BLOCK_TITLE_LENGTH - 1)}😀`);
    expect(truncated).toBe("a".repeat(MAX_CODE_BLOCK_TITLE_LENGTH - 1));
    expect(normalizeCodeBlockTitle(null)).toBe("");
  });
});

describe("legacy code block content compatibility", () => {
  test("splits a legacy language attribute containing fence options", () => {
    const legacy = {
      type: "doc",
      content: [{
        type: "codeBlock",
        attrs: { language: 'python title="旧描述.py"' },
        content: [{ type: "text", text: "print(1)" }],
      }],
    };
    const resolved = resolveMemoContentDoc(legacy, "");
    expect(resolved.content[0].attrs).toEqual({ language: "python", title: "旧描述.py" });
    expect(resolveMemoContentDoc(resolved, "")).toEqual(resolved);
    expect(docToMarkdown(legacy)).toContain('```python title="旧描述.py"');
  });

  test("prefers an explicit description attribute when upgrading legacy language info", () => {
    const legacy = {
      type: "doc",
      content: [{
        type: "codeBlock",
        attrs: { language: 'python title="旧描述.py"', title: "新描述.py" },
        content: [{ type: "text", text: "print(1)" }],
      }],
    };
    expect(resolveMemoContentDoc(legacy, "").content[0].attrs).toEqual({
      language: "python",
      title: "新描述.py",
    });
  });

  test("leaves ordinary code block attributes untouched", () => {
    const doc = {
      type: "doc",
      content: [{
        type: "codeBlock",
        attrs: { language: "typescript", title: "demo.ts" },
        content: [{ type: "text", text: "const x = 1;" }],
      }],
    };
    expect(resolveMemoContentDoc(doc, "")).toBe(doc);
  });
});

describe("code block Markdown round trip", () => {
  test("preserves language and custom description through the shared codec", () => {
    const cases = [
      ["```python\nprint(1)\n```", "python", null],
      ['```python title="example.py"\nprint(1)\n```', "python", "example.py"],
      ['```typescript title="组件 &quot;示例&quot;.tsx"\nconst x = 1;\n```', "typescript", '组件 "示例".tsx'],
      ['```title="仅描述"\nplain\n```', null, "仅描述"],
    ];
    for (const [markdown, language, title] of cases) {
      const doc = markdownToDoc(markdown);
      const block = doc.content[0];
      expect(block.type).toBe("codeBlock");
      expect(block.attrs?.language ?? null).toBe(language);
      expect(block.attrs?.title ?? null).toBe(title);
      expect(docToMarkdown(doc)).toBe(markdown);
    }
  });

  test("preserves descriptions on empty and tilde-fenced blocks", () => {
    const empty = markdownToDoc('```python title="demo.py"\n\n```');
    expect(empty.content[0].attrs).toEqual({ language: "python", title: "demo.py" });
    expect(docToMarkdown(empty)).toBe('```python title="demo.py"\n\n```');

    const tilde = markdownToDoc('~~~ts title="a\\b"\nconst x = 1;\n~~~');
    expect(tilde.content[0].attrs).toEqual({ language: "ts", title: "a\\b" });
    expect(docToMarkdown(tilde)).toBe('```ts title="a&#92;b"\nconst x = 1;\n```');
    expect(markdownToDoc(docToMarkdown(tilde)).content[0].attrs).toEqual(tilde.content[0].attrs);
  });
});

describe("shared code block schema", () => {
  test("registers the description attribute alongside language", () => {
    const schema = getSchema(createEdgeEverDocumentExtensions({
      mathematics: createEdgeEverMarkdownMathematics(),
    }));
    const node = schema.nodeFromJSON({
      type: "doc",
      content: [{
        type: "codeBlock",
        attrs: { language: "python", title: "example.py" },
        content: [{ type: "text", text: "print(1)" }],
      }],
    });
    expect(node.child(0).attrs.language).toBe("python");
    expect(node.child(0).attrs.title).toBe("example.py");
  });

  test("keeps legacy code blocks valid without a description", () => {
    const schema = getSchema(createEdgeEverDocumentExtensions({
      mathematics: createEdgeEverMarkdownMathematics(),
    }));
    const node = schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "codeBlock", attrs: { language: "plaintext" }, content: [{ type: "text", text: "x" }] }],
    });
    expect(node.child(0).attrs.title).toBeNull();
    expect(docToMarkdown(node.toJSON())).toBe("```plaintext\nx\n```");
  });
});
