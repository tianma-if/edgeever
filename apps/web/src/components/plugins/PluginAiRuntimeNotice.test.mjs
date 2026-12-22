import { afterEach, describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS, zhCN } from "@edgeever/shared/i18n";
import { AI_SIDEBAR_ADAPTER_KEY, AI_SIDEBAR_SOURCE_KEY } from "@/lib/desktop-acp";
import { PluginAiRuntimeNotice, pluginUsesAiGeneration } from "./PluginAiRuntimeNotice.tsx";

const originalWindow = globalThis.window;

const createStorage = (entries) => {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
};

afterEach(() => {
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

const renderNotice = async (manifest, lng = "zh-CN") => {
  const i18n = createInstance();
  await i18n.init({ lng, resources: { "zh-CN": { translation: zhCN }, "en-US": { translation: enUS } } });
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(I18nextProvider, { i18n }, createElement(PluginAiRuntimeNotice, { manifest })),
    ),
  );
};

const aiManifest = {
  type: "plugin",
  id: "org.edgeever.plugins.ai-memory",
  name: "EdgeEver AI Memory",
  version: "0.2.2",
  apiVersion: "2",
  settingsUi: "host",
  entry: "main.js",
  permissions: ["notes:read", "notes:write", "ai:generate"],
};

const nonAiManifest = {
  ...aiManifest,
  id: "org.edgeever.plugins.todo",
  permissions: ["notes:read"],
};

describe("PluginAiRuntimeNotice", () => {
  test("renders nothing for plugins without ai:generate permission", async () => {
    expect(pluginUsesAiGeneration(nonAiManifest)).toBe(false);
    expect(await renderNotice(nonAiManifest)).toBe("");
  });

  test("shows built-in Agent mode and a link to AI settings", async () => {
    globalThis.window = {
      localStorage: createStorage({ [AI_SIDEBAR_SOURCE_KEY]: "builtin" }),
    };
    const html = await renderNotice(aiManifest, "zh-CN");
    expect(html).toContain("内置 Agent");
    expect(html).toContain("?tab=ai");
  });

  test("shows the selected local ACP Agent when running in desktop local mode", async () => {
    globalThis.window = {
      localStorage: createStorage({
        [AI_SIDEBAR_SOURCE_KEY]: "local",
        [AI_SIDEBAR_ADAPTER_KEY]: "antigravity",
      }),
      edgeeverDesktop: { listAcpAdapters: async () => [] },
    };
    const html = await renderNotice(aiManifest, "zh-CN");
    expect(html).toContain("本机 Agent (ACP) · Antigravity");
    expect(html).toContain("?tab=ai");

    const enHtml = await renderNotice(aiManifest, "en-US");
    expect(enHtml).toContain("Local Agent (ACP) · Antigravity");
  });
});
