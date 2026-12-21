import { afterEach, describe, expect, test } from "bun:test";
import { MOBILE_EDITOR_TOOLBAR_ACTIONS } from "@edgeever/shared/mobile-editor";
import { createToolbarButtonIcon } from "./toolbar-icons.ts";

const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.document = originalDocument;
});

const installMinimalDocument = () => {
  const makeNode = (tagName, namespaceURI = null) => ({
    tagName,
    namespaceURI,
    attributes: {},
    children: [],
    className: "",
    textContent: "",
    setAttribute(key, value) {
      this.attributes[key] = String(value);
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
  });
  globalThis.document = {
    createElement: (tagName) => makeNode(tagName),
    createElementNS: (ns, tagName) => makeNode(tagName, ns),
  };
};

describe("iOS editor toolbar icons", () => {
  test("renders vector SVG or typographic heading badges for every shared action without emoji fallbacks", () => {
    installMinimalDocument();

    for (const { id } of MOBILE_EDITOR_TOOLBAR_ACTIONS) {
      const icon = createToolbarButtonIcon(id);
      if (id === "heading1" || id === "heading2" || id === "heading3") {
        expect(icon.tagName).toBe("span");
        expect(icon.className).toBe("toolbar-text-icon");
        expect(icon.textContent).toBe(id.replace("heading", "H"));
      } else {
        expect(icon.tagName).toBe("svg");
        expect(icon.namespaceURI).toBe("http://www.w3.org/2000/svg");
        expect(icon.attributes.stroke).toBe("currentColor");
        expect(icon.attributes.fill).toBe("none");
        expect(icon.children.length).toBeGreaterThan(0);
      }
    }
  });
});
