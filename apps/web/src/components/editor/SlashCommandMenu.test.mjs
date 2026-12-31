import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { Editor } from "@tiptap/core";
import { EditorContent, ReactRenderer } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { ensureTestWindowDom, restoreTestGlobal } from "../../lib/restore-test-global.mjs";
import {
  SlashCommandMenu,
  createSlashCommandExtension,
  createSlashCommandItems,
  filterSlashCommandItems,
  formatCurrentDate,
  formatCurrentDateTime,
  formatCurrentTime,
  searchSlashCommandItems,
} from "./SlashCommandMenu.tsx";

const labels = {
  menu: "插入功能菜单",
  empty: "没有匹配的功能。",
  close: "关闭菜单",
  groups: { suggested: "建议", basic: "基本区块", insert: "插入" },
  items: {
    ai: "用 AI 处理",
    paragraph: "正文",
    "heading-1": "标题 1",
    "heading-2": "标题 2",
    "heading-3": "标题 3",
    "heading-4": "标题 4",
    "heading-5": "标题 5",
    "heading-6": "标题 6",
    "bullet-list": "无序列表",
    "ordered-list": "有序列表",
    "task-list": "任务清单",
    blockquote: "引用",
    "code-block": "代码块",
    divider: "分割线",
    fold: "折叠块",
    table: "表格",
    "inline-math": "插入公式",
    "block-math": "块级公式",
    "current-date": "当前日期",
    "current-time": "当前时间",
    "current-date-time": "当前日期和时间",
    attachment: "上传附件",
    "voice-recording": "录音",
    "note-link": "引用笔记",
    "external-link": "插入超链接",
    "bookmark-card": "外部链接卡片",
    "embedded-whiteboard": "内嵌手写白板",
  },
};

