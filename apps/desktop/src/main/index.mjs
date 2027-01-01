import { app, autoUpdater as nativeAutoUpdater, Notification, BrowserWindow, Menu, Tray, globalShortcut, nativeImage, nativeTheme, ipcMain, session, net, protocol, shell, dialog, safeStorage, clipboard, ClipboardItem, powerMonitor, desktopCapturer, screen, systemPreferences, utilityProcess } from "electron";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { release as osRelease } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import electronUpdater from "electron-updater";
import { createAiDirectRuntime } from "./ai-direct.mjs";
import { DESKTOP_APP_SCHEME } from "./app-protocol.mjs";
import { createDesktopConnectorExecutor } from "./connector-executor.mjs";
import { desktopDialogCopy, formatDesktopCopy } from "./desktop-copy.mjs";
import { createDesktopDiagnosticsRuntime } from "./desktop-diagnostics-runtime.mjs";
import { createDesktopTelemetryReporter } from "./desktop-telemetry.mjs";
import { resourceRequestHeaders } from "./resource-request.mjs";
import { credentialForUrl } from "./session-credential.mjs";
import { createDesktopShellMenuController } from "./desktop-shell-menu.mjs";
import { createDesktopUpdateController } from "./desktop-update-controller.mjs";
import { isSupportedAssociatedFile } from "./file-association.mjs";
import { createGlobalShortcutController } from "./global-shortcut-controller.mjs";
import { toggleMainWindow } from "./global-shortcut.mjs";
import { createHeadingShortcutGuard } from "./heading-shortcut.mjs";
import {
  commandLineOpensContent,
  createLoginItemController,
  shouldStartHidden,
} from "./login-item.mjs";
import { registerDesktopMainIpc } from "./main-ipc-handlers.mjs";
import { registerResourceDownloadMtime } from "./resource-download-mtime.mjs";
import {
  applyMacDockIcon,
  confirmMacInstallation as confirmMacInstallationHelper,
  ejectMountedMacInstallers as ejectMountedMacInstallersHelper,
  promptMoveFromMountedInstaller,
} from "./main-mac-install.mjs";
import { createSidecarAndStorageController } from "./main-sidecar-and-storage.mjs";
import { createMainWindowsController } from "./main-windows-and-recovery.mjs";
import { createMenuBarPreferenceController } from "./menu-bar-preference.mjs";
import { createPermissionRequestHandler } from "./permission-policy.mjs";
import { createElectronPublicFetch, createPluginPublicNetworkRuntime } from "./plugin-public-network.mjs";
import { ScheduledTaskScheduler } from "./scheduled-task-scheduler.mjs";
import { createScreenshotImportController } from "./screenshot-import-controller.mjs";
import { createUpdateDiagnostic } from "./update-diagnostics.mjs";
import { createUpdateNetworkDiagnostics } from "./update-network-diagnostics.mjs";
import { normalizeUpdateProgress } from "./update-progress.mjs";
import { userDataDirectoryFromArguments } from "./user-data-directory.mjs";
import { shouldQuitAfterAllWindowsClosed } from "./window-lifecycle.mjs";
import { createAgentSessionScanner } from "./agent-sessions.mjs";
import { createWindowMaterialController } from "./window-material.mjs";
import { showWindow } from "./window-visibility.mjs";
import { registerWindowsShareMenu } from "./windows-share-menu.mjs";
import { inspectWindowsTaskbarShortcuts } from "./windows-taskbar-diagnostics.mjs";
import {
  fetchTrustedWindowsUpdate,
  verifyDownloadedWindowsUpdate,
} from "./windows-update-trust.mjs";

const { autoUpdater } = electronUpdater;
const headingShortcutGuard = createHeadingShortcutGuard();
const noteWindowHeadingShortcutGuards = new WeakMap();
let menuBarPreferences = null;

const linuxUpdateTestMode = process.platform === "linux"
  && process.env.GITHUB_ACTIONS === "true"
  && process.env.EDGE_EVER_DESKTOP_UPDATE_TEST === "1";
const linuxUpdateTestFeedUrl = linuxUpdateTestMode
  ? process.env.EDGE_EVER_DESKTOP_UPDATE_TEST_FEED_URL || ""
  : "";
