import { migratePlaintextApiTokensBatch } from "./api-token-encryption";
import { backfillMemoTitleFeed } from "./memo-title-backfill";
import { getHealthTelemetryDescriptor } from "./instance-telemetry";
import { D1_MIGRATION_DAILY_ALLOWANCE, runOnlineTableMigration } from "./table-storage-migration";
import { readSharedMemoMarkdown } from "./table-memo-storage";
import { servePublicDemoRequest } from "./public-demo-page";
import { isEdgeEverAppPath } from "./app-paths";
import { isDatabaseDailyQuotaError, isTableMigrationPausedError } from "./database-errors";
import {
  TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_SUPPORTED_CAPABILITIES,
  TABLE_VIEW_SUPPORTED_LAYOUTS,
} from "@edgeever/shared";
import { POSTER_RENDER_EVENTS_PATH } from "@edgeever/shared/poster-render-events";
import { Hono } from "hono";
import { registerImportContextGuard, registerImportRoutes } from "./import-routes";
import { cors } from "hono/cors";
import { resolveContainerImageSource } from "./container-image-source";
import apiProbe from "../../../docs/openapi.json";
import releaseSummary from "../../../release-summary.json";
import {
  authenticateRequest,
  authenticateSession,
  createSession,
  getBearerToken,
  getInstanceAuthMode,
  getInstanceUser,
  getLoginAttemptKeys,
  revokeSession,
  setSessionCookie,
  tooManyLoginAttempts,
  verifyLogin,
} from "./auth-service";
import {
  isDatabaseNotReadyError,
} from "./auth-state";
import {
  isDemoModeEnabled,
} from "./demo-mode";
import {
  DEMO_RESET_COOLDOWN_MS,
  ensureDemoSeed,
  ensureLocalDemoSeed,
  isDemoMode,
  isLocalDemoSeedEnabled,
  isLocalDevDemoResetAllowed,
  resetDemoData,
} from "./demo-seed-service";
import { createCloudflareStorageAdapter } from "./cloudflare-storage-adapter";
import { createCloudflarePosterRenderEvents } from "./cloudflare-poster-render-events";
import { posterRenderEventsApp } from "./poster-render-events-route";
import {
  restoreJsonMemos as restoreJsonMemosService,
  restoreJsonNotebooks as restoreJsonNotebooksService,
} from "./backup-service";
import { sha256, sha256Bytes } from "./hash-utils";
import { PUBLIC_PAGE_HEADERS } from "@edgeever/shared/public-page-headers";
import { INSTANCE_BUILD_ID } from "./instance-build";
import { resolveDeploymentVersionCreatedAt, resolveImageBuildMetadata, resolveInstanceDeploymentMetadata } from "./instance-deployment";
import type { AppContext, AppEnv, AuthContext, Bindings, WorkerBindings } from "./api-context";
import { AppError } from "./app-error";
import {
  apiError,
  authNotConfigured,
  databaseNotReady,
  httpExceptionError,
  unauthorized,
} from "./http-errors";
import { clampNumber } from "./entity-utils";
import {
  getCloudDisplayName,
  getPublicShareOrigin,
  getPublicShareReportUrl,
  isInstanceReadOnly,
  isManagedCloudEdition,
  isPublicSharingEnabled,
} from "./instance-policy";
import { acquireMaintenanceLease } from "./maintenance-lease";
import {
  backfillSearchDocumentsBatch,
} from "./memo-search-index";
import {
  listMemoRevisions as listMemoRevisionsService,
  restoreMemoRevision as restoreMemoRevisionService,
} from "./memo-revision-service";
import { registerTagRoutes } from "./tag-routes";
import { registerTemplateRoutes } from "./template-routes";
import { registerAuthRoutes } from "./auth-routes";
import { registerApiTokenRoutes } from "./api-token-routes";
import { registerMcpOAuthRoutes } from "./mcp-oauth-routes";
import { registerObjectStorageRoutes } from "./object-storage-routes";
import { registerAiRoutes } from "./ai-routes";
import { registerPluginCapabilityRoutes } from "./plugin-capability-routes";
import { registerCompanionRoutes } from "./companion-routes";
import { registerAiPromptRoutes } from "./ai-prompt-routes";
import { registerResourceRoutes } from "./resource-routes";
import { registerPublicPublishImageRoutes, registerPublishImageRoutes } from "./publish-image-routes";
import {
  abortResourceUpload,
  completeResourceUpload,
  getResourceUploadStatus,
  initiateResourceRestoreUpload,
  initiateResourceUpload,
  uploadResourcePart,
} from "./resource-upload-service";
import { registerPluginDistributionRoutes } from "./plugin-distribution-routes";
import { registerPosterRenderRoutes } from "./poster-render-routes";
import { registerSyncRoutes } from "./sync-routes";
import { registerSharedTableRoutes } from "./shared-table-routes";
import { registerMemoRoutes } from "./memo-routes";
import { registerScheduledTaskRoutes } from "./scheduled-task-routes";
import { registerConnectorRoutes } from "./connector-routes";
import { registerWorkspaceExtensionRoutes } from "./workspace-extension-routes";
import { registerVideoResolveRoutes } from "./video-resolve-routes";
import { registerLinkPreviewRoutes } from "./link-preview-routes";
import { registerBackupRoutes } from "./backup-routes";
import { registerMcpRoutes } from "./mcp-routes";
import { executeWorkspaceTool } from "./mcp-tool-executor";
import {
  createMemoEditSession,
  createMemoRecord,
  deleteMemoRecord,
  deleteMemosRecord,
  emptyTrashMemosRecord,
  getMemoDetail,
  getMemoDetailRow,
  mapMemoDetail,
  mergeMemosRecord,
  moveMemosRecord,
  restoreMemoRecord,
  updateMemoRecord,
} from "./memo-service";
import { duplicateMemoRecord } from "./memo-duplicate-service";

