import {
  MAX_EDITABLE_TEXT_BYTES,
  classifyAssetCategory,
  decodeEditableText,
  isEditableTextResource,
  nextAvailableAssetName,
  normalizeAssetName,
  resourceNameKey,
  validateAssetName,
  type AssetCategory,
  type Resource,
  type ResourceFolder,
  type ResourceFolderBreadcrumbItem,
  type ResourceFolderItemsResponse,
  type ResourceFolderTreeItem,
  type ResourceLibraryResponse,
} from "@edgeever/shared";
import { auditStatement } from "./audit";
import type { AppContext } from "./api-context";
import { AppError, isAssetNameConflictError } from "./app-error";
import { createId, isoNow } from "./entity-utils";
import { sha256Bytes } from "./hash-utils";
import { getAuditActor, getWorkspaceId, hasScopes } from "./request-auth";
import {
  createAttachmentResource,
  getResourceRow,
  listUsedAssetNameKeys,
  mapResource,
  mapResourceListItem,
  mapResourceStorageSummary,
  replaceResourceContent,
  type ResourceListRow,
  type ResourceStatsRow,
} from "./resource-service";
import {
  assertResourceFolderAccess,
  canBrowseResourceFolder,
  resolveResourceAccess,
  type ResourceAccess,
} from "./token-resource-access";
import type { DatabaseAdapter } from "./storage-contract";
import { resolveObjectStorage } from "./object-storage";
import { synchronizeRenamedResourceLabels } from "./resource-reference-service";

type ResourceFolderRow = {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  name: string;
  name_key: string;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};
