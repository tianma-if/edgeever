import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { FRONT_MATTER_LANGUAGE } from "@edgeever/shared";
import {
  CODE_BLOCK_LANGUAGE_ALIASES,
  CODE_BLOCK_LANGUAGES,
  codeBlockLowlight,
  deleteBlankLineBetweenCodeBlocks,
  deleteCodeBlockAt,
  EdgeEverCodeBlock,
  getCodeBlockLanguageLabel,
  getCodeBlockLanguageValue,
  getNotebookSiteCodeBlockKind,
  getPreferredCodeBlockLanguage,
  insertBlankLineBetweenCodeBlocks,
  insertCodeBlockIndentedNewline,
  rememberCodeBlockLanguage,
  searchCodeBlockLanguages,
  selectCurrentCodeBlockContent,
  shouldUpdateCodeBlockLanguage,
  syncNoteCodeBlockLanguages,
} from "./code-block.ts";
import { resetRememberedCodeBlockLanguage } from "./code-block-language-memory.ts";

const createEditor = (source = "flowchart TD\n  A --> B") => new Editor({
  extensions: [
    StarterKit.configure({ codeBlock: false }),
    EdgeEverCodeBlock.configure({ lowlight: codeBlockLowlight }),
  ],
  content: {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "before" }] },
      {
        type: "codeBlock",
        attrs: { language: "mermaid" },
        content: source ? [{ type: "text", text: source }] : [],
      },
      { type: "paragraph", content: [{ type: "text", text: "after" }] },
    ],
  },
});

const copyAtCaret = (editor, position, isCollapsed = true) => {
  const { beforecopy, copy } = editor.extensionManager.plugins
    .find((plugin) => plugin.props.handleDOMEvents?.beforecopy).props.handleDOMEvents;
  const view = {
    state: editor.state,
    editable: true,
    hasFocus: () => true,
    dom: {
      contains: () => true,
      ownerDocument: { getSelection: () => ({ anchorNode: {}, anchorOffset: 0, isCollapsed }) },
    },
    posAtDOM: () => position,
  };
  const clipboard = new Map();
  const event = {
    clipboardData: { setData: (type, value) => clipboard.set(type, value) },
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
  };

  expect(beforecopy(view, event)).toBe(event.defaultPrevented);
  const enabled = event.defaultPrevented;
  event.defaultPrevented = false;
  expect(copy(view, event)).toBe(enabled);
  expect(event.defaultPrevented).toBe(enabled);
  return clipboard.get("text/plain");
};

describe("copy current code line", () => {
  test.each([
    [0, "first"],
    [5, "first"],
    [7, "\t indented  "],
    [20, undefined],
    [25, "last"],
  ])("returns the source line at offset %i, preserving whitespace", (offset, expected) => {
    const editor = createEditor("first\r\n\t indented  \n\nlast");
    const { from } = getCodeBlockRange(editor);
    // The DOM caret can move before the editor state observes the selection change.
    editor.commands.setTextSelection(2);

    expect(copyAtCaret(editor, from + offset)).toBe(expected);
    expect(editor.state.selection.from).toBe(2);
    editor.destroy();
  });

  test("defers to normal copy for a selection or a cursor outside the code block", () => {
    const editor = createEditor();
    const { from } = getCodeBlockRange(editor);
    editor.commands.setTextSelection({ from, to: from + 3 });
    expect(copyAtCaret(editor, from, false)).toBeUndefined();

    editor.commands.setTextSelection(2);
    expect(copyAtCaret(editor, 2)).toBeUndefined();
    editor.destroy();
  });
});

const getCodeBlockRange = (editor) => {
  let range = null;
  editor.state.doc.descendants((node, pos) => {
    if (!range && node.type.name === "codeBlock") {
      range = { from: pos + 1, to: pos + 1 + node.content.size };
    }
  });
  return range;
};

describe("code block selection", () => {
  test("selects only the current code block on the first Mod-a", () => {
    const editor = createEditor();
    const range = getCodeBlockRange(editor);
    editor.commands.setTextSelection(range.from + 2);

    expect(selectCurrentCodeBlockContent(editor)).toBe(true);
    expect({
      from: editor.state.selection.from,
      to: editor.state.selection.to,
    }).toEqual(range);
    editor.destroy();
  });

  test("allows the editor-wide Mod-a after the code block is fully selected", () => {
    const editor = createEditor();
    const range = getCodeBlockRange(editor);
    editor.commands.setTextSelection(range);

    expect(selectCurrentCodeBlockContent(editor)).toBe(false);
    editor.destroy();
  });

  test("leaves Mod-a unchanged outside code blocks", () => {
    const editor = createEditor();
    editor.commands.setTextSelection(2);

    expect(selectCurrentCodeBlockContent(editor)).toBe(false);
    editor.destroy();
  });
});

