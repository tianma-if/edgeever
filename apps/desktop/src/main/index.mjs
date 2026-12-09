import { app, autoUpdater as nativeAutoUpdater, Notification, BrowserWindow, Menu, Tray, globalShortcut, nativeImage, ipcMain, session, net, protocol, shell, dialog, safeStorage, clipboard, ClipboardItem, powerMonitor, desktopCapturer, screen, utilityProcess } from "electron";
import { existsSync } from "node:fs";
import { appendFile, mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { execFile, spawn } from "node:child_process";
import { backgroundNodeExecutable } from "./background-node.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { release as operatingSystemRelease } from "node:os";
import { BackupManager } from "./backup-manager.mjs";
import { OffsiteBackup } from "./backup-offsite.mjs";
import { createBackupWorkerFactory } from "./backup-worker.mjs";
import { registerBackupIpc } from "./backup-ipc.mjs";
import { SidecarRpcClient } from "./rpc.mjs";
import { instanceOrigin, decodeSessionCredential, credentialForUrl, writeSessionCredential, clearInstanceSessionCookie } from "./session-credential.mjs";
import { uploadAttachmentSnapshot } from "./attachment-upload.mjs";
import { resourceRequestHeaders } from "./resource-request.mjs";
import { createResourceCacheWrites, createResourceProtocolHandler, createStagedResourceProtocolHandler } from "./resource-protocol.mjs";
import { isSafeResourceId, resourceIdFromRequest } from "./resource-url.mjs";
import { isSupportedAssociatedFile } from "./file-association.mjs";
import { createWeChatShareController } from "./wechat-share-import.mjs";
import {
  claimMacShareExtensionSetup,
  hasMacShareExtension,
  macShareExtensionSettingsUrl,
  macShareExtensionStatus,
  registerMacShareExtension,
} from "./share-extension-registration.mjs";
import { registerWindowsShareMenu, shareFilePathsFromCommandLine } from "./windows-share-menu.mjs";
import { accountDataDirectory, accountScopeKey } from "./account-scope.mjs";
import { rotateDiagnosticLog } from "./diagnostic-log.mjs";
import { restrictDirectory, restrictFile } from "./file-permissions.mjs";
import {
  STAGED_RESOURCE_PART_BYTES,
  normalizeStagedResourceMetadataInput,
  normalizeStagedResourcePart,
  remapStagedResourceMetadata,
} from "./staged-resource.mjs";
import {
  cacheStagedResourceBytes,
  listPendingStagedResources,
  listStagedResourceMetadata,
  readStagedResourceMetadata,
  recordStagedResourceAlias,
  recordStagedResourceUploadSession,
} from "./staged-resource-alias.mjs";
import {
  isMountedDiskImageVolume,
  isMountedInstallerPath,
  mountedInstallerCandidates,
} from "./installation-location.mjs";
import { userDataDirectoryFromArguments } from "./user-data-directory.mjs";
import { PRINT_PDF_OPTIONS } from "./print-pdf.mjs";
import { createAppWindowOpenHandler, isAllowedAppNavigation, isAllowedPrintPreviewUrl, isResourceDownloadUrl } from "./window-open-policy.mjs";
import { createPermissionRequestHandler } from "./permission-policy.mjs";
import { showWindow } from "./window-visibility.mjs";
import { formatGlobalShortcutForHumans, globalShortcutAccelerator, globalShortcutAcceleratorsConflict, normalizeGlobalShortcutBinding, parseStoredGlobalShortcuts, replaceGlobalShortcut, toggleMainWindow } from "./global-shortcut.mjs";
import { trayIconPath } from "./tray-icon.mjs";
import { writeFileClipboard, writeImageClipboard, writeRichClipboard, writeTextClipboard } from "./clipboard-write.mjs";
import { registerClipboardReadIpc } from "./clipboard-read.mjs";
import { registerAttachmentOpenIpc } from "./attachment-open.mjs";
import { createAttachmentWritebackManager, replaceAttachmentResource, writeAttachmentFile } from "./attachment-writeback.mjs";
import { registerAttachmentWritebackIpc } from "./attachment-writeback-ipc.mjs";
import { captureRegionScreenToNote, captureScreenToNote, createScreenshotCaptureGuard, screenshotImportIpcPayload, writeScreenshotTempPath } from "./screenshot-capture.mjs";
import { cancelScreenshotRegionSelection, openScreenshotRegionSelector } from "./screenshot-region.mjs";
import { LocalDataResetError, scheduleMacLocalDataReset } from "./local-data-reset.mjs";
import { buildDesktopDiagnosticIssueUrl, normalizeDesktopDiagnostic } from "./desktop-diagnostics.mjs";
import { readDesktopDeviceModel } from "./desktop-device-model.mjs";
import { createRendererStartupGuard } from "./renderer-startup-guard.mjs";
import { waitForChildProcessSpawn } from "./child-process-start.mjs";
import { ScheduledTaskScheduler } from "./scheduled-task-scheduler.mjs";
import { createDesktopConnectorExecutor, registerConnectorIpc } from "./connector-executor.mjs";
import { desktopMenuCopy, screenshotRegionCopy } from "./desktop-menu.mjs";
import { desktopDialogCopy, formatDesktopCopy } from "./desktop-copy.mjs";
import { createHeadingShortcutGuard } from "./heading-shortcut.mjs";
import { buildEditContextMenuTemplate } from "./edit-context-menu.mjs";
import {
  fetchTrustedWindowsUpdate,
  verifyDownloadedWindowsUpdate,
} from "./windows-update-trust.mjs";
import electronUpdater from "electron-updater";
import { createDesktopUpdateController } from "./desktop-update-controller.mjs";
import { createUpdateDiagnostic } from "./update-diagnostics.mjs";
import { createUpdateNetworkDiagnostics } from "./update-network-diagnostics.mjs";
import { normalizeUpdateProgress } from "./update-progress.mjs";
import { inspectWindowsTaskbarShortcuts } from "./windows-taskbar-diagnostics.mjs";
import { testPicGoConnection, createPicGoUploadQueue, uploadPicGoImage } from "./picgo.mjs";
import { listImgBedChannels, testImgBedConnection, uploadImgBedImage } from "./imgbed.mjs";
import { createElectronPublicFetch, createPluginPublicNetworkRuntime } from "./plugin-public-network.mjs";
import { createAiDirectRuntime } from "./ai-direct.mjs";
import { chooseTrustedAcpPath, createAcpPathStore, validateTrustedAcpPath } from "./acp-path-store.mjs";
import { createAcpHostRuntime, registerAcpIpc } from "./acp-host.mjs";
import { shouldQuitAfterAllWindowsClosed } from "./window-lifecycle.mjs";
import { createNoteWindowController, isValidNoteWindowMemoId, noteWindowUrl } from "./note-windows.mjs";
import {
  commandLineOpensContent,
  createLoginItemController,
  shouldStartHidden,
} from "./login-item.mjs";
import { createMenuBarPreferenceController } from "./menu-bar-preference.mjs";
import { createDesktopProxyController } from "./desktop-proxy.mjs";
import {
  RENDERER_HIBERNATE_PREPARE_TIMEOUT_MS,
  createRendererHibernateController,
  workingSetBytesFromProcessMemoryInfo,
} from "./renderer-hibernate.mjs";
import {
  DESKTOP_APP_ENTRY_URL,
  DESKTOP_APP_ORIGIN,
  DESKTOP_APP_SCHEME,
  createDesktopAppProtocolHandler,
} from "./app-protocol.mjs";
import {
  RENDERER_STORAGE_MIGRATION_MARKER,
  migrateRendererStorageOrigin,
} from "./renderer-storage-migration.mjs";

const { autoUpdater } = electronUpdater;
const headingShortcutGuard = createHeadingShortcutGuard();
const noteWindowHeadingShortcutGuards = new WeakMap();
let menuBarPreferences = null;
let desktopProxy = null;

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
/**
 * Force Dock to use our multi-resolution app icon. Bundle Info.plist is still
 * the primary source; this covers cases where Launch Services/Dock cache a
 * blank tile after overwrite installs.
 */
const applyMacDockIcon = () => {
  if (process.platform !== "darwin" || !app.dock) return;
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, "icon.icns"), join(process.resourcesPath, "icon.png")]
    : [
        join(projectRoot, "apps/desktop/assets/icon.icns"),
        join(projectRoot, "apps/desktop/assets/icon.png"),
        join(projectRoot, "apps/web/public/pwa-512x512.png"),
      ];
  for (const iconPath of candidates) {
    if (!existsSync(iconPath)) continue;
    const image = nativeImage.createFromPath(iconPath);
    if (!image.isEmpty()) {
      app.dock.setIcon(image);
      return;
    }
  }
};
const webUrl = process.env.EDGE_EVER_DESKTOP_WEB_URL || "http://127.0.0.1:5173";
// A packaged desktop app is self-hosted-client software: its instance URL must
// come from the user-facing first-run setup, never from the build environment.
// Environment URLs are intentionally limited to local development.
const apiBaseUrl = (!app.isPackaged && (process.env.EDGE_EVER_API_URL || process.env.EDGE_EVER_DESKTOP_WEB_URL)
  ? process.env.EDGE_EVER_API_URL || webUrl
  : "").replace(/\/$/, "");
let configuredApiBaseUrl = apiBaseUrl;
const packagedSidecarName = process.platform === "win32" ? "edgeever-sidecar.exe" : "edgeever-sidecar";
const sidecarPath = process.env.EDGE_EVER_SIDECAR_PATH || (app.isPackaged
  ? join(process.resourcesPath, "sidecar", packagedSidecarName)
  : join(projectRoot, "crates/desktop-sidecar/target/debug", packagedSidecarName));

