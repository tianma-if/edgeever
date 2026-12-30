import { InternalShareCreateSchema } from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import type { AppContext, AppEnv } from "./api-context";
import { AppError } from "./app-error";
import { apiError, badRequest, notFound } from "./http-errors";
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
  querySharedWithMeMemoTable,
  revokeMemoInternalShare,
  revokeNotebookInternalShare,
} from "./internal-share-service";
import { tableQuerySchema } from "./shared-table-routes";
import { getAuditActor, getWorkspaceId, requireUser } from "./request-auth";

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
    const compactTable = c.req.query("compactTable") === "1" || c.req.query("tableRecords") === "1";
    const memo = await getSharedWithMeMemoDetail(
      c.env.storage.db,
      user.userId,
      getWorkspaceId(c),
      c.req.param("id"),
      { compactTable },
    );
    if (!memo) return notFound(c, "Shared memo not found");
    c.header("Cache-Control", "private, no-store");
    return c.json({ memo });
  });

  app.post("/api/v1/shared-with-me/memos/:id/table/query", zValidator("json", tableQuerySchema), async (c) => {
    const user = requireAuthenticatedUserId(c);
    if (user instanceof Response) return user;
    const page = await querySharedWithMeMemoTable(
      c.env.storage.db,
      user.userId,
      getWorkspaceId(c),
      c.req.param("id"),
      c.req.valid("json"),
    );
    if (!page) return notFound(c, "Shared table not found");
    c.header("Cache-Control", "private, no-store");
    return c.json(page);
  });
};
