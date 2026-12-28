import { afterEach, describe, expect, test } from "bun:test";
import { Suspense, act, createElement, lazy, useRef } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { restoreTestGlobal } from "../../lib/restore-test-global.mjs";
import { EditorNoteSearchBar } from "./EditorNoteSearchBar.tsx";
import { useEditorNoteSearchController } from "./useEditorNoteSearchController.ts";
import {
  NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY,
  compileNoteSearchRegex,
  createNoteSearchHighlightPlugin,
  expandSearchReplacement,
  formatNoteSearchMatchLabel,
  getNextSearchMatchIndex,
  getSearchNavigationIdentity,
  getSearchMatchesFromDocument,
  shouldDiscardPluginNoteSearchRequest,
  shouldResetNoteSearchForMemoChange,
} from "./note-search.ts";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "text*", group: "block" },
    text: { group: "inline" },
  },
});

const documentWithParagraphs = (...paragraphs) => schema.node(
  "doc",
  null,
  paragraphs.map((text) => schema.node("paragraph", null, text ? schema.text(text) : undefined)),
);

describe("note search", () => {
  test("finds case-insensitive document positions", () => {
    const matches = getSearchMatchesFromDocument(
      documentWithParagraphs("Alpha beta ALPHA"),
      "alpha",
    );

    expect(matches).toEqual([
      { from: 1, to: 6 },
      { from: 12, to: 17 },
    ]);
  });

  test("matches literal backslashes and preserves query whitespace", () => {
    const doc = documentWithParagraphs("a\\b  c");
    expect(getSearchMatchesFromDocument(doc, "\\")).toEqual([{ from: 2, to: 3 }]);
    expect(getSearchMatchesFromDocument(doc, "  ")).toEqual([{ from: 4, to: 6 }]);
    expect(getSearchMatchesFromDocument(doc, " c")).toEqual([{ from: 5, to: 7 }]);
  });

  test("does not match across block boundaries", () => {
    const doc = documentWithParagraphs("beta", "alpha");
    expect(getSearchMatchesFromDocument(doc, "betaalpha")).toEqual([]);
    expect(getSearchMatchesFromDocument(doc, "alpha")).toEqual([{ from: 7, to: 12 }]);
  });

  test("returns non-overlapping matches", () => {
    expect(getSearchMatchesFromDocument(documentWithParagraphs("aaaa"), "aa")).toEqual([
      { from: 1, to: 3 },
      { from: 3, to: 5 },
    ]);
  });

  test("wraps navigation and formats the result label", () => {
    expect(getNextSearchMatchIndex(2, 1, 3)).toBe(0);
    expect(getNextSearchMatchIndex(0, -1, 3)).toBe(2);
    expect(getNextSearchMatchIndex(4, 1, 0)).toBe(0);
    expect(formatNoteSearchMatchLabel("alpha", 1, 3)).toBe("2/3");
    expect(formatNoteSearchMatchLabel("alpha", 0, 0)).toBe("0/0");
    expect(formatNoteSearchMatchLabel("  ", 0, 3)).toBe("1/3");
    expect(formatNoteSearchMatchLabel("", 0, 0)).toBe("0/0");
  });

  test("resets in-note search when switching notes, including leftover plugin jumps", () => {
    expect(shouldResetNoteSearchForMemoChange("note-a", "note-b")).toBe(true);
    expect(shouldResetNoteSearchForMemoChange("note-a", "note-a")).toBe(false);
    expect(shouldResetNoteSearchForMemoChange(null, "note-b")).toBe(true);
    expect(shouldResetNoteSearchForMemoChange(null, null)).toBe(false);
    // Desktop create keeps the editor instance key while the local id remaps.
    expect(shouldResetNoteSearchForMemoChange("memo_local_1", "memo_local_1")).toBe(false);
    expect(shouldDiscardPluginNoteSearchRequest(
      { noteId: "note-a" },
      "note-b",
    )).toBe(true);
    expect(shouldDiscardPluginNoteSearchRequest(
      { noteId: "note-a" },
      "note-a",
    )).toBe(false);
    expect(shouldDiscardPluginNoteSearchRequest(null, "note-b")).toBe(false);
    expect(shouldDiscardPluginNoteSearchRequest({ noteId: "note-a" }, null)).toBe(true);
  });

  test("does not treat document edits as a new search navigation request", () => {
    const identityBeforeEdit = getSearchNavigationIdentity("memo-1", "note", "alpha");
    const matchesBeforeEdit = getSearchMatchesFromDocument(
      documentWithParagraphs("alpha before"),
      "alpha",
    );
    const identityAfterEdit = getSearchNavigationIdentity("memo-1", "note", "alpha");
    const matchesAfterEdit = getSearchMatchesFromDocument(
      documentWithParagraphs("changed text", "alpha after"),
      "alpha",
    );

    expect(matchesAfterEdit).not.toEqual(matchesBeforeEdit);
    expect(identityAfterEdit).toBe(identityBeforeEdit);
    expect(getSearchNavigationIdentity("memo-1", "note", "beta")).not.toBe(identityBeforeEdit);
  });

  test("supports regular expression matching, capture groups, and safe invalid/zero-length guards", () => {
    const doc = documentWithParagraphs("item-12 and item-34", "next-56");
    const matches = getSearchMatchesFromDocument(doc, String.raw`(\w+)-(\d+)`, { regex: true });
    expect(matches.map(({ from, to, matchText }) => ({ from, to, matchText }))).toEqual([
      { from: 1, to: 8, matchText: "item-12" },
      { from: 13, to: 20, matchText: "item-34" },
      { from: 22, to: 29, matchText: "next-56" },
    ]);
    expect(matches.map((match) => expandSearchReplacement(match, "$2:$1:$&"))).toEqual([
      "12:item:item-12",
      "34:item:item-34",
      "56:next:next-56",
    ]);

    expect(compileNoteSearchRegex("[unclosed").regex).toBeNull();
    expect(getSearchMatchesFromDocument(doc, "[unclosed", { regex: true })).toEqual([]);
    expect(getSearchMatchesFromDocument(doc, "a*", { regex: true })).toEqual([
      { from: 9, to: 10, matchText: "a", captures: [], groups: undefined },
    ]);
    expect(getSearchMatchesFromDocument(doc, ".*", { regex: true }).map((m) => m.matchText)).toEqual([
      "item-12 and item-34",
      "next-56",
    ]);
  });
});

