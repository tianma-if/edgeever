import { afterEach, describe, expect, test } from "bun:test";
import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextSelection } from "@tiptap/pm/state";
import { formatMemoCreatedAtLabel } from "../../../../../packages/shared/src/memo-title.ts";
import { ensureTestWindowDom, restoreTestGlobal } from "../../lib/restore-test-global.mjs";
import {
  NoteLinkSuggestion,
  filterNoteLinkSuggestions,
  insertSuggestedNoteLink,
  createNoteLinkSuggestionExtension,
} from "./NoteLinkSuggestion.tsx";

const labels = {
  menu: "引用笔记",
  empty: "没有找到可引用的笔记",
  close: "关闭引用笔记",
  untitled: "无标题笔记",
  locale: "en-US",
};

const memo = (overrides) => ({
  id: "memo-1",
  title: "项目笔记",
  excerpt: "项目摘要",
  isDeleted: false,
  ...overrides,
});

describe("note link suggestion", () => {
  const suggestionFor = (content) => {
    ensureTestWindowDom();
    const editor = new Editor({
      extensions: [StarterKit, createNoteLinkSuggestionExtension({
        getCurrentMemoId: () => null,
        getLabels: () => labels,
        searchMemos: async () => [],
      })],
      content: { type: "doc", content: [{ type: "paragraph", content }] },
    });
    try {
      const initialState = editor.state.reconfigure({ plugins: editor.extensionManager.plugins });
      const plugin = initialState.plugins.find((item) => item.key.startsWith("edgeever-note-link-suggestion$"));
      const state = initialState.apply(initialState.tr.setSelection(TextSelection.atEnd(initialState.doc)));
      return plugin.getState(state);
    } finally {
      editor.destroy();
    }
  };

  test("does not open for @ embedded in passwords, emails, or ordinary text", () => {
    for (const text of ["secret+@F(", "user@example.com", "文字@笔记", "hello@"]) {
      expect(suggestionFor([{ type: "text", text }]).active).toBe(false);
    }
  });

  test("opens at paragraph starts and after whitespace, including multiword queries", () => {
    for (const [text, query] of [["@", ""], ["@项目", "项目"], ["参考 @项目 笔记", "项目 笔记"], ["参考\t@项目", "项目"], ["参考\u3000@项目", "项目"]]) {
      const suggestion = suggestionFor([{ type: "text", text }]);
      expect(suggestion.active).toBe(true);
      expect(suggestion.query).toBe(query);
    }
  });

  test("formatting does not turn an embedded @ into a paragraph-start trigger", () => {
    expect(suggestionFor([
      { type: "text", text: "secret+" },
      { type: "text", text: "@F(", marks: [{ type: "bold" }] },
    ]).active).toBe(false);
    expect(suggestionFor([
      { type: "text", text: "参考 " },
      { type: "text", text: "@项目", marks: [{ type: "bold" }] },
    ]).active).toBe(true);
  });

  test("opens after a hard break but not immediately after inline code", () => {
    expect(suggestionFor([
      { type: "text", text: "参考" },
      { type: "hardBreak" },
      { type: "text", text: "@项目" },
    ]).active).toBe(true);
    expect(suggestionFor([
      { type: "text", text: "user", marks: [{ type: "code" }] },
      { type: "text", text: "@example.com" },
    ]).active).toBe(false);
  });

  test("excludes the current and deleted notes", () => {
    expect(filterNoteLinkSuggestions([
      memo({ id: "current" }),
      memo({ id: "deleted", isDeleted: true }),
      memo({ id: "available" }),
    ], "current").map((item) => item.id)).toEqual(["available"]);
  });

  test("replaces the @ query with the existing internal-note link format", () => {
    ensureTestWindowDom();
    const editor = new Editor({
      extensions: [StarterKit],
      content: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "@项目" }] }],
      },
    });

    insertSuggestedNoteLink({
      editor,
      item: memo({ id: "target" }),
      labels,
      range: { from: 1, to: 4 },
    });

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

  test("uses the untitled fallback for an empty title", () => {
    ensureTestWindowDom();
    const editor = new Editor({
      extensions: [StarterKit],
      content: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "@" }] }],
      },
    });

    insertSuggestedNoteLink({
      editor,
      item: memo({ id: "untitled", title: "" }),
      labels,
      range: { from: 1, to: 2 },
    });

    expect(editor.getText()).toBe("无标题笔记");
    editor.destroy();
  });

  test("inserts a section link with formatted title and heading anchor", () => {
    ensureTestWindowDom();
    const editor = new Editor({
      extensions: [StarterKit],
      content: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "@项目#部署" }] }],
      },
    });

    insertSuggestedNoteLink({
      editor,
      item: memo({ id: "target" }),
      heading: "部署步骤",
      labels,
      range: { from: 1, to: 7 },
    });

    expect(editor.getJSON().content[0].content).toEqual([{
      type: "text",
      marks: [{
        type: "link",
        attrs: {
          href: "#memo=target&heading=%E9%83%A8%E7%BD%B2%E6%AD%A5%E9%AA%A4",
          target: "_blank",
          rel: "noopener noreferrer nofollow",
          class: "edgeever-note-link",
          title: null,
        },
      }],
      text: "项目笔记 · 部署步骤",
    }]);
    editor.destroy();
  });

  test("shows the creation-time label for untitled notes in the @ suggestion list", () => {
    const first = formatMemoCreatedAtLabel("2026-11-06T16:03:05.000Z", "en-US");
    const second = formatMemoCreatedAtLabel("2026-11-06T16:03:47.000Z", "en-US");
    const html = renderToStaticMarkup(createElement(NoteLinkSuggestion, {
      command: () => {},
      items: [
        memo({ id: "first", title: "", createdAt: "2026-11-06T16:03:05.000Z" }),
        memo({ id: "second", title: "", createdAt: "2026-11-06T16:03:47.000Z" }),
        memo({ id: "titled", title: "项目笔记", createdAt: "2026-11-06T16:03:05.000Z" }),
      ],
      labels,
    }));
    expect(first).not.toBe(second);
    expect(html).toContain(first);
    expect(html).toContain(second);
    expect(html).toContain("项目笔记");
    expect(html).not.toContain("无标题笔记");
  });

  test("falls back to the untitled label in the @ suggestion list when the creation time is unusable", () => {
    const html = renderToStaticMarkup(createElement(NoteLinkSuggestion, {
      command: () => {},
      items: [memo({ id: "nodate", title: "", createdAt: "" })],
      labels,
    }));
    expect(html).toContain("无标题笔记");
  });

  describe("keyboard navigation scroll behavior", () => {
    const globals = ["window", "document", "ResizeObserver", "requestAnimationFrame", "cancelAnimationFrame", "IS_REACT_ACT_ENVIRONMENT"];
    const originals = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    let root;

    afterEach(async () => {
      if (root) await act(async () => root.unmount());
      root = undefined;
      for (const [key, descriptor] of originals) {
        if (key === "window") {
          restoreTestGlobal(key, descriptor?.value);
        } else if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor);
        } else {
          delete globalThis[key];
        }
      }
    });

    test("scrolls selected note item into view on ArrowDown/ArrowUp without jumping on hover", async () => {
      const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
      Object.defineProperty(window.document, "activeElement", { configurable: true, value: window.document.body });
      globalThis.window = window;
      globalThis.document = window.document;
      globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;

      const scrolled = [];
      window.Element.prototype.scrollIntoView = function scrollIntoView(options) {
        scrolled.push({ value: this.getAttribute("data-value"), options });
      };

      const items = Array.from({ length: 15 }, (_, index) => memo({
        id: `memo-${index + 1}`,
        title: `Note ${index + 1}`,
        createdAt: "2026-11-06T16:03:05.000Z",
      }));
      const menuRef = createRef();
      const picked = [];
      const container = window.document.getElementById("root");
      root = createRoot(container);

      const flushFrame = () => act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await act(async () => {
        root.render(createElement(NoteLinkSuggestion, {
          ref: menuRef,
          items,
          command: (item) => picked.push(item.id),
          labels,
        }));
      });
      await flushFrame();
      scrolled.length = 0;

      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowDown" } })).toBe(true);
      });
      await flushFrame();
      expect(scrolled).toEqual([{ value: "memo-2", options: { block: "nearest" } }]);

      scrolled.length = 0;
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      await flushFrame();
      expect(scrolled.at(-1)).toEqual({ value: "memo-15", options: { block: "nearest" } });

      // Pointer hover updates selection without triggering scrollIntoView
      scrolled.length = 0;
      const item8 = container.querySelector('[cmdk-item][data-value="memo-8"]');
      await act(async () => {
        item8.dispatchEvent(new window.Event("pointermove", { bubbles: true }));
      });
      await flushFrame();
      expect(scrolled).toEqual([]);

      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "Enter" } })).toBe(true);
      });
      expect(picked).toEqual(["memo-8"]);
    });

    test("drills into target note headings via ArrowRight / # and selects a heading", async () => {
      const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
      Object.defineProperty(window.document, "activeElement", { configurable: true, value: window.document.body });
      globalThis.window = window;
      globalThis.document = window.document;
      globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
      window.Element.prototype.scrollIntoView = () => {};

      const items = [memo({ id: "memo-guide", title: "安装手册" })];
      const menuRef = createRef();
      const picked = [];
      const container = window.document.getElementById("root");
      root = createRoot(container);

      const loadHeadings = async () => ({
        ok: true,
        headings: [
          { level: 1, text: "环境准备" },
          { level: 2, text: "启动服务" },
        ],
      });

      const flush = () => act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await act(async () => {
        root.render(createElement(NoteLinkSuggestion, {
          ref: menuRef,
          items,
          query: "安装",
          onLoadHeadings: loadHeadings,
          command: (item) => picked.push({ id: item.id, heading: item.__headingAnchor ?? null }),
          labels,
        }));
      });
      await flush();

      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowRight" } })).toBe(true);
      });
      await flush();
      expect(container.textContent).toContain("环境准备");
      expect(container.textContent).toContain("启动服务");

      // Move past "Whole note (top)" and "环境准备" to "启动服务"
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowDown" } })).toBe(true);
      });
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowDown" } })).toBe(true);
      });
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "Enter" } })).toBe(true);
      });
      expect(picked).toEqual([{ id: "memo-guide", heading: "启动服务" }]);

      // Escape returns to note list
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "Escape" } })).toBe(true);
      });
      await flush();

      // Inline @note#heading query filters headings directly
      picked.length = 0;
      await act(async () => {
        root.render(createElement(NoteLinkSuggestion, {
          ref: menuRef,
          items,
          query: "安装#",
          onLoadHeadings: loadHeadings,
          command: (item) => picked.push({ id: item.id, heading: item.__headingAnchor ?? null }),
          labels,
        }));
      });
      await flush();
      await act(async () => {
        root.render(createElement(NoteLinkSuggestion, {
          ref: menuRef,
          items,
          query: "安装#准备",
          onLoadHeadings: loadHeadings,
          command: (item) => picked.push({ id: item.id, heading: item.__headingAnchor ?? null }),
          labels,
        }));
      });
      await flush();
      expect(container.textContent).toContain("环境准备");
      expect(container.textContent).not.toContain("启动服务");
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "Enter" } })).toBe(true);
      });
      expect(picked).toEqual([{ id: "memo-guide", heading: "环境准备" }]);
    });

    test("ignores stationary scroll-induced pointermove during ArrowUp navigation in @ note suggestions", async () => {
      const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
      Object.defineProperty(window.document, "activeElement", { configurable: true, value: window.document.body });
      globalThis.window = window;
      globalThis.document = window.document;
      globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
      window.Element.prototype.scrollIntoView = () => {};

      const items = Array.from({ length: 10 }, (_, index) => memo({
        id: `memo-${index + 1}`,
        title: `Note ${index + 1}`,
        createdAt: "2026-11-06T16:03:05.000Z",
      }));
      const menuRef = createRef();
      const picked = [];
      const container = window.document.getElementById("root");
      root = createRoot(container);

      const dispatchPointerMove = (target, clientX, clientY) => {
        const event = new window.Event("pointermove", { bubbles: true });
        Object.defineProperty(event, "clientX", { value: clientX });
        Object.defineProperty(event, "clientY", { value: clientY });
        target.dispatchEvent(event);
      };

      await act(async () => {
        root.render(createElement(NoteLinkSuggestion, {
          ref: menuRef,
          items,
          command: (item) => picked.push(item.id),
          labels,
        }));
      });

      const item10 = container.querySelector('[cmdk-item][data-value="memo-10"]');
      const item9 = container.querySelector('[cmdk-item][data-value="memo-9"]');
      const item8 = container.querySelector('[cmdk-item][data-value="memo-8"]');

      await act(async () => {
        dispatchPointerMove(item10, 140, 260);
      });
      expect(item10.getAttribute("aria-selected")).toBe("true");

      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      expect(item8.getAttribute("aria-selected")).toBe("true");

      // Stationary synthetic pointermove on memo-9 must not pull selection back down.
      await act(async () => {
        dispatchPointerMove(item9, 140, 260);
      });
      expect(item8.getAttribute("aria-selected")).toBe("true");

      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "Enter" } })).toBe(true);
      });
      expect(picked).toEqual(["memo-8"]);
    });

    test("mounts the @ note suggestion popup wrapper with z-50 above backdrop-filter panels", async () => {
      const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
      Object.defineProperty(window.document, "activeElement", { configurable: true, value: window.document.body });
      window.document.getSelection = () => ({ rangeCount: 0, removeAllRanges: () => {}, addRange: () => {} });
      const extraGlobals = ["Node", "HTMLElement", "Element", "MutationObserver", "getComputedStyle"];
      const extraOriginals = new Map(extraGlobals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
      globalThis.window = window;
      globalThis.document = window.document;
      globalThis.Node = window.Node;
      globalThis.HTMLElement = window.HTMLElement;
      globalThis.Element = window.Element;
      globalThis.MutationObserver = window.MutationObserver;
      globalThis.getComputedStyle = () => ({ whiteSpace: "pre-wrap" });
      globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
      ensureTestWindowDom();

      const editor = new Editor({
        injectCSS: false,
        element: window.document.getElementById("root"),
        extensions: [StarterKit, createNoteLinkSuggestionExtension({
          getCurrentMemoId: () => null,
          getLabels: () => labels,
          searchMemos: async () => [memo()],
        })],
        content: "<p></p>",
      });
      editor.view.coordsAtPos = () => ({ top: 10, bottom: 28, left: 20, right: 20 });

      try {
        await act(async () => {
          editor.commands.insertContent("@");
          await new Promise((resolve) => setTimeout(resolve, 10));
        });
        const popupWrapper = window.document.body.querySelector(".react-renderer");
        expect(popupWrapper).not.toBeNull();
        expect(popupWrapper.classList.contains("z-50")).toBe(true);
      } finally {
        editor.destroy();
        await new Promise((resolve) => setTimeout(resolve, 0));
        for (const [key, descriptor] of extraOriginals) {
          if (descriptor) Object.defineProperty(globalThis, key, descriptor);
          else delete globalThis[key];
        }
      }
    });
  });
});