export { createMemoEditSession, mergeMemosRecord, updateMemoRecord };
import { listMemos } from "./memo-list-service";
import {
  registerUserRoutes,
} from "./user-routes";
import { registerNotebookRoutes } from "./notebook-routes";
import { registerNotebookShareRoutes, registerPublicNotebookShareRoutes } from "./notebook-share-routes";
import { isNotebookSitePagePath, renderNotebookSitePage } from "./notebook-site-page";
import { isPublicMemoSharePagePath, renderPublicMemoSharePage } from "./share-page";
import { registerMemoShareRoutes, registerPublicShareRoutes } from "./share-routes";
import { registerInternalShareRoutes } from "./internal-share-routes";
import { registerPublicTableFormRoutes, registerTableFormRoutes } from "./table-form-routes";
import { registerPublicPendingResourceRoutes } from "./pending-resource-routes";
import { registerPublicResourceDownloadRoutes } from "./resource-download-routes";
import {
  getActiveObjectStorageConfig,
} from "./object-storage";
import { ensureWorkspaceExampleSeed } from "./workspace-example-seed";
import {
  DEFAULT_WORKSPACE_ID,
  ensureUserWorkspace,
} from "./workspace-provisioning";
import {
  createAttachmentResource,
  createImageResource,
  getResourceRow,
  replaceResourceContent,
} from "./resource-service";

const app = new Hono<AppEnv>();

// Packaged desktop uses edgeever-app://app; the previous file:// renderer sent Origin "null".
const API_CORS_ORIGINS = [
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "null",
  "edgeever-app://app",
];

