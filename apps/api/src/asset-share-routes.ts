import {
  AssetShareCreateSchema,
  AssetShareUpdateSchema,
  PublicShareUnlockSchema,
  isEditableTextResource,
  type PublicAssetShare,
} from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import type { AppContext, AppEnv } from "./api-context";
import { AppError } from "./app-error";
import {
  createAssetShare,
  getAssetShareForManagement,
  getAssetShareByCode,
  getPublicAssetResource,
  getPublicAssetTargetResource,
  getPublicAssetShare,
  incrementAssetShareView,
  isAssetShareExpired,
  listAssetShares,
  mapAssetShare,
  revokeAssetShare,
  updateAssetShare,
  verifyAssetSharePassword,
} from "./asset-share-service";
import { apiError, notFound } from "./http-errors";
import { getWorkspaceId, requireUser } from "./request-auth";
import {
  isShareUnlockBlocked,
  nextShareUnlockFailure,
} from "./share-access";
import {
  allowPasswordProtectedShare,
  setShareAccessCookie,
} from "./share-http-access";
import { serveSharedResource } from "./share-routes";
import { isDemoModeEnabled } from "./demo-mode";

const assetSharePagePath = (code: string) => `/share/asset/${encodeURIComponent(code)}`;

const assetShareCookiePath = (code: string) => assetSharePagePath(code);

const sharePasswordRequired = (c: AppContext) =>
  apiError(c, "share_password_required", "Password required to view this shared item", 403);

const sharePasswordInvalid = (c: AppContext) =>
  apiError(c, "share_password_invalid", "Incorrect share password", 403);

const shareUnlockRateLimited = (c: AppContext) =>
  apiError(c, "share_unlock_rate_limited", "Too many share password attempts. Try again later.", 429);

const shareExpired = (c: AppContext) => {
  c.header("Cache-Control", "private, no-store");
  c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
  return apiError(c, "share_expired", "This shared link has expired", 410);
};

const handleError = (c: AppContext, error: unknown) => {
  if (error instanceof AppError) return apiError(c, error.code, error.message, error.status);
  throw error;
};

