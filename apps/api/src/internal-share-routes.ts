import { InternalShareCreateSchema, InternalShareGrantSchema, InternalShareRevokeSchema, SharedWithMeViewSchema } from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import type { AppContext, AppEnv } from "./api-context";
import { AppError } from "./app-error";
import {
  grantAssetInternalShare,
  listAssetInternalShares,
  listSharedWithMeAssetFolderItems,
  listSharedWithMeAssetFolderSearchHits,
  listSharedWithMeAssets,
  revokeAssetInternalShare,
} from "./asset-internal-share-service";
import { apiError, badRequest, notFound } from "./http-errors";
import { batchInternalShares } from "./internal-share-batch-service";
import {
  getSharedWithMeMemoDetail,
  getSharedWithMeSummary,
  grantMemoInternalShare,
  grantNotebookInternalShare,
  listInternalShareRecipients,
  listMemoInternalShares,
  listNotebookInternalShares,
  listSharedWithMeMemos,
  listSharedWithMeNotebooks,
  revokeMemoInternalShare,
  revokeNotebookInternalShare,
} from "./internal-share-service";
import { getAuditActor, getWorkspaceId, requireUser } from "./request-auth";
import { recordSharedWithMeView } from "./share-management-service";

const requireAuthenticatedUserId = (c: AppContext): { userId: string } | Response => {
  const denied = requireUser(c);
  if (denied) return denied;
  const userId = c.get("auth").actorId;
  if (!userId) {
    return badRequest(c, "Multi-user authentication must be enabled to use internal sharing.");
  }
  return { userId };
};

const handleServiceError = (c: AppContext, error: unknown) => {
  if (error instanceof AppError) {
    return apiError(c, error.code, error.message, error.status);
  }
  throw error;
};

