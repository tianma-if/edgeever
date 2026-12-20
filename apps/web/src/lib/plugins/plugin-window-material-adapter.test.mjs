import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { restoreTestGlobal } from "../restore-test-global.mjs";

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const originalMutationObserver = globalThis.MutationObserver;

const values = new Map();
const styles = new Map();
const eventListeners = new Map();
let isDark = false;
let observerCallback = null;

const stubWindow = {
  location: { href: "https://edgeever.example/settings" },
  localStorage: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    get length() { return values.size; },
    key: (index) => [...values.keys()][index] ?? null,
  },
  addEventListener: (name, listener) => eventListeners.set(name, listener),
  removeEventListener: (name) => eventListeners.delete(name),
};
globalThis.window = stubWindow;

const stubDocument = {
  documentElement: {
    classList: { contains: (name) => name === "dark" && isDark },
    dataset: {},
    style: {
      setProperty: (key, value) => styles.set(key, value),
      removeProperty: (key) => styles.delete(key),
    },
    removeAttribute: () => {},
  },
};
globalThis.document = stubDocument;

const StubMutationObserver = class {
  constructor(callback) {
    observerCallback = callback;
  }
  observe() {}
  disconnect() {}
};
globalThis.MutationObserver = StubMutationObserver;

const {
  PluginWindowMaterialRegistry,
  createDesktopWindowMaterialAdapter,
} = await import("./plugin-window-material-adapter.ts");
const { EdgeEverPluginHost } = await import("./plugin-host.ts");

afterAll(() => {
  restoreTestGlobal("window", originalWindow, stubWindow);
  restoreTestGlobal("document", originalDocument, stubDocument);
  restoreTestGlobal("MutationObserver", originalMutationObserver, StubMutationObserver);
});

beforeEach(() => {
  values.clear();
  styles.clear();
  eventListeners.clear();
  isDark = false;
  observerCallback = null;
  globalThis.document.documentElement.dataset = {};
});

describe("createDesktopWindowMaterialAdapter", () => {
  test("returns undefined when desktop bridge is unavailable or lacks material IPC", () => {
    expect(createDesktopWindowMaterialAdapter(undefined)).toBeUndefined();
    expect(createDesktopWindowMaterialAdapter({ isAvailable: false })).toBeUndefined();
    expect(createDesktopWindowMaterialAdapter({ isAvailable: true })).toBeUndefined();
  });

  test("delegates to desktop bridge and degrades safely on IPC errors", async () => {
    const applied = [];
    const adapter = createDesktopWindowMaterialAdapter({
      isAvailable: true,
      windowMaterialCapabilities: async () => ({
        platform: "darwin",
        supportsMaterial: true,
        materials: ["none", "glass", "mica", "sidebar", "hud"],
      }),
      setWindowMaterial: async (input) => {
        applied.push(input);
        return {
          applied: true,
          material: input?.material ?? "none",
          transparentBackground: input?.transparentBackground === true,
        };
      },
    });
    expect(await adapter.getCapabilities()).toEqual({
      platform: "darwin",
      supportsMaterial: true,
      materials: ["none", "glass", "mica", "sidebar", "hud"],
    });
    expect(await adapter.apply({ material: "glass", transparentBackground: true, appearance: "dark" })).toEqual({
      applied: true,
      material: "glass",
      transparentBackground: true,
    });
    expect(applied).toEqual([{ material: "glass", transparentBackground: true, appearance: "dark" }]);

    const failingAdapter = createDesktopWindowMaterialAdapter({
      isAvailable: true,
      windowMaterialCapabilities: async () => { throw new Error("ipc failed"); },
      setWindowMaterial: async () => { throw new Error("ipc failed"); },
    });
    expect(await failingAdapter.getCapabilities()).toEqual({
      platform: "web",
      supportsMaterial: false,
      materials: ["none"],
    });
    expect(await failingAdapter.apply({ material: "glass", transparentBackground: true, appearance: "light" })).toEqual({
      applied: false,
      material: "none",
      transparentBackground: false,
    });
  });
});