export const registerAssetShareRoutes = (app: Hono<AppEnv>) => {
  app.use("/share/asset/*", async (c, next) => {
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    if (isDemoModeEnabled(c.env.EDGE_EVER_DEMO_MODE)) return notFound(c, "Shared item not found");
    await next();
  });

  app.get("/api/v1/assets/shares", async (c) => {
    const denied = requireUser(c);
    if (denied) return denied;
    const limit = Math.max(1, Math.min(100, Math.floor(Number(c.req.query("limit") ?? 50) || 50)));
    const offset = Math.max(0, Math.floor(Number(c.req.query("offset") ?? 0) || 0));
    const result = await listAssetShares(c.env.storage.db, getWorkspaceId(c), limit, offset);
    c.header("Cache-Control", "private, no-store");
    return c.json(result);
  });

  app.get("/api/v1/assets/shares/:id", async (c) => {
    const denied = requireUser(c);
    if (denied) return denied;
    try {
      const share = await getAssetShareForManagement(c, c.req.param("id"));
      c.header("Cache-Control", "private, no-store");
      return c.json({ share });
    } catch (error) {
      return handleError(c, error);
    }
  });

  app.post(
    "/api/v1/assets/shares",
    zValidator("json", AssetShareCreateSchema),
    async (c) => {
      const denied = requireUser(c);
      if (denied) return denied;
      if (isDemoModeEnabled(c.env.EDGE_EVER_DEMO_MODE)) {
        return apiError(c, "demo_mode_restricted", "Public sharing is disabled in demo mode.", 403);
      }
      try {
        const share = await createAssetShare(c, c.req.valid("json"));
        c.header("Cache-Control", "private, no-store");
        return c.json({ share }, 201);
      } catch (error) {
        return handleError(c, error);
      }
    },
  );

  app.patch(
    "/api/v1/assets/shares/:id",
    zValidator("json", AssetShareUpdateSchema),
    async (c) => {
      const denied = requireUser(c);
      if (denied) return denied;
      try {
        const share = await updateAssetShare(c, c.req.param("id"), c.req.valid("json"));
        c.header("Cache-Control", "private, no-store");
        return c.json({ share });
      } catch (error) {
        return handleError(c, error);
      }
    },
  );

  app.delete("/api/v1/assets/shares/:id", async (c) => {
    const denied = requireUser(c);
    if (denied) return denied;
    const removed = await revokeAssetShare(c.env.storage.db, getWorkspaceId(c), c.req.param("id"));
    if (!removed) return notFound(c, "Asset share not found");
    return c.json({ ok: true });
  });

  app.post(
    "/share/asset/:code/unlock",
    zValidator("json", PublicShareUnlockSchema),
    async (c) => {
      const code = c.req.param("code");
      const row = await getAssetShareByCode(c.env.storage.db, code);
      if (!row) return notFound(c, "Shared item not found");
      if (isAssetShareExpired(row.expires_at)) return shareExpired(c);
      if (!row.password_hash) {
        return apiError(c, "share_password_not_required", "This link does not require a password", 400);
      }
      if (isShareUnlockBlocked(row.unlock_blocked_until)) return shareUnlockRateLimited(c);
      if (!await verifyAssetSharePassword(row, c.req.valid("json").password)) {
        const failure = nextShareUnlockFailure(row);
        await c.env.storage.db.prepare(
          `UPDATE asset_shares
           SET unlock_failed_count = ?, unlock_window_started_at = ?, unlock_blocked_until = ?
           WHERE id = ?`,
        ).bind(failure.failureCount, failure.windowStartedAt, failure.blockedUntil, row.id).run();
        return failure.blockedUntil ? shareUnlockRateLimited(c) : sharePasswordInvalid(c);
      }
      await c.env.storage.db.prepare(
        `UPDATE asset_shares
         SET unlock_failed_count = 0, unlock_window_started_at = NULL, unlock_blocked_until = NULL
         WHERE id = ?`,
      ).bind(row.id).run();
      await setShareAccessCookie(
        c,
        row.token,
        row.password_hash,
        assetShareCookiePath(code),
      );
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
      return c.json({ ok: true });
    },
  );

  app.post("/share/asset/:code/views", async (c) => {
    const code = c.req.param("code");
    const row = await getAssetShareByCode(c.env.storage.db, code);
    if (!row) return notFound(c, "Shared item not found");
    if (isAssetShareExpired(row.expires_at)) return shareExpired(c);
    if (row.password_hash && !(await allowPasswordProtectedShare(c, row.token, row.password_hash))) {
      return sharePasswordRequired(c);
    }
    const result = await incrementAssetShareView(c.env.storage.db, row.id, row.track_views === 1);
    if (!result) return notFound(c, "Shared item not found");
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    return c.json({ ok: true as const, ...result });
  });

  app.get("/share/asset/:code/data", async (c) => {
    const code = c.req.param("code");
    const row = await getAssetShareByCode(c.env.storage.db, code);
    if (!row) return notFound(c, "Shared item not found");
    if (isAssetShareExpired(row.expires_at)) return shareExpired(c);
    if (row.password_hash && !(await allowPasswordProtectedShare(c, row.token, row.password_hash))) {
      return sharePasswordRequired(c);
    }
    const limit = Math.max(1, Math.min(200, Math.floor(Number(c.req.query("limit") ?? 200) || 200)));
    const result = await getPublicAssetShare(c.env.storage.db, code, c.req.query("cursor") ?? null, limit);
    if (!result) return notFound(c, "Shared item not found");
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    const publicResources = result.resources.map((resource) => ({
      ...resource,
      url: result.resource
        ? `${assetSharePagePath(code)}/raw`
        : `${assetSharePagePath(code)}/raw/${encodeURIComponent(resource.publicCode)}`,
    }));
    const share: PublicAssetShare = {
      share: mapAssetShare(result.row),
      target: {
        type: result.resource ? "resource" : "folder",
        name: result.resource?.filename ?? result.folder?.name ?? result.row.target_name ?? "",
        path: result.path,
      },
      folder: result.folder,
      folders: result.folders,
      resources: publicResources,
      nextCursor: result.nextCursor,
    };
    return c.json({ share });
  });

  const redirectToAssetShareUnlock = (c: AppContext, code: string) => {
    const requestUrl = new URL(c.req.url);
    const target = new URL(assetSharePagePath(code), requestUrl);
    target.searchParams.set("next", `${requestUrl.pathname}${requestUrl.search}`);
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    return c.redirect(target.toString(), 302);
  };

  const serveAssetContent = (
    mode: "singleRaw" | "fileRaw" | "fileDownload",
  ) => async (c: AppContext) => {
    const code = c.req.param("code");
    if (!code) return notFound(c, "Shared resource not found");
    const row = await getAssetShareByCode(c.env.storage.db, code);
    if (!row) return notFound(c, "Shared resource not found");
    if (isAssetShareExpired(row.expires_at)) return shareExpired(c);
    if (row.password_hash && !(await allowPasswordProtectedShare(c, row.token, row.password_hash))) {
      return redirectToAssetShareUnlock(c, code);
    }

    const resource = mode === "singleRaw"
      ? await getPublicAssetTargetResource(c.env.storage.db, code)
      : await getPublicAssetResource(
          c.env.storage.db,
          code,
          c.req.param("fileCode") ?? "",
        );
    if (!resource) return notFound(c, "Shared resource not found");

    const editableText = isEditableTextResource(resource.mime_type, resource.filename);
    return serveSharedResource(c, {
      object_key: resource.object_key,
      storage_config_id: resource.storage_config_id,
      kind: mode === "fileDownload" ? "attachment" : resource.kind,
      mime_type: resource.mime_type,
      filename: resource.filename,
      byte_size: resource.byte_size,
      workspace_id: resource.workspace_id,
      password_hash: row.password_hash,
      expires_at: row.expires_at,
    }, mode !== "fileDownload" && editableText ? { plainText: true } : undefined);
  };

  app.get("/share/asset/:code/raw", serveAssetContent("singleRaw"));
  app.get("/share/asset/:code/raw/:fileCode", serveAssetContent("fileRaw"));
  app.get("/share/asset/:code/files/:fileCode", serveAssetContent("fileDownload"));
};
