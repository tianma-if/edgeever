import { afterEach, describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { parseHTML } from "linkedom";
import {
  DETAILS_EDITOR_CSS,
  DETAILS_RAIL_CLASS,
  createEdgeEverDetailsExtensions,
  flattenDetailsForLinearHtml,
  resolveDetailsCollapseTargetScrollTop,
  scrollDetailsIntoViewAfterCollapse,
  wrapDetailsContentHtml,
} from "./details.ts";

const DOM_GLOBAL_KEYS = [
  "window",
  "document",
  "HTMLElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "KeyboardEvent",
  "MutationObserver",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "getComputedStyle",
];

const installDomGlobals = () => {
  const originals = new Map(
    DOM_GLOBAL_KEYS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  const parsed = parseHTML("<!doctype html><html><body></body></html>");
  const win = parsed.window;
  const assign = (key, value) => {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  };
  assign("window", win);
  assign("document", parsed.document);
  assign("HTMLElement", win.HTMLElement);
  assign("Element", win.Element);
  assign("Node", win.Node);
  assign("Event", win.Event);
  assign("MouseEvent", win.MouseEvent);
  assign("KeyboardEvent", win.KeyboardEvent);
  assign("MutationObserver", win.MutationObserver);
  assign("requestAnimationFrame", () => 0);
  assign("cancelAnimationFrame", () => {});
  assign("getComputedStyle", (el) => ({
    overflowY: el.style?.overflowY || "visible",
    getPropertyValue: (prop) => (prop === "overflow-y" ? el.style?.overflowY || "visible" : ""),
  }));

  return () => {
    for (const [key, descriptor] of originals) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  };
};

describe("details HTML helpers", () => {
  test("wraps GitHub details bodies for the TipTap schema", () => {
    if (typeof DOMParser === "undefined") return;

    const wrapped = wrapDetailsContentHtml(
      `<details><summary>图</summary><img src="https://example.com/a.png" alt="pic"></details>`,
    );
    expect(wrapped).toContain('data-type="detailsContent"');
    expect(wrapped).toContain("<summary>图</summary>");
    expect(wrapped).toContain('src="https://example.com/a.png"');
  });

  test("pastes a remote video inside details as an attachment the player already knows", () => {
    if (typeof DOMParser === "undefined") return;

    const wrapped = wrapDetailsContentHtml(
      `<details><summary>片段</summary><video src="https://cdn.example.com/clip.mp4" controls width="45%"></video></details>`,
    );
    expect(wrapped).toContain('data-type="edgeever-file-attachment"');
    expect(wrapped).toContain('data-file-url="https://cdn.example.com/clip.mp4"');
    expect(wrapped).toContain('data-file-mime-type="video/mp4"');
    expect(wrapped).not.toContain("<video");
    expect(wrapped).not.toContain('width="45%"');
  });

  test("unwraps details to a visible title for linear HTML sinks", () => {
    if (typeof DOMParser === "undefined") return;

    const root = new DOMParser().parseFromString(
      `<details><summary>提示</summary><div data-type="detailsContent"><p>hidden</p></div></details>`,
      "text/html",
    ).body;
    flattenDetailsForLinearHtml(root);
    expect(root.querySelector("details")).toBeNull();
    expect(root.textContent).toContain("提示");
    expect(root.textContent).toContain("hidden");
  });
});

describe("details editor chrome", () => {
  test("keeps a collapsed fold as a disclosure line instead of a filled card", () => {
    expect(DETAILS_EDITOR_CSS).toContain("width: 1.6em");
    expect(DETAILS_EDITOR_CSS).toContain("height: 1.6em");
    expect(DETAILS_EDITOR_CSS).toContain("align-items: center");
    expect(DETAILS_EDITOR_CSS).toContain("justify-content: center");
    expect(DETAILS_EDITOR_CSS).toContain("display: none !important");
    expect(DETAILS_EDITOR_CSS).toContain("font-weight: 500");
    expect(DETAILS_EDITOR_CSS).not.toContain("border-radius: 10px");
    expect(DETAILS_EDITOR_CSS).not.toContain("border-left: 2px solid");
    expect(DETAILS_EDITOR_CSS).toContain(`button.${DETAILS_RAIL_CLASS}`);
  });
});

describe("details collapse rail scroll helpers", () => {
  test("skips scrolling when collapsed details summary is already visible", () => {
    expect(resolveDetailsCollapseTargetScrollTop({
      elementTop: 80,
      elementBottom: 112,
      containerTop: 0,
      containerBottom: 600,
      currentScrollTop: 400,
    })).toBeNull();
  });

  test("scrolls back near the collapsed summary when scrolled below it", () => {
    expect(resolveDetailsCollapseTargetScrollTop({
      elementTop: -820,
      elementBottom: -790,
      containerTop: 40,
      containerBottom: 640,
      currentScrollTop: 1200,
    })).toBe(316);
  });
});

describe("EdgeEverDetails collapse rail NodeView", () => {
  let restoreDom = null;
  afterEach(() => {
    restoreDom?.();
    restoreDom = null;
  });

  test("collapses only the targeted nested details block without touching ancestors or editor content", () => {
    restoreDom = installDomGlobals();

    const host = document.createElement("div");
    document.body.append(host);
    const editor = new Editor({
      element: host,
      extensions: [StarterKit, ...createEdgeEverDetailsExtensions()],
      content: {
        type: "doc",
        content: [
          {
            type: "details",
            content: [
              { type: "detailsSummary", content: [{ type: "text", text: "Outer" }] },
              {
                type: "detailsContent",
                content: [
                  {
                    type: "details",
                    content: [
                      { type: "detailsSummary", content: [{ type: "text", text: "Inner" }] },
                      {
                        type: "detailsContent",
                        content: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });

    try {
      const detailsNodes = Array.from(host.querySelectorAll('[data-type="details"]'));
      expect(detailsNodes).toHaveLength(2);
      const [outer, inner] = detailsNodes;
      const outerToggle = outer.querySelector(":scope > button:not(.edgeever-details-rail)");
      const outerRail = outer.querySelector(`:scope > button.${DETAILS_RAIL_CLASS}`);
      const innerToggle = inner.querySelector(":scope > button:not(.edgeever-details-rail)");
      const innerRail = inner.querySelector(`:scope > button.${DETAILS_RAIL_CLASS}`);

      expect(outerToggle).not.toBeNull();
      expect(outerRail?.hidden).toBe(true);
      expect(innerToggle).not.toBeNull();
      expect(innerRail?.hidden).toBe(true);

      // Expand both outer and inner details.
      outerToggle.click();
      innerToggle.click();
      expect(outer.classList.contains("is-open")).toBe(true);
      expect(inner.classList.contains("is-open")).toBe(true);
      expect(outerRail?.hidden).toBe(false);
      expect(innerRail?.hidden).toBe(false);

      // Clicking the inner rail collapses only the inner details block.
      let parentSawClick = false;
      outer.addEventListener("click", () => {
        parentSawClick = true;
      });
      innerRail.click();
      expect(parentSawClick).toBe(false);
      expect(inner.classList.contains("is-open")).toBe(false);
      expect(outer.classList.contains("is-open")).toBe(true);
      expect(innerRail?.hidden).toBe(true);
      expect(outerRail?.hidden).toBe(false);

      // Clicking the outer rail collapses the outer details block.
      outerRail.click();
      expect(outer.classList.contains("is-open")).toBe(false);
      expect(outerRail?.hidden).toBe(true);
    } finally {
      editor.destroy();
      host.remove();
    }
  });

  test("smoothly scrolls a scrollable ancestor back to a long collapsed details summary", () => {
    restoreDom = installDomGlobals();

    const container = document.createElement("div");
    Object.defineProperty(container, "clientHeight", { value: 500, configurable: true });
    Object.defineProperty(container, "scrollHeight", { value: 2400, configurable: true });
    container.scrollTop = 1400;
    container.style.overflowY = "auto";

    let scrollArgs = null;
    container.scrollTo = (options) => {
      scrollArgs = options;
    };
    container.getBoundingClientRect = () => ({
      top: 40,
      bottom: 540,
      left: 0,
      right: 800,
      width: 800,
      height: 500,
      x: 0,
      y: 40,
      toJSON: () => ({}),
    });

    const details = document.createElement("div");
    details.setAttribute("data-type", "details");
    details.getBoundingClientRect = () => ({
      top: -900,
      bottom: -870,
      left: 0,
      right: 800,
      width: 800,
      height: 30,
      x: 0,
      y: -900,
      toJSON: () => ({}),
    });
    container.append(details);
    document.body.append(container);

    try {
      scrollDetailsIntoViewAfterCollapse(details);
      expect(scrollArgs).toEqual({ top: 436, behavior: "smooth" });
    } finally {
      container.remove();
    }
  });
});
