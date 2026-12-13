import type { TokenResourceAccessLevel } from "@edgeever/shared";
import { AppError } from "./app-error";
import type { AppContext } from "./api-context";
import type { DatabaseAdapter } from "./storage-contract";

export type ResourceAccess = {
  restricted: boolean;
  /** Ancestors plus granted subtrees; used for folder navigation only. */
  browseFolderIds: string[];
  /** Granted subtrees; used to read resources and direct folder contents. */
  readableFolderIds: string[];
  writableFolderIds: string[];
};

export const UNRESTRICTED_RESOURCE_ACCESS: ResourceAccess = {
  restricted: false,
  browseFolderIds: [],
  readableFolderIds: [],
  writableFolderIds: [],
};

/** NULL keeps legacy workspace-wide access; malformed records fail closed. */
export const parseResourceAccessJson = (value: string | null | undefined): string[] | null => {
  if (value == null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    const ids: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string" || !item.trim()) return [];
      ids.push(item.trim());
    }
    return [...new Set(ids)];
  } catch {
    return [];
  }
};

export const parseResourceAccessLevel = (
  value: string | null | undefined,
): TokenResourceAccessLevel => value === "write" ? "write" : "read";

export const resourceFolderIdsBind = (folderIds: string[]) => JSON.stringify(folderIds);

export const resourceFolderAccessSql = (
  folderIdColumn: string,
  access: ResourceAccess,
  kind: "read" | "write",
) => {
  if (!access.restricted) return "1 = 1";
  const ids = kind === "read" ? access.readableFolderIds : access.writableFolderIds;
  return ids.length === 0
    ? "0 = 1"
    : `${folderIdColumn} IN (SELECT value FROM json_each(?))`;
};

export const resourceFolderAccessBinds = (access: ResourceAccess, kind: "read" | "write") => {
  if (!access.restricted) return [];
  const ids = kind === "read" ? access.readableFolderIds : access.writableFolderIds;
  return ids.length === 0 ? [] : [resourceFolderIdsBind(ids)];
};

export const assertResourceFolderAccess = (
  access: ResourceAccess,
  kind: "read" | "write",
  folderId: string,
  action: string,
) => {
  if (!hasResourceFolder(access, kind, folderId)) {
    throw new AppError(
      "resource_access_denied",
      `This API token does not have ${kind} access to the attachment folder needed to ${action}. Update the token's attachment access in EdgeEver settings.`,
      403,
    );
  }
};

export const hasResourceFolder = (
  access: ResourceAccess,
  kind: "read" | "write",
  folderId: string,
) => {
  if (!access.restricted) return true;
  const ids = kind === "read" ? access.readableFolderIds : access.writableFolderIds;
  return ids.includes(folderId);
};

export const canBrowseResourceFolder = (access: ResourceAccess, folderId: string) =>
  !access.restricted || access.browseFolderIds.includes(folderId);

/**
 * Expands only the granted folder subtrees. This keeps authorization reads
 * proportional to the selected tree rather than the workspace size.
 */
export const resolveResourceAccess = async (
  db: DatabaseAdapter,
  workspaceId: string,
  grants: string[] | null | undefined,
  level: TokenResourceAccessLevel = "read",
): Promise<ResourceAccess> => {
  if (grants == null) return UNRESTRICTED_RESOURCE_ACCESS;
  if (grants.length === 0) {
    return { restricted: true, browseFolderIds: [], readableFolderIds: [], writableFolderIds: [] };
  }

  const rows = await db.prepare(
    `WITH RECURSIVE accessible(id) AS (
       SELECT id
       FROM resource_folders
       WHERE workspace_id = ? AND deleted_at IS NULL
         AND id IN (SELECT value FROM json_each(?))

       UNION

       SELECT child.id
       FROM accessible parent
       INNER JOIN resource_folders child ON child.parent_id = parent.id
       WHERE child.workspace_id = ? AND child.deleted_at IS NULL
     )
     SELECT id FROM accessible`,
  ).bind(workspaceId, resourceFolderIdsBind(grants), workspaceId).all<{ id: string }>();

  const readableFolderIds = rows.results.map((row) => row.id);
  const ancestors = await db.prepare(
    `WITH RECURSIVE ancestors(id, parent_id) AS (
       SELECT id, parent_id FROM resource_folders
       WHERE workspace_id = ? AND deleted_at IS NULL
         AND id IN (SELECT value FROM json_each(?))
       UNION
       SELECT parent.id, parent.parent_id
       FROM resource_folders parent
       INNER JOIN ancestors child ON child.parent_id = parent.id
       WHERE parent.workspace_id = ? AND parent.deleted_at IS NULL
     )
     SELECT id FROM ancestors`,
  ).bind(workspaceId, resourceFolderIdsBind(grants), workspaceId).all<{ id: string }>();
  return {
    restricted: true,
    browseFolderIds: [...new Set([...readableFolderIds, ...ancestors.results.map((row) => row.id)])],
    readableFolderIds,
    writableFolderIds: level === "write" ? [...readableFolderIds] : [],
  };
};

export const resolveRequestResourceAccess = async (c: AppContext): Promise<ResourceAccess> => {
  const auth = c.get("auth");
  if (!auth || auth.kind !== "agent" || auth.resourceAccess == null) {
    return UNRESTRICTED_RESOURCE_ACCESS;
  }
  return resolveResourceAccess(
    c.env.storage.db,
    auth.workspaceId,
    auth.resourceAccess,
    auth.resourceAccessLevel,
  );
};