export const registerInternalShareRoutes = (app: Hono<AppEnv>) => {
  app.get("/api/v1/internal-shares/recipients", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const recipients = await listInternalShareRecipients(
      c.env.storage.db,
      user.userId,
      c.req.query("q"),
    );
    c.header("Cache-Control", "private, no-store");
    return c.json({ recipients });
  });

  app.get("/api/v1/memos/:id/internal-shares", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const shares = await listMemoInternalShares(
      c.env.storage.db,
      getWorkspaceId(c),
      c.req.param("id"),
    );
    if (!shares) return notFound(c, "Memo not found");
    c.header("Cache-Control", "private, no-store");
    return c.json({ shares });
  });

  app.post(
    "/api/v1/memos/:id/internal-shares",
    zValidator("json", InternalShareCreateSchema),
    async (c) => {
      const user = requireAuthenticatedUserId(c);
      if (user instanceof Response) return user;
      try {
        const share = await grantMemoInternalShare(
          c.env.storage.db,
          getWorkspaceId(c),
          user.userId,
          c.req.param("id"),
          c.req.valid("json"),
          getAuditActor(c),
        );
        c.header("Cache-Control", "private, no-store");
        return c.json({ share }, 201);
      } catch (error) {
        return handleServiceError(c, error);
      }
    },
  );

  app.delete("/api/v1/memos/:id/internal-shares/:userId", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    try {
      const removed = await revokeMemoInternalShare(
        c.env.storage.db,
        getWorkspaceId(c),
        c.req.param("id"),
        c.req.param("userId"),
        getAuditActor(c),
      );
      if (!removed) return notFound(c, "Internal share not found");
      return c.json({ ok: true });
    } catch (error) {
      return handleServiceError(c, error);
    }
  });

  app.get("/api/v1/notebooks/:id/internal-shares", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const shares = await listNotebookInternalShares(
      c.env.storage.db,
      getWorkspaceId(c),
      c.req.param("id"),
    );
    if (!shares) return notFound(c, "Notebook not found");
    c.header("Cache-Control", "private, no-store");
    return c.json({ shares });
  });

  app.post(
    "/api/v1/notebooks/:id/internal-shares",
    zValidator("json", InternalShareCreateSchema),
    async (c) => {
      const user = requireAuthenticatedUserId(c);
      if (user instanceof Response) return user;
      try {
        const share = await grantNotebookInternalShare(
          c.env.storage.db,
          getWorkspaceId(c),
          user.userId,
          c.req.param("id"),
          c.req.valid("json"),
          getAuditActor(c),
        );
        c.header("Cache-Control", "private, no-store");
        return c.json({ share }, 201);
      } catch (error) {
        return handleServiceError(c, error);
      }
    },
  );

  app.delete("/api/v1/notebooks/:id/internal-shares/:userId", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    try {
      const removed = await revokeNotebookInternalShare(
        c.env.storage.db,
        getWorkspaceId(c),
        c.req.param("id"),
        c.req.param("userId"),
        getAuditActor(c),
      );
      if (!removed) return notFound(c, "Internal share not found");
      return c.json({ ok: true });
    } catch (error) {
      return handleServiceError(c, error);
    }
  });

  app.get("/api/v1/shared-with-me/summary", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const summary = await getSharedWithMeSummary(
      c.env.storage.db,
      user.userId,
      getWorkspaceId(c),
    );
    c.header("Cache-Control", "private, no-store");
    return c.json(summary);
  });

  app.post("/api/v1/shared-with-me/views", zValidator("json", SharedWithMeViewSchema), async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    try {
      const result = await recordSharedWithMeView(c, {
        userId: user.userId,
        viewerWorkspaceId: getWorkspaceId(c),
        shareId: c.req.valid("json").shareId,
        kind: c.req.valid("json").kind,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      return handleServiceError(c, error);
    }
  });

  app.post(
    "/api/v1/shares/internal/grant",
    zValidator("json", InternalShareGrantSchema),
    async (c) => {
      const user = requireAuthenticatedUserId(c);
      if (user instanceof Response) return user;
      try {
        const result = await batchInternalShares(
          c.env.storage.db,
          getWorkspaceId(c),
          user.userId,
          {
            ...c.req.valid("json"),
            action: "grant" as const,
          },
          getAuditActor(c),
        );
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        return handleServiceError(c, error);
      }
    },
  );

  app.post(
    "/api/v1/shares/internal/revoke",
    zValidator("json", InternalShareRevokeSchema),
    async (c) => {
      const user = requireAuthenticatedUserId(c);
      if (user instanceof Response) return user;
      try {
        const result = await batchInternalShares(
          c.env.storage.db,
          getWorkspaceId(c),
          user.userId,
          {
            ...c.req.valid("json"),
            action: "revoke" as const,
          },
          getAuditActor(c),
        );
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        return handleServiceError(c, error);
      }
    },
  );
  const registerInternalAssetShareRoutes = (
    path: string,
    kind: "resource" | "folder",
  ) => {
    app.get(path, async (c) => {
      const user = requireAuthenticatedUserId(c);
      if (user instanceof Response) return user;
      const shares = await listAssetInternalShares(
        c.env.storage.db,
        getWorkspaceId(c),
        kind,
        String(c.req.param("id") ?? ""),
      );
      if (!shares) return notFound(c, kind === "resource" ? "Resource not found" : "Attachment folder not found");
      c.header("Cache-Control", "private, no-store");
      return c.json({ shares });
    });

    app.post(
      path,
      zValidator("json", InternalShareCreateSchema),
      async (c) => {
        const user = requireAuthenticatedUserId(c);
        if (user instanceof Response) return user;
        try {
          const share = await grantAssetInternalShare(
            c.env.storage.db,
            getWorkspaceId(c),
            user.userId,
            kind,
            String(c.req.param("id") ?? ""),
            c.req.valid("json"),
            getAuditActor(c),
          );
          c.header("Cache-Control", "private, no-store");
          return c.json({ share }, 201);
        } catch (error) {
          return handleServiceError(c, error);
        }
      },
    );

    app.delete(`${path}/:userId`, async (c) => {
      const user = requireAuthenticatedUserId(c);
      if (user instanceof Response) return user;
      try {
        const removed = await revokeAssetInternalShare(
          c.env.storage.db,
          getWorkspaceId(c),
          kind,
          String(c.req.param("id") ?? ""),
          String(c.req.param("userId") ?? ""),
          getAuditActor(c),
        );
        if (!removed) return notFound(c, "Internal share not found");
        return c.json({ ok: true });
      } catch (error) {
        return handleServiceError(c, error);
      }
    });
  };

  registerInternalAssetShareRoutes("/api/v1/assets/files/:id/internal-shares", "resource");
  registerInternalAssetShareRoutes("/api/v1/assets/folders/:id/internal-shares", "folder");
  app.get("/api/v1/shared-with-me/assets", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const limitParam = c.req.query("limit");
    const limit = limitParam === undefined ? undefined : Number(limitParam);
    const sharedFrom = c.req.query("sharedFrom")?.trim() || undefined;
    const sharedTo = c.req.query("sharedTo")?.trim() || undefined;
    if (sharedFrom && !Number.isFinite(Date.parse(sharedFrom))) {
      return badRequest(c, "sharedFrom must be a valid ISO date.");
    }
    if (sharedTo && !Number.isFinite(Date.parse(sharedTo))) {
      return badRequest(c, "sharedTo must be a valid ISO date.");
    }
    const result = await listSharedWithMeAssets(
      c.env.storage.db,
      user.userId,
      getWorkspaceId(c),
      {
        cursor: c.req.query("cursor") || undefined,
        limit: Number.isFinite(limit) ? limit : undefined,
        query: c.req.query("q") || undefined,
        sharedFrom,
        sharedTo,
      },
    );
    c.header("Cache-Control", "private, no-store");
    return c.json(result);
  });

  app.get("/api/v1/shared-with-me/assets/folders/:id/items", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const categoryParam = c.req.query("category");
    const category = categoryParam === "image" || categoryParam === "document" || categoryParam === "other"
      ? categoryParam
      : null;
    const limitParam = c.req.query("limit");
    const limit = limitParam !== undefined ? Number(limitParam) : undefined;
    try {
      const result = await listSharedWithMeAssetFolderItems(c.env.storage.db, {
        userId: user.userId,
        viewerWorkspaceId: getWorkspaceId(c),
        folderId: String(c.req.param("id") ?? ""),
        category,
        query: c.req.query("query") || undefined,
        cursor: c.req.query("cursor") || undefined,
        limit: Number.isFinite(limit) ? limit : undefined,
        includeRecursiveCounts: c.req.query("includeRecursiveCounts") === "1",
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      return handleServiceError(c, error);
    }
  });
  app.get("/api/v1/shared-with-me/assets/folders/:id/search", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const limitParam = c.req.query("limit");
    const limit = limitParam !== undefined ? Number(limitParam) : undefined;
    try {
      const result = await listSharedWithMeAssetFolderSearchHits(c.env.storage.db, {
        userId: user.userId,
        viewerWorkspaceId: getWorkspaceId(c),
        folderId: String(c.req.param("id") ?? ""),
        query: c.req.query("query") || undefined,
        limit: Number.isFinite(limit) ? limit : undefined,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      return handleServiceError(c, error);
    }
  });
  app.get("/api/v1/shared-with-me/notebooks", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const notebooks = await listSharedWithMeNotebooks(
      c.env.storage.db,
      user.userId,
      getWorkspaceId(c),
    );
    c.header("Cache-Control", "private, no-store");
    return c.json({ notebooks });
  });

  app.get("/api/v1/shared-with-me/memos", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const limitParam = c.req.query("limit");
    const limit = limitParam !== undefined ? Number(limitParam) : undefined;
    const result = await listSharedWithMeMemos(c.env.storage.db, {
      userId: user.userId,
      viewerWorkspaceId: getWorkspaceId(c),
      notebookId: c.req.query("notebookId") || undefined,
      query: c.req.query("q") || undefined,
      limit: Number.isFinite(limit) ? limit : undefined,
      cursor: c.req.query("cursor") || undefined,
    });
    c.header("Cache-Control", "private, no-store");
    return c.json(result);
  });

  app.get("/api/v1/shared-with-me/memos/:id", async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const memo = await getSharedWithMeMemoDetail(
      c.env.storage.db,
      user.userId,
      getWorkspaceId(c),
      String(c.req.param("id") ?? ""),
    );
    if (!memo) return notFound(c, "Shared memo not found");
    c.header("Cache-Control", "private, no-store");
    return c.json({ memo });
  });
};
