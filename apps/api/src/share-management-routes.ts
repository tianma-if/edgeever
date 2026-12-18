import {
  InternalShareUpdateSchema,
  ShareManagementBatchCancelSchema,
  ShareManagementTransferSchema,
  type InternalSharePermission,
  type ShareManagementKind,
  type ShareManagementMethod,
  type ShareManagementSectionQuery,
  type ShareManagementSortBy,
  type ShareManagementSortDirection,
  type ShareManagementStatus,
} from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import { parseByteRange, rangeNotSatisfiable } from "./byte-range";
import type { AppContext, AppEnv } from "./api-context";
import { AppError } from "./app-error";
import { apiError, badRequest, notFound } from "./http-errors";
import { getAuditActor, getWorkspaceId, requireUser } from "./request-auth";
import { createResourceBlobResponse, contentDispositionAttachment } from "./resource-service";
import { resolveObjectStorage } from "./object-storage";
import {
  assertShareManagementDownload,
  cancelOutgoingShare,
  cancelOutgoingShares,
  deleteIncomingShareRecord,
  getShareManagementCounts,
  getShareManagementPreview,
  listShareManagement,
  listShareManagementSection,
  resolveShareManagementResource,
  updateOutgoingInternalShare,
} from "./share-management-service";
import { transferShareManagementRecords } from "./share-management-transfer-service";

const parseKind = (value: string): ShareManagementKind | null => (
  value === "note" || value === "notebook" || value === "asset" ? value : null
);

const parseMethod = (value: string | undefined): ShareManagementMethod | null | undefined => {
  if (value === undefined || value === "") return undefined;
  return value === "public" || value === "internal" ? value : null;
};

/**
 * Preview and attachment reads must resolve the exact record the client opened, because the same
 * content can be shared publicly and internally at once. Missing values keep the legacy lookup.
 */
const parseRecordScope = (c: AppContext) => {
  const method = parseMethod(c.req.query("method"));
  const shareId = c.req.query("shareId")?.trim() || undefined;
  if (method === null) return null;
  return { method, shareId };
};

const parsePermission = (value: string | undefined): InternalSharePermission | null | undefined => {
  if (value === undefined || value === "") return undefined;
  return value === "read" || value === "download" ? value : null;
};

const parseStatus = (value: string | undefined): ShareManagementStatus | null | undefined => {
  if (value === undefined || value === "") return undefined;
  return value === "valid" || value === "expired" ? value : null;
};

const parseSortBy = (value: string | undefined): ShareManagementSortBy | null | undefined => {
  if (value === undefined || value === "") return undefined;
  return (
    value === "title"
    || value === "method"
    || value === "owner"
    || value === "path"
    || value === "permission"
    || value === "createdAt"
    || value === "expiresAt"
    || value === "status"
    || value === "viewCount"
  ) ? value : null;
};

const parseSortDir = (value: string | undefined): ShareManagementSortDirection | null | undefined => {
  if (value === undefined || value === "") return undefined;
  return value === "asc" || value === "desc" ? value : null;
};

const requireUserContext = (c: AppContext): { userId: string } | Response => {
  const denied = requireUser(c);
  if (denied) return denied;
  const userId = c.get("auth").actorId;
  if (!userId) return badRequest(c, "Multi-user authentication must be enabled.");
  return { userId };
};

const handleError = (c: AppContext, error: unknown) => {
  if (error instanceof AppError) return apiError(c, error.code, error.message, error.status);
  throw error;
};

