import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { accountDataDirectory, accountScopeKey } from "./account-scope.mjs";
import {
  DESKTOP_APP_ENTRY_URL,
  DESKTOP_APP_ORIGIN,
  DESKTOP_APP_SCHEME,
  createDesktopAppProtocolHandler,
} from "./app-protocol.mjs";
import { waitForChildProcessSpawn } from "./child-process-start.mjs";
import { restrictDirectory } from "./file-permissions.mjs";
import {
  RENDERER_STORAGE_MIGRATION_MARKER,
  migrateRendererStorageOrigin,
} from "./renderer-storage-migration.mjs";
import {
  createResourceCacheWrites,
  createResourceProtocolHandler,
  createStagedResourceProtocolHandler,
} from "./resource-protocol.mjs";
import { createResourceErrorReporter } from "./resource-error-reporter.mjs";
import { resourceRequestHeaders } from "./resource-request.mjs";
import { SidecarRpcClient } from "./rpc.mjs";
import {
  credentialForUrl,
  decodeSessionCredential,
  instanceOrigin,
  writeSessionCredential,
} from "./session-credential.mjs";

export const createSidecarAndStorageController = ({
  app,
  BrowserWindow,
  session,
  net,
  protocol,
  safeStorage,
  projectRoot,
  webUrl,
  apiBaseUrl,
  getMainWindow,
  isQuitting,
  isShutdownCleanupStarted,
  writeDiagnostic,
}) => {
  const packagedSidecarName = process.platform === "win32" ? "edgeever-sidecar.exe" : "edgeever-sidecar";
  const sidecarPath = process.env.EDGE_EVER_SIDECAR_PATH || (app.isPackaged
    ? join(process.resourcesPath, "sidecar", packagedSidecarName)
    : join(projectRoot, "crates/desktop-sidecar/target/debug", packagedSidecarName));

  let configuredApiBaseUrl = apiBaseUrl;
  let desktopSessionToken = "";
  let desktopSessionTokenOrigin = null;
  let sidecarProcess = null;
  let sidecar = null;
  let sidecarScopeKey = "anonymous";
  let activeAccountId = null;
  let sidecarRestartTimer = null;
  let sidecarRestartAttempts = 0;
  let sidecarRestartInFlight = false;
  let usePrivateAppProtocol = false;
  let rendererOriginMigrationInProgress = false;
  let sessionCredentialWrite = Promise.resolve();

  const windowStatePath = () => join(app.getPath("userData"), "window-state.json");
  const instanceUrlPath = () => join(app.getPath("userData"), "instance-url");
  const sessionTokenPath = () => join(app.getPath("userData"), "session-token");

  const sidecarDataDirectory = (accountId = null) => (
    accountId
      ? accountDataDirectory(app.getPath("userData"), configuredApiBaseUrl, accountId)
      : app.getPath("userData")
  );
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

  const readWindowState = async () => {
    try {
      const state = JSON.parse(await readFile(windowStatePath(), "utf8"));
      return {
        width: Number(state.width) || 1440,
        height: Number(state.height) || 960,
        x: Number.isFinite(state.x) ? state.x : undefined,
        y: Number.isFinite(state.y) ? state.y : undefined,
        isMaximized: Boolean(state.isMaximized),
      };
    } catch {
      return { width: 1440, height: 960, x: undefined, y: undefined, isMaximized: false };
    }
  };

  const saveWindowState = async () => {
    const mainWindow = getMainWindow();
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

  const saveDesktopSessionToken = (value) => {
    const operation = sessionCredentialWrite.then(() => persistDesktopSessionToken(value));
    sessionCredentialWrite = operation.catch(() => {});
    return operation;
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

  const resourceCacheWrites = createResourceCacheWrites();
  const reportResourceError = createResourceErrorReporter(
    (resourceId, error) => writeDiagnostic("resource.cache-failed", { resourceId, message: error.message }),
  );
  const handleResourceProtocolRequest = createResourceProtocolHandler({
    cacheWrites: resourceCacheWrites,
    getDirectory: resourceCacheDirectory,
    getIntegrity: (resourceId) => sidecar?.request("resource.integrity", { resourceId }),
    getApiBaseUrl: () => configuredApiBaseUrl,
    getRequestHeaders: async (sourceUrl) => {
      const sessionToken = credentialForUrl(desktopSessionToken, desktopSessionTokenOrigin, sourceUrl);
      const cookies = await session.defaultSession.cookies.get({ url: sourceUrl });
      return resourceRequestHeaders({ cookies, sessionToken });
    },
    fetch: (url, init) => net.fetch(url, init),
    onError: reportResourceError,
    onSuccess: (resourceId) => reportResourceError.success(resourceId),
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
    if (isQuitting() || isShutdownCleanupStarted() || sidecarRestartTimer || sidecarRestartInFlight) return;
    sidecarRestartAttempts += 1;
    const delayMs = Math.min(30_000, 500 * 2 ** Math.min(sidecarRestartAttempts - 1, 6));
    sidecarRestartTimer = setTimeout(async () => {
      sidecarRestartTimer = null;
      if (isQuitting() || sidecarProcess || sidecarRestartInFlight) return;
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
      if (spawnedSuccessfully && !isQuitting()) scheduleSidecarRestart();
    });
    spawnedProcess.on("exit", (code, signal) => {
      void writeDiagnostic("sidecar.exit", { code, signal });
      if (sidecarProcess !== spawnedProcess || isQuitting()) return;
      sidecarProcess = null;
      sidecar = null;
      if (spawnedSuccessfully) scheduleSidecarRestart();
    });
    try {
      await waitForChildProcessSpawn(spawnedProcess);
    } catch (error) {
      if (error && typeof error === "object" && !("sidecarPath" in error)) {
        error.sidecarPath = sidecarPath;
      }
      throw error;
    }
    spawnedSuccessfully = true;
    if (spawnedProcess.exitCode !== null || sidecarProcess !== spawnedProcess) {
      throw new Error(`EdgeEver sidecar exited during startup (${spawnedProcess.exitCode ?? "unknown"})`);
    }
    sidecar = new SidecarRpcClient(spawnedProcess);
    return sidecar;
  };

  const clearSidecarRestartTimer = () => {
    if (!sidecarRestartTimer) return;
    clearTimeout(sidecarRestartTimer);
    sidecarRestartTimer = null;
  };

  const desktopRendererEntryUrl = () => (
    app.isPackaged && !process.env.EDGE_EVER_DESKTOP_WEB_URL
      ? (usePrivateAppProtocol ? DESKTOP_APP_ENTRY_URL : pathToFileURL(join(process.resourcesPath, "web/index.html")).href)
      : webUrl
  );

  return {
    sidecarPath,
    resourceCacheWrites,
    instanceUrlPath,
    sidecarDataDirectory,
    stagedResourceDirectory,
    resourceCacheDirectory,
    getConfiguredApiBaseUrl: () => configuredApiBaseUrl,
    setConfiguredApiBaseUrl: (value) => { configuredApiBaseUrl = value; },
    getDesktopSessionToken: () => desktopSessionToken,
    getDesktopSessionTokenOrigin: () => desktopSessionTokenOrigin,
    getSidecar: () => sidecar,
    getSidecarScopeKey: () => sidecarScopeKey,
    getActiveAccountId: () => activeAccountId,
    isUsingPrivateAppProtocol: () => usePrivateAppProtocol,
    isRendererOriginMigrationInProgress: () => rendererOriginMigrationInProgress,
    readWindowState,
    saveWindowState,
    loadConfiguredApiBaseUrl,
    loadDesktopSessionToken,
    saveDesktopSessionToken,
    registerResourceProtocol,
    registerDesktopAppProtocol,
    preparePackagedRendererOrigin,
    handleResourceProtocolRequest,
    handleStagedResourceProtocolRequest,
    startSidecar,
    stopSidecar,
    clearSidecarRestartTimer,
    desktopRendererEntryUrl,
  };
};