let mainWindow;
let sidecarProcess;
let sidecar;
let tray;
let isQuitting = false;
let updateState = "idle";
let updateError = null;
let updateProgress = null;
let desktopUpdateController = null;
let updateCheckTimer = null;
let lastUpdateCheckAt = 0;
let downloadedUpdateVersion = null;
let promptedUpdateVersion = null;
let sidecarScopeKey = "anonymous";
let activeAccountId = null;
let shutdownCleanupStarted = false;
let releaseDesktopAcpSessions = async () => {};
let sidecarRestartTimer = null;
let sidecarRestartAttempts = 0;
let sidecarRestartInFlight = false;
let localDataResetScheduled = false;
let rendererCrashDialogOpen = false;
let rendererStartupFailureDialogOpen = false;
let rendererStartupGuard = null;
let rendererUnresponsiveTimer = null;
const pluginPublicNetwork = createPluginPublicNetworkRuntime({
  fetchPublic: createElectronPublicFetch({
    request: (options) => net.request(options),
    resolveProxy: (url) => session.defaultSession.resolveProxy(url),
  }),
});
const aiDirect = createAiDirectRuntime({
  fetchImpl: (url, init) => net.fetch(url, { ...init, credentials: "omit" }),
});
let rendererUnresponsiveDialogOpen = false;
let recoveredAfterAbnormalExit = false;
let usePrivateAppProtocol = false;
let rendererOriginMigrationInProgress = false;
const pendingScheduledTaskRuns = [];
const sendScheduledTaskRun = (task, scheduledFor) => {
  const payload = { task, scheduledFor: scheduledFor.toISOString() };
  if (!mainWindow || mainWindow.isDestroyed() || !rendererReady) {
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
  const payload = { task, scheduledFor: scheduledFor.toISOString() };
  if (!mainWindow || mainWindow.isDestroyed() || !rendererReady) {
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
const updateCheckIntervalMs = 60 * 60 * 1_000;
const updateCheckFocusThrottleMs = 15 * 60 * 1_000;
const hasSingleInstanceLock = app.requestSingleInstanceLock();
const windowStatePath = () => join(app.getPath("userData"), "window-state.json");
const globalShortcutPath = () => join(app.getPath("userData"), "global-shortcut.json");
const instanceUrlPath = () => join(app.getPath("userData"), "instance-url");
const sessionTokenPath = () => join(app.getPath("userData"), "session-token");
const crashMarkerPath = () => join(app.getPath("userData"), "last-session-active");
const installationMarkerPath = () => join(app.getPath("userData"), "installation-confirmed");
const logPath = () => join(app.getPath("userData"), "logs", "desktop.log");
let desktopSessionToken = "";
let desktopSessionTokenOrigin = null;
let backupManager = null;
let backupCheckTimer = null;
let attachmentWriteback = null;
let attachmentWritebackTimer = null;
let attachmentSessionActive = false;
const backupSession = () => ({ baseUrl: configuredApiBaseUrl, token: credentialForUrl(desktopSessionToken, desktopSessionTokenOrigin, configuredApiBaseUrl), locale: app.getLocale() });
const refreshBackupContext = () => {
  const seed = backupSession();
  // Startup may authenticate backups before the renderer scopes its sidecar.
  const authenticated = backupManager?.context;
  const accountId = activeAccountId ?? (authenticated?.baseUrl === seed.baseUrl && authenticated?.token === seed.token ? authenticated.accountId : null);
  return backupManager?.setContext({ ...seed, accountId });
};
const checkBackups = async () => {
  if (!backupManager) return;
  await backupManager.restoreContext(backupSession(), (url, init) => net.fetch(url, init));
  await backupManager.tick();
};
let instanceChangePending = false;
let configuredGlobalShortcut = null;
let registeredGlobalShortcut = null;
let configuredScreenshotShortcut = null;
let registeredScreenshotShortcut = null;
let globalShortcutUpdate = Promise.resolve();
const shortcutIsRegistered = (binding) => Boolean(binding && globalShortcut.isRegistered(globalShortcutAccelerator(binding)));
const globalShortcutState = () => ({
  binding: configuredGlobalShortcut,
  registered: shortcutIsRegistered(registeredGlobalShortcut),
  screenshot: configuredScreenshotShortcut,
  screenshotRegistered: shortcutIsRegistered(registeredScreenshotShortcut),
});
const persistGlobalShortcutFile = async (slot, next) => {
  const temporaryPath = `${globalShortcutPath()}.tmp`;
  const payload = {
    binding: slot === "binding" ? next : configuredGlobalShortcut,
    screenshot: slot === "screenshot" ? next : configuredScreenshotShortcut,
  };
  try {
    await writeFile(temporaryPath, JSON.stringify(payload), { mode: 0o600 });
    await rename(temporaryPath, globalShortcutPath());
  } catch (error) {
    await unlink(temporaryPath).catch(() => {});
    throw error;
  }
};
const toggleWindowFromGlobalShortcut = () => toggleMainWindow({
  window: mainWindow,
  showWindow,
  activateApp: process.platform === "darwin" ? () => app.show() : undefined,
});
const captureScreenFromGlobalShortcut = () => { void captureScreenshotToNote(); };
const registerLoadedShortcut = (slot, binding, callback) => {
  const accelerator = globalShortcutAccelerator(binding);
  if (!accelerator) return;
  try {
    if (globalShortcut.register(accelerator, callback)) {
      if (slot === "screenshot") registeredScreenshotShortcut = binding;
      else registeredGlobalShortcut = binding;
      void writeDiagnostic("global-shortcut.registered", { slot, accelerator });
    } else {
      void writeDiagnostic("global-shortcut.registration-failed", { slot, accelerator });
    }
  } catch (error) {
    void writeDiagnostic("global-shortcut.registration-failed", {
      slot,
      accelerator,
      message: error instanceof Error ? error.message : String(error),
    });
    // Keep the preference so the user can change it when registration fails.
  }
};
const loadGlobalShortcut = async () => {
  try {
    const stored = JSON.parse(await readFile(globalShortcutPath(), "utf8"));
    const parsed = parseStoredGlobalShortcuts(stored);
    configuredGlobalShortcut = parsed.binding;
    configuredScreenshotShortcut = parsed.screenshot;
  } catch {
    configuredGlobalShortcut = null;
    configuredScreenshotShortcut = null;
  }
  registerLoadedShortcut("binding", configuredGlobalShortcut, toggleWindowFromGlobalShortcut);
  registerLoadedShortcut("screenshot", configuredScreenshotShortcut, captureScreenFromGlobalShortcut);
  refreshTrayMenu();
};
const setNamedGlobalShortcut = (slot, value, callback) => {
  const next = normalizeGlobalShortcutBinding(value);
  if (next === undefined) return Promise.resolve({ ...globalShortcutState(), error: "invalid" });
  const other = slot === "screenshot" ? configuredGlobalShortcut : configuredScreenshotShortcut;
  if (globalShortcutAcceleratorsConflict(next, other)) {
    return Promise.resolve({ ...globalShortcutState(), error: "unavailable" });
  }
  const previous = slot === "screenshot" ? registeredScreenshotShortcut : registeredGlobalShortcut;
  const update = async () => {
    const result = await replaceGlobalShortcut({
      globalShortcut,
      previous,
      next,
      callback,
      persist: (binding) => persistGlobalShortcutFile(slot, binding),
    });
    if (!result.ok) {
      void writeDiagnostic("global-shortcut.update-failed", { slot, reason: result.reason });
      return { ...globalShortcutState(), error: result.reason };
    }
    if (slot === "screenshot") {
      configuredScreenshotShortcut = next;
      registeredScreenshotShortcut = next;
    } else {
      configuredGlobalShortcut = next;
      registeredGlobalShortcut = next;
    }
    refreshTrayMenu();
    return globalShortcutState();
  };
  const result = globalShortcutUpdate.then(update, update);
  globalShortcutUpdate = result.then(() => undefined, () => undefined);
  return result;
};
const setGlobalShortcut = (value) => setNamedGlobalShortcut("binding", value, toggleWindowFromGlobalShortcut);
const setScreenshotShortcut = (value) => setNamedGlobalShortcut("screenshot", value, captureScreenFromGlobalShortcut);
const sidecarDataDirectory = (accountId = null) => {
  return accountId
    ? accountDataDirectory(app.getPath("userData"), configuredApiBaseUrl, accountId)
    : app.getPath("userData");
};
const legacyDataDirectory = () => app.getPath("userData");
const stagedResourceDirectory = () => join(sidecarDataDirectory(activeAccountId), "resource-outbox");
const resourceCacheDirectory = () => join(sidecarDataDirectory(activeAccountId), "resource-cache");

const migrateLegacyAccountData = async (accountId) => {
  if (!accountId) return;
  const source = legacyDataDirectory();
  const destination = sidecarDataDirectory(accountId);
  if (existsSync(join(destination, "edgeever.sqlite")) || !existsSync(join(source, "edgeever.sqlite"))) return;
  await mkdir(destination, { recursive: true });
  await restrictDirectory(destination);
  for (const name of ["edgeever.sqlite", "edgeever.sqlite-wal", "edgeever.sqlite-shm", "backups", "resource-outbox", "resource-cache"]) {
    const sourcePath = join(source, name);
    if (existsSync(sourcePath)) await rename(sourcePath, join(destination, name));
  }
  void writeDiagnostic("sidecar.legacy-data-migrated", { scope: accountScopeKey(configuredApiBaseUrl, accountId) });
};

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

const writeDiagnostic = async (event, details = {}) => {
  try {
    const path = logPath();
    await mkdir(join(app.getPath("userData"), "logs"), { recursive: true });
    await restrictDirectory(join(app.getPath("userData"), "logs"));
    await rotateDiagnosticLog(path);
    await appendFile(path, `${JSON.stringify({ at: new Date().toISOString(), event, ...details })}\n`);
    await restrictFile(path);
  } catch {
    // Diagnostics must never prevent the desktop app from starting or quitting.
  }
};

let cachedDesktopDeviceModel;

const desktopDeviceModel = () => {
  if (cachedDesktopDeviceModel === undefined) {
    cachedDesktopDeviceModel = readDesktopDeviceModel() || "unknown";
  }
  return cachedDesktopDeviceModel;
};

const desktopRuntimeSystemInfo = () => ({
  appVersion: app.getVersion(),
  autoUpdateSupported: true,
  platform: process.platform,
  architecture: process.arch,
  runningUnderRosetta: process.platform === "darwin" && process.arch === "x64" && app.runningUnderARM64Translation === true,
  deviceModel: desktopDeviceModel(),
  osVersion: process.getSystemVersion?.() || "unknown",
  osRelease: operatingSystemRelease(),
  electron: process.versions.electron || "unknown",
  chrome: process.versions.chrome || "unknown",
  dataDir: sidecarDataDirectory(activeAccountId),
});

const desktopDiagnosticSystemInfo = async () => {
  let gpu = "unknown";
  let gpuFeatures = "unknown";
  try {
    const gpuInfo = await app.getGPUInfo("basic");
    gpu = (gpuInfo.gpuDevice || []).map((device) => [
      device.active === true ? "active" : "inactive",
      device.deviceString,
      device.vendorId,
      device.deviceId,
      device.driverVendor,
      device.driverVersion,
    ].filter((value) => value !== undefined && value !== "").join(":"))
      .join(", ") || "unknown";
  } catch {
    // GPU diagnostics are useful but must never block issue reporting.
  }
  try {
    gpuFeatures = Object.entries(app.getGPUFeatureStatus()).map(([name, status]) => `${name}=${status}`).join(", ");
  } catch {
    // Some renderer failures can also make GPU feature inspection unavailable.
  }
  return {
    ...desktopRuntimeSystemInfo(),
    gpu,
    gpuFeatures,
  };
};

const openDesktopDiagnosticIssue = async (details) => {
  const diagnostic = normalizeDesktopDiagnostic(details);
  await writeDiagnostic("renderer.issue-opened", diagnostic);
  await shell.openExternal(buildDesktopDiagnosticIssueUrl({
    diagnostic,
    systemInfo: await desktopDiagnosticSystemInfo(),
  }));
};

const revealMainWindow = () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isVisible() && !mainWindow.isMinimized()) return true;
  if (process.platform === "darwin") app.show();
  return showWindow(mainWindow);
};

const handleRendererProcessGone = async (details) => {
  if (isQuitting || details.reason === "clean-exit" || rendererCrashDialogOpen) return;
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
  if (isQuitting || rendererStartupFailureDialogOpen || !mainWindow || mainWindow.isDestroyed()) return;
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
      armRendererStartupGuard();
      mainWindow.webContents.reload();
    }
  } finally {
    rendererStartupFailureDialogOpen = false;
  }
};

