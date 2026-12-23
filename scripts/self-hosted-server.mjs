import { migratePlaintextApiTokensBatch } from "../apps/api/src/api-token-encryption.ts";
import { backfillMemoTitleFeed } from "../apps/api/src/memo-title-backfill.ts";
import { runOnlineTableMigration } from "../apps/api/src/table-storage-migration.ts";
import { backfillSearchDocumentsBatch } from "../apps/api/src/memo-search-index.ts";
import { reportSelfHostedInstanceTelemetry } from "../apps/api/src/instance-telemetry.ts";
import { readSharedMemoMarkdown } from "../apps/api/src/table-memo-storage.ts";
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hasBootstrapCredential } from "../apps/api/src/auth-bootstrap.ts";
import { isUnauthenticatedAccessEnabled } from "../apps/api/src/auth-state.ts";
import { isEdgeEverAppPath } from "../apps/api/src/app-paths.ts";
import { isDemoModeEnabled } from "../apps/api/src/demo-mode.ts";
import { fetchEdgeEverApp } from "../apps/api/src/index.ts";
import { isNotebookSitePagePath, renderNotebookSitePage } from "../apps/api/src/notebook-site-page.ts";
import { isPublicMemoSharePagePath, renderPublicMemoSharePage } from "../apps/api/src/share-page.ts";
import { nodePublicFetch } from "../apps/api/src/node-public-network.ts";
import { createSelfHostedStorageAdapter } from "../apps/api/src/self-hosted-storage-adapter.ts";
import { resolveSelfHostedConfig } from "./self-hosted-config.mjs";
import { createSelfHostedPosterRenderEvents } from "./self-hosted-poster-render-events.mjs";
import { ensureSelfHostedCredentialSecrets, loadSelfHostedEnvironment } from "./self-hosted-secrets.mjs";
import { serveSelfHostedStatic } from "./self-hosted-static.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runtimeEnvironment = await loadSelfHostedEnvironment(process.env);
const config = resolveSelfHostedConfig(runtimeEnvironment, projectRoot);
const { dataDirectory, databaseFile, resourcesDirectory, webDirectory } = config;

await mkdir(dataDirectory, { recursive: true });
await mkdir(resourcesDirectory, { recursive: true });
await ensureSelfHostedCredentialSecrets(dataDirectory, runtimeEnvironment);
const sqlite = new Database(databaseFile, { create: true });
sqlite.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");

const migrationFiles = (await readdir(join(projectRoot, "migrations")))
  .filter((name) => name.endsWith(".sql"))
  .sort();

sqlite.exec(`
  CREATE TABLE IF NOT EXISTS _edgeever_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )
`);

const appliedMigrations = new Set(
  sqlite.query("SELECT name FROM _edgeever_migrations").all().map((row) => row.name),
);

for (const name of migrationFiles) {
  if (appliedMigrations.has(name)) {
    continue;
  }

  const sql = await readFile(join(projectRoot, "migrations", name), "utf8");
  sqlite.transaction(() => {
    sqlite.exec(sql);
    sqlite.query("INSERT INTO _edgeever_migrations (name, applied_at) VALUES (?, ?)").run(name, new Date().toISOString());
  })();
  console.log(`[self-hosted] applied migration ${name}`);
}

const existingUser = sqlite.query("SELECT id FROM users WHERE is_disabled = 0 LIMIT 1").get();
if (
  !existingUser
  && !hasBootstrapCredential(runtimeEnvironment.EDGE_EVER_AUTH_PASSWORD, runtimeEnvironment.EDGE_EVER_AUTH_PASSWORD_HASH)
  && !isUnauthenticatedAccessEnabled(runtimeEnvironment.EDGE_EVER_ALLOW_UNAUTHENTICATED)
) {
  sqlite.close();
  throw new Error(
    "Authentication is not configured. Set EDGE_EVER_AUTH_PASSWORD (recommended), "
    + "EDGE_EVER_AUTH_PASSWORD_HASH, or explicitly set EDGE_EVER_ALLOW_UNAUTHENTICATED=true.",
  );
}

await ensureSelfHostedCredentialSecrets(dataDirectory, runtimeEnvironment, { generateIfMissing: true });