const getCodeBlockLanguages = (editor) => {
  const languages = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "codeBlock") {
      languages.push(node.attrs.language);
    }
  });
  return languages;
};

const createMultiCodeBlockEditor = (blocks) => {
  const editor = new Editor({
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      EdgeEverCodeBlock.configure({ lowlight: codeBlockLowlight }),
    ],
    content: {
      type: "doc",
      content: blocks.map(({ language, title, text = "code" }) => ({
        type: "codeBlock",
        attrs: {
          ...(language === undefined ? {} : { language }),
          ...(title === undefined ? {} : { title }),
        },
        content: text ? [{ type: "text", text }] : [],
      })),
    },
  });
  editor.view.updateState(EditorState.create({
    schema: editor.schema,
    doc: editor.state.doc,
    plugins: editor.extensionManager.plugins,
  }));
  return editor;
};

describe("getCodeBlockLanguageValue", () => {
  test.each([
    ["plaintext", "plaintext"],
    ["typescript", "typescript"],
    ["  TypeScript  ", "typescript"],
    ["JAVASCRIPT", "javascript"],
    ["js", "javascript"],
    ["ts", "typescript"],
    ["py", "python"],
    ["sh", "bash"],
    ["zsh", "bash"],
    ["yml", "yaml"],
    ["cs", "csharp"],
    ["c++", "cpp"],
    ["md", "markdown"],
    ["mmd", "mermaid"],
    ["toml", "ini"],
    ["docker", "dockerfile"],
    ["ps1", "powershell"],
    ["objc", "objectivec"],
    ["  PY3 ", "python"],
    ["unknown-lang", "plaintext"],
    ["", "plaintext"],
    ["   ", "plaintext"],
    [null, "plaintext"],
    [undefined, "plaintext"],
  ])("normalizes %p to %p", (input, expected) => {
    expect(getCodeBlockLanguageValue(input)).toBe(expected);
  });
  test("keeps front matter dispatch before language normalization", () => {
    expect(getNotebookSiteCodeBlockKind(FRONT_MATTER_LANGUAGE)).toBe("frontMatter");
    expect(getNotebookSiteCodeBlockKind("mermaid")).toBe("mermaid");
    expect(getNotebookSiteCodeBlockKind("mmd")).toBe("mermaid");
    expect(getNotebookSiteCodeBlockKind("python")).toBe("code");
    expect(getNotebookSiteCodeBlockKind(null)).toBe("code");
  });
});

describe("code block language memory", () => {
  test("falls back to plaintext, remembers canonical languages, and resets", () => {
    resetRememberedCodeBlockLanguage();
    expect(getPreferredCodeBlockLanguage()).toBe("plaintext");

    rememberCodeBlockLanguage("py");
    expect(getPreferredCodeBlockLanguage()).toBe("python");

    rememberCodeBlockLanguage("unknown-lang");
    expect(getPreferredCodeBlockLanguage()).toBe("plaintext");

    rememberCodeBlockLanguage("ts");
    expect(getPreferredCodeBlockLanguage()).toBe("typescript");

    resetRememberedCodeBlockLanguage();
    expect(getPreferredCodeBlockLanguage()).toBe("plaintext");
  });
});

describe("searchCodeBlockLanguages", () => {
  test("returns the original catalog for an empty query without copying it", () => {
    expect(searchCodeBlockLanguages("")).toBe(CODE_BLOCK_LANGUAGES);
    expect(searchCodeBlockLanguages("   ")).toBe(CODE_BLOCK_LANGUAGES);
  });

  test("fuzzy matches labels, values, aliases, and the localized plain text label", () => {
    expect(searchCodeBlockLanguages("pyt")[0]?.value).toBe("python");
    expect(searchCodeBlockLanguages("ts")[0]?.value).toBe("typescript");
    expect(searchCodeBlockLanguages("c++")[0]?.value).toBe("cpp");
    expect(searchCodeBlockLanguages("shell")[0]?.value).toBe("bash");
    expect(searchCodeBlockLanguages("obj c")[0]?.value).toBe("objectivec");
    expect(searchCodeBlockLanguages("纯文本", "纯文本")[0]?.value).toBe("plaintext");
    expect(searchCodeBlockLanguages("zzzz")).toEqual([]);
  });

  test("ranks exact and prefix matches ahead of loose subsequence matches", () => {
    expect(searchCodeBlockLanguages("c")[0]?.value).toBe("c");
    expect(searchCodeBlockLanguages("java").map((option) => option.value)).toContain("javascript");
    expect(searchCodeBlockLanguages("java")[0]?.value).toBe("java");
    expect(searchCodeBlockLanguages("java")[1]?.value).toBe("javascript");
    expect(searchCodeBlockLanguages("json")[0]?.value).toBe("json");
  });
});