const armRendererStartupGuard = () => {
  rendererStartupGuard?.complete();
  rendererStartupGuard = createRendererStartupGuard({
    onFailure: (details) => { void showRendererStartupFailure(details); },
  });
  rendererStartupGuard.arm();
};

const clearRendererUnresponsiveTimer = () => {
  if (!rendererUnresponsiveTimer) return;
  clearTimeout(rendererUnresponsiveTimer);
  rendererUnresponsiveTimer = null;
};

const showRendererUnresponsive = async () => {
  rendererUnresponsiveTimer = null;
  if (isQuitting || rendererUnresponsiveDialogOpen || !mainWindow || mainWindow.isDestroyed()) return;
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
  await writeDiagnostic("main.startup-failed", { message, stack: error?.stack });
  revealMainWindow();
  const copy = desktopDialogCopy(app.getLocale());
  const options = {
    type: "error",
    title: copy.cannotStartTitle,
    message: copy.cannotStartMessage,
    detail: `${message}\n\n${logPath()}`,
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

const execFileAsync = (command, argumentsList) => new Promise((resolve, reject) => {
  execFile(command, argumentsList, { encoding: "utf8" }, (error, stdout, stderr) => {
    if (error) {
      error.stderr = stderr;
      reject(error);
      return;
    }
    resolve({ stdout, stderr });
  });
});

const ejectMountedMacInstallers = async () => {
  if (!app.isPackaged || process.platform !== "darwin" || isMountedInstallerPath(app.getAppPath())) return;

  let volumeNames;
  let diskImageInfo;
  try {
    const entries = await readdir("/Volumes", { withFileTypes: true });
    volumeNames = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    ({ stdout: diskImageInfo } = await execFileAsync("/usr/bin/hdiutil", ["info"]));
  } catch (error) {
    void writeDiagnostic("installation.volume-scan-failed", { message: error.message });
    return;
  }

  for (const candidate of mountedInstallerCandidates(volumeNames)) {
    if (!isMountedDiskImageVolume(diskImageInfo, candidate.volumePath)) continue;
    const infoPlist = join(candidate.appPath, "Contents", "Info.plist");
    if (!existsSync(infoPlist)) continue;
    try {
      const { stdout } = await execFileAsync("/usr/bin/plutil", [
        "-extract",
        "CFBundleIdentifier",
        "raw",
        "-o",
        "-",
        infoPlist,
      ]);
      if (stdout.trim() !== "org.edgeever.desktop") continue;
      let ejectError;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          await execFileAsync("/usr/sbin/diskutil", ["eject", candidate.volumePath]);
          ejectError = null;
          break;
        } catch (error) {
          ejectError = error;
          if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      if (ejectError) throw ejectError;
      void writeDiagnostic("installation.volume-ejected", { volumePath: candidate.volumePath });
    } catch (error) {
      void writeDiagnostic("installation.volume-eject-failed", {
        volumePath: candidate.volumePath,
        message: error.message,
      });
    }
  }
};

process.on("uncaughtException", (error) => { void writeDiagnostic("main.uncaught-exception", { message: error.message, stack: error.stack }); });
process.on("unhandledRejection", (reason) => { void writeDiagnostic("main.unhandled-rejection", { message: reason instanceof Error ? reason.message : String(reason) }); });

const readWindowState = async () => {
  try {
    const state = JSON.parse(await readFile(windowStatePath(), "utf8"));
    return { width: Number(state.width) || 1440, height: Number(state.height) || 960, x: Number.isFinite(state.x) ? state.x : undefined, y: Number.isFinite(state.y) ? state.y : undefined, isMaximized: Boolean(state.isMaximized) };
  } catch {
    return { width: 1440, height: 960, x: undefined, y: undefined, isMaximized: false };
  }
};

const saveWindowState = async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  await writeFile(windowStatePath(), JSON.stringify({ ...bounds, isMaximized: mainWindow.isMaximized() }));
};

const loadConfiguredApiBaseUrl = async () => {
  try {
    const stored = (await readFile(instanceUrlPath(), "utf8")).trim().replace(/\/$/, "");
    if (stored.startsWith("http://") || stored.startsWith("https://")) configuredApiBaseUrl = stored;
  } catch {
    // A first-run desktop app has no configured instance yet.
  }
};

const loadDesktopSessionToken = async () => {
  try {
    const encrypted = await readFile(sessionTokenPath());
    const plaintext = safeStorage.decryptString(encrypted);
    const credential = decodeSessionCredential(plaintext, configuredApiBaseUrl);
    desktopSessionToken = credentialForUrl(credential.token, credential.origin, configuredApiBaseUrl);
    desktopSessionTokenOrigin = credential.origin;
    if (desktopSessionToken && !plaintext.startsWith("{")) {
      await saveDesktopSessionToken(desktopSessionToken);
    }
  } catch {
    // Existing installations have no main-process credential until the
    // renderer migrates the legacy localStorage token after upgrading.
    desktopSessionToken = "";
    desktopSessionTokenOrigin = null;
  }
};

let sessionCredentialWrite = Promise.resolve();
const saveDesktopSessionToken = (value) => {
  const operation = sessionCredentialWrite.then(() => persistDesktopSessionToken(value));
  sessionCredentialWrite = operation.catch(() => {});
  return operation;
};

const persistDesktopSessionToken = async (value) => {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (normalized.length > 4096) throw new Error("Desktop session token is too long");
  const origin = instanceOrigin(configuredApiBaseUrl);
  // Keep the signed-in session usable when secure persistence rejects; the
  // renderer already retains its existing fallback until storage recovers.
  desktopSessionToken = normalized;
  desktopSessionTokenOrigin = origin;
  await writeSessionCredential(sessionTokenPath(), normalized, configuredApiBaseUrl, safeStorage);
};

const pendingDesktopCommands = [];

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
    const content = await readFile(filePath, "utf8");
    if (Buffer.byteLength(content, "utf8") > 8 * 1024 * 1024) {
      void writeDiagnostic("file-import-rejected", { filePath, reason: "file-too-large" });
      return;
    }
    const payload = { name: basename(filePath), content };
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading() || !rendererReady) {
      pendingMarkdownImport = payload;
      return;
    }
    mainWindow.webContents.send("desktop:import-markdown", payload);
  } catch (error) {
    void writeDiagnostic("file-import-failed", { filePath, message: error.message });
  }
};

let pendingMarkdownImport = null;
let pendingScreenshotImport = null;
const screenshotCaptureGuard = createScreenshotCaptureGuard();
const sentScreenshotCaptureIds = new Set();
let rendererReady = false;

const getRendererHibernateBackgroundState = () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { focused: false, visible: false, quitting: isQuitting, loading: false };
  }
  return {
    focused: mainWindow.isFocused(),
    visible: mainWindow.isVisible() && !mainWindow.isMinimized(),
    quitting: isQuitting,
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
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFocused() || isQuitting) return;
  rendererReady = false;
  armRendererStartupGuard();
  mainWindow.webContents.reload();
};

const rendererHibernate = createRendererHibernateController({
  getBackgroundState: getRendererHibernateBackgroundState,
  getMemoryBytes: getRendererWorkingSetBytes,
  prepareRenderer: prepareRendererForHibernate,
  reloadRenderer: reloadHibernatedRenderer,
  onDiagnostic: (event, details) => { void writeDiagnostic(event, details); },
});

const syncRendererHibernate = () => {
  if (isQuitting || !mainWindow || mainWindow.isDestroyed() || mainWindow.isFocused()) {
    rendererHibernate.cancel();
    return;
  }
  rendererHibernate.noteBackground();
};

const flushPendingMarkdownImport = () => {
  if (!pendingMarkdownImport || !rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
  const payload = pendingMarkdownImport;
  pendingMarkdownImport = null;
  mainWindow.webContents.send("desktop:import-markdown", payload);
};

const sendScreenshotImport = (payload) => {
  const ipcPayload = screenshotImportIpcPayload(payload);
  if (!ipcPayload.bytes.byteLength) return;
  if (ipcPayload.captureId && sentScreenshotCaptureIds.has(ipcPayload.captureId)) return;
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading() || !rendererReady) {
    pendingScreenshotImport = ipcPayload;
    return;
  }
  pendingScreenshotImport = null;
  if (ipcPayload.captureId) sentScreenshotCaptureIds.add(ipcPayload.captureId);
  mainWindow.webContents.send("desktop:import-screenshot", ipcPayload);
};

