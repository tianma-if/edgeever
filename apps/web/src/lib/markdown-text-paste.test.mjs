import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { createEdgeEverDocumentExtensions } from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { ensureTestWindowDom } from "./restore-test-global.mjs";
import {
  extractStandaloneBookmarkPasteUrl,
  isBlockMarkdownText,
  pasteBlockMarkdown,
  pasteExternalVideoEmbed,
  resolveMarkdownClipboardTablePaste,
  shouldPreferClipboardTableOverFiles,
} from "./markdown-text-paste.ts";

const createEditor = (content = { type: "doc", content: [{ type: "paragraph" }] }) => {
  ensureTestWindowDom();
  return new Editor({
    extensions: createEdgeEverDocumentExtensions({ mathematics: createEdgeEverMathematics() }),
    content,
  });
};

const clipboard = (entries) => ({
  types: Object.keys(entries),
  getData: (type) => entries[type] ?? "",
});

// The unmounted Tiptap view throws on fields it does not have, such as
// `input`, so tests pass the state, dispatch and Shift state ProseMirror keeps.
const viewOf = (editor, shiftKey = false, lastKeyCode = 86) => ({
  get state() { return editor.state; },
  dispatch: (transaction) => editor.view.dispatch(transaction),
  input: { shiftKey, lastKeyCode },
});
const paste = (editor, entries, shiftKey, lastKeyCode) =>
  pasteBlockMarkdown(viewOf(editor, shiftKey, lastKeyCode), clipboard(entries));

// Excerpt of the sample attached to issue #660.
const ISSUE_SAMPLE = `# 一级标题

## 2. 行内格式

普通文字中包含 **粗体**、*斜体*、~~删除线~~ 和 \`行内代码\`。

- 第一项
- 第二项，包含 **粗体**
  - 第二层第一项

1. 打开笔记。
2. 粘贴 Markdown 文本。

> 引用

\`\`\`js
const count = 1;
\`\`\`

| 列 A | 列 B |
| --- | --- |
| 1 | 2 |
`;

describe("block Markdown detection", () => {
  test("recognises headings, lists, quotes, fences, tables and rules across lines", () => {
    for (const text of [
      "# Title",
      "intro\n- item",
      "1. one\n2. two",
      "> quote\nmore",
      "```\ncode\n```",
      "| a | b |\n| --- | --- |",
      "above\n---\nbelow",
      "Name | Value\n--- | ---\na | b",
      "Name | Value\n:--- | ---:",
    ]) {
      expect(isBlockMarkdownText(text)).toBe(true);
    }
  });

  test("leaves ordinary text and single inline lines to the existing paste path", () => {
    for (const text of ["", "plain sentence", "first line\nsecond line", "**bold** only", "#hashtag\nnext", "- single item",
      "use a | b to pipe\nthen read the output", "A | B\nnot a delimiter"]) {
      expect(isBlockMarkdownText(text)).toBe(false);
    }
  });
});

