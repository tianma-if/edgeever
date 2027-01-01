import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX,
  MAC_INSET_COLLAPSED_SIDEBAR_WIDTH_PX,
  getCollapsedSidebarWidthPx,
  getMacTitleBarState,
  installMacTitleBarSync,
  isMacIntegratedTitleBar,
} from "./mac-titlebar.ts";

const macTitleBarCss = readFileSync(new URL("../styles/globals/mac-titlebar.css", import.meta.url), "utf8");
const globalsCss = readFileSync(new URL("../styles/globals.css", import.meta.url), "utf8");

describe("mac-titlebar", () => {
  test("detects integrated macOS title bar only when desktop bridge reports hiddenInset", () => {
    expect(isMacIntegratedTitleBar(undefined)).toBe(false);
    expect(isMacIntegratedTitleBar({ isAvailable: false, titleBarStyle: "hiddenInset" })).toBe(false);
    expect(isMacIntegratedTitleBar({ isAvailable: true, titleBarStyle: "default" })).toBe(false);
    expect(isMacIntegratedTitleBar({ isAvailable: true, titleBarStyle: "hiddenInset" })).toBe(true);
  });

  test("syncs root attributes and fullscreen updates cleanly", () => {
    const fakeDoc = { documentElement: { dataset: {} } };
    let emitFullscreen = null;
    let unsubscribed = false;

    const cleanup = installMacTitleBarSync(fakeDoc, {
      isAvailable: true,
      titleBarStyle: "hiddenInset",
      isFullScreen: () => false,
      onFullScreenChange: (cb) => {
        emitFullscreen = cb;
        return () => {
          unsubscribed = true;
        };
      },
    });

    expect(fakeDoc.documentElement.dataset.edgeeverMacTitlebar).toBe("inset");
    expect(fakeDoc.documentElement.dataset.edgeeverMacFullscreen).toBe("false");
    expect(getCollapsedSidebarWidthPx(getMacTitleBarState())).toBe(MAC_INSET_COLLAPSED_SIDEBAR_WIDTH_PX);

    emitFullscreen?.(true);
    expect(fakeDoc.documentElement.dataset.edgeeverMacFullscreen).toBe("true");
    expect(getCollapsedSidebarWidthPx(getMacTitleBarState())).toBe(DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX);

    emitFullscreen?.(false);
    expect(fakeDoc.documentElement.dataset.edgeeverMacFullscreen).toBe("false");

    cleanup();
    expect(unsubscribed).toBe(true);

    // Non-macOS cleans attributes cleanly.
    installMacTitleBarSync(fakeDoc, { isAvailable: true, titleBarStyle: "default" });
    expect(fakeDoc.documentElement.dataset.edgeeverMacTitlebar).toBeUndefined();
    expect(fakeDoc.documentElement.dataset.edgeeverMacFullscreen).toBeUndefined();
    expect(getCollapsedSidebarWidthPx(getMacTitleBarState())).toBe(DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX);
  });

  test("imports mac-titlebar stylesheet and defines drag/inset rules for macOS hiddenInset", () => {
    expect(globalsCss).toContain('@import "./globals/mac-titlebar.css";');
    expect(macTitleBarCss).toContain(':root[data-edgeever-mac-titlebar="inset"]');
    expect(macTitleBarCss).toContain("-webkit-app-region: drag");
    expect(macTitleBarCss).toContain("-webkit-app-region: no-drag");
    expect(macTitleBarCss).not.toContain("field-sizing: content");
    expect(macTitleBarCss).toContain(".edgeever-workspace-grid--focus");
    expect(macTitleBarCss).toContain('[data-mac-window-root="standalone"]');
  });
});