const flushPendingScreenshotImport = () => {
  if (!pendingScreenshotImport || !rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
  const payload = pendingScreenshotImport;
  pendingScreenshotImport = null;
  if (!payload.bytes?.byteLength) return;
  if (payload.captureId && sentScreenshotCaptureIds.has(payload.captureId)) return;
  if (payload.captureId) sentScreenshotCaptureIds.add(payload.captureId);
  mainWindow.webContents.send("desktop:import-screenshot", payload);
};

const captureScreenshotToNote = async () => {
  if (!screenshotCaptureGuard.tryBegin()) return;
  const captureStartedAt = Date.now();
  const copy = desktopMenuCopy(app.getLocale());
  const wasVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const revealWindow = () => {
    if (isQuitting) return;
    if (process.platform === "darwin") app.show();
    showWindow(mainWindow);
  };
  try {
    if (process.platform === "darwin") app.hide();
    else if (wasVisible) mainWindow.hide();
    await new Promise((resolve) => setTimeout(resolve, 250));
    const captured = process.platform === "darwin"
      ? await captureScreenToNote({
        platform: process.platform,
        locale: app.getLocale(),
        outputPath: writeScreenshotTempPath(app.getPath("temp")),
        desktopCapturer,
        screen,
      })
      : await captureRegionScreenToNote({
        locale: app.getLocale(),
        desktopCapturer,
        screen,
        selectRegion: ({ display, image }) => openScreenshotRegionSelector({
          BrowserWindow,
          ipcMain,
          display,
          image,
          copy: screenshotRegionCopy(app.getLocale()),
          preloadPath: join(currentDirectory, "screenshot-region-preload.cjs"),
          htmlPath: join(currentDirectory, "screenshot-region.html"),
        }),
      });
    if (!captured) {
      if (wasVisible) revealWindow();
      return;
    }
    revealWindow();
    sendScreenshotImport(captured);
  } catch (error) {
    if (wasVisible) revealWindow();
    void writeDiagnostic("screenshot.failed", {
      message: error instanceof Error ? error.message : String(error),
    });
    if (!isQuitting) {
      await dialog.showMessageBox({
        type: "warning",
        message: copy.screenshotFailed,
      });
    }
  } finally {
    if (Date.now() - captureStartedAt >= 1000) screenshotCaptureGuard.release();
    else screenshotCaptureGuard.end();
  }
};

const flushPendingDesktopCommands = () => {
  if (!rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
  while (pendingDesktopCommands.length > 0) {
    mainWindow.webContents.send("desktop:command", pendingDesktopCommands.shift());
  }
};

const flushPendingScheduledTaskRuns = () => {
  if (!rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
  while (pendingScheduledTaskRuns.length > 0) {
    mainWindow.webContents.send("desktop:scheduled-task", pendingScheduledTaskRuns.shift());
  }
  while (pendingConnectorScheduleRuns.length > 0) {
    mainWindow.webContents.send("desktop:connector-schedule-run", pendingConnectorScheduleRuns.shift());
  }
};

const pendingWeChatImports = [];
let wechatShareController = null;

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

const pendingShareFiles = [];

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
  const associatedFile = commandLine.find((value) => !value.startsWith("-") && isSupportedAssociatedFile(value));
  if (associatedFile) void importMarkdownFile(associatedFile);
};

const buildApplicationMenu = () => {
  const copy = desktopMenuCopy(app.getLocale());
  const template = [
    ...(process.platform === "darwin" ? [{ label: app.name, submenu: [{ label: copy.about, role: "about" }, { type: "separator" }, { label: copy.hide, role: "hide" }, { label: copy.quit, role: "quit" }] }] : []),
    {
      label: copy.file,
      submenu: [
        { label: copy.newMemo, accelerator: "CmdOrCtrl+N", click: () => sendDesktopCommand("new-memo") },
        { label: copy.newNotebook, accelerator: "CmdOrCtrl+Shift+N", click: () => sendDesktopCommand("new-notebook") },
        { type: "separator" },
        {
          label: copy.openNoteWindow,
          accelerator: "CmdOrCtrl+Shift+O",
          // A note window already shows its note on its own.
          click: () => { if (!noteWindows.isNoteWindowContents(BrowserWindow.getFocusedWindow()?.webContents)) sendDesktopCommand("open-memo-window"); },
        },
        { type: "separator" },
        { label: copy.close, role: "close" },
      ],
    },
    {
      label: copy.edit,
      submenu: [
        { label: copy.undo, role: "undo" }, { label: copy.redo, role: "redo" }, { type: "separator" },
        { label: copy.cut, role: "cut" }, { label: copy.copy, role: "copy" }, { label: copy.paste, role: "paste" }, { label: copy.selectAll, role: "selectAll" },
      ],
    },
    {
      label: copy.view,
      submenu: [
        { label: copy.focusSearch, accelerator: "CmdOrCtrl+Shift+F", click: () => sendDesktopCommand("focus-search") },
        { label: copy.toggleFocusMode, click: () => sendDesktopCommand("toggle-focus-mode") },
        { type: "separator" },
        { label: copy.toggleFullScreen, role: "togglefullscreen" }, { label: copy.resetZoom, role: "resetZoom" }, { label: copy.zoomIn, role: "zoomIn" }, { label: copy.zoomOut, role: "zoomOut" },
      ],
    },
    {
      label: copy.window,
      submenu: [{ label: copy.minimize, role: "minimize" }, { label: copy.zoom, role: "zoom" }, ...(process.platform === "darwin" ? [{ label: copy.front, role: "front" }] : [])],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  menuBarPreferences?.applyAll();
};

const buildTrayContextMenu = () => {
  const copy = desktopMenuCopy(app.getLocale());
  const screenshotShortcut = formatGlobalShortcutForHumans(configuredScreenshotShortcut);
  return Menu.buildFromTemplate([
    { label: copy.show, click: () => showWindow(mainWindow) },
    {
      label: screenshotShortcut ? `${copy.screenshotToNote}    ${screenshotShortcut}` : copy.screenshotToNote,
      click: () => void captureScreenshotToNote(),
    },
    ...(updateState === "downloaded" ? [{ label: copy.restartToUpdate, click: () => installDownloadedUpdate() }] : []),
    { type: "separator" },
    { label: copy.quit, click: () => { isQuitting = true; app.quit(); } },
  ]);
};

const createTray = () => {
  if (tray && !tray.isDestroyed?.()) {
    tray.setContextMenu(buildTrayContextMenu());
    return;
  }
  const iconPath = trayIconPath({
    isPackaged: app.isPackaged,
    platform: process.platform,
    projectRoot,
    resourcesPath: process.resourcesPath,
  });
  const icon = existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  if (process.platform === "darwin") icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip("EdgeEver");
  tray.setContextMenu(buildTrayContextMenu());
  tray.on("double-click", () => showWindow(mainWindow));
};

const resourceCacheWrites = createResourceCacheWrites();
const handleResourceProtocolRequest = createResourceProtocolHandler({
  cacheWrites: resourceCacheWrites,
  getDirectory: resourceCacheDirectory,
  getIntegrity: resourceId => sidecar?.request("resource.integrity", { resourceId }),
  getApiBaseUrl: () => configuredApiBaseUrl,
  getRequestHeaders: async sourceUrl => {
    const sessionToken = credentialForUrl(desktopSessionToken, desktopSessionTokenOrigin, sourceUrl);
    const cookies = await session.defaultSession.cookies.get({ url: sourceUrl });
    return resourceRequestHeaders({ cookies, sessionToken });
  },
  fetch: (url, init) => net.fetch(url, init),
  onError: (resourceId, error) => writeDiagnostic("resource.cache-failed", { resourceId, message: error.message }),
});

const handleStagedResourceProtocolRequest = createStagedResourceProtocolHandler({
  getDirectory: stagedResourceDirectory,
  readUploadedResource: handleResourceProtocolRequest,
  onError: (stagedId, error) => writeDiagnostic("resource.staged-read-failed", { stagedId, message: error.message }),
});

const registerResourceProtocol = () => {
  protocol.handle("edgeever-resource", (request) => handleResourceProtocolRequest(request));
  protocol.handle("edgeever-staged", (request) => handleStagedResourceProtocolRequest(request));
};

const registerDesktopAppProtocol = () => {
  protocol.handle(DESKTOP_APP_SCHEME, createDesktopAppProtocolHandler({
    webRoot: join(process.resourcesPath, "web"),
  }));
};

const preparePackagedRendererOrigin = async () => {
  if (!app.isPackaged || process.env.EDGE_EVER_DESKTOP_WEB_URL) return;
  if (process.env.EDGE_EVER_FORCE_FILE_RENDERER === "1") {
    void writeDiagnostic("renderer.app-protocol-disabled");
    return;
  }

  const bridgePath = join(process.resourcesPath, "web/desktop-storage-bridge.html");
  rendererOriginMigrationInProgress = true;
  try {
    const result = await migrateRendererStorageOrigin({
      createWindow: () => new BrowserWindow({
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      }),
      legacyBridgeUrl: pathToFileURL(bridgePath).href,
      targetBridgeUrl: `${DESKTOP_APP_ORIGIN}/desktop-storage-bridge.html`,
      markerPath: join(app.getPath("userData"), RENDERER_STORAGE_MIGRATION_MARKER),
    });
    usePrivateAppProtocol = true;
    void writeDiagnostic("renderer.origin-ready", { state: result.state, counts: result.counts });
  } catch (error) {
    usePrivateAppProtocol = false;
    void writeDiagnostic("renderer.origin-migration-failed", {
      message: String(error?.message || error).slice(0, 2000),
    });
  } finally {
    rendererOriginMigrationInProgress = false;
  }
};

const refreshTrayMenu = () => {
  if (isQuitting) return;
  if (!tray || tray.isDestroyed?.()) {
    createTray();
    return;
  }
  tray.setContextMenu(buildTrayContextMenu());
};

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
    stage, version: app.getVersion(), platform: process.platform, arch: process.arch,
    network: updateNetworkDiagnostics.snapshot(),
  });
};

const publishDesktopUpdateStatus = () => {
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
        session: name, code: createUpdateDiagnostic(error, { stage: "diagnostics" }).code,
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
      refreshTrayMenu();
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

const startSidecar = async (accountId = null) => {
  if (!existsSync(sidecarPath)) {
    console.warn(`[desktop] sidecar not found: ${sidecarPath}`);
    void writeDiagnostic("sidecar.missing", { sidecarPath });
    return null;
  }

  await migrateLegacyAccountData(accountId);
  const migrationsPath = app.isPackaged ? join(process.resourcesPath, "migrations") : join(projectRoot, "migrations");
  sidecarScopeKey = accountScopeKey(configuredApiBaseUrl, accountId);
  activeAccountId = accountId;
  const spawnedProcess = spawn(sidecarPath, ["--data-dir", sidecarDataDirectory(accountId), "--migrations-dir", migrationsPath], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  sidecarProcess = spawnedProcess;
  let spawnedSuccessfully = false;
  spawnedProcess.stderr.on("data", (chunk) => {
    const message = chunk.toString().trimEnd();
    console.error(`[sidecar] ${message}`);
    void writeDiagnostic("sidecar.stderr", { message });
  });
  spawnedProcess.on("error", (error) => {
    void writeDiagnostic("sidecar.spawn-error", { message: error.message, code: error.code });
    if (sidecarProcess !== spawnedProcess) return;
    sidecarProcess = null;
    sidecar = null;
    if (spawnedSuccessfully && !isQuitting) scheduleSidecarRestart();
  });
  spawnedProcess.on("exit", (code, signal) => {
    void writeDiagnostic("sidecar.exit", { code, signal });
    if (sidecarProcess !== spawnedProcess || isQuitting) return;
    sidecarProcess = null;
    sidecar = null;
    if (spawnedSuccessfully) scheduleSidecarRestart();
  });
  await waitForChildProcessSpawn(spawnedProcess);
  spawnedSuccessfully = true;
  if (spawnedProcess.exitCode !== null || sidecarProcess !== spawnedProcess) {
    throw new Error(`EdgeEver sidecar exited during startup (${spawnedProcess.exitCode ?? "unknown"})`);
  }
  sidecar = new SidecarRpcClient(spawnedProcess);
  return sidecar;
};

const stopSidecar = async () => {
  const processToStop = sidecarProcess;
  sidecar = null;
  sidecarProcess = null;
  if (!processToStop) return;
  const exited = new Promise((resolve) => processToStop.once("exit", resolve));
  processToStop.stdin.end();
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1000))]);
  if (!processToStop.killed) processToStop.kill();
};