export const mapResourceFolder = (
  row: Pick<ResourceFolderRow, "id" | "workspace_id" | "parent_id" | "name" | "revision" | "created_at" | "updated_at">,
): ResourceFolder => ({
  id: row.id,
  workspaceId: row.workspace_id,
  parentId: row.parent_id,
  name: row.name,
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const folderColumns = `id, workspace_id, parent_id, name, name_key, revision, created_at, updated_at, deleted_at`;

export const getResourceFolderRow = (
  database: DatabaseAdapter,
  workspaceId: string,
  folderId: string,
  includeDeleted = false,
) => database.prepare(
  `SELECT ${folderColumns} FROM resource_folders
   WHERE id = ? AND workspace_id = ?${includeDeleted ? "" : " AND deleted_at IS NULL"}`,
).bind(folderId, workspaceId).first<ResourceFolderRow>();

const requireFolder = async (
  database: DatabaseAdapter,
  workspaceId: string,
  folderId: string,
) => {
  const folder = await getResourceFolderRow(database, workspaceId, folderId);
  if (!folder) throw new AppError("resource_folder_not_found", "Attachment folder not found.", 404);
  return folder;
};

export const getResourceFolderBreadcrumb = async (
  database: DatabaseAdapter,
  workspaceId: string,
  folderId: string,
): Promise<ResourceFolderBreadcrumbItem[]> => {
  const rows = await database.prepare(
    `WITH RECURSIVE path(id, parent_id, name, depth) AS (
       SELECT id, parent_id, name, 0 FROM resource_folders
       WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
       UNION ALL
       SELECT parent.id, parent.parent_id, parent.name, path.depth + 1
       FROM resource_folders parent
       INNER JOIN path ON path.parent_id = parent.id
       WHERE parent.workspace_id = ? AND parent.deleted_at IS NULL
     )
     SELECT id, name FROM path ORDER BY depth DESC`,
  ).bind(folderId, workspaceId, workspaceId).all<ResourceFolderBreadcrumbItem>();
  return rows.results;
};

export const getResourceFolderBreadcrumbs = async (
  database: DatabaseAdapter,
  folderIds: string[],
): Promise<Map<string, ResourceFolderBreadcrumbItem[]>> => {
  const uniqueIds = [...new Set(folderIds.filter(Boolean))];
  const result = new Map<string, ResourceFolderBreadcrumbItem[]>();
  for (const id of uniqueIds) result.set(id, []);
  if (uniqueIds.length === 0) return result;

  const placeholders = uniqueIds.map(() => "?").join(", ");
  const rows = await database.prepare(
    `WITH RECURSIVE path(target_id, workspace_id, id, parent_id, name, depth) AS (
       SELECT id, workspace_id, id, parent_id, name, 0 FROM resource_folders
       WHERE id IN (${placeholders}) AND deleted_at IS NULL
       UNION ALL
       SELECT path.target_id, parent.workspace_id, parent.id, parent.parent_id, parent.name, path.depth + 1
       FROM resource_folders parent
       INNER JOIN path ON path.parent_id = parent.id AND parent.workspace_id = path.workspace_id
       WHERE parent.deleted_at IS NULL
     )
     SELECT target_id, id, name FROM path ORDER BY target_id ASC, depth DESC`,
  ).bind(...uniqueIds).all<ResourceFolderBreadcrumbItem & { target_id: string }>();
  for (const row of rows.results) {
    result.get(row.target_id)?.push({ id: row.id, name: row.name });
  }
  return result;
};

export const listResourceFolderTree = async (
  database: DatabaseAdapter,
  workspaceId: string,
  access: ResourceAccess,
): Promise<ResourceFolderTreeItem[]> => {
  const rows = await database.prepare(
    `SELECT ${folderColumns} FROM resource_folders
     WHERE workspace_id = ? AND deleted_at IS NULL
     ORDER BY name_key ASC, id ASC`,
  ).bind(workspaceId).all<ResourceFolderRow>();
  const visible = rows.results.filter((row) => (
    !access.restricted || access.browseFolderIds.includes(row.id)
  ));
  const byParent = new Map<string | null, ResourceFolderTreeItem[]>();
  const byId = new Map<string, ResourceFolderTreeItem>();
  for (const row of visible) {
    const item = { ...mapResourceFolder(row), children: [] };
    byId.set(row.id, item);
    const siblings = byParent.get(row.parent_id) ?? [];
    siblings.push(item);
    byParent.set(row.parent_id, siblings);
  }
  for (const item of visible) {
    const mapped = byId.get(item.id)!;
    mapped.children = byParent.get(item.id) ?? [];
  }
  return byParent.get(null) ?? [];
};

type ResourceListFilters = {
  folderId?: string | null;
  category?: AssetCategory | null;
  query?: string | null;
  cursor?: string | null;
  limit: number;
};

const encodeCursor = (row: { created_at: string; id: string }) => `${row.created_at}~${row.id}`;
const decodeCursor = (cursor: string | null | undefined) => {
  if (!cursor) return null;
  const split = cursor.lastIndexOf("~");
  if (split <= 0) return null;
  return { createdAt: cursor.slice(0, split), id: cursor.slice(split + 1) };
};

const listResourcesInternal = async (
  database: DatabaseAdapter,
  workspaceId: string,
  access: ResourceAccess,
  filters: ResourceListFilters,
) => {
  const where = ["r.workspace_id = ?", "r.is_deleted = 0"];
  const binds: Array<string | number> = [workspaceId];
  if (access.restricted) {
    const ids = access.readableFolderIds;
    if (ids.length === 0) {
      where.push("0 = 1");
    } else {
      where.push("r.folder_id IN (SELECT value FROM json_each(?))");
      binds.push(JSON.stringify(ids));
    }
  }
  if (filters.folderId) {
    where.push("r.folder_id = ?");
    binds.push(filters.folderId);
  }
  if (filters.category) {
    where.push("r.asset_category = ?");
    binds.push(filters.category);
  }
  if (filters.query?.trim()) {
    where.push("(lower(COALESCE(r.filename, '')) LIKE ? OR lower(COALESCE(m.title, '')) LIKE ?)");
    const term = `%${filters.query.trim().toLowerCase()}%`;
    binds.push(term, term);
  }
  const cursor = decodeCursor(filters.cursor);
  if (cursor) {
    where.push("(r.created_at < ? OR (r.created_at = ? AND r.id < ?))");
    binds.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }
  const rows = await database.prepare(
    `SELECT r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
            r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
            r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
            r.created_at, r.updated_at, m.title AS memo_title, m.excerpt AS memo_excerpt,
            m.is_deleted AS memo_is_deleted
     FROM resources r
     LEFT JOIN memos m ON m.id = r.memo_id
     WHERE ${where.join(" AND ")}
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT ?`,
  ).bind(...binds, filters.limit + 1).all<ResourceListRow>();
  const hasMore = rows.results.length > filters.limit;
  const page = rows.results.slice(0, filters.limit);
  return {
    resources: page.map(mapResourceListItem),
    nextCursor: hasMore && page.length ? encodeCursor(page[page.length - 1]!) : null,
  };
};

const getSummary = async (
  database: DatabaseAdapter,
  workspaceId: string,
  access: ResourceAccess,
) => {
  const binds: string[] = [workspaceId];
  let accessFilter = "";
  if (access.restricted) {
    if (access.readableFolderIds.length === 0) {
      accessFilter = "AND 0 = 1";
    } else {
      accessFilter = "AND r.folder_id IN (SELECT value FROM json_each(?))";
      binds.push(JSON.stringify(access.readableFolderIds));
    }
  }
  const row = await database.prepare(
    `SELECT COUNT(*) AS total_count, COALESCE(SUM(r.byte_size), 0) AS total_bytes,
            COALESCE(SUM(CASE WHEN r.asset_category = 'image' THEN 1 ELSE 0 END), 0) AS image_count,
            COALESCE(SUM(CASE WHEN r.kind = 'attachment' THEN 1 ELSE 0 END), 0) AS attachment_count,
            COALESCE(SUM(CASE WHEN r.asset_category = 'document' THEN 1 ELSE 0 END), 0) AS document_count,
            COALESCE(SUM(CASE WHEN r.asset_category = 'other' THEN 1 ELSE 0 END), 0) AS other_count
     FROM resources r
     WHERE r.workspace_id = ? AND r.is_deleted = 0 ${accessFilter}`,
  ).bind(...binds).first<ResourceStatsRow>();
  return mapResourceStorageSummary(row);
};

export const listAssetLibrary = async (
  database: DatabaseAdapter,
  workspaceId: string,
  access: ResourceAccess,
  filters: ResourceListFilters,
): Promise<ResourceLibraryResponse> => {
  const page = await listResourcesInternal(database, workspaceId, access, filters);
  if (filters.cursor) return page;
  return { ...page, summary: await getSummary(database, workspaceId, access) };
};

export const listResourceFolderItems = async (
  database: DatabaseAdapter,
  workspaceId: string,
  folderId: string,
  access: ResourceAccess,
  filters: Omit<ResourceListFilters, "folderId">,
): Promise<ResourceFolderItemsResponse> => {
  const folder = await requireFolder(database, workspaceId, folderId);
  if (!canBrowseResourceFolder(access, folder.id)) {
    assertResourceFolderAccess(access, "read", folder.id, "browse this folder");
  }
  const [folders, page, breadcrumb] = await Promise.all([
    database.prepare(
      `SELECT ${folderColumns} FROM resource_folders
       WHERE workspace_id = ? AND parent_id = ? AND deleted_at IS NULL
       ORDER BY name_key ASC, id ASC`,
    ).bind(workspaceId, folder.id).all<ResourceFolderRow>(),
    listResourcesInternal(database, workspaceId, access, { ...filters, folderId: folder.id }),
    getResourceFolderBreadcrumb(database, workspaceId, folder.id),
  ]);
  return {
    folder: mapResourceFolder(folder),
    breadcrumb,
    folders: folders.results
      .filter((item) => !access.restricted || access.browseFolderIds.includes(item.id))
      .map(mapResourceFolder),
    resources: page.resources,
    nextCursor: page.nextCursor,
  };
};

const assertNameAvailable = async (
  database: DatabaseAdapter,
  workspaceId: string,
  parentId: string,
  name: string,
  except?: { resourceId?: string; folderId?: string },
) => {
  const key = resourceNameKey(name);
  const [folder, resource] = await Promise.all([
    database.prepare(
      `SELECT id FROM resource_folders
       WHERE workspace_id = ? AND parent_id = ? AND name_key = ? AND deleted_at IS NULL
         AND (? IS NULL OR id <> ?) LIMIT 1`,
    ).bind(workspaceId, parentId, key, except?.folderId ?? null, except?.folderId ?? null).first<{ id: string }>(),
    database.prepare(
      `SELECT id FROM resources
       WHERE workspace_id = ? AND folder_id = ? AND name_key = ? AND is_deleted = 0
         AND (? IS NULL OR id <> ?) LIMIT 1`,
    ).bind(workspaceId, parentId, key, except?.resourceId ?? null, except?.resourceId ?? null).first<{ id: string }>(),
  ]);
  return !folder && !resource;
};

const nameConflictError = async (
  database: DatabaseAdapter,
  workspaceId: string,
  parentId: string,
  name: string,
  currentName?: string | null,
) => {
  const usedNames = await listUsedAssetNameKeys(database, workspaceId, parentId);
  if (currentName) usedNames.delete(resourceNameKey(currentName));
  return new AppError(
    "asset_name_conflict",
    "A file or folder with this name already exists here.",
    409,
    { suggestedName: nextAvailableAssetName(name, usedNames) },
  );
};

const mutateAssetName = async <T>(
  database: DatabaseAdapter,
  workspaceId: string,
  parentId: string,
  name: string,
  mutation: () => Promise<T>,
  currentName?: string | null,
): Promise<T> => {
  try {
    return await mutation();
  } catch (error) {
    if (!isAssetNameConflictError(error)) throw error;
    throw await nameConflictError(database, workspaceId, parentId, name, currentName);
  }
};

export const createResourceFolder = async (
  context: AppContext,
  input: { name: string; parentId: string },
): Promise<ResourceFolder> => {
  const database = context.env.storage.db;
  const workspaceId = getWorkspaceId(context);
  const access = await resolveResourceAccess(
    database,
    workspaceId,
    context.get("auth").resourceAccess,
    context.get("auth").resourceAccessLevel,
  );
  const parent = await requireFolder(database, workspaceId, input.parentId);
  assertResourceFolderAccess(access, "write", parent.id, "create a folder");
  const nameError = validateAssetName(input.name);
  if (nameError) throw new AppError("invalid_asset_name", nameError, 400);
  const name = normalizeAssetName(input.name);
  if (!await assertNameAvailable(database, workspaceId, parent.id, name)) {
    throw await nameConflictError(database, workspaceId, parent.id, name);
  }
  const now = isoNow();
  const id = createId("rf");
  await mutateAssetName(database, workspaceId, parent.id, name, () => database.batch([
    database.prepare(
      `INSERT INTO resource_folders (
         id, workspace_id, parent_id, name, name_key, revision, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    ).bind(id, workspaceId, parent.id, name, resourceNameKey(name), now, now),
    auditStatement(database, getAuditActor(context).actorType, getAuditActor(context).actorId,
      "resource_folder.create", "resource_folder", id, { parentId: parent.id, name }),
  ]));
  return mapResourceFolder(await requireFolder(database, workspaceId, id));
};

export const renameResourceFolder = async (
  context: AppContext,
  folderId: string,
  requestedName: string,
): Promise<ResourceFolder> => {
  const database = context.env.storage.db;
  const workspaceId = getWorkspaceId(context);
  const folder = await requireFolder(database, workspaceId, folderId);
  if (!folder.parent_id) throw new AppError("resource_root_immutable", "The attachment root cannot be renamed.", 400);
  const access = await resolveResourceAccess(database, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "write", folder.id, "rename this folder");
  const nameError = validateAssetName(requestedName);
  if (nameError) throw new AppError("invalid_asset_name", nameError, 400);
  const name = normalizeAssetName(requestedName);
  if (!await assertNameAvailable(database, workspaceId, folder.parent_id, name, { folderId })) {
    throw await nameConflictError(database, workspaceId, folder.parent_id, name, folder.name);
  }
  const now = isoNow();
  await mutateAssetName(database, workspaceId, folder.parent_id, name, () => database.batch([
    database.prepare(
      `UPDATE resource_folders SET name = ?, name_key = ?, revision = revision + 1, updated_at = ?
       WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`,
    ).bind(name, resourceNameKey(name), now, folderId, workspaceId),
    auditStatement(database, getAuditActor(context).actorType, getAuditActor(context).actorId,
      "resource_folder.rename", "resource_folder", folderId, { previousName: folder.name, name }),
  ]), folder.name);
  return mapResourceFolder(await requireFolder(database, workspaceId, folderId));
};

export const deleteResourceFolder = async (context: AppContext, folderId: string) => {
  const database = context.env.storage.db;
  const workspaceId = getWorkspaceId(context);
  const folder = await requireFolder(database, workspaceId, folderId);
  if (!folder.parent_id) throw new AppError("resource_root_immutable", "The attachment root cannot be deleted.", 400);
  const access = await resolveResourceAccess(database, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "write", folder.id, "delete this folder");
  const [child, resource] = await Promise.all([
    database.prepare(
      `SELECT id FROM resource_folders WHERE workspace_id = ? AND parent_id = ? AND deleted_at IS NULL LIMIT 1`,
    ).bind(workspaceId, folderId).first<{ id: string }>(),
    database.prepare(
      `SELECT id FROM resources WHERE workspace_id = ? AND folder_id = ? AND is_deleted = 0 LIMIT 1`,
    ).bind(workspaceId, folderId).first<{ id: string }>(),
  ]);
  if (child || resource) {
    throw new AppError("resource_folder_not_empty", "Only empty folders can be deleted.", 409);
  }
  const now = isoNow();
  await database.batch([
    database.prepare(
      `UPDATE resource_folders SET deleted_at = ?, updated_at = ?, revision = revision + 1
       WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`,
    ).bind(now, now, folderId, workspaceId),
    database.prepare("DELETE FROM asset_shares WHERE folder_id = ? AND workspace_id = ?").bind(folderId, workspaceId),
    database.prepare("DELETE FROM internal_asset_shares WHERE folder_id = ? AND workspace_id = ?").bind(folderId, workspaceId),
    auditStatement(database, getAuditActor(context).actorType, getAuditActor(context).actorId,
      "resource_folder.delete", "resource_folder", folderId, { name: folder.name }),
  ]);
};

export const renameResource = async (
  context: AppContext,
  resourceId: string,
  requestedName: string,
): Promise<Resource> => {
  const database = context.env.storage.db;
  const workspaceId = getWorkspaceId(context);
  const resource = await getResourceRow(database, workspaceId, resourceId);
  if (!resource) throw new AppError("not_found", "Resource not found", 404);
  const access = await resolveResourceAccess(database, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "write", resource.folder_id, "rename this resource");
  const nameError = validateAssetName(requestedName);
  if (nameError) throw new AppError("invalid_asset_name", nameError, 400);
  const filename = normalizeAssetName(requestedName);
  if (!await assertNameAvailable(database, workspaceId, resource.folder_id, filename, { resourceId })) {
    throw await nameConflictError(
      database,
      workspaceId,
      resource.folder_id,
      filename,
      resource.filename,
    );
  }
  const now = isoNow();
  await mutateAssetName(database, workspaceId, resource.folder_id, filename, () => database.batch([
    database.prepare(
      `UPDATE resources SET filename = ?, name_key = ?, asset_category = ?, revision = revision + 1, updated_at = ?
       WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
    ).bind(filename, resourceNameKey(filename), classifyAssetCategory(resource.mime_type, filename), now, resourceId, workspaceId),
    auditStatement(database, getAuditActor(context).actorType, getAuditActor(context).actorId,
      "resource.rename", "resource", resourceId, { previousFilename: resource.filename, filename }),
  ]), resource.filename);
  await synchronizeRenamedResourceLabels(database, resourceId, filename);
  const updated = await getResourceRow(database, workspaceId, resourceId);
  if (!updated) throw new AppError("not_found", "Resource not found", 404);
  return mapResource(updated);
};

export const deleteResourceEntry = async (context: AppContext, resourceId: string) => {
  const database = context.env.storage.db;
  const workspaceId = getWorkspaceId(context);
  const resource = await getResourceRow(database, workspaceId, resourceId, true);
  if (!resource) throw new AppError("not_found", "Resource not found", 404);
  if (resource.is_deleted) return;
  const access = await resolveResourceAccess(database, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "write", resource.folder_id, "delete this resource");
  const references = await database.prepare(
    `SELECT m.id, m.title, m.notebook_id, m.updated_at, m.is_deleted
     FROM memo_resource_references ref
     INNER JOIN memos m ON m.id = ref.memo_id
     WHERE ref.resource_id = ? AND m.workspace_id = ?
     ORDER BY m.updated_at DESC, m.id`,
  ).bind(resourceId, workspaceId).all<{
    id: string;
    title: string | null;
    notebook_id: string;
    updated_at: string;
    is_deleted: number;
  }>();
  if (references.results.length > 0) {
    const auth = context.get("auth");
    const activeReferences = references.results.filter((memo) => memo.is_deleted === 0);
    const canRevealMemoReferences =
      auth.kind === "user"
      || (auth.notebookAccess == null && hasScopes(auth, ["read:memos"]));
    throw new AppError(
      "resource_in_use",
      `This file is referenced by ${references.results.length} note(s).`,
      409,
      {
        resourceId,
        memoReferenceCount: references.results.length,
        ...(canRevealMemoReferences && activeReferences.length > 0 ? {
          memoReferences: activeReferences.map((memo) => ({
            id: memo.id,
            title: memo.title,
            notebookId: memo.notebook_id,
          })),
        } : {}),
      },
    );
  }
  const now = isoNow();
  await database.batch([
    database.prepare(
      `UPDATE resources SET is_deleted = 1, deleted_at = ?, updated_at = ?, revision = revision + 1
       WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
    ).bind(now, now, resourceId, workspaceId),
    database.prepare("DELETE FROM asset_shares WHERE resource_id = ? AND workspace_id = ?").bind(resourceId, workspaceId),
    database.prepare("DELETE FROM internal_asset_shares WHERE resource_id = ? AND workspace_id = ?").bind(resourceId, workspaceId),
    auditStatement(database, getAuditActor(context).actorType, getAuditActor(context).actorId,
      "resource.delete", "resource", resourceId, { filename: resource.filename, byteSize: resource.byte_size }),
  ]);
  // The row is already unreachable. A failed object cleanup leaves an orphan
  // that a later garbage-collection pass can remove, never a live row whose
  // bytes were deleted first.
  const source = await resolveObjectStorage(context.env, resource.storage_config_id);
  await source.store.delete(resource.object_key).catch((error) => {
    console.error("EdgeEver failed to delete an unreferenced resource object", {
      resourceId,
      objectKey: resource.object_key,
      error,
    });
  });
};

const isFolderDescendant = async (
  database: DatabaseAdapter,
  workspaceId: string,
  folderId: string,
  possibleDescendantId: string,
) => {
  const row = await database.prepare(
    `WITH RECURSIVE descendants(id) AS (
       SELECT id FROM resource_folders WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
       UNION
       SELECT child.id FROM resource_folders child
       INNER JOIN descendants parent ON child.parent_id = parent.id
       WHERE child.workspace_id = ? AND child.deleted_at IS NULL
     )
     SELECT 1 AS found FROM descendants WHERE id = ? LIMIT 1`,
  ).bind(folderId, workspaceId, workspaceId, possibleDescendantId).first<{ found: number }>();
  return Boolean(row);
};

export const moveAssetEntries = async (
  context: AppContext,
  input: { resourceIds: string[]; folderIds: string[]; targetFolderId: string },
) => {
  const database = context.env.storage.db;
  const workspaceId = getWorkspaceId(context);
  const target = await requireFolder(database, workspaceId, input.targetFolderId);
  const access = await resolveResourceAccess(database, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "write", target.id, "move items into this folder");
  const usedNames = await listUsedAssetNameKeys(database, workspaceId, target.id);
  const statements = [];
  const now = isoNow();
  for (const resourceId of input.resourceIds) {
    const resource = await getResourceRow(database, workspaceId, resourceId);
    if (!resource) throw new AppError("not_found", `Resource ${resourceId} not found`, 404);
    assertResourceFolderAccess(access, "write", resource.folder_id, "move this resource");
    if (resource.folder_id === target.id) continue;
    const name = nextAvailableAssetName(resource.filename || resourceId, usedNames);
    usedNames.add(resourceNameKey(name));
    statements.push(database.prepare(
      `UPDATE resources SET folder_id = ?, filename = ?, name_key = ?, revision = revision + 1, updated_at = ?
       WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
    ).bind(target.id, name, resourceNameKey(name), now, resourceId, workspaceId));
  }
  for (const folderId of input.folderIds) {
    const folder = await requireFolder(database, workspaceId, folderId);
    if (!folder.parent_id) throw new AppError("resource_root_immutable", "The attachment root cannot be moved.", 400);
    if (folder.id === target.id || await isFolderDescendant(database, workspaceId, folder.id, target.id)) {
      throw new AppError("resource_folder_cycle", "A folder cannot be moved into itself or a descendant.", 409);
    }
    assertResourceFolderAccess(access, "write", folder.id, "move this folder");
    if (folder.parent_id === target.id) continue;
    const name = nextAvailableAssetName(folder.name, usedNames);
    usedNames.add(resourceNameKey(name));
    statements.push(database.prepare(
      `UPDATE resource_folders SET parent_id = ?, name = ?, name_key = ?, revision = revision + 1, updated_at = ?
       WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`,
    ).bind(target.id, name, resourceNameKey(name), now, folderId, workspaceId));
  }
  statements.push(auditStatement(database, getAuditActor(context).actorType, getAuditActor(context).actorId,
    "resource.move", "resource_folder", target.id, {
      resourceIds: input.resourceIds,
      folderIds: input.folderIds,
    }));
  try {
    await database.batch(statements);
  } catch (error) {
    if (!isAssetNameConflictError(error)) throw error;
    throw new AppError("asset_name_conflict", "A file or folder with this name already exists here.", 409);
  }
};

export const readEditableResourceContent = async (context: AppContext, resourceId: string) => {
  const workspaceId = getWorkspaceId(context);
  let resource = await getResourceRow(context.env.storage.db, workspaceId, resourceId);
  if (!resource) throw new AppError("not_found", "Resource not found", 404);
  const access = await resolveResourceAccess(context.env.storage.db, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "read", resource.folder_id, "open this resource");
  if (!isEditableTextResource(resource.mime_type, resource.filename)) {
    throw new AppError("resource_not_editable", "This file type cannot be edited as text.", 415);
  }
  if (resource.byte_size > MAX_EDITABLE_TEXT_BYTES) {
    throw new AppError("resource_too_large_to_edit", "Text editing is limited to 20 MiB.", 413);
  }
  const source = await resolveObjectStorage(context.env, resource.storage_config_id);
  const object = await source.store.get(resource.object_key);
  if (!object) throw new AppError("not_found", "Resource object not found", 404);
  const bytes = new Uint8Array(await (object.responseBlob ?? new Response(object.body)).arrayBuffer());
  const decoded = decodeEditableText(
    bytes,
    resource.filename,
    resource.mime_type,
  );
  let contentHash = resource.sha256;
  if (!contentHash) {
    // Multipart uploads intentionally avoid hashing the whole object during
    // commit. Editable text is capped at 20 MiB, so compute the checksum when
    // the file is first opened and persist it for subsequent CAS saves.
    contentHash = await sha256Bytes(bytes);
    const now = isoNow();
    await context.env.storage.db.prepare(
      `UPDATE resources SET sha256 = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ? AND is_deleted = 0 AND sha256 IS NULL`,
    ).bind(contentHash, now, resource.id, workspaceId).run();
    resource = { ...resource, sha256: contentHash, updated_at: now };
  }
  return { resource: mapResource(resource), ...decoded, maxBytes: MAX_EDITABLE_TEXT_BYTES, etag: contentHash };
};

export const saveEditableResourceContent = async (
  context: AppContext,
  resourceId: string,
  expectedContentHash: string,
  bytes: Uint8Array,
) => {
  const workspaceId = getWorkspaceId(context);
  const current = await getResourceRow(context.env.storage.db, workspaceId, resourceId);
  if (!current) throw new AppError("not_found", "Resource not found", 404);
  const access = await resolveResourceAccess(context.env.storage.db, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "write", current.folder_id, "edit this resource");
  if (!isEditableTextResource(current.mime_type, current.filename)) {
    throw new AppError("resource_not_editable", "This file type cannot be edited as text.", 415);
  }
  decodeEditableText(bytes, current.filename, current.mime_type);
  return replaceResourceContent(context, {
    resourceId,
    expectedContentHash,
    filename: current.filename || resourceId,
    preserveFilename: true,
    mimeType: current.mime_type || "text/plain",
    bytes,
    actor: getAuditActor(context),
    allowEmptyContent: true,
  });
};

export const createTextResource = async (
  context: AppContext,
  input: { folderId: string; filename: string; bytes: Uint8Array },
) => {
  const workspaceId = getWorkspaceId(context);
  const nameError = validateAssetName(input.filename);
  if (nameError) throw new AppError("invalid_asset_name", nameError, 400);
  const access = await resolveResourceAccess(context.env.storage.db, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "write", input.folderId, "create a text file");
  decodeEditableText(input.bytes, input.filename, "text/plain");
  return createAttachmentResource(context, {
    workspaceId,
    folderId: input.folderId,
    filename: input.filename,
    mimeType: "text/plain",
    bytes: input.bytes,
    actor: getAuditActor(context),
    allowEmptyContent: true,
  });
};
