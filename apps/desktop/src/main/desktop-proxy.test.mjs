import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
  createDesktopProxyController,
  desktopProxyConfig,
  normalizeDesktopProxyAddress,
  normalizeDesktopProxyBypassRules,
  normalizeDesktopProxyPatch,
  parseDesktopProxyPreference,
} from "./desktop-proxy.mjs";

const createHarness = ({ failWrite = false } = {}) => {
  const files = new Map();
  const applied = [];
  const controller = createDesktopProxyController({
    preferencePath: "/user/desktop-proxy.json",
    readFile: async (path) => {
      if (!files.has(path)) throw new Error("ENOENT");
      return files.get(path);
    },
    writeFile: async (path, content) => {
      if (failWrite) throw new Error("EACCES");
      files.set(path, content);
    },
    rename: async (from, to) => {
      files.set(to, files.get(from));
      files.delete(from);
    },
    unlink: async (path) => {
      files.delete(path);
    },
    applyProxy: (config) => applied.push(config),
  });
  return { files, applied, controller };
};

describe("desktop proxy preference", () => {
  test("normalizes proxy addresses without credentials", () => {
    expect(normalizeDesktopProxyAddress("127.0.0.1:7890")).toBe("127.0.0.1:7890");
    expect(normalizeDesktopProxyAddress("  proxy.local:8080 ")).toBe("proxy.local:8080");
    expect(normalizeDesktopProxyAddress("http://proxy.local:8080")).toBe("proxy.local:8080");
    expect(normalizeDesktopProxyAddress("https://proxy.local:8443")).toBe("https://proxy.local:8443");
    expect(normalizeDesktopProxyAddress("socks5://10.0.0.2:1080")).toBe("socks5://10.0.0.2:1080");
    expect(normalizeDesktopProxyAddress("")).toBeNull();
    expect(normalizeDesktopProxyAddress("host")).toBeNull();
    expect(normalizeDesktopProxyAddress(":8080")).toBeNull();
    expect(normalizeDesktopProxyAddress("host:")).toBeNull();
    expect(normalizeDesktopProxyAddress("host:0")).toBeNull();
    expect(normalizeDesktopProxyAddress("host:65536")).toBeNull();
    expect(normalizeDesktopProxyAddress("host:port")).toBeNull();
    expect(normalizeDesktopProxyAddress("user:pass@host:8080")).toBeNull();
    expect(normalizeDesktopProxyAddress("http://user:pass@host:8080")).toBeNull();
    expect(normalizeDesktopProxyAddress("host:8080/path")).toBeNull();
    expect(normalizeDesktopProxyAddress("host :8080")).toBeNull();
    expect(normalizeDesktopProxyAddress(null)).toBeNull();
  });

  test("normalizes bypass rules by trimming and dropping empties only", () => {
    expect(normalizeDesktopProxyBypassRules(" localhost , 127.0.0.1 ,, <local> ")).toBe(
      "localhost,127.0.0.1,<local>",
    );
    expect(normalizeDesktopProxyBypassRules("")).toBe("");
    expect(normalizeDesktopProxyBypassRules(undefined)).toBeNull();
  });

  test("stored preferences fall back to system when unusable and keep drafts in other modes", () => {
    const fallback = { mode: "system", address: "", bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES };
    expect(parseDesktopProxyPreference(null)).toEqual(fallback);
    expect(parseDesktopProxyPreference({ mode: "nonsense" })).toEqual(fallback);
    expect(parseDesktopProxyPreference({ mode: "custom", address: "broken" })).toEqual(fallback);
    expect(parseDesktopProxyPreference({ mode: "custom", bypassRules: ["x"] })).toEqual(fallback);
    expect(parseDesktopProxyPreference({
      mode: "custom",
      address: "socks5://10.0.0.2:1080",
      bypassRules: " localhost , <local> ,, ",
    })).toEqual({ mode: "custom", address: "socks5://10.0.0.2:1080", bypassRules: "localhost,<local>" });
    // Draft fields stay stored in non-custom modes but remain inert there.
    expect(parseDesktopProxyPreference({ mode: "direct", address: "127.0.0.1:7890" })).toEqual({
      mode: "direct",
      address: "127.0.0.1:7890",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    });
  });

  test("normalizes update patches and rejects unusable custom proxies", () => {
    expect(normalizeDesktopProxyPatch({ mode: "system" })).toEqual({
      mode: "system",
      address: "",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    });
    expect(normalizeDesktopProxyPatch({ mode: "custom", address: "127.0.0.1:7890", bypassRules: "" })).toEqual({
      mode: "custom",
      address: "127.0.0.1:7890",
      bypassRules: "",
    });
    expect(normalizeDesktopProxyPatch({ mode: "custom", address: "broken" })).toBeNull();
    expect(normalizeDesktopProxyPatch({ mode: "custom", address: "127.0.0.1:7890" })).toBeNull();
    expect(normalizeDesktopProxyPatch({ mode: "bogus" })).toBeNull();
    expect(normalizeDesktopProxyPatch(null)).toBeNull();
    expect(normalizeDesktopProxyPatch("custom")).toBeNull();
  });

  test("maps preferences onto session.setProxy configurations", () => {
    expect(desktopProxyConfig({ mode: "system" })).toEqual({ mode: "system" });
    expect(desktopProxyConfig({ mode: "direct" })).toEqual({ mode: "direct" });
    expect(desktopProxyConfig({ mode: "custom", address: "127.0.0.1:7890", bypassRules: "localhost" })).toEqual({
      mode: "fixed_servers",
      proxyRules: "127.0.0.1:7890",
      proxyBypassRules: "localhost",
    });
    // The https:// and socks5:// prefixes must survive into proxyRules so
    // Chromium treats the proxy itself as a TLS or SOCKS5 endpoint.
    expect(desktopProxyConfig({ mode: "custom", address: "https://proxy.local:8443", bypassRules: "" })).toEqual({
      mode: "fixed_servers",
      proxyRules: "https://proxy.local:8443",
      proxyBypassRules: "",
    });
    expect(desktopProxyConfig({ mode: "custom", address: "socks5://10.0.0.2:1080", bypassRules: "" })).toEqual({
      mode: "fixed_servers",
      proxyRules: "socks5://10.0.0.2:1080",
      proxyBypassRules: "",
    });
  });

  test("loads defaults, restores saved proxies, and applies updates to the session", async () => {
    const { files, applied, controller } = createHarness();
    expect(await controller.load()).toEqual({
      mode: "system",
      address: "",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    });
    expect(applied).toEqual([{ mode: "system" }]);

    files.set(
      "/user/desktop-proxy.json",
      JSON.stringify({ mode: "custom", address: "127.0.0.1:7890", bypassRules: " localhost ,<local>" }),
    );
    expect(await controller.load()).toEqual({
      mode: "custom",
      address: "127.0.0.1:7890",
      bypassRules: "localhost,<local>",
    });
    expect(applied.at(-1)).toEqual({
      mode: "fixed_servers",
      proxyRules: "127.0.0.1:7890",
      proxyBypassRules: "localhost,<local>",
    });

    const updated = await controller.update({ mode: "direct", address: "127.0.0.1:7890" });
    expect(updated).toEqual({
      mode: "direct",
      address: "127.0.0.1:7890",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    });
    expect(JSON.parse(files.get("/user/desktop-proxy.json"))).toEqual(updated);
    expect(applied.at(-1)).toEqual({ mode: "direct" });
  });

  test("recovers from broken preference files with the system default", async () => {
    const applied = [];
    // Feed a controller whose readFile returns corrupted JSON.
    const files = new Map([["/user/desktop-proxy.json", "{not json"]]);
    const broken = createDesktopProxyController({
      preferencePath: "/user/desktop-proxy.json",
      readFile: async (path) => {
        if (!files.has(path)) throw new Error("ENOENT");
        return files.get(path);
      },
      writeFile: async () => {},
      rename: async () => {},
      unlink: async () => {},
      applyProxy: (config) => applied.push(config),
    });
    expect(await broken.load()).toEqual({
      mode: "system",
      address: "",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    });
    expect(applied).toEqual([{ mode: "system" }]);
  });

  test("reports invalid patches and persistence failures without changing the session", async () => {
    const { files, applied, controller } = createHarness({ failWrite: true });
    await controller.load();

    const invalid = await controller.update({ mode: "custom", address: "broken" });
    expect(invalid).toEqual({
      mode: "system",
      address: "",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
      error: "invalid",
    });
    expect(applied).toEqual([{ mode: "system" }]);

    const saveFailed = await controller.update({
      mode: "custom",
      address: "127.0.0.1:7890",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    });
    expect(saveFailed).toEqual({
      mode: "system",
      address: "",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
      error: "saveFailed",
    });
    expect(controller.current()).toEqual({
      mode: "system",
      address: "",
      bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    });
    expect(files.has("/user/desktop-proxy.json.tmp")).toBe(false);
    expect(applied).toEqual([{ mode: "system" }]);
  });

  test("waits for session.setProxy before load and update resolve", async () => {
    const files = new Map();
    const applied = [];
    // Two one-shot gates: each applyProxy call blocks until its gate is
    // released, letting the test observe that load()/update() stay pending.
    const releases = [];
    const gate = () => new Promise((resolve) => releases.push(resolve));
    const gates = [gate(), gate()];
    let call = 0;
    const controller = createDesktopProxyController({
      preferencePath: "/user/desktop-proxy.json",
      readFile: async (path) => {
        if (!files.has(path)) throw new Error("ENOENT");
        return files.get(path);
      },
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      rename: async (from, to) => {
        files.set(to, files.get(from));
        files.delete(from);
      },
      unlink: async (path) => {
        files.delete(path);
      },
      applyProxy: async (config) => {
        await gates[Math.min(call++, gates.length - 1)];
        applied.push(config);
      },
    });

    const loadPromise = controller.load();
    let loadResolved = false;
    void loadPromise.then(() => {
      loadResolved = true;
    });
    await Promise.resolve();
    expect(loadResolved).toBe(false);
    releases.shift()();
    await loadPromise;
    expect(applied).toEqual([{ mode: "system" }]);

    const updatePromise = controller.update({
      mode: "custom",
      address: "https://proxy.local:8443",
      bypassRules: "",
    });
    let updateResolved = false;
    void updatePromise.then(() => {
      updateResolved = true;
    });
    await Promise.resolve();
    expect(updateResolved).toBe(false);
    releases.shift()();
    const updated = await updatePromise;
    expect(updated.mode).toBe("custom");
    expect(files.get("/user/desktop-proxy.json")).toContain("https://proxy.local:8443");
    expect(applied).toEqual([
      { mode: "system" },
      { mode: "fixed_servers", proxyRules: "https://proxy.local:8443", proxyBypassRules: "" },
    ]);
  });
});