describe("note search focus behavior", () => {
  const restoreWindow = () => restoreTestGlobal("window");
  const restoreDocument = () => restoreTestGlobal("document");
  const restoreNode = () => restoreTestGlobal("Node");
  const restoreElement = () => restoreTestGlobal("Element");
  const restoreHTMLElement = () => restoreTestGlobal("HTMLElement");
  const restoreHTMLInputElement = () => restoreTestGlobal("HTMLInputElement");
  const restoreRAF = () => restoreTestGlobal("requestAnimationFrame");
  const restoreCAF = () => restoreTestGlobal("cancelAnimationFrame");
  const restoreAct = () => restoreTestGlobal("IS_REACT_ACT_ENVIRONMENT");
  let root = null;

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root.unmount();
      });
      root = null;
    }
    restoreWindow();
    restoreDocument();
    restoreNode();
    restoreElement();
    restoreHTMLElement();
    restoreHTMLInputElement();
    restoreRAF();
    restoreCAF();
    restoreAct();
  });

  test("focuses and selects the search input after lazy mount and on repeated focus tokens without opening on stale mount tokens", async () => {
    const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
    let activeElement = window.document.body;
    Object.defineProperty(window.document, "activeElement", {
      configurable: true,
      get: () => activeElement,
      set: (el) => { activeElement = el; },
    });
    const focusCounts = new WeakMap();
    const selectCounts = new WeakMap();
    const origFocus = window.HTMLElement.prototype.focus;
    window.HTMLElement.prototype.focus = function focus(...args) {
      activeElement = this;
      focusCounts.set(this, (focusCounts.get(this) ?? 0) + 1);
      return origFocus?.apply(this, args);
    };
    window.HTMLInputElement.prototype.select = function select() {
      selectCounts.set(this, (selectCounts.get(this) ?? 0) + 1);
    };
    window.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    window.cancelAnimationFrame = (id) => clearTimeout(id);

    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.Node = window.Node;
    globalThis.Element = window.Element;
    globalThis.HTMLElement = window.HTMLElement;
    globalThis.HTMLInputElement = window.HTMLInputElement;
    globalThis.requestAnimationFrame = window.requestAnimationFrame;
    globalThis.cancelAnimationFrame = window.cancelAnimationFrame;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    let resolveLazyBar;
    const LazyBar = lazy(() => new Promise((resolve) => {
      resolveLazyBar = () => resolve({ default: EditorNoteSearchBar });
    }));

    const controllerRef = { current: null };
    function Harness({ searchFocusToken }) {
      const markdownSourceEditorRef = useRef(null);
      const scrollRef = useRef(null);
      const controller = useEditorNoteSearchController({
        markdownMode: true,
        markdownSource: "alpha beta alpha",
        markdownSourceEditorRef,
        contentSearchQuery: "",
        dirtyVersion: 0,
        editor: null,
        editorInstanceKey: "memo-1",
        editorScrollContainerRef: scrollRef,
        memoId: "memo-1",
        readOnly: false,
        replaceFocusToken: 0,
        searchFocusToken,
      });
      controllerRef.current = controller;
      return controller.searchOpen
        ? createElement(
          Suspense,
          { fallback: null },
          createElement(LazyBar, {
            inputRef: controller.inputRef,
            focusRequestToken: controller.focusRequestToken,
            query: controller.query,
            replacement: controller.replacement,
            replaceOpen: controller.replaceOpen,
            readOnly: false,
            matchCount: controller.matches.length,
            matchLabel: controller.matchLabel,
            onQueryChange: controller.setQuery,
            onReplacementChange: controller.setReplacement,
            onMoveMatch: controller.moveMatch,
            onReplaceAll: controller.replaceAllMatches,
            onClose: controller.closeSearch,
          }),
        )
        : null;
    }

    const container = window.document.getElementById("root");
    root = createRoot(container);

    // 1. Stale non-zero token on mount must not auto-open search.
    await act(async () => {
      root.render(createElement(Harness, { searchFocusToken: 2 }));
    });
    expect(controllerRef.current.searchOpen).toBe(false);

    // 2. Ctrl+F bumps token while EditorNoteSearchBar is still lazy-loading.
    await act(async () => {
      root.render(createElement(Harness, { searchFocusToken: 3 }));
    });
    expect(controllerRef.current.searchOpen).toBe(true);

    // Flush the initial requestAnimationFrame before the lazy chunk resolves.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(container.querySelector("input")).toBeNull();

    // Now resolve the lazy chunk and mount EditorNoteSearchBar.
    await act(async () => {
      resolveLazyBar();
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    const input = container.querySelector("input");
    expect(input).not.toBeNull();
    expect(window.document.activeElement).toBe(input);
    expect(focusCounts.get(input)).toBeGreaterThanOrEqual(1);
    expect(selectCounts.get(input)).toBeGreaterThanOrEqual(1);

    // 3. Simulate focus moving elsewhere while search bar stays open, then Ctrl+F again.
    activeElement = window.document.body;
    const prevFocusCount = focusCounts.get(input);
    const prevSelectCount = selectCounts.get(input);

    await act(async () => {
      root.render(createElement(Harness, { searchFocusToken: 4 }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(window.document.activeElement).toBe(input);
    expect(focusCounts.get(input)).toBeGreaterThan(prevFocusCount);
    expect(selectCounts.get(input)).toBeGreaterThan(prevSelectCount);
  });

  test("updates ProseMirror search highlight decorations via transaction meta without unregistering the plugin", async () => {
    const plugin = createNoteSearchHighlightPlugin();
    let state = EditorState.create({
      doc: documentWithParagraphs("alpha beta alpha"),
      plugins: [plugin],
    });

    const initialPluginState = NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(state);
    expect(initialPluginState?.matches).toEqual([]);
    expect(initialPluginState?.decorations.find()).toEqual([]);

    state = state.apply(
      state.tr.setMeta(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY, {
        query: "alpha",
        activeIndex: 0,
        regexEnabled: false,
      }),
    );
    const matchedState = NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(state);
    expect(matchedState?.matches).toEqual([
      { from: 1, to: 6 },
      { from: 12, to: 17 },
    ]);
    expect(matchedState?.decorations.find().length).toBe(2);
    expect(matchedState?.decorations.find()[0]?.type.attrs.class).toContain("edgeever-search-match-active");

    // Changing only activeIndex preserves cached match positions.
    state = state.apply(
      state.tr.setMeta(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY, {
        activeIndex: 1,
      }),
    );
    const nextActiveState = NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(state);
    expect(nextActiveState?.matches).toBe(matchedState?.matches);
    expect(nextActiveState?.decorations.find()[1]?.type.attrs.class).toContain("edgeever-search-match-active");

    // Pure selection transactions reuse the exact plugin state without rescanning.
    state = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, 2)),
    );
    expect(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(state)).toBe(nextActiveState);

    // Document edits recompute matches automatically.
    state = state.apply(state.tr.insertText(" alpha", 17));
    expect(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(state)?.matches.length).toBe(3);

    // Clearing the query clears decorations.
    state = state.apply(
      state.tr.setMeta(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY, { query: "" }),
    );
    expect(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(state)?.decorations.find()).toEqual([]);

    // Verify controller registers once and dispatches metadata on contentSearchQuery updates.
    const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
    window.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    window.cancelAnimationFrame = (id) => clearTimeout(id);
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.Node = window.Node;
    globalThis.Element = window.Element;
    globalThis.HTMLElement = window.HTMLElement;
    globalThis.HTMLInputElement = window.HTMLInputElement;
    globalThis.requestAnimationFrame = window.requestAnimationFrame;
    globalThis.cancelAnimationFrame = window.cancelAnimationFrame;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    let registerCount = 0;
    let unregisterCount = 0;
    const editorState = {
      value: EditorState.create({ doc: documentWithParagraphs("alpha beta alpha") }),
    };
    const fakeEditor = {
      isDestroyed: false,
      extensionManager: {},
      get state() { return editorState.value; },
      view: {
        domAtPos: () => ({ node: window.document.body }),
        dispatch: (tr) => {
          editorState.value = editorState.value.apply(tr);
        },
      },
      registerPlugin: (nextPlugin) => {
        registerCount += 1;
        editorState.value = editorState.value.reconfigure({
          plugins: [...editorState.value.plugins, nextPlugin],
        });
      },
      unregisterPlugin: (key) => {
        unregisterCount += 1;
        editorState.value = editorState.value.reconfigure({
          plugins: editorState.value.plugins.filter((item) => item.spec.key !== key),
        });
      },
      chain: () => ({
        setTextSelection: () => ({ scrollIntoView: () => ({ run: () => true }) }),
      }),
    };

    function ControllerHarness({ contentSearchQuery }) {
      const markdownSourceEditorRef = useRef(null);
      const scrollRef = useRef(null);
      useEditorNoteSearchController({
        markdownMode: false,
        markdownSource: "",
        markdownSourceEditorRef,
        contentSearchQuery,
        dirtyVersion: 0,
        editor: fakeEditor,
        editorInstanceKey: "memo-1",
        editorScrollContainerRef: scrollRef,
        memoId: "memo-1",
        readOnly: false,
        replaceFocusToken: 0,
        searchFocusToken: 0,
      });
      return null;
    }

    root = createRoot(window.document.getElementById("root"));
    await act(async () => {
      root.render(createElement(ControllerHarness, { contentSearchQuery: "" }));
    });
    expect(registerCount).toBe(1);
    expect(unregisterCount).toBe(0);

    for (const query of ["a", "al", "alp", "alpha"]) {
      await act(async () => {
        root.render(createElement(ControllerHarness, { contentSearchQuery: query }));
      });
    }
    expect(registerCount).toBe(1);
    expect(unregisterCount).toBe(0);
    expect(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(editorState.value)?.query).toBe("alpha");
    expect(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(editorState.value)?.matches.length).toBe(2);

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  });
});