const applyApiCors = (allowHeaders: string[], allowMethods: string[], exposeHeaders: string[] = []) => {
  const preflight = cors({
    origin: API_CORS_ORIGINS,
    allowHeaders,
    allowMethods,
    ...(exposeHeaders.length > 0 ? { exposeHeaders } : {}),
    credentials: true,
  });
  return async (c: AppContext, next: () => Promise<void>) => {
    if (c.req.path === "/api/v1/oauth/token" || c.req.path === "/api/v1/oauth/revoke") {
      await next();
      return;
    }
    if (c.req.method === "OPTIONS") {
      return preflight(c, next);
    }
    // Apply CORS headers after next() directly on c.res.headers so Hono does not
    // clone Blob/Bun.file responses via `new Response(res.body, res)`, which in
    // Bun converts range slices into chunked streams and drops Content-Length.
    await next();
    const requestOrigin = c.req.header("origin") || "";
    const applyHeaders = (headers: Headers) => {
      if (API_CORS_ORIGINS.includes(requestOrigin)) {
        headers.set("Access-Control-Allow-Origin", requestOrigin);
        if (exposeHeaders.length > 0) {
          headers.set("Access-Control-Expose-Headers", exposeHeaders.join(", "));
        }
      }
      headers.set("Access-Control-Allow-Credentials", "true");
      const existingVary = headers.get("Vary");
      const varyTokens = existingVary ? existingVary.split(",").map((part) => part.trim().toLowerCase()) : [];
      if (!varyTokens.includes("origin")) {
        headers.append("Vary", "Origin");
      }
    };
    try {
      applyHeaders(c.res.headers);
    } catch {
      c.res = new Response(c.res.body, c.res);
      applyHeaders(c.res.headers);
    }
  };
};

app.use(
  "/api/*",
  applyApiCors(
    ["Content-Type", "Authorization", "x-edgeever-import-context"],
    ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    ["X-EdgeEver-Community-Registry-Signature"],
  ),
);

app.use(
  "/mcp",
  applyApiCors(
    ["Content-Type", "Authorization"],
    ["GET", "POST", "OPTIONS"],
  ),
);

// Every anonymous share/form response, including errors, stays out of search
// indexes and shared caches. Routes may still set a stricter Cache-Control.
app.use("/api/public/*", async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(PUBLIC_PAGE_HEADERS)) {
    if (name === "Cache-Control" && c.res.headers.has(name)) continue;
    c.res.headers.set(name, value);
  }
});

app.get("/api/release", (c) => c.json(releaseSummary));

const getAppliedMigration = async (env: Bindings) => {
  try {
    const row = await env.storage.db
      .prepare(`SELECT MAX(name) AS name, COUNT(CASE WHEN name IN
        ('0119_table_property_history.sql','0120_table_functions.sql','0121_table_history_deletion_cycles.sql','0122_table_history_restorations.sql')
        THEN 1 END) AS table_migrations FROM ${env.storage.diagnostics.migrationTable}`)
      .first<{ name?: string; table_migrations: number }>();
    return { migration: row?.name?.match(/^(\d+)/)?.[1] ?? row?.name ?? "unknown", supportsV4: row?.table_migrations === 4 };
  } catch {
    return { migration: "unknown", supportsV4: false };
  }
};

const getActiveObjectStorageProvider = async (env: Bindings) => {
  try {
    const active = await getActiveObjectStorageConfig(env.storage.db);
    return active?.provider === "builtin" || active?.provider === "s3"
      ? active.provider
      : "unknown";
  } catch {
    return "unknown";
  }
};

