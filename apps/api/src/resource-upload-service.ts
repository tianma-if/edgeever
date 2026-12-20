import {
  resolveResourceUploadMimeType,
  classifyAssetCategory,
  JsonBackupResourceMetadataSchema,
  nextAvailableAssetName,
  resourceNameKey,
  validateAssetName,
  type JsonBackupResource,
  type Resource,
} from "@edgeever/shared";
import { auditStatement } from "./audit";
import type { AppContext, AuditActor } from "./api-context";
import { AppError, isAssetNameConflictError } from "./app-error";
import { createId, isoNow } from "./entity-utils";
import { resolveObjectStorage } from "./object-storage";
import {
  SUPPORTED_IMAGE_MIME_TYPES,
  deleteResourceObjectIfUnreferenced,
  getResourceRow,
  getResourceRowAnyWorkspace,
  inferImageExtension,
  mapResource,
  getWorkspaceRootFolderId,
  listUsedAssetNameKeys,
  MAX_ATTACHMENT_UPLOAD_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
  matchesResourceUploadIdentity,
  normalizeFilename,
  normalizeRequestedResourceId,
  validateRestoredResourceMimeType,
  validateAttachmentUpload,
  validateImageUpload,
  type ResourceRow,
} from "./resource-service";
import { getWorkspaceId } from "./request-auth";
import type { BlobUploadedPart } from "./storage-contract";
import { assertResourceFolderAccess, resolveResourceAccess } from "./token-resource-access";

export const RESOURCE_UPLOAD_PART_BYTES = 5 * 1024 * 1024;
export const RESOURCE_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

export type ResourceUploadRow = {
  id: string;
  workspace_id: string;
  memo_id: string | null;
  folder_id: string;
  resource_id: string;
  storage_config_id: string;
  bucket_name: string;
  object_key: string;
  provider_upload_id: string;
  kind: "image" | "attachment";
  mime_type: string;
  filename: string;
  byte_size: number;
  part_size: number;
  part_count: number;
  restore_metadata_json: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
};

type ResourceUploadPartRow = {
  part_number: number;
  etag: string;
  byte_size: number;
};

const uploadNotFound = () => new AppError("upload_not_found", "Resource upload was not found.", 404);

const assertActiveUpload = (upload: ResourceUploadRow | null): ResourceUploadRow => {
  if (!upload) throw uploadNotFound();
  if (Date.parse(upload.expires_at) <= Date.now()) {
    throw new AppError("upload_expired", "Resource upload has expired.", 410);
  }
  return upload;
};

const uploadHttpMetadata = (mimeType: string) => ({
  httpMetadata: {
    contentType: mimeType,
    cacheControl: "private, max-age=3600",
  },
});

const mapInitiatedResourceUpload = (upload: ResourceUploadRow) => ({
  id: upload.id,
  resourceId: upload.resource_id,
  folderId: upload.folder_id,
  partSize: upload.part_size,
  partCount: upload.part_count,
  byteSize: upload.byte_size,
  expiresAt: upload.expires_at,
});

const getResourceUploadByResourceId = (context: AppContext, resourceId: string) =>
  context.env.storage.db.prepare(
    `SELECT id, workspace_id, memo_id, folder_id, resource_id, storage_config_id, bucket_name, object_key,
            provider_upload_id, kind, mime_type, filename, byte_size, part_size, part_count, restore_metadata_json,
            created_at, updated_at, expires_at
     FROM resource_uploads WHERE resource_id = ? LIMIT 1`,
  ).bind(resourceId).first<ResourceUploadRow>();

const resourceUploadIdentity = (upload: ResourceUploadRow) => ({
  workspaceId: upload.workspace_id,
  folderId: upload.folder_id,
  memoId: upload.memo_id,
  kind: upload.kind as "image" | "attachment",
  mimeType: upload.mime_type,
  byteSize: upload.byte_size,
  filename: upload.filename,
});

