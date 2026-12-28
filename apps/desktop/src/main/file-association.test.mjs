import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isSupportedAssociatedFile, markdownTitleFromFileName } from "./file-association.mjs";
import { createMainWindowsController } from "./main-windows-and-recovery.mjs";

describe("desktop file associations", () => {
  test("accepts Markdown extensions case-insensitively", () => {
    expect(isSupportedAssociatedFile("/tmp/notes/today.md")).toBe(true);
    expect(isSupportedAssociatedFile("C:\\Notes\\Today.MARKDOWN")).toBe(true);
    expect(isSupportedAssociatedFile("/tmp/notes/today.txt")).toBe(false);
    expect(isSupportedAssociatedFile("/tmp/notes/.md")).toBe(false);
  });

  test("derives a clean note title from the associated file name", () => {
    expect(markdownTitleFromFileName("  Today.markdown ")).toBe("Today");
    expect(markdownTitleFromFileName("meeting.md")).toBe("meeting");
    expect(markdownTitleFromFileName("README")).toBe("README");
  });

  test("queues multiple markdown files with resolved paths and reveals the main window", async () => {
    const dir = mkdtempSync(join(tmpdir(), "edgeever-md-assoc-"));
    let controller = null;
    try {
      const firstPath = join(dir, "first.md");
      const secondPath = join(dir, "second.markdown");
      writeFileSync(firstPath, "# First", "utf8");
      writeFileSync(secondPath, "# Second", "utf8");

      const sent = [];
      let shownCount = 0;
      let isVisible = false;
      class MockBrowserWindow {
        constructor() {
          this.webContents = {
            send: (channel, payload) => sent.push({ channel, payload }),
            isLoading: () => false,
            on: () => {},
            setWindowOpenHandler: () => {},
            getURL: () => "https://example.invalid",
          };
        }
        isDestroyed() { return false; }
        isVisible() { return isVisible; }
        isMinimized() { return false; }
        isFocused() { return false; }
        show() { isVisible = true; shownCount += 1; }
        focus() {}
        maximize() {}
        on() {}
        once() {}
        loadURL() { return Promise.resolve(); }
      }
      MockBrowserWindow.fromWebContents = () => null;

      controller = createMainWindowsController({
        app: {
          isPackaged: false,
          getLocale: () => "zh-CN",
          show: () => {},
          getPath: () => dir,
        },
        BrowserWindow: MockBrowserWindow,
        Menu: { buildFromTemplate: () => ({ popup: () => {} }) },
        ipcMain: { on: () => {}, removeListener: () => {} },
        dialog: { showMessageBox: async () => ({ response: 1 }) },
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
        isUsingPrivateAppProtocol: () => false,
        desktopRendererEntryUrl: () => "http://127.0.0.1:5173",
        readWindowState: async () => ({ width: 1200, height: 800, isMaximized: false }),
        saveWindowState: async () => {},
        buildApplicationMenu: () => {},
        logPath: () => join(dir, "desktop.log"),
        writeDiagnostic: async () => {},
        openDesktopDiagnosticIssue: async () => {},
      });

      // Before window/renderer ready: multiple files queue without overwriting each other
      await controller.importMarkdownFile(firstPath);
      await controller.importMarkdownFile(secondPath);
      expect(sent).toEqual([]);

      await controller.createWindow({ show: false });
      controller.completeStartupGuard();
      controller.setRendererReady(true);
      controller.flushPendingMarkdownImport();

      expect(shownCount).toBeGreaterThan(0);
      expect(sent).toEqual([
        {
          channel: "desktop:import-markdown",
          payload: {
            name: "first.md",
            content: "# First",
            filePath: realpathSync(firstPath),
          },
        },
        {
          channel: "desktop:import-markdown",
          payload: {
            name: "second.markdown",
            content: "# Second",
            filePath: realpathSync(secondPath),
          },
        },
      ]);

      // After renderer is ready and window is hidden again: opening reveals window and sends immediately
      isVisible = false;
      const beforeShownCount = shownCount;
      await controller.importMarkdownFile(firstPath);
      expect(shownCount).toBeGreaterThan(beforeShownCount);
      expect(sent).toHaveLength(3);
    } finally {
      controller?.completeStartupGuard();
      controller?.clearRendererUnresponsiveTimer();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("wakes the main window on macOS open-file events", () => {
    const indexSource = readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
    expect(indexSource).toMatch(/app\.on\("open-file",[\s\S]*?windowsController\.revealMainWindow\(\)/);
  });
});
