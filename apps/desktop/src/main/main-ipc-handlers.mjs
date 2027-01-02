import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fetchPublicLinkPreview } from "@edgeever/public-network/link-preview";
import { accountScopeKey } from "./account-scope.mjs";
import { createAcpHostRuntime, registerAcpIpc } from "./acp-host.mjs";
import { chooseTrustedAcpPath, createAcpPathStore, validateTrustedAcpPath } from "./acp-path-store.mjs";
import { registerAttachmentOpenIpc } from "./attachment-open.mjs";
import { uploadAttachmentSnapshot } from "./attachment-upload.mjs";
import { registerAttachmentWritebackIpc } from "./attachment-writeback-ipc.mjs";
import { createAttachmentWritebackManager, replaceAttachmentResource, writeAttachmentFile } from "./attachment-writeback.mjs";
import { backgroundNodeExecutable } from "./background-node.mjs";
import { registerBackupIpc } from "./backup-ipc.mjs";
import { BackupManager } from "./backup-manager.mjs";
import { OffsiteBackup } from "./backup-offsite.mjs";
import { createBackupWorkerFactory } from "./backup-worker.mjs";
import { registerClipboardReadIpc } from "./clipboard-read.mjs";
import { writeFileClipboard, writeImageClipboard, writeRichClipboard, writeTextClipboard } from "./clipboard-write.mjs";
import { registerConnectorIpc } from "./connector-executor.mjs";
import { localDecisionModel } from "./decision-model.mjs";
import { desktopDialogCopy } from "./desktop-copy.mjs";
import { normalizeDesktopDiagnostic } from "./desktop-diagnostics.mjs";
import { registerDesktopNotificationIpc } from "./desktop-notification-ipc.mjs";
import { restrictDirectory } from "./file-permissions.mjs";
import { registerImageHostIpc } from "./image-host-ipc.mjs";
import { LocalDataResetError, scheduleMacLocalDataReset } from "./local-data-reset.mjs";
import { registerNoteWindowIpc } from "./note-window-ipc.mjs";
import { isValidNoteWindowMemoId } from "./note-windows.mjs";
import { PRINT_PDF_OPTIONS } from "./print-pdf.mjs";
import { resourceRequestHeaders } from "./resource-request.mjs";
import { isSafeResourceId, resourceIdFromRequest } from "./resource-url.mjs";
import { createDesktopCloudOAuthManager, getOrCreateDesktopDeviceId } from "./cloud-oauth.mjs";
import { clearInstanceSessionCookie, credentialForUrl, instanceOrigin } from "./session-credential.mjs";
import { registerMacShareExtension } from "./share-extension-registration.mjs";
import { readStagedResourceMetadata } from "./staged-resource-alias.mjs";
import { registerStagedResourceIpc } from "./staged-resource-ipc.mjs";
import { resolveDesktopBilibiliShortUrl } from "./video-short-url.mjs";
import { registerWeChatShareIpc } from "./wechat-share-ipc.mjs";
import { isAllowedAppNavigation, isAllowedPrintPreviewUrl } from "./window-open-policy.mjs";
import { applyWindowsTitleBarOverlay, isWindowFullScreen } from "./window-titlebar.mjs";
import { showWindow } from "./window-visibility.mjs";