const scheduleSidecarRestart = () => {
  if (isQuitting || shutdownCleanupStarted || sidecarRestartTimer || sidecarRestartInFlight) return;
  sidecarRestartAttempts += 1;
  const delayMs = Math.min(30_000, 500 * 2 ** Math.min(sidecarRestartAttempts - 1, 6));
  sidecarRestartTimer = setTimeout(async () => {
    sidecarRestartTimer = null;
    if (isQuitting || sidecarProcess || sidecarRestartInFlight) return;
    sidecarRestartInFlight = true;
    try {
      const restarted = await startSidecar(activeAccountId);
      if (!restarted) throw new Error("EdgeEver sidecar is unavailable");
      await restarted.waitUntilReady();
      void writeDiagnostic("sidecar.restarted", { attempt: sidecarRestartAttempts, delayMs });
    } catch (error) {
      void writeDiagnostic("sidecar.restart-failed", { attempt: sidecarRestartAttempts, message: error.message });
      await stopSidecar();
      sidecarRestartInFlight = false;
      scheduleSidecarRestart();
    } finally {
      sidecarRestartInFlight = false;
    }
  }, delayMs);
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

const desktopRendererEntryUrl = () => app.isPackaged && !process.env.EDGE_EVER_DESKTOP_WEB_URL
  ? (usePrivateAppProtocol ? DESKTOP_APP_ENTRY_URL : pathToFileURL(join(process.resourcesPath, "web/index.html")).href)
  : webUrl;

const createWindow = async ({ show = true } = {}) => {
  const state = await readWindowState();
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 960,
    minHeight: 640,
    show,
    ...menuBarPreferences?.browserWindowOptions(),
    webPreferences: {
      preload: join(currentDirectory, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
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
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  attachEditContextMenu(mainWindow.webContents);
  headingShortcutGuard.attach(mainWindow.webContents);
  mainWindow.webContents.on("did-create-window", (childWindow) => attachEditContextMenu(childWindow.webContents));
  mainWindow.on("hide", syncRendererHibernate);
  mainWindow.on("hide", () => {
    globalShortcut.setSuspended(false);
    menuBarPreferences?.setShortcutSuspended(false);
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
    if (isMainFrame && errorCode !== -3) {
      rendererStartupGuard?.fail({ kind: "load-failed", errorCode, errorDescription, validatedURL });
    }
  });
  mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => {
    void writeDiagnostic("renderer.preload-error", {
      preloadPath,
      message: String(error?.message || error).slice(0, 2000),
    });
    rendererStartupGuard?.fail({ kind: "preload-error", message: String(error?.message || error).slice(0, 2000) });
  });
  mainWindow.webContents.on("did-start-loading", () => {
    globalShortcut.setSuspended(false);
    menuBarPreferences?.setShortcutSuspended(false);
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
    void writeDiagnostic("renderer.loaded", { url: mainWindow?.webContents.getURL() || "" });
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    headingShortcutGuard.reset();
    globalShortcut.setSuspended(false);
    menuBarPreferences?.setShortcutSuspended(false);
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
      if (usePrivateAppProtocol) await mainWindow.loadURL(DESKTOP_APP_ENTRY_URL);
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

const createNoteWindow = (memoId) => {
  const bounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : null;
  const offset = 32 * (noteWindows.list().length + 1);
  const window = new BrowserWindow({
    width: 860,
    height: 760,
    ...(bounds ? { x: bounds.x + offset, y: bounds.y + offset } : {}),
    minWidth: 480,
    minHeight: 400,
    show: false,
    ...menuBarPreferences?.browserWindowOptions(),
    webPreferences: {
      preload: join(currentDirectory, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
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

const confirmMacInstallation = async () => {
  if (!app.isPackaged || process.platform !== "darwin" || existsSync(installationMarkerPath())) return;

  const copy = desktopDialogCopy(app.getLocale());
  await dialog.showMessageBox(mainWindow, {
    type: "info",
    title: copy.installedTitle,
    message: copy.installedMessage,
    detail: copy.installedDetail,
    buttons: [copy.done],
  });
  await writeFile(installationMarkerPath(), new Date().toISOString(), { mode: 0o600 });
  await restrictFile(installationMarkerPath());
  void writeDiagnostic("installation.confirmed");
};

const startApplication = async () => {
  applyMacDockIcon();
  if (app.isPackaged && isMountedInstallerPath(app.getAppPath())) {
    const copy = desktopDialogCopy(app.getLocale());
    const result = await dialog.showMessageBox({
      type: "info",
      title: copy.installTitle,
      message: copy.installMessage,
      detail: copy.installDetail,
      buttons: [copy.installAndLaunch, copy.cancel],
      defaultId: 0,
      cancelId: 1,
    });
    if (result.response !== 0) {
      app.quit();
      return;
    }
    try {
      const moved = app.moveToApplicationsFolder({
        conflictHandler: (conflictType) => conflictType !== "existsAndRunning",
      });
      if (moved) return;
    } catch (error) {
      void writeDiagnostic("installation.move-failed", { message: error.message });
    }
    await dialog.showMessageBox({
      type: "error",
      title: copy.installFailedTitle,
      message: copy.installFailedMessage,
      buttons: [copy.ok],
    });
    app.quit();
    return;
  }
  if (!hasSingleInstanceLock) {
    app.quit();
    return;
  }
  await loadConfiguredApiBaseUrl();
  await loadDesktopSessionToken();
  app.setAsDefaultProtocolClient("edgeever");
  recoveredAfterAbnormalExit = existsSync(crashMarkerPath());
  void writeDiagnostic(recoveredAfterAbnormalExit ? "session.recovered-after-abnormal-exit" : "session.started");
  void inspectWindowsTaskbarShortcuts({
    platform: process.platform, packaged: app.isPackaged,
    appData: app.getPath("appData"), executable: app.getPath("exe"),
    readdir, readShortcutLink: (path) => shell.readShortcutLink(path), existsSync,
  }).then((result) => {
    if (result) return writeDiagnostic("windows.taskbar-shortcuts", result);
  }).catch((error) => { void writeDiagnostic("windows.taskbar-shortcuts-unavailable", { message: error.message }); });
  await writeFile(crashMarkerPath(), new Date().toISOString());
  session.defaultSession.setPermissionRequestHandler(createPermissionRequestHandler({
    isAppWebContents,
    getRendererUrl: desktopRendererEntryUrl,
  }));
  registerDesktopAppProtocol();
  registerResourceProtocol();
  await preparePackagedRendererOrigin();
  const initialSidecar = await startSidecar();
  if (!initialSidecar) throw new Error("EdgeEver sidecar is unavailable");
  await initialSidecar.waitUntilReady();
  void writeDiagnostic("sidecar.ready", { scope: sidecarScopeKey });
  createTray();
  await loadGlobalShortcut();
  menuBarPreferences = createMenuBarPreferenceController({
    platform: process.platform,
    preferencePath: join(app.getPath("userData"), "menu-bar.json"),
    readFile,
    writeFile,
    rename,
    unlink,
    getWindows: () => [mainWindow, ...noteWindows.windows()].filter(Boolean),
  });
  try {
    await menuBarPreferences.load();
  } catch (error) {
    void writeDiagnostic("menu-bar.load-failed", {
      message: String(error?.message || error).slice(0, 500),
    });
  }
  desktopProxy = createDesktopProxyController({
    preferencePath: join(app.getPath("userData"), "desktop-proxy.json"),
    readFile,
    writeFile,
    rename,
    unlink,
    // electron-updater requests its own "electron-updater" partition session
    // (electronHttpExecutor.getNetSession), so the preference must reach both
    // sessions or update checks would ignore the setting.
    applyProxy: async (config) => {
      await session.defaultSession.setProxy(config);
      try {
        await autoUpdater.netSession.setProxy(config);
      } catch {
        // The updater partition stays on the system default if unavailable.
      }
    },
  });
  try {
    await desktopProxy.load();
  } catch (error) {
    void writeDiagnostic("desktop-proxy.load-failed", {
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

  ipcMain.on("desktop:local-data-reset-available-sync", (event) => {
    event.returnValue = process.platform === "darwin" && app.isPackaged && !requestedUserDataDirectory;
  });
  ipcMain.handle("desktop:print-pdf", async (event) => {
    const appUrl = mainWindow?.webContents.getURL();
    if (!appUrl || !isAllowedPrintPreviewUrl(event.sender.getURL(), appUrl)) {
      throw new Error("Only the note print preview can save a PDF");
    }
    return event.sender.printToPDF(PRINT_PDF_OPTIONS);
  });
  ipcMain.handle("desktop:sidecar-request", async (_event, method, params) => {
    if (!sidecar) throw new Error("EdgeEver sidecar is unavailable");
    const result = await sidecar.request(method, params);
    if (method === "resource.delete" && isSafeResourceId(params?.resourceId)) {
      const directory = resourceCacheDirectory();
      await Promise.all([
        unlink(join(directory, `${params.resourceId}.bin`)).catch(() => {}),
        unlink(join(directory, `${params.resourceId}.json`)).catch(() => {}),
      ]);
    }
    return result;
  });
  backupManager = new BackupManager({
    userData: app.getPath("userData"), defaultDirectory: join(app.getPath("documents"), "EdgeEver Backups"), secureStorage: safeStorage,
    offsite: new OffsiteBackup({ userData: app.getPath("userData"), secureStorage: safeStorage }),
    workerFactory: createBackupWorkerFactory({ utilityProcess, session: session.defaultSession }),
    version: { edgeeverVersion: app.getVersion(), buildId: app.getVersion() },
    onChange: (status) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("desktop:backup-status", status); },
    onDiagnostic: (event, details) => writeDiagnostic(event, details),
    onSuccess: () => {
      if (Notification.isSupported()) new Notification({ title: "EdgeEver", body: desktopDialogCopy(app.getLocale()).backupComplete }).show();
    },
  });
  registerBackupIpc({ ipcMain, manager: backupManager, getWindow: () => mainWindow, dialog, shell });
  void checkBackups();
  backupCheckTimer = setInterval(() => { void checkBackups(); }, 3600000);
  powerMonitor.on("resume", () => { void checkBackups(); });
  ipcMain.handle("desktop:sidecar-status", () => ({ available: Boolean(sidecar), path: sidecarPath, scope: sidecarScopeKey }));
  ipcMain.handle("desktop:system-info", () => desktopRuntimeSystemInfo());
  ipcMain.handle("desktop:global-shortcut", (event) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return globalShortcutState();
  });
  ipcMain.handle("desktop:login-item", (event) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return loginItems.current();
  });
  ipcMain.handle("desktop:set-login-item", (event, patch) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return loginItems.update(patch);
  });
  ipcMain.handle("desktop:menu-bar", (event) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return menuBarPreferences?.current() ?? null;
  });
  ipcMain.handle("desktop:set-menu-bar", (event, patch) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return menuBarPreferences?.update(patch) ?? null;
  });
  ipcMain.handle("desktop:proxy-preference", (event) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return desktopProxy?.current() ?? null;
  });
  ipcMain.handle("desktop:set-proxy-preference", (event, patch) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return desktopProxy?.update(patch) ?? null;
  });
  ipcMain.handle("desktop:set-global-shortcut", (event, binding) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return setGlobalShortcut(binding);
  });
  ipcMain.handle("desktop:set-screenshot-shortcut", (event, binding) => {
    if (event.sender !== mainWindow?.webContents) return null;
    return setScreenshotShortcut(binding);
  });
  ipcMain.handle("desktop:capture-global-shortcut", (event, capturing) => {
    if (event.sender !== mainWindow?.webContents || typeof capturing !== "boolean") return false;
    globalShortcut.setSuspended(capturing);
    menuBarPreferences?.setShortcutSuspended(capturing);
    return true;
  });
  ipcMain.handle("desktop:set-account-scope", async (event, accountId) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error("Account changes must come from the main frame");
    const normalizedAccountId = typeof accountId === "string" && accountId.trim() ? accountId.trim() : null;
    const nextScopeKey = accountScopeKey(configuredApiBaseUrl, normalizedAccountId);
    attachmentSessionActive = false;
    attachmentWriteback?.suspend();
    scheduledTaskScheduler.clear();
    if (sidecar && sidecarScopeKey === nextScopeKey) {
      await sidecar.waitUntilReady();
      await refreshBackupContext(); void backupManager.tick();
      attachmentSessionActive = Boolean(normalizedAccountId);
      return { ready: true, scope: nextScopeKey };
    }
    // Let open note windows save into the current account before it changes.
    await noteWindows.closeAll();
    if (backupManager.context?.baseUrl !== configuredApiBaseUrl || backupManager.context?.accountId !== normalizedAccountId) await backupManager.setContext(null);
    await stopSidecar();
    const nextSidecar = await startSidecar(normalizedAccountId);
    if (!nextSidecar) throw new Error("EdgeEver sidecar is unavailable");
    await nextSidecar.waitUntilReady();
    await refreshBackupContext(); void backupManager.tick();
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
    if (event.sender !== mainWindow?.webContents) return;
    rendererReady = true;
    flushPendingDesktopCommands();
    flushPendingMarkdownImport();
    flushPendingScreenshotImport();
    flushPendingWeChatImports();
    flushPendingScheduledTaskRuns();
  });
  ipcMain.on("desktop:renderer-bootstrap-ready", (event) => {
    if (event.sender !== mainWindow?.webContents) return;
    if (rendererStartupGuard?.complete()) void writeDiagnostic("renderer.bootstrap-ready");
  });
  ipcMain.on("desktop:api-base-url-sync", (event) => { event.returnValue = configuredApiBaseUrl; });
  ipcMain.on("desktop:session-token-sync", (event) => {
    event.returnValue = isAppRendererSender(event)
      ? credentialForUrl(desktopSessionToken, desktopSessionTokenOrigin, configuredApiBaseUrl) : "";
  });
  ipcMain.on("desktop:recovered-after-abnormal-exit-sync", (event) => { event.returnValue = recoveredAfterAbnormalExit; });
  ipcMain.handle("desktop:copy-text", (_event, value) => writeTextClipboard(clipboard, value));
  ipcMain.handle("desktop:copy-html", (_event, input) => writeRichClipboard(clipboard, ClipboardItem, input));
  ipcMain.handle("desktop:copy-image", (_event, bytes) => writeImageClipboard(clipboard, ClipboardItem, bytes));
  ipcMain.handle("desktop:copy-file", (_event, bytes, filename) => writeFileClipboard(clipboard, ClipboardItem, {
    bytes,
    filename,
  }, { directory: join(app.getPath("temp"), "edgeever-clipboard") }));
  registerClipboardReadIpc(ipcMain, {
    clipboard,
    getMainWindow: () => mainWindow,
    getRendererUrl: desktopRendererEntryUrl,
  });
  ipcMain.handle("desktop:set-session-token", async (event, value) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame || instanceChangePending) throw new Error("Session update forbidden");
    await saveDesktopSessionToken(value);
    await refreshBackupContext(); void backupManager.tick();
    return { stored: Boolean(desktopSessionToken) };
  });
  ipcMain.handle("desktop:clear-session-token", async (event) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame || instanceChangePending) throw new Error("Session update forbidden");
    attachmentSessionActive = false;
    attachmentWriteback?.suspend();
    await noteWindows.closeAll();
    scheduledTaskScheduler.clear();
    await backupManager.setContext(null);
    await clearInstanceSessionCookie(session.defaultSession.cookies, configuredApiBaseUrl);
    await saveDesktopSessionToken("");
    return { stored: false };
  });
  ipcMain.handle("desktop:picgo-test", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("PicGo requests must come from the main window");
    const target = input && typeof input === "object" ? input : { endpoint: input, serverKey: "" };
    return testPicGoConnection(target.endpoint, { serverKey: target.serverKey });
  });
  ipcMain.handle("desktop:imgbed-test", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("ImgBed requests must come from the main window");
    return testImgBedConnection(input && typeof input === "object" ? input : {});
  });
  ipcMain.handle("desktop:imgbed-channels", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("ImgBed requests must come from the main window");
    const target = input && typeof input === "object" ? input : {};
    // Only the address and token are needed; never forward other renderer fields.
    return listImgBedChannels({ endpoint: target.endpoint, token: target.token });
  });
  // Serialize uploads and error dialogs across rapid pastes and multi-image batches,
  // shared by PicGo and ImgBed so one failure dialog is shown at a time.
  const queuePicGoUpload = createPicGoUploadQueue({
    upload: (input) => input.provider === "imgbed" ? uploadImgBedImage(input) : uploadPicGoImage(input),
    isActive: () => Boolean(mainWindow && !mainWindow.webContents.isDestroyed()),
    chooseFailure: async (input) => {
      const copy = input.copy;
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "warning", title: copy.title, message: copy.message,
        detail: String(input.filename), buttons: [copy.retry, copy.fallback, copy.cancel],
        defaultId: 2, cancelId: 2, noLink: true,
      });
      return response;
    },
  });
  ipcMain.handle("desktop:picgo-upload", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("PicGo requests must come from the main window");
    const sender = event.sender;
    return queuePicGoUpload({ ...input, provider: "picgo" }, () => !sender.isDestroyed() && (sender === mainWindow?.webContents || noteWindows.isNoteWindowContents(sender)));
  });
  ipcMain.handle("desktop:imgbed-upload", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("ImgBed requests must come from the main window");
    const sender = event.sender;
    return queuePicGoUpload({ ...input, provider: "imgbed" }, () => !sender.isDestroyed() && (sender === mainWindow?.webContents || noteWindows.isNoteWindowContents(sender)));
  });
  ipcMain.handle("desktop:public-network-fetch", async (event, requestId, input) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Public network requests must come from the main window");
    return pluginPublicNetwork.fetch(requestId, input);
  });
  ipcMain.on("desktop:cancel-public-network-fetch", (event, requestId) => {
    if (event.sender === mainWindow?.webContents && typeof requestId === "string") pluginPublicNetwork.cancel(requestId);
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
      const baseUrl = configuredApiBaseUrl;
      const sessionToken = credentialForUrl(desktopSessionToken, desktopSessionTokenOrigin, baseUrl);
      const accountId = activeAccountId;
      return {
        baseUrl,
        sessionToken,
        accountId,
        // Share the renderer's system proxy and desktop network behavior.
        fetchImpl: (url, init) => net.fetch(url, { ...init, credentials: "omit" }),
        onDiagnostic: (details) => { void writeDiagnostic("acp.note-access-failed", details); },
        isCurrent: () => configuredApiBaseUrl === baseUrl && desktopSessionToken === sessionToken && activeAccountId === accountId,
      };
    },
  }), {
    allowInstall: (sender, event) => sender === mainWindow?.webContents && event?.senderFrame === sender.mainFrame,
    adapterPathStore: acpPathStore,
    validateAdapterPath: (filename) => validateTrustedAcpPath(filename, { excludedRoot: app.getPath("userData") }),
    chooseAdapterPath: () => chooseTrustedAcpPath({
      showOpenDialog: (options) => dialog.showOpenDialog(mainWindow, options),
      title: desktopDialogCopy(app.getLocale()).chooseAcpExecutable,
      excludedRoot: app.getPath("userData"),
    }),
  });
  releaseDesktopAcpSessions = () => acpRuntime.releaseWarmSessions();
  await acpRuntime.pruneAdapters().catch(() => {});
  const refreshAdapters = () => { void acpRuntime.installDetected().catch(() => []).then(() => acpRuntime.updateInstalled()).catch(() => {}); };
  const firstAdapterRefresh = setTimeout(refreshAdapters, 10_000);
  firstAdapterRefresh.unref?.();
  const adapterRefreshInterval = setInterval(refreshAdapters, 24 * 60 * 60 * 1000);
  adapterRefreshInterval.unref?.();
  ipcMain.handle("desktop:sync-scheduled-tasks", async (event, tasks) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Scheduled tasks must come from the main window");
    if (!Array.isArray(tasks) || tasks.length > 1_000) throw new Error("Invalid scheduled task list");
    await scheduledTaskScheduler.reconcile(tasks);
    return { scheduled: scheduledTaskScheduler.entries.size };
  });
  registerConnectorIpc(ipcMain, desktopConnectorExecutor, {
    isAllowedSender: (event) => event.sender === mainWindow?.webContents,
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
  ipcMain.handle("desktop:note-windows", (event) => (
    event.sender === mainWindow?.webContents ? noteWindows.list() : []
  ));
  ipcMain.handle("desktop:open-note-window", async (event, memoId) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error("Note windows must be opened from the main window");
    if (!isValidNoteWindowMemoId(memoId)) throw new Error("Invalid note id");
    const result = noteWindows.open(memoId);
    // The handoff succeeds only once the new window shows the note.
    if (!await noteWindows.waitUntilReady(memoId)) {
      // The renderer tells "this note cannot be shown" apart from other failures.
      throw new Error(`note-window-failed:${noteWindows.failureReason(memoId) ?? "closed"}`);
    }
    return result;
  });
  ipcMain.handle("desktop:focus-note-window", (event, memoId) => (
    event.sender === mainWindow?.webContents && isValidNoteWindowMemoId(memoId) ? noteWindows.focus(memoId) : false
  ));
  ipcMain.on("desktop:note-window-ready", (event) => {
    if (isAppRendererSender(event)) noteWindows.markReady(event.sender);
  });
  ipcMain.on("desktop:note-window-load-failed", (event) => {
    if (isAppRendererSender(event)) noteWindows.fail(event.sender, "note-unavailable");
  });
  // The main window owns sync; it forwards results for a note to that note's window.
  ipcMain.on("desktop:note-window-sync", (event, memoId, update) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return;
    if (isValidNoteWindowMemoId(memoId) && update && typeof update === "object") noteWindows.sendTo(memoId, "desktop:note-window-sync", update);
  });
  ipcMain.on("desktop:note-window-listening", (event) => {
    if (isAppRendererSender(event)) noteWindows.markListening(event.sender);
  });
  ipcMain.on("desktop:note-window-close-result", (event, allowed) => {
    if (isAppRendererSender(event)) noteWindows.resolveClose(event.sender, allowed === true);
  });
  ipcMain.on("desktop:note-window-saved", (event) => {
    const memoId = isAppRendererSender(event) ? noteWindows.memoIdForContents(event.sender) : null;
    if (memoId) sendDesktopCommand(`note-window-saved:${memoId}`);
  });
  ipcMain.handle("desktop:open-memo-in-main-window", (event, memoId) => {
    if (!isAppRendererSender(event) || !noteWindows.isNoteWindowContents(event.sender) || !isValidNoteWindowMemoId(memoId)) return false;
    showWindow(mainWindow);
    sendDesktopCommand(`open-memo:${memoId}`);
    return true;
  });
  ipcMain.handle("desktop:open-renderer-issue", async (event, details) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Renderer issue reports must come from the main window");
    await openDesktopDiagnosticIssue(details);
    return { opened: true };
  });
  ipcMain.handle("desktop:clear-local-data", async (event) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Local data reset must come from the main window");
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
    isQuitting = true;
    shutdownCleanupStarted = true;
    const forcedExitTimer = setTimeout(() => app.exit(0), 5000);
    forcedExitTimer.unref();
    if (sidecarRestartTimer) {
      clearTimeout(sidecarRestartTimer);
      sidecarRestartTimer = null;
    }
    try {
      tray?.destroy();
      tray = null;
    } catch (error) {
      void writeDiagnostic("local-data-reset.tray-cleanup-failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
    if (backupCheckTimer) clearInterval(backupCheckTimer);
    await backupManager?.close();
    await stopSidecar().catch((error) => writeDiagnostic("local-data-reset.sidecar-stop-failed", {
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
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error("Instance changes must come from the main window");
    if (instanceChangePending) throw new Error("An instance change is already in progress");
    const normalized = typeof value === "string" ? value.trim().replace(/\/$/, "") : "";
    if (normalized) {
      let parsed;
      try { parsed = new URL(normalized); } catch { throw new Error("Desktop API URL must be a valid HTTP(S) URL"); }
      if (!instanceOrigin(parsed.href) || parsed.hash || parsed.search) throw new Error("Desktop API URL must use HTTP(S) without credentials, query, or fragment");
    }
    if (normalized === configuredApiBaseUrl) return configuredApiBaseUrl;
    const previousAttachmentSession = attachmentSessionActive;
    const previousInstanceUrl = configuredApiBaseUrl;
    instanceChangePending = true;
    attachmentSessionActive = false;
    attachmentWriteback?.suspend();
    try {
      if (configuredApiBaseUrl && instanceOrigin(normalized) !== instanceOrigin(configuredApiBaseUrl)) {
        const copy = desktopDialogCopy(app.getLocale());
        const answer = await dialog.showMessageBox(mainWindow, {
          type: "warning",
          title: copy.switchInstanceTitle,
          message: copy.switchInstanceMessage,
          detail: `${configuredApiBaseUrl} → ${normalized}`,
          buttons: [copy.cancel, copy.switchInstance], defaultId: 0, cancelId: 0,
        });
        if (answer.response !== 1) throw new Error("Instance change cancelled");
        await noteWindows.closeAll();
        await backupManager.setContext(null);
        await saveDesktopSessionToken("");
      }
      // Note windows save into the current instance before it changes.
      await noteWindows.closeAll();
      scheduledTaskScheduler.clear();
      await backupManager.setContext(null);
      const temporaryInstancePath = `${instanceUrlPath()}.tmp`;
      await writeFile(temporaryInstancePath, normalized, { mode: 0o600 });
      await rename(temporaryInstancePath, instanceUrlPath());
      configuredApiBaseUrl = normalized;
      if (sidecar) {
        await stopSidecar();
        const nextSidecar = await startSidecar(activeAccountId);
        if (!nextSidecar) throw new Error("EdgeEver sidecar is unavailable after changing instance");
        await nextSidecar.waitUntilReady();
      }
      await refreshBackupContext(); void backupManager.tick();
      return configuredApiBaseUrl;
    } finally {
      instanceChangePending = false;
      if (configuredApiBaseUrl === previousInstanceUrl) attachmentSessionActive = previousAttachmentSession;
    }
  });
  ipcMain.handle("desktop:update-status", () => desktopUpdateStatus());
  ipcMain.handle("desktop:check-update", async () => {
    try {
      await checkForDesktopUpdate("manual", { force: true, throwOnError: true });
    } catch (error) {
      // Return structured details rather than losing them in Electron IPC errors.
      if (!updateError) recordUpdateError(error, "check");
    }
    return desktopUpdateStatus();
  });
  ipcMain.handle("desktop:download-update", () => downloadTrustedDesktopUpdate("manual-download"));
  ipcMain.handle("desktop:install-update", () => installDownloadedUpdate());
  const authorizeAttachment = (event) => {
    if (!isAppRendererSender(event) || instanceChangePending
      || !isAllowedAppNavigation(event.senderFrame.url, desktopRendererEntryUrl())) {
      throw new Error("Attachment request forbidden");
    }
  };
  const attachmentScope = () => JSON.stringify([configuredApiBaseUrl, activeAccountId, desktopSessionToken]);
  const requestAttachment = async (path, init, assertCurrent, progress) => {
    assertCurrent();
    const url = `${configuredApiBaseUrl}/api/v1${path}`;
    const token = credentialForUrl(desktopSessionToken, desktopSessionTokenOrigin, url);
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
    getContext: () => attachmentSessionActive && !instanceChangePending && activeAccountId
      ? { key: attachmentScope(), directory: join(sidecarDataDirectory(activeAccountId), "opened-attachments") } : null,
    resolveResourceId: async (url, assertCurrent) => {
      if (url.startsWith("edgeever-resource:")) return resourceIdFromRequest(url);
      const directory = stagedResourceDirectory();
      const metadata = await readStagedResourceMetadata(directory, resourceIdFromRequest(url));
      assertCurrent();
      return isSafeResourceId(metadata.resourceId) ? metadata.resourceId : null;
    },
    replace: input => replaceAttachmentResource(requestAttachment, input),
    onSaved: async ({ resource, bytes, assertCurrent }) => {
      assertCurrent();
      const directory = resourceCacheDirectory();
      const currentSidecar = sidecar;
      const bytesPath = join(directory, `${resource.id}.bin`);
      await resourceCacheWrites.replace(bytesPath, async () => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await restrictDirectory(directory);
        assertCurrent();
        await writeAttachmentFile(bytesPath, bytes);
        await writeAttachmentFile(join(directory, `${resource.id}.json`), JSON.stringify({ contentType: resource.mimeType, byteSize: resource.byteSize, sha256: resource.sha256 }));
      });
      assertCurrent();
      if (!currentSidecar) throw new Error("Sidecar unavailable");
      await currentSidecar.request("resource.cache", { resource });
      assertCurrent();
      for (const window of BrowserWindow.getAllWindows()) {
        if (isAllowedAppNavigation(window.webContents.getURL(), desktopRendererEntryUrl())) {
          window.webContents.send("desktop:attachment-resource-saved", resource);
        }
      }
    },
  });
  registerAttachmentWritebackIpc(ipcMain, { manager: attachmentWriteback, authorize: authorizeAttachment, getScope: attachmentScope, reveal: path => shell.showItemInFolder(path) });
  attachmentWritebackTimer = setInterval(() => {
    void attachmentWriteback.tick().catch(error => writeDiagnostic("attachment.writeback-failed", { message: error.message }));
  }, 2000);
  registerAttachmentOpenIpc(ipcMain, {
    writeback: attachmentWriteback,
    authorize: authorizeAttachment,
    getScope: attachmentScope,
    getDirectory: () => join(sidecarDataDirectory(activeAccountId), "opened-attachments"),
    readResource: async (url, signal, assertCurrent) => {
      if (url.startsWith("edgeever-staged:")) return handleStagedResourceProtocolRequest(new Request(url, { signal }), assertCurrent);
      return handleResourceProtocolRequest(new Request(url, { signal, cache: "reload" }), assertCurrent);
    },
    openPath: (path) => shell.openPath(path),
  });
  ipcMain.handle("desktop:stage-resource-begin", async (_event, input) => {
    const { memoId, name, type, size } = normalizeStagedResourceMetadataInput(input);
    const id = `stage_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const directory = stagedResourceDirectory();
    await mkdir(directory, { recursive: true });
    await restrictDirectory(directory);
    const metadata = { id, memoId, name, type, size };
    const pendingMetadataPath = join(directory, `${id}.pending.json`);
    const pendingBytesPath = join(directory, `${id}.pending.bin`);
    await writeFile(pendingMetadataPath, JSON.stringify(metadata), { mode: 0o600 });
    await writeFile(pendingBytesPath, new Uint8Array(), { mode: 0o600 });
    await restrictFile(pendingMetadataPath);
    await restrictFile(pendingBytesPath);
    return { id, partSize: STAGED_RESOURCE_PART_BYTES };
  });
  ipcMain.handle("desktop:stage-resource-append", async (_event, id, value) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const bytes = normalizeStagedResourcePart(value);
    const directory = stagedResourceDirectory();
    const pendingMetadataPath = join(directory, `${id}.pending.json`);
    const pendingBytesPath = join(directory, `${id}.pending.bin`);
    const metadata = JSON.parse(await readFile(pendingMetadataPath, "utf8"));
    const current = await stat(pendingBytesPath);
    if (current.size + bytes.byteLength > metadata.size) {
      throw new Error("Staged resource received more bytes than declared");
    }
    await appendFile(pendingBytesPath, bytes);
    return { receivedBytes: current.size + bytes.byteLength };
  });
  ipcMain.handle("desktop:stage-resource-complete", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const directory = stagedResourceDirectory();
    const pendingMetadataPath = join(directory, `${id}.pending.json`);
    const pendingBytesPath = join(directory, `${id}.pending.bin`);
    const metadata = JSON.parse(await readFile(pendingMetadataPath, "utf8"));
    const current = await stat(pendingBytesPath);
    if (current.size !== metadata.size) throw new Error("Staged resource is incomplete");
    const metadataPath = join(directory, `${id}.json`);
    const bytesPath = join(directory, `${id}.bin`);
    await rename(pendingBytesPath, bytesPath);
    await writeFile(metadataPath, JSON.stringify(metadata), { mode: 0o600 });
    await restrictFile(metadataPath);
    await restrictFile(bytesPath);
    await unlink(pendingMetadataPath).catch(() => {});
    return { id };
  });
  ipcMain.handle("desktop:stage-resource-abort", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const directory = stagedResourceDirectory();
    await Promise.all([
      unlink(join(directory, `${id}.pending.json`)).catch(() => {}),
      unlink(join(directory, `${id}.pending.bin`)).catch(() => {}),
    ]);
  });
  ipcMain.handle("desktop:list-staged-resources", async () => {
    const directory = stagedResourceDirectory();
    try { await mkdir(directory, { recursive: true }); await restrictDirectory(directory); } catch {}
    return listPendingStagedResources(directory);
  });
  ipcMain.handle("desktop:list-staged-resource-aliases", async (_event, memoId) => {
    const metadata = await listStagedResourceMetadata(stagedResourceDirectory());
    return metadata.filter((item) => (!memoId || item.memoId === memoId) && isSafeResourceId(item.resourceId))
      .map((item) => ({ id: item.id, memoId: item.memoId, resourceId: item.resourceId }));
  });
  ipcMain.handle("desktop:record-staged-resource-alias", async (_event, id, uploadedUrl) => {
    const cacheDirectory = resourceCacheDirectory();
    const resourceId = await cacheStagedResourceBytes(stagedResourceDirectory(), cacheDirectory, id, uploadedUrl);
    await Promise.all([
      restrictDirectory(cacheDirectory),
      restrictFile(join(cacheDirectory, `${resourceId}.bin`)),
      restrictFile(join(cacheDirectory, `${resourceId}.json`)),
    ]);
    const result = await recordStagedResourceAlias(stagedResourceDirectory(), id, uploadedUrl);
    await restrictFile(join(stagedResourceDirectory(), `${id}.json`));
    return { id: result.id, resourceId: result.resourceId };
  });
  ipcMain.handle("desktop:record-staged-resource-upload-session", async (_event, id, uploadSession) => {
    const result = await recordStagedResourceUploadSession(stagedResourceDirectory(), id, uploadSession);
    await restrictFile(join(stagedResourceDirectory(), `${id}.json`));
    return { id: result.id, uploadSession: result.uploadSession ?? null };
  });
  ipcMain.handle("desktop:remap-staged-resource-memo-ids", async (_event, mappings) => {
    if (!Array.isArray(mappings) || mappings.length === 0) return { updated: 0 };
    const directory = stagedResourceDirectory();
    try { await mkdir(directory, { recursive: true }); await restrictDirectory(directory); } catch {}
    const names = await readdir(directory);
    let updated = 0;
    for (const name of names.filter((value) => value.endsWith(".json"))) {
      const metadataPath = join(directory, name);
      try {
        const metadata = JSON.parse(await readFile(metadataPath, "utf8"));
        const remapped = remapStagedResourceMetadata(metadata, mappings);
        if (remapped === metadata) continue;
        await writeFile(metadataPath, JSON.stringify(remapped), { mode: 0o600 });
        await restrictFile(metadataPath);
        updated += 1;
      } catch {}
    }
    return { updated };
  });
  ipcMain.handle("desktop:read-staged-resource", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const directory = stagedResourceDirectory();
    const metadata = await readStagedResourceMetadata(directory, id);
    const bytes = await readFile(join(directory, `${id}.bin`)).catch(async (error) => {
      if (!isSafeResourceId(metadata.resourceId)) throw error;
      const response = await handleResourceProtocolRequest(new Request(`edgeever-resource://resource/${encodeURIComponent(metadata.resourceId)}`));
      if (!response.ok) throw new Error(`Resource request failed (${response.status})`);
      return Buffer.from(await response.arrayBuffer());
    });
    return { ...metadata, bytes: new Uint8Array(bytes) };
  });
  ipcMain.handle("desktop:read-staged-resource-part", async (_event, id, start, length) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    if (!Number.isSafeInteger(start) || start < 0) throw new Error("Invalid staged resource offset");
    if (!Number.isSafeInteger(length) || length <= 0 || length > STAGED_RESOURCE_PART_BYTES) {
      throw new Error("Invalid staged resource part length");
    }
    const path = join(stagedResourceDirectory(), `${id}.bin`);
    const details = await stat(path);
    if (start >= details.size || start + length > details.size) throw new Error("Invalid staged resource range");
    const handle = await open(path, "r");
    try {
      const bytes = Buffer.allocUnsafe(length);
      const { bytesRead } = await handle.read(bytes, 0, length, start);
      if (bytesRead !== length) throw new Error("Staged resource part is incomplete");
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytesRead);
    } finally {
      await handle.close();
    }
  });
  ipcMain.handle("desktop:read-resource", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid resource id");
    const response = await handleResourceProtocolRequest(new Request(
      `edgeever-resource://resource/${encodeURIComponent(id)}`,
    ));
    if (!response.ok) throw new Error(`Resource request failed (${response.status})`);
    return {
      type: response.headers.get("content-type") || "application/octet-stream",
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  });
  ipcMain.handle("desktop:read-wechat-import-media", async (_event, importId, mediaId) => (
    wechatShare().readMedia(importId, mediaId)
  ));
  ipcMain.handle("desktop:finish-wechat-import", async (_event, importId, success) => {
    await wechatShare().finish(importId, success === true);
  });
  ipcMain.handle("desktop:retry-wechat-import", (_event, importId) => wechatShare().retry(importId));
  const macShareExtension = {
    platform: process.platform,
    packaged: app.isPackaged,
    executablePath: process.execPath,
    exists: existsSync,
    execFile,
  };
  ipcMain.handle("desktop:wechat-share-extension-status", (event) => {
    if (!isAppRendererSender(event)) return "unavailable";
    return macShareExtensionStatus(macShareExtension);
  });
  ipcMain.handle("desktop:claim-wechat-share-setup", async (event) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return false;
    const window = mainWindow;
    if (!window.isFocused()) return false;
    await macShareExtensionRegistration;
    return claimMacShareExtensionSetup(macShareExtension, {
      markerPath: join(app.getPath("userData"), "wechat-share-setup-shown"),
      writeFile,
      canShow: () => !window.isDestroyed() && window.isFocused(),
    });
  });
  ipcMain.handle("desktop:open-wechat-share-settings", async (event) => {
    if (!isAppRendererSender(event) || !hasMacShareExtension(macShareExtension)) return false;
    await shell.openExternal(macShareExtensionSettingsUrl(process.getSystemVersion()));
    return true;
  });
  ipcMain.handle("desktop:remove-staged-resource", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const directory = stagedResourceDirectory();
    const alias = await readStagedResourceMetadata(directory, id).catch(() => null);
    await Promise.all([
      ...(isSafeResourceId(alias?.resourceId) ? [] : [unlink(join(directory, `${id}.json`)).catch(() => {})]),
      unlink(join(directory, `${id}.bin`)).catch(() => {}),
      unlink(join(directory, `${id}.pending.json`)).catch(() => {}),
      unlink(join(directory, `${id}.pending.bin`)).catch(() => {}),
    ]);
  });

  const macShareExtensionRegistration = registerMacShareExtension(macShareExtension).then((registered) => {
    if (registered) void writeDiagnostic("share-extension.registered");
  }).catch((error) => {
    void writeDiagnostic("share-extension.register-failed", {
      message: error instanceof Error ? error.message : String(error),
    });
  });
  await createWindow({ show: !startHidden });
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
  }).then((result) => {
    if (result.registered) void writeDiagnostic("windows-share-menu.registered");
  }).catch((error) => {
    void writeDiagnostic("windows-share-menu.register-failed", {
      message: error instanceof Error ? error.message : String(error),
    });
  });
  configureAutoUpdater();
  handleOpenTarget(process.argv);
  protocolUrlsReady = true;
  while (pendingProtocolUrls.length > 0) handleProtocolUrl(pendingProtocolUrls.shift());
  while (pendingShareFiles.length > 0) void wechatShare().importLocalFile(pendingShareFiles.shift());
  if (process.platform === "darwin" && app.isPackaged) {
    void wechatShare().importPending();
    setInterval(() => { void wechatShare().importPending(); }, 2_000).unref();
  }
  app.on("activate", () => {
    if (!showWindow(mainWindow)) void createWindow();
    void checkForDesktopUpdate("activate");
  });
};

