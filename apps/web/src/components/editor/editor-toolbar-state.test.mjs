import { describe, expect, test } from "bun:test";
import { parseHTML } from "linkedom";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextSelection } from "@tiptap/pm/state";
import { ensureTestWindowDom } from "../../lib/restore-test-global.mjs";
import {
  areEditorToolbarStatesEqual,
  EMPTY_EDITOR_TOOLBAR_STATE,
  selectEditorToolbarState,
} from "./editor-toolbar-state.ts";

const withEditor = (content, run) => {
  const keys = ["window", "document", "navigator", "HTMLElement", "Node"];
  const saved = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const { window: domWindow, document: domDocument } = parseHTML(
    "<!doctype html><html><head></head><body></body></html>",
  );
  globalThis.window = domWindow;
  globalThis.document = domDocument;
  globalThis.HTMLElement = domWindow.HTMLElement;
  globalThis.Node = domWindow.Node;
  if (!globalThis.navigator) {
    globalThis.navigator = { userAgent: "", platform: "" };
  }
  ensureTestWindowDom();

  const host = domDocument.createElement("div");
  domDocument.body.appendChild(host);
  const editor = new Editor({
    element: host,
    extensions: [StarterKit],
    content,
  });

  try {
    return run(editor);
  } finally {
    editor.destroy();
    for (const [key, descriptor] of saved) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  }
};

const moveCursorTo = (editor, pos) => {
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)),
  );
};

const findTextPos = (editor, target) => {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found !== -1) return false;
    if (node.isText && node.text?.includes(target)) {
      found = pos + node.text.indexOf(target) + 1;
      return false;
    }
  });
  return found;
};

describe("editor toolbar state selector", () => {
  test("returns empty state for null or destroyed editors", () => {
    expect(selectEditorToolbarState(null, false)).toEqual(EMPTY_EDITOR_TOOLBAR_STATE);
    withEditor(
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }] },
      (editor) => {
        expect(selectEditorToolbarState(editor, false).ready).toBe(true);
        editor.destroy();
        expect(selectEditorToolbarState(editor, false)).toEqual(EMPTY_EDITOR_TOOLBAR_STATE);
      },
    );
  });

  test("stays equal across ordinary prose edits once history is populated", () => {
    withEditor(
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }] },
      (editor) => {
        editor.view.dispatch(editor.state.tr.insertText(" world", 6));
        const afterFirstEdit = selectEditorToolbarState(editor, false);
        expect(afterFirstEdit.ready).toBe(true);
        expect(afterFirstEdit.canUndo).toBe(true);
        expect(afterFirstEdit.blockValue).toBe("paragraph");

        editor.view.dispatch(editor.state.tr.insertText("!", 12));
        const afterSecondEdit = selectEditorToolbarState(editor, false);
        expect(areEditorToolbarStatesEqual(afterFirstEdit, afterSecondEdit)).toBe(true);
      },
    );
  });

  test("tracks headings, bold, code block language, and external vs attachment links", () => {
    withEditor(
      {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Bold", marks: [{ type: "bold" }] },
              { type: "text", text: " " },
              { type: "text", text: "Docs", marks: [{ type: "link", attrs: { href: "https://example.com" } }] },
              { type: "text", text: " " },
              { type: "text", text: "File", marks: [{ type: "link", attrs: { href: "/api/v1/resources/res_1/blob" } }] },
            ],
          },
          { type: "codeBlock", attrs: { language: "mermaid" }, content: [{ type: "text", text: "graph LR" }] },
        ],
      },
      (editor) => {
        moveCursorTo(editor, findTextPos(editor, "Title"));
        expect(selectEditorToolbarState(editor, false).blockValue).toBe("heading-2");

        moveCursorTo(editor, findTextPos(editor, "Bold"));
        expect(selectEditorToolbarState(editor, false).boldActive).toBe(true);

        moveCursorTo(editor, findTextPos(editor, "Docs"));
        expect(selectEditorToolbarState(editor, false).externalLinkActive).toBe(true);

        moveCursorTo(editor, findTextPos(editor, "File"));
        expect(selectEditorToolbarState(editor, false).externalLinkActive).toBe(false);

        moveCursorTo(editor, findTextPos(editor, "graph LR"));
        const codeState = selectEditorToolbarState(editor, false);
        expect(codeState.codeBlockActive).toBe(true);
        expect(codeState.codeBlockLanguage).toBe("mermaid");

        // Read-only disables command execution flags while preserving active indicators
        const readOnlyCodeState = selectEditorToolbarState(editor, true);
        expect(readOnlyCodeState.codeBlockActive).toBe(true);
        expect(readOnlyCodeState.canBold).toBe(false);
        expect(readOnlyCodeState.canUndo).toBe(false);

        // Markdown mode skips rich-text formatting inspection
        const markdownState = selectEditorToolbarState(editor, false, true);
        expect(markdownState.ready).toBe(true);
        expect(markdownState.codeBlockActive).toBe(false);
        expect(markdownState.canBold).toBe(false);
      },
    );
  });
});