const detectedDeploymentRuntime =
  runtimeEnvironment.EDGE_EVER_DEPLOYMENT_RUNTIME?.trim()
  || (runtimeEnvironment.EDGE_EVER_CONTAINER_IMAGE?.trim() || existsSync("/.dockerenv") || dataDirectory === "/data"
    ? "docker"
    : "bun");
runtimeEnvironment.EDGE_EVER_DEPLOYMENT_RUNTIME = detectedDeploymentRuntime;

const storage = config.storageBackend === "s3"
  ? (
      await import("../apps/api/src/s3-compatible-storage-adapter.ts")
    ).createS3CompatibleStorageAdapter(sqlite, {
        bucket: runtimeEnvironment.EDGE_EVER_S3_BUCKET ?? "",
        region: runtimeEnvironment.EDGE_EVER_S3_REGION,
        endpoint: runtimeEnvironment.EDGE_EVER_S3_ENDPOINT,
        accessKeyId: runtimeEnvironment.EDGE_EVER_S3_ACCESS_KEY_ID,
        secretAccessKey: runtimeEnvironment.EDGE_EVER_S3_SECRET_ACCESS_KEY,
        forcePathStyle: runtimeEnvironment.EDGE_EVER_S3_FORCE_PATH_STYLE
          ? runtimeEnvironment.EDGE_EVER_S3_FORCE_PATH_STYLE === "true"
          : undefined,
        keyPrefix: runtimeEnvironment.EDGE_EVER_S3_KEY_PREFIX,
      })
  : createSelfHostedStorageAdapter(sqlite, resourcesDirectory);
const env = {
  storage,
  publicNetworkFetch: nodePublicFetch,
  EDGE_EVER_AUTH_USERNAME: runtimeEnvironment.EDGE_EVER_AUTH_USERNAME ?? "admin",
  EDGE_EVER_RUNTIME: "self-hosted-bun",
  EDGE_EVER_CONTAINER_IMAGE: runtimeEnvironment.EDGE_EVER_CONTAINER_IMAGE,
  EDGE_EVER_DEPLOYMENT_TRIGGER: runtimeEnvironment.EDGE_EVER_DEPLOYMENT_TRIGGER,
  EDGE_EVER_DEPLOYMENT_METHOD: runtimeEnvironment.EDGE_EVER_DEPLOYMENT_METHOD,
  EDGE_EVER_BUILD_CREATED_AT: runtimeEnvironment.EDGE_EVER_BUILD_CREATED_AT,
  EDGE_EVER_BUILD_TRIGGER: runtimeEnvironment.EDGE_EVER_BUILD_TRIGGER,
  EDGE_EVER_BUILD_METHOD: runtimeEnvironment.EDGE_EVER_BUILD_METHOD,
  EDGE_EVER_AUTH_PASSWORD: runtimeEnvironment.EDGE_EVER_AUTH_PASSWORD,
  EDGE_EVER_AUTH_PASSWORD_HASH: runtimeEnvironment.EDGE_EVER_AUTH_PASSWORD_HASH,
  EDGE_EVER_AUTH_PASSWORD_FALLBACK: runtimeEnvironment.EDGE_EVER_AUTH_PASSWORD_FALLBACK,
  EDGE_EVER_SESSION_TTL_DAYS: runtimeEnvironment.EDGE_EVER_SESSION_TTL_DAYS ?? "400",
  EDGE_EVER_AUTH_LOGIN_WINDOW_SECONDS: runtimeEnvironment.EDGE_EVER_AUTH_LOGIN_WINDOW_SECONDS,
  EDGE_EVER_AUTH_LOGIN_USERNAME_MAX_ATTEMPTS: runtimeEnvironment.EDGE_EVER_AUTH_LOGIN_USERNAME_MAX_ATTEMPTS,
  EDGE_EVER_AUTH_LOGIN_USERNAME_COOLDOWN_SECONDS: runtimeEnvironment.EDGE_EVER_AUTH_LOGIN_USERNAME_COOLDOWN_SECONDS,
  EDGE_EVER_AUTH_LOGIN_IP_MAX_ATTEMPTS: runtimeEnvironment.EDGE_EVER_AUTH_LOGIN_IP_MAX_ATTEMPTS,
  EDGE_EVER_AUTH_LOGIN_IP_COOLDOWN_SECONDS: runtimeEnvironment.EDGE_EVER_AUTH_LOGIN_IP_COOLDOWN_SECONDS,
  // Legacy decryption fallback for credentials saved by older releases.
  EDGE_EVER_STORAGE_ENCRYPTION_KEY: runtimeEnvironment.EDGE_EVER_STORAGE_ENCRYPTION_KEY,
  EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: runtimeEnvironment.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY,
  EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS: runtimeEnvironment.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS,
  EDGE_EVER_DEMO_MODE: runtimeEnvironment.EDGE_EVER_DEMO_MODE,
  EDGE_EVER_ALLOW_UNAUTHENTICATED: runtimeEnvironment.EDGE_EVER_ALLOW_UNAUTHENTICATED,
  EDGE_EVER_COMMUNITY_REGISTRY_URL: runtimeEnvironment.EDGE_EVER_COMMUNITY_REGISTRY_URL,
  EDGE_EVER_PUBLIC_SHARE_ORIGIN: runtimeEnvironment.EDGE_EVER_PUBLIC_SHARE_ORIGIN,
  EDGE_EVER_PUBLIC_SHARING_ENABLED: runtimeEnvironment.EDGE_EVER_PUBLIC_SHARING_ENABLED,
  EDGE_EVER_PUBLIC_SHARE_REPORT_URL: runtimeEnvironment.EDGE_EVER_PUBLIC_SHARE_REPORT_URL,
  EDGE_EVER_STORAGE_QUOTA_BYTES: runtimeEnvironment.EDGE_EVER_STORAGE_QUOTA_BYTES,
  EDGE_EVER_MAX_UPLOAD_BYTES: runtimeEnvironment.EDGE_EVER_MAX_UPLOAD_BYTES,
  EDGE_EVER_MAX_USERS: runtimeEnvironment.EDGE_EVER_MAX_USERS,
  EDGE_EVER_READ_ONLY: runtimeEnvironment.EDGE_EVER_READ_ONLY,
  EDGE_EVER_ALLOW_EXTERNAL_OBJECT_STORAGE: runtimeEnvironment.EDGE_EVER_ALLOW_EXTERNAL_OBJECT_STORAGE,
};

