import { afterEach, describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n/en-US";
import { zhCN } from "@edgeever/shared/i18n/zh-CN";
import { PluginToolbarMenuBody } from "./PluginToolbarMenu";
import {
  PLUGIN_TOOLBAR_COLLAPSED_GROUPS_CHANGED_EVENT,
  PLUGIN_TOOLBAR_COLLAPSED_GROUPS_STORAGE_KEY,
  readCollapsedPluginGroupIdsPreference,
  resetPluginToolbarStateCacheForTests,
  resolveStoredCollapsedPluginGroupIds,
  toggleCollapsedPluginGroupId,
  writeCollapsedPluginGroupIdsPreference,
} from "./plugin-toolbar-state";

const originalWindow = globalThis.window;

const installWindowMock = ({ throwOnSet = false } = {}) => {
  const storage = new Map();
  const dispatchedEvents = [];
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        if (throwOnSet) throw new Error("storage blocked");
        storage.set(key, String(value));
      },
    },
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  return { storage, dispatchedEvents };
};

afterEach(() => {
  resetPluginToolbarStateCacheForTests();
  if (originalWindow === undefined) {
    delete globalThis.window;
  } else {
    globalThis.window = originalWindow;
  }
});

const StubMenuItem = ({ className, disabled, children }) =>
  createElement("div", { role: "menuitem", className, "data-disabled": disabled ? "true" : undefined }, children);

const StubMenuSeparator = ({ className }) =>
  createElement("div", { role: "separator", className });

const sampleGroups = [
  {
    pluginId: "plugin.alpha",
    name: "Alpha Plugin",
    actions: [
      { type: "command", pluginId: "plugin.alpha", id: "run-sync", title: "Run Sync" },
      { type: "panel", pluginId: "plugin.alpha", id: "dashboard", title: "Open Dashboard" },
    ],
  },
  {
    pluginId: "plugin.beta",
    name: "Beta Plugin",
    actions: [
      { type: "command", pluginId: "plugin.beta", id: "export", title: "Export Notes" },
    ],
  },
];

describe("plugin toolbar state", () => {
  test("parses stored collapsed plugin ids safely and ignores malformed payloads", () => {
    expect(resolveStoredCollapsedPluginGroupIds(null)).toEqual(new Set());
    expect(resolveStoredCollapsedPluginGroupIds("not-json")).toEqual(new Set());
    expect(resolveStoredCollapsedPluginGroupIds(JSON.stringify({ a: true }))).toEqual(new Set());
    expect(resolveStoredCollapsedPluginGroupIds(JSON.stringify(["plugin.a", "", 42, "plugin.b"]))).toEqual(
      new Set(["plugin.a", "plugin.b"]),
    );
  });

  test("persists and toggles collapsed plugin group ids with session fallback when storage throws", () => {
    const { storage, dispatchedEvents } = installWindowMock();
    const initial = readCollapsedPluginGroupIdsPreference();
    expect(initial).toEqual(new Set());

    const collapsed = toggleCollapsedPluginGroupId(initial, "plugin.alpha");
    writeCollapsedPluginGroupIdsPreference(collapsed);
    expect(JSON.parse(storage.get(PLUGIN_TOOLBAR_COLLAPSED_GROUPS_STORAGE_KEY))).toEqual(["plugin.alpha"]);
    expect(readCollapsedPluginGroupIdsPreference()).toEqual(new Set(["plugin.alpha"]));
    expect(dispatchedEvents.at(-1)?.type).toBe(PLUGIN_TOOLBAR_COLLAPSED_GROUPS_CHANGED_EVENT);

    const expanded = toggleCollapsedPluginGroupId(collapsed, "plugin.alpha");
    writeCollapsedPluginGroupIdsPreference(expanded);
    expect(readCollapsedPluginGroupIdsPreference()).toEqual(new Set());

    installWindowMock({ throwOnSet: true });
    writeCollapsedPluginGroupIdsPreference(new Set(["plugin.beta"]));
    expect(readCollapsedPluginGroupIdsPreference()).toEqual(new Set(["plugin.beta"]));
  });
});

describe("PluginToolbarMenu layout and collapsing", () => {
  test("keeps the groups list scrollable and pins the manage entry outside the scroll container", async () => {
    const menuSource = readFileSync(new URL("./PluginToolbarMenu.tsx", import.meta.url), "utf8");
    expect(menuSource).toContain("max-h-[min(calc(var(--radix-dropdown-menu-content-available-height,32rem)-0.5rem),28rem)]");
    expect(menuSource).toContain("flex-col overflow-hidden");
    expect(menuSource).not.toMatch(/\btitle=/);

    for (const [lng, bundle] of [["en-US", enUS], ["zh-CN", zhCN]]) {
      const i18n = createInstance();
      await i18n.init({ lng, resources: { [lng]: { translation: bundle } } });
      const html = renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(PluginToolbarMenuBody, {
            groups: sampleGroups,
            collapsedGroupIds: new Set(["plugin.alpha"]),
            pendingAction: null,
            error: null,
            onToggleGroup() {},
            onRunAction() {},
            onManage() {},
            MenuItem: StubMenuItem,
            MenuSeparator: StubMenuSeparator,
          }),
        ),
      );
      const document = parseHTML(html).document;
      const scrollContainer = document.querySelector("[data-plugin-toolbar-scroll]");
      expect(scrollContainer).not.toBeNull();
      expect(scrollContainer.getAttribute("class")).toContain("overflow-y-auto");
      expect(scrollContainer.getAttribute("class")).toContain("min-h-0");

      const menuItems = [...document.querySelectorAll('[role="menuitem"]')];
      const manageItem = menuItems.find((item) => item.textContent?.includes(bundle.plugins.toolbar.manage));
      expect(manageItem).toBeDefined();
      expect(scrollContainer.contains(manageItem)).toBe(false);
      expect(manageItem.getAttribute("class")).toContain("shrink-0");

      const alphaGroup = document.querySelector('[data-plugin-toolbar-group="plugin.alpha"]');
      const betaGroup = document.querySelector('[data-plugin-toolbar-group="plugin.beta"]');
      const alphaToggle = alphaGroup?.querySelector("button");
      const betaToggle = betaGroup?.querySelector("button");

      expect(alphaToggle?.getAttribute("aria-expanded")).toBe("false");
      expect(alphaToggle?.getAttribute("aria-label")).toBe(
        bundle.plugins.toolbar.expandGroup.replace("{{name}}", "Alpha Plugin"),
      );
      expect(alphaGroup?.textContent).toContain("2");
      expect(alphaGroup?.textContent).not.toContain("Run Sync");
      expect(alphaGroup?.textContent).not.toContain("Open Dashboard");

      expect(betaToggle?.getAttribute("aria-expanded")).toBe("true");
      expect(betaToggle?.getAttribute("aria-label")).toBe(
        bundle.plugins.toolbar.collapseGroup.replace("{{name}}", "Beta Plugin"),
      );
      expect(betaGroup?.textContent).toContain("Export Notes");
    }
  });
});
