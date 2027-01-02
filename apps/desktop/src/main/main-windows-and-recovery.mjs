import { readFile, realpath } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DESKTOP_APP_ENTRY_URL } from "./app-protocol.mjs";
import { desktopDialogCopy } from "./desktop-copy.mjs";
import { desktopMenuCopy } from "./desktop-menu.mjs";
import { buildEditContextMenuTemplate } from "./edit-context-menu.mjs";
import { isSupportedAssociatedFile } from "./file-association.mjs";
import { createHeadingShortcutGuard } from "./heading-shortcut.mjs";
import { createNoteWindowController, noteWindowUrl } from "./note-windows.mjs";
import {
  RENDERER_HIBERNATE_PREPARE_TIMEOUT_MS,
  createRendererHibernateController,
  workingSetBytesFromProcessMemoryInfo,
} from "./renderer-hibernate.mjs";
import { createRendererLoadRecovery, resolveReloadTargetUrl } from "./renderer-load-recovery.mjs";
import { createRendererStartupGuard } from "./renderer-startup-guard.mjs";
import { formatMainStartupFailure } from "./startup-failure.mjs";
import { createWeChatShareController } from "./wechat-share-import.mjs";
import { createAppWindowOpenHandler, isAllowedAppNavigation, isResourceDownloadUrl } from "./window-open-policy.mjs";
import { attachWindowFullscreenSync, desktopWindowTitleBarOptions } from "./window-titlebar.mjs";
import { showWindow } from "./window-visibility.mjs";
import { shareFilePathsFromCommandLine } from "./windows-share-menu.mjs";

