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
  type AssetSearchHit,
  type AssetSearchHitAssetType,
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
  INTERNAL_WHITEBOARD_RESOURCE_BINDS,
  INTERNAL_WHITEBOARD_RESOURCE_FILTER,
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
import { deleteStoredObjects, resolveObjectStorage } from "./object-storage";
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
  const where = ["r.workspace_id = ?", "r.is_deleted = 0", INTERNAL_WHITEBOARD_RESOURCE_FILTER];
  const binds: Array<string | number> = [workspaceId, ...INTERNAL_WHITEBOARD_RESOURCE_BINDS];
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
     LEFT JOIN memo_contents mc ON mc.memo_id = m.id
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
  const binds: Array<string | number> = [workspaceId, ...INTERNAL_WHITEBOARD_RESOURCE_BINDS];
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
     LEFT JOIN memos m ON m.id = r.memo_id
     LEFT JOIN memo_contents mc ON mc.memo_id = m.id
     WHERE r.workspace_id = ? AND r.is_deleted = 0 AND ${INTERNAL_WHITEBOARD_RESOURCE_FILTER} ${accessFilter}`,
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

const MAX_ASSET_SEARCH_HITS_PER_ROOT = 50;
const MAX_ASSET_SEARCH_HITS_TOTAL = 500;
const MAX_ASSET_SEARCH_FOLDER_DEPTH = 64;
const MAX_ASSET_SEARCH_BREADCRUMB_BATCH = 80;

export type AssetSearchHitRoot = { key: string; workspaceId: string; folderId: string };

type AssetSearchHitRow = {
  root_key: string;
  root_folder_id: string;
  target_type: "resource" | "folder";
  target_id: string;
  parent_folder_id: string | null;
  name: string | null;
  mime_type: string | null;
  byte_size: number | null;
};

const assetSearchHitType = (input: {
  mimeType: string | null;
  filename: string | null;
}): AssetSearchHitAssetType => {
  const mime = input.mimeType?.toLowerCase() ?? "";
  const name = input.filename?.toLowerCase() ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (mime.startsWith("text/") || /\.(?:md|txt|csv|json|xml|html?)$/.test(name)) return "text";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "file";
};

const loadAssetSearchBreadcrumbs = async (
  database: DatabaseAdapter,
  folderIds: Array<string | null | undefined>,
): Promise<Map<string, ResourceFolderBreadcrumbItem[]>> => {
  const ids = [...new Set(folderIds.filter((value): value is string => Boolean(value)))];
  const paths = new Map<string, ResourceFolderBreadcrumbItem[]>();
  for (let index = 0; index < ids.length; index += MAX_ASSET_SEARCH_BREADCRUMB_BATCH) {
    const batch = ids.slice(index, index + MAX_ASSET_SEARCH_BREADCRUMB_BATCH);
    const batchPaths = await getResourceFolderBreadcrumbs(database, batch);
    for (const [id, path] of batchPaths) paths.set(id, path);
  }
  return paths;
};

/**
 * Searches files and folders below the given roots. Hits only carry paths below
 * their root, so a shared folder never leaks the folders above it.
 */
export const listAssetFolderSearchHits = async (
  database: DatabaseAdapter,
  input: {
    query: string;
    roots: AssetSearchHitRoot[];
    matchMemoTitle?: boolean;
    readableFolderIds?: string[] | null;
    limitPerRoot?: number;
    limitTotal?: number;
  },
): Promise<Map<string, AssetSearchHit[]>> => {
  const query = input.query.trim().toLocaleLowerCase();
  const roots = input.roots.filter((root) => root.folderId);
  if (!query || roots.length === 0) return new Map();
  const limitPerRoot = Math.min(
    Math.max(Math.trunc(input.limitPerRoot ?? MAX_ASSET_SEARCH_HITS_PER_ROOT), 1),
    MAX_ASSET_SEARCH_HITS_TOTAL,
  );
  const limitTotal = Math.min(
    Math.max(Math.trunc(input.limitTotal ?? MAX_ASSET_SEARCH_HITS_TOTAL), limitPerRoot),
    MAX_ASSET_SEARCH_HITS_TOTAL,
  );
  const readable = input.readableFolderIds ?? null;
  const readableFilter = readable ? "IN (SELECT value FROM json_each(?))" : null;

  const binds: string[] = [JSON.stringify(roots), query];
  if (readableFilter) binds.push(JSON.stringify(readable));
  if (input.matchMemoTitle) binds.push(query);
  binds.push(query);
  if (readableFilter) binds.push(JSON.stringify(readable));

  const result = await database.prepare(
    `WITH RECURSIVE
       roots(root_key, workspace_id, folder_id) AS (
         SELECT json_extract(value, '$.key'),
                json_extract(value, '$.workspaceId'),
                json_extract(value, '$.folderId')
         FROM json_each(?)
       ),
       folder_tree(root_key, workspace_id, root_folder_id, folder_id, depth) AS (
         SELECT roots.root_key, roots.workspace_id, roots.folder_id, roots.folder_id, 0
         FROM roots
         INNER JOIN resource_folders f
           ON f.id = roots.folder_id AND f.workspace_id = roots.workspace_id AND f.deleted_at IS NULL
         UNION ALL
         SELECT tree.root_key, tree.workspace_id, tree.root_folder_id, child.id, tree.depth + 1
         FROM folder_tree tree
         INNER JOIN resource_folders child
           ON child.parent_id = tree.folder_id AND child.workspace_id = tree.workspace_id
         WHERE child.deleted_at IS NULL AND tree.depth < ${MAX_ASSET_SEARCH_FOLDER_DEPTH}
       ),
       folder_matches AS (
         SELECT tree.root_key, tree.root_folder_id, tree.folder_id,
                'folder' AS target_type, f.id AS target_id, f.parent_id AS parent_folder_id,
                f.name AS name, NULL AS mime_type, NULL AS byte_size, f.name_key
         FROM folder_tree tree
         INNER JOIN resource_folders f
           ON f.id = tree.folder_id
          AND f.workspace_id = tree.workspace_id
         WHERE tree.depth > 0
           AND f.deleted_at IS NULL
           AND instr(lower(COALESCE(f.name, '')), ?) > 0
           ${readableFilter ? `AND f.id ${readableFilter}` : ""}
       ),
       matches AS (
         SELECT tree.root_key, tree.root_folder_id, 'resource' AS target_type,
                r.id AS target_id, r.folder_id AS parent_folder_id,
                r.filename AS name, r.mime_type, r.byte_size, r.name_key
         FROM folder_tree tree
         INNER JOIN resources r
           ON r.workspace_id = tree.workspace_id
          AND r.folder_id = tree.folder_id
          AND r.is_deleted = 0
         ${input.matchMemoTitle ? "LEFT JOIN memos m ON m.id = r.memo_id" : ""}
         WHERE (${input.matchMemoTitle
           ? "instr(lower(COALESCE(r.filename, '')), ?) > 0 OR instr(lower(COALESCE(m.title, '')), ?) > 0"
           : "instr(lower(COALESCE(r.filename, '')), ?) > 0"})
           ${readableFilter ? `AND r.folder_id ${readableFilter}` : ""}
         UNION ALL
         SELECT folder_matches.root_key, folder_matches.root_folder_id, folder_matches.target_type,
                folder_matches.target_id, folder_matches.parent_folder_id,
                folder_matches.name, folder_matches.mime_type, folder_matches.byte_size,
                folder_matches.name_key
         FROM folder_matches
       ),
       ranked AS (
         SELECT matches.*,
                ROW_NUMBER() OVER (
                  PARTITION BY matches.root_key
                  ORDER BY matches.name_key ASC, matches.target_id ASC
                ) AS hit_rank
         FROM matches
       )
     SELECT root_key, root_folder_id, target_type, target_id, parent_folder_id, name, mime_type, byte_size
     FROM ranked
     WHERE hit_rank <= ${limitPerRoot}
     ORDER BY root_key ASC, hit_rank ASC
     LIMIT ${limitTotal}`,
  ).bind(...binds).all<AssetSearchHitRow>();

  const paths = await loadAssetSearchBreadcrumbs(database, result.results.map((row) => row.parent_folder_id));
  const grouped = new Map<string, AssetSearchHit[]>();
  for (const row of result.results) {
    const path = row.parent_folder_id ? paths.get(row.parent_folder_id) ?? [] : [];
    const rootIndex = path.findIndex((item) => item.id === row.root_folder_id);
    // A path that does not contain the root must not fall back to the full
    // breadcrumb, or ancestors above the searched folder would leak.
    const relativeFolders = rootIndex >= 0 ? path.slice(rootIndex + 1).map((item) => item.name) : [];
    const isFolder = row.target_type === "folder";
    const title = row.name || row.target_id;
    const hits = grouped.get(row.root_key) ?? [];
    if (hits.length >= limitPerRoot) continue;
    hits.push({
      id: row.target_id,
      targetType: row.target_type,
      resourceId: isFolder ? null : row.target_id,
      title,
      folderId: row.parent_folder_id,
      relativePath: [...relativeFolders, title].join(" / "),
      folderPath: relativeFolders.join(" / "),
      mimeType: isFolder ? null : row.mime_type,
      byteSize: isFolder ? null : row.byte_size,
      assetType: isFolder ? "folder" : assetSearchHitType({ mimeType: row.mime_type, filename: row.name }),
    });
    grouped.set(row.root_key, hits);
  }
  return grouped;
};

export const listFolderSearchHits = async (
  database: DatabaseAdapter,
  workspaceId: string,
  folderId: string,
  access: ResourceAccess,
  input: { query?: string | null; limit?: number },
): Promise<AssetSearchHit[]> => {
  const folder = await requireFolder(database, workspaceId, folderId);
  if (!canBrowseResourceFolder(access, folder.id)) {
    assertResourceFolderAccess(access, "read", folder.id, "search this folder");
  }
  const query = input.query?.trim() ?? "";
  if (!query) return [];
  const hits = await listAssetFolderSearchHits(database, {
    query,
    roots: [{ key: "root", workspaceId, folderId: folder.id }],
    // Attachment search has always matched source note titles as well.
    matchMemoTitle: true,
    readableFolderIds: access.restricted ? access.readableFolderIds : null,
    limitPerRoot: input.limit,
  });
  return hits.get("root") ?? [];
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

const resourceInUseError = async (
  context: AppContext,
  database: DatabaseAdapter,
  workspaceId: string,
  resourceId: string,
) => {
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
  if (references.results.length === 0) return null;

  const auth = context.get("auth");
  const activeReferences = references.results.filter((memo) => memo.is_deleted === 0);
  const canRevealMemoReferences =
    auth.kind === "user"
    || (auth.notebookAccess == null && hasScopes(auth, ["read:memos"]));
  return new AppError(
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
};

const activeResourceFolderSubtreeCte = `WITH RECURSIVE subtree(id) AS (
  SELECT id FROM resource_folders
  WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
  UNION ALL
  SELECT child.id
  FROM resource_folders child
  INNER JOIN subtree parent ON child.parent_id = parent.id
  WHERE child.workspace_id = ? AND child.deleted_at IS NULL
)`;

export const deleteResourceFolder = async (context: AppContext, folderId: string) => {
  const database = context.env.storage.db;
  const workspaceId = getWorkspaceId(context);
  const folder = await requireFolder(database, workspaceId, folderId);
  if (!folder.parent_id) throw new AppError("resource_root_immutable", "The attachment root cannot be deleted.", 400);
  const access = await resolveResourceAccess(database, workspaceId,
    context.get("auth").resourceAccess, context.get("auth").resourceAccessLevel);
  assertResourceFolderAccess(access, "write", folder.id, "delete this folder");

  const now = isoNow();
  const actor = getAuditActor(context);
  const results = await database.batch([
    database.prepare(
      `${activeResourceFolderSubtreeCte}
       UPDATE resources
       SET is_deleted = 1, deleted_at = ?, updated_at = ?, revision = revision + 1
       WHERE workspace_id = ? AND is_deleted = 0
         AND folder_id IN (SELECT id FROM subtree)
         AND NOT EXISTS (
           SELECT 1
           FROM resources blocked_resource
           INNER JOIN memo_resource_references ref ON ref.resource_id = blocked_resource.id
           INNER JOIN memos blocked_memo ON blocked_memo.id = ref.memo_id
           WHERE blocked_resource.workspace_id = ?
             AND blocked_memo.workspace_id = blocked_resource.workspace_id
             AND blocked_resource.is_deleted = 0
             AND blocked_resource.folder_id IN (SELECT id FROM subtree)
         )`,
    ).bind(folderId, workspaceId, workspaceId, now, now, workspaceId, workspaceId),
    database.prepare(
      `${activeResourceFolderSubtreeCte}
       DELETE FROM asset_shares
       WHERE workspace_id = ?
         AND (
           folder_id IN (SELECT id FROM subtree)
           OR resource_id IN (
             SELECT resource.id FROM resources resource
             WHERE resource.workspace_id = ?
               AND resource.folder_id IN (SELECT id FROM subtree)
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM resources active_resource
           WHERE active_resource.workspace_id = ?
             AND active_resource.is_deleted = 0
             AND active_resource.folder_id IN (SELECT id FROM subtree)
         )`,
    ).bind(folderId, workspaceId, workspaceId, workspaceId, workspaceId, workspaceId),
    database.prepare(
      `${activeResourceFolderSubtreeCte}
       DELETE FROM internal_asset_shares
       WHERE workspace_id = ?
         AND (
           folder_id IN (SELECT id FROM subtree)
           OR resource_id IN (
             SELECT resource.id FROM resources resource
             WHERE resource.workspace_id = ?
               AND resource.folder_id IN (SELECT id FROM subtree)
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM resources active_resource
           WHERE active_resource.workspace_id = ?
             AND active_resource.is_deleted = 0
             AND active_resource.folder_id IN (SELECT id FROM subtree)
         )`,
    ).bind(folderId, workspaceId, workspaceId, workspaceId, workspaceId, workspaceId),
    database.prepare(
      `${activeResourceFolderSubtreeCte}
       UPDATE resource_folders
       SET deleted_at = ?, updated_at = ?, revision = revision + 1
       WHERE workspace_id = ? AND deleted_at IS NULL
         AND id IN (SELECT id FROM subtree)
         AND NOT EXISTS (
           SELECT 1 FROM resources active_resource
           WHERE active_resource.workspace_id = ?
             AND active_resource.is_deleted = 0
             AND active_resource.folder_id IN (SELECT id FROM subtree)
         )`,
    ).bind(folderId, workspaceId, workspaceId, now, now, workspaceId, workspaceId),
    database.prepare(
      `INSERT INTO audit_events (
         id, actor_type, actor_id, action, entity_type, entity_id, metadata_json, created_at
       )
       SELECT ?, ?, ?, 'resource_folder.delete', 'resource_folder', ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM resource_folders
         WHERE id = ? AND workspace_id = ? AND deleted_at = ?
       )`,
    ).bind(
      createId("audit"),
      actor.actorType,
      actor.actorId,
      folderId,
      JSON.stringify({ name: folder.name }),
      now,
      folderId,
      workspaceId,
      now,
    ),
  ]);

  if (Number(results[3]?.meta.changes ?? 0) === 0) {
    const blocked = await database.prepare(
      `${activeResourceFolderSubtreeCte}
       SELECT resource.id
       FROM resources resource
       INNER JOIN memo_resource_references ref ON ref.resource_id = resource.id
       INNER JOIN memos memo ON memo.id = ref.memo_id
       WHERE resource.workspace_id = ?
         AND memo.workspace_id = resource.workspace_id
         AND resource.is_deleted = 0
         AND resource.folder_id IN (SELECT id FROM subtree)
       LIMIT 1`,
    ).bind(folderId, workspaceId, workspaceId, workspaceId).first<{ id: string }>();
    if (blocked) {
      const error = await resourceInUseError(context, database, workspaceId, blocked.id);
      if (error) throw error;
      throw new AppError(
        "resource_in_use",
        "This file is referenced by a note.",
        409,
        { resourceId: blocked.id },
      );
    }
    if (await getResourceFolderRow(database, workspaceId, folderId)) {
      throw new AppError("resource_conflict", "Attachment folder changed during deletion.", 409);
    }
    return;
  }

  const deletedResources = await database.prepare(
    `WITH RECURSIVE subtree(id) AS (
       SELECT id FROM resource_folders
       WHERE id = ? AND workspace_id = ?
       UNION ALL
       SELECT child.id
       FROM resource_folders child
       INNER JOIN subtree parent ON child.parent_id = parent.id
       WHERE child.workspace_id = ?
     )
     SELECT resource.id, resource.object_key, resource.storage_config_id
     FROM resources resource
     INNER JOIN subtree ON subtree.id = resource.folder_id
     WHERE resource.workspace_id = ?
       AND resource.is_deleted = 1
       AND resource.deleted_at = ?`,
  ).bind(folderId, workspaceId, workspaceId, workspaceId, now)
    .all<{ id: string; object_key: string; storage_config_id: string }>();
  if (deletedResources.results.length > 0) {
    // The rows are already unreachable, so a storage cleanup failure never
    // leaves a visible attachment whose bytes are missing. Log it for follow-up.
    await deleteStoredObjects(context.env, deletedResources.results).catch((error) => {
      console.error("EdgeEver failed to delete attachment folder resource objects", {
        folderId,
        resourceCount: deletedResources.results.length,
        error,
      });
    });
  }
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
  const error = await resourceInUseError(context, database, workspaceId, resourceId);
  if (error) throw error;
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