const discardExpiredResourceUpload = async (context: AppContext, upload: ResourceUploadRow) => {
  try {
    const destination = await resolveObjectStorage(context.env, upload.storage_config_id);
    await destination.store.resumeMultipartUpload(upload.object_key, upload.provider_upload_id).abort();
  } catch {
    // Remove the application session even if the provider already expired it.
  }
  await context.env.storage.db.prepare(
    "DELETE FROM resource_uploads WHERE id = ? AND expires_at <= ?",
  ).bind(upload.id, isoNow()).run();
};
const discardCompletedResourceUpload = async (context: AppContext, upload: ResourceUploadRow) => {
  try {
    const destination = await resolveObjectStorage(context.env, upload.storage_config_id);
    await destination.store.resumeMultipartUpload(upload.object_key, upload.provider_upload_id).abort();
  } catch {
    // Removing the session is sufficient when the provider upload is already gone.
  }
  await context.env.storage.db
    .prepare("DELETE FROM resource_uploads WHERE id = ?")
    .bind(upload.id)
    .run()
    .catch(() => undefined);
};

const getCompletedResourceForUpload = async (
  context: AppContext,
  upload: ResourceUploadRow,
) => {
  const existing = await getResourceRowAnyWorkspace(context.env.storage.db, upload.resource_id);
  if (!existing) return null;
  if (existing.workspace_id !== upload.workspace_id) {
    throw new AppError("cross_workspace_id_conflict", "Resource id is already used by another workspace.", 409);
  }
  if (existing.is_deleted) {
    throw new AppError("resource_id_conflict", "This resource id belongs to a deleted resource.", 409);
  }
  if (!matchesResourceUploadIdentity(existing, resourceUploadIdentity(upload))) {
    throw new AppError("resource_id_conflict", "This resource id is already used by a different upload.", 409);
  }
  return mapResource(existing);
};

const cleanupExpiredResourceUploads = async (context: AppContext) => {
  const expired = await context.env.storage.db.prepare(
    `SELECT id, workspace_id, memo_id, folder_id, resource_id, storage_config_id, bucket_name, object_key,
            provider_upload_id, kind, mime_type, filename, byte_size, part_size, part_count, restore_metadata_json,
            created_at, updated_at, expires_at
     FROM resource_uploads
     WHERE workspace_id = ? AND expires_at <= ?
     ORDER BY expires_at ASC LIMIT 10`,
  ).bind(getWorkspaceId(context), isoNow()).all<ResourceUploadRow>();

  for (const upload of expired.results) {
    try {
      const destination = await resolveObjectStorage(context.env, upload.storage_config_id);
      await destination.store
        .resumeMultipartUpload(upload.object_key, upload.provider_upload_id)
        .abort();
    } catch {
      // Provider multipart uploads have their own expiry lifecycle. Remove the
      // inaccessible application session even if the provider already did so.
    }
    await context.env.storage.db.prepare("DELETE FROM resource_uploads WHERE id = ?").bind(upload.id).run();
  }
};

export const getResourceUpload = (
  context: AppContext,
  uploadId: string,
) => context.env.storage.db.prepare(
  `SELECT id, workspace_id, memo_id, folder_id, resource_id, storage_config_id, bucket_name, object_key,
          provider_upload_id, kind, mime_type, filename, byte_size, part_size, part_count, restore_metadata_json,
          created_at, updated_at, expires_at
   FROM resource_uploads WHERE id = ? AND workspace_id = ?`,
).bind(uploadId, getWorkspaceId(context)).first<ResourceUploadRow>();

export const getResourceUploadStatus = async (
  context: AppContext,
  uploadId: string,
) => {
  const upload = assertActiveUpload(await getResourceUpload(context, uploadId));
  const rows = await context.env.storage.db.prepare(
    `SELECT part_number, byte_size FROM resource_upload_parts
     WHERE upload_id = ? ORDER BY part_number ASC`,
  ).bind(upload.id).all<Pick<ResourceUploadPartRow, "part_number" | "byte_size">>();

  const uploadedPartNumbers = rows.results.map((part) => part.part_number);
  const uploadedBytes = rows.results.reduce((sum, part) => sum + part.byte_size, 0);
  return {
    id: upload.id,
    resourceId: upload.resource_id,
    memoId: upload.memo_id,
    folderId: upload.folder_id,
    partSize: upload.part_size,
    partCount: upload.part_count,
    byteSize: upload.byte_size,
    expiresAt: upload.expires_at,
    uploadedPartNumbers,
    uploadedBytes,
  };
};