export const createMainWindowsController = ({
  app,
  BrowserWindow,
  Menu,
  nativeTheme,
  ipcMain,
  dialog,
  shell,
  clipboard,
  globalShortcut,
  currentDirectory,
  webUrl,
  headingShortcutGuard,
  noteWindowHeadingShortcutGuards,
  getMenuBarPreferences,
  windowMaterialController,
  isQuitting,
  isUsingPrivateAppProtocol,
  desktopRendererEntryUrl,
  readWindowState,
  saveWindowState,
  buildApplicationMenu,
  logPath,
  writeDiagnostic,
  openDesktopDiagnosticIssue,
}) => {
  let mainWindow = null;
  let rendererReady = false;
  let rendererCrashDialogOpen = false;
  let rendererStartupFailureDialogOpen = false;
  let rendererStartupGuard = null;
  let rendererUnresponsiveTimer = null;
  let rendererUnresponsiveDialogOpen = false;
  const pendingMarkdownImports = [];
  let wechatShareController = null;
  let protocolUrlsReady = false;
  const pendingDesktopCommands = [];
  const pendingWeChatImports = [];
  const pendingProtocolUrls = [];
  const pendingShareFiles = [];

  const revealMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isVisible() && !mainWindow.isMinimized()) return true;
    if (process.platform === "darwin") app.show();
    return showWindow(mainWindow);
  };

  const clearRendererUnresponsiveTimer = () => {
    if (!rendererUnresponsiveTimer) return;
    clearTimeout(rendererUnresponsiveTimer);
    rendererUnresponsiveTimer = null;
  };

  const armRendererStartupGuard = () => {
    rendererStartupGuard?.complete();
    rendererStartupGuard = createRendererStartupGuard({
      onFailure: (details) => { void showRendererStartupFailure(details); },
    });
    rendererStartupGuard.arm();
  };

  const handleRendererProcessGone = async (details) => {
    if (isQuitting() || details.reason === "clean-exit" || rendererCrashDialogOpen) return;
    revealMainWindow();
    rendererCrashDialogOpen = true;
    const copy = desktopDialogCopy(app.getLocale());
    try {
      const result = await dialog.showMessageBox(mainWindow, {
        type: "error",
        title: copy.rendererGoneTitle,
        message: copy.rendererGoneMessage,
        detail: copy.rendererGoneDetail,
        buttons: [copy.reportToGithub, copy.reload, copy.close],
        defaultId: 1,
        cancelId: 2,
      });
      if (result.response === 0) await openDesktopDiagnosticIssue({ kind: "renderer-process-gone", ...details });
      if (result.response === 0 || result.response === 1) mainWindow?.webContents.reload();
    } finally {
      rendererCrashDialogOpen = false;
    }
  };

  const showRendererStartupFailure = async (details) => {
    if (isQuitting() || rendererStartupFailureDialogOpen || !mainWindow || mainWindow.isDestroyed()) return;
    revealMainWindow();
    rendererStartupFailureDialogOpen = true;
    const copy = desktopDialogCopy(app.getLocale());
    const reason = String(details?.message || details?.errorDescription || details?.kind || "unknown").slice(0, 1000);
    await writeDiagnostic("renderer.startup-failed", { ...details, reason });
    try {
      const result = await dialog.showMessageBox(mainWindow, {
        type: "error",
        title: copy.startupFailedTitle,
        message: copy.startupFailedMessage,
        detail: `${reason}\n\n${logPath()}`,
        buttons: [copy.showLog, copy.reload, copy.close],
        defaultId: 1,
        cancelId: 2,
      });
      if (result.response === 0) shell.showItemInFolder(logPath());
      if (result.response === 1 && mainWindow && !mainWindow.isDestroyed()) {
        rendererLoadRecovery.cancel();
        rendererReady = false;
        armRendererStartupGuard();
        if (details?.kind === "load-failed") {
          const targetUrl = resolveReloadTargetUrl({
            validatedURL: details.validatedURL,
            entryUrl: desktopRendererEntryUrl(),
            isAllowedAppNavigation,
          });
          void mainWindow.loadURL(targetUrl).catch(() => {});
        } else {
          mainWindow.webContents.reload();
        }
      }
    } finally {
      rendererStartupFailureDialogOpen = false;
    }
  };

  const showRendererUnresponsive = async () => {
    rendererUnresponsiveTimer = null;
    if (isQuitting() || rendererUnresponsiveDialogOpen || !mainWindow || mainWindow.isDestroyed()) return;
    revealMainWindow();
    rendererUnresponsiveDialogOpen = true;
    const copy = desktopDialogCopy(app.getLocale());
    try {
      const result = await dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: copy.unresponsiveTitle,
        message: copy.unresponsiveMessage,
        buttons: [copy.reportToGithub, copy.reload, copy.keepWaiting],
        defaultId: 1,
        cancelId: 2,
      });
      if (result.response === 0) await openDesktopDiagnosticIssue({ kind: "renderer-unresponsive" });
      if ((result.response === 0 || result.response === 1) && mainWindow && !mainWindow.isDestroyed()) {
        armRendererStartupGuard();
        mainWindow.webContents.reload();
      }
    } finally {
      rendererUnresponsiveDialogOpen = false;
    }
  };

  const showMainStartupFailure = async (error) => {
    const message = String(error?.message || error).slice(0, 2000);
    await writeDiagnostic("main.startup-failed", { message, code: error?.code, stack: error?.stack });
    revealMainWindow();
    const copy = desktopDialogCopy(app.getLocale());
    const formatted = formatMainStartupFailure({ error, copy, logPath: logPath() });
    const options = {
      type: "error",
      title: copy.cannotStartTitle,
      message: formatted.message,
      detail: formatted.detail,
      buttons: [copy.showLog, copy.close],
      defaultId: 0,
      cancelId: 1,
    };
    const result = mainWindow && !mainWindow.isDestroyed()
      ? await dialog.showMessageBox(mainWindow, options)
      : await dialog.showMessageBox(options);
    if (result.response === 0) shell.showItemInFolder(logPath());
    app.quit();
  };

  const getRendererHibernateBackgroundState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { focused: false, visible: false, quitting: isQuitting(), loading: false };
    }
    return {
      focused: mainWindow.isFocused(),
      visible: mainWindow.isVisible() && !mainWindow.isMinimized(),
      quitting: isQuitting(),
      loading: mainWindow.webContents.isLoading(),
    };
  };

  const getRendererWorkingSetBytes = async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return 0;
    try {
      return workingSetBytesFromProcessMemoryInfo(await mainWindow.webContents.getProcessMemoryInfo());
    } catch {
      return 0;
    }
  };

  const prepareRendererForHibernate = () => new Promise((resolve) => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading()) {
      resolve("unavailable");
      return;
    }
    const timeout = setTimeout(() => {
      ipcMain.removeListener("desktop:hibernate-prepared", onPrepared);
      resolve("timeout");
    }, RENDERER_HIBERNATE_PREPARE_TIMEOUT_MS);
    const onPrepared = (event) => {
      if (event.sender !== mainWindow?.webContents) return;
      clearTimeout(timeout);
      ipcMain.removeListener("desktop:hibernate-prepared", onPrepared);
      resolve("ready");
    };
    ipcMain.on("desktop:hibernate-prepared", onPrepared);
    mainWindow.webContents.send("desktop:hibernate-prepare");
  });

  const reloadHibernatedRenderer = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFocused() || isQuitting()) return;
    rendererReady = false;
    armRendererStartupGuard();
    mainWindow.webContents.reload();
  };

  const rendererLoadRecovery = createRendererLoadRecovery({
    isDevServer: () => !app.isPackaged || Boolean(process.env.EDGE_EVER_DESKTOP_WEB_URL),
    getEntryUrl: () => desktopRendererEntryUrl(),
    isAllowedAppNavigation,
    isQuitting,
    reloadTarget: (targetUrl) => {
      if (!mainWindow || mainWindow.isDestroyed() || isQuitting()) return;
      rendererReady = false;
      armRendererStartupGuard();
      void mainWindow.loadURL(targetUrl).catch(() => {});
    },
    onRetryScheduled: (details) => {
      void writeDiagnostic("renderer.load-retry", details);
    },
    onTerminalFailure: (details) => {
      rendererReady = false;
      if (!rendererStartupGuard?.fail(details)) {
        void showRendererStartupFailure(details);
      }
    },
  });

  const rendererHibernate = createRendererHibernateController({
    getBackgroundState: getRendererHibernateBackgroundState,
    getMemoryBytes: getRendererWorkingSetBytes,
    prepareRenderer: prepareRendererForHibernate,
    reloadRenderer: reloadHibernatedRenderer,
    onDiagnostic: (event, details) => { void writeDiagnostic(event, details); },
  });

  const syncRendererHibernate = () => {
    if (isQuitting() || !mainWindow || mainWindow.isDestroyed() || mainWindow.isFocused()) {
      rendererHibernate.cancel();
      return;
    }
    rendererHibernate.noteBackground();
  };

  const sendDesktopCommand = (command) => {
    if (!mainWindow || mainWindow.isDestroyed() || !rendererReady) {
      pendingDesktopCommands.push(command);
      return;
    }
    mainWindow.webContents.send("desktop:command", command);
  };

  const importMarkdownFile = async (filePath) => {
    if (!isSupportedAssociatedFile(filePath)) return;
    try {
      const resolvedPath = await realpath(filePath).catch(() => resolve(filePath));
      const content = await readFile(resolvedPath, "utf8");
      if (Buffer.byteLength(content, "utf8") > 8 * 1024 * 1024) {
        void writeDiagnostic("file-import-rejected", { filePath: resolvedPath, reason: "file-too-large" });
        return;
      }
      const payload = { name: basename(resolvedPath), content, filePath: resolvedPath };
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading() || !rendererReady) {
        if (mainWindow && !mainWindow.isDestroyed()) revealMainWindow();
        pendingMarkdownImports.push(payload);
        return;
      }
      revealMainWindow();
      mainWindow.webContents.send("desktop:import-markdown", payload);
    } catch (error) {
      void writeDiagnostic("file-import-failed", { filePath, message: error.message });
    }
  };

  const flushPendingMarkdownImport = () => {
    if (!rendererReady || !mainWindow || mainWindow.isDestroyed() || pendingMarkdownImports.length === 0) return;
    revealMainWindow();
    while (pendingMarkdownImports.length > 0) {
      mainWindow.webContents.send("desktop:import-markdown", pendingMarkdownImports.shift());
    }
  };

  const flushPendingDesktopCommands = () => {
    if (!rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
    while (pendingDesktopCommands.length > 0) {
      mainWindow.webContents.send("desktop:command", pendingDesktopCommands.shift());
    }
  };

  const wechatShare = () => {
    wechatShareController ??= createWeChatShareController({
      downloadsPath: () => app.getPath("downloads"),
      tempPath: () => app.getPath("temp"),
      sendToRenderer: (payload) => {
        if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading() || !rendererReady) {
          pendingWeChatImports.push(payload);
          return;
        }
        mainWindow.webContents.send("desktop:import-wechat-chat", payload);
      },
      onActivity: () => {
        if (process.platform === "darwin") app.show();
        showWindow(mainWindow);
      },
      writeDiagnostic: (event, details) => { void writeDiagnostic(event, details); },
    });
    return wechatShareController;
  };

  const flushPendingWeChatImports = () => {
    if (!rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
    while (pendingWeChatImports.length > 0) {
      mainWindow.webContents.send("desktop:import-wechat-chat", pendingWeChatImports.shift());
    }
  };

  const handleProtocolUrl = (target) => {
    if (typeof target !== "string" || !target.startsWith("edgeever://")) return;
    try {
      const url = new URL(target);
      if (url.hostname === "wechat-import" || url.hostname === "share-import") {
        void wechatShare().importFromProtocolUrl(target);
        return;
      }
      const memoMatch = url.pathname.match(/^\/memo\/([^/]+)$/);
      if (memoMatch) sendDesktopCommand(`open-memo:${decodeURIComponent(memoMatch[1])}`);
    } catch {
      // Ignore malformed protocol invocations.
    }
  };

  const importSharedCommandLineFiles = (commandLine) => {
    const sharedFiles = shareFilePathsFromCommandLine(commandLine);
    if (!protocolUrlsReady) {
      pendingShareFiles.push(...sharedFiles);
      return sharedFiles.length > 0;
    }
    for (const filePath of sharedFiles) void wechatShare().importLocalFile(filePath);
    return sharedFiles.length > 0;
  };

  const handleOpenTarget = (commandLine) => {
    const target = commandLine.find((value) => value.startsWith("edgeever://"));
    if (target) handleProtocolUrl(target);
    if (importSharedCommandLineFiles(commandLine)) return;
    const associatedFiles = commandLine.filter((value) => !value.startsWith("-") && isSupportedAssociatedFile(value));
    for (const associatedFile of associatedFiles) void importMarkdownFile(associatedFile);
  };

  const queueOrHandleProtocolUrl = (url) => {
    if (!protocolUrlsReady) {
      pendingProtocolUrls.push(url);
      return;
    }
    handleProtocolUrl(url);
  };

  const markProtocolUrlsReady = () => {
    protocolUrlsReady = true;
    while (pendingProtocolUrls.length > 0) handleProtocolUrl(pendingProtocolUrls.shift());
    while (pendingShareFiles.length > 0) void wechatShare().importLocalFile(pendingShareFiles.shift());
  };

  // Restores the standard browser editing menu (Cut/Copy/Paste/Paste as plain
  // text/Select all, spelling suggestions, Copy link address). Pages that call
  // preventDefault() on the DOM contextmenu event never reach this handler.
  const attachEditContextMenu = (contents) => {
    contents.on("context-menu", (_event, params) => {
      const template = buildEditContextMenuTemplate(params, desktopMenuCopy(app.getLocale()), {
        replaceMisspelling: (word) => contents.replaceMisspelling(word),
        addToDictionary: (word) => contents.session.addWordToSpellCheckerDictionary(word),
        copyLink: (url) => clipboard.writeText(url),
      });
      if (!template.length) return;
      const window = BrowserWindow.fromWebContents(contents) ?? undefined;
      Menu.buildFromTemplate(template).popup(window ? { window } : {});
    });
  };

  const createNoteWindow = (memoId) => {
    const menuBarPreferences = getMenuBarPreferences();
    const bounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : null;
    const offset = 32 * (noteWindows.list().length + 1);
    const window = new BrowserWindow({
      width: 860,
      height: 760,
      ...(bounds ? { x: bounds.x + offset, y: bounds.y + offset } : {}),
      minWidth: 480,
      minHeight: 400,
      show: false,
      ...desktopWindowTitleBarOptions(process.platform, { dark: Boolean(nativeTheme?.shouldUseDarkColors) }),
      ...menuBarPreferences?.browserWindowOptions(),
      webPreferences: {
        preload: join(currentDirectory, "../preload/index.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    attachWindowFullscreenSync(window);
    menuBarPreferences?.attachWindow(window);
    window.once("ready-to-show", () => showWindow(window));
    attachEditContextMenu(window.webContents);
    const windowHeadingShortcutGuard = createHeadingShortcutGuard();
    windowHeadingShortcutGuard.attach(window.webContents);
    noteWindowHeadingShortcutGuards.set(window.webContents, windowHeadingShortcutGuard);
    const rendererEntryUrl = desktopRendererEntryUrl();
    window.webContents.on("will-navigate", (event, url) => {
      if (!isAllowedAppNavigation(url, rendererEntryUrl)) event.preventDefault();
      else if (isResourceDownloadUrl(url)) window.webContents.downloadURL(url);
    });
    window.webContents.on("will-redirect", (event, url) => {
      if (!isAllowedAppNavigation(url, rendererEntryUrl)) event.preventDefault();
    });
    window.webContents.setWindowOpenHandler(createAppWindowOpenHandler({
      getAppUrl: () => window.webContents.getURL(),
      printPreloadPath: fileURLToPath(new URL("../preload/print.cjs", import.meta.url)),
      openExternal: (url) => shell.openExternal(url),
    }));
    // A window that cannot show its note is closed so the note returns to the
    // main window; ERR_ABORTED (-3) only means a navigation was superseded.
    window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      void writeDiagnostic("note-window.load-failed", { errorCode, errorDescription, validatedURL, isMainFrame });
      if (isMainFrame && errorCode !== -3) noteWindows.fail(window.webContents, "load-failed");
    });
    window.webContents.on("render-process-gone", (_event, details) => {
      void writeDiagnostic("note-window.renderer-gone", details);
      if (details?.reason !== "clean-exit") noteWindows.fail(window.webContents, "renderer-gone");
    });
    void window.loadURL(noteWindowUrl(rendererEntryUrl, memoId)).catch((error) => {
      void writeDiagnostic("note-window.navigation-rejected", { message: String(error?.message || error).slice(0, 2000) });
      if (!window.isDestroyed()) noteWindows.fail(window.webContents, "load-failed");
    });
    return window;
  };

  const noteWindows = createNoteWindowController({
    createWindow: createNoteWindow,
    showWindow,
    onChange: (memoIds) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("desktop:note-windows-changed", memoIds);
    },
    onFailed: (memoId, reason, { handedOff }) => {
      void writeDiagnostic("note-window.failed", { reason, handedOff });
      if (handedOff) sendDesktopCommand(`note-window-failed:${memoId}`);
    },
  });

  // Note windows run the same app code as the main window and may use its
  // renderer features; account, instance and global settings stay main-only.
  const isAppWebContents = (contents) => Boolean(contents) && (
    contents === mainWindow?.webContents || noteWindows.isNoteWindowContents(contents)
  );
  const isAppRendererSender = (event) => isAppWebContents(event.sender) && event.senderFrame === event.sender.mainFrame;

  const createWindow = async ({ show = true } = {}) => {
    const menuBarPreferences = getMenuBarPreferences();
    const state = await readWindowState();
    mainWindow = new BrowserWindow({
      width: state.width,
      height: state.height,
      x: state.x,
      y: state.y,
      // Keep the rich-text editing toolbar available at the Linux window minimum.
      minWidth: process.platform === "linux" ? 640 : 960,
      minHeight: 640,
      show,
      ...desktopWindowTitleBarOptions(process.platform, { dark: Boolean(nativeTheme?.shouldUseDarkColors) }),
      ...menuBarPreferences?.browserWindowOptions(),
      webPreferences: {
        preload: join(currentDirectory, "../preload/index.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    attachWindowFullscreenSync(mainWindow);
    menuBarPreferences?.attachWindow(mainWindow);
    rendererReady = false;
    armRendererStartupGuard();
    if (show && state.isMaximized) mainWindow.maximize();
    else if (state.isMaximized) {
      mainWindow.once("show", () => {
        if (!mainWindow?.isDestroyed()) mainWindow.maximize();
      });
    }
    mainWindow.on("resize", () => void saveWindowState());
    mainWindow.on("move", () => void saveWindowState());
    mainWindow.on("close", (event) => {
      void saveWindowState();
      if (!isQuitting()) {
        event.preventDefault();
        mainWindow.hide();
      }
    });
    mainWindow.on("closed", () => {
      rendererLoadRecovery.cancel();
    });
    attachEditContextMenu(mainWindow.webContents);
    headingShortcutGuard.attach(mainWindow.webContents);
    mainWindow.webContents.on("did-create-window", (childWindow) => attachEditContextMenu(childWindow.webContents));
    mainWindow.on("hide", syncRendererHibernate);
    mainWindow.on("hide", () => {
      globalShortcut.setSuspended(false);
      getMenuBarPreferences()?.setShortcutSuspended(false);
    });
    mainWindow.on("show", syncRendererHibernate);
    mainWindow.on("minimize", syncRendererHibernate);
    mainWindow.on("restore", syncRendererHibernate);
    mainWindow.on("blur", syncRendererHibernate);
    mainWindow.on("focus", syncRendererHibernate);

    // Install startup diagnostics before navigation. A renderer exception can
    // happen while loadFile/loadURL is still resolving, so listeners registered
    // afterwards miss the only useful evidence and leave users with a blank
    // window and an empty diagnostic log.
    mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      void writeDiagnostic("renderer.load-failed", {
        errorCode,
        errorDescription,
        validatedURL,
        isMainFrame,
      });
      rendererLoadRecovery.handleLoadFailure({
        errorCode,
        errorDescription,
        validatedURL,
        isMainFrame,
      });
    });
    mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => {
      const details = {
        kind: "preload-error",
        message: String(error?.message || error).slice(0, 2000),
      };
      void writeDiagnostic("renderer.preload-error", {
        preloadPath,
        message: details.message,
      });
      if (!rendererStartupGuard?.fail(details)) {
        rendererReady = false;
        void showRendererStartupFailure(details);
      }
    });
    mainWindow.webContents.on("did-start-loading", () => {
      rendererLoadRecovery.noteLoadStart();
      globalShortcut.setSuspended(false);
      getMenuBarPreferences()?.setShortcutSuspended(false);
      windowMaterialController?.reset(mainWindow);
    });
    mainWindow.webContents.on("console-message", (details) => {
      if (details.level !== "error") return;
      void writeDiagnostic("renderer.console-error", {
        message: String(details.message || "").slice(0, 2000),
        lineNumber: details.lineNumber,
        sourceId: String(details.sourceId || "").slice(0, 1000),
      });
    });
    mainWindow.webContents.on("did-finish-load", () => {
      rendererLoadRecovery.noteLoadFinished();
      void writeDiagnostic("renderer.loaded", { url: mainWindow?.webContents.getURL() || "" });
    });
    mainWindow.webContents.on("render-process-gone", (_event, details) => {
      headingShortcutGuard.reset();
      globalShortcut.setSuspended(false);
      getMenuBarPreferences()?.setShortcutSuspended(false);
      windowMaterialController?.reset(mainWindow);
      clearRendererUnresponsiveTimer();
      void writeDiagnostic("renderer.gone", details);
      void handleRendererProcessGone(details);
    });
    mainWindow.webContents.on("unresponsive", () => {
      void writeDiagnostic("renderer.unresponsive");
      if (!rendererUnresponsiveTimer && !rendererUnresponsiveDialogOpen) {
        rendererUnresponsiveTimer = setTimeout(() => { void showRendererUnresponsive(); }, 5_000);
      }
    });
    mainWindow.webContents.on("responsive", () => {
      clearRendererUnresponsiveTimer();
      void writeDiagnostic("renderer.responsive");
    });

    const rendererEntryUrl = desktopRendererEntryUrl();
    const guardNavigation = (event, url) => {
      if (isAllowedAppNavigation(url, rendererEntryUrl)) return;
      event.preventDefault();
    };
    mainWindow.webContents.on("will-navigate", (event, url) => {
      guardNavigation(event, url);
      if (isResourceDownloadUrl(url)) mainWindow.webContents.downloadURL(url);
    });
    mainWindow.webContents.on("will-redirect", guardNavigation);

    mainWindow.webContents.setWindowOpenHandler(createAppWindowOpenHandler({
      getAppUrl: () => mainWindow.webContents.getURL(),
      printPreloadPath: fileURLToPath(new URL("../preload/print.cjs", import.meta.url)),
      openExternal: (url) => shell.openExternal(url),
    }));

    try {
      if (app.isPackaged && !process.env.EDGE_EVER_DESKTOP_WEB_URL) {
        if (isUsingPrivateAppProtocol()) await mainWindow.loadURL(DESKTOP_APP_ENTRY_URL);
        else await mainWindow.loadFile(join(process.resourcesPath, "web/index.html"));
      } else {
        await mainWindow.loadURL(webUrl);
      }
    } catch (error) {
      void writeDiagnostic("renderer.navigation-rejected", {
        message: String(error?.message || error).slice(0, 2000),
      });
      throw error;
    }
    buildApplicationMenu();
  };

  return {
    getMainWindow: () => mainWindow,
    isRendererReady: () => rendererReady,
    setRendererReady: (value) => { rendererReady = value; },
    completeStartupGuard: () => {
      rendererLoadRecovery.noteRendererReady();
      return rendererStartupGuard?.complete() ?? false;
    },
    clearRendererUnresponsiveTimer,
    revealMainWindow,
    showMainStartupFailure,
    createWindow,
    noteWindows,
    isAppWebContents,
    isAppRendererSender,
    sendDesktopCommand,
    flushPendingDesktopCommands,
    importMarkdownFile,
    flushPendingMarkdownImport,
    wechatShare,
    flushPendingWeChatImports,
    handleOpenTarget,
    queueOrHandleProtocolUrl,
    markProtocolUrlsReady,
  };
};