app.get("/api/health", async (c) => {
  const authMode = await getInstanceAuthMode(c.env, true);

  if (authMode === "unconfigured") {
    return authNotConfigured(c);
  }

  // 外部 S3 配置启用时同样视为对象存储就绪：无 R2 绑定的部署
  // （如 Backblaze B2）附件走 S3，不应被健康检查误报 503。
  const objectStorageProvider = await getActiveObjectStorageProvider(c.env);
  if (!c.env.storage.resources && objectStorageProvider !== "s3") {
    return c.json(
      {
        error: {
          code: "object_storage_not_ready",
          message: "Object storage is not configured. Bind RESOURCES and redeploy.",
        },
      },
      503,
    );
  }

  const runtime = c.env.EDGE_EVER_RUNTIME ?? "cloudflare-workers";
  const { migration, supportsV4 } = await getAppliedMigration(c.env);
  const telemetryDescriptor = await getHealthTelemetryDescriptor(c.env);
  const cloudName = getCloudDisplayName(c.env);

  return c.json({
    ok: true,
    name: "edgeever",
    ...(isManagedCloudEdition(c.env)
      ? {
          edition: "cloud",
          ...(cloudName ? { cloudName } : {}),
        }
      : {}),
    tableSchemaVersion: supportsV4 ? TABLE_ENGINE_SCHEMA_VERSION : 3,
    tableViewLayouts: [...TABLE_VIEW_SUPPORTED_LAYOUTS],
    tableCapabilities: [...TABLE_SUPPORTED_CAPABILITIES],
    runtime,
    deploymentRuntime: telemetryDescriptor.deploymentRuntime,
    serverVersion: telemetryDescriptor.serverVersion,
    ...(telemetryDescriptor.telemetryInstanceId
      ? { telemetryInstanceId: telemetryDescriptor.telemetryInstanceId }
      : {}),
    ...(runtime === "self-hosted-bun"
      ? {
          containerImageSource: resolveContainerImageSource(c.env.EDGE_EVER_CONTAINER_IMAGE),
          ...resolveImageBuildMetadata(c.env),
        }
      : {}),
    authMode,
    build: INSTANCE_BUILD_ID.slice(0, 12),
    deployment: resolveInstanceDeploymentMetadata(c.env),
    deploymentVersionCreatedAt: resolveDeploymentVersionCreatedAt(c.env),
    migration,
    storage: {
      database: c.env.storage.diagnostics.database,
      resources: c.env.storage.diagnostics.resources,
    },
    objectStorageProvider,
  });
});

// Reachability probe only. Not an API catalog. Agents should use MCP.
app.get("/api/openapi.json", (c) => c.json(apiProbe));

registerPublicShareRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerPublicNotebookShareRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerPublicTableFormRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerPublicPendingResourceRoutes(app);
registerPublicResourceDownloadRoutes(app);
registerPublicPublishImageRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });

registerAuthRoutes(app, {
  authenticateRequest: (...args) => authenticateRequest(...args),
  authenticateSession: (...args) => authenticateSession(...args),
  createSession: (...args) => createSession(...args),
  ensureUserWorkspace: (...args) => ensureUserWorkspace(...args),
  getBearerToken: (...args) => getBearerToken(...args),
  getInstanceAuthMode: (...args) => getInstanceAuthMode(...args),
  getLoginAttemptKeys: (...args) => getLoginAttemptKeys(...args),
  isDemoEnvironment: (environment) => isDemoMode(environment) || isLocalDemoSeedEnabled(environment),
  isDemoMode: (...args) => isDemoMode(...args),
  revokeSession: (...args) => revokeSession(...args),
  setSessionCookie: (...args) => setSessionCookie(...args),
  tooManyLoginAttempts: (...args) => tooManyLoginAttempts(...args),
  verifyLogin: (...args) => verifyLogin(...args),
});
registerUserRoutes(app, {
  authenticateRequest: (...args) => authenticateRequest(...args),
  getInstanceUser: (...args) => getInstanceUser(...args),
});

// Global read-only mode guard: preserves sign-in/sign-out, reads, search, and
// full ZIP/JSON/Markdown exports while rejecting all business mutations.
const READ_ONLY_ALLOWED_MUTATION_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/logout",
  "/api/v1/auth/totp/verify",
]);

app.use("/api/v1/*", async (c, next) => {
  if (
    isInstanceReadOnly(c.env)
    && c.req.method !== "GET"
    && c.req.method !== "HEAD"
    && c.req.method !== "OPTIONS"
    && !READ_ONLY_ALLOWED_MUTATION_PATHS.has(c.req.path)
  ) {
    return apiError(
      c,
      "instance_read_only",
      "This instance is in read-only mode. You can still browse and export your data.",
      403,
    );
  }
  await next();
});

