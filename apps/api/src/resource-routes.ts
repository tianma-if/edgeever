import { resolveResourceUploadMimeType, ResourceUpdateSchema, type MemoDetail, type Resource } from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Context, Hono } from "hono";
import type { AppContext, AppEnv, AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { getSharedWithMeAssetResourceRow } from "./asset-internal-share-service";
import { parseByteRange, rangeNotSatisfiable } from "./byte-range";
import { apiError, badRequest, notFound } from "./http-errors";
import { resolveObjectStorage } from "./object-storage";
import { getSharedWithMeResourceRow } from "./internal-share-service";
import { getPendingResourceBlobRow } from "./pending-resource-service";
import {
  SUPPORTED_IMAGE_MIME_TYPES,
  createResourceBlobResponse,
  getRequestedResourceFilename,
  mapResource,
  type ResourceRow,
} from "./resource-service";
import {
  getResourceUploadStatus as getResourceUploadStatusService,
  type initiateResourceUpload as initiateResourceUploadService,
} from "./resource-upload-service";
import { getAuditActor, getWorkspaceId, requireAnyScopes, requireScopes } from "./request-auth";
import {
  assertResourceFolderAccess,
  resolveRequestResourceAccess,
} from "./token-resource-access";
import {
  deleteResourceEntry,
  listAssetLibrary,
  renameResource as renameResourceEntry,
} from "./asset-library-service";
import {
  assertNotebookAccess,
  resolveRequestNotebookAccess,
  type NotebookAccess,
} from "./token-notebook-access";
import type { DatabaseAdapter } from "./storage-contract";

type ResourceRouteDependencies = {
  clampNumber: (value: number, min: number, max: number) => number;
  createAttachmentResource: (context: AppContext, input: {
    memoId: string;
    resourceId?: string;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    actor: AuditActor;
  }) => Promise<Resource>;
  createImageResource: (context: AppContext, input: {
    memoId: string;
    resourceId?: string;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    actor: AuditActor;
    source: "upload" | "mcp";
  }) => Promise<Resource>;
  getMemoDetail: (
    database: DatabaseAdapter,
    workspaceId: string,
    memoId: string,
  ) => Promise<MemoDetail | null>;
  getResourceRow: (
    database: DatabaseAdapter,
    workspaceId: string,
    resourceId: string,
    includeDeleted?: boolean,
  ) => Promise<ResourceRow | null>;
  initiateResourceUpload: typeof initiateResourceUploadService;
  getResourceUploadStatus?: typeof getResourceUploadStatusService;
  uploadResourcePart: (
    context: AppContext,
    uploadId: string,
    partNumber: number,
    body: ReadableStream<Uint8Array>,
    byteSize: number,
  ) => Promise<{ partNumber: number; byteSize: number }>;
  completeResourceUpload: (
    context: AppContext,
    uploadId: string,
    actor: AuditActor,
  ) => Promise<Resource>;
  abortResourceUpload: (context: AppContext, uploadId: string) => Promise<void>;
  replaceResourceContent: (context: AppContext, input: {
    resourceId: string;
    expectedContentHash: string;
    filename: string;
    preserveFilename?: boolean;
    mimeType: string;
    bytes: Uint8Array;
    actor: AuditActor;
  }) => Promise<Resource>;
};

const MAX_LEGACY_RESOURCE_UPLOAD_BYTES = 100 * 1024 * 1024;

const appErrorResponse = (context: AppContext, error: unknown) => {
  if (error instanceof AppError) {
    return apiError(context, error.code, error.message, error.status, error.details);
  }
  throw error;
};

export const registerResourceRoutes = (
  app: Hono<AppEnv>,
  dependencies: ResourceRouteDependencies,
) => {
  // Resolves the memo guard for resource endpoints: the owning memo's
  // notebook must be accessible with the requested mode.
  const assertResourceMemoAccess = async (
    context: AppContext,
    memoId: string,
    kind: "read" | "write",
    notebookAccess: NotebookAccess,
    action: string,
  ) => {
    if (!notebookAccess.restricted) return;
    const memo = await context.env.storage.db.prepare(
      `SELECT notebook_id FROM memos WHERE id = ? AND workspace_id = ?`,
    ).bind(memoId, getWorkspaceId(context)).first<{ notebook_id: string }>();
    if (memo) assertNotebookAccess(notebookAccess, kind, memo.notebook_id, action);
  };

  const assertResourceRowAccess = async (
    context: AppContext,
    resourceId: string,
    kind: "read" | "write",
    notebookAccess: NotebookAccess,
    action: string,
    includeDeleted = false,
  ) => {
    const resource = await dependencies.getResourceRow(
      context.env.storage.db,
      getWorkspaceId(context),
      resourceId,
      includeDeleted,
    );
    if (resource) {
      assertResourceFolderAccess(
        await resolveRequestResourceAccess(context),
        kind,
        resource.folder_id,
        action,
      );
      if (resource.memo_id) {
        await assertResourceMemoAccess(context, resource.memo_id, kind, notebookAccess, action);
      }
    }
  };

  const assertUploadMemoAccess = async (
    context: AppContext,
    uploadId: string,
    notebookAccess: NotebookAccess,
    action: string,
  ) => {
    const resourceAccess = await resolveRequestResourceAccess(context);
    if (!notebookAccess.restricted && !resourceAccess.restricted) return;
    const upload = await context.env.storage.db.prepare(
      `SELECT memo_id, folder_id FROM resource_uploads WHERE id = ? AND workspace_id = ?`,
    ).bind(uploadId, getWorkspaceId(context)).first<{ memo_id: string | null; folder_id: string }>();
    if (upload) {
      assertResourceFolderAccess(
        resourceAccess,
        "write",
        upload.folder_id,
        action,
      );
      if (upload.memo_id && notebookAccess.restricted) {
        await assertResourceMemoAccess(context, upload.memo_id, "write", notebookAccess, action);
      }
    }
  };

  app.get("/api/v1/resources", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;

    const limit = dependencies.clampNumber(Number(context.req.query("limit") ?? 100), 1, 200);
    const category = context.req.query("category");
    if (category && !["image", "document", "other"].includes(category)) {
      return badRequest(context, "category must be image, document, or other.");
    }
    return context.json(await listAssetLibrary(
      context.env.storage.db,
      getWorkspaceId(context),
      await resolveRequestResourceAccess(context),
      {
        folderId: context.req.query("folderId") ?? null,
        category: category as "image" | "document" | "other" | null,
        query: context.req.query("query") ?? null,
        cursor: context.req.query("cursor") ?? null,
        limit,
      },
    ));
  });

  app.post("/api/v1/memos/:id/resources", async (context) => {
    const denied = requireAnyScopes(context, ["write:memos"], ["write:resources"]);
    if (denied) return denied;

    const declaredRequestBytes = Number(context.req.header("Content-Length"));
    if (
      Number.isFinite(declaredRequestBytes)
      && declaredRequestBytes > MAX_LEGACY_RESOURCE_UPLOAD_BYTES + 1024 * 1024
    ) {
      return apiError(
        context,
        "multipart_upload_required",
        "Files larger than 100 MiB must use the resumable multipart upload API.",
        413,
      );
    }

    const memoId = context.req.param("id");
    const memo = await dependencies.getMemoDetail(
      context.env.storage.db,
      getWorkspaceId(context),
      memoId,
    );
    if (!memo) return notFound(context, "Memo not found");
    try {
      await assertResourceMemoAccess(
        context,
        memoId,
        "write",
        await resolveRequestNotebookAccess(context),
        "upload a resource to this memo",
      );
    } catch (error) {
      return appErrorResponse(context, error);
    }

    const form = await context.req.raw.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return badRequest(context, "Expected multipart form field named file.");
    }
    if (file.size > MAX_LEGACY_RESOURCE_UPLOAD_BYTES) {
      return apiError(
        context,
        "multipart_upload_required",
        "Files larger than 100 MiB must use the resumable multipart upload API.",
        413,
      );
    }

    const formResourceId = form.get("resourceId");
    if (formResourceId !== null && typeof formResourceId !== "string") {
      return badRequest(context, "resourceId must be a string.");
    }
    const resourceId = typeof formResourceId === "string" ? formResourceId.trim() || undefined : undefined;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const input = {
      memoId,
      ...(resourceId ? { resourceId } : {}),
      filename: file.name,
      mimeType: resolveResourceUploadMimeType(file.name, file.type, bytes),
      bytes,
      actor: getAuditActor(context),
    };
    let resource: Resource;
    try {
      resource = SUPPORTED_IMAGE_MIME_TYPES.has(input.mimeType)
        ? await dependencies.createImageResource(context, { ...input, source: "upload" })
        : await dependencies.createAttachmentResource(context, input);
    } catch (error) {
      return appErrorResponse(context, error);
    }

    return context.json({ resource }, 201);
  });

  app.post("/api/v1/memos/:id/resource-uploads", async (context) => {
    const denied = requireAnyScopes(context, ["write:memos"], ["write:resources"]);
    if (denied) return denied;

    const memoId = context.req.param("id");
    const memo = await dependencies.getMemoDetail(
      context.env.storage.db,
      getWorkspaceId(context),
      memoId,
    );
    if (!memo) return notFound(context, "Memo not found");
    try {
      await assertResourceMemoAccess(
        context,
        memoId,
        "write",
        await resolveRequestNotebookAccess(context),
        "start a resource upload for this memo",
      );
    } catch (error) {
      return appErrorResponse(context, error);
    }

    const payload = await context.req.json().catch(() => null) as Record<string, unknown> | null;
    const filename = typeof payload?.filename === "string" ? payload.filename : "";
    const mimeType = typeof payload?.mimeType === "string" && payload.mimeType.trim()
      ? payload.mimeType.trim()
      : "application/octet-stream";
    const byteSize = Number(payload?.byteSize);
    if (!filename.trim() || !Number.isSafeInteger(byteSize) || byteSize <= 0) {
      return badRequest(context, "filename and a positive integer byteSize are required.");
    }
    if (payload?.resourceId !== undefined && payload.resourceId !== null && typeof payload.resourceId !== "string") {
      return badRequest(context, "resourceId must be a string.");
    }
    const resourceId = typeof payload?.resourceId === "string"
      ? payload.resourceId.trim() || undefined
      : undefined;


    try {
      const upload = await dependencies.initiateResourceUpload(context, {
        memoId,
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

  app.get("/api/v1/resource-uploads/:id", async (context) => {
    const denied = requireAnyScopes(context, ["write:memos"], ["write:resources"]);
    if (denied) return denied;
    try {
      await assertUploadMemoAccess(
        context,
        context.req.param("id"),
        await resolveRequestNotebookAccess(context),
        "inspect a resource upload for this memo",
      );
      const readStatus = dependencies.getResourceUploadStatus ?? getResourceUploadStatusService;
      const upload = await readStatus(context, context.req.param("id"));
      context.header("Cache-Control", "no-store");
      return context.json({ upload });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.put("/api/v1/resource-uploads/:id/parts/:partNumber", async (context) => {
    const denied = requireAnyScopes(context, ["write:memos"], ["write:resources"]);
    if (denied) return denied;

    try {
      await assertUploadMemoAccess(
        context,
        context.req.param("id"),
        await resolveRequestNotebookAccess(context),
        "upload a resource part for this memo",
      );
    } catch (error) {
      return appErrorResponse(context, error);
    }

    const body = context.req.raw.body;
    const byteSize = Number(context.req.header("Content-Length"));
    if (!body || !Number.isSafeInteger(byteSize) || byteSize <= 0) {
      return apiError(
        context,
        "invalid_upload_part",
        "Multipart upload parts require a positive Content-Length header.",
        411,
      );
    }
    try {
      const part = await dependencies.uploadResourcePart(
        context,
        context.req.param("id"),
        Number(context.req.param("partNumber")),
        body,
        byteSize,
      );
      return context.json({ part });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.post("/api/v1/resource-uploads/:id/complete", async (context) => {
    const denied = requireAnyScopes(context, ["write:memos"], ["write:resources"]);
    if (denied) return denied;
    try {
      await assertUploadMemoAccess(
        context,
        context.req.param("id"),
        await resolveRequestNotebookAccess(context),
        "complete a resource upload for this memo",
      );
      const resource = await dependencies.completeResourceUpload(
        context,
        context.req.param("id"),
        getAuditActor(context),
      );
      return context.json({ resource }, 201);
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.delete("/api/v1/resource-uploads/:id", async (context) => {
    const denied = requireAnyScopes(context, ["write:memos"], ["write:resources"]);
    if (denied) return denied;
    try {
      await assertUploadMemoAccess(
        context,
        context.req.param("id"),
        await resolveRequestNotebookAccess(context),
        "abort a resource upload for this memo",
      );
      await dependencies.abortResourceUpload(context, context.req.param("id"));
      return context.json({ ok: true });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  });

  app.get("/api/v1/resources/:id/upload-recovery", async (context) => {
    const denied = requireAnyScopes(context, ["read:resources"], ["write:resources"], ["write:memos"]);
    if (denied) return denied;
    const resourceId = context.req.param("id");
    const resource = await dependencies.getResourceRow(
      context.env.storage.db,
      getWorkspaceId(context),
      resourceId,
    );
    if (!resource) return apiError(context, "resource_not_found", "Resource not found", 404);
    try {
      assertResourceFolderAccess(
        await resolveRequestResourceAccess(context),
        "read",
        resource.folder_id,
        "recover this resource upload",
      );
      if (resource.memo_id) {
        await assertResourceMemoAccess(
          context,
          resource.memo_id,
          "read",
          await resolveRequestNotebookAccess(context),
          "recover this resource upload",
        );
      }
    } catch (error) {
      return appErrorResponse(context, error);
    }
    context.header("Cache-Control", "no-store");
    return context.json({
      resource: mapResource(resource),
      originalFilename: getRequestedResourceFilename(resource.metadata_json, resource.filename),
    });
  });

  app.get("/api/v1/resources/:id/metadata", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;
    const resourceId = context.req.param("id");
    const ownResource = await dependencies.getResourceRow(
      context.env.storage.db, getWorkspaceId(context), resourceId,
    ) ?? await getPendingResourceBlobRow(context.env.storage.db, getWorkspaceId(context), resourceId);
    const auth = context.get("auth");
    const resource = ownResource ?? (
      auth.kind === "user" && auth.actorId
        ? await getSharedWithMeAssetResourceRow(
          context.env.storage.db,
          auth.actorId,
          getWorkspaceId(context),
          resourceId,
        )
        : null
    );
    if (!resource) return apiError(context, "resource_not_found", "Resource not found", 404);
    // Only workspace-owned rows pass through token folder/notebook guards.
    // Internally shared rows were already narrowed to the authenticated user.
    try {
      if (ownResource) {
        if ("folder_id" in resource) {
          assertResourceFolderAccess(
            await resolveRequestResourceAccess(context),
            "read",
            resource.folder_id,
            "read this resource's metadata",
          );
        }
        if ("memo_id" in resource && resource.memo_id) {
          await assertResourceMemoAccess(
            context,
            resource.memo_id,
            "read",
            await resolveRequestNotebookAccess(context),
            "read this resource's metadata",
          );
        }
      }
    } catch (error) {
      return appErrorResponse(context, error);
    }
    context.header("Cache-Control", "no-store");
    return context.json({ byteSize: resource.byte_size, updatedAt: "updated_at" in resource ? resource.updated_at : null });
  });
  app.get("/api/v1/resources/:id/blob", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;

    const resourceId = context.req.param("id");
    const ownResource = await dependencies.getResourceRow(
      context.env.storage.db,
      getWorkspaceId(context),
      resourceId,
    ) ?? await getPendingResourceBlobRow(
      // An uploaded file not yet bound to a memo is readable by its workspace
      // at the same URL it keeps after binding.
      context.env.storage.db,
      getWorkspaceId(context),
      resourceId,
    );
    const auth = context.get("auth");
    const sharedResource = ownResource || auth.kind !== "user" || !auth.actorId
      ? null
      : (await getSharedWithMeResourceRow(
        context.env.storage.db,
        auth.actorId,
        getWorkspaceId(context),
        resourceId,
      )) ?? (await getSharedWithMeAssetResourceRow(
        context.env.storage.db,
        auth.actorId,
        getWorkspaceId(context),
        resourceId,
      ));
    const resource = ownResource ?? sharedResource;
    if (!resource) return notFound(context, "Resource not found");
    if (ownResource) {
      try {
        if ("memo_id" in ownResource) {
          await assertResourceRowAccess(
            context,
            resource.id,
            "read",
            await resolveRequestNotebookAccess(context),
            "read this resource",
          );
        } else {
          assertResourceFolderAccess(
            await resolveRequestResourceAccess(context),
            "read",
            ownResource.folder_id,
            "read this pending resource",
          );
        }
      } catch (error) {
        return appErrorResponse(context, error);
      }
    }

    const byteRange = parseByteRange(context.req.header("Range"), resource.byte_size);
    if (byteRange.kind === "invalid") return rangeNotSatisfiable(resource.byte_size);

    const source = await resolveObjectStorage(context.env, resource.storage_config_id);
    const object = await source.store.get(
      resource.object_key,
      byteRange.kind === "range" ? { range: byteRange.range } : undefined,
    );
    if (!object) return notFound(context, "Resource object not found");

    return createResourceBlobResponse(resource, object, byteRange, {
      defaultCacheControl: "private, max-age=3600",
    });
  });

  app.get("/api/v1/resources/writeback-capabilities", context => {
    const denied = requireScopes(context, "write:resources");
    if (denied) return denied;
    context.header("Cache-Control", "no-store");
    return context.json({ preserveFilename: true });
  });

  const replaceBlob = (preserveFilename = false) => async (context: Context<AppEnv, "/api/v1/resources/:id/blob" | "/api/v1/resources/:id/blob/writeback">) => {
    if (preserveFilename) context.header("X-EdgeEver-Writeback", "preserve-filename");
    const denied = requireScopes(context, "write:resources");
    if (denied) return denied;

    const declaredRequestBytes = Number(context.req.header("Content-Length"));
    if (
      Number.isFinite(declaredRequestBytes)
      && declaredRequestBytes > MAX_LEGACY_RESOURCE_UPLOAD_BYTES + 1024 * 1024
    ) {
      return apiError(context, "upload_too_large", "Resource replacements must be at most 100 MiB.", 413);
    }

    const form = await context.req.raw.formData();
    const file = form.get("file");
    const expectedContentHash = form.get("expectedContentHash");
    const declaredMimeType = form.get("mimeType");
    const declaredFilename = form.get("filename");
    if (!(file instanceof File) || typeof expectedContentHash !== "string" || !expectedContentHash.trim()) {
      return badRequest(context, "file and expectedContentHash are required.");
    }
    try {
      await assertResourceRowAccess(
        context,
        context.req.param("id"),
        "write",
        await resolveRequestNotebookAccess(context),
        "replace this resource",
      );
    } catch (error) {
      return appErrorResponse(context, error);
    }
    if (file.size > MAX_LEGACY_RESOURCE_UPLOAD_BYTES) {
      return apiError(context, "upload_too_large", "Resource replacements must be at most 100 MiB.", 413);
    }

    try {
      const resource = await dependencies.replaceResourceContent(context, {
        resourceId: context.req.param("id"),
        expectedContentHash,
        filename: typeof declaredFilename === "string" && declaredFilename.trim() ? declaredFilename : file.name,
        preserveFilename: preserveFilename || form.get("preserveFilename") === "true",
        mimeType: typeof declaredMimeType === "string" && declaredMimeType.trim()
          ? declaredMimeType
          : file.type || "application/octet-stream",
        bytes: new Uint8Array(await file.arrayBuffer()),
        actor: getAuditActor(context),
      });
      return context.json({ resource });
    } catch (error) {
      return appErrorResponse(context, error);
    }
  };
  app.put("/api/v1/resources/:id/blob", replaceBlob());
  app.put("/api/v1/resources/:id/blob/writeback", replaceBlob(true));

  app.patch(
    "/api/v1/resources/:id",
    zValidator("json", ResourceUpdateSchema),
    async (context) => {
      const denied = requireScopes(context, "write:resources");
      if (denied) return denied;

      const resourceId = context.req.param("id");
      const workspaceId = getWorkspaceId(context);
      const resource = await dependencies.getResourceRow(
        context.env.storage.db,
        workspaceId,
        resourceId,
      );
      if (!resource) return notFound(context, "Resource not found");
      try {
        await assertResourceRowAccess(
          context,
          resourceId,
          "write",
          await resolveRequestNotebookAccess(context),
          "rename this resource",
        );
      } catch (error) {
        return appErrorResponse(context, error);
      }

      try {
        const updated = await renameResourceEntry(
          context,
          resourceId,
          context.req.valid("json").filename,
        );
        return context.json({ resource: updated });
      } catch (error) {
        return appErrorResponse(context, error);
      }
    },
  );

  app.delete("/api/v1/resources/:id", async (context) => {
    const denied = requireScopes(context, "write:resources");
    if (denied) return denied;

    const resourceId = context.req.param("id");
    const resource = await dependencies.getResourceRow(
      context.env.storage.db,
      getWorkspaceId(context),
      resourceId,
      true,
    );
    if (!resource) return notFound(context, "Resource not found");
    try {
      await assertResourceRowAccess(
        context,
        resourceId,
        "write",
        await resolveRequestNotebookAccess(context),
        "delete this resource",
        true,
      );
    } catch (error) {
      return appErrorResponse(context, error);
    }

    try {
      await deleteResourceEntry(context, resourceId);
    } catch (error) {
      return appErrorResponse(context, error);
    }
    return context.json({ ok: true });
  });

  app.get("/api/v1/resources/:id/detail", async (context) => {
    const denied = requireScopes(context, "read:resources");
    if (denied) return denied;
    const resource = await dependencies.getResourceRow(
      context.env.storage.db,
      getWorkspaceId(context),
      context.req.param("id"),
    );
    if (!resource) return apiError(context, "resource_not_found", "Resource not found", 404);
    try {
      assertResourceFolderAccess(
        await resolveRequestResourceAccess(context),
        "read",
        resource.folder_id,
        "read this resource",
      );
      if (resource.memo_id) {
        await assertResourceMemoAccess(
          context,
          resource.memo_id,
          "read",
          await resolveRequestNotebookAccess(context),
          "read this resource",
        );
      }
    } catch (error) {
      return appErrorResponse(context, error);
    }
    context.header("Cache-Control", "no-store");
    return context.json({ resource: mapResource(resource) });
  });
};
