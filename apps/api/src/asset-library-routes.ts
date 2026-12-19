import {
  AssetCategory,
  EditableTextError,
  ResourceFolderCreateSchema,
  ResourceFolderUpdateSchema,
  ResourceMoveSchema,
  ResourceTextCreateSchema,
  ResourceUpdateSchema,
  resolveResourceUploadMimeType,
  type Resource,
} from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import type { AppContext, AppEnv, AuditActor } from "./api-context";
import { AppError } from "./app-error";
import {
  createResourceFolder,
  createTextResource,
  deleteResourceFolder,
  deleteResourceEntry,
  getResourceFolderBreadcrumb,
  listAssetLibrary,
  listFolderSearchHits,
  listResourceFolderItems,
  listResourceFolderTree,
  moveAssetEntries,
  readEditableResourceContent,
  renameResource,
  renameResourceFolder,
  saveEditableResourceContent,
} from "./asset-library-service";
import { apiError, badRequest } from "./http-errors";
import { getAuditActor, getWorkspaceId, requireScopes } from "./request-auth";
import {
  SUPPORTED_IMAGE_MIME_TYPES,
} from "./resource-service";
import { initiateResourceUpload } from "./resource-upload-service";
import {
  assertResourceFolderAccess,
  resolveRequestResourceAccess,
} from "./token-resource-access";

const MAX_SINGLE_REQUEST_UPLOAD_BYTES = 100 * 1024 * 1024;

type AssetLibraryRouteDependencies = {
  clampNumber: (value: number, min: number, max: number) => number;
  createAttachmentResource: (context: AppContext, input: {
    workspaceId: string;
    folderId: string;
    resourceId?: string;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    actor: AuditActor;
  }) => Promise<Resource>;
  createImageResource: (context: AppContext, input: {
    workspaceId: string;
    folderId: string;
    resourceId?: string;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    actor: AuditActor;
    source: "upload" | "mcp";
  }) => Promise<Resource>;
  initiateResourceUpload: typeof initiateResourceUpload;
};
const getAssetCategory = (value: string | undefined): AssetCategory | null => {
  if (value === "image" || value === "document" || value === "other") return value;
  return null;
};

const appErrorResponse = (context: AppContext, error: unknown) => {
  if (error instanceof AppError) {
    return apiError(context, error.code, error.message, error.status, error.details);
  }
  if (error instanceof EditableTextError) return apiError(context, error.code, error.message, error.status);
  throw error;
};