describe("code block language catalog", () => {
  test.each([
    "plaintext",
    "bash",
    "c",
    "cpp",
    "csharp",
    "css",
    "dart",
    "dockerfile",
    "elixir",
    "erlang",
    "go",
    "graphql",
    "haskell",
    "html",
    "ini",
    "java",
    "javascript",
    "json",
    "kotlin",
    "lua",
    "makefile",
    "markdown",
    "matlab",
    "mermaid",
    "nginx",
    "objectivec",
    "perl",
    "php",
    "powershell",
    "python",
    "r",
    "ruby",
    "rust",
    "scala",
    "scss",
    "sql",
    "swift",
    "typescript",
    "vbnet",
    "xml",
    "yaml",
  ])("supports mainstream language %s", (language) => {
    expect(CODE_BLOCK_LANGUAGES.some((option) => option.value === language)).toBe(true);
    if (language !== "mermaid") {
      expect(codeBlockLowlight.registered(language)).toBe(true);
    }
  });

  test("provides display labels and localizes plain text", () => {
    expect(getCodeBlockLanguageLabel("typescript")).toBe("TypeScript");
    expect(getCodeBlockLanguageLabel("js")).toBe("JavaScript");
    expect(getCodeBlockLanguageLabel("plaintext", "纯文本")).toBe("纯文本");
    expect(getCodeBlockLanguageLabel("txt", "纯文本")).toBe("纯文本");
    expect(getCodeBlockLanguageLabel("unknown", "纯文本")).toBe("unknown");
    expect(getCodeBlockLanguageLabel("  ", "纯文本")).toBe("纯文本");
  });

  test("allows clearing an unrecognized raw language to plain text", () => {
    expect(shouldUpdateCodeBlockLanguage("unknown-lang", "plaintext")).toBe(true);
    expect(shouldUpdateCodeBlockLanguage("text", "plaintext")).toBe(true);
    expect(shouldUpdateCodeBlockLanguage("plaintext", "plaintext")).toBe(false);
    expect(shouldUpdateCodeBlockLanguage("", "plaintext")).toBe(false);
    expect(shouldUpdateCodeBlockLanguage(null, "plaintext")).toBe(false);
    expect(shouldUpdateCodeBlockLanguage("javascript", "java")).toBe(true);
    expect(shouldUpdateCodeBlockLanguage("javascript", "javascript")).toBe(false);
    expect(shouldUpdateCodeBlockLanguage("js", "javascript")).toBe(false);
  });

  test("registers every catalog language and resolves every alias", () => {
    for (const option of CODE_BLOCK_LANGUAGES) {
      expect(getCodeBlockLanguageValue(option.value)).toBe(option.value);
      if (option.value !== "mermaid") {
        expect(codeBlockLowlight.registered(option.value)).toBe(true);
      }
    }
    for (const [alias, target] of Object.entries(CODE_BLOCK_LANGUAGE_ALIASES)) {
      expect(CODE_BLOCK_LANGUAGES.some((option) => option.value === target)).toBe(true);
      expect(getCodeBlockLanguageValue(alias)).toBe(target);
    }
  });

  test("updates language and description attributes independently", () => {
    const editor = createMultiCodeBlockEditor([{ language: "plaintext", title: "示例.py", text: "void main() {}" }]);
    const range = getCodeBlockRange(editor);
    editor.commands.setTextSelection(range.from);

    expect(editor.commands.updateAttributes("codeBlock", { language: "dart" })).toBe(true);
    expect(editor.state.doc.firstChild.attrs).toMatchObject({ language: "dart", title: "示例.py" });
    expect(editor.commands.updateAttributes("codeBlock", { title: "示例.dart" })).toBe(true);
    expect(editor.state.doc.firstChild.attrs).toMatchObject({ language: "dart", title: "示例.dart" });
    expect(editor.commands.updateAttributes("codeBlock", { title: null })).toBe(true);
    expect(editor.state.doc.firstChild.attrs.title).toBeNull();
    editor.destroy();
  });

  test("keeps descriptions when syncing code block languages", () => {
    const editor = createMultiCodeBlockEditor([
      { language: "plaintext", title: "示例.js", text: "const x = 1;" },
      { language: "python", title: "script.py", text: "print(1)" },
    ]);

    expect(syncNoteCodeBlockLanguages(editor, "typescript", "all")).toBe(2);
    expect(editor.state.doc.child(0).attrs).toMatchObject({ language: "typescript", title: "示例.js" });
    expect(editor.state.doc.child(1).attrs).toMatchObject({ language: "typescript", title: "script.py" });
    editor.destroy();
  });
});