const executionContext = {
  waitUntil: (promise) => Promise.resolve(promise).catch((error) => console.error("[self-hosted] background task failed", error)),
  passThroughOnException: () => undefined,
};
const posterRenderEvents = createSelfHostedPosterRenderEvents(storage.db);

const server = Bun.serve({
  hostname: config.hostname,
  port: config.port,
  // Model providers may take longer than Bun's 10-second default to emit the
  // first streaming token. Keep the connection alive within Bun's supported range.
  idleTimeout: config.idleTimeout,
  websocket: posterRenderEvents.websocket,
  async fetch(request, server) {
    const pathname = new URL(request.url).pathname;
    const loadAppShell = () => serveSelfHostedStatic(new Request(new URL("/index.html", request.url)), webDirectory);
    const demoMode = isDemoModeEnabled(env.EDGE_EVER_DEMO_MODE);
    const sharePageOptions = {
      demoMode,
      publicShareOrigin: env.EDGE_EVER_PUBLIC_SHARE_ORIGIN,
      publicSharingEnabled: env.EDGE_EVER_PUBLIC_SHARING_ENABLED?.trim().toLowerCase() !== "false",
      reportAbuseUrl: env.EDGE_EVER_PUBLIC_SHARE_REPORT_URL,
    };
    if (isNotebookSitePagePath(pathname)) {
      return renderNotebookSitePage(request, storage.db, loadAppShell, sharePageOptions);
    }
    if (isPublicMemoSharePagePath(pathname)) {
      const page = await renderPublicMemoSharePage(request, storage.db, loadAppShell, readSharedMemoMarkdown, sharePageOptions);
      if (page) return page;
    }
    if (isEdgeEverAppPath(pathname)) {
      let upgraded = false;
      const response = await fetchEdgeEverApp(request, {
        ...env,
        enqueuePosterRender: (input) => posterRenderEvents.enqueue(server, input),
        connectPosterRenderEvents: (upgradeRequest, workspace) => {
          upgraded = posterRenderEvents.upgrade(server, upgradeRequest, workspace);
          return new Response(null, { status: upgraded ? 204 : 400 });
        },
      }, executionContext);
      return upgraded ? undefined : response;
    }
    return serveSelfHostedStatic(request, webDirectory);
  },
});

