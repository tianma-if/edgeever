import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { FRONT_MATTER_LANGUAGE } from "@edgeever/shared";
import {
  codeBlockLowlight,
  EdgeEverCodeBlock,
  getCodeBlockLanguageValue,
  selectCurrentCodeBlockContent,
  syncNoteCodeBlockLanguages,
} from "./code-block.ts";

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
      content: blocks.map(({ language, text = "code" }) => ({
        type: "codeBlock",
        attrs: language === undefined ? {} : { language },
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
    ["  PY3 ", "python"],
    ["unknown-lang", "plaintext"],
    ["", "plaintext"],
    ["   ", "plaintext"],
    [null, "plaintext"],
    [undefined, "plaintext"],
  ])("normalizes %p to %p", (input, expected) => {
    expect(getCodeBlockLanguageValue(input)).toBe(expected);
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