describe("syncNoteCodeBlockLanguages", () => {
  test("scope='all' updates all non-frontmatter code blocks in one transaction and undoes in one step", () => {
    const editor = createMultiCodeBlockEditor([
      { language: FRONT_MATTER_LANGUAGE, text: "title: Note" },
      { language: null, text: "plain" },
      { language: "javascript", text: "const a = 1;" },
      { language: "python", text: "a = 1" },
    ]);

    const updated = syncNoteCodeBlockLanguages(editor, "ts", "all");
    expect(updated).toBe(3);
    expect(getCodeBlockLanguages(editor)).toEqual([
      FRONT_MATTER_LANGUAGE,
      "typescript",
      "typescript",
      "typescript",
    ]);

    expect(editor.commands.undo()).toBe(true);
    expect(getCodeBlockLanguages(editor)).toEqual([
      FRONT_MATTER_LANGUAGE,
      null,
      "javascript",
      "python",
    ]);
    editor.destroy();
  });

  test("scope='plaintext' updates only unset/plaintext code blocks and leaves explicitly typed blocks untouched", () => {
    const editor = createMultiCodeBlockEditor([
      { language: FRONT_MATTER_LANGUAGE, text: "title: Note" },
      { language: null, text: "unset" },
      { language: "plaintext", text: "plain" },
      { language: "text", text: "alias plain" },
      { language: "python", text: "print(1)" },
    ]);

    const updated = syncNoteCodeBlockLanguages(editor, "rust", "plaintext");
    expect(updated).toBe(3);
    expect(getCodeBlockLanguages(editor)).toEqual([
      FRONT_MATTER_LANGUAGE,
      "rust",
      "rust",
      "rust",
      "python",
    ]);
    editor.destroy();
  });

  test("returns 0 when all matching blocks already have the target language", () => {
    const editor = createMultiCodeBlockEditor([
      { language: FRONT_MATTER_LANGUAGE, text: "title: Note" },
      { language: "typescript", text: "const x = 1;" },
      { language: "typescript", text: "const y = 2;" },
    ]);

    expect(syncNoteCodeBlockLanguages(editor, "ts", "all")).toBe(0);
    expect(syncNoteCodeBlockLanguages(editor, "go", "plaintext")).toBe(0);
    expect(editor.can().undo()).toBe(false);
    expect(getCodeBlockLanguages(editor)).toEqual([
      FRONT_MATTER_LANGUAGE,
      "typescript",
      "typescript",
    ]);
    editor.destroy();
  });
});

const getCodeBlockText = (editor) => {
  let text = null;
  editor.state.doc.descendants((node) => {
    if (text === null && node.type.name === "codeBlock") {
      text = node.textContent;
    }
  });
  return text;
};

const pressKey = (editor, key, modifiers = {}) => {
  const view = {
    composing: false,
    editable: editor.isEditable,
    state: editor.state,
    dispatch: (transaction) => editor.view.dispatch(transaction),
  };
  const event = {
    key,
    code: key,
    ctrlKey: Boolean(modifiers.ctrlKey),
    metaKey: Boolean(modifiers.metaKey),
    shiftKey: Boolean(modifiers.shiftKey),
    altKey: Boolean(modifiers.altKey),
    isComposing: false,
    keyCode: key === "Enter" ? 13 : 0,
    preventDefault() {},
  };
  for (const plugin of editor.extensionManager.plugins) {
    if (plugin.props?.handleKeyDown?.call(plugin, view, event)) {
      return true;
    }
  }
  return false;
};

