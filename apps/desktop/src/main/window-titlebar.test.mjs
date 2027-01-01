import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import {
  MAC_TITLE_BAR_STYLE,
  MAC_TRAFFIC_LIGHT_POSITION,
  attachWindowFullscreenSync,
  desktopWindowTitleBarOptions,
  desktopWindowTitleBarStyle,
  isWindowFullScreen,
} from "./window-titlebar.mjs";

const mainWindowsSource = readFileSync(new URL("./main-windows-and-recovery.mjs", import.meta.url), "utf8");
const preloadSource = readFileSync(new URL("../preload/index.cjs", import.meta.url), "utf8");
const ipcHandlersSource = readFileSync(new URL("./main-ipc-handlers.mjs", import.meta.url), "utf8");

describe("window-titlebar", () => {
  test("enables hiddenInset with calibrated trafficLightPosition on macOS only", () => {
    expect(desktopWindowTitleBarStyle("darwin")).toBe(MAC_TITLE_BAR_STYLE);
    expect(desktopWindowTitleBarStyle("win32")).toBe("default");
    expect(desktopWindowTitleBarStyle("linux")).toBe("default");

    const macOptions = desktopWindowTitleBarOptions("darwin");
    expect(macOptions).toEqual({
      titleBarStyle: "hiddenInset",
      trafficLightPosition: MAC_TRAFFIC_LIGHT_POSITION,
    });
    expect(macOptions.trafficLightPosition).not.toBe(MAC_TRAFFIC_LIGHT_POSITION);
    expect(desktopWindowTitleBarOptions("win32")).toEqual({});
    expect(desktopWindowTitleBarOptions("linux")).toEqual({});
  });

  test("forwards native and HTML fullscreen transitions on macOS windows", () => {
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

    const detach = attachWindowFullscreenSync(fakeWindow, { platform: "darwin" });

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
  });

  test("does not attach fullscreen listeners on non-macOS platforms", () => {
    const emitter = new EventEmitter();
    const sent = [];
    const fakeWindow = Object.assign(emitter, {
      isDestroyed: () => false,
      webContents: { send: (channel, value) => sent.push([channel, value]) },
    });

    attachWindowFullscreenSync(fakeWindow, { platform: "win32" });
    emitter.emit("enter-full-screen");
    expect(sent).toEqual([]);
  });

  test("reports fullscreen status safely for destroyed or partial window objects", () => {
    expect(isWindowFullScreen(null)).toBe(false);
    expect(isWindowFullScreen({ isDestroyed: () => true, isFullScreen: () => true })).toBe(false);
    expect(isWindowFullScreen({ isFullScreen: () => false, isSimpleFullScreen: () => true })).toBe(true);
    expect(isWindowFullScreen({ isFullScreen: () => false, isSimpleFullScreen: () => false })).toBe(false);
  });

  test("wires titlebar options, fullscreen sync, and preload bridge across main and note windows", () => {
    expect(mainWindowsSource).toContain("desktopWindowTitleBarOptions");
    expect(mainWindowsSource).toContain("attachWindowFullscreenSync(window)");
    expect(mainWindowsSource).toContain("attachWindowFullscreenSync(mainWindow)");
    expect(ipcHandlersSource).toContain('ipcMain.on("desktop:window-fullscreen-sync"');
    expect(preloadSource).toContain('titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default"');
    expect(preloadSource).toContain('desktop:window-fullscreen-sync');
    expect(preloadSource).toContain('desktop:window-fullscreen-changed');
  });
});