const pendingProtocolUrls = [];
let protocolUrlsReady = false;
app.on("open-url", (event, url) => {
  event.preventDefault();
  if (!protocolUrlsReady) {
    pendingProtocolUrls.push(url);
    return;
  }
  handleProtocolUrl(url);
});

void app.whenReady().then(startApplication).catch((error) => {
  void showMainStartupFailure(error).catch((dialogError) => {
    console.error("Failed to show the desktop startup error", dialogError);
    app.quit();
  });
});

app.on("open-file", (event, filePath) => {
  event.preventDefault();
  void importMarkdownFile(filePath);
});

app.on("second-instance", (_event, commandLine) => {
  showWindow(mainWindow);
  handleOpenTarget(commandLine);
});

app.on("window-all-closed", () => {
  if (shouldQuitAfterAllWindowsClosed({ rendererOriginMigrationInProgress })) app.quit();
});

app.on("before-quit", (event) => {
  if (desktopUpdateController?.handleBeforeQuit(event)) return;
  if (shutdownCleanupStarted) return;
  event.preventDefault();
  shutdownCleanupStarted = true;
  isQuitting = true;
  cancelScreenshotRegionSelection();
  globalShortcut.unregisterAll();
  scheduledTaskScheduler.clear();
  rendererStartupGuard?.complete();
  clearRendererUnresponsiveTimer();
  if (sidecarRestartTimer) {
    clearTimeout(sidecarRestartTimer);
    sidecarRestartTimer = null;
  }
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  }
  tray?.destroy();
  if (backupCheckTimer) clearInterval(backupCheckTimer);
  if (attachmentWritebackTimer) clearInterval(attachmentWritebackTimer);
  attachmentSessionActive = false;
  attachmentWriteback?.suspend();
  void (async () => {
    await noteWindows.closeAll();
    await backupManager?.close();
    await releaseDesktopAcpSessions().catch(() => {});
    await stopSidecar();
    await unlink(crashMarkerPath()).catch(() => {});
    await writeDiagnostic("session.quit");
    app.quit();
  })();
});