export const initiateResourceUpload = async (
  context: AppContext,
  input: {
    memoId?: string | null;
    folderId?: string | null;
    resourceId?: string;
    filename: string;
    mimeType: string;
    byteSize: number;
  },
) => {
  await cleanupExpiredResourceUploads(context);
  const normalizedFilename = normalizeFilename(input.filename);
  const filenameError = normalizedFilename ? validateAssetName(normalizedFilename) : null;
  if (filenameError) throw new AppError("invalid_asset_name", filenameError, 400);
  input = { ...input, filename: normalizedFilename };
  input = { ...input, mimeType: resolveResourceUploadMimeType(input.filename, input.mimeType) };
  const kind: "image" | "attachment" = SUPPORTED_IMAGE_MIME_TYPES.has(input.mimeType)
    ? "image"
    : "attachment";
  if (kind === "image") validateImageUpload(input.mimeType, input.byteSize);
  else validateAttachmentUpload(input.byteSize);

  const uploadId = createId("upload");
  const requestedResourceId = normalizeRequestedResourceId(input.resourceId);
  const resourceId = requestedResourceId ?? createId("res");
  const workspaceId = getWorkspaceId(context);
  const folderId = input.folderId?.trim()
    || await getWorkspaceRootFolderId(context.env.storage.db, workspaceId);
  const folder = await context.env.storage.db.prepare(
    `SELECT id FROM resource_folders
     WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL LIMIT 1`,
  ).bind(folderId, workspaceId).first<{ id: string }>();
  if (!folder) throw new AppError("resource_folder_not_found", "Attachment folder not found.", 404);
  const auth = context.get("auth");
  assertResourceFolderAccess(
    await resolveResourceAccess(context.env.storage.db, workspaceId, auth.resourceAccess, auth.resourceAccessLevel),
    "write",
    folder.id,
    "start a resource upload",
  );
  const filename = input.filename || resourceId;
  const identity = {
    workspaceId,
    folderId: folder.id,
    memoId: input.memoId ?? null,
    kind,
    mimeType: input.mimeType,
    byteSize: input.byteSize,
    filename,
  };
  if (requestedResourceId) {
    const existingResource = await getResourceRowAnyWorkspace(context.env.storage.db, resourceId);
    if (existingResource) {
      if (existingResource.workspace_id !== workspaceId) {
        throw new AppError("cross_workspace_id_conflict", "Resource id is already used by another workspace.", 409);
      }
      if (existingResource.is_deleted) {
        throw new AppError("resource_id_conflict", "This resource id belongs to a deleted resource.", 409);
      }
      if (matchesResourceUploadIdentity(existingResource, identity)) {
        throw new AppError("resource_already_exists", "This resource upload has already completed.", 409);
      }
      throw new AppError("resource_id_conflict", "This resource id is already used by a different upload.", 409);
    }
    const existingUpload = await getResourceUploadByResourceId(context, resourceId);
    if (existingUpload) {
      if (existingUpload.workspace_id !== workspaceId) {
        throw new AppError("cross_workspace_id_conflict", "Resource id is already used by another workspace.", 409);
      }
      if (Date.parse(existingUpload.expires_at) <= Date.now()) {
        await discardExpiredResourceUpload(context, existingUpload);
      } else if (matchesResourceUploadIdentity(existingUpload, identity)) {
        return mapInitiatedResourceUpload(existingUpload);
      } else {
        throw new AppError("resource_id_conflict", "This resource id is already used by a different upload.", 409);
      }
    }
  }
  const extension = kind === "image" ? inferImageExtension(filename, input.mimeType) : "";
  const objectKey = input.memoId
    ? `workspaces/${workspaceId}/memos/${input.memoId}/${resourceId}${extension}`
    : `workspaces/${workspaceId}/library/${folder.id}/${resourceId}${extension}`;
  const destination = await resolveObjectStorage(context.env);
  const multipart = await destination.store.createMultipartUpload(
    objectKey,
    uploadHttpMetadata(input.mimeType),
  );
  const now = isoNow();
  const expiresAt = new Date(Date.now() + RESOURCE_UPLOAD_TTL_MS).toISOString();
  const partCount = Math.ceil(input.byteSize / RESOURCE_UPLOAD_PART_BYTES);

  try {
    await context.env.storage.db.prepare(
      `INSERT INTO resource_uploads (
        id, workspace_id, memo_id, folder_id, resource_id, storage_config_id, bucket_name, object_key,
        provider_upload_id, kind, mime_type, filename, byte_size, part_size, part_count, restore_metadata_json,
        created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      uploadId,
      workspaceId,
      input.memoId ?? null,
      folder.id,
      resourceId,
      destination.configId,
      destination.bucketName,
      objectKey,
      multipart.uploadId,
      kind,
      input.mimeType,
      filename,
      input.byteSize,
      RESOURCE_UPLOAD_PART_BYTES,
      partCount,
      null,
      now,
      now,
      expiresAt,
    ).run();
  } catch (error) {
    await multipart.abort().catch(() => undefined);
    if (!requestedResourceId) throw error;
    let racedResource: ResourceRow | null;
    try {
      racedResource = await getResourceRowAnyWorkspace(context.env.storage.db, resourceId);
    } catch {
      throw error;
    }
    if (racedResource) {
      if (racedResource.workspace_id !== workspaceId) {
        throw new AppError("cross_workspace_id_conflict", "Resource id is already used by another workspace.", 409);
      }
      if (racedResource.is_deleted) {
        throw new AppError("resource_id_conflict", "This resource id belongs to a deleted resource.", 409);
      }
      if (matchesResourceUploadIdentity(racedResource, identity)) {
        throw new AppError("resource_already_exists", "This resource upload has already completed.", 409);
      }
      throw new AppError("resource_id_conflict", "This resource id is already used by a different upload.", 409);
    }
    const racedUpload = await getResourceUploadByResourceId(context, resourceId);
    if (racedUpload) {
      if (racedUpload.workspace_id !== workspaceId) {
        throw new AppError("cross_workspace_id_conflict", "Resource id is already used by another workspace.", 409);
      }
      if (Date.parse(racedUpload.expires_at) > Date.now() && matchesResourceUploadIdentity(racedUpload, identity)) {
        return mapInitiatedResourceUpload(racedUpload);
      }
      throw new AppError("resource_id_conflict", "This resource id is already used by a different upload.", 409);
    }
    throw error;
  }

  return {
    id: uploadId,
    resourceId,
    folderId: folder.id,
    partSize: RESOURCE_UPLOAD_PART_BYTES,
    partCount,
    byteSize: input.byteSize,
    expiresAt,
  };
};

export const initiateResourceRestoreUpload = async (
  context: AppContext,
  input: unknown,
) => {
  await cleanupExpiredResourceUploads(context);
  const parsed = JsonBackupResourceMetadataSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("invalid_restore_resource", "Restore resource metadata is invalid.", 400);
  }
  const metadata = parsed.data as JsonBackupResource;
  const maxBytes = metadata.kind === "image" ? MAX_IMAGE_UPLOAD_BYTES : MAX_ATTACHMENT_UPLOAD_BYTES;
  if (!Number.isSafeInteger(metadata.byteSize) || metadata.byteSize <= 0 || metadata.byteSize > maxBytes) {
    throw new AppError("upload_too_large", "Backup resource size is invalid.", 413);
  }
  const mimeType = metadata.mimeType?.trim() || "application/octet-stream";
  validateRestoredResourceMimeType(metadata.kind, metadata.mimeType ?? mimeType, metadata.byteSize);

  const workspaceId = getWorkspaceId(context);
  const memo = metadata.memoId ? await context.env.storage.db.prepare(
    "SELECT id FROM memos WHERE id = ? AND workspace_id = ? AND is_deleted = 0 LIMIT 1",
  ).bind(metadata.memoId, workspaceId).first<{ id: string }>() : null;
  if (metadata.memoId && !memo) {
    throw new AppError("not_found", "Restore target memo not found.", 404);
  }
  const foreignResource = await context.env.storage.db.prepare(
    `SELECT id FROM resources WHERE id = ? AND workspace_id <> ? LIMIT 1`,
  ).bind(metadata.id, workspaceId).first<{ id: string }>();
  if (foreignResource) {
    throw new AppError(
      "cross_workspace_id_conflict",
      "Backup resource ID is already used by another user.",
      409,
    );
  }

  const uploadId = createId("upload");
  const requestedFolder = metadata.folderId
    ? await context.env.storage.db.prepare(
      `SELECT id FROM resource_folders
       WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL LIMIT 1`,
    ).bind(metadata.folderId, workspaceId).first<{ id: string }>()
    : null;
  if (metadata.memoId === null && !requestedFolder) {
    throw new AppError("resource_folder_not_found", "Restore target attachment folder not found.", 404);
  }
  const folderId = requestedFolder?.id ?? await getWorkspaceRootFolderId(context.env.storage.db, workspaceId);
  const filename = normalizeFilename(metadata.filename || "") || `${metadata.kind}-${metadata.id}`;
  const objectKey = `workspaces/${workspaceId}/restores/${metadata.memoId ?? "library"}/${metadata.id}/${Date.now()}-${filename}`;
  const destination = await resolveObjectStorage(context.env);
  const multipart = await destination.store.createMultipartUpload(
    objectKey,
    uploadHttpMetadata(mimeType),
  );
  const now = isoNow();
  const expiresAt = new Date(Date.now() + RESOURCE_UPLOAD_TTL_MS).toISOString();
  const partCount = Math.ceil(metadata.byteSize / RESOURCE_UPLOAD_PART_BYTES);

  try {
    await context.env.storage.db.prepare(
      `INSERT INTO resource_uploads (
        id, workspace_id, memo_id, folder_id, resource_id, storage_config_id, bucket_name, object_key,
        provider_upload_id, kind, mime_type, filename, byte_size, part_size, part_count, restore_metadata_json,
        created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      uploadId,
      workspaceId,
      metadata.memoId,
      folderId,
      metadata.id,
      destination.configId,
      destination.bucketName,
      objectKey,
      multipart.uploadId,
      metadata.kind,
      mimeType,
      filename,
      metadata.byteSize,
      RESOURCE_UPLOAD_PART_BYTES,
      partCount,
      JSON.stringify(metadata),
      now,
      now,
      expiresAt,
    ).run();
  } catch (error) {
    await multipart.abort().catch(() => undefined);
    throw error;
  }

  return {
    id: uploadId,
    resourceId: metadata.id,
    partSize: RESOURCE_UPLOAD_PART_BYTES,
    partCount,
    byteSize: metadata.byteSize,
    expiresAt,
  };
};

export const uploadResourcePart = async (
  context: AppContext,
  uploadId: string,
  partNumber: number,
  body: ReadableStream<Uint8Array>,
  byteSize: number,
) => {
  const upload = assertActiveUpload(await getResourceUpload(context, uploadId));
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > upload.part_count) {
    throw new AppError("invalid_upload_part", "Resource upload part number is invalid.", 400);
  }
  const expectedBytes = partNumber === upload.part_count
    ? upload.byte_size - upload.part_size * (upload.part_count - 1)
    : upload.part_size;
  if (byteSize !== expectedBytes) {
    throw new AppError(
      "invalid_upload_part",
      `Resource upload part ${partNumber} must contain exactly ${expectedBytes} bytes.`,
      400,
    );
  }

  const destination = await resolveObjectStorage(context.env, upload.storage_config_id);
  const multipart = destination.store.resumeMultipartUpload(upload.object_key, upload.provider_upload_id);
  const part = await multipart.uploadPart(partNumber, body);
  const now = isoNow();
  await context.env.storage.db.batch([
    context.env.storage.db.prepare(
      `INSERT INTO resource_upload_parts (upload_id, part_number, etag, byte_size, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(upload_id, part_number) DO UPDATE SET
         etag = excluded.etag, byte_size = excluded.byte_size, created_at = excluded.created_at`,
    ).bind(upload.id, part.partNumber, part.etag, byteSize, now),
    context.env.storage.db.prepare(
      "UPDATE resource_uploads SET updated_at = ? WHERE id = ?",
    ).bind(now, upload.id),
  ]);
  return { partNumber: part.partNumber, byteSize };
};