describe("pasting plain-text Markdown in rich text", () => {
  test("pastes a callout as an editable block", () => {
    const editor = createEditor();
    try {
      expect(paste(editor, { "text/plain": ":::tip\n**keep me**\n:::" })).toBe(true);
      expect(editor.getJSON().content[0].type).toBe("callout");
      expect(editor.getText()).toContain("keep me");
    } finally {
      editor.destroy();
    }
  });

  test("renders the issue sample as structured content", () => {
    const editor = createEditor();
    expect(paste(editor, { "text/plain": ISSUE_SAMPLE })).toBe(true);
    const types = editor.getJSON().content.map((node) => node.type);
    expect(types[0]).toBe("heading");
    expect(types).toEqual(expect.arrayContaining(["heading", "bulletList", "orderedList", "blockquote", "codeBlock", "table"]));
    const paragraph = editor.getJSON().content.find((node) => node.type === "paragraph" && node.content);
    const marks = paragraph.content.flatMap((child) => child.marks?.map((mark) => mark.type) ?? []);
    expect(marks).toEqual(expect.arrayContaining(["bold", "italic", "strike", "code"]));
    expect(editor.getText()).not.toContain("## ");
    editor.destroy();
  });

  test("inserts at the cursor without replacing the surrounding note", () => {
    const editor = createEditor({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Before" }] },
      { type: "paragraph", content: [{ type: "text", text: "After" }] },
    ] });
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 7)));
    expect(paste(editor, { "text/plain": "## Pasted\n- item" })).toBe(true);
    const json = editor.getJSON().content;
    expect(json[0]).toEqual({ type: "paragraph", content: [{ type: "text", text: "Before" }] });
    expect(json.map((node) => node.type)).toEqual(["paragraph", "heading", "bulletList", "paragraph"]);
    expect(json.at(-1)).toEqual({ type: "paragraph", content: [{ type: "text", text: "After" }] });
    editor.destroy();
  });

  test("joins leading and trailing paragraphs with the text around the cursor", () => {
    const editor = createEditor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Ab" }] }] });
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)));
    expect(paste(editor, { "text/plain": "one\n- item\n\ntwo" })).toBe(true);
    expect(editor.getJSON().content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "Aone" }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "item" }] }] }] },
      { type: "paragraph", content: [{ type: "text", text: "twob" }] },
    ]);
    editor.destroy();
  });

  test("keeps rich HTML, code from VS Code and pastes inside code blocks on the default path", () => {
    const editor = createEditor();
    expect(paste(editor, { "text/plain": "# Title\n- item", "text/html": "<h1>Title</h1>" })).toBe(false);
    expect(paste(editor, {
      "text/plain": "/**\n * Adds numbers.\n */",
      "text/html": "<div>…</div>",
      "vscode-editor-data": JSON.stringify({ mode: "typescript" }),
    })).toBe(false);
    expect(paste(editor, { "text/plain": "plain\ntext" })).toBe(false);

    const code = createEditor({ type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "x" }] }] });
    code.view.dispatch(code.state.tr.setSelection(TextSelection.create(code.state.doc, 2)));
    expect(paste(code, { "text/plain": "# Title\n- item" })).toBe(false);
    editor.destroy();
    code.destroy();
  });

  test("converts Markdown copied from VS Code", () => {
    const editor = createEditor();
    expect(paste(editor, {
      "text/plain": "# Notes\n- one\n- two",
      "text/html": "<div style=\"font-family: Menlo\">…</div>",
      "vscode-editor-data": JSON.stringify({ mode: "markdown" }),
    })).toBe(true);
    expect(editor.getJSON().content.map((node) => node.type)).toEqual(["heading", "bulletList"]);
    editor.destroy();
  });

  test("keeps escaped Markdown literal instead of running paste rules again", () => {
    const editor = createEditor();
    expect(paste(editor, { "text/plain": "# Title\n\n\\*not italic\\*\n\n\\`not code\\`" })).toBe(true);
    const json = editor.getJSON().content;
    expect(json.map((node) => node.type)).toEqual(["heading", "paragraph", "paragraph"]);
    expect(json[1]).toEqual({ type: "paragraph", content: [{ type: "text", text: "*not italic*" }] });
    expect(json[2]).toEqual({ type: "paragraph", content: [{ type: "text", text: "`not code`" }] });
    editor.destroy();
  });

  test("leaves paste as plain text to the default path", () => {
    const editor = createEditor();
    expect(paste(editor, { "text/plain": "# title\n- item" }, true)).toBe(false);
    expect(paste(editor, {
      "text/plain": "# title\n- item",
      "text/html": "<div>…</div>",
      "vscode-editor-data": JSON.stringify({ mode: "markdown" }),
    }, true)).toBe(false);
    expect(paste(editor, { "text/plain": "# title\n- item" })).toBe(true);
    editor.destroy();
  });

  test("renders a table written without outer pipes", () => {
    const editor = createEditor();
    expect(paste(editor, { "text/plain": "Name | Value\n--- | ---\na | b" })).toBe(true);
    expect(editor.getJSON().content.map((node) => node.type)).toContain("table");
    editor.destroy();
  });

  test("converts Shift+Insert pastes for plain text and VS Code Markdown", () => {
    for (const entries of [
      { "text/plain": "# title\n- item" },
      {
        "text/plain": "# title\n- item",
        "text/html": "<div># title</div>",
        "vscode-editor-data": JSON.stringify({ mode: "markdown" }),
      },
    ]) {
      const editor = createEditor();
      try {
        expect(paste(editor, entries, true, 45)).toBe(true);
        expect(editor.getJSON().content.map((node) => node.type)).toEqual(["heading", "bulletList"]);
        expect(editor.getText()).not.toContain("# title");
      } finally {
        editor.destroy();
      }
    }
  });
});