describe("desktop proxy wiring", () => {
  test("main, preload, settings item, and preferences share proxy wiring", () => {
    const main = readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
    const preload = readFileSync(new URL("../preload/index.cjs", import.meta.url), "utf8");
    const settings = readFileSync(new URL("../../../web/src/components/settings/ProxySettingsItem.tsx", import.meta.url), "utf8");
    const preferences = readFileSync(new URL("../../../web/src/components/settings/PreferenceCard.tsx", import.meta.url), "utf8");
    const types = readFileSync(new URL("../../../web/src/vite-env.d.ts", import.meta.url), "utf8");

    expect(main).toContain("createDesktopProxyController");
    expect(main).toContain('join(app.getPath("userData"), "desktop-proxy.json")');
    expect(main).toContain("desktop-proxy.load-failed");
    // electron-updater requests its own partition session, so the wiring must
    // cover it alongside the default session.
    expect(main).toContain("session.defaultSession.setProxy(config)");
    expect(main).toContain("autoUpdater.netSession.setProxy(config)");
    expect(main).toContain('ipcMain.handle("desktop:proxy-preference"');
    expect(main).toContain('ipcMain.handle("desktop:set-proxy-preference"');
    expect(preload).toContain('proxyPreference: () => ipcRenderer.invoke("desktop:proxy-preference")');
    expect(preload).toContain('setProxyPreference: (patch) => ipcRenderer.invoke("desktop:set-proxy-preference", patch)');
    expect(settings).toContain('t("settings.proxy.title")');
    expect(settings).toContain("window.edgeeverDesktop?.proxyPreference");
    expect(settings).toContain("bridge.setProxyPreference({ mode: nextMode, address: addressDraft, bypassRules: bypassDraft })");
    expect(settings).toContain('t("settings.proxy.modeSystem")');
    expect(settings).toContain('t("settings.proxy.modeCustom")');
    expect(settings).toContain('t("settings.proxy.modeDirect")');
    expect(preferences).toContain("<ProxySettingsItem />");
    expect(types).toContain("DesktopProxyPreferenceState");
    expect(types).toContain('setProxyPreference(patch: {');
  });
});
