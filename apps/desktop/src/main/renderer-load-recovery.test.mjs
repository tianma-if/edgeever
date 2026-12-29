import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMainWindowsController } from "./main-windows-and-recovery.mjs";
import { createRendererLoadRecovery } from "./renderer-load-recovery.mjs";
import { isAllowedAppNavigation } from "./window-open-policy.mjs";

describe("renderer load recovery", () => {
  test("retries transient local dev server failures even when error page emits did-finish-load", () => {
    const timers = [];
    const reloaded = [];
    const scheduled = [];
    const failures = [];

    const recovery = createRendererLoadRecovery({
      isDevServer: () => true,
      getEntryUrl: () => "http://127.0.0.1:5173",
      isAllowedAppNavigation,
      reloadTarget: (url) => reloaded.push(url),
      onRetryScheduled: (details) => scheduled.push(details),
      onTerminalFailure: (details) => failures.push(details),
      setTimer: (fn, ms) => {
        const token = { fn, ms, cleared: false };
        timers.push(token);
        return token;
      },
      clearTimer: (token) => { token.cleared = true; },
      retryDelaysMs: [500, 1000],
    });

    const first = recovery.handleLoadFailure({
      errorCode: -102,
      errorDescription: "ERR_CONNECTION_REFUSED",
      validatedURL: "http://127.0.0.1:5173/#/settings",
      isMainFrame: true,
    });
    expect(first).toEqual({
      action: "retry",
      attempt: 1,
      delayMs: 500,
      targetUrl: "http://127.0.0.1:5173/#/settings",
    });

    // Chromium emits did-finish-load for its internal error page immediately after did-fail-load.
    recovery.noteLoadFinished();
    expect(timers[0].cleared).toBe(false);

    timers[0].fn();
    expect(reloaded).toEqual(["http://127.0.0.1:5173/#/settings"]);
    expect(failures).toEqual([]);
    expect(scheduled).toHaveLength(1);

    // A clean reload resets the attempt budget.
    recovery.noteLoadStart();
    recovery.noteLoadFinished();
    const afterSuccess = recovery.handleLoadFailure({
      errorCode: -102,
      errorDescription: "ERR_CONNECTION_REFUSED",
      validatedURL: "http://127.0.0.1:5173/#/settings",
      isMainFrame: true,
    });
    expect(afterSuccess.attempt).toBe(1);
    recovery.cancel();
  });

  test("escalates to terminal failure once dev retries are exhausted", () => {
    const timers = [];
    const failures = [];
    const recovery = createRendererLoadRecovery({
      isDevServer: () => true,
      getEntryUrl: () => "http://127.0.0.1:5173",
      isAllowedAppNavigation,
      reloadTarget: () => {},
      onTerminalFailure: (details) => failures.push(details),
      setTimer: (fn, ms) => {
        const token = { fn, ms, cleared: false };
        timers.push(token);
        return token;
      },
      clearTimer: (token) => { token.cleared = true; },
      retryDelaysMs: [250],
    });

    expect(recovery.handleLoadFailure({
      errorCode: -102,
      errorDescription: "ERR_CONNECTION_REFUSED",
      validatedURL: "http://127.0.0.1:5173/#/settings",
      isMainFrame: true,
    }).action).toBe("retry");

    timers[0].fn();
    recovery.noteLoadStart();

    expect(recovery.handleLoadFailure({
      errorCode: -102,
      errorDescription: "ERR_CONNECTION_REFUSED",
      validatedURL: "http://127.0.0.1:5173/#/settings",
      isMainFrame: true,
    }).action).toBe("terminal-failure");

    expect(failures).toEqual([{
      kind: "load-failed",
      errorCode: -102,
      errorDescription: "ERR_CONNECTION_REFUSED",
      validatedURL: "http://127.0.0.1:5173/#/settings",
    }]);
  });

  test("recovers from post-startup main-frame load failure in createMainWindowsController", async () => {
    const dir = mkdtempSync(join(tmpdir(), "edgeever-load-recovery-"));
    const webContentsListeners = new Map();
    const loadedUrls = [];
    const dialogs = [];
    const diagnostics = [];
    let controller;

    try {
      class MockBrowserWindow {
        constructor() {
          this.webContents = {
            mainFrame: {},
            on: (event, handler) => {
              const list = webContentsListeners.get(event) ?? [];
              list.push(handler);
              webContentsListeners.set(event, list);
            },
            send: () => {},
            setWindowOpenHandler: () => {},
            isLoading: () => false,
            getURL: () => "edgeever-app://app/index.html",
            reload: () => loadedUrls.push("reload()"),
            loadURL: (url) => {
              loadedUrls.push(url);
              return Promise.resolve();
            },
          };
        }
        isDestroyed() { return false; }
        isVisible() { return true; }
        isMinimized() { return false; }
        isFocused() { return true; }
        show() {}
        focus() {}
        maximize() {}
        on() {}
        once() {}
        loadURL(url) { return this.webContents.loadURL(url); }
      }
      MockBrowserWindow.fromWebContents = () => null;

      controller = createMainWindowsController({
        app: {
          isPackaged: true,
          getLocale: () => "zh-CN",
          show: () => {},
          getPath: () => dir,
        },
        BrowserWindow: MockBrowserWindow,
        Menu: { buildFromTemplate: () => ({ popup: () => {} }) },
        ipcMain: { on: () => {}, removeListener: () => {} },
        dialog: {
          showMessageBox: async (_win, options) => {
            dialogs.push(options);
            return { response: 1 };
          },
        },
        shell: { openExternal: () => {}, showItemInFolder: () => {} },
        clipboard: { writeText: () => {} },
        globalShortcut: { setSuspended: () => {} },
        currentDirectory: dir,
        webUrl: "http://127.0.0.1:5173",
        headingShortcutGuard: { attach: () => {}, reset: () => {} },
        noteWindowHeadingShortcutGuards: new Map(),
        getMenuBarPreferences: () => null,
        windowMaterialController: null,
        isQuitting: () => false,
        isUsingPrivateAppProtocol: () => true,
        desktopRendererEntryUrl: () => "edgeever-app://app/index.html",
        readWindowState: async () => ({ width: 1200, height: 800, isMaximized: false }),
        saveWindowState: async () => {},
        buildApplicationMenu: () => {},
        logPath: () => join(dir, "desktop.log"),
        writeDiagnostic: async (event, details) => { diagnostics.push({ event, details }); },
        openDesktopDiagnosticIssue: async () => {},
      });

      await controller.createWindow({ show: false });
      controller.completeStartupGuard();
      controller.setRendererReady(true);

      // Simulate a main-frame load failure AFTER initial startup already succeeded.
      const failHandlers = webContentsListeners.get("did-fail-load") ?? [];
      for (const handler of failHandlers) {
        handler({}, -6, "ERR_FILE_NOT_FOUND", "edgeever-app://app/index.html#/settings", true);
      }

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(dialogs).toHaveLength(1);
      expect(loadedUrls).toEqual([
        "edgeever-app://app/index.html",
        "edgeever-app://app/index.html#/settings",
      ]);
      expect(diagnostics.some((entry) => entry.event === "renderer.startup-failed")).toBe(true);
    } finally {
      controller?.completeStartupGuard();
      controller?.clearRendererUnresponsiveTimer();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