app.use("/api/v1/*", async (c, next) => {
  if (
    c.req.path.startsWith("/api/v1/auth/")
    || c.req.path === "/api/v1/oauth/token"
    || c.req.path === "/api/v1/oauth/revoke"
  ) {
    await next();
    return;
  }

  const authMode = await getInstanceAuthMode(c.env);

  if (authMode === "unconfigured") {
    return authNotConfigured(c);
  }

  if (authMode === "disabled") {
    c.set("auth", {
      kind: "user",
      actorType: "user",
      actorId: null,
      username: "owner",
      displayName: "Owner",
      scopes: [],
      workspaceId: DEFAULT_WORKSPACE_ID,
      role: "owner",
    });
    await ensureWorkspaceExampleSeed(c.env, DEFAULT_WORKSPACE_ID).catch((error) => {
      console.error("EdgeEver example seed failed", error);
    });
    await next();
    return;
  }

  const auth = await authenticateRequest(c, true, { allowMfaRestricted: true });

  if (!auth) {
    return unauthorized(c, "Authentication required.");
  }

  if (auth.mfaRestricted) {
    return apiError(
      c,
      "mfa_rebind_required",
      "Bind a new authenticator to finish signing in with a recovery code.",
      403,
    );
  }

  c.set("auth", auth);
  await next();
});

registerImportContextGuard(app);

registerObjectStorageRoutes(app, {
  isDemoMode: (...args) => isDemoMode(...args),
});
registerAiRoutes(app, {
  isDemoMode: (...args) => isDemoMode(...args),
});
registerPluginCapabilityRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerCompanionRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerAiPromptRoutes(app, {
  isDemoMode: (...args) => isDemoMode(...args),
});

registerApiTokenRoutes(app, {
  sha256: (...args) => sha256(...args),
});
registerMcpOAuthRoutes(app, {
  sha256: (...args) => sha256(...args),
});
registerNotebookRoutes(app, async (env) => {
  if (isDemoMode(env)) await ensureDemoSeed(env);
});

registerSyncRoutes(app, {
  clampNumber: (...args) => clampNumber(...args),
  mapMemoDetail: (...args) => mapMemoDetail(...args),
});
registerSharedTableRoutes(app);
registerImportRoutes(app);
registerTagRoutes(app);
registerVideoResolveRoutes(app);
registerLinkPreviewRoutes(app);
registerPosterRenderRoutes(app);
registerPluginDistributionRoutes(app);
registerScheduledTaskRoutes(app);
registerConnectorRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerWorkspaceExtensionRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerMemoShareRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerInternalShareRoutes(app);
registerNotebookShareRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerTableFormRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerTemplateRoutes(app, {
  createMemoRecord: (...args) => createMemoRecord(...args),
  getMemoDetail: (...args) => getMemoDetail(...args),
});

registerMemoRoutes(app, {
  clampNumber: (...args) => clampNumber(...args),
  createImageResource: (...args) => createImageResource(...args),
  createMemo: (...args) => createMemoRecord(...args),
  createMemoEditSession: (...args) => createMemoEditSession(...args),
  deleteMemo: (...args) => deleteMemoRecord(...args),
  deleteMemos: (...args) => deleteMemosRecord(...args),
  emptyTrash: (...args) => emptyTrashMemosRecord(...args),
  getMemoDetail: (...args) => getMemoDetail(...args),
  listMemos: (...args) => listMemos(...args),
  listMemoRevisions: (...args) => listMemoRevisionsService(...args, getMemoDetail, false),
  duplicateMemo: (...args) => duplicateMemoRecord(...args),
  mergeMemos: (...args) => mergeMemosRecord(...args),
  moveMemos: (...args) => moveMemosRecord(...args),
  restoreMemo: (...args) => restoreMemoRecord(...args),
  restoreMemoRevision: (...args) => restoreMemoRevisionService(...args, { getMemoDetail, getMemoDetailRow, updateMemoRecord }),
  updateMemo: (...args) => updateMemoRecord(...args),
});

registerBackupRoutes(app, {
  clampNumber: (...args) => clampNumber(...args),
  getMemoDetail: (...args) => getMemoDetail(...args),
  mapMemoDetail: (...args) => mapMemoDetail(...args),
  restoreJsonMemos: restoreJsonMemosService,
  restoreJsonNotebooks: restoreJsonNotebooksService,
  sha256Bytes,
  initiateResourceRestoreUpload: (...args) => initiateResourceRestoreUpload(...args),
});

