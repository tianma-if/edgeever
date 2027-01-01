import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX,
  MAC_INSET_COLLAPSED_SIDEBAR_WIDTH_PX,
  WIN_OVERLAY_SYMBOL_DARK,
  WIN_OVERLAY_SYMBOL_LIGHT,
  getCollapsedSidebarWidthPx,
  getMacTitleBarState,
  installMacTitleBarSync,
  isMacIntegratedTitleBar,
  isWindowsOverlayTitleBar,
  resolveDesktopTitleBarMode,
} from "./mac-titlebar.ts";

const macTitleBarCss = readFileSync(new URL("../styles/globals/mac-titlebar.css", import.meta.url), "utf8");
const globalsCss = readFileSync(new URL("../styles/globals.css", import.meta.url), "utf8");

describe("mac-titlebar", () => {
  test("detects macOS hiddenInset and Windows overlay title bars cleanly", () => {
    expect(isMacIntegratedTitleBar(undefined)).toBe(false);
    expect(isMacIntegratedTitleBar({ isAvailable: false, titleBarStyle: "hiddenInset" })).toBe(false);
    expect(isMacIntegratedTitleBar({ isAvailable: true, titleBarStyle: "default" })).toBe(false);
    expect(isMacIntegratedTitleBar({ isAvailable: true, titleBarStyle: "overlay" })).toBe(false);
    expect(isMacIntegratedTitleBar({ isAvailable: true, titleBarStyle: "hiddenInset" })).toBe(true);

    expect(isWindowsOverlayTitleBar(undefined)).toBe(false);
    expect(isWindowsOverlayTitleBar({ isAvailable: true, titleBarStyle: "hiddenInset" })).toBe(false);
    expect(isWindowsOverlayTitleBar({ isAvailable: true, titleBarStyle: "overlay" })).toBe(true);

    expect(resolveDesktopTitleBarMode({ isAvailable: true, titleBarStyle: "hiddenInset" })).toBe("mac-inset");
    expect(resolveDesktopTitleBarMode({ isAvailable: true, titleBarStyle: "overlay" })).toBe("win-overlay");
    expect(resolveDesktopTitleBarMode({ isAvailable: true, titleBarStyle: "default" })).toBe("default");
  });

  test("syncs macOS root attributes and fullscreen updates cleanly", () => {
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
    expect(fakeDoc.documentElement.dataset.edgeeverWindowFullscreen).toBe("false");
    expect(fakeDoc.documentElement.dataset.edgeeverWinTitlebar).toBeUndefined();
    expect(getCollapsedSidebarWidthPx(getMacTitleBarState())).toBe(MAC_INSET_COLLAPSED_SIDEBAR_WIDTH_PX);

    emitFullscreen?.(true);
    expect(fakeDoc.documentElement.dataset.edgeeverMacFullscreen).toBe("true");
    expect(fakeDoc.documentElement.dataset.edgeeverWindowFullscreen).toBe("true");
    expect(getCollapsedSidebarWidthPx(getMacTitleBarState())).toBe(DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX);

    emitFullscreen?.(false);
    expect(fakeDoc.documentElement.dataset.edgeeverMacFullscreen).toBe("false");

    cleanup();
    expect(unsubscribed).toBe(true);

    // Default cleans attributes cleanly.
    installMacTitleBarSync(fakeDoc, { isAvailable: true, titleBarStyle: "default" });
    expect(fakeDoc.documentElement.dataset.edgeeverMacTitlebar).toBeUndefined();
    expect(fakeDoc.documentElement.dataset.edgeeverMacFullscreen).toBeUndefined();
    expect(fakeDoc.documentElement.dataset.edgeeverWinTitlebar).toBeUndefined();
    expect(fakeDoc.documentElement.dataset.edgeeverWindowFullscreen).toBeUndefined();
    expect(getCollapsedSidebarWidthPx(getMacTitleBarState())).toBe(DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX);
  });

  test("syncs Windows overlay attributes, fullscreen state, and dark/light symbolColor", () => {
    let dark = true;
    const fakeDoc = {
      documentElement: {
        dataset: {},
        classList: { contains: (name) => name === "dark" && dark },
      },
    };
    let emitFullscreen = null;
    const overlayUpdates = [];

    const cleanup = installMacTitleBarSync(fakeDoc, {
      isAvailable: true,
      titleBarStyle: "overlay",
      isFullScreen: () => false,
      onFullScreenChange: (cb) => {
        emitFullscreen = cb;
        return () => {};
      },
      setTitleBarOverlay: async (options) => {
        overlayUpdates.push(options);
        return true;
      },
    });

    expect(fakeDoc.documentElement.dataset.edgeeverWinTitlebar).toBe("overlay");
    expect(fakeDoc.documentElement.dataset.edgeeverWindowFullscreen).toBe("false");
    expect(fakeDoc.documentElement.dataset.edgeeverMacTitlebar).toBeUndefined();
    expect(getCollapsedSidebarWidthPx(getMacTitleBarState())).toBe(DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX);
    expect(overlayUpdates).toEqual([{ dark: true, symbolColor: WIN_OVERLAY_SYMBOL_DARK }]);

    emitFullscreen?.(true);
    expect(fakeDoc.documentElement.dataset.edgeeverWindowFullscreen).toBe("true");

    cleanup();
    dark = false;
    installMacTitleBarSync(fakeDoc, {
      isAvailable: true,
      titleBarStyle: "overlay",
      isFullScreen: () => false,
      setTitleBarOverlay: async (options) => {
        overlayUpdates.push(options);
        return true;
      },
    });
    expect(overlayUpdates[1]).toEqual({ dark: false, symbolColor: WIN_OVERLAY_SYMBOL_LIGHT });

    installMacTitleBarSync(fakeDoc, { isAvailable: true, titleBarStyle: "default" });
  });

  test("imports mac-titlebar stylesheet and defines macOS inset & Windows overlay rules", () => {
    expect(globalsCss).toContain('@import "./globals/mac-titlebar.css";');
    expect(macTitleBarCss).toContain(':root[data-edgeever-mac-titlebar="inset"]');
    expect(macTitleBarCss).toContain(':root[data-edgeever-win-titlebar="overlay"]');
    expect(macTitleBarCss).toContain("-webkit-app-region: drag");
    expect(macTitleBarCss).toContain("-webkit-app-region: no-drag");
    expect(macTitleBarCss).not.toContain("field-sizing: content");
    expect(macTitleBarCss).toContain(".edgeever-workspace-grid--focus");
    expect(macTitleBarCss).toContain('[data-mac-window-root="standalone"]');
    expect(macTitleBarCss).toContain('[data-desktop-header-right="absolute"]');
    expect(macTitleBarCss).toContain(".edgeever-win-caption-spacer");
    expect(macTitleBarCss).toContain('[data-desktop-ai-sidebar="open"][data-ai-sidebar-docked="true"]');
  });

  test("aligns all desktop secondary page headers with the 36px integrated title bar", () => {
    const workspaceUiSource = readFileSync(new URL("./workspace-ui.ts", import.meta.url), "utf8");
    expect(workspaceUiSource).toContain("lg:h-9");

    const pageHeaderFiles = [
      "../components/SettingsPane.tsx",
      "../components/PluginMarketplacePane.tsx",
      "../components/TemplatesPane.tsx",
      "../components/TagsPane.tsx",
      "../components/AssetsPane.tsx",
      "../components/AiPromptsPane.tsx",
      "../components/EvernoteImportGuidePane.tsx",
      "../components/execution/ExecutionCenterPane.tsx",
    ];

    for (const relativePath of pageHeaderFiles) {
      const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
      expect(source).toContain('data-mac-window-header="page"');
      expect(source).toContain("WORKSPACE_PAGE_HEADER_DESKTOP_CLASSNAME");
      expect(source).not.toContain("lg:h-16");
    }
  });
});
