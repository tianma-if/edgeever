import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import {
  MAC_TITLE_BAR_STYLE,
  MAC_TRAFFIC_LIGHT_POSITION,
  WIN_TITLE_BAR_OVERLAY_COLOR,
  WIN_TITLE_BAR_OVERLAY_HEIGHT,
  WIN_TITLE_BAR_STYLE,
  WIN_TITLE_BAR_SYMBOL_DARK,
  WIN_TITLE_BAR_SYMBOL_LIGHT,
  applyWindowsTitleBarOverlay,
  attachWindowFullscreenSync,
  desktopWindowTitleBarOptions,
  desktopWindowTitleBarStyle,
  isWindowFullScreen,
  resolveWindowsTitleBarOverlay,
} from "./window-titlebar.mjs";

const mainWindowsSource = readFileSync(new URL("./main-windows-and-recovery.mjs", import.meta.url), "utf8");
const preloadSource = readFileSync(new URL("../preload/index.cjs", import.meta.url), "utf8");
const ipcHandlersSource = readFileSync(new URL("./main-ipc-handlers.mjs", import.meta.url), "utf8");
const mainIndexSource = readFileSync(new URL("./index.mjs", import.meta.url), "utf8");

describe("window-titlebar", () => {
  test("enables hiddenInset on macOS, hidden titleBarOverlay on Windows, and default on Linux", () => {
    expect(desktopWindowTitleBarStyle("darwin")).toBe(MAC_TITLE_BAR_STYLE);
    expect(desktopWindowTitleBarStyle("win32")).toBe(WIN_TITLE_BAR_STYLE);
    expect(desktopWindowTitleBarStyle("linux")).toBe("default");

    const macOptions = desktopWindowTitleBarOptions("darwin");
    expect(macOptions).toEqual({
      titleBarStyle: "hiddenInset",
      trafficLightPosition: MAC_TRAFFIC_LIGHT_POSITION,
    });
    expect(macOptions.trafficLightPosition).not.toBe(MAC_TRAFFIC_LIGHT_POSITION);

    expect(desktopWindowTitleBarOptions("win32")).toEqual({
      titleBarStyle: "hidden",
      titleBarOverlay: {
        color: WIN_TITLE_BAR_OVERLAY_COLOR,
        symbolColor: WIN_TITLE_BAR_SYMBOL_LIGHT,
        height: WIN_TITLE_BAR_OVERLAY_HEIGHT,
      },
    });
    expect(desktopWindowTitleBarOptions("win32", { dark: true })).toEqual({
      titleBarStyle: "hidden",
      titleBarOverlay: {
        color: WIN_TITLE_BAR_OVERLAY_COLOR,
        symbolColor: WIN_TITLE_BAR_SYMBOL_DARK,
        height: WIN_TITLE_BAR_OVERLAY_HEIGHT,
      },
    });
    expect(desktopWindowTitleBarOptions("linux")).toEqual({});
  });

  test("validates and applies Windows titleBarOverlay updates safely", () => {
    expect(resolveWindowsTitleBarOverlay({ dark: true, color: "not-a-color", symbolColor: "#ffffff", height: 40 })).toEqual({
      color: WIN_TITLE_BAR_OVERLAY_COLOR,
      symbolColor: "#ffffff",
      height: 40,
    });
    expect(resolveWindowsTitleBarOverlay({ height: 999 })).toEqual({
      color: WIN_TITLE_BAR_OVERLAY_COLOR,
      symbolColor: WIN_TITLE_BAR_SYMBOL_LIGHT,
      height: 64,
    });

    const applied = [];
    const fakeWin = {
      isDestroyed: () => false,
      setTitleBarOverlay: (options) => applied.push(options),
    };
    expect(applyWindowsTitleBarOverlay(fakeWin, { dark: true }, { platform: "win32" })).toBe(true);
    expect(applied).toEqual([{
      color: WIN_TITLE_BAR_OVERLAY_COLOR,
      symbolColor: WIN_TITLE_BAR_SYMBOL_DARK,
      height: WIN_TITLE_BAR_OVERLAY_HEIGHT,
    }]);
    expect(applyWindowsTitleBarOverlay(fakeWin, { dark: false }, { platform: "darwin" })).toBe(false);
    expect(applyWindowsTitleBarOverlay({ isDestroyed: () => true, setTitleBarOverlay: () => {} }, {}, { platform: "win32" })).toBe(false);
  });

  test("forwards native and HTML fullscreen transitions on macOS and Windows", () => {
    for (const platform of ["darwin", "win32"]) {
      const sent = [];
      const emitter = new EventEmitter();
      let nativeFullscreen = false;
      const fakeWindow = Object.assign(emitter, {
        isDestroyed: () => false,
        isFullScreen: () => nativeFullscreen,
        webContents: {
          send: (channel, value) => sent.push([channel, value]),
        },
      });

      const detach = attachWindowFullscreenSync(fakeWindow, { platform });

      nativeFullscreen = true;
      emitter.emit("enter-full-screen");
      nativeFullscreen = false;
      emitter.emit("leave-full-screen");
      emitter.emit("enter-html-full-screen");
      emitter.emit("leave-html-full-screen");

      expect(sent).toEqual([
        ["desktop:window-fullscreen-changed", true],
        ["desktop:window-fullscreen-changed", false],
        ["desktop:window-fullscreen-changed", true],
        ["desktop:window-fullscreen-changed", false],
      ]);

      detach();
      nativeFullscreen = true;
      emitter.emit("enter-full-screen");
      expect(sent).toHaveLength(4);
    }
  });

  test("does not attach fullscreen listeners on Linux", () => {
    const emitter = new EventEmitter();
    const sent = [];
    const fakeWindow = Object.assign(emitter, {
      isDestroyed: () => false,
      webContents: { send: (channel, value) => sent.push([channel, value]) },
    });

    attachWindowFullscreenSync(fakeWindow, { platform: "linux" });
    emitter.emit("enter-full-screen");
    expect(sent).toEqual([]);
  });

  test("reports fullscreen status safely for destroyed or partial window objects", () => {
    expect(isWindowFullScreen(null)).toBe(false);
    expect(isWindowFullScreen({ isDestroyed: () => true, isFullScreen: () => true })).toBe(false);
    expect(isWindowFullScreen({ isFullScreen: () => false, isSimpleFullScreen: () => true })).toBe(true);
    expect(isWindowFullScreen({ isFullScreen: () => false, isSimpleFullScreen: () => false })).toBe(false);
  });

  test("wires titlebar options, overlay IPC, menu popup, and preload bridge across main and note windows", () => {
    expect(mainWindowsSource).toContain("desktopWindowTitleBarOptions");
    expect(mainWindowsSource).toContain("attachWindowFullscreenSync(window)");
    expect(mainWindowsSource).toContain("attachWindowFullscreenSync(mainWindow)");
    expect(ipcHandlersSource).toContain('ipcMain.on("desktop:window-fullscreen-sync"');
    expect(ipcHandlersSource).toContain('ipcMain.handle("desktop:set-title-bar-overlay"');
    expect(preloadSource).toContain('titleBarStyle: process.platform === "darwin" ? "hiddenInset" : process.platform === "win32" ? "overlay" : "default"');
    expect(preloadSource).toContain("desktop:window-fullscreen-sync");
    expect(preloadSource).toContain("desktop:window-fullscreen-changed");
    expect(preloadSource).toContain("desktop:set-title-bar-overlay");
    expect(mainIndexSource).toContain("onPopupMenuBar:");
  });
});
