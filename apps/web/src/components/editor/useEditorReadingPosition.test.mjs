import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { restoreTestGlobal } from "../../lib/restore-test-global.mjs";
import { useEditorReadingPosition } from "./useEditorReadingPosition.ts";

describe("per-note reading position", () => {
  const storage = new Map();
  const frames = new Set();
  const original = new Map();
  let root, container, editor;

  function Harness({ memoId, ...options }) {
    // The shared editor resets before hydration, as in useEditorHydration.
    useLayoutEffect(() => { container.scrollTop = 0; }, [memoId]);
    useEditorReadingPosition({
      scope: "instance:user", instanceKey: memoId, memoId, editor, container,
      allowCaret: true, ...options,
    });
    return null;
  }

  const render = async (memoId, options = {}) => {
    await act(async () => root.render(createElement(Harness, { memoId, ...options })));
  };
  const scroll = (top) => {
    container.scrollTop = top;
    container.dispatchEvent(new window.Event("scroll"));
  };
  const paint = () => {
    for (const callback of frames) callback();
    frames.clear();
  };

  beforeEach(() => {
    const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
    const globals = {
      window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true,
      requestAnimationFrame: (callback) => { frames.add(callback); return callback; },
      cancelAnimationFrame: (callback) => frames.delete(callback),
      localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    };
    for (const [name, value] of Object.entries(globals)) {
      original.set(name, globalThis[name]);
      globalThis[name] = value;
    }
    root = createRoot(document.getElementById("root"));
    container = Object.assign(document.createElement("div"), { scrollHeight: 2000, clientHeight: 400 });
    editor = {
      state: { selection: { head: 70 }, doc: { content: { size: 100 } } },
      commands: { setTextSelection: (head) => { editor.state.selection.head = head; } },
      on() {}, off() {},
    };
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    for (const [name, value] of original) restoreTestGlobal(name, value);
    storage.clear();
    frames.clear();
  });

  test("flushes on switch, waits for hydration, scopes by user and clamps stale carets", async () => {
    await render("a");
    scroll(800);
    await render("b");
    expect(container.scrollTop).toBe(0);
    scroll(400);
    await render("a", { scope: "instance:other" });
    paint();
    expect(container.scrollTop).toBe(0);
    await render(null);
    expect(frames.size).toBe(0);
    container.scrollHeight = 1000;
    editor.state.doc.content.size = 30;
    await render("a");
    paint();
    expect(container.scrollTop).toBe(300);
    expect(editor.state.selection.head).toBe(30);
    await render("b", { allowCaret: false });
    paint();
    expect(container.scrollTop).toBe(150);
    expect(editor.state.selection.head).toBe(30);
  });

  test("explicit jumps, user input and fast switches cancel pending restoration", async () => {
    await render("a");
    scroll(800);
    await render("b");
    await render("a", { explicitNavigation: true });
    container.scrollTop = 215;
    await render("a");
    paint();
    expect(container.scrollTop).toBe(215);
    await render("b");
    await render("a");
    container.dispatchEvent(new window.Event("pointerdown"));
    paint();
    expect(container.scrollTop).toBe(0);
    await render("b");
    await render("a");
    scroll(0);
    await render("c");
    paint();
    expect(container.scrollTop).toBe(0);
    await render("a");
    paint();
    expect(container.scrollTop).toBe(800);
  });

  test("waits for the lazy Markdown view without scrolling to the restored selection", async () => {
    const selections = [];
    const source = {
      markdown: true,
      markdownEditor: {
        getScrollContainer: () => container,
        getSelection: () => ({ to: 22 }),
        setSelection: (...args) => selections.push(args),
      },
    };
    await render("a", source);
    scroll(600);
    window.dispatchEvent(new window.Event("pagehide"));
    expect(storage.size).toBe(1);
    await render("b");
    await render("a", { markdown: true });
    paint();
    expect(container.scrollTop).toBe(0);
    await render("a", source);
    paint();
    expect(container.scrollTop).toBe(600);
    expect(selections).toEqual([[22, 22, false]]);
  });

  test("limits local history and survives invalid entries", async () => {
    const key = "edgeever.reading-positions.v1:instance%3Auser";
    storage.set(key, "{");
    await render("a");
    storage.set(key, JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ memoId: String(i), progress: 1 }))));
    scroll(100);
    await render("b");
    const entries = JSON.parse(storage.get(key));
    expect(entries).toHaveLength(200);
    expect(entries[0].memoId).toBe("a");
    expect(entries.at(-1).memoId).toBe("198");
  });
});
