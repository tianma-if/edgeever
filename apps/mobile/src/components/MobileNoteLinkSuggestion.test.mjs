import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextSelection } from "@tiptap/pm/state";
import { getMobileEditorCopy } from "@edgeever/shared/mobile-editor";
import {
  MobileNoteLinkSuggestion,
  createNoteLinkSuggestionExtension,
  filterNoteLinkSuggestions,
  insertSuggestedNoteLink,
} from "./MobileNoteLinkSuggestion.tsx";

const labels = getMobileEditorCopy("zh-CN").noteLink;
const memo = (overrides = {}) => ({
  id: "memo-1",
  title: "项目笔记",
  excerpt: "项目摘要",
  isDeleted: false,
  ...overrides,
});

const globals = ["window", "document", "ResizeObserver", "requestAnimationFrame", "cancelAnimationFrame", "IS_REACT_ACT_ENVIRONMENT"];
let originals;
let root;
let domWindow;

const ensureTestWindowDom = () => {
  const view = globalThis.document?.defaultView;
  if (view && typeof globalThis.window?.addEventListener !== "function") globalThis.window = view;
  const win = globalThis.window;
  if (!win) return;
  if (typeof win.addEventListener !== "function") win.addEventListener = () => {};
  if (typeof win.removeEventListener !== "function") win.removeEventListener = () => {};
  if (typeof win.getComputedStyle !== "function") win.getComputedStyle = () => ({ listStyle: "" });
  if (typeof win.setTimeout !== "function") win.setTimeout = globalThis.setTimeout.bind(globalThis);
  if (typeof win.clearTimeout !== "function") win.clearTimeout = globalThis.clearTimeout.bind(globalThis);
};

const suggestionFor = (content) => {
  ensureTestWindowDom();
  const editor = new Editor({
    extensions: [StarterKit, createNoteLinkSuggestionExtension({
      getCurrentMemoId: () => null,
      getLabels: () => labels,
      getTheme: () => "light",
      searchMemos: async () => [],
      createMemo: async (title) => memo({ id: "created", title }),
    })],
    content: { type: "doc", content: [{ type: "paragraph", content }] },
  });
  try {
    const initialState = editor.state.reconfigure({ plugins: editor.extensionManager.plugins });
    const plugin = initialState.plugins.find((item) => item.key.startsWith("edgeever-mobile-note-link-suggestion$"));
    const state = initialState.apply(initialState.tr.setSelection(TextSelection.atEnd(initialState.doc)));
    return plugin.getState(state);
  } finally {
    editor.destroy();
  }
};

beforeAll(() => {
  originals = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
  domWindow = window;
  Object.defineProperty(window.document, "activeElement", { configurable: true, value: window.document.body });
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  window.Element.prototype.scrollIntoView = () => {};
  ensureTestWindowDom();
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  if (domWindow) {
    const container = domWindow.document.getElementById("root");
    while (container.firstChild) container.removeChild(container.firstChild);
  }
});

afterAll(() => {
  for (const key of globals) {
    const descriptor = originals.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

describe("mobile note link suggestion", () => {
  test("opens at paragraph starts and after whitespace, but not inside emails or words", () => {
    for (const [text, query] of [["@", ""], ["@项目", "项目"], ["参考 @项目 笔记", "项目 笔记"], ["参考\t@项目", "项目"]]) {
      const suggestion = suggestionFor([{ type: "text", text }]);
      expect(suggestion.active).toBe(true);
      expect(suggestion.query).toBe(query);
    }
    for (const text of ["user@example.com", "文字@笔记", "hello@"]) {
      expect(suggestionFor([{ type: "text", text }]).active).toBe(false);
    }
  });

  test("excludes the current and deleted notes", () => {
    expect(filterNoteLinkSuggestions([
      memo({ id: "current" }),
      memo({ id: "deleted", isDeleted: true }),
      memo({ id: "available" }),
    ], "current").map((item) => item.id)).toEqual(["available"]);
  });

  test("replaces the @ query with an internal note link", () => {
    ensureTestWindowDom();
    const editor = new Editor({
      extensions: [StarterKit],
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "@项目" }] }] },
    });
    insertSuggestedNoteLink({ editor, item: memo({ id: "target" }), labels, range: { from: 1, to: 4 } });
    expect(editor.getJSON().content[0].content).toEqual([{
      type: "text",
      marks: [{
        type: "link",
        attrs: {
          href: "#memo=target",
          target: "_blank",
          rel: "noopener noreferrer nofollow",
          class: "edgeever-note-link",
          title: null,
        },
      }],
      text: "项目笔记",
    }]);
    editor.destroy();
  });

  test("uses the untitled fallback", () => {
    ensureTestWindowDom();
    const editor = new Editor({
      extensions: [StarterKit],
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "@" }] }] },
    });
    insertSuggestedNoteLink({ editor, item: memo({ id: "untitled", title: "" }), labels, range: { from: 1, to: 2 } });
    expect(editor.getText()).toBe(labels.untitled);
    editor.destroy();
  });

  test("puts the new-note input at the top of the menu", () => {
    const html = renderToStaticMarkup(createElement(MobileNoteLinkSuggestion, {
      command: () => {},
      items: [memo()],
      labels,
      theme: "light",
      query: "",
      createMemo: async (title) => memo({ id: "created", title }),
    }));
    expect(html).toContain(labels.createNotePlaceholder);
    expect(html).toContain(labels.createNoteHint);
    expect(html.indexOf(labels.createNotePlaceholder)).toBeLessThan(html.indexOf("项目笔记"));
  });

  test("creates a named note from the top input and links it", async () => {
    const menuRef = createRef();
    const picked = [];
    const container = domWindow.document.getElementById("root");
    root = createRoot(container);
    const created = memo({ id: "created", title: "新笔记" });
    await act(async () => {
      root.render(createElement(MobileNoteLinkSuggestion, {
        ref: menuRef,
        items: [],
        labels,
        theme: "light",
        query: "新笔记",
        command: (item) => picked.push(item),
        createMemo: async (title) => ({ ...created, title }),
      }));
    });
    await act(async () => {
      await menuRef.current.createNewNote();
    });
    expect(picked).toEqual([{ ...created, title: "新笔记" }]);
  });
});