describe("slash command menu", () => {
  const items = createSlashCommandItems(labels);
  const search = async (query) => (await searchSlashCommandItems(items, query)).map((item) => item.id);

  test("shows all commands for a bare slash", () => {
    const unfilteredItems = filterSlashCommandItems(items, "");
    const heading6Index = unfilteredItems.findIndex((item) => item.id === "heading-6");

    expect(unfilteredItems).toHaveLength(27);
    expect(unfilteredItems.slice(heading6Index + 1, heading6Index + 4).map((item) => item.id)).toEqual([
      "current-date",
      "current-time",
      "current-date-time",
    ]);
  });

  test("searches localized labels and aliases", () => {
    expect(filterSlashCommandItems(items, "AI").map((item) => item.id)).toEqual(["ai"]);
    expect(filterSlashCommandItems(items, "待办").map((item) => item.id)).toEqual(["task-list"]);
    expect(filterSlashCommandItems(items, "h2").map((item) => item.id)).toEqual(["heading-2"]);
    expect(filterSlashCommandItems(items, "h5").map((item) => item.id)).toEqual(["heading-5"]);
    expect(filterSlashCommandItems(items, "今天").map((item) => item.id)).toEqual(["current-date"]);
    expect(filterSlashCommandItems(items, "timestamp").map((item) => item.id)).toEqual(["current-date-time"]);
  });

  test("falls back to full pinyin and initials", async () => {
    expect(await search("biaoge")).toEqual(["table"]);
    expect(await search("daimakuai")).toEqual(["code-block"]);
    expect(await search("bg")).toEqual(["table"]);
    expect(await search("DM")).toEqual(["code-block"]);
    expect(await search("db")).toEqual(["task-list"]);
    expect(await search("bt2")).toEqual(["heading-2"]);
    expect(await search("zzz")).toEqual([]);
  });

  test("keeps literal results and order when pinyin would match more", async () => {
    for (const query of ["", "li", "ti", "ma", "表格"]) {
      expect(await search(query)).toEqual(filterSlashCommandItems(items, query).map((item) => item.id));
    }
    // A single letter such as the "z" in zhengwen and zhedie is too broad for pinyin.
    expect(await search("z")).toEqual([]);
  });

  test("assigns every item a unique lowercase slash command alias", () => {
    expect(items.map((item) => item.command)).toEqual([
      "ai",
      "text",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "date",
      "time",
      "datetime",
      "bullet",
      "numbered",
      "task",
      "quote",
      "code",
      "divider",
      "fold",
      "table",
      "math",
      "equation",
      "upload",
      "record",
      "note",
      "link",
      "bookmark",
      "draw",
    ]);
    expect(items.every((item) => /^[a-z][a-z0-9]*$/.test(item.command))).toBe(true);
    expect(new Set(items.map((item) => item.command)).size).toBe(items.length);
    expect(filterSlashCommandItems(items, "折叠").map((item) => item.id)).toEqual(["fold"]);
    expect(filterSlashCommandItems(items, "collapse").map((item) => item.id)).toEqual(["fold"]);
    expect(filterSlashCommandItems(items, "table").map((item) => item.id)).toEqual(["table"]);
    expect(filterSlashCommandItems(items, "task").map((item) => item.id)).toEqual(["task-list"]);
    expect(filterSlashCommandItems(items, "公式").map((item) => item.id)).toEqual(["inline-math", "block-math"]);
    expect(filterSlashCommandItems(items, "equation").map((item) => item.id)).toEqual(["block-math"]);
    expect(filterSlashCommandItems(items, "卡片").map((item) => item.id)).toEqual(["note-link", "bookmark-card"]);
    expect(filterSlashCommandItems(items, "card").map((item) => item.id)).toEqual(["note-link", "bookmark-card"]);
    expect(filterSlashCommandItems(items, "手写").map((item) => item.id)).toEqual(["embedded-whiteboard"]);
    expect(filterSlashCommandItems(items, "draw").map((item) => item.id)).toEqual(["embedded-whiteboard"]);
    expect(filterSlashCommandItems(items, "书签").map((item) => item.id)).toEqual(["bookmark-card"]);
    expect(filterSlashCommandItems(items, "bookmark").map((item) => item.id)).toEqual(["bookmark-card"]);
    expect(filterSlashCommandItems(items, "录音").map((item) => item.id)).toEqual(["voice-recording"]);
    expect(filterSlashCommandItems(items, "record").map((item) => item.id)).toEqual(["voice-recording"]);
  });

  test("formats local date and time as stable static text", () => {
    const date = new Date(2026, 0, 2, 3, 4, 5);

    expect(formatCurrentDate(date)).toBe("2026-01-02");
    expect(formatCurrentTime(date)).toBe("03:04");
    expect(formatCurrentDateTime(date)).toBe("2026-01-02 03:04");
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

    test("scrolls selected command item (and first-in-group heading) into view on ArrowDown/ArrowUp without jumping on hover", async () => {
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
        scrolled.push({
          value: this.getAttribute("data-value"),
          heading: this.hasAttribute("cmdk-group-heading") ? this.textContent : null,
          options,
        });
      };

      const menuRef = createRef();
      const executed = [];
      const container = window.document.getElementById("root");
      root = createRoot(container);

      const flushFrame = () => act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await act(async () => {
        root.render(createElement(SlashCommandMenu, {
          ref: menuRef,
          items,
          command: (item) => executed.push(item.id),
          labels,
        }));
      });
      await flushFrame();
      scrolled.length = 0;

      // ArrowDown from "ai" (index 0) to "paragraph" (first item in "basic" group)
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowDown" } })).toBe(true);
      });
      await flushFrame();
      expect(scrolled).toEqual([
        { value: null, heading: "基本区块", options: { block: "nearest" } },
        { value: "paragraph", heading: null, options: { block: "nearest" } },
      ]);

      // ArrowUp wraps to the last item ("embedded-whiteboard")
      scrolled.length = 0;
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      await flushFrame();
      expect(scrolled.at(-1)).toEqual({ value: "embedded-whiteboard", heading: null, options: { block: "nearest" } });

      // Pointer hover (pointermove) selects an item without triggering scrollIntoView
      scrolled.length = 0;
      const heading3 = container.querySelector('[cmdk-item][data-value="heading-3"]');
      await act(async () => {
        heading3.dispatchEvent(new window.Event("pointermove", { bubbles: true }));
      });
      await flushFrame();
      expect(scrolled).toEqual([]);

      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "Enter" } })).toBe(true);
      });
      expect(executed).toEqual(["heading-3"]);
    });

    test("ignores stationary scroll-induced pointermove during ArrowUp navigation until the pointer actually moves", async () => {
      const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
      Object.defineProperty(window.document, "activeElement", { configurable: true, value: window.document.body });
      globalThis.window = window;
      globalThis.document = window.document;
      globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
      window.Element.prototype.scrollIntoView = () => {};

      const menuRef = createRef();
      const executed = [];
      const container = window.document.getElementById("root");
      root = createRoot(container);

      const dispatchPointerMove = (target, clientX, clientY) => {
        const event = new window.Event("pointermove", { bubbles: true });
        Object.defineProperty(event, "clientX", { value: clientX });
        Object.defineProperty(event, "clientY", { value: clientY });
        target.dispatchEvent(event);
      };

      await act(async () => {
        root.render(createElement(SlashCommandMenu, {
          ref: menuRef,
          items,
          command: (item) => executed.push(item.id),
          labels,
        }));
      });

      // Hover the bottom item ("embedded-whiteboard") at (120, 320), then navigate up.
      const bottomItem = container.querySelector('[cmdk-item][data-value="embedded-whiteboard"]');
      const bookmarkCard = container.querySelector('[cmdk-item][data-value="bookmark-card"]');
      const externalLink = container.querySelector('[cmdk-item][data-value="external-link"]');
      await act(async () => {
        dispatchPointerMove(bottomItem, 120, 320);
      });
      expect(bottomItem.getAttribute("aria-selected")).toBe("true");

      // ArrowUp moves to "bookmark-card", then to "external-link".
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      expect(externalLink.getAttribute("aria-selected")).toBe("true");

      // Simulate Chromium dispatching a synthetic pointermove at the stationary cursor (120, 320)
      // when scrolling shifts the formerly second-to-last visible item ("bookmark-card") under it.
      await act(async () => {
        dispatchPointerMove(bookmarkCard, 120, 320);
      });
      expect(externalLink.getAttribute("aria-selected")).toBe("true");

      // Genuine pointer motion to (124, 290) unlocks pointer selection and selects the hovered item.
      await act(async () => {
        dispatchPointerMove(bookmarkCard, 124, 290);
      });
      expect(bookmarkCard.getAttribute("aria-selected")).toBe("true");

      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "Enter" } })).toBe(true);
      });
      expect(executed).toEqual(["bookmark-card"]);
    });

    test("ignores initial synthetic pointermove right after keyboard navigation when no prior pointer position existed", async () => {
      const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
      Object.defineProperty(window.document, "activeElement", { configurable: true, value: window.document.body });
      globalThis.window = window;
      globalThis.document = window.document;
      globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
      window.Element.prototype.scrollIntoView = () => {};

      const menuRef = createRef();
      const executed = [];
      const container = window.document.getElementById("root");
      root = createRoot(container);

      const dispatchPointerMove = (target, clientX, clientY) => {
        const event = new window.Event("pointermove", { bubbles: true });
        Object.defineProperty(event, "clientX", { value: clientX });
        Object.defineProperty(event, "clientY", { value: clientY });
        target.dispatchEvent(event);
      };

      await act(async () => {
        root.render(createElement(SlashCommandMenu, {
          ref: menuRef,
          items,
          command: (item) => executed.push(item.id),
          labels,
        }));
      });

      // Press ArrowUp directly from the top item without moving the mouse first.
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });
      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "ArrowUp" } })).toBe(true);
      });

      const bookmarkCard = container.querySelector('[cmdk-item][data-value="bookmark-card"]');
      const heading2 = container.querySelector('[cmdk-item][data-value="heading-2"]');
      expect(bookmarkCard.getAttribute("aria-selected")).toBe("true");

      // First stationary synthetic pointermove after scroll must not hijack selection.
      await act(async () => {
        dispatchPointerMove(heading2, 80, 180);
      });
      await act(async () => {
        dispatchPointerMove(heading2, 80, 180);
      });
      expect(bookmarkCard.getAttribute("aria-selected")).toBe("true");

      await act(async () => {
        expect(menuRef.current.onKeyDown({ event: { key: "Enter" } })).toBe(true);
      });
      expect(executed).toEqual(["bookmark-card"]);
    });

    test("mounts the / slash command popup wrapper with z-50 above backdrop-filter panels", async () => {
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
        extensions: [StarterKit, createSlashCommandExtension({
          actions: {
            openAiAssistant: () => {},
            openMathFormula: () => {},
            openAttachmentPicker: () => {},
            startVoiceRecording: () => {},
            openNoteLinkPicker: () => {},
            openExternalLinkPicker: () => {},
            insertEmbeddedWhiteboard: () => {},
          },
          getLabels: () => labels,
        })],
        content: "<p></p>",
      });
      editor.view.coordsAtPos = () => ({ top: 10, bottom: 28, left: 20, right: 20 });

      try {
        await act(async () => {
          editor.commands.insertContent("/");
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

    test("runs no command on Enter until search results arrive", async () => {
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
      window.Element.prototype.scrollIntoView = () => {};
      ensureTestWindowDom();

      const editor = new Editor({
        injectCSS: false,
        extensions: [StarterKit, createSlashCommandExtension({ actions: { openAi: () => {} }, getLabels: () => labels })],
      });
      root = createRoot(window.document.getElementById("root"));
      const typeText = (text) => act(async () => {
        editor.commands.insertContent(text);
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      const pressEnter = () => act(async () => {
        editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, { key: "Enter" }));
      });
      const menuItems = () => [...window.document.querySelectorAll("[cmdk-item]")].map((item) => item.getAttribute("data-value"));
      const { updateProps } = ReactRenderer.prototype;
      let updateSpy;

      try {
        await search("dm"); // Load pinyin up front so the waits below stay short.
        await act(async () => root.render(createElement(EditorContent, { editor })));
        editor.view.coordsAtPos = () => ({ top: 10, bottom: 28, left: 20, right: 20 });
        await typeText("/");
        expect(menuItems()).toHaveLength(27);

        // Hold back search results, as on a slow connection.
        updateSpy = spyOn(ReactRenderer.prototype, "updateProps").mockImplementation(function (props) {
          if (props.loading) updateProps.call(this, props);
        });
        await typeText("d");
        await typeText("m");
        await pressEnter();
        // The key falls through to the editor and only starts a new line.
        expect(editor.getText()).toBe("/dm\n\n");

        updateSpy.mockRestore();
        await typeText("/dm");
        expect(menuItems()).toEqual(["code-block"]);
        await pressEnter();
        expect(editor.getJSON().content[1].type).toBe("codeBlock");
      } finally {
        updateSpy?.mockRestore();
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