const requestedUserDataDirectory = linuxUpdateTestMode
  ? process.env.EDGE_EVER_DESKTOP_UPDATE_TEST_USER_DATA || userDataDirectoryFromArguments(process.argv)
  : userDataDirectoryFromArguments(process.argv);
if (requestedUserDataDirectory) app.setPath("userData", requestedUserDataDirectory);

const currentDirectory = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = join(currentDirectory, app.isPackaged ? "../../.." : "../../../..");
const webUrl = process.env.EDGE_EVER_DESKTOP_WEB_URL || "http://127.0.0.1:5173";
// A packaged desktop app is self-hosted-client software: its instance URL must
// come from the user-facing first-run setup, never from the build environment.
// Environment URLs are intentionally limited to local development.
const apiBaseUrl = (!app.isPackaged && (process.env.EDGE_EVER_API_URL || process.env.EDGE_EVER_DESKTOP_WEB_URL)
  ? process.env.EDGE_EVER_API_URL || webUrl
  : "").replace(/\/$/, "");

let isQuitting = false;
let updateState = "idle";
let updateError = null;
let updateProgress = null;
let desktopUpdateController = null;
let updateCheckTimer = null;
let lastUpdateCheckAt = 0;
let downloadedUpdateVersion = null;
let promptedUpdateVersion = null;
let shutdownCleanupStarted = false;
let releaseDesktopAcpSessions = async () => {};
let recoveredAfterAbnormalExit = false;
let ipcCleanup = null;

const updateCheckIntervalMs = 60 * 60 * 1_000;
const updateCheckFocusThrottleMs = 15 * 60 * 1_000;
const hasSingleInstanceLock = app.requestSingleInstanceLock();
const globalShortcutPath = () => join(app.getPath("userData"), "global-shortcut.json");
const crashMarkerPath = () => join(app.getPath("userData"), "last-session-active");
const installationMarkerPath = () => join(app.getPath("userData"), "installation-confirmed");

const desktopPublicFetch = createElectronPublicFetch({
  request: (options) => net.request(options),
  resolveProxy: (url) => session.defaultSession.resolveProxy(url),
});
const pluginPublicNetwork = createPluginPublicNetworkRuntime({
  fetchPublic: desktopPublicFetch,
});
const aiDirect = createAiDirectRuntime({
  fetchImpl: (url, init) => net.fetch(url, { ...init, credentials: "omit" }),
});