export const registerDesktopMainIpc = async ({
  app,
  ipcMain,
  BrowserWindow,
  Notification,
  dialog,
  shell,
  clipboard,
  ClipboardItem,
  globalShortcut,
  session,
  net,
  safeStorage,
  powerMonitor,
  utilityProcess,
  projectRoot,
  requestedUserDataDirectory,
  sidecarAndStorage,
  windowsController,
  headingShortcutGuard,
  noteWindowHeadingShortcutGuards,
  desktopPublicFetch,
  pluginPublicNetwork,
  aiDirect,
  scheduledTaskScheduler,
  connectorScheduler,
  desktopConnectorExecutor,
  globalShortcutController,
  screenshotImportController,
  shellMenuController,
  loginItems,
  getMenuBarPreferences,
  windowMaterialController,
  agentSessionScanner,
  getRecoveredAfterAbnormalExit,
  flushPendingScheduledTaskRuns,
  desktopRuntimeSystemInfo,
  openDesktopDiagnosticIssue,
  writeDiagnostic,
  desktopUpdateStatus,
  checkForDesktopUpdate,
  downloadTrustedDesktopUpdate,
  installDownloadedUpdate,
  recordUpdateError,
  getUpdateError,
  setQuitting,
  setShutdownCleanupStarted,
  onSetReleaseDesktopAcpSessions,
}) => {
  let backupManager = null;
  let backupCheckTimer = null;
  let attachmentWriteback = null;
  let attachmentWritebackTimer = null;
  let attachmentSessionActive = false;
  let instanceChangePending = false;
  let localDataResetScheduled = false;

  const getMainWindow = () => windowsController.getMainWindow();
  const {
    noteWindows,
    isAppRendererSender,
    sendDesktopCommand,
    flushPendingDesktopCommands,
    flushPendingMarkdownImport,
    wechatShare,
    flushPendingWeChatImports,
  } = windowsController;

  const backupSession = () => ({
    baseUrl: sidecarAndStorage.getConfiguredApiBaseUrl(),
    token: credentialForUrl(
      sidecarAndStorage.getDesktopSessionToken(),
      sidecarAndStorage.getDesktopSessionTokenOrigin(),
      sidecarAndStorage.getConfiguredApiBaseUrl(),
    ),
    locale: app.getLocale(),
  });
  const refreshBackupContext = () => {
    const seed = backupSession();
    // Startup may authenticate backups before the renderer scopes its sidecar.
    const authenticated = backupManager?.context;
    const accountId = sidecarAndStorage.getActiveAccountId()
      ?? (authenticated?.baseUrl === seed.baseUrl && authenticated?.token === seed.token ? authenticated.accountId : null);
    return backupManager?.setContext({ ...seed, accountId });
  };
  const checkBackups = async () => {
    if (!backupManager) return;
    await backupManager.restoreContext(backupSession(), (url, init) => net.fetch(url, init));
    await backupManager.tick();
  };

  ipcMain.on("desktop:local-data-reset-available-sync", (event) => {
    event.returnValue = process.platform === "darwin" && app.isPackaged && !requestedUserDataDirectory;
  });
  ipcMain.on("desktop:window-fullscreen-sync", (event) => {
    if (!isAppRendererSender(event)) {
      event.returnValue = false;
      return;
    }
    const senderWindow = BrowserWindow.fromWebContents?.(event.sender);
    event.returnValue = isWindowFullScreen(senderWindow, false);
  });
  ipcMain.handle("desktop:set-title-bar-overlay", (event, options) => {
    if (!isAppRendererSender(event)) return false;
    const senderWindow = BrowserWindow.fromWebContents?.(event.sender);
    return applyWindowsTitleBarOverlay(senderWindow, options);
  });
  ipcMain.handle("desktop:print-pdf", async (event) => {
    const appUrl = getMainWindow()?.webContents.getURL();
    if (!appUrl || !isAllowedPrintPreviewUrl(event.sender.getURL(), appUrl)) {
      throw new Error("Only the note print preview can save a PDF");
    }
    return event.sender.printToPDF(PRINT_PDF_OPTIONS);
  });
  ipcMain.handle("desktop:sidecar-request", async (_event, method, params) => {
    const sidecar = sidecarAndStorage.getSidecar();
    if (!sidecar) throw new Error("EdgeEver sidecar is unavailable");
    const result = await sidecar.request(method, params);
    if (method === "resource.delete" && isSafeResourceId(params?.resourceId)) {
      const directory = sidecarAndStorage.resourceCacheDirectory();
      await Promise.all([
        unlink(join(directory, `${params.resourceId}.bin`)).catch(() => {}),
        unlink(join(directory, `${params.resourceId}.json`)).catch(() => {}),
      ]);
    }
    return result;
  });

  backupManager = new BackupManager({
    userData: app.getPath("userData"),
    defaultDirectory: join(app.getPath("documents"), "EdgeEver Backups"),
    secureStorage: safeStorage,
    offsite: new OffsiteBackup({ userData: app.getPath("userData"), secureStorage: safeStorage }),
    workerFactory: createBackupWorkerFactory({ utilityProcess, session: session.defaultSession }),
    version: { edgeeverVersion: app.getVersion(), buildId: app.getVersion() },
    onChange: (status) => {
      const mainWindow = getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("desktop:backup-status", status);
    },
    onDiagnostic: (event, details) => writeDiagnostic(event, details),
    onSuccess: () => {
      if (Notification.isSupported()) new Notification({ title: "EdgeEver", body: desktopDialogCopy(app.getLocale()).backupComplete }).show();
    },
  });
  registerBackupIpc({ ipcMain, manager: backupManager, getWindow: getMainWindow, dialog, shell });
  void checkBackups();
  backupCheckTimer = setInterval(() => { void checkBackups(); }, 3600000);
  powerMonitor.on("resume", () => { void checkBackups(); });

  ipcMain.handle("desktop:sidecar-status", () => ({
    available: Boolean(sidecarAndStorage.getSidecar()),
    path: sidecarAndStorage.sidecarPath,
    scope: sidecarAndStorage.getSidecarScopeKey(),
  }));
  ipcMain.handle("desktop:system-info", () => desktopRuntimeSystemInfo());
  ipcMain.handle("desktop:global-shortcut", (event) => {
    if (event.sender !== getMainWindow()?.webContents) return null;
    return globalShortcutController.state();
  });
  ipcMain.handle("desktop:login-item", (event) => {
    if (event.sender !== getMainWindow()?.webContents) return null;
    return loginItems.current();
  });
  ipcMain.handle("desktop:set-login-item", (event, patch) => {
    if (event.sender !== getMainWindow()?.webContents) return null;
    return loginItems.update(patch);
  });
  ipcMain.handle("desktop:menu-bar", (event) => {
    if (event.sender !== getMainWindow()?.webContents) return null;
    return getMenuBarPreferences()?.current() ?? null;
  });
  ipcMain.handle("desktop:set-menu-bar", (event, patch) => {
    if (event.sender !== getMainWindow()?.webContents) return null;
    return getMenuBarPreferences()?.update(patch) ?? null;
  });
  ipcMain.handle("desktop:window-material-capabilities", (event) => {
    if (event.sender !== getMainWindow()?.webContents) return null;
    return windowMaterialController?.capabilities() ?? null;
  });
  ipcMain.handle("desktop:set-window-material", (event, options) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
      return { applied: false, material: "none", transparentBackground: false };
    }
    return windowMaterialController?.apply(options) ?? { applied: false, material: "none", transparentBackground: false };
  });
  ipcMain.handle("desktop:agent-sessions-sources", async (event) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
      return [];
    }
    return agentSessionScanner ? await agentSessionScanner.listSources() : [];
  });
  ipcMain.handle("desktop:agent-sessions-scan", async (event, input) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error("Agent session scan must come from the main frame.");
    }
    if (!agentSessionScanner) {
      throw new Error("Agent session scanner is unavailable.");
    }
    return await agentSessionScanner.scan(input);
  });
  ipcMain.handle("desktop:set-global-shortcut", (event, binding) => {
    if (event.sender !== getMainWindow()?.webContents) return null;
    return globalShortcutController.setGlobal(binding);
  });
  ipcMain.handle("desktop:set-screenshot-shortcut", (event, binding) => {
    if (event.sender !== getMainWindow()?.webContents) return null;
    return globalShortcutController.setScreenshot(binding);
  });
  ipcMain.handle("desktop:capture-global-shortcut", (event, capturing) => {
    if (event.sender !== getMainWindow()?.webContents || typeof capturing !== "boolean") return false;
    globalShortcut.setSuspended(capturing);
    const menuBarPreferences = getMenuBarPreferences();
    menuBarPreferences?.setShortcutSuspended(capturing);
    return true;
  });

  ipcMain.handle("desktop:set-account-scope", async (event, accountId) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error("Account changes must come from the main frame");
    }
    const configuredApiBaseUrl = sidecarAndStorage.getConfiguredApiBaseUrl();
    const normalizedAccountId = typeof accountId === "string" && accountId.trim() ? accountId.trim() : null;
    const nextScopeKey = accountScopeKey(configuredApiBaseUrl, normalizedAccountId);
    attachmentSessionActive = false;
    attachmentWriteback?.suspend();
    scheduledTaskScheduler.clear();
    const currentSidecar = sidecarAndStorage.getSidecar();
    if (currentSidecar && sidecarAndStorage.getSidecarScopeKey() === nextScopeKey) {
      await currentSidecar.waitUntilReady();
      await refreshBackupContext();
      void backupManager.tick();
      attachmentSessionActive = Boolean(normalizedAccountId);
      return { ready: true, scope: nextScopeKey };
    }
    // Let open note windows save into the current account before it changes.
    await noteWindows.closeAll();
    if (backupManager.context?.baseUrl !== configuredApiBaseUrl || backupManager.context?.accountId !== normalizedAccountId) {
      await backupManager.setContext(null);
    }
    await sidecarAndStorage.stopSidecar();
    const nextSidecar = await sidecarAndStorage.startSidecar(normalizedAccountId);
    if (!nextSidecar) throw new Error("EdgeEver sidecar is unavailable");
    await nextSidecar.waitUntilReady();
    await refreshBackupContext();
    void backupManager.tick();
    attachmentSessionActive = Boolean(normalizedAccountId);
    return { ready: true, scope: nextScopeKey };
  });

  ipcMain.on("desktop:rich-text-heading-shortcut", (event, active) => {
    // sendSync blocks the renderer until a value is returned, so always answer.
    if (!isAppRendererSender(event)) {
      event.returnValue = false;
      return;
    }
    (noteWindowHeadingShortcutGuards.get(event.sender) ?? headingShortcutGuard).setActive(active);
    event.returnValue = true;
  });
  ipcMain.on("desktop:renderer-ready", (event) => {
    if (event.sender !== getMainWindow()?.webContents) return;
    windowsController.setRendererReady(true);
    flushPendingDesktopCommands();
    flushPendingMarkdownImport();
    screenshotImportController.flushPending();
    flushPendingWeChatImports();
    flushPendingScheduledTaskRuns();
  });
  ipcMain.on("desktop:renderer-bootstrap-ready", (event) => {
    if (event.sender !== getMainWindow()?.webContents) return;
    if (windowsController.completeStartupGuard()) void writeDiagnostic("renderer.bootstrap-ready");
  });
  ipcMain.on("desktop:api-base-url-sync", (event) => { event.returnValue = sidecarAndStorage.getConfiguredApiBaseUrl(); });
  ipcMain.on("desktop:session-token-sync", (event) => {
    event.returnValue = isAppRendererSender(event)
      ? credentialForUrl(
        sidecarAndStorage.getDesktopSessionToken(),
        sidecarAndStorage.getDesktopSessionTokenOrigin(),
        sidecarAndStorage.getConfiguredApiBaseUrl(),
      )
      : "";
  });
  ipcMain.on("desktop:recovered-after-abnormal-exit-sync", (event) => { event.returnValue = getRecoveredAfterAbnormalExit(); });

  ipcMain.handle("desktop:copy-text", (_event, value) => writeTextClipboard(clipboard, value));
  ipcMain.handle("desktop:copy-html", (_event, input) => writeRichClipboard(clipboard, ClipboardItem, input));
  ipcMain.handle("desktop:copy-image", (_event, bytes) => writeImageClipboard(clipboard, ClipboardItem, bytes));
  ipcMain.handle("desktop:copy-file", (_event, bytes, filename) => writeFileClipboard(clipboard, ClipboardItem, {
    bytes,
    filename,
  }, { directory: join(app.getPath("temp"), "edgeever-clipboard") }));
  registerClipboardReadIpc(ipcMain, {
    clipboard,
    getMainWindow,
    getRendererUrl: sidecarAndStorage.desktopRendererEntryUrl,
  });

  const focusMainWindowForOAuth = () => {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  };
  const cloudOAuth = createDesktopCloudOAuthManager({
    openExternal: (url) => shell.openExternal(url),
    fetchImpl: (url, init) => net.fetch(url, { ...init, credentials: "omit" }),
    focusMainWindow: focusMainWindowForOAuth,
    getLocale: () => app.getLocale(),
    getDeviceId: () => getOrCreateDesktopDeviceId(app.getPath("userData")),
  });

  ipcMain.handle("desktop:cloud-oauth-start", async (event, input) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error("Cloud sign-in must come from the main window");
    }
    return cloudOAuth.start({
      provider: typeof input?.provider === "string" ? input.provider : undefined,
      locale: typeof input?.locale === "string" ? input.locale : undefined,
    });
  });

  ipcMain.handle("desktop:cloud-oauth-reopen", async (event) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
      return { ok: false };
    }
    return cloudOAuth.reopen();
  });

  ipcMain.handle("desktop:cloud-oauth-cancel", (event) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
      return { ok: false };
    }
    return cloudOAuth.cancel();
  });

  ipcMain.handle("desktop:set-session-token", async (event, value) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame || instanceChangePending) {
      throw new Error("Session update forbidden");
    }
    await sidecarAndStorage.saveDesktopSessionToken(value);
    await refreshBackupContext();
    void backupManager.tick();
    return { stored: Boolean(sidecarAndStorage.getDesktopSessionToken()) };
  });
  ipcMain.handle("desktop:clear-session-token", async (event) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame || instanceChangePending) {
      throw new Error("Session update forbidden");
    }
    attachmentSessionActive = false;
    attachmentWriteback?.suspend();
    await noteWindows.closeAll();
    scheduledTaskScheduler.clear();
    await backupManager.setContext(null);
    await clearInstanceSessionCookie(session.defaultSession.cookies, sidecarAndStorage.getConfiguredApiBaseUrl());
    await sidecarAndStorage.saveDesktopSessionToken("");
    return { stored: false };
  });

  registerImageHostIpc(ipcMain, {
    isAppRendererSender,
    getMainWindow,
    isNoteWindowContents: (sender) => noteWindows.isNoteWindowContents(sender),
    showMessageBox: (window, options) => dialog.showMessageBox(window, options),
  });
  ipcMain.handle("desktop:public-network-fetch", async (event, requestId, input) => {
    if (event.sender !== getMainWindow()?.webContents) throw new Error("Public network requests must come from the main window");
    return pluginPublicNetwork.fetch(requestId, input);
  });
  ipcMain.on("desktop:cancel-public-network-fetch", (event, requestId) => {
    if (event.sender === getMainWindow()?.webContents && typeof requestId === "string") pluginPublicNetwork.cancel(requestId);
  });
  ipcMain.handle("desktop:resolve-video-short-url", async (event, url) => {
    if (!isAppRendererSender(event)) throw new Error("Video short-link resolution must come from an EdgeEver window");
    return resolveDesktopBilibiliShortUrl(url, (targetUrl, init) => net.fetch(targetUrl, { ...init, credentials: "omit" }));
  });
  ipcMain.handle("desktop:fetch-link-preview", async (event, url) => {
    if (!isAppRendererSender(event)) throw new Error("Link preview requests must come from an EdgeEver window");
    if (typeof url !== "string") throw new Error("Invalid URL");
    return fetchPublicLinkPreview(url, desktopPublicFetch);
  });
  ipcMain.handle("desktop:decision-model", async (event, action, input) => {
    const accountId = sidecarAndStorage.getActiveAccountId();
    const baseUrl = sidecarAndStorage.getConfiguredApiBaseUrl();
    const token = sidecarAndStorage.getDesktopSessionToken();
    const tokenOrigin = sidecarAndStorage.getDesktopSessionTokenOrigin();
    const scope = accountScopeKey(baseUrl, accountId);
    const assertCurrent = () => {
      if (!isAppRendererSender(event) || instanceChangePending || !accountId || !baseUrl
        || sidecarAndStorage.getActiveAccountId() !== accountId
        || sidecarAndStorage.getConfiguredApiBaseUrl() !== baseUrl
        || sidecarAndStorage.getSidecarScopeKey() !== scope
        || token !== sidecarAndStorage.getDesktopSessionToken()) throw new Error("Account changed");
    };
    assertCurrent();
    // The renderer can request a sidecar scope. Verify the identity before
    // releasing credentials or allowing a write, even for cached sessions.
    if (action !== "get") {
      const url = baseUrl + "/api/v1/auth/session";
      const sessionToken = credentialForUrl(token, tokenOrigin, url);
      const headers = sessionToken ? { Authorization: "Bearer " + sessionToken } : {};
      const response = await net.fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(8000) });
      const auth = response.ok && await response.json();
      assertCurrent();
      if (!auth?.authenticated || auth.demoMode || auth.user?.id !== accountId) throw new Error("Account verification failed");
    }
    return localDecisionModel({
      directory: sidecarAndStorage.sidecarDataDirectory(accountId),
      scope,
      storage: safeStorage,
      assertCurrent,
    }, action, input);
  });
  ipcMain.handle("desktop:ai-direct-open", async (event, requestId, input) => {
    if (!isAppRendererSender(event)) throw new Error("AI provider requests must come from the main window");
    const sender = event.sender;
    return aiDirect.open(requestId, input, {
      onData: (bytes) => {
        if (sender.isDestroyed()) return;
        sender.send("desktop:ai-direct-chunk", requestId, { type: "data", bytes });
      },
      onEnd: () => {
        if (sender.isDestroyed()) return;
        sender.send("desktop:ai-direct-chunk", requestId, { type: "end" });
      },
      onError: (error) => {
        if (sender.isDestroyed()) return;
        sender.send("desktop:ai-direct-chunk", requestId, {
          type: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      },
    });
  });
  ipcMain.on("desktop:ai-direct-cancel", (event, requestId) => {
    if (isAppRendererSender(event) && typeof requestId === "string") aiDirect.cancel(requestId);
  });

  const acpPathStore = createAcpPathStore(join(app.getPath("userData"), "acp-adapters", "chosen-path.json"));
  const acpRuntime = registerAcpIpc(ipcMain, createAcpHostRuntime({
    executablePath: backgroundNodeExecutable(process.execPath),
    mcpExecutablePath: backgroundNodeExecutable(process.execPath),
    adapterStore: join(app.getPath("userData"), "acp-adapters"),
    adapterFetchImpl: (url, init) => net.fetch(url, { ...init, credentials: "omit" }),
    getAntigravityMode: async () => (await acpPathStore.getEntry()).mode,
    onUpdateDiagnostic: (details) => { void writeDiagnostic("acp.adapter-update-failed", details); },
    onDiagnostic: (details) => { void writeDiagnostic("acp.adapter-stderr", details); },
    onProcessDiagnostic: ({ event, ...details }) => { void writeDiagnostic(`acp.adapter-${event}`, details); },
    // Used only to reopen a validated CodeBuddy login page on explicit request.
    openExternal: (url) => shell.openExternal(url),
    mcpScriptPath: app.isPackaged
      ? join(process.resourcesPath, "mcp-bridge", "edgeever-mcp-stdio.mjs")
      : join(projectRoot, "scripts", "edgeever-mcp-stdio.mjs"),
    mcpAccess: () => {
      const baseUrl = sidecarAndStorage.getConfiguredApiBaseUrl();
      const sessionToken = credentialForUrl(
        sidecarAndStorage.getDesktopSessionToken(),
        sidecarAndStorage.getDesktopSessionTokenOrigin(),
        baseUrl,
      );
      const accountId = sidecarAndStorage.getActiveAccountId();
      return {
        baseUrl,
        sessionToken,
        accountId,
        // Share the renderer's system proxy and desktop network behavior.
        fetchImpl: (url, init) => net.fetch(url, { ...init, credentials: "omit" }),
        onDiagnostic: (details) => { void writeDiagnostic("acp.note-access-failed", details); },
        isCurrent: () => sidecarAndStorage.getConfiguredApiBaseUrl() === baseUrl
          && sidecarAndStorage.getDesktopSessionToken() === sessionToken
          && sidecarAndStorage.getActiveAccountId() === accountId,
      };
    },
  }), {
    allowInstall: (sender, event) => sender === getMainWindow()?.webContents && event?.senderFrame === sender.mainFrame,
    adapterPathStore: acpPathStore,
    validateAdapterPath: (filename) => validateTrustedAcpPath(filename, { excludedRoot: app.getPath("userData") }),
    chooseAdapterPath: () => chooseTrustedAcpPath({
      showOpenDialog: (options) => dialog.showOpenDialog(getMainWindow(), options),
      title: desktopDialogCopy(app.getLocale()).chooseAcpExecutable,
      excludedRoot: app.getPath("userData"),
    }),
  });
  onSetReleaseDesktopAcpSessions(() => acpRuntime.releaseWarmSessions());
  await acpRuntime.pruneAdapters().catch(() => {});
  const refreshAdapters = () => { void acpRuntime.installDetected().catch(() => []).then(() => acpRuntime.updateInstalled()).catch(() => {}); };
  const firstAdapterRefresh = setTimeout(refreshAdapters, 10_000);
  firstAdapterRefresh.unref?.();
  const adapterRefreshInterval = setInterval(refreshAdapters, 24 * 60 * 60 * 1000);
  adapterRefreshInterval.unref?.();

  ipcMain.handle("desktop:sync-scheduled-tasks", async (event, tasks) => {
    if (event.sender !== getMainWindow()?.webContents) throw new Error("Scheduled tasks must come from the main window");
    if (!Array.isArray(tasks) || tasks.length > 1_000) throw new Error("Invalid scheduled task list");
    await scheduledTaskScheduler.reconcile(tasks);
    return { scheduled: scheduledTaskScheduler.entries.size };
  });
  registerDesktopNotificationIpc(ipcMain, {
    isAllowedSender: (event) => event.sender === getMainWindow()?.webContents && event.senderFrame === event.sender.mainFrame,
    isValidMemoId: isValidNoteWindowMemoId,
    isSupported: () => Notification.isSupported(),
    createNotification: (options) => new Notification(options),
    showMainWindow: () => showWindow(getMainWindow()),
    sendCommand: (command) => sendDesktopCommand(command),
  });
  registerConnectorIpc(ipcMain, desktopConnectorExecutor, {
    isAllowedSender: (event) => event.sender === getMainWindow()?.webContents,
    onSyncSchedules: async (tasks) => {
      await connectorScheduler.reconcile(tasks);
      return { scheduled: connectorScheduler.entries.size };
    },
  });
  ipcMain.handle("desktop:record-renderer-error", async (event, details) => {
    if (!isAppRendererSender(event)) throw new Error("Renderer diagnostics must come from the main window");
    await writeDiagnostic("renderer.react-error", normalizeDesktopDiagnostic(details));
    return { recorded: true };
  });
  registerNoteWindowIpc(ipcMain, {
    getMainWindow,
    noteWindows,
    isAppRendererSender,
    showMainWindow: () => showWindow(getMainWindow()),
    sendDesktopCommand,
  });
  ipcMain.handle("desktop:open-renderer-issue", async (event, details) => {
    if (event.sender !== getMainWindow()?.webContents) throw new Error("Renderer issue reports must come from the main window");
    await openDesktopDiagnosticIssue(details);
    return { opened: true };
  });

  ipcMain.handle("desktop:clear-local-data", async (event) => {
    if (event.sender !== getMainWindow()?.webContents) throw new Error("Local data reset must come from the main window");
    if (process.platform !== "darwin" || !app.isPackaged) throw new Error("Local data reset is only available in the packaged macOS app");
    if (requestedUserDataDirectory) throw new Error("Local data reset is unavailable with a custom user-data directory");
    if (localDataResetScheduled) return { scheduled: true };
    await noteWindows.closeAll();

    try {
      await scheduleMacLocalDataReset({
        appDataDirectory: app.getPath("appData"),
        executablePath: app.getPath("exe"),
        parentPid: process.pid,
        userDataDirectory: app.getPath("userData"),
      });
    } catch (error) {
      await writeDiagnostic("local-data-reset.schedule-failed", {
        code: error instanceof LocalDataResetError ? error.code : "unexpected",
        message: error instanceof Error ? error.message : String(error),
        cause: error instanceof LocalDataResetError && error.cause instanceof Error ? error.cause.message : undefined,
      });
      return {
        scheduled: false,
        errorCode: error instanceof LocalDataResetError ? error.code : "unexpected",
      };
    }

    // Only begin shutting down once the detached reset helper has definitely
    // started. From this point on, exiting lets that helper remove userData and
    // relaunch the app, so non-critical cleanup failures must not strand the
    // application in a half-stopped state.
    localDataResetScheduled = true;
    setQuitting(true);
    setShutdownCleanupStarted(true);
    const forcedExitTimer = setTimeout(() => app.exit(0), 5000);
    forcedExitTimer.unref();
    sidecarAndStorage.clearSidecarRestartTimer();
    try {
      shellMenuController.destroyTray();
    } catch (error) {
      void writeDiagnostic("local-data-reset.tray-cleanup-failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
    if (backupCheckTimer) clearInterval(backupCheckTimer);
    await backupManager?.close();
    await sidecarAndStorage.stopSidecar().catch((error) => writeDiagnostic("local-data-reset.sidecar-stop-failed", {
      message: error instanceof Error ? error.message : String(error),
    }));
    const storageResults = await Promise.allSettled([
      Promise.resolve().then(() => session.defaultSession.clearStorageData()),
      Promise.resolve().then(() => session.defaultSession.clearCache()),
    ]);
    const storageFailure = storageResults.find((result) => result.status === "rejected");
    if (storageFailure) {
      void writeDiagnostic("local-data-reset.storage-cleanup-failed", {
        message: storageFailure.reason instanceof Error ? storageFailure.reason.message : String(storageFailure.reason),
      });
    }

    clearTimeout(forcedExitTimer);
    setTimeout(() => app.exit(0), 50).unref();
    return { scheduled: true };
  });

  ipcMain.handle("desktop:set-api-base-url", async (event, value) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error("Instance changes must come from the main window");
    }
    if (instanceChangePending) throw new Error("An instance change is already in progress");
    const normalized = typeof value === "string" ? value.trim().replace(/\/$/, "") : "";
    if (normalized) {
      let parsed;
      try { parsed = new URL(normalized); } catch { throw new Error("Desktop API URL must be a valid HTTP(S) URL"); }
      if (!instanceOrigin(parsed.href) || parsed.hash || parsed.search) {
        throw new Error("Desktop API URL must use HTTP(S) without credentials, query, or fragment");
      }
    }
    const configuredApiBaseUrl = sidecarAndStorage.getConfiguredApiBaseUrl();
    if (normalized === configuredApiBaseUrl) return configuredApiBaseUrl;
    const previousAttachmentSession = attachmentSessionActive;
    const previousInstanceUrl = configuredApiBaseUrl;
    instanceChangePending = true;
    attachmentSessionActive = false;
    attachmentWriteback?.suspend();
    try {
      if (configuredApiBaseUrl && instanceOrigin(normalized) !== instanceOrigin(configuredApiBaseUrl)) {
        const copy = desktopDialogCopy(app.getLocale());
        const answer = await dialog.showMessageBox(getMainWindow(), {
          type: "warning",
          title: copy.switchInstanceTitle,
          message: copy.switchInstanceMessage,
          detail: `${configuredApiBaseUrl} → ${normalized}`,
          buttons: [copy.cancel, copy.switchInstance],
          defaultId: 0,
          cancelId: 0,
        });
        if (answer.response !== 1) throw new Error("Instance change cancelled");
        await noteWindows.closeAll();
        await backupManager.setContext(null);
        await sidecarAndStorage.saveDesktopSessionToken("");
      }
      // Note windows save into the current instance before it changes.
      await noteWindows.closeAll();
      scheduledTaskScheduler.clear();
      await backupManager.setContext(null);
      const temporaryInstancePath = `${sidecarAndStorage.instanceUrlPath()}.tmp`;
      await writeFile(temporaryInstancePath, normalized, { mode: 0o600 });
      await rename(temporaryInstancePath, sidecarAndStorage.instanceUrlPath());
      sidecarAndStorage.setConfiguredApiBaseUrl(normalized);
      if (sidecarAndStorage.getSidecar()) {
        await sidecarAndStorage.stopSidecar();
        const nextSidecar = await sidecarAndStorage.startSidecar(sidecarAndStorage.getActiveAccountId());
        if (!nextSidecar) throw new Error("EdgeEver sidecar is unavailable after changing instance");
        await nextSidecar.waitUntilReady();
      }
      await refreshBackupContext();
      void backupManager.tick();
      return sidecarAndStorage.getConfiguredApiBaseUrl();
    } finally {
      instanceChangePending = false;
      if (sidecarAndStorage.getConfiguredApiBaseUrl() === previousInstanceUrl) attachmentSessionActive = previousAttachmentSession;
    }
  });

  ipcMain.handle("desktop:update-status", () => desktopUpdateStatus());
  ipcMain.handle("desktop:check-update", async () => {
    try {
      await checkForDesktopUpdate("manual", { force: true, throwOnError: true });
    } catch (error) {
      // Return structured details rather than losing them in Electron IPC errors.
      if (!getUpdateError()) recordUpdateError(error, "check");
    }
    return desktopUpdateStatus();
  });
  ipcMain.handle("desktop:download-update", () => downloadTrustedDesktopUpdate("manual-download"));
  ipcMain.handle("desktop:install-update", () => installDownloadedUpdate());

  const authorizeAttachment = (event) => {
    if (!isAppRendererSender(event) || instanceChangePending
      || !isAllowedAppNavigation(event.senderFrame.url, sidecarAndStorage.desktopRendererEntryUrl())) {
      throw new Error("Attachment request forbidden");
    }
  };
  const attachmentScope = () => JSON.stringify([
    sidecarAndStorage.getConfiguredApiBaseUrl(),
    sidecarAndStorage.getActiveAccountId(),
    sidecarAndStorage.getDesktopSessionToken(),
  ]);
  const requestAttachment = async (path, init, assertCurrent, progress) => {
    assertCurrent();
    const url = `${sidecarAndStorage.getConfiguredApiBaseUrl()}/api/v1${path}`;
    const token = credentialForUrl(
      sidecarAndStorage.getDesktopSessionToken(),
      sidecarAndStorage.getDesktopSessionTokenOrigin(),
      url,
    );
    const cookies = await session.defaultSession.cookies.get({ url });
    assertCurrent();
    const headers = resourceRequestHeaders({ cookies, sessionToken: token });
    const response = init.method === "PUT"
      ? await uploadAttachmentSnapshot(net, url, { ...init, headers }, progress)
      : await net.fetch(url, { ...init, headers, redirect: "error" });
    try { assertCurrent(); } catch (error) { await response.body?.cancel(); throw error; }
    return response;
  };
  attachmentWriteback = createAttachmentWritebackManager({
    getContext: () => attachmentSessionActive && !instanceChangePending && sidecarAndStorage.getActiveAccountId()
      ? { key: attachmentScope(), directory: join(sidecarAndStorage.sidecarDataDirectory(sidecarAndStorage.getActiveAccountId()), "opened-attachments") }
      : null,
    resolveResourceId: async (url, assertCurrent) => {
      if (url.startsWith("edgeever-resource:")) return resourceIdFromRequest(url);
      const directory = sidecarAndStorage.stagedResourceDirectory();
      const metadata = await readStagedResourceMetadata(directory, resourceIdFromRequest(url));
      assertCurrent();
      return isSafeResourceId(metadata.resourceId) ? metadata.resourceId : null;
    },
    replace: (input) => replaceAttachmentResource(requestAttachment, input),
    onSaved: async ({ resource, bytes, assertCurrent }) => {
      assertCurrent();
      const directory = sidecarAndStorage.resourceCacheDirectory();
      const currentSidecar = sidecarAndStorage.getSidecar();
      const bytesPath = join(directory, `${resource.id}.bin`);
      await sidecarAndStorage.resourceCacheWrites.replace(bytesPath, async () => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await restrictDirectory(directory);
        assertCurrent();
        await writeAttachmentFile(bytesPath, bytes);
        await writeAttachmentFile(join(directory, `${resource.id}.json`), JSON.stringify({
          contentType: resource.mimeType,
          byteSize: resource.byteSize,
          sha256: resource.sha256,
        }));
      });
      assertCurrent();
      if (!currentSidecar) throw new Error("Sidecar unavailable");
      await currentSidecar.request("resource.cache", { resource });
      assertCurrent();
      for (const window of BrowserWindow.getAllWindows()) {
        if (isAllowedAppNavigation(window.webContents.getURL(), sidecarAndStorage.desktopRendererEntryUrl())) {
          window.webContents.send("desktop:attachment-resource-saved", resource);
        }
      }
    },
  });
  registerAttachmentWritebackIpc(ipcMain, {
    manager: attachmentWriteback,
    authorize: authorizeAttachment,
    getScope: attachmentScope,
    reveal: (path) => shell.showItemInFolder(path),
  });
  attachmentWritebackTimer = setInterval(() => {
    void attachmentWriteback.tick().catch((error) => writeDiagnostic("attachment.writeback-failed", { message: error.message }));
  }, 2000);
  registerAttachmentOpenIpc(ipcMain, {
    writeback: attachmentWriteback,
    authorize: authorizeAttachment,
    getScope: attachmentScope,
    getDirectory: () => join(sidecarAndStorage.sidecarDataDirectory(sidecarAndStorage.getActiveAccountId()), "opened-attachments"),
    readResource: async (url, signal, assertCurrent) => {
      if (url.startsWith("edgeever-staged:")) {
        return sidecarAndStorage.handleStagedResourceProtocolRequest(new Request(url, { signal }), assertCurrent);
      }
      return sidecarAndStorage.handleResourceProtocolRequest(new Request(url, { signal, cache: "reload" }), assertCurrent);
    },
    openPath: (path) => shell.openPath(path),
  });
  registerStagedResourceIpc(ipcMain, {
    getStagedResourceDirectory: sidecarAndStorage.stagedResourceDirectory,
    getResourceCacheDirectory: sidecarAndStorage.resourceCacheDirectory,
    handleResourceProtocolRequest: sidecarAndStorage.handleResourceProtocolRequest,
  });

  const macShareExtension = {
    platform: process.platform,
    packaged: app.isPackaged,
    executablePath: process.execPath,
    exists: existsSync,
    execFile,
  };
  let macShareExtensionRegistration = Promise.resolve();
  registerWeChatShareIpc(ipcMain, {
    wechatShare,
    macShareExtension,
    getMacShareExtensionRegistration: () => macShareExtensionRegistration,
    isAppRendererSender,
    getMainWindow,
    getUserDataPath: () => app.getPath("userData"),
    openExternal: (url) => shell.openExternal(url),
    getSystemVersion: () => process.getSystemVersion(),
  });
  macShareExtensionRegistration = registerMacShareExtension(macShareExtension).then((registered) => {
    if (registered) void writeDiagnostic("share-extension.registered");
  }).catch((error) => {
    void writeDiagnostic("share-extension.register-failed", {
      message: error instanceof Error ? error.message : String(error),
    });
  });

  return {
    stopBackgroundTimers: () => {
      if (backupCheckTimer) clearInterval(backupCheckTimer);
      if (attachmentWritebackTimer) clearInterval(attachmentWritebackTimer);
      cloudOAuth.dispose();
      attachmentSessionActive = false;
      attachmentWriteback?.suspend();
    },
    closeBackupManager: () => backupManager?.close(),
  };
};