registerMcpRoutes(app, {
  authenticateRequest: (...args) => authenticateRequest(...args),
  callTool: (...args) => callMcpTool(...args),
});


registerPublishImageRoutes(app, { isDemoMode: (...args) => isDemoMode(...args) });
registerResourceRoutes(app, {
  clampNumber: (...args) => clampNumber(...args),
  createAttachmentResource: (...args) => createAttachmentResource(...args),
  createImageResource: (...args) => createImageResource(...args),
  getMemoDetail: (...args) => getMemoDetail(...args),
  getResourceRow: (...args) => getResourceRow(...args),
  initiateResourceUpload: (...args) => initiateResourceUpload(...args),
  getResourceUploadStatus: (...args) => getResourceUploadStatus(...args),
  uploadResourcePart: (...args) => uploadResourcePart(...args),
  completeResourceUpload: (...args) => completeResourceUpload(...args),
  abortResourceUpload: (...args) => abortResourceUpload(...args),
  replaceResourceContent: (...args) => replaceResourceContent(...args),
});

app.post("/api/v1/demo/reset", async (c) => {
  const demoResetEnabled = isDemoMode(c.env) || isLocalDemoSeedEnabled(c.env);
  if (!demoResetEnabled) {
    if (!isLocalDevDemoResetAllowed(c.env, c.req.url, c.get("auth")?.role)) {
      return c.json(
        {
          error: {
            code: "demo_mode_disabled",
            message: "Demo reset is only available when demo mode or local demo seed is enabled",
          },
        },
        400
      );
    }

    const external = await c.env.storage.db.prepare(
      "SELECT id FROM object_storage_configs WHERE provider <> 'builtin' LIMIT 1",
    ).first();
    if (external) {
      return c.json(
        {
          error: {
            code: "external_object_storage_configured",
            message: "Local Demo reset requires built-in local object storage; external storage is configured.",
          },
        },
        409,
      );
    }
  }

  const reset = await resetDemoData(c.env, Date.now());
  if (!reset) {
    c.header("Retry-After", String(Math.ceil(DEMO_RESET_COOLDOWN_MS / 1000)));
    return c.json(
      {
        error: {
          code: "demo_reset_in_progress",
          message: "Demo reset is already in progress or cooling down",
        },
      },
      409
    );
  }

  return c.json({
    success: true,
    message: "Demo seed data successfully restored",
  });
});

/**
 * Executes the platform-neutral EdgeEver application with an injected storage
 * adapter. Runtime entrypoints must remain thin and call this function rather
 * than introducing platform-specific route or service implementations.
 */
export const fetchEdgeEverApp = async (
  request: Request,
  runtimeEnv: Bindings,
  ctx: ExecutionContext,
) => {
  if (isLocalDemoSeedEnabled(runtimeEnv)) {
    await ensureLocalDemoSeed(runtimeEnv);
  }

  const handler = new URL(request.url).pathname === POSTER_RENDER_EVENTS_PATH ? posterRenderEventsApp : app;
  return handler.fetch(request, runtimeEnv, ctx);
};

