import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createWindowMaterialController,
  getWindowMaterialCapabilities,
  isWindowsBackgroundMaterialSupported,
  normalizeWindowMaterialRequest,
} from "./window-material.mjs";

const createFakeWindow = (overrides = {}) => {
  const calls = [];
  return {
    calls,
    isDestroyed: () => false,
    setBackgroundColor: (value) => calls.push(["setBackgroundColor", value]),
    setVibrancy: (value) => calls.push(["setVibrancy", value]),
    setBackgroundMaterial: (value) => calls.push(["setBackgroundMaterial", value]),
    ...overrides,
  };
};

describe("window material capabilities and validation", () => {
  test("detects Windows 11 22H2+ support from OS release", () => {
    expect(isWindowsBackgroundMaterialSupported("10.0.22621")).toBe(true);
    expect(isWindowsBackgroundMaterialSupported("10.0.26100")).toBe(true);
    expect(isWindowsBackgroundMaterialSupported("11.0.1000")).toBe(true);
    expect(isWindowsBackgroundMaterialSupported("10.0.22000")).toBe(false);
    expect(isWindowsBackgroundMaterialSupported("10.0.19045")).toBe(false);
    expect(isWindowsBackgroundMaterialSupported("")).toBe(false);
  });

  test("reports platform capabilities conservatively", () => {
    expect(getWindowMaterialCapabilities({ platform: "darwin", osRelease: "24.0.0" })).toEqual({
      platform: "darwin",
      supportsMaterial: true,
      materials: ["none", "glass", "mica", "sidebar", "hud"],
    });
    expect(getWindowMaterialCapabilities({ platform: "win32", osRelease: "10.0.22621" })).toEqual({
      platform: "win32",
      supportsMaterial: true,
      materials: ["none", "glass", "mica", "sidebar", "hud"],
    });
    expect(getWindowMaterialCapabilities({ platform: "win32", osRelease: "10.0.19045" })).toEqual({
      platform: "win32",
      supportsMaterial: false,
      materials: ["none"],
    });
    expect(getWindowMaterialCapabilities({ platform: "linux", osRelease: "6.8.0" })).toEqual({
      platform: "linux",
      supportsMaterial: false,
      materials: ["none"],
    });
  });

  test("normalizes requests and rejects unknown materials", () => {
    expect(normalizeWindowMaterialRequest(null)).toEqual({
      material: "none",
      transparentBackground: false,
      appearance: null,
    });
    expect(normalizeWindowMaterialRequest({ material: "glass", appearance: "dark" })).toEqual({
      material: "glass",
      transparentBackground: true,
      appearance: "dark",
    });
    expect(normalizeWindowMaterialRequest({ material: "mica", transparentBackground: false })).toEqual({
      material: "mica",
      transparentBackground: false,
      appearance: null,
    });
    expect(normalizeWindowMaterialRequest({ material: "none", transparentBackground: true })).toEqual({
      material: "none",
      transparentBackground: false,
      appearance: null,
    });
    expect(normalizeWindowMaterialRequest({ material: "under-window" })).toBeNull();
    expect(normalizeWindowMaterialRequest({ material: "glass", transparentBackground: "yes" })).toBeNull();
    expect(normalizeWindowMaterialRequest("glass")).toBeNull();
  });
});