describe("PluginWindowMaterialRegistry", () => {
  test("stacks plugin ownership, syncs root dataset and appearance, and resets on clear/dispose", async () => {
    const calls = [];
    const registry = new PluginWindowMaterialRegistry({
      getCapabilities: async () => ({
        platform: "darwin",
        supportsMaterial: true,
        materials: ["none", "glass", "mica", "sidebar", "hud"],
      }),
      apply: async (input) => {
        calls.push(input);
        return {
          applied: true,
          material: input.material,
          transparentBackground: input.material !== "none" && input.transparentBackground,
        };
      },
    });

    // No-op when idle
    await registry.syncAppearance("dark");
    await registry.dispose("dark");
    expect(calls).toEqual([]);

    expect(await registry.setForPlugin("plugin-a", { material: "mica", transparentBackground: false }, "light")).toEqual({
      applied: true,
      material: "mica",
      transparentBackground: false,
    });
    expect(globalThis.document.documentElement.dataset.edgeeverWindowMaterial).toBe("mica");
    expect(globalThis.document.documentElement.dataset.edgeeverWindowTransparent).toBeUndefined();

    expect(await registry.setForPlugin("plugin-b", { material: "glass" }, "light")).toEqual({
      applied: true,
      material: "glass",
      transparentBackground: true,
    });
    expect(globalThis.document.documentElement.dataset.edgeeverWindowMaterial).toBe("glass");
    expect(globalThis.document.documentElement.dataset.edgeeverWindowTransparent).toBe("true");

    await registry.syncAppearance("dark");
    expect(calls.at(-1)).toEqual({ material: "glass", transparentBackground: true, appearance: "dark" });

    // Clearing plugin-b falls back to plugin-a ("mica")
    await registry.clearForPlugin("plugin-b", "dark");
    expect(calls.at(-1)).toEqual({ material: "mica", transparentBackground: false, appearance: "dark" });
    expect(globalThis.document.documentElement.dataset.edgeeverWindowMaterial).toBe("mica");
    expect(globalThis.document.documentElement.dataset.edgeeverWindowTransparent).toBeUndefined();

    // Clearing plugin-a resets to opaque none
    await registry.clearForPlugin("plugin-a", "dark");
    expect(calls.at(-1)).toEqual({ material: "none", transparentBackground: false, appearance: "dark" });
    expect(globalThis.document.documentElement.dataset.edgeeverWindowMaterial).toBeUndefined();
    expect(globalThis.document.documentElement.dataset.edgeeverWindowTransparent).toBeUndefined();
  });

  test("rejects unsupported options and drops entries on unsupported hosts", async () => {
    const registry = new PluginWindowMaterialRegistry(undefined);
    expect(await registry.getCapabilities()).toEqual({
      platform: "web",
      supportsMaterial: false,
      materials: ["none"],
    });
    expect(() => registry.setForPlugin("plugin-a", { material: "acrylic" }, "light")).toThrow("Unsupported plugin window material");
    expect(() => registry.setForPlugin("plugin-a", { material: "glass", transparentBackground: "yes" }, "light")).toThrow("transparentBackground");

    expect(await registry.setForPlugin("plugin-a", { material: "glass" }, "light")).toEqual({
      applied: false,
      material: "none",
      transparentBackground: false,
    });
    expect(globalThis.document.documentElement.dataset.edgeeverWindowMaterial).toBeUndefined();
  });
});

describe("EdgeEverPluginHost window material lifecycle", () => {
  test("exposes context.ui.window, syncs appearance changes, and resets on plugin disable", async () => {
    const calls = [];
    const repository = {
      getMemo: async () => ({ memo: { id: "note-1", contentMarkdown: "hello" } }),
      listMemos: async () => ({ memos: [], totalCount: 0, nextCursor: null }),
    };
    const host = new EdgeEverPluginHost({
      repository,
      scope: "window-material-test",
      windowMaterialAdapter: {
        getCapabilities: async () => ({
          platform: "darwin",
          supportsMaterial: true,
          materials: ["none", "glass", "mica", "sidebar", "hud"],
        }),
        apply: async (input) => {
          calls.push(input);
          return {
            applied: true,
            material: input.material,
            transparentBackground: input.material !== "none" && input.transparentBackground,
          };
        },
      },
    });

    const pluginSource = `
      export default {
        async activate(context) {
          const caps = await context.ui.window.getCapabilities();
          if (caps.supportsMaterial) {
            await context.ui.window.setMaterial({ material: "glass" });
          }
        },
      };
    `;
    const entryUrl = `data:text/javascript;base64,${Buffer.from(pluginSource).toString("base64")}`;
    const id = "org.edgeever.liquid-glass-test";
    host.installManifest({
      type: "plugin",
      id,
      name: "Liquid Glass Test",
      version: "1.0.0",
      apiVersion: "2",
      settingsUi: "host",
      entry: entryUrl,
    }, "https://example.org/manifest.json");

    await host.activateEnabled();
    await host.setEnabled(id, true);
    expect(calls).toEqual([{ material: "glass", transparentBackground: true, appearance: "light" }]);
    expect(globalThis.document.documentElement.dataset.edgeeverWindowMaterial).toBe("glass");
    expect(globalThis.document.documentElement.dataset.edgeeverWindowTransparent).toBe("true");

    // Flipping dark mode triggers appearance resync
    isDark = true;
    observerCallback?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.at(-1)).toEqual({ material: "glass", transparentBackground: true, appearance: "dark" });

    // Disabling plugin automatically restores opaque window
    await host.setEnabled(id, false);
    expect(calls.at(-1)).toEqual({ material: "none", transparentBackground: false, appearance: "dark" });
    expect(globalThis.document.documentElement.dataset.edgeeverWindowMaterial).toBeUndefined();
    expect(globalThis.document.documentElement.dataset.edgeeverWindowTransparent).toBeUndefined();

    await host.dispose();
  });
});
