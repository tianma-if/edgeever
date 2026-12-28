import { afterEach, describe, expect, test } from "bun:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { DEFAULT_SHORTCUT_SETTINGS } from "../lib/app-helpers.ts";
import { useWorkspaceShortcutsAndBack } from "./useWorkspaceShortcutsAndBack.ts";

const globals = ["window", "document", "Element", "HTMLElement", "IS_REACT_ACT_ENVIRONMENT"];
const originals = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
let root;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

const noop = () => {};
const params = new Proxy({ pendingCatalogTrustPluginIds: [], shortcutSettings: DEFAULT_SHORTCUT_SETTINGS, rightView: "editor" }, {
  get: (known, key) => known[key] ?? (/^(set|handle|clear)/.test(String(key)) ? noop : null),
});

const mount = async () => {
  const { window } = parseHTML(`<html><body>
    <div id="root"></div>
    <button id="list"></button>
    <input id="search">
    <div class="edgeever-whiteboard-canvas"><div class="excalidraw" id="whiteboard" tabindex="0"></div></div>
    <div class="edgeever-diagram-canvas" id="diagram" tabindex="0"></div>
  </body></html>`);
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.Element = window.Element;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let selecting;
  const Harness = () => {
    selecting = useWorkspaceShortcutsAndBack(params).multiSelectKeyDown;
    return null;
  };
  root = createRoot(window.document.getElementById("root"));
  await act(async () => root.render(createElement(Harness)));
  return {
    selecting: () => selecting,
    dispatch: (type, id, init) => act(async () => {
      const event = Object.assign(new window.Event(type, { bubbles: true }), { ctrlKey: false, metaKey: false, ...init });
      window.document.getElementById(id).dispatchEvent(event);
    }),
  };
};

describe("workspace list selection modifier", () => {
  test("Ctrl and Cmd outside an editor arm the note list selection", async () => {
    const app = await mount();
    await app.dispatch("keydown", "list", { key: "Control", ctrlKey: true });
    expect(app.selecting()).toBe(true);
    await app.dispatch("keyup", "list", { key: "Control" });
    expect(app.selecting()).toBe(false);
    await app.dispatch("keydown", "list", { key: "Meta", metaKey: true });
    expect(app.selecting()).toBe(true);
  });

  test.each(["search", "whiteboard", "diagram"])("copy and paste in the %s leave the note list alone", async (id) => {
    const app = await mount();
    await app.dispatch("keydown", id, { key: "Control", ctrlKey: true });
    expect(app.selecting()).toBe(false);
    await app.dispatch("keydown", id, { key: "c", ctrlKey: true });
    expect(app.selecting()).toBe(false);
    await app.dispatch("keyup", id, { key: "c", ctrlKey: true });
    expect(app.selecting()).toBe(false);
  });

  test.each(["whiteboard", "diagram"])("moving focus into the %s ends an armed selection", async (id) => {
    const app = await mount();
    await app.dispatch("keydown", "list", { key: "Control", ctrlKey: true });
    await app.dispatch("focusin", id);
    expect(app.selecting()).toBe(false);
  });
});