const worker = {
  async fetch(request: Request, env: WorkerBindings, ctx: ExecutionContext) {
    return servePublicDemoRequest(request, async () => {
      const { pathname } = new URL(request.url);
      const loadAppShell = () => env.ASSETS.fetch(new Request(new URL("/", request.url), { method: "GET" }));
      const sharePageOptions = {
        demoMode: isDemoModeEnabled(env.EDGE_EVER_DEMO_MODE),
        publicShareOrigin: getPublicShareOrigin(env),
        publicSharingEnabled: isPublicSharingEnabled(env),
        reportAbuseUrl: getPublicShareReportUrl(env),
      };
      if (isNotebookSitePagePath(pathname)) {
        return (await renderNotebookSitePage(request, createCloudflareStorageAdapter(env).db, loadAppShell, sharePageOptions))!;
      }
      // `/share/*` runs the worker first. Unknown share paths still fall through
      // to the asset shell so a typo does not become a JSON 404.
      if (pathname.startsWith("/share/")) {
        if (isPublicMemoSharePagePath(pathname)) {
          const page = await renderPublicMemoSharePage(
            request,
            createCloudflareStorageAdapter(env).db,
            loadAppShell,
            readSharedMemoMarkdown,
            sharePageOptions,
          );
          if (page) return page;
        }
        return env.ASSETS.fetch(request);
      }
      if (!isEdgeEverAppPath(pathname) && pathname !== "/__scheduled") {
        return env.ASSETS.fetch(request);
      }
      return fetchEdgeEverApp(request, {
        ...env,
        ...(env.POSTER_RENDER_EVENTS && createCloudflarePosterRenderEvents(env.POSTER_RENDER_EVENTS)),
        storage: createCloudflareStorageAdapter(env),
        deploymentVersionCreatedAt: env.CF_VERSION_METADATA?.timestamp,
        // workerd's default Internet egress checks resolved addresses against its public-only network policy.
        publicNetworkFetch: (url, init) => fetch(url, init),
      }, ctx);
    });
  },
  async scheduled(controller: ScheduledController, env: WorkerBindings, ctx: ExecutionContext) {
    const runtimeEnv = {
      ...env,
      storage: createCloudflareStorageAdapter(env),
    } as Bindings;

    if (controller.cron === "*/5 * * * *") {
      ctx.waitUntil(runOnlineTableMigration(runtimeEnv.storage.db, 4, D1_MIGRATION_DAILY_ALLOWANCE));
      ctx.waitUntil(backfillMemoTitleFeed(runtimeEnv.storage.db));
      ctx.waitUntil(migratePlaintextApiTokensBatch(runtimeEnv.storage.db, runtimeEnv).catch((error) => {
        console.warn("[api-tokens] scheduled plaintext token migration failed", error);
      }));
      ctx.waitUntil(backfillSearchDocumentsBatch(runtimeEnv.storage.db).catch((error) => {
        console.warn("[search] scheduled segmentation backfill failed", error);
      }));
    }
    if (!isDemoMode(runtimeEnv) || controller.cron !== (env.EDGE_EVER_DEMO_RESET_CRON || "0 19 * * *")) {
      return;
    }

    ctx.waitUntil(resetDemoData(runtimeEnv, controller.scheduledTime, { resetCredentials: true }));
  },
};

app.notFound((c) =>
  c.json(
    {
      error: {
        code: "not_found",
        message: "Route not found",
      },
    },
    404
  )
);

app.onError((error, c) => {
  if (error instanceof AppError) {
    return apiError(c, error.code, error.message, error.status);
  }

  const requestError = httpExceptionError(c, error);
  if (requestError) return requestError;

  if (isTableMigrationPausedError(error)) {
    return apiError(c, "table_migration_in_progress", "Table writes are paused for storage maintenance.", 409);
  }

  if (isDatabaseDailyQuotaError(error)) {
    console.error("EdgeEver database daily quota exhausted", error);
    return apiError(c, "database_daily_quota_exceeded",
      "The instance's Cloudflare D1 daily database quota is exhausted. Daily quotas reset at 00:00 UTC. The instance owner can also upgrade the Workers plan.", 503);
  }

  if (isDatabaseNotReadyError(error)) {
    console.error("EdgeEver database readiness check failed", error);
    return databaseNotReady(c);
  }

  console.error("Unhandled EdgeEver API error", error);
  return apiError(c, "internal_error", "An unexpected server error occurred.", 500);
});

export default worker;
export { PosterRenderEvents } from "./cloudflare-poster-render-events";
export { acquireMaintenanceLease };

export const callMcpTool = (
  context: AppContext,
  auth: AuthContext,
  name: string,
  args: Record<string, unknown>,
) => executeWorkspaceTool(context, auth, name, args);