export const registerAssetLibraryRoutes = (
  app: Hono<AppEnv>,
  dependencies: AssetLibraryRouteDependencies,
) => {
  app.get("/api/v1/assets", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;
    const limit = dependencies.clampNumber(Number(context.req.query("limit") ?? 100), 1, 200);
    const category = getAssetCategory(context.req.query("category"));
    if (context.req.query("category") && !category) {
      return badRequest(context, "category must be image, document, or other.");
    }
    const result = await listAssetLibrary(
      context.env.storage.db,
      getWorkspaceId(context),
      await resolveRequestResourceAccess(context),
      {
        folderId: context.req.query("folderId") ?? null,
        category,
        query: context.req.query("query") ?? null,
        cursor: context.req.query("cursor") ?? null,
        limit,
      },
    );
    return context.json(result);
  });

  app.get("/api/v1/assets/tree", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;
    const access = await resolveRequestResourceAccess(context);
    const folders = await listResourceFolderTree(context.env.storage.db, getWorkspaceId(context), access);
    return context.json({ folders });
  });

  app.get("/api/v1/assets/folders/:id/items", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;
    const limit = dependencies.clampNumber(Number(context.req.query("limit") ?? 100), 1, 200);
    const category = getAssetCategory(context.req.query("category"));
    if (context.req.query("category") && !category) {
      return badRequest(context, "category must be image, document, or other.");
    }
    try {
      const result = await listResourceFolderItems(
        context.env.storage.db,
        getWorkspaceId(context),
        context.req.param("id"),
        await resolveRequestResourceAccess(context),
        {
          category,
          query: context.req.query("query") ?? null,
          cursor: context.req.query("cursor") ?? null,
          limit,
        },
      );
      return context.json(result);
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.get("/api/v1/assets/folders/:id/search-hits", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;
    const limit = dependencies.clampNumber(Number(context.req.query("limit") ?? 50), 1, 100);
    try {
      const hits = await listFolderSearchHits(
        context.env.storage.db,
        getWorkspaceId(context),
        context.req.param("id"),
        await resolveRequestResourceAccess(context),
        {
          query: context.req.query("query") ?? null,
          limit,
        },
      );
      return context.json({ hits });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.get("/api/v1/assets/folders/:id/breadcrumb", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;
    try {
      const folderAccess = await resolveRequestResourceAccess(context);
      const folderId = context.req.param("id");
      if (!folderAccess.browseFolderIds.includes(folderId) && folderAccess.restricted) {
        assertResourceFolderAccess(folderAccess, "read", folderId, "read this folder path");
      }
      const breadcrumb = await getResourceFolderBreadcrumb(
        context.env.storage.db,
        getWorkspaceId(context),
        folderId,
      );
      if (breadcrumb.length === 0) return apiError(context, "resource_folder_not_found", "Attachment folder not found.", 404);
      return context.json({ breadcrumb });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.post(
    "/api/v1/assets/folders",
    zValidator("json", ResourceFolderCreateSchema),
    async (context) => {
      const denied = requireScopes(context, "write:resources");
      if (denied) return denied;
      try {
        const folder = await createResourceFolder(context, context.req.valid("json"));
        return context.json({ folder }, 201);
      } catch (error) {
        return appErrorResponse(context, error);
      }
    },
  );

  app.patch(
    "/api/v1/assets/folders/:id",
    zValidator("json", ResourceFolderUpdateSchema),
    async (context) => {
      const denied = requireScopes(context, "write:resources");
      if (denied) return denied;
      try {
        const folder = await renameResourceFolder(context, context.req.param("id"), context.req.valid("json").name);
        return context.json({ folder });
      } catch (error) {
        return appErrorResponse(context, error);
      }
    },
  );

  app.delete("/api/v1/assets/folders/:id", async (context) => {
    const denied = requireScopes(context, "write:resources");
    if (denied) return denied;
    try {
      await deleteResourceFolder(context, context.req.param("id"));
      return context.json({ ok: true });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.post("/api/v1/assets/folders/:id/files", async (context) => {
    const denied = requireScopes(context, "write:resources");
    if (denied) return denied;
    const declared = Number(context.req.header("Content-Length"));
    if (Number.isFinite(declared) && declared > MAX_SINGLE_REQUEST_UPLOAD_BYTES + 1024 * 1024) {
      return apiError(context, "multipart_upload_required", "Files larger than 100 MiB must use the resumable upload API.", 413);
    }
    const form = await context.req.raw.formData();
    const file = form.get("file");
    const formResourceId = form.get("resourceId");
    if (formResourceId !== null && typeof formResourceId !== "string") {
      return badRequest(context, "resourceId must be a string.");
    }
    const resourceId = typeof formResourceId === "string" ? formResourceId.trim() || undefined : undefined;
    if (!(file instanceof File)) return badRequest(context, "Expected multipart form field named file.");
    if (file.size > MAX_SINGLE_REQUEST_UPLOAD_BYTES) {
      return apiError(context, "multipart_upload_required", "Files larger than 100 MiB must use the resumable upload API.", 413);
    }
    const workspaceId = getWorkspaceId(context);
    const folderId = context.req.param("id");
    try {
      assertResourceFolderAccess(
        await resolveRequestResourceAccess(context),
        "write",
        folderId,
        "upload a file here",
      );
      const bytes = new Uint8Array(await file.arrayBuffer());
      const input = {
        workspaceId,
        folderId,
        ...(resourceId ? { resourceId } : {}),
        filename: file.name,
        mimeType: resolveResourceUploadMimeType(file.name, file.type, bytes),
        bytes,
        actor: getAuditActor(context),
      };
      const resource = SUPPORTED_IMAGE_MIME_TYPES.has(input.mimeType)
        ? await dependencies.createImageResource(context, { ...input, source: "upload" })
        : await dependencies.createAttachmentResource(context, input);
      return context.json({ resource }, 201);
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.post("/api/v1/assets/folders/:id/uploads", async (context) => {
    const denied = requireScopes(context, "write:resources");
    if (denied) return denied;
    const payload = await context.req.json().catch(() => null) as Record<string, unknown> | null;
    const filename = typeof payload?.filename === "string" ? payload.filename : "";
    const mimeType = typeof payload?.mimeType === "string" && payload.mimeType.trim()
      ? payload.mimeType.trim()
      : "application/octet-stream";
    const byteSize = Number(payload?.byteSize);
    if (payload?.resourceId !== undefined && payload.resourceId !== null && typeof payload.resourceId !== "string") {
      return badRequest(context, "resourceId must be a string.");
    }
    const resourceId = typeof payload?.resourceId === "string"
      ? payload.resourceId.trim() || undefined
      : undefined;
    if (!filename.trim() || !Number.isSafeInteger(byteSize) || byteSize <= 0) {
      return badRequest(context, "filename and a positive integer byteSize are required.");
    }
    const folderId = context.req.param("id");
    try {
      assertResourceFolderAccess(
        await resolveRequestResourceAccess(context),
        "write",
        folderId,
        "upload a file here",
      );
      const upload = await dependencies.initiateResourceUpload(context, {
        folderId,
        ...(resourceId ? { resourceId } : {}),
        filename,
        mimeType,
        byteSize,
      });
      return context.json({ upload }, 201);
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.post(
    "/api/v1/assets/folders/:id/text",
    zValidator("json", ResourceTextCreateSchema),
    async (context) => {
      const denied = requireScopes(context, "write:resources");
      if (denied) return denied;
      const input = context.req.valid("json");
      try {
        const resource = await createTextResource(context, {
          folderId: input.folderId,
          filename: input.filename,
          bytes: new TextEncoder().encode(input.content),
        });
        return context.json({ resource }, 201);
      } catch (error) {
        return appErrorResponse(context, error);
      }
    },
  );

  app.post(
    "/api/v1/assets/move",
    zValidator("json", ResourceMoveSchema),
    async (context) => {
      const denied = requireScopes(context, "write:resources");
      if (denied) return denied;
      try {
        await moveAssetEntries(context, context.req.valid("json"));
        return context.json({ ok: true });
      } catch (error) {
        return appErrorResponse(context, error);
      }
    },
  );

  app.patch(
    "/api/v1/assets/files/:id",
    zValidator("json", ResourceUpdateSchema),
    async (context) => {
      const denied = requireScopes(context, "write:resources");
      if (denied) return denied;
      try {
        const resource = await renameResource(context, context.req.param("id"), context.req.valid("json").filename);
        return context.json({ resource });
      } catch (error) {
        return appErrorResponse(context, error);
      }
    },
  );

  app.delete("/api/v1/assets/files/:id", async (context) => {
    const denied = requireScopes(context, "write:resources");
    if (denied) return denied;
    try {
      await deleteResourceEntry(context, context.req.param("id"));
      return context.json({ ok: true });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.get("/api/v1/assets/files/:id/content", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;
    try {
      const content = await readEditableResourceContent(context, context.req.param("id"));
      context.header("Cache-Control", "no-store");
      context.header("ETag", `"${content.etag}"`);
      return context.json(content);
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.put("/api/v1/assets/files/:id/content", async (context) => {
    const denied = requireScopes(context, "write:resources");
    if (denied) return denied;
    const ifMatch = context.req.header("If-Match")?.trim().replace(/^W\//, "").replace(/^"|"$/g, "") ?? "";
    if (!ifMatch) return apiError(context, "precondition_required", "If-Match is required.", 428);
    const declared = Number(context.req.header("Content-Length"));
    if (Number.isFinite(declared) && declared > 20 * 1024 * 1024) {
      return apiError(context, "resource_too_large_to_edit", "Text editing is limited to 20 MiB.", 413);
    }
    try {
      const bytes = new Uint8Array(await context.req.arrayBuffer());
      if (bytes.byteLength > 20 * 1024 * 1024) {
        return apiError(context, "resource_too_large_to_edit", "Text editing is limited to 20 MiB.", 413);
      }
      const resource = await saveEditableResourceContent(context, context.req.param("id"), ifMatch, bytes);
      context.header("ETag", `"${resource.sha256}"`);
      return context.json({ resource, etag: resource.sha256 });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });
};