protocol.registerSchemesAsPrivileged([{
  scheme: DESKTOP_APP_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
}, {
  scheme: "edgeever-resource",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}, {
  scheme: "edgeever-staged",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

const sidecarAndStorage = createSidecarAndStorageController({
  app,
  BrowserWindow,
  session,
  net,
  protocol,
  safeStorage,
  projectRoot,
  webUrl,
  apiBaseUrl,
  getMainWindow: () => windowsController.getMainWindow(),
  isQuitting: () => isQuitting,
  isShutdownCleanupStarted: () => shutdownCleanupStarted,
  writeDiagnostic: (event, details) => writeDiagnostic(event, details),
});

const diagnosticsRuntime = createDesktopDiagnosticsRuntime({
  app,
  shell,
  getDataDir: () => sidecarAndStorage.sidecarDataDirectory(sidecarAndStorage.getActiveAccountId()),
});
const logPath = () => diagnosticsRuntime.logPath();
const writeDiagnostic = (event, details = {}) => diagnosticsRuntime.writeDiagnostic(event, details);
const desktopRuntimeSystemInfo = () => diagnosticsRuntime.runtimeSystemInfo();
const openDesktopDiagnosticIssue = (details) => diagnosticsRuntime.openDiagnosticIssue(details);

process.on("uncaughtException", (error) => { void writeDiagnostic("main.uncaught-exception", { message: error.message, stack: error.stack }); });
process.on("unhandledRejection", (reason) => { void writeDiagnostic("main.unhandled-rejection", { message: reason instanceof Error ? reason.message : String(reason) }); });

const windowMaterialController = createWindowMaterialController({
  platform: process.platform,
  osRelease: osRelease(),
  nativeTheme,
  getMainWindow: () => windowsController.getMainWindow(),
  writeDiagnostic,
});

const agentSessionScanner = createAgentSessionScanner({
  writeDiagnostic,
});

const windowsController = createMainWindowsController({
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
  getMenuBarPreferences: () => menuBarPreferences,
  windowMaterialController,
  isQuitting: () => isQuitting,
  isUsingPrivateAppProtocol: () => sidecarAndStorage.isUsingPrivateAppProtocol(),
  desktopRendererEntryUrl: () => sidecarAndStorage.desktopRendererEntryUrl(),
  readWindowState: () => sidecarAndStorage.readWindowState(),
  saveWindowState: () => sidecarAndStorage.saveWindowState(),
  buildApplicationMenu: () => shellMenuController.buildApplicationMenu(),
  logPath,
  writeDiagnostic,
  openDesktopDiagnosticIssue,
});

const pendingScheduledTaskRuns = [];
const sendScheduledTaskRun = (task, scheduledFor) => {
  const mainWindow = windowsController.getMainWindow();
  const payload = { task, scheduledFor: scheduledFor.toISOString() };
  if (!mainWindow || mainWindow.isDestroyed() || !windowsController.isRendererReady()) {
    pendingScheduledTaskRuns.push(payload);
    return;
  }
  mainWindow.webContents.send("desktop:scheduled-task", payload);
};
const scheduledTaskScheduler = new ScheduledTaskScheduler({
  onRun: async (task, scheduledFor) => sendScheduledTaskRun(task, scheduledFor),
  onError: (error, task) => void writeDiagnostic("scheduled-task.scheduler-error", {
    taskId: task?.id,
    message: error instanceof Error ? error.message : String(error),
  }),
});
const pendingConnectorScheduleRuns = [];
const sendConnectorScheduleRun = (task, scheduledFor) => {
  const mainWindow = windowsController.getMainWindow();
  const payload = { task, scheduledFor: scheduledFor.toISOString() };
  if (!mainWindow || mainWindow.isDestroyed() || !windowsController.isRendererReady()) {
    pendingConnectorScheduleRuns.push(payload);
    return;
  }
  mainWindow.webContents.send("desktop:connector-schedule-run", payload);
};
const connectorScheduler = new ScheduledTaskScheduler({
  onRun: async (task, scheduledFor) => sendConnectorScheduleRun(task, scheduledFor),
  onError: (error, task) => void writeDiagnostic("connector.scheduler-error", {
    taskId: task?.id,
    message: error instanceof Error ? error.message : String(error),
  }),
});
const desktopConnectorExecutor = createDesktopConnectorExecutor();

const flushPendingScheduledTaskRuns = () => {
  const mainWindow = windowsController.getMainWindow();
  if (!windowsController.isRendererReady() || !mainWindow || mainWindow.isDestroyed()) return;
  while (pendingScheduledTaskRuns.length > 0) {
    mainWindow.webContents.send("desktop:scheduled-task", pendingScheduledTaskRuns.shift());
  }
  while (pendingConnectorScheduleRuns.length > 0) {
    mainWindow.webContents.send("desktop:connector-schedule-run", pendingConnectorScheduleRuns.shift());
  }
};

const screenshotImportController = createScreenshotImportController({
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  desktopCapturer,
  screen,
  currentDirectory,
  getMainWindow: () => windowsController.getMainWindow(),
  isRendererReady: () => windowsController.isRendererReady(),
  isQuitting: () => isQuitting,
  writeDiagnostic: (event, details) => writeDiagnostic(event, details),
});
const captureScreenshotToNote = () => screenshotImportController.captureToNote();

const toggleWindowFromGlobalShortcut = () => toggleMainWindow({
  window: windowsController.getMainWindow(),
  showWindow,
  activateApp: process.platform === "darwin" ? () => app.show() : undefined,
});
const captureScreenFromGlobalShortcut = () => { void captureScreenshotToNote(); };
const globalShortcutController = createGlobalShortcutController({
  globalShortcut,
  getShortcutPath: globalShortcutPath,
  onToggleWindow: toggleWindowFromGlobalShortcut,
  onCaptureScreenshot: captureScreenFromGlobalShortcut,
  onRefreshTrayMenu: () => shellMenuController.refreshTrayMenu(),
  writeDiagnostic: (event, details) => writeDiagnostic(event, details),
});

const shellMenuController = createDesktopShellMenuController({
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  projectRoot,
  isNoteWindowContents: (contents) => windowsController.noteWindows.isNoteWindowContents(contents),
  sendDesktopCommand: (command) => windowsController.sendDesktopCommand(command),
  applyMenuBarPreferences: () => menuBarPreferences?.applyAll(),
  getScreenshotShortcut: () => globalShortcutController.getScreenshotShortcut(),
  isUpdateDownloaded: () => updateState === "downloaded",
  isQuitting: () => isQuitting,
  onShowMainWindow: () => showWindow(windowsController.getMainWindow()),
  onCaptureScreenshot: () => captureScreenshotToNote(),
  onInstallUpdate: () => installDownloadedUpdate(),
  onQuit: () => { isQuitting = true; app.quit(); },
});

const desktopUpdateStatus = () => ({
  state: updateState,
  version: downloadedUpdateVersion,
  error: updateError,
  progress: updateProgress,
});

const updateNetworkDiagnostics = createUpdateNetworkDiagnostics({
  write: writeDiagnostic,
  onChange: () => {
    const network = updateNetworkDiagnostics.snapshot();
    if (updateError?.network?.checkId !== network.checkId) return;
    updateError = { ...updateError, network };
    publishDesktopUpdateStatus();
  },
});

const recordUpdateError = (error, stage) => {
  updateError = createUpdateDiagnostic(error, {
    stage,
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    network: updateNetworkDiagnostics.snapshot(),
  });
};

const publishDesktopUpdateStatus = () => {
  const mainWindow = windowsController.getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("desktop:update-status-changed", desktopUpdateStatus());
};

const installDownloadedUpdate = (expectedVersion) =>
  desktopUpdateController?.install(expectedVersion) ?? Promise.resolve({ started: false });

const downloadTrustedDesktopUpdate = (reason) =>
  desktopUpdateController?.download(reason) ?? Promise.resolve();

const promptForDownloadedUpdate = async (version) => {
  const promptKey = version || "unknown";
  if (isQuitting || promptedUpdateVersion === promptKey) return;
  promptedUpdateVersion = promptKey;
  const mainWindow = windowsController.getMainWindow();
  showWindow(mainWindow);
  const copy = desktopDialogCopy(app.getLocale());
  const result = await dialog.showMessageBox(mainWindow, {
    type: "info",
    title: copy.updateReadyTitle,
    message: version ? formatDesktopCopy(copy.updateReadyMessage, { version }) : copy.updateReadyLatestMessage,
    detail: copy.updateReadyDetail,
    buttons: [copy.restartToUpdate, copy.later],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (result.response === 0) {
    void installDownloadedUpdate(version);
  } else {
    void writeDiagnostic("update.install-deferred", { version });
  }
};

const checkForDesktopUpdate = (reason, { force = false, throwOnError = false } = {}) => {
  if (!desktopUpdateController) return Promise.resolve(null);
  if (!force && Date.now() - lastUpdateCheckAt < updateCheckFocusThrottleMs) return Promise.resolve(null);
  const result = desktopUpdateController.check(reason);
  return throwOnError ? result : result.catch(() => null);
};

const configureAutoUpdater = () => {
  if (!app.isPackaged || process.env.EDGE_EVER_DISABLE_AUTO_UPDATE === "1") return;
  // Observe the exact session used by electron-updater, plus net.fetch metadata.
  // No setProxy, request headers, bodies, credentials or response bodies are collected.
  for (const [name, getSession] of [
    ["electron-updater", () => autoUpdater.netSession],
    ["default-metadata", () => session.defaultSession],
  ]) {
    try { updateNetworkDiagnostics.observeSession(getSession(), name); }
    catch (error) {
      void writeDiagnostic("update.network-diagnostics-unavailable", {
        session: name,
        code: createUpdateDiagnostic(error, { stage: "diagnostics" }).code,
      });
    }
  }
  if (linuxUpdateTestMode) {
    if (!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(linuxUpdateTestFeedUrl)) {
      throw new Error("Linux update verification requires a loopback HTTP feed");
    }
    autoUpdater.setFeedURL({ provider: "generic", url: linuxUpdateTestFeedUrl });
    autoUpdater.disableDifferentialDownload = true;
    void writeDiagnostic("update.test-started", {
      version: app.getVersion(),
      appImage: process.env.APPIMAGE || null,
    });
  }
  desktopUpdateController = createDesktopUpdateController({
    updater: autoUpdater,
    platform: process.platform,
    nativeUpdater: nativeAutoUpdater,
    quitApplication: () => app.quit(),
    fetchWindowsMetadata: (options) => fetchTrustedWindowsUpdate({ ...options, fetchImpl: net.fetch }),
    verifyWindowsPackage: verifyDownloadedWindowsUpdate,
    onStatus: (status) => {
      updateState = status.state;
      downloadedUpdateVersion = status.version;
      updateProgress = status.progress ? normalizeUpdateProgress(status.progress) : null;
      updateError = null;
      shellMenuController.refreshTrayMenu();
      publishDesktopUpdateStatus();
    },
    onError: (error, stage) => {
      isQuitting = false;
      recordUpdateError(error, stage);
      publishDesktopUpdateStatus();
    },
    onCheckStarted: (reason) => {
      lastUpdateCheckAt = Date.now();
      updateError = null;
      updateNetworkDiagnostics.beginCheck();
      publishDesktopUpdateStatus();
      void writeDiagnostic("update.check-started", { reason });
    },
    onStage: (stage) => updateNetworkDiagnostics.setStage(stage),
    onSettled: () => updateNetworkDiagnostics.stop(),
    log: (event, details) => {
      const written = writeDiagnostic(event, details);
      if (linuxUpdateTestMode && event === "update.not-available") {
        void written.finally(() => setTimeout(() => app.quit(), 100));
      }
    },
    beforeInstall: () => { isQuitting = true; },
    onDownloaded: (version) => {
      if (linuxUpdateTestMode) {
        void installDownloadedUpdate(version);
        return;
      }
      void promptForDownloadedUpdate(version).catch((error) => {
        promptedUpdateVersion = null;
        void writeDiagnostic("update.prompt-failed", { message: error.message });
      });
    },
  });
  void checkForDesktopUpdate("startup", { force: true });
  updateCheckTimer = setInterval(() => {
    void checkForDesktopUpdate("interval", { force: true });
  }, updateCheckIntervalMs);
  powerMonitor.on("resume", () => {
    void checkForDesktopUpdate("resume", { force: true });
    void scheduledTaskScheduler.runMissedOccurrences();
  });
};

const ejectMountedMacInstallers = () => ejectMountedMacInstallersHelper({ app, writeDiagnostic });
const confirmMacInstallation = () => confirmMacInstallationHelper({
  app,
  dialog,
  getMainWindow: () => windowsController.getMainWindow(),
  installationMarkerPath,
  writeDiagnostic,
});

const startApplication = async () => {
  applyMacDockIcon({ app, nativeImage, projectRoot });
  if (await promptMoveFromMountedInstaller({ app, dialog, writeDiagnostic })) return;
  if (!hasSingleInstanceLock) {
    app.quit();
    return;
  }
  await sidecarAndStorage.loadConfiguredApiBaseUrl();
  await sidecarAndStorage.loadDesktopSessionToken();
  app.setAsDefaultProtocolClient("edgeever");
  recoveredAfterAbnormalExit = existsSync(crashMarkerPath());
  void writeDiagnostic(recoveredAfterAbnormalExit ? "session.recovered-after-abnormal-exit" : "session.started");
  void inspectWindowsTaskbarShortcuts({
    platform: process.platform,
    packaged: app.isPackaged,
    appData: app.getPath("appData"),
    executable: app.getPath("exe"),
    readdir,
    readShortcutLink: (path) => shell.readShortcutLink(path),
    existsSync,
  }).then((result) => {
    if (result) return writeDiagnostic("windows.taskbar-shortcuts", result);
  }).catch((error) => { void writeDiagnostic("windows.taskbar-shortcuts-unavailable", { message: error.message }); });
  await writeFile(crashMarkerPath(), new Date().toISOString());
  session.defaultSession.setPermissionRequestHandler(createPermissionRequestHandler({
    isAppWebContents: windowsController.isAppWebContents,
    getRendererUrl: sidecarAndStorage.desktopRendererEntryUrl,
    requestAudioAccess: () => (
      process.platform === "darwin" && typeof systemPreferences?.askForMediaAccess === "function"
        ? systemPreferences.askForMediaAccess("microphone")
        : Promise.resolve(true)
    ),
  }));
  sidecarAndStorage.registerDesktopAppProtocol();
  sidecarAndStorage.registerResourceProtocol();
  registerResourceDownloadMtime(session.defaultSession, {
    getStagedResourceDirectory: sidecarAndStorage.stagedResourceDirectory,
    getResourceCacheDirectory: sidecarAndStorage.resourceCacheDirectory,
    getIntegrity: (resourceId) => sidecarAndStorage.getSidecar()?.request("resource.integrity", { resourceId }),
    getApiBaseUrl: () => sidecarAndStorage.getConfiguredApiBaseUrl(),
    getRequestHeaders: async (sourceUrl) => {
      const sessionToken = credentialForUrl(
        sidecarAndStorage.getDesktopSessionToken(),
        sidecarAndStorage.getDesktopSessionTokenOrigin(),
        sourceUrl,
      );
      const cookies = await session.defaultSession.cookies.get({ url: sourceUrl });
      return resourceRequestHeaders({ cookies, sessionToken });
    },
    fetch: (url, init) => net.fetch(url, init),
  });
  await sidecarAndStorage.preparePackagedRendererOrigin();
  const initialSidecar = await sidecarAndStorage.startSidecar();
  if (!initialSidecar) {
    throw Object.assign(new Error("EdgeEver sidecar is unavailable"), {
      sidecarMissing: true,
      sidecarPath: sidecarAndStorage.sidecarPath,
    });
  }
  await initialSidecar.waitUntilReady();
  void writeDiagnostic("sidecar.ready", { scope: sidecarAndStorage.getSidecarScopeKey() });
  shellMenuController.createTray();
  await globalShortcutController.load();
  menuBarPreferences = createMenuBarPreferenceController({
    platform: process.platform,
    preferencePath: join(app.getPath("userData"), "menu-bar.json"),
    readFile,
    writeFile,
    rename,
    unlink,
    getWindows: () => [windowsController.getMainWindow(), ...windowsController.noteWindows.windows()].filter(Boolean),
    // Windows uses a hidden titleBarOverlay, so Alt+0 opens the app menu as a popup.
    onPopupMenuBar: process.platform === "win32"
      ? (targetWindow) => {
          const menu = Menu.getApplicationMenu();
          if (!menu || targetWindow.isDestroyed?.()) return false;
          menu.popup({ window: targetWindow, x: 12, y: 36 });
          return true;
        }
      : null,
  });
  try {
    await menuBarPreferences.load();
  } catch (error) {
    void writeDiagnostic("menu-bar.load-failed", {
      message: String(error?.message || error).slice(0, 500),
    });
  }
  const loginItems = createLoginItemController({
    platform: process.platform,
    packaged: app.isPackaged,
    executablePath: app.getPath("exe"),
    preferencePath: join(app.getPath("userData"), "login-item.json"),
    readFile,
    writeFile,
    rename,
    unlink,
    getLoginItemSettings: (options) => app.getLoginItemSettings(options),
    setLoginItemSettings: (settings) => app.setLoginItemSettings(settings),
  });
  let loginItemState = loginItems.current();
  try {
    loginItemState = await loginItems.reconcileAtStartup();
  } catch (error) {
    loginItemState = loginItems.current();
    void writeDiagnostic("login-item.reconcile-failed", {
      message: String(error?.message || error).slice(0, 500),
    });
  }
  const startHidden = shouldStartHidden({
    argv: process.argv,
    wasOpenedAtLogin: loginItems.wasOpenedAtLogin(),
    launchMode: loginItemState.launchMode,
    opensContent: commandLineOpensContent(process.argv, { isAssociatedFile: isSupportedAssociatedFile }),
  });
  void writeDiagnostic("login-item.ready", {
    supported: loginItemState.supported,
    openAtLogin: loginItemState.openAtLogin,
    launchMode: loginItemState.launchMode,
    status: loginItemState.status,
    startHidden,
  });

  ipcCleanup = await registerDesktopMainIpc({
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
    getMenuBarPreferences: () => menuBarPreferences,
    windowMaterialController,
    agentSessionScanner,
    getRecoveredAfterAbnormalExit: () => recoveredAfterAbnormalExit,
    flushPendingScheduledTaskRuns,
    desktopRuntimeSystemInfo,
    openDesktopDiagnosticIssue,
    writeDiagnostic,
    desktopUpdateStatus,
    checkForDesktopUpdate,
    downloadTrustedDesktopUpdate,
    installDownloadedUpdate,
    recordUpdateError,
    getUpdateError: () => updateError,
    setQuitting: (value) => { isQuitting = value; },
    setShutdownCleanupStarted: (value) => { shutdownCleanupStarted = value; },
    onSetReleaseDesktopAcpSessions: (fn) => { releaseDesktopAcpSessions = fn; },
  });

  await windowsController.createWindow({ show: !startHidden });
  // Inspecting and ejecting mounted disk images invokes macOS command-line
  // tools and may take several seconds. Keep that maintenance off the
  // user-visible critical path so the first installed launch opens promptly.
  await ejectMountedMacInstallers();
  await confirmMacInstallation();
  void registerWindowsShareMenu({
    platform: process.platform,
    packaged: app.isPackaged,
    exePath: process.execPath,
    locale: app.getLocale(),
    execFile,
    writeShortcutLink: (shortcutPath, operation, options) => shell.writeShortcutLink(shortcutPath, operation, options),
  }).then((result) => {
    if (result.registered) {
      void writeDiagnostic("windows-share-menu.registered", { sendToRegistered: result.sendToRegistered });
    }
  }).catch((error) => {
    void writeDiagnostic("windows-share-menu.register-failed", {
      message: error instanceof Error ? error.message : String(error),
    });
  });
  configureAutoUpdater();
  createDesktopTelemetryReporter({
    app,
    getConfiguredApiBaseUrl: () => sidecarAndStorage.getConfiguredApiBaseUrl(),
    getRequestHeadersForOrigin: async (origin) => {
      const healthUrl = `${origin}/api/health`;
      const sessionToken = credentialForUrl(
        sidecarAndStorage.getDesktopSessionToken(),
        sidecarAndStorage.getDesktopSessionTokenOrigin(),
        healthUrl,
      );
      const cookies = await session.defaultSession.cookies.get({ url: healthUrl }).catch(() => []);
      return resourceRequestHeaders({ cookies, sessionToken });
    },
  }).start();
  windowsController.handleOpenTarget(process.argv);
  windowsController.markProtocolUrlsReady();
  if (process.platform === "darwin" && app.isPackaged) {
    void windowsController.wechatShare().importPending();
    setInterval(() => { void windowsController.wechatShare().importPending(); }, 2_000).unref();
  }
  app.on("activate", () => {
    if (!showWindow(windowsController.getMainWindow())) void windowsController.createWindow();
    void checkForDesktopUpdate("activate");
  });
};

app.on("open-url", (event, url) => {
  event.preventDefault();
  windowsController.queueOrHandleProtocolUrl(url);
});

void app.whenReady().then(startApplication).catch((error) => {
  void windowsController.showMainStartupFailure(error).catch((dialogError) => {
    console.error("Failed to show the desktop startup error", dialogError);
    app.quit();
  });
});

app.on("open-file", (event, filePath) => {
  event.preventDefault();
  windowsController.revealMainWindow();
  void windowsController.importMarkdownFile(filePath);
});

app.on("second-instance", (_event, commandLine) => {
  showWindow(windowsController.getMainWindow());
  windowsController.handleOpenTarget(commandLine);
});

app.on("window-all-closed", () => {
  if (shouldQuitAfterAllWindowsClosed({ rendererOriginMigrationInProgress: sidecarAndStorage.isRendererOriginMigrationInProgress() })) {
    app.quit();
  }
});

app.on("before-quit", (event) => {
  if (desktopUpdateController?.handleBeforeQuit(event)) return;
  if (shutdownCleanupStarted) return;
  event.preventDefault();
  shutdownCleanupStarted = true;
  isQuitting = true;
  screenshotImportController.cancelRegionSelection();
  globalShortcut.unregisterAll();
  scheduledTaskScheduler.clear();
  windowsController.completeStartupGuard();
  windowsController.clearRendererUnresponsiveTimer();
  sidecarAndStorage.clearSidecarRestartTimer();
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  }
  shellMenuController.destroyTray();
  ipcCleanup?.stopBackgroundTimers();
  void (async () => {
    await windowsController.noteWindows.closeAll();
    await ipcCleanup?.closeBackupManager();
    await releaseDesktopAcpSessions().catch(() => {});
    await sidecarAndStorage.stopSidecar();
    await unlink(crashMarkerPath()).catch(() => {});
    await writeDiagnostic("session.quit");
    app.quit();
  })();
});