console.log(`[self-hosted] listening on ${server.url}`);
console.log(`[self-hosted] data directory: ${dataDirectory}`);
console.log(`[self-hosted] storage backend: ${config.storageBackend}`);
console.log(`[self-hosted] idle timeout: ${config.idleTimeout}s`);

let shuttingDown = false;
let migrationTimer;
let migrationTick;
let searchBackfillTimer;
let searchBackfillTick;
let telemetryTimer;
let telemetryInterval;

const resolveSelfHostedPackageVersion = async () => {
  try {
    const pkg = JSON.parse(await readFile(join(projectRoot, "package.json"), "utf8"));
    return typeof pkg?.version === "string" && pkg.version.trim() ? pkg.version.trim() : undefined;
  } catch {
    return undefined;
  }
};
const selfHostedAppVersion = await resolveSelfHostedPackageVersion();
const runSelfHostedTelemetry = () => {
  if (shuttingDown) return;
  void reportSelfHostedInstanceTelemetry(env, { serverVersion: selfHostedAppVersion });
};
const migrateTables = () => {
  migrationTick = runOnlineTableMigration(storage.db).then(
    (state) => { if (!shuttingDown && (state.phase !== "active" || state.backfillPending)) migrationTimer = setTimeout(migrateTables, 1000); },
    (error) => {
      console.error("[self-hosted] table migration paused; checkpoint retained", error);
      if (!shuttingDown) migrationTimer = setTimeout(migrateTables, 60_000);
    },
  );
};
const backfillSearchIndex = () => {
  searchBackfillTick = Promise.all([
    backfillSearchDocumentsBatch(storage.db),
    backfillMemoTitleFeed(storage.db),
    migratePlaintextApiTokensBatch(storage.db, env),
  ]).then(
    ([state, pendingTitles, pendingTokens]) => { if (!shuttingDown && (state.remaining || pendingTitles || pendingTokens)) searchBackfillTimer = setTimeout(backfillSearchIndex, 1000); },
    (error) => {
      console.warn("[self-hosted] search segmentation backfill paused", error);
      if (!shuttingDown) searchBackfillTimer = setTimeout(backfillSearchIndex, 60_000);
    },
  );
};
migrationTimer = setTimeout(migrateTables, 1000);
searchBackfillTimer = setTimeout(backfillSearchIndex, 1500);
telemetryTimer = setTimeout(runSelfHostedTelemetry, 10_000);
telemetryTimer.unref?.();
telemetryInterval = setInterval(runSelfHostedTelemetry, 6 * 60 * 60 * 1_000);
telemetryInterval.unref?.();
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  clearTimeout(migrationTimer);
  clearTimeout(searchBackfillTimer);
  clearTimeout(telemetryTimer);
  clearInterval(telemetryInterval);
  console.log(`[self-hosted] received ${signal}; shutting down`);

  let forceStopTimer;
  try {
    const stopped = server.stop();
    posterRenderEvents.close();
    // Bun can leave a graceful stop pending after upgraded sockets close.
    // Leave time for in-flight HTTP before forcing shutdown and checkpointing.
    const forcedStop = new Promise((resolve, reject) => {
      forceStopTimer = setTimeout(() => server.stop(true).then(resolve, reject), 5_000);
    });
    await Promise.race([stopped, forcedStop]);
    await migrationTick;
    await searchBackfillTick;
    sqlite.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    sqlite.close();
    console.log("[self-hosted] shutdown complete");
  } catch (error) {
    console.error("[self-hosted] shutdown failed", error);
    process.exitCode = 1;
  } finally {
    clearTimeout(forceStopTimer);
  }
};

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