describe("Excel / WPS spreadsheet clipboard table paste", () => {
  const pngFile = () => new File(["png"], "clipboard.png", { type: "image/png" });
  const pdfFile = () => new File(["pdf"], "sheet.pdf", { type: "application/pdf" });
  const excelHtml = [
    "<html><head><style>td{color:#000}</style></head><body>",
    "<table border=0 cellpadding=0 cellspacing=0><!--StartFragment-->",
    "<col width=72 span=2>",
    "<tr><td>项目</td><td align=right>数值</td></tr>",
    "<tr><td>第一行<br>补充</td><td align=right>42</td></tr>",
    "<!--EndFragment--></table></body></html>",
  ].join("");

  test("prefers Excel/WPS HTML table over attached PNG snapshot", () => {
    expect(shouldPreferClipboardTableOverFiles(clipboard({
      "text/html": excelHtml,
      "text/plain": "项目\t数值\n第一行\t42",
    }), [pngFile()])).toBe(true);

    expect(shouldPreferClipboardTableOverFiles(clipboard({
      "text/html": '<img src="https://example.com/pic.png" />',
    }), [pngFile()])).toBe(false);

    expect(shouldPreferClipboardTableOverFiles(clipboard({
      "text/html": '<table><tr><td><img src="https://example.com/pic.png" /></td></tr></table>',
    }), [pngFile()])).toBe(false);

    expect(shouldPreferClipboardTableOverFiles(clipboard({
      "text/html": excelHtml,
    }), [pngFile(), pdfFile()])).toBe(false);

    expect(shouldPreferClipboardTableOverFiles(clipboard({
      "text/html": excelHtml,
      "vscode-editor-data": JSON.stringify({ mode: "html" }),
    }), [pngFile()])).toBe(false);
  });

  test("converts multi-cell Excel/WPS HTML tables to Markdown or merged HTML tables for source mode", () => {
    expect(resolveMarkdownClipboardTablePaste(clipboard({
      "text/html": excelHtml,
      "text/plain": "项目\t数值\n第一行\t42",
    }), [pngFile()])).toEqual({
      kind: "markdown",
      markdown: [
        "| 项目        | 数值  |",
        "| --------- | ---: |",
        "| 第一行<br>补充 | 42  |",
      ].join("\n"),
    });

    const merged = resolveMarkdownClipboardTablePaste(clipboard({
      "text/html": '<table><tr><td colspan="2">汇总</td></tr><tr><td>A</td><td>B</td></tr></table>',
      "text/plain": "汇总\nA\tB",
    }), [pngFile()]);
    expect(merged?.kind).toBe("markdown");
    if (merged?.kind === "markdown") {
      expect(merged.markdown).toContain('<th colspan="2">汇总</th>');
      expect(merged.markdown).toContain("<td>A</td><td>B</td>");
    }

    expect(resolveMarkdownClipboardTablePaste(clipboard({
      "text/html": "<table><tr><td>单个单元格</td></tr></table>",
      "text/plain": "单个单元格",
    }), [pngFile()])).toEqual({ kind: "plain-text" });
  });
});

describe("external video URL paste embedding", () => {
  const pasteVideo = (editor, entries, shiftKey, lastKeyCode) =>
    pasteExternalVideoEmbed(viewOf(editor, shiftKey, lastKeyCode), clipboard(entries));

  test("converts standalone Bilibili, YouTube, and direct video URLs pasted into an empty paragraph", () => {
    for (const url of [
      "https://www.bilibili.com/video/BV1xx411c7xx?p=2",
      "https://b23.tv/abc1234",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://cdn.example.com/demo.mp4",
    ]) {
      const editor = createEditor();
      expect(pasteVideo(editor, { "text/plain": url })).toBe(true);
      expect(editor.getJSON().content[0]?.type).toBe("edgeeverVideoEmbed");
      expect(editor.getJSON().content[0]?.attrs?.url).toBe(url);
      editor.destroy();
    }
  });

  test("handles browser-copied anchor HTML for the same URL while keeping mid-sentence and Shift+V pastes plain", () => {
    const htmlEditor = createEditor();
    expect(pasteVideo(htmlEditor, {
      "text/plain": "https://youtu.be/dQw4w9WgXcQ",
      "text/html": '<meta charset="utf-8"><a href="https://youtu.be/dQw4w9WgXcQ">https://youtu.be/dQw4w9WgXcQ</a>',
    })).toBe(true);
    expect(htmlEditor.getJSON().content[0]?.type).toBe("edgeeverVideoEmbed");
    htmlEditor.destroy();

    const sentenceEditor = createEditor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "See " }] }] });
    expect(pasteVideo(sentenceEditor, { "text/plain": "https://youtu.be/dQw4w9WgXcQ" })).toBe(false);
    sentenceEditor.destroy();

    const shiftEditor = createEditor();
    expect(pasteVideo(shiftEditor, { "text/plain": "https://youtu.be/dQw4w9WgXcQ" }, true)).toBe(false);
    shiftEditor.destroy();
  });
});

describe("external bookmark URL paste detection", () => {
  test("detects standalone HTTP(S) URLs while skipping video URLs and inline prose", () => {
    const emptyEditor = createEditor();
    expect(extractStandaloneBookmarkPasteUrl(viewOf(emptyEditor), clipboard({ "text/plain": "https://example.com/post" })))
      .toBe("https://example.com/post");
    expect(extractStandaloneBookmarkPasteUrl(viewOf(emptyEditor), clipboard({ "text/plain": "https://youtu.be/dQw4w9WgXcQ" })))
      .toBeNull();
    expect(extractStandaloneBookmarkPasteUrl(viewOf(emptyEditor, true), clipboard({ "text/plain": "https://example.com/post" })))
      .toBeNull();
    emptyEditor.destroy();

    const sentenceEditor = createEditor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Read " }] }] });
    expect(extractStandaloneBookmarkPasteUrl(viewOf(sentenceEditor), clipboard({ "text/plain": "https://example.com/post" })))
      .toBeNull();
    sentenceEditor.destroy();
  });
});