describe("code block Enter auto-indentation", () => {
  test("continues leading spaces and tabs at line end and places cursor after indent", () => {
    const editor = createMultiCodeBlockEditor([{ language: "typescript", text: "  \tconst x = 1;" }]);
    const { to } = getCodeBlockRange(editor);
    editor.commands.setTextSelection(to);

    expect(pressKey(editor, "Enter")).toBe(true);
    expect(getCodeBlockText(editor)).toBe("  \tconst x = 1;\n  \t");
    expect(editor.state.selection.from).toBe(to + 4);

    expect(editor.view.dispatch(editor.state.tr.insertText("const y = 2;"))).toBeUndefined();
    expect(getCodeBlockText(editor)).toBe("  \tconst x = 1;\n  \tconst y = 2;");
    editor.destroy();
  });

  test("reads only leading whitespace before cursor when splitting mid-line or mid-indent", () => {
    const editor = createMultiCodeBlockEditor([{ language: "python", text: "    return value" }]);
    const { from } = getCodeBlockRange(editor);

    // Mid-line after code text: inherits full 4-space indent
    editor.commands.setTextSelection(from + "    return ".length);
    expect(pressKey(editor, "Enter")).toBe(true);
    expect(getCodeBlockText(editor)).toBe("    return \n    value");
    expect(editor.state.selection.from).toBe(from + "    return \n    ".length);

    // Mid-indent (2 spaces before cursor, 2 spaces after cursor): inherits only 2 spaces
    const editor2 = createMultiCodeBlockEditor([{ language: "python", text: "    return value" }]);
    const range2 = getCodeBlockRange(editor2);
    editor2.commands.setTextSelection(range2.from + 2);
    expect(pressKey(editor2, "Enter")).toBe(true);
    expect(getCodeBlockText(editor2)).toBe("  \n    return value");
    expect(editor2.state.selection.from).toBe(range2.from + 5);

    editor.destroy();
    editor2.destroy();
  });

  test("replaces an active selection within the code block and preserves undo/redo", () => {
    const editor = createMultiCodeBlockEditor([{ language: "javascript", text: "  let alpha = beta;" }]);
    const { from } = getCodeBlockRange(editor);
    editor.commands.setTextSelection({
      from: from + "  let ".length,
      to: from + "  let alpha".length,
    });

    expect(pressKey(editor, "Enter")).toBe(true);
    expect(getCodeBlockText(editor)).toBe("  let \n   = beta;");
    expect(editor.state.selection.from).toBe(from + "  let \n  ".length);

    expect(editor.commands.undo()).toBe(true);
    expect(getCodeBlockText(editor)).toBe("  let alpha = beta;");

    expect(editor.commands.redo()).toBe(true);
    expect(getCodeBlockText(editor)).toBe("  let \n   = beta;");
    editor.destroy();
  });

  test("preserves normal newline when line has no indent and preserves exitOnTripleEnter / Mod-Enter", () => {
    const editor = createMultiCodeBlockEditor([{ language: "plaintext", text: "plain\n\n" }]);
    const { to } = getCodeBlockRange(editor);
    editor.commands.setTextSelection(to);

    // Triple Enter at end of code block still exits to a paragraph
    expect(pressKey(editor, "Enter")).toBe(true);
    expect(getCodeBlockText(editor)).toBe("plain");
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
    editor.destroy();

    const editor2 = createMultiCodeBlockEditor([{ language: "plaintext", text: "  indented" }]);
    const range2 = getCodeBlockRange(editor2);
    editor2.commands.setTextSelection(range2.to);
    expect(pressKey(editor2, "Enter", { metaKey: true }) || pressKey(editor2, "Enter", { ctrlKey: true })).toBe(true);
    expect(editor2.state.selection.$from.parent.type.name).toBe("paragraph");
    editor2.destroy();
  });

  test("ignores lines without leading whitespace, front-matter blocks, outside-code selections, and read-only editors", () => {
    const editor = createMultiCodeBlockEditor([
      { language: FRONT_MATTER_LANGUAGE, text: "  title: Note" },
      { language: "typescript", text: "const a = 1;" },
    ]);
    const fmRange = getCodeBlockRange(editor);
    editor.commands.setTextSelection(fmRange.to);
    expect(insertCodeBlockIndentedNewline(editor)).toBe(false);

    // Second code block has no leading indentation
    let secondFrom = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "codeBlock" && node.attrs.language === "typescript") {
        secondFrom = pos + 1 + node.content.size;
      }
    });
    editor.commands.setTextSelection(secondFrom);
    expect(insertCodeBlockIndentedNewline(editor)).toBe(false);
    expect(pressKey(editor, "Enter")).toBe(true);
    expect(editor.state.doc.child(1).textContent).toBe("const a = 1;\n");

    editor.setEditable(false);
    editor.commands.setTextSelection(secondFrom);
    expect(insertCodeBlockIndentedNewline(editor)).toBe(false);
    editor.destroy();

    const outsideEditor = createEditor("  indented");
    outsideEditor.commands.setTextSelection(2);
    expect(insertCodeBlockIndentedNewline(outsideEditor)).toBe(false);
    outsideEditor.destroy();
  });
});

