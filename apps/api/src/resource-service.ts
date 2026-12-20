import {
  EMBEDDED_CANVAS_NODE_TYPE,
  EMBEDDED_CANVAS_PREVIEW_FILENAME,
  EMBEDDED_CANVAS_SCENE_FILENAME,
  SUPPORTED_IMAGE_MIME_TYPES,
  WHITEBOARD_PREVIEW_FILENAME,
  WHITEBOARD_SCENE_FILENAME,
  classifyAssetCategory,
  isEditableTextResource,
  isPdfAttachment,
  nextAvailableAssetName,
  resourceNameKey,
  resolvePlayableMediaMimeType,
  setSvgResourceSecurityHeaders,
  type AssetCategory,
  type Resource,
  type ResourceListItem,
  type ResourceStorageSummary,
} from "@edgeever/shared";
import { format as formatContentType, parse as parseContentType } from "content-type";
import { auditStatement } from "./audit";
import type { AppContext, AuditActor, Bindings } from "./api-context";
import { AppError, isAssetNameConflictError } from "./app-error";
import { createId, isoNow } from "./entity-utils";
import { sha256Bytes } from "./hash-utils";
import { resolveObjectStorage } from "./object-storage";
import { assertResourceFolderAccess, resolveResourceAccess } from "./token-resource-access";
import { getWorkspaceId } from "./request-auth";
import {
  memoNotebookAccessSql,
  notebookAccessBinds,
  type NotebookAccess,
} from "./token-notebook-access";
import {
  resourceFolderAccessBinds,
  resourceFolderAccessSql,
  type ResourceAccess,
} from "./token-resource-access";
import type { ByteRangeResult } from "./byte-range";
import type {
  BlobObjectAdapter,
  BlobStoreAdapter,
  DatabaseAdapter,
  PreparedStatementAdapter,
} from "./storage-contract";
import { synchronizeRenamedResourceLabels } from "./resource-reference-service";

export const MAX_IMAGE_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_ATTACHMENT_UPLOAD_BYTES = 1024 * 1024 * 1024;

export { SUPPORTED_IMAGE_MIME_TYPES } from "@edgeever/shared";

export type ResourceRow = {
  id: string;
  public_code: string;
  workspace_id: string;
  folder_id: string;
  memo_id: string | null;
  original_memo_id: string | null;
  bucket_name: string;
  object_key: string;
  storage_config_id: string;
  kind: "image" | "attachment";
  asset_category: AssetCategory;
  mime_type: string | null;
  filename: string | null;
  name_key: string;
  byte_size: number;
  sha256: string | null;
  width: number | null;
  height: number | null;
  revision: number;
  created_at: string;
  updated_at: string;
  is_deleted?: number;
  metadata_json?: string | null;
};

export type ResourceListRow = ResourceRow & {
  memo_title: string | null;
  memo_excerpt: string | null;
  memo_is_deleted: number | null;
};

export type ResourceStatsRow = {
  total_count: number;
  total_bytes: number;
  image_count: number;
  attachment_count: number;
  document_count?: number;
  other_count?: number;
};

type PreparedImage = {
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
  width: number | null;
  height: number | null;
  compressed: boolean;
  metadata: Record<string, unknown>;
};

export const mapResource = (row: ResourceRow): Resource => ({
  publicCode: row.public_code,
  id: row.id,
  workspaceId: row.workspace_id,
  folderId: row.folder_id,
  memoId: row.memo_id,
  originalMemoId: row.original_memo_id,
  kind: row.kind,
  assetCategory: row.asset_category,
  mimeType: row.mime_type,
  filename: row.filename,
  byteSize: row.byte_size,
  sha256: row.sha256,
  width: row.width,
  height: row.height,
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  url: `/api/v1/resources/${row.id}/blob`,
  editable: isEditableTextResource(row.mime_type, row.filename),
});

export const mapResourceListItem = (row: ResourceListRow): ResourceListItem => ({
  ...mapResource(row),
  memoTitle: row.memo_title,
  memoExcerpt: row.memo_excerpt,
  memoDeleted: Boolean(row.memo_is_deleted),
});

export const mapResourceStorageSummary = (
  row: ResourceStatsRow | null,
): ResourceStorageSummary => ({
  totalCount: row?.total_count ?? 0,
  totalBytes: row?.total_bytes ?? 0,
  imageCount: row?.image_count ?? 0,
  attachmentCount: row?.attachment_count ?? 0,
  documentCount: row?.document_count ?? 0,
  otherCount: row?.other_count ?? 0,
});