const parseRestoredResourceMetadata = (upload: ResourceUploadRow): JsonBackupResource => {
  let metadataInput: unknown;
  try {
    metadataInput = JSON.parse(upload.restore_metadata_json ?? "null");
  } catch {
    throw new AppError("invalid_restore_resource", "Restore resource metadata is invalid.", 400);
  }
  const parsed = JsonBackupResourceMetadataSchema.safeParse(metadataInput);
  if (!parsed.success || parsed.data.id !== upload.resource_id || parsed.data.memoId !== upload.memo_id) {
    throw new AppError("invalid_restore_resource", "Restore resource metadata is invalid.", 400);
  }
  const metadata = parsed.data as JsonBackupResource;
  validateRestoredResourceMimeType(
    metadata.kind, metadata.mimeType ?? upload.mime_type, upload.byte_size,
  );
  return metadata;
};

const completeRestoredResourceUpload = async (
  context: AppContext,
  upload: ResourceUploadRow,
  actor: AuditActor,
  metadata: JsonBackupResource,
): Promise<Resource> => {
  const originalMemo = metadata.originalMemoId
    ? await context.env.storage.db.prepare(
      "SELECT id FROM memos WHERE id = ? AND workspace_id = ? LIMIT 1",
    ).bind(metadata.originalMemoId, upload.workspace_id).first<{ id: string }>()
    : null;
  const previous = await context.env.storage.db.prepare(
    `SELECT object_key, storage_config_id, name_key FROM resources
     WHERE id = ? AND workspace_id = ? LIMIT 1`,
  ).bind(upload.resource_id, upload.workspace_id).first<{
    object_key: string;
    storage_config_id: string;
    name_key: string;
  }>();
  const now = isoNow();
  let filename = upload.filename;
  if (metadata.memoId === null) {
    const usedNames = await listUsedAssetNameKeys(context.env.storage.db, upload.workspace_id, upload.folder_id);
    if (previous) usedNames.delete(previous.name_key);
    filename = nextAvailableAssetName(upload.filename, usedNames);
  }
  const assetCategory = metadata.assetCategory ?? classifyAssetCategory(metadata.mimeType ?? upload.mime_type, filename);
  const memoIds = [...new Set([...(metadata.memoIds ?? []), ...(metadata.memoId ? [metadata.memoId] : [])])];
  if (memoIds.length) {
    const existingMemos = await context.env.storage.db.prepare(
      `SELECT id FROM memos
       WHERE workspace_id = ? AND is_deleted = 0 AND id IN (SELECT value FROM json_each(?))`,
    ).bind(upload.workspace_id, JSON.stringify(memoIds)).all<{ id: string }>();
    if (existingMemos.results.length !== memoIds.length) {
      throw new AppError("invalid_backup", "Backup resource references a memo outside the current workspace.", 400);
    }
  }

  try {
    const statements = [
      context.env.storage.db.prepare(
        `INSERT INTO resources (
          id, workspace_id, folder_id, memo_id, original_memo_id, bucket_name, object_key,
          storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size,
          sha256, width, height, revision, metadata_json, is_deleted, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET
          workspace_id = excluded.workspace_id,
          folder_id = excluded.folder_id,
          memo_id = excluded.memo_id,
          original_memo_id = excluded.original_memo_id,
          bucket_name = excluded.bucket_name,
          object_key = excluded.object_key,
          storage_config_id = excluded.storage_config_id,
          kind = excluded.kind,
          asset_category = excluded.asset_category,
          mime_type = excluded.mime_type,
          filename = excluded.filename,
          name_key = excluded.name_key,
          byte_size = excluded.byte_size,
          sha256 = excluded.sha256,
          width = excluded.width,
          height = excluded.height,
          revision = resources.revision + 1,
          metadata_json = excluded.metadata_json,
          is_deleted = 0,
          updated_at = excluded.updated_at,
          deleted_at = NULL`,
      ).bind(
        metadata.id,
        upload.workspace_id,
        upload.folder_id,
        metadata.memoId,
        originalMemo?.id ?? null,
        upload.bucket_name,
        upload.object_key,
        upload.storage_config_id,
        metadata.kind,
        assetCategory,
        metadata.mimeType ?? upload.mime_type,
        filename,
        resourceNameKey(filename),
        upload.byte_size,
        metadata.sha256,
        metadata.width,
        metadata.height,
        JSON.stringify({ source: "edgeever-zip-import" }),
        metadata.createdAt,
        now,
      ),
      auditStatement(
        context.env.storage.db,
        actor.actorType,
        actor.actorId,
        "resource.restore",
        "resource",
        metadata.id,
        { memoId: metadata.memoId, folderId: upload.folder_id, byteSize: upload.byte_size, multipart: true },
      ),
      context.env.storage.db.prepare("DELETE FROM resource_uploads WHERE id = ?").bind(upload.id),
    ];
    statements.splice(1, 0,
      context.env.storage.db.prepare("DELETE FROM memo_resource_references WHERE resource_id = ?").bind(metadata.id),
      ...memoIds.map((memoId) => context.env.storage.db.prepare(
        `INSERT OR IGNORE INTO memo_resource_references (memo_id, resource_id, created_at)
         VALUES (?, ?, ?)`,
      ).bind(memoId, metadata.id, now)),
    );
    await context.env.storage.db.batch(statements);
  } catch (error) {
    const destination = await resolveObjectStorage(context.env, upload.storage_config_id);
    await deleteResourceObjectIfUnreferenced(context.env.storage.db, destination.store, upload.object_key);
    throw error;
  }

  if (previous?.object_key && previous.object_key !== upload.object_key) {
    const previousStorage = await resolveObjectStorage(context.env, previous.storage_config_id);
    await previousStorage.store.delete(previous.object_key).catch(() => undefined);
  }

  const resource = await getResourceRow(context.env.storage.db, upload.workspace_id, upload.resource_id);
  if (!resource) throw new AppError("not_found", "Resource not found", 404);
  return mapResource(resource);
};