describe("insertBlankLineBetweenCodeBlocks", () => {
  const codeBlockNode = (language, title, text) => ({
    type: "codeBlock",
    attrs: { language, title },
    content: text ? [{ type: "text", text }] : [],
  });
  const createGapEditor = (content) => {
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ codeBlock: false, trailingNode: false }),
        EdgeEverCodeBlock.configure({ lowlight: codeBlockLowlight }),
      ],
      content,
    });
    editor.view.updateState(EditorState.create({
      schema: editor.schema,
      doc: editor.state.doc,
      plugins: editor.extensionManager.plugins,
    }));
    return editor;
  };
  const nodeTypes = (editor) => Array.from(
    { length: editor.state.doc.childCount },
    (_, index) => editor.state.doc.child(index).type.name,
  );

  test("inserts only an empty paragraph between two adjacent code blocks and undoes in one step", () => {
    const editor = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode("xml", "first.xml", "  <root>\n    <item />\n  </root>"),
        codeBlockNode("java", "second.java", "\tif (ready) {\n\t\treturn 1;\n\t}"),
      ],
    });
    const firstBefore = editor.state.doc.child(0).toJSON();
    const secondBefore = editor.state.doc.child(1).toJSON();
    const docBefore = editor.state.doc.toJSON();
    const boundary = editor.state.doc.child(0).nodeSize;

    expect(insertBlankLineBetweenCodeBlocks(editor, 0)).toBe(true);
    expect(editor.state.doc.childCount).toBe(3);
    expect(editor.state.doc.child(0).toJSON()).toEqual(firstBefore);
    expect(editor.state.doc.child(1).type.name).toBe("paragraph");
    expect(editor.state.doc.child(1).content.size).toBe(0);
    expect(editor.state.doc.child(2).toJSON()).toEqual(secondBefore);
    expect(editor.state.selection.from).toBe(boundary + 1);
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");

    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.toJSON()).toEqual(docBefore);
    editor.destroy();
  });

  test("inserts at the requested boundary among more than two adjacent code blocks", () => {
    const editor = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode("xml", null, "first"),
        codeBlockNode("java", null, "  second"),
        codeBlockNode("typescript", null, "third"),
      ],
    });

    const secondPosition = editor.state.doc.child(0).nodeSize;
    expect(insertBlankLineBetweenCodeBlocks(editor, secondPosition)).toBe(true);
    expect(nodeTypes(editor)).toEqual(["codeBlock", "codeBlock", "paragraph", "codeBlock"]);

    expect(insertBlankLineBetweenCodeBlocks(editor, 0)).toBe(true);
    expect(nodeTypes(editor)).toEqual(["codeBlock", "paragraph", "codeBlock", "paragraph", "codeBlock"]);
    expect([0, 2, 4].map((index) => {
      const node = editor.state.doc.child(index);
      return [node.attrs.language, node.textContent];
    })).toEqual([
      ["xml", "first"],
      ["java", "  second"],
      ["typescript", "third"],
    ]);
    editor.destroy();
  });

  test("inserts between adjacent code blocks inside a nested container", () => {
    const editor = createGapEditor({
      type: "doc",
      content: [{
        type: "blockquote",
        content: [
          codeBlockNode("python", null, "print(1)"),
          codeBlockNode("python", null, "print(2)"),
        ],
      }],
    });

    expect(insertBlankLineBetweenCodeBlocks(editor, 1)).toBe(true);
    const quote = editor.state.doc.child(0);
    expect(quote.type.name).toBe("blockquote");
    expect(quote.childCount).toBe(3);
    expect(quote.child(0).textContent).toBe("print(1)");
    expect(quote.child(1).type.name).toBe("paragraph");
    expect(quote.child(1).content.size).toBe(0);
    expect(quote.child(2).textContent).toBe("print(2)");
    editor.destroy();
  });

  test("refuses invalid, non-adjacent, front matter, and read-only targets without changing the document", () => {
    const nonAdjacent = createGapEditor({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "lead" }] },
        codeBlockNode("xml", null, "first"),
        { type: "paragraph", content: [{ type: "text", text: "gap" }] },
        codeBlockNode("java", null, "second"),
      ],
    });
    const firstPosition = nonAdjacent.state.doc.child(0).nodeSize;
    const secondPosition = firstPosition + nonAdjacent.state.doc.child(1).nodeSize + nonAdjacent.state.doc.child(2).nodeSize;
    const before = nonAdjacent.state.doc.toJSON();
    for (const position of [-1, 0, 1.5, 999, Number.NaN, firstPosition, secondPosition]) {
      expect(insertBlankLineBetweenCodeBlocks(nonAdjacent, position)).toBe(false);
    }
    expect(nonAdjacent.state.doc.toJSON()).toEqual(before);

    const frontMatter = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode(FRONT_MATTER_LANGUAGE, null, "title: Note"),
        codeBlockNode("xml", null, "first"),
        codeBlockNode("java", null, "second"),
      ],
    });
    const frontMatterDoc = frontMatter.state.doc.toJSON();
    expect(insertBlankLineBetweenCodeBlocks(frontMatter, 0)).toBe(false);
    expect(frontMatter.state.doc.toJSON()).toEqual(frontMatterDoc);
    expect(insertBlankLineBetweenCodeBlocks(frontMatter, frontMatter.state.doc.child(0).nodeSize)).toBe(true);
    expect(nodeTypes(frontMatter)).toEqual(["codeBlock", "codeBlock", "paragraph", "codeBlock"]);

    const readOnly = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode("xml", null, "first"),
        codeBlockNode("java", null, "second"),
      ],
    });
    readOnly.setEditable(false);
    expect(insertBlankLineBetweenCodeBlocks(readOnly, 0)).toBe(false);
    expect(readOnly.state.doc.childCount).toBe(2);
    nonAdjacent.destroy();
    frontMatter.destroy();
    readOnly.destroy();
  });

  test("removes only the empty paragraph between code blocks when the previous block is empty", () => {
    const editor = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode("xml", "empty.xml", ""),
        { type: "paragraph" },
        codeBlockNode("java", "second.java", "\treturn 1;"),
      ],
    });
    const docBefore = editor.state.doc.toJSON();
    const paragraphPosition = editor.state.doc.child(0).nodeSize + 1;
    editor.commands.setTextSelection(paragraphPosition);

    expect(deleteBlankLineBetweenCodeBlocks(editor)).toBe(true);
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(0).type.name).toBe("codeBlock");
    expect(editor.state.doc.child(0).attrs).toMatchObject({ language: "xml", title: "empty.xml" });
    expect(editor.state.doc.child(0).content.size).toBe(0);
    expect(editor.state.doc.child(1).type.name).toBe("codeBlock");
    expect(editor.state.doc.child(1).attrs).toMatchObject({ language: "java", title: "second.java" });
    expect(editor.state.doc.child(1).textContent).toBe("\treturn 1;");
    expect(editor.state.selection.from).toBe(1);
    expect(editor.state.selection.$from.parent.type.name).toBe("codeBlock");

    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.toJSON()).toEqual(docBefore);
    editor.destroy();
  });

  test("handles Backspace in an inserted blank line without clearing the previous empty code block", () => {
    const editor = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode("xml", null, ""),
        { type: "paragraph" },
        codeBlockNode("java", null, "second"),
      ],
    });
    const paragraphPosition = editor.state.doc.child(0).nodeSize + 1;
    editor.commands.setTextSelection(paragraphPosition);

    expect(pressKey(editor, "Backspace")).toBe(true);
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(0).type.name).toBe("codeBlock");
    expect(editor.state.doc.child(0).textContent).toBe("");
    expect(editor.state.doc.child(1).textContent).toBe("second");
    editor.destroy();
  });

  test("only removes an empty paragraph directly between two non-frontmatter code blocks", () => {
    const withText = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode("xml", null, ""),
        { type: "paragraph", content: [{ type: "text", text: "note" }] },
        codeBlockNode("java", null, "second"),
      ],
    });
    const withTextPosition = withText.state.doc.child(0).nodeSize + 1;
    withText.commands.setTextSelection(withTextPosition);
    const withTextBefore = withText.state.doc.toJSON();
    expect(deleteBlankLineBetweenCodeBlocks(withText)).toBe(false);
    expect(withText.state.doc.toJSON()).toEqual(withTextBefore);

    const withFrontMatter = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode(FRONT_MATTER_LANGUAGE, null, "title: Note"),
        { type: "paragraph" },
        codeBlockNode("java", null, "second"),
      ],
    });
    const frontMatterParagraphPosition = withFrontMatter.state.doc.child(0).nodeSize + 1;
    withFrontMatter.commands.setTextSelection(frontMatterParagraphPosition);
    const frontMatterBefore = withFrontMatter.state.doc.toJSON();
    expect(deleteBlankLineBetweenCodeBlocks(withFrontMatter)).toBe(false);
    expect(withFrontMatter.state.doc.toJSON()).toEqual(frontMatterBefore);

    const readOnly = createGapEditor({
      type: "doc",
      content: [
        codeBlockNode("xml", null, ""),
        { type: "paragraph" },
        codeBlockNode("java", null, "second"),
      ],
    });
    readOnly.commands.setTextSelection(readOnly.state.doc.child(0).nodeSize + 1);
    readOnly.setEditable(false);
    expect(deleteBlankLineBetweenCodeBlocks(readOnly)).toBe(false);
    expect(readOnly.state.doc.childCount).toBe(3);

    withText.destroy();
    withFrontMatter.destroy();
    readOnly.destroy();
  });
});