export const validateImageUpload = (mimeType: string, size: number) => {
  if (!SUPPORTED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new AppError(
      "unsupported_media_type",
      "Only PNG, JPEG, GIF, WebP, AVIF and SVG images are supported.",
      415,
    );
  }
  if (size <= 0 || size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new AppError("upload_too_large", "Image must be between 1 byte and 100 MiB.", 413);
  }
};

// HTTP field bytes: HTAB, visible ASCII and obs-text, never other controls or DEL.
const HTTP_FIELD_VALUE_PATTERN = /^[\t\u0020-\u007e\u0080-\u00ff]*$/;

const parseResourceContentType = (value: string) => {
  if (!HTTP_FIELD_VALUE_PATTERN.test(value)) return null;
  if (!value.trim()) return { type: "application/octet-stream", header: "application/octet-stream" };
  try {
    // A top-level comma ends the first type. Never silently accept the remainder.
    const parsed = parseContentType(value, { comma: true });
    if (parsed.index !== value.length) return null;
    return { type: parsed.type, header: formatContentType(parsed) };
  } catch {
    return null;
  }
};

export const validateRestoredResourceMimeType = (kind: Resource["kind"], mimeType: string, size: number) => {
  const parsed = parseResourceContentType(mimeType);
  if (!parsed) {
    throw new AppError("unsupported_media_type", "Resource MIME type must contain a single valid media type.", 415);
  }
  if (kind === "image" && parsed.type !== "application/octet-stream") validateImageUpload(parsed.type, size);
};

export const deleteReleasedResourceObjects = async (
  env: Bindings,
  resources: { objectKey: string; storageConfigId: string }[],
) => {
  for (const resource of resources) {
    const source = await resolveObjectStorage(env, resource.storageConfigId);
    await source.store.delete(resource.objectKey).catch(() => undefined);
  }
};

export const validateAttachmentUpload = (size: number, options: { allowEmpty?: boolean } = {}) => {
  const minimum = options.allowEmpty ? 0 : 1;
  if (size < minimum || size > MAX_ATTACHMENT_UPLOAD_BYTES) {
    throw new AppError(
      "upload_too_large",
      options.allowEmpty ? "Attachment must be at most 1 GiB." : "Attachment must be between 1 byte and 1 GiB.",
      413,
    );
  }
};

export const normalizeFilename = (filename: string) => filename
  .trim()
  .normalize("NFKC")
  .replace(/[\\/]/g, "-")
  // oxlint-disable-next-line no-control-regex -- strips control characters from resource filenames
  .replace(/[\u0000-\u001f\u007f]/g, "")
  .slice(0, 160);

const REQUESTED_RESOURCE_ID_PATTERN = /^res_[A-Za-z0-9_-]{1,96}$/;

export const normalizeRequestedResourceId = (value?: string | null) => {
  const normalized = value?.trim();
  if (!normalized) return undefined;
  if (!REQUESTED_RESOURCE_ID_PATTERN.test(normalized)) {
    throw new AppError(
      "invalid_resource_id",
      "Resource id must start with res_ and contain only letters, digits, underscores, or hyphens.",
      400,
    );
  }
  return normalized;
};