export const registerShareManagementRoutes = (app: Hono<AppEnv>) => {
  app.get("/api/v1/share-management", async (c) => {
    const user = requireUserContext(c);
    if (user instanceof Response) return user;
    const data = await listShareManagement(c, user.userId, getWorkspaceId(c), c.req.query("q"));
    c.header("Cache-Control", "private, no-store");
    return c.json(data);
  });

  app.get("/api/v1/share-management/counts", async (c) => {
    const user = requireUserContext(c);
    if (user instanceof Response) return user;
    try {
      const counts = await getShareManagementCounts(c, user.userId, getWorkspaceId(c));
      c.header("Cache-Control", "private, no-store");
      return c.json(counts);
    } catch (error) {
      return handleError(c, error);
    }
  });

  app.get("/api/v1/share-management/:direction/:kind", async (c) => {
    const user = requireUserContext(c);
    if (user instanceof Response) return user;
    const direction = c.req.param("direction");
    const kind = parseKind(c.req.param("kind"));
    if ((direction !== "outgoing" && direction !== "incoming") || !kind) {
      return badRequest(c, "Invalid share direction or content kind.");
    }
    const method = parseMethod(c.req.query("method"));
    const permission = parsePermission(c.req.query("permission"));
    const status = parseStatus(c.req.query("status"));
    const sortBy = parseSortBy(c.req.query("sortBy"));
    const sortDir = parseSortDir(c.req.query("sortDir"));
    if (method === null || permission === null || status === null || sortBy === null || sortDir === null) {
      return badRequest(c, "Invalid share management query parameter.");
    }
    const limitParam = c.req.query("limit");
    const query: ShareManagementSectionQuery = {
      cursor: c.req.query("cursor") || undefined,
      limit: limitParam === undefined ? undefined : Number(limitParam),
      q: c.req.query("q")?.trim() || undefined,
      method: method || undefined,
      permission: permission || undefined,
      status: status || undefined,
      sharedFrom: c.req.query("sharedFrom")?.trim() || undefined,
      sharedTo: c.req.query("sharedTo")?.trim() || undefined,
      sortBy: sortBy || undefined,
      sortDir: sortDir || undefined,
    };
    try {
      const data = await listShareManagementSection(
        c,
        user.userId,
        getWorkspaceId(c),
        direction,
        kind,
        query,
      );
      c.header("Cache-Control", "private, no-store");
      return c.json(data);
    } catch (error) {
      return handleError(c, error);
    }
  });

  app.get("/api/v1/share-management/preview/:direction/:kind/:contentId", async (c) => {
    const user = requireUserContext(c);
    if (user instanceof Response) return user;
    const direction = c.req.param("direction");
    const kind = parseKind(c.req.param("kind"));
    if ((direction !== "outgoing" && direction !== "incoming") || !kind) {
      return badRequest(c, "Invalid share direction or content kind.");
    }
    const scope = parseRecordScope(c);
    if (scope === null) return badRequest(c, "Invalid share method.");
    try {
      const preview = await getShareManagementPreview(c, {
        direction,
        kind,
        contentId: c.req.param("contentId"),
        userId: user.userId,
        workspaceId: getWorkspaceId(c),
        ...scope,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json({ preview });
    } catch (error) {
      return handleError(c, error);
    }
  });

  app.get(
    "/api/v1/share-management/resources/:direction/:kind/:contentId/:resourceId",
    async (c) => {
      const user = requireUserContext(c);
      if (user instanceof Response) return user;
      const direction = c.req.param("direction");
      const kind = parseKind(c.req.param("kind"));
      if ((direction !== "outgoing" && direction !== "incoming") || !kind) {
        return badRequest(c, "Invalid share direction or content kind.");
      }
      const scope = parseRecordScope(c);
      if (scope === null) return badRequest(c, "Invalid share method.");
      try {
        const resource = await resolveShareManagementResource(c, {
          direction,
          kind,
          contentId: c.req.param("contentId"),
          resourceId: c.req.param("resourceId"),
          userId: user.userId,
          workspaceId: getWorkspaceId(c),
          ...scope,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json({
          resource: {
            id: resource.id,
            filename: resource.filename || resource.id,
            mimeType: resource.mime_type,
            byteSize: resource.byte_size,
            kind: resource.kind,
          },
        });
      } catch (error) {
        return handleError(c, error);
      }
    },
  );

  app.get(
    "/api/v1/share-management/resource-bytes/:direction/:kind/:contentId/:resourceId",
    async (c) => {
      const user = requireUserContext(c);
      if (user instanceof Response) return user;
      const direction = c.req.param("direction");
      const kind = parseKind(c.req.param("kind"));
      if ((direction !== "outgoing" && direction !== "incoming") || !kind) {
        return badRequest(c, "Invalid share direction or content kind.");
      }
      const scope = parseRecordScope(c);
      if (scope === null) return badRequest(c, "Invalid share method.");
      try {
        const resource = await resolveShareManagementResource(c, {
          direction,
          kind,
          contentId: c.req.param("contentId"),
          resourceId: c.req.param("resourceId"),
          userId: user.userId,
          workspaceId: getWorkspaceId(c),
          ...scope,
        });
        if (c.req.query("download") === "1") {
          await assertShareManagementDownload(c, {
            direction,
            kind,
            contentId: c.req.param("contentId"),
            userId: user.userId,
            workspaceId: getWorkspaceId(c),
            ...scope,
          });
        }
        const byteRange = parseByteRange(c.req.header("Range"), resource.byte_size);
        if (byteRange.kind === "invalid") return rangeNotSatisfiable(resource.byte_size);
        const source = await resolveObjectStorage(c.env, resource.storage_config_id);
        const object = await source.store.get(
          resource.object_key,
          byteRange.kind === "range" ? { range: byteRange.range } : undefined,
        );
        if (!object) {
          return apiError(c, "shared_resource_missing", "A shared file is missing from storage.", 409);
        }
        return createResourceBlobResponse(resource, object, byteRange, {
          extraHeaders: c.req.query("download") === "1"
            ? { "Content-Disposition": contentDispositionAttachment(resource.filename || resource.id) }
            : undefined,
        });
      } catch (error) {
        return handleError(c, error);
      }
    },
  );

  app.post(
    "/api/v1/share-management/transfers",
    zValidator("json", ShareManagementTransferSchema),
    async (c) => {
      const user = requireUserContext(c);
      if (user instanceof Response) return user;
      try {
        const result = await transferShareManagementRecords(c, {
          ...c.req.valid("json"),
          userId: user.userId,
          workspaceId: getWorkspaceId(c),
          actor: getAuditActor(c),
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        return handleError(c, error);
      }
    },
  );

  app.post(
    "/api/v1/share-management/outgoing/batch-cancel",
    zValidator("json", ShareManagementBatchCancelSchema),
    async (c) => {
      const user = requireUserContext(c);
      if (user instanceof Response) return user;
      try {
        const result = await cancelOutgoingShares(c, {
          items: c.req.valid("json").items,
          userId: user.userId,
          workspaceId: getWorkspaceId(c),
          actor: getAuditActor(c),
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        return handleError(c, error);
      }
    },
  );

  app.delete("/api/v1/share-management/outgoing/:kind/:contentId", async (c) => {
    const user = requireUserContext(c);
    if (user instanceof Response) return user;
    const kind = parseKind(c.req.param("kind"));
    const method = c.req.query("method");
    if (!kind || (method !== "public" && method !== "internal")) {
      return badRequest(c, "Invalid share kind or method.");
    }
    try {
      const cancelled = await cancelOutgoingShare(c, {
        method: method as ShareManagementMethod,
        kind,
        contentId: c.req.param("contentId"),
        userId: user.userId,
        workspaceId: getWorkspaceId(c),
        actor: getAuditActor(c),
      });
      if (!cancelled) return notFound(c, "Share not found");
      c.header("Cache-Control", "private, no-store");
      return c.json({ ok: true as const });
    } catch (error) {
      return handleError(c, error);
    }
  });

  app.patch(
    "/api/v1/share-management/outgoing/internal/:kind/:contentId",
    zValidator("json", InternalShareUpdateSchema),
    async (c) => {
      const user = requireUserContext(c);
      if (user instanceof Response) return user;
      const kind = parseKind(c.req.param("kind"));
      if (!kind) return badRequest(c, "Invalid content kind.");
      try {
        const share = await updateOutgoingInternalShare(c, {
          kind,
          contentId: c.req.param("contentId"),
          userId: user.userId,
          workspaceId: getWorkspaceId(c),
          update: c.req.valid("json"),
          actor: getAuditActor(c),
        });
        if (!share) return notFound(c, "Internal share not found");
        c.header("Cache-Control", "private, no-store");
        return c.json({ share });
      } catch (error) {
        return handleError(c, error);
      }
    },
  );

  app.delete("/api/v1/share-management/incoming/:kind/:shareId", async (c) => {
    const user = requireUserContext(c);
    if (user instanceof Response) return user;
    const kind = parseKind(c.req.param("kind"));
    if (!kind) return badRequest(c, "Invalid content kind.");
    const deleted = await deleteIncomingShareRecord(c.env.storage.db, {
      kind,
      shareId: c.req.param("shareId"),
      userId: user.userId,
    });
    if (!deleted) return notFound(c, "Received share not found");
    c.header("Cache-Control", "private, no-store");
    return c.json({ ok: true });
  });
};
