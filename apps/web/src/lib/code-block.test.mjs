import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { FRONT_MATTER_LANGUAGE } from "@edgeever/shared";
import {
  codeBlockLowlight,
  EdgeEverCodeBlock,
  getCodeBlockLanguageValue,
  insertCodeBlockIndentedNewline,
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