export const completeResourceUpload = async (
  context: AppContext,
  uploadId: string,
  actor: AuditActor,
): Promise<Resource> => {
  const upload = assertActiveUpload(await getResourceUpload(context, uploadId));
  const rows = await context.env.storage.db.prepare(
    `SELECT part_number, etag, byte_size FROM resource_upload_parts
     WHERE upload_id = ? ORDER BY part_number ASC`,
  ).bind(upload.id).all<ResourceUploadPartRow>();
  if (rows.results.length !== upload.part_count) {
    throw new AppError("upload_incomplete", "Not all resource upload parts have been received.", 409);
  }

  let totalBytes = 0;
  const parts: BlobUploadedPart[] = rows.results.map((part, index) => {
    const expectedPartNumber = index + 1;
    const expectedBytes = expectedPartNumber === upload.part_count
      ? upload.byte_size - upload.part_size * (upload.part_count - 1)
      : upload.part_size;
    if (part.part_number !== expectedPartNumber || part.byte_size !== expectedBytes) {
      throw new AppError("upload_incomplete", "Resource upload parts do not match the expected file size.", 409);
    }
    totalBytes += part.byte_size;
    return { partNumber: part.part_number, etag: part.etag };
  });
  if (totalBytes !== upload.byte_size) {
    throw new AppError("upload_incomplete", "Resource upload size does not match the expected file size.", 409);
  }

  // Revalidate sessions persisted by an older server before assembling any bytes.
  const restoredMetadata = upload.restore_metadata_json ? parseRestoredResourceMetadata(upload) : null;
  if (!restoredMetadata) {
    const completed = await getCompletedResourceForUpload(context, upload);
    if (completed) {
      await discardCompletedResourceUpload(context, upload);
      return completed;
    }
  }
  const destination = await resolveObjectStorage(context.env, upload.storage_config_id);
  const multipart = destination.store.resumeMultipartUpload(upload.object_key, upload.provider_upload_id);
  try {
    await multipart.complete(parts);
  } catch (error) {
    if (!restoredMetadata) {
      let completed: Resource | null;
      try {
        completed = await getCompletedResourceForUpload(context, upload);
      } catch {
        throw error;
      }
      if (completed) {
        await discardCompletedResourceUpload(context, upload);
        return completed;
      }
    }
    throw error;
  }

  if (restoredMetadata) {
    return completeRestoredResourceUpload(context, upload, actor, restoredMetadata);
  }

  const now = isoNow();
  let filename = upload.filename;
  if (upload.memo_id === null) {
    const usedNames = await listUsedAssetNameKeys(context.env.storage.db, upload.workspace_id, upload.folder_id);
    filename = nextAvailableAssetName(upload.filename, usedNames);
  }
  for (let attempt = 0; ; attempt += 1) {
    const assetCategory = classifyAssetCategory(upload.mime_type, filename);
    const metadata = upload.kind === "image"
      ? {
          source: "upload",
          originalFilename: filename,
          requestedFilename: upload.filename,
          originalMimeType: upload.mime_type,
          originalByteSize: upload.byte_size,
          compression: "disabled",
        }
      : { originalFilename: filename, requestedFilename: upload.filename };
    try {
      const statements = [
        context.env.storage.db.prepare(
          `INSERT INTO resources (
            id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
            kind, asset_category, mime_type, filename, name_key, byte_size, sha256, width,
            height, revision, metadata_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        ).bind(
          upload.resource_id,
          upload.workspace_id,
          upload.folder_id,
          upload.memo_id,
          upload.bucket_name,
          upload.object_key,
          upload.storage_config_id,
          upload.kind,
          assetCategory,
          upload.mime_type,
          filename,
          resourceNameKey(filename),
          upload.byte_size,
          null,
          null,
          null,
          JSON.stringify(metadata),
          now,
          now,
        ),
        auditStatement(
          context.env.storage.db,
          actor.actorType,
          actor.actorId,
          "resource.create",
          "resource",
          upload.resource_id,
          {
            memoId: upload.memo_id,
            folderId: upload.folder_id,
            mimeType: upload.mime_type,
            byteSize: upload.byte_size,
            multipart: true,
          },
        ),
        context.env.storage.db.prepare("DELETE FROM resource_uploads WHERE id = ?").bind(upload.id),
      ];
      if (upload.memo_id) {
        statements.splice(1, 0, context.env.storage.db.prepare(
          `INSERT OR IGNORE INTO memo_resource_references (memo_id, resource_id, created_at)
           VALUES (?, ?, ?)`,
        ).bind(upload.memo_id, upload.resource_id, now));
      }
      await context.env.storage.db.batch(statements);
      break;
    } catch (error) {
      let completed: Resource | null;
      try {
        completed = await getCompletedResourceForUpload(context, upload);
      } catch (lookupError) {
        if (lookupError instanceof AppError) throw lookupError;
        throw error;
      }
      if (completed) {
        await discardCompletedResourceUpload(context, upload);
        return completed;
      }
      if (upload.memo_id !== null || !isAssetNameConflictError(error) || attempt >= 4) {
        await deleteResourceObjectIfUnreferenced(context.env.storage.db, destination.store, upload.object_key);
        if (upload.memo_id === null && isAssetNameConflictError(error)) {
          throw new AppError("asset_name_conflict", "A file or folder with this name already exists here.", 409);
        }
        throw error;
      }
      const retryNames = await listUsedAssetNameKeys(
        context.env.storage.db,
        upload.workspace_id,
        upload.folder_id,
      );
      filename = nextAvailableAssetName(upload.filename, retryNames);
    }
  }

  const resource = await getResourceRow(context.env.storage.db, upload.workspace_id, upload.resource_id);
  if (!resource) throw new AppError("not_found", "Resource not found", 404);
  return mapResource(resource);
};

export const abortResourceUpload = async (context: AppContext, uploadId: string) => {
  const upload = await getResourceUpload(context, uploadId);
  if (!upload) return;
  const destination = await resolveObjectStorage(context.env, upload.storage_config_id);
  await destination.store
    .resumeMultipartUpload(upload.object_key, upload.provider_upload_id)
    .abort();
  await context.env.storage.db.prepare("DELETE FROM resource_uploads WHERE id = ?").bind(upload.id).run();
};
