import type {
  ResourceFolder,
  ResourceFolderBreadcrumbItem,
  ResourceFolderTreeItem,
} from "@edgeever/shared";
import { AppError } from "./app-error";
import type { DatabaseAdapter } from "./storage-contract";
import type { ResourceAccess } from "./token-resource-access";

export type ResourceFolderRow = {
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

export const folderColumns = `id, workspace_id, parent_id, name, name_key, revision, created_at, updated_at, deleted_at`;

export const getResourceFolderRow = (
  database: DatabaseAdapter,
  workspaceId: string,
  folderId: string,
  includeDeleted = false,
) => database.prepare(
  `SELECT ${folderColumns} FROM resource_folders
   WHERE id = ? AND workspace_id = ?${includeDeleted ? "" : " AND deleted_at IS NULL"}`,
).bind(folderId, workspaceId).first<ResourceFolderRow>();

export const requireFolder = async (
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