describe("deleteCodeBlockAt", () => {
  const adjacentBlocks = [
    { language: "javascript", title: "first.js", text: "const first = 1;" },
    { language: "python", title: "middle.py", text: 'print("middle")' },
    { language: "typescript", title: "last.ts", text: "const last = 3;" },
  ];
  const createDeletionEditor = (content) => {
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ codeBlock: false, trailingNode: false }),
        EdgeEverCodeBlock.configure({ lowlight: codeBlockLowlight }),
      ],
      content,
    });
    editor.view.updateState(EditorState.create({
      schema: editor.schema,
      doc: editor.state.doc,
      plugins: editor.extensionManager.plugins,
    }));
    return editor;
  };
  const codeBlockDoc = (blocks) => ({
    type: "doc",
    content: blocks.map(({ language, title, text }) => ({
      type: "codeBlock",
      attrs: { language, title },
      content: text ? [{ type: "text", text }] : [],
    })),
  });

  for (const index of [0, 1, 2]) {
    test(`deletes only block ${index} from tightly adjacent code blocks and undoes in one step`, () => {
      const editor = createDeletionEditor(codeBlockDoc(adjacentBlocks));
      let position = 0;
      for (let offset = 0; offset < index; offset += 1) {
        position += editor.state.doc.child(offset).nodeSize;
      }
      const before = editor.state.doc.toJSON();

      expect(deleteCodeBlockAt(editor, position)).toBe(true);
      expect(editor.state.doc.childCount).toBe(2);

      const remaining = adjacentBlocks.filter((_, offset) => offset !== index);
      remaining.forEach((expected, offset) => {
        const child = editor.state.doc.child(offset);
        expect(child.type.name).toBe("codeBlock");
        expect(child.textContent).toBe(expected.text);
        expect(child.attrs).toMatchObject({
          language: expected.language,
          title: expected.title,
        });
      });

      expect(editor.commands.undo()).toBe(true);
      expect(editor.state.doc.toJSON()).toEqual(before);
      editor.destroy();
    });
  }

  test("replaces the only code block with an empty editable paragraph and restores it on undo", () => {
    const editor = createDeletionEditor(codeBlockDoc([
      { language: "python", title: "only.py", text: 'print("only")' },
    ]));
    const before = editor.state.doc.toJSON();

    expect(deleteCodeBlockAt(editor, 0)).toBe(true);
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.doc.firstChild.type.name).toBe("paragraph");
    expect(editor.state.doc.firstChild.content.size).toBe(0);

    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.toJSON()).toEqual(before);
    editor.destroy();
  });

  test("removes the last code block without touching surrounding paragraphs", () => {
    const editor = createEditor();

    expect(deleteCodeBlockAt(editor, editor.state.doc.firstChild.nodeSize)).toBe(true);
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(0).textContent).toBe("before");
    expect(editor.state.doc.child(1).textContent).toBe("after");
    expect(getCodeBlockLanguages(editor)).toEqual([]);
    editor.destroy();
  });

  test("keeps a container valid when its only code block is deleted", () => {
    const editor = createDeletionEditor({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "outside" }] },
        {
          type: "blockquote",
          content: [
            {
              type: "codeBlock",
              attrs: { language: "python", title: "nested.py" },
              content: [{ type: "text", text: "print(1)" }],
            },
          ],
        },
      ],
    });

    expect(deleteCodeBlockAt(editor, editor.state.doc.firstChild.nodeSize + 1)).toBe(true);
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(0).textContent).toBe("outside");
    expect(editor.state.doc.child(1).type.name).toBe("blockquote");
    expect(editor.state.doc.child(1).firstChild.type.name).toBe("paragraph");
    expect(editor.state.doc.child(1).firstChild.content.size).toBe(0);
    editor.destroy();
  });

  test("refuses invalid positions, non-code blocks, front matter, and read-only editors", () => {
    const editor = createDeletionEditor({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "text" }] },
        {
          type: "codeBlock",
          attrs: { language: FRONT_MATTER_LANGUAGE },
          content: [{ type: "text", text: "title: Note" }],
        },
        {
          type: "codeBlock",
          attrs: { language: "python" },
          content: [{ type: "text", text: "print(1)" }],
        },
      ],
    });

    expect(deleteCodeBlockAt(editor, -1)).toBe(false);
    expect(deleteCodeBlockAt(editor, 999)).toBe(false);
    expect(deleteCodeBlockAt(editor, 0)).toBe(false);
    const frontMatterPosition = editor.state.doc.firstChild.nodeSize;
    expect(deleteCodeBlockAt(editor, frontMatterPosition)).toBe(false);
    const codePosition = frontMatterPosition + editor.state.doc.child(1).nodeSize;

    editor.setEditable(false);
    expect(deleteCodeBlockAt(editor, codePosition)).toBe(false);
    expect(editor.state.doc.childCount).toBe(3);

    editor.setEditable(true);
    expect(deleteCodeBlockAt(editor, codePosition)).toBe(true);
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(1).attrs.language).toBe(FRONT_MATTER_LANGUAGE);
    editor.destroy();
  });
});
