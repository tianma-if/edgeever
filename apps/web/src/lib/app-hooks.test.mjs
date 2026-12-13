import { afterAll, describe, expect, test } from "bun:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { useBrowserBackLayer } from "./app-hooks.ts";

const savedGlobals = ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]
  .map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);

afterAll(() => {
  for (const [key, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

describe("browser back layers", () => {
  test("keeps a deferred layer and does not pop twice after a consumed layer", async () => {
    const dom = parseHTML("<html><body><div id='root'></div></body></html>");
    const listeners = new Map();
    const states = [];
    const timers = [];
    const window = {
      document: dom.document,
      Event: dom.window.Event,
      addEventListener: (type, listener) => listeners.set(type, listener),
      removeEventListener: (type) => listeners.delete(type),
      setTimeout: (callback) => {
        timers.push(callback);
        return timers.length;
      },
      clearTimeout: () => {},
      location: { href: "https://notes.example/app" },
      history: {
        state: null,
        pushState(state) {
          this.state = state;
          states.push(state);
        },
        back() {
          backCalls += 1;
        },
      },
    };
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    let backRequests = 0;
    let backCalls = 0;
    const Harness = () => {
      useBrowserBackLayer(true, () => {
        backRequests += 1;
        return false;
      });
      return null;
    };
    const root = createRoot(window.document.getElementById("root"));

    await act(async () => root.render(createElement(Harness)));
    expect(states).toHaveLength(1);

    await act(async () => listeners.get("popstate")?.(new window.Event("popstate")));

    expect(backRequests).toBe(1);
    expect(states).toHaveLength(2);
    expect(states[1].__edgeever_app_back__).toBe(states[0].__edgeever_app_back__);

    await act(async () => root.unmount());
    timers.forEach((callback) => callback());
    backCalls = 0;
    // The fake history does not emit popstate for back(), so consume the
    // suppression marker exactly as the browser would.
    await act(async () => listeners.get("popstate")?.(new window.Event("popstate")));

    let cleanBackRequests = 0;
    const CleanHarness = () => {
      useBrowserBackLayer(true, () => {
        cleanBackRequests += 1;
        return true;
      });
      return null;
    };
    const cleanRoot = createRoot(window.document.getElementById("root"));

    await act(async () => cleanRoot.render(createElement(CleanHarness)));
    await act(async () => listeners.get("popstate")?.(new window.Event("popstate")));
    await act(async () => cleanRoot.unmount());
    timers.forEach((callback) => callback());

    expect(cleanBackRequests).toBe(1);
    expect(backCalls).toBe(0);
  });
});