describe("createWindowMaterialController", () => {
  test("applies macOS vibrancy, syncs nativeTheme, and resets cleanly", () => {
    const win = createFakeWindow();
    const nativeTheme = { themeSource: "system", shouldUseDarkColors: false };
    const controller = createWindowMaterialController({
      platform: "darwin",
      osRelease: "24.4.0",
      nativeTheme,
      getMainWindow: () => win,
    });

    // Reset before activation is a no-op so normal users see zero side effects.
    expect(controller.reset()).toBe(false);
    expect(win.calls).toEqual([]);

    expect(controller.apply({ material: "glass", appearance: "dark" })).toEqual({
      applied: true,
      material: "glass",
      transparentBackground: true,
    });
    expect(nativeTheme.themeSource).toBe("dark");
    expect(win.calls).toEqual([
      ["setBackgroundColor", "#00000000"],
      ["setVibrancy", "under-window"],
    ]);
    expect(controller.isActive()).toBe(true);

    win.calls.length = 0;
    expect(controller.apply({ material: "sidebar", transparentBackground: false, appearance: "light" })).toEqual({
      applied: true,
      material: "sidebar",
      transparentBackground: false,
    });
    expect(nativeTheme.themeSource).toBe("light");
    expect(win.calls).toEqual([
      ["setBackgroundColor", "#eef0f2"],
      ["setVibrancy", "sidebar"],
    ]);

    win.calls.length = 0;
    expect(controller.apply(null)).toEqual({
      applied: true,
      material: "none",
      transparentBackground: false,
    });
    expect(nativeTheme.themeSource).toBe("system");
    expect(controller.isActive()).toBe(false);
    expect(win.calls).toEqual([
      ["setVibrancy", null],
      ["setBackgroundColor", "#eef0f2"],
    ]);
  });

  test("applies Windows 11 22H2+ backgroundMaterial and degrades safely on Windows 10 and Linux", () => {
    const win11 = createFakeWindow();
    const nativeTheme = { themeSource: "system", shouldUseDarkColors: true };
    const win11Controller = createWindowMaterialController({
      platform: "win32",
      osRelease: "10.0.26100",
      nativeTheme,
      getMainWindow: () => win11,
    });

    expect(win11Controller.apply({ material: "mica", appearance: "dark" })).toEqual({
      applied: true,
      material: "mica",
      transparentBackground: true,
    });
    expect(win11.calls).toEqual([
      ["setBackgroundColor", "#00000000"],
      ["setBackgroundMaterial", "mica"],
    ]);

    win11.calls.length = 0;
    expect(win11Controller.reset()).toBe(true);
    expect(win11.calls).toEqual([
      ["setBackgroundMaterial", "none"],
      ["setBackgroundColor", "#121315"],
    ]);

    const win10 = createFakeWindow();
    const win10Controller = createWindowMaterialController({
      platform: "win32",
      osRelease: "10.0.19045",
      nativeTheme,
      getMainWindow: () => win10,
    });
    expect(win10Controller.apply({ material: "glass" })).toEqual({
      applied: false,
      material: "none",
      transparentBackground: false,
    });
    expect(win10.calls).toEqual([]);

    const linux = createFakeWindow();
    const linuxController = createWindowMaterialController({
      platform: "linux",
      osRelease: "6.8.0",
      nativeTheme,
      getMainWindow: () => linux,
    });
    expect(linuxController.apply({ material: "glass" })).toEqual({
      applied: false,
      material: "none",
      transparentBackground: false,
    });
    expect(linux.calls).toEqual([]);
  });

  test("restores opaque window and logs diagnostics when Electron throws", () => {
    const diagnostics = [];
    const win = createFakeWindow({
      setVibrancy: (value) => {
        win.calls.push(["setVibrancy", value]);
        if (value !== null) throw new Error("vibrancy failed");
      },
    });
    const nativeTheme = { themeSource: "system", shouldUseDarkColors: false };
    const controller = createWindowMaterialController({
      platform: "darwin",
      osRelease: "24.4.0",
      nativeTheme,
      getMainWindow: () => win,
      writeDiagnostic: (event, details) => diagnostics.push([event, details]),
    });

    expect(controller.apply({ material: "hud", appearance: "dark" })).toEqual({
      applied: false,
      material: "none",
      transparentBackground: false,
    });
    expect(controller.isActive()).toBe(false);
    expect(nativeTheme.themeSource).toBe("system");
    expect(diagnostics).toEqual([
      ["window-material.apply-failed", { material: "hud", platform: "darwin", message: "vibrancy failed" }],
    ]);
    expect(win.calls.at(-1)).toEqual(["setBackgroundColor", "#121315"]);
  });

  test("wires IPC, preload bridge, and renderer reload/crash resets", () => {
    const mainDir = fileURLToPath(new URL(".", import.meta.url));
    const ipcSource = readFileSync(join(mainDir, "main-ipc-handlers.mjs"), "utf8");
    const windowsSource = readFileSync(join(mainDir, "main-windows-and-recovery.mjs"), "utf8");
    const preloadSource = readFileSync(join(mainDir, "../preload/index.cjs"), "utf8");

    expect(ipcSource).toContain('ipcMain.handle("desktop:window-material-capabilities"');
    expect(ipcSource).toContain('ipcMain.handle("desktop:set-window-material"');
    expect(preloadSource).toContain('windowMaterialCapabilities: () => ipcRenderer.invoke("desktop:window-material-capabilities")');
    expect(preloadSource).toContain('setWindowMaterial: (options) => ipcRenderer.invoke("desktop:set-window-material", options)');
    expect(windowsSource).toContain("windowMaterialController?.reset(mainWindow)");
  });
});