const parseResourceMetadata = (metadataJson?: string | null): Record<string, unknown> => {
  if (!metadataJson) return {};
  try {
    const parsed: unknown = JSON.parse(metadataJson);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
};

export const getRequestedResourceFilename = (
  metadataJson: string | null | undefined,
  fallbackFilename: string | null | undefined,
) => {
  const metadata = parseResourceMetadata(metadataJson);
  for (const key of ["requestedFilename", "originalFilename"]) {
    const value = metadata[key];
    if (typeof value !== "string") continue;
    const normalized = normalizeFilename(value);
    if (normalized) return normalized;
  }
  return normalizeFilename(fallbackFilename ?? "") || null;
};

export const matchesResourceUploadIdentity = (
  existing: {
    workspace_id: string;
    folder_id: string;
    memo_id: string | null;
    kind: "image" | "attachment";
    mime_type: string | null;
    byte_size: number;
    filename: string | null;
    metadata_json?: string | null;
  },
  identity: {
    workspaceId: string;
    folderId: string;
    memoId?: string | null;
    kind: "image" | "attachment";
    mimeType: string;
    byteSize: number;
    filename: string;
  },
) => {
  const expectedFilename = normalizeFilename(identity.filename);
  return existing.workspace_id === identity.workspaceId
    && existing.folder_id === identity.folderId
    && (existing.memo_id ?? null) === (identity.memoId ?? null)
    && existing.kind === identity.kind
    && existing.mime_type === identity.mimeType
    && existing.byte_size === identity.byteSize
    && getRequestedResourceFilename(existing.metadata_json, existing.filename) === expectedFilename;
};

export const deleteResourceObjectIfUnreferenced = async (
  database: DatabaseAdapter,
  store: Pick<BlobStoreAdapter, "delete">,
  objectKey: string,
) => {
  try {
    const referencedResource = await database.prepare(
      "SELECT id FROM resources WHERE object_key = ? LIMIT 1",
    ).bind(objectKey).first<{ id: string }>();
    if (referencedResource) return;
    const referencedUpload = await database.prepare(
      "SELECT id FROM resource_uploads WHERE object_key = ? LIMIT 1",
    ).bind(objectKey).first<{ id: string }>();
    if (referencedUpload) return;
    await store.delete(objectKey);
  } catch {
    // Keep the object when its reference state cannot be verified.
  }
};

export const inferImageExtension = (filename: string, mimeType: string) => {
  const extension = /\.(png|jpe?g|gif|webp|avif|svg)$/i.exec(filename)?.[0]?.toLowerCase();
  if (extension) return extension === ".jpeg" ? ".jpg" : extension;

  switch (mimeType) {
    case "image/png": return ".png";
    case "image/jpeg": return ".jpg";
    case "image/gif": return ".gif";
    case "image/webp": return ".webp";
    case "image/avif": return ".avif";
    case "image/svg+xml": return ".svg";
    default: return "";
  }
};

export const prepareImageForStorage = (input: {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
  source: "upload" | "mcp";
}): PreparedImage => ({
  bytes: input.bytes,
  mimeType: input.mimeType,
  filename: input.filename,
  width: null,
  height: null,
  compressed: false,
  metadata: {
    source: input.source,
    originalFilename: normalizeFilename(input.filename) || null,
    originalMimeType: input.mimeType,
    originalByteSize: input.bytes.byteLength,
    compression: "disabled",
  },
});

export const getResourceRow = async (
  database: DatabaseAdapter,
  workspaceId: string,
  resourceId: string,
  includeDeleted = false,
): Promise<ResourceRow | null> =>
  database
    .prepare(
      `SELECT r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
              r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
              r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
              r.created_at, r.updated_at, r.is_deleted, r.metadata_json
       FROM resources r
       WHERE r.id = ? AND r.workspace_id = ?${includeDeleted ? "" : " AND r.is_deleted = 0"}`,
    )
    .bind(resourceId, workspaceId)
    .first<ResourceRow>();

export const getResourceRowAnyWorkspace = async (
  database: DatabaseAdapter,
  resourceId: string,
): Promise<ResourceRow | null> =>
  database
    .prepare(
      `SELECT r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
              r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
              r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
              r.created_at, r.updated_at, r.is_deleted, r.metadata_json
       FROM resources r
       WHERE r.id = ? LIMIT 1`,
    )
    .bind(resourceId)
    .first<ResourceRow>();


export const listResourcesForMemo = async (
  database: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
): Promise<Resource[]> => {
  const rows = await database
    .prepare(
      `SELECT r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
              r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
              r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
              r.created_at, r.updated_at
       FROM resources r
       INNER JOIN memo_resource_references ref ON ref.resource_id = r.id
       WHERE ref.memo_id = ? AND r.workspace_id = ? AND r.is_deleted = 0
       ORDER BY r.created_at ASC, r.id ASC`,
    )
    .bind(memoId, workspaceId)
    .all<ResourceRow>();

  return rows.results.map(mapResource);
};

export const INTERNAL_WHITEBOARD_RESOURCE_FILTER = `NOT (
  instr(COALESCE(mc.content_markdown, ''), '<!-- edgeever-whiteboard-v1:') > 0
  AND COALESCE(r.filename, '') IN (?, ?)
) AND NOT (
  instr(COALESCE(mc.content_json, ''), '"${EMBEDDED_CANVAS_NODE_TYPE}"') > 0
  AND COALESCE(r.filename, '') IN (?, ?)
)`;

export const INTERNAL_WHITEBOARD_RESOURCE_BINDS = [
  WHITEBOARD_SCENE_FILENAME,
  WHITEBOARD_PREVIEW_FILENAME,
  EMBEDDED_CANVAS_SCENE_FILENAME,
  EMBEDDED_CANVAS_PREVIEW_FILENAME,
] as const;

export const listWorkspaceResources = async (
  database: DatabaseAdapter,
  workspaceId: string,
  limit: number,
  notebookAccess?: NotebookAccess,
  resourceAccess?: ResourceAccess,
) => {
  const notebookFilter = notebookAccess?.restricted
    ? `AND ${memoNotebookAccessSql("m.notebook_id", notebookAccess, "read")}`
    : "";
  const notebookBinds = notebookAccess?.restricted
    ? notebookAccessBinds(notebookAccess, "read")
    : [];
  const folderFilter = resourceAccess?.restricted
    ? `AND ${resourceFolderAccessSql("r.folder_id", resourceAccess, "read")}`
    : "";
  const folderBinds = resourceAccess?.restricted
    ? resourceFolderAccessBinds(resourceAccess, "read")
    : [];
  const accessFilter = `${notebookFilter} ${folderFilter}`;
  const accessBinds = [...notebookBinds, ...folderBinds];
  const [rows, stats] = await Promise.all([
    database.prepare(
      `SELECT r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
              r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
              r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
              r.created_at, r.updated_at, m.title AS memo_title, m.excerpt AS memo_excerpt,
              m.is_deleted AS memo_is_deleted
       FROM resources r
       LEFT JOIN memos m ON m.id = r.memo_id
       LEFT JOIN memo_contents mc ON mc.memo_id = m.id
       WHERE r.workspace_id = ? AND r.is_deleted = 0 ${accessFilter} AND ${INTERNAL_WHITEBOARD_RESOURCE_FILTER}
       ORDER BY r.created_at DESC
       LIMIT ?`,
    ).bind(workspaceId, ...accessBinds, ...INTERNAL_WHITEBOARD_RESOURCE_BINDS, limit).all<ResourceListRow>(),
    database.prepare(
      `SELECT COUNT(*) AS total_count,
              COALESCE(SUM(r.byte_size), 0) AS total_bytes,
              COALESCE(SUM(CASE WHEN r.asset_category = 'image' THEN 1 ELSE 0 END), 0) AS image_count,
              COALESCE(SUM(CASE WHEN r.kind = 'attachment' THEN 1 ELSE 0 END), 0) AS attachment_count,
              COALESCE(SUM(CASE WHEN r.asset_category = 'document' THEN 1 ELSE 0 END), 0) AS document_count,
              COALESCE(SUM(CASE WHEN r.asset_category = 'other' THEN 1 ELSE 0 END), 0) AS other_count
       FROM resources r
       LEFT JOIN memos m ON m.id = r.memo_id
       LEFT JOIN memo_contents mc ON mc.memo_id = m.id
       WHERE r.workspace_id = ? AND r.is_deleted = 0 ${accessFilter} AND ${INTERNAL_WHITEBOARD_RESOURCE_FILTER}`,
    ).bind(workspaceId, ...accessBinds, ...INTERNAL_WHITEBOARD_RESOURCE_BINDS).first<ResourceStatsRow>(),
  ]);

  return {
    resources: rows.results.map(mapResourceListItem),
    summary: mapResourceStorageSummary(stats),
  };
};

export const listResourcesForMcp = (
  database: DatabaseAdapter,
  workspaceId: string,
  limit: number,
  notebookAccess?: NotebookAccess,
  resourceAccess?: ResourceAccess,
) => listWorkspaceResources(database, workspaceId, limit, notebookAccess, resourceAccess);

type ResourceCreateInput = {
  memoId?: string | null;
  folderId?: string | null;
  resourceId?: string;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  actor: AuditActor;
  metadata?: Record<string, unknown>;
  /**
   * The note's workspace. Required on routes without a signed-in user, such
   * as public table forms; otherwise the caller's workspace is used.
   */
  workspaceId?: string;
};

export const getWorkspaceRootFolderId = async (
  database: DatabaseAdapter,
  workspaceId: string,
): Promise<string> => {
  const row = await database.prepare(
    `SELECT id FROM resource_folders
     WHERE workspace_id = ? AND parent_id IS NULL AND deleted_at IS NULL
     LIMIT 1`,
  ).bind(workspaceId).first<{ id: string }>();
  if (!row) throw new AppError("resource_root_missing", "Attachment root folder not found.", 500);
  return row.id;
};

export const listUsedAssetNameKeys = async (
  database: DatabaseAdapter,
  workspaceId: string,
  folderId: string,
): Promise<Set<string>> => {
  const [folders, resources] = await Promise.all([
    database.prepare(
      `SELECT name_key FROM resource_folders
       WHERE workspace_id = ? AND parent_id = ? AND deleted_at IS NULL`,
    ).bind(workspaceId, folderId).all<{ name_key: string }>(),
    database.prepare(
      `SELECT name_key FROM resources
       WHERE workspace_id = ? AND folder_id = ? AND is_deleted = 0 AND memo_id IS NULL`,
    ).bind(workspaceId, folderId).all<{ name_key: string }>(),
  ]);
  return new Set([
    ...folders.results.map((row) => row.name_key),
    ...resources.results.map((row) => row.name_key),
  ]);
};

export const prepareMemoResourcePromotion = async (
  database: DatabaseAdapter,
  workspaceId: string,
  memoIdsSql: string,
  memoIdsBindings: string[],
  now: string,
): Promise<PreparedStatementAdapter[]> => {
  const rows = await database.prepare(
    `SELECT id, folder_id, memo_id, filename, mime_type
     FROM resources
     WHERE workspace_id = ? AND is_deleted = 0 AND memo_id IN (${memoIdsSql})
     ORDER BY folder_id ASC, created_at ASC, id ASC`,
  ).bind(workspaceId, ...memoIdsBindings).all<{
    id: string;
    folder_id: string;
    memo_id: string;
    filename: string | null;
    mime_type: string | null;
  }>();
  const usedNamesByFolder = new Map<string, Set<string>>();
  const statements: PreparedStatementAdapter[] = [];
  for (const row of rows.results) {
    let usedNames = usedNamesByFolder.get(row.folder_id);
    if (!usedNames) {
      usedNames = await listUsedAssetNameKeys(database, workspaceId, row.folder_id);
      usedNamesByFolder.set(row.folder_id, usedNames);
    }
    const filename = nextAvailableAssetName(normalizeFilename(row.filename ?? "") || row.id, usedNames);
    usedNames.add(resourceNameKey(filename));
    statements.push(database.prepare(
      `UPDATE resources
       SET memo_id = NULL, filename = ?, name_key = ?, asset_category = ?,
           revision = revision + 1, updated_at = ?
       WHERE id = ? AND workspace_id = ? AND memo_id = ? AND is_deleted = 0`,
    ).bind(
      filename,
      resourceNameKey(filename),
      classifyAssetCategory(row.mime_type, filename),
      now,
      row.id,
      workspaceId,
      row.memo_id,
    ));
  }
  return statements;
};

const storeResource = async (
  context: AppContext,
  input: ResourceCreateInput & {
    kind: "image" | "attachment";
    width: number | null;
    height: number | null;
    metadata: Record<string, unknown>;
    auditMetadata: Record<string, unknown>;
    objectKeyExtension?: string;
  },
) => {
  const requestedResourceId = normalizeRequestedResourceId(input.resourceId);
  const resourceId = requestedResourceId ?? createId("res");
  const now = isoNow();
  const workspaceId = input.workspaceId ?? getWorkspaceId(context);
  const memoId = input.memoId ?? null;
  const requestedFolderId = input.folderId?.trim()
    || await getWorkspaceRootFolderId(context.env.storage.db, workspaceId);
  const folder = await context.env.storage.db.prepare(
    `SELECT id FROM resource_folders
     WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
     LIMIT 1`,
  ).bind(requestedFolderId, workspaceId).first<{ id: string }>();
  if (!folder) throw new AppError("resource_folder_not_found", "Attachment folder not found.", 404);
  const auth = context.get("auth");
  assertResourceFolderAccess(
    await resolveResourceAccess(
      context.env.storage.db,
      workspaceId,
      auth?.kind === "agent" ? auth.resourceAccess : null,
      auth?.resourceAccessLevel,
    ),
    "write",
    folder.id,
    "store a resource",
  );
  const requestedName = normalizeFilename(input.filename) || `${resourceId}${input.objectKeyExtension ?? ""}`;
  const checksum = await sha256Bytes(input.bytes);
  const identity = {
    workspaceId,
    folderId: folder.id,
    memoId,
    kind: input.kind,
    mimeType: input.mimeType,
    byteSize: input.bytes.byteLength,
    filename: requestedName,
  };
  const existingResource = await getResourceRowAnyWorkspace(context.env.storage.db, resourceId);
  if (existingResource) {
    if (existingResource.workspace_id !== workspaceId) {
      throw new AppError("cross_workspace_id_conflict", "Resource id is already used by another workspace.", 409);
    }
    if (existingResource.is_deleted) {
      throw new AppError("resource_id_conflict", "This resource id belongs to a deleted resource.", 409);
    }
    if (
      matchesResourceUploadIdentity(existingResource, identity)
      && (!existingResource.sha256 || existingResource.sha256 === checksum)
    ) {
      return mapResource(existingResource);
    }
    throw new AppError("resource_id_conflict", "This resource id is already used by a different upload.", 409);
  }
  let filename = requestedName;
  if (memoId === null) {
    const usedNames = await listUsedAssetNameKeys(context.env.storage.db, workspaceId, folder.id);
    filename = nextAvailableAssetName(requestedName, usedNames);
  }
  const objectVersion = requestedResourceId ? `-${checksum}` : "";
  const objectKey = memoId
    ? `workspaces/${workspaceId}/memos/${memoId}/${resourceId}${objectVersion}${input.objectKeyExtension ?? ""}`
    : `workspaces/${workspaceId}/library/${folder.id}/${resourceId}${objectVersion}${input.objectKeyExtension ?? ""}`;
  const destination = await resolveObjectStorage(context.env);
  const customMetadata: Record<string, string> = { resourceId, filename };
  if (memoId) customMetadata.memoId = memoId;

  await destination.store.put(objectKey, input.bytes, {
    httpMetadata: {
      contentType: input.mimeType,
      cacheControl: "private, max-age=3600",
    },
    customMetadata,
  });

  for (let attempt = 0; ; attempt += 1) {
    const nameKey = resourceNameKey(filename);
    const assetCategory = classifyAssetCategory(input.mimeType, filename);
    const metadata = input.kind === "attachment"
      ? { ...input.metadata, originalFilename: filename, requestedFilename: requestedName }
      : { ...input.metadata, requestedFilename: requestedName };
    try {
      const statements = [
        context.env.storage.db.prepare(
          `INSERT INTO resources (
            id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
            kind, asset_category, mime_type, filename, name_key, byte_size, sha256, width,
            height, revision, metadata_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        ).bind(
          resourceId,
          workspaceId,
          folder.id,
          memoId,
          destination.bucketName,
          objectKey,
          destination.configId,
          input.kind,
          assetCategory,
          input.mimeType,
          filename,
          nameKey,
          input.bytes.byteLength,
          checksum,
          input.width,
          input.height,
          JSON.stringify(metadata),
          now,
          now,
        ),
        auditStatement(
          context.env.storage.db,
          input.actor.actorType,
          input.actor.actorId,
          "resource.create",
          "resource",
          resourceId,
          {
            memoId,
            folderId: folder.id,
            mimeType: input.mimeType,
            byteSize: input.bytes.byteLength,
            ...input.auditMetadata,
          },
        ),
      ];
      if (memoId !== null) {
        statements.splice(1, 0, context.env.storage.db.prepare(
          `INSERT OR IGNORE INTO memo_resource_references (memo_id, resource_id, created_at)
           VALUES (?, ?, ?)`,
        ).bind(memoId, resourceId, now));
      }
      await context.env.storage.db.batch(statements);
      break;
    } catch (error) {
      let racedResource: ResourceRow | null;
      try {
        racedResource = await getResourceRowAnyWorkspace(context.env.storage.db, resourceId);
      } catch {
        throw error;
      }
      if (racedResource) {
        if (racedResource.workspace_id !== workspaceId) {
          await deleteResourceObjectIfUnreferenced(context.env.storage.db, destination.store, objectKey);
          throw new AppError("cross_workspace_id_conflict", "Resource id is already used by another workspace.", 409);
        }
        if (
          !racedResource.is_deleted
          && matchesResourceUploadIdentity(racedResource, identity)
          && (!racedResource.sha256 || racedResource.sha256 === checksum)
        ) {
          return mapResource(racedResource);
        }
        await deleteResourceObjectIfUnreferenced(context.env.storage.db, destination.store, objectKey);
        throw new AppError("resource_id_conflict", "This resource id is already used by a different upload.", 409);
      }
      if (memoId !== null || !isAssetNameConflictError(error) || attempt >= 4) {
        await deleteResourceObjectIfUnreferenced(context.env.storage.db, destination.store, objectKey);
        if (memoId === null && isAssetNameConflictError(error)) {
          throw new AppError("asset_name_conflict", "A file or folder with this name already exists here.", 409);
        }
        throw error;
      }
      const usedNames = await listUsedAssetNameKeys(context.env.storage.db, workspaceId, folder.id);
      filename = nextAvailableAssetName(requestedName, usedNames);
    }
  }

  const resource = await getResourceRow(context.env.storage.db, workspaceId, resourceId);
  if (!resource) {
    throw new AppError("not_found", "Resource not found", 404);
  }
  return mapResource(resource);
};

export const createImageResource = async (
  context: AppContext,
  input: ResourceCreateInput & { source: "upload" | "mcp" },
): Promise<Resource> => {
  validateImageUpload(input.mimeType, input.bytes.byteLength);
  const processed = prepareImageForStorage(input);
  const extension = inferImageExtension(processed.filename, processed.mimeType);
  return storeResource(context, {
    ...input,
    filename: processed.filename,
    mimeType: processed.mimeType,
    bytes: processed.bytes,
    kind: "image",
    width: processed.width,
    height: processed.height,
    metadata: processed.metadata,
    auditMetadata: { compressed: processed.compressed },
    objectKeyExtension: extension,
  });
};

export const createAttachmentResource = async (
  context: AppContext,
  input: ResourceCreateInput & { allowEmptyContent?: boolean },
): Promise<Resource> => {
  validateAttachmentUpload(input.bytes.byteLength, { allowEmpty: input.allowEmptyContent });
  return storeResource(context, {
    ...input,
    kind: "attachment",
    width: null,
    height: null,
    metadata: input.metadata ?? {},
    auditMetadata: {},
  });
};

export const replaceResourceContent = async (
  context: AppContext,
  input: {
    resourceId: string;
    expectedContentHash: string;
    filename: string;
    preserveFilename?: boolean;
    mimeType: string;
    bytes: Uint8Array;
    actor: AuditActor;
    allowEmptyContent?: boolean;
  },
): Promise<Resource> => {
  const workspaceId = getWorkspaceId(context);
  const current = await getResourceRow(context.env.storage.db, workspaceId, input.resourceId);
  if (!current) throw new AppError("not_found", "Resource not found", 404);
  if (!current.sha256 || current.sha256 !== input.expectedContentHash) {
    throw new AppError("resource_conflict", "The resource changed after it was read.", 409);
  }

  if (current.kind === "image") validateImageUpload(input.mimeType, input.bytes.byteLength);
  else validateAttachmentUpload(input.bytes.byteLength, { allowEmpty: input.allowEmptyContent });

  const filename = (input.preserveFilename ? current.filename : normalizeFilename(input.filename)) || current.filename || input.resourceId;
  const mimeType = input.mimeType || "application/octet-stream";
  const assetCategory = classifyAssetCategory(mimeType, filename);
  const nameKey = resourceNameKey(filename);
  const contentHash = await sha256Bytes(input.bytes);
  if (
    contentHash === current.sha256
    && (input.preserveFilename || filename === current.filename)
    && mimeType === current.mime_type
  ) return mapResource(current);

  const source = await resolveObjectStorage(context.env, current.storage_config_id);
  // Keep the directory, not the previous version suffix: repeated saves must
  // not grow beyond filesystem/object-store key limits.
  const objectDirectory = current.object_key.slice(0, current.object_key.lastIndexOf("/") + 1);
  const nextObjectKey = `${objectDirectory}${current.id}.version-${createId("blob")}`;
  let candidateMayBeLive = false;
  try {
    const customMetadata: Record<string, string> = { resourceId: current.id, filename };
    if (current.memo_id) customMetadata.memoId = current.memo_id;
    await source.store.put(nextObjectKey, input.bytes, {
      httpMetadata: { contentType: mimeType, cacheControl: "private, max-age=3600" },
      customMetadata,
    });
    const now = isoNow();
    // A failed database response does not prove that its write failed. Retain
    // bytes once the pointer update is submitted unless it is confirmed unused.
    candidateMayBeLive = true;
    const updated = await context.env.storage.db.prepare(
      `UPDATE resources
       SET object_key = ?, mime_type = ?, asset_category = ?, filename = COALESCE(?, filename),
           name_key = ?, byte_size = ?, sha256 = ?, width = NULL, height = NULL,
           revision = revision + 1, updated_at = ?
       WHERE id = ? AND sha256 = ? AND is_deleted = 0
       RETURNING id, public_code, workspace_id, folder_id, memo_id, original_memo_id, bucket_name,
                 object_key, storage_config_id, kind, asset_category, mime_type, filename,
                 name_key, byte_size, sha256, width, height, revision, created_at, updated_at`,
    ).bind(
      nextObjectKey,
      mimeType,
      assetCategory,
      // NULL preserves the value held by this UPDATE, not the earlier read.
      input.preserveFilename ? null : filename,
      nameKey,
      input.bytes.byteLength,
      contentHash,
      now,
      current.id,
      input.expectedContentHash,
    ).first<ResourceRow>();
    if (!updated) {
      candidateMayBeLive = false;
      throw new AppError("resource_conflict", "The resource changed while it was being saved.", 409);
    }

    if (!input.preserveFilename && updated.filename && updated.filename !== current.filename) {
      await synchronizeRenamedResourceLabels(context.env.storage.db, current.id, updated.filename);
    }

    await auditStatement(
      context.env.storage.db,
      input.actor.actorType,
      input.actor.actorId,
      "resource.content.update",
      "resource",
      current.id,
      {
        memoId: current.memo_id,
        previousContentHash: current.sha256,
        contentHash,
        byteSize: input.bytes.byteLength,
        mimeType,
      },
    ).run();
    await source.store.delete(current.object_key).catch(() => undefined);
    return mapResource(updated);
  } catch (error) {
    if (!candidateMayBeLive) await source.store.delete(nextObjectKey).catch(() => undefined);
    throw error;
  }
};

const encodeRfc5987Value = (value: string) => encodeURIComponent(
  value.replace(/[\uD800-\uDFFF]/gu, "\uFFFD"),
).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);

const asciiFilenameFallback = (filename: string) => {
  const normalized = filename.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const ascii = normalized.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const extension = /\.[A-Za-z0-9]{1,16}$/.exec(ascii)?.[0] ?? "";
  const basename = extension ? ascii.slice(0, -extension.length) : ascii;
  return /[A-Za-z0-9]/.test(basename) ? ascii : `download${extension}`;
};

const contentDisposition = (kind: "inline" | "attachment", filename: string | null) => {
  if (!filename) return kind;
  const normalized = normalizeFilename(filename);
  if (!normalized) return kind;
  return `${kind}; filename="${asciiFilenameFallback(normalized)}"; filename*=UTF-8''${encodeRfc5987Value(normalized)}`;
};

export const contentDispositionInline = (filename: string | null) => contentDisposition("inline", filename);

export const contentDispositionAttachment = (filename: string | null) => contentDisposition("attachment", filename);

/** One policy for both the browser MIME and the decision to render it inline. */
export const setResourceContentHeaders = (
  headers: Headers,
  resource: Pick<ResourceRow, "kind" | "mime_type" | "filename">,
) => {
  const sourceMimeType = resource.mime_type ?? headers.get("Content-Type") ?? "";
  const parsed = parseResourceContentType(sourceMimeType);
  let contentType = "application/octet-stream";
  let inline = false;

  // Invalid legacy metadata must not be rescued into a preview by its filename.
  if (parsed) {
    const pdf = isPdfAttachment(resource.mime_type, resource.filename);
    const media = resolvePlayableMediaMimeType(resource.mime_type ? parsed.type : null, resource.filename);
    if (pdf) contentType = "application/pdf";
    else if (media) contentType = resource.mime_type && parsed.type === media ? parsed.header : media;
    else contentType = parsed.header;

    inline = pdf || Boolean(media)
      || (resource.kind === "image" && SUPPORTED_IMAGE_MIME_TYPES.has(parsed.type));
  }

  headers.set("Content-Type", contentType);
  headers.set("Content-Disposition", inline ? contentDispositionInline(resource.filename) : contentDispositionAttachment(resource.filename));
  headers.set("X-Content-Type-Options", "nosniff");
  setSvgResourceSecurityHeaders(headers);
};

/** Builds a 200 or 206 resource blob response with Content-Length, Range, and validator headers. */
export const createResourceBlobResponse = (
  resource: Pick<ResourceRow, "kind" | "mime_type" | "filename" | "byte_size">,
  object: BlobObjectAdapter,
  byteRange: ByteRangeResult,
  options?: {
    defaultCacheControl?: string;
    extraHeaders?: Record<string, string>;
  },
) => {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.has("ETag") && object.httpEtag) {
    headers.set("ETag", object.httpEtag);
  }
  if (!headers.has("Last-Modified") && object.uploaded) {
    headers.set("Last-Modified", object.uploaded.toUTCString());
  }
  if (options?.defaultCacheControl && !headers.has("Cache-Control")) {
    headers.set("Cache-Control", options.defaultCacheControl);
  }
  headers.set("Accept-Ranges", "bytes");
  if (byteRange.kind === "range") {
    const length = object.range?.length ?? byteRange.range.length;
    headers.set("Content-Length", String(length));
    headers.set(
      "Content-Range",
      `bytes ${byteRange.range.offset}-${byteRange.range.offset + length - 1}/${resource.byte_size}`,
    );
  } else {
    headers.set("Content-Length", String(resource.byte_size));
  }
  setResourceContentHeaders(headers, resource);
  if (options?.extraHeaders) {
    for (const [name, value] of Object.entries(options.extraHeaders)) {
      headers.set(name, value);
    }
  }
  const payload = object.responseBlob instanceof Blob ? object.responseBlob : object.body;
  return new Response(payload, {
    headers,
    status: byteRange.kind === "range" ? 206 : 200,
  });
};
