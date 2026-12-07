import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  applyMenuBarPreferenceToWindow,
  createMenuBarPreferenceController,
  menuBarAutoHideSupported,
  menuBarBrowserWindowOptions,
  normalizeMenuBarPatch,
  parseMenuBarPreference,
} from "./menu-bar-preference.mjs";

const createHarness = ({ platform = "win32", windows = [], failWrite = false } = {}) => {
  const files = new Map();
  const controller = createMenuBarPreferenceController({
    platform,
    preferencePath: "/user/menu-bar.json",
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
    getWindows: () => windows,
  });
  return { files, controller };
};

const createFakeWindow = ({ destroyed = false } = {}) => {
  const calls = [];
  return {
    calls,
    isDestroyed: () => destroyed,
    setAutoHideMenuBar: (value) => calls.push(["setAutoHideMenuBar", value]),
    setMenuBarVisibility: (value) => calls.push(["setMenuBarVisibility", value]),
  };
};

describe("desktop menu bar auto-hide preference", () => {
  test("supports Windows and Linux but not macOS", () => {
    expect(menuBarAutoHideSupported({ platform: "win32" })).toBe(true);
    expect(menuBarAutoHideSupported({ platform: "linux" })).toBe(true);
    expect(menuBarAutoHideSupported({ platform: "darwin" })).toBe(false);
  });

  test("defaults auto-hide to enabled on supported platforms", async () => {
    const win = createFakeWindow();
    const { controller } = createHarness({ platform: "win32", windows: [win] });
    const loaded = await controller.load();
    expect(loaded).toEqual({ supported: true, autoHideMenuBar: true });
    expect(controller.browserWindowOptions()).toEqual({ autoHideMenuBar: true });
    expect(win.calls).toEqual([
      ["setAutoHideMenuBar", true],
      ["setMenuBarVisibility", false],
    ]);
  });

  test("restores saved false preference and applies live updates to all windows", async () => {
    const mainWin = createFakeWindow();
    const noteWin = createFakeWindow();
    const destroyedWin = createFakeWindow({ destroyed: true });
    const { files, controller } = createHarness({
      platform: "win32",
      windows: [mainWin, noteWin, destroyedWin],
    });
    files.set("/user/menu-bar.json", JSON.stringify({ autoHideMenuBar: false }));

    expect(await controller.load()).toEqual({ supported: true, autoHideMenuBar: false });
    expect(controller.browserWindowOptions()).toEqual({ autoHideMenuBar: false });
    expect(mainWin.calls).toEqual([
      ["setAutoHideMenuBar", false],
      ["setMenuBarVisibility", true],
    ]);
    expect(noteWin.calls).toEqual([
      ["setAutoHideMenuBar", false],
      ["setMenuBarVisibility", true],
    ]);
    expect(destroyedWin.calls).toEqual([]);

    const updated = await controller.update({ autoHideMenuBar: true });
    expect(updated).toEqual({ supported: true, autoHideMenuBar: true });
    expect(JSON.parse(files.get("/user/menu-bar.json"))).toEqual({ autoHideMenuBar: true });
    expect(mainWin.calls.slice(-2)).toEqual([
      ["setAutoHideMenuBar", true],
      ["setMenuBarVisibility", false],
    ]);
    expect(noteWin.calls.slice(-2)).toEqual([
      ["setAutoHideMenuBar", true],
      ["setMenuBarVisibility", false],
    ]);
  });

  test("reports persistence failure without mutating saved state", async () => {
    const win = createFakeWindow();
    const { controller } = createHarness({ platform: "win32", windows: [win], failWrite: true });
    await controller.load();
    const result = await controller.update({ autoHideMenuBar: false });
    expect(result).toEqual({ supported: true, autoHideMenuBar: true, error: "saveFailed" });
    expect(controller.current()).toEqual({ supported: true, autoHideMenuBar: true });
  });

  test("ignores macOS windows and invalid patches", async () => {
    const macWin = createFakeWindow();
    const { controller } = createHarness({ platform: "darwin", windows: [macWin] });
    expect(await controller.load()).toEqual({ supported: false, autoHideMenuBar: false });
    expect(controller.browserWindowOptions()).toEqual({});
    applyMenuBarPreferenceToWindow(macWin, controller.current());
    expect(macWin.calls).toEqual([]);
    expect(parseMenuBarPreference(null)).toEqual({ autoHideMenuBar: true });
    expect(normalizeMenuBarPatch({ autoHideMenuBar: "yes" })).toBeNull();
    expect(menuBarBrowserWindowOptions({ supported: false, autoHideMenuBar: true })).toEqual({});
  });
});

describe("desktop menu bar auto-hide wiring", () => {
  test("main, preload, settings item, and preferences share menu bar wiring", () => {
    const main = readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
    const preload = readFileSync(new URL("../preload/index.cjs", import.meta.url), "utf8");
    const settings = readFileSync(new URL("../../../web/src/components/settings/MenuBarSettingsItem.tsx", import.meta.url), "utf8");
    const preferences = readFileSync(new URL("../../../web/src/components/settings/PreferenceCard.tsx", import.meta.url), "utf8");

    expect(main).toContain("createMenuBarPreferenceController");
    expect(main).toContain('ipcMain.handle("desktop:menu-bar"');
    expect(main).toContain('ipcMain.handle("desktop:set-menu-bar"');
    expect(preload).toContain('menuBar: () => ipcRenderer.invoke("desktop:menu-bar")');
    expect(preload).toContain('setMenuBar: (patch) => ipcRenderer.invoke("desktop:set-menu-bar", patch)');
    expect(settings).toContain('t("settings.menuBar.title")');
    expect(settings).toContain("bridge.menuBar()");
    expect(settings).toContain("bridge.setMenuBar(patch)");
    expect(preferences).toContain("<MenuBarSettingsItem />");
  });
});
