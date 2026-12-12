import {
  type AssetShare,
  type AssetShareTarget,
  type ManagedAssetShare,
  type Resource,
  type ResourceFolder,
  type ResourceFolderBreadcrumbItem,
  type ResourceListItem,
} from "@edgeever/shared";
import type { AppContext } from "./api-context";
import { AppError } from "./app-error";
import { createId, isoNow } from "./entity-utils";
import { hashPassword, randomToken, verifyPassword } from "./auth-crypto";
import { getResourceFolderBreadcrumb, getResourceFolderRow } from "./asset-library-service";
import { encryptSharePassword, readSharePassword } from "./share-password-encryption";
import { getResourceRow, mapResource, type ResourceRow } from "./resource-service";
import type { DatabaseAdapter } from "./storage-contract";

export type AssetShareRow = {
  id: string;
  workspace_id: string;
  resource_id: string | null;
  folder_id: string | null;
  token: string;
  slug: string | null;
  created_by: string | null;
  password_hash: string | null;
  password_encrypted: string | null;
  unlock_failed_count: number;
  unlock_window_started_at: string | null;
  unlock_blocked_until: string | null;
  expires_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type AssetShareTargetRow = AssetShareRow & {
  target_name: string | null;
  target_kind: AssetShareTarget;
};

const assetShareColumns = `sh.id, sh.workspace_id, sh.resource_id, sh.folder_id, sh.token, sh.slug,
  sh.created_by, sh.password_hash, sh.password_encrypted, sh.unlock_failed_count,
  sh.unlock_window_started_at, sh.unlock_blocked_until, sh.expires_at, sh.view_count,
  sh.last_viewed_at, sh.created_at, sh.updated_at`;

const resourceSelect = `r.id, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id,
  r.bucket_name, r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
  r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
  r.created_at, r.updated_at, r.is_deleted`;

export const isAssetShareExpired = (expiresAt: string | null | undefined, now = Date.now()) =>
  Boolean(expiresAt && Date.parse(expiresAt) <= now);

export const mapAssetShare = (row: AssetShareRow): AssetShare => ({
  id: row.id,
  targetType: row.resource_id ? "resource" : "folder",
  resourceId: row.resource_id,
  folderId: row.folder_id,
  token: row.token,
  slug: row.slug,
  passwordProtected: Boolean(row.password_hash),
  expiresAt: row.expires_at,
  expired: isAssetShareExpired(row.expires_at),
  viewCount: row.view_count ?? 0,
  lastViewedAt: row.last_viewed_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toResourceFolder = (row: {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  name: string;
  revision: number;
  created_at: string;
  updated_at: string;
}): ResourceFolder => ({
  id: row.id,
  workspaceId: row.workspace_id,
  parentId: row.parent_id,
  name: row.name,
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const mapListItem = (row: ResourceRow, path: ResourceFolderBreadcrumbItem[] = []): ResourceListItem => ({
  ...mapResource(row),
  memoTitle: null,
  memoExcerpt: null,
  memoDeleted: false,
  folderPath: path,
});

const requireTarget = async (
  db: DatabaseAdapter,
  workspaceId: string,
  resourceId: string | undefined,
  folderId: string | undefined,
) => {
  if (Boolean(resourceId) === Boolean(folderId)) {
    throw new AppError("invalid_asset_share_target", "Exactly one resource or folder is required.", 400);
  }
  if (resourceId) {
    const resource = await getResourceRow(db, workspaceId, resourceId);
    if (!resource) throw new AppError("not_found", "Resource not found", 404);
    return { resource, folder: null };
  }
  const folder = await getResourceFolderRow(db, workspaceId, folderId!);
  if (!folder) throw new AppError("not_found", "Attachment folder not found", 404);
  return { resource: null, folder };
};

export const listAssetShares = async (
  db: DatabaseAdapter,
  workspaceId: string,
  limit: number,
  offset: number,
): Promise<{ shares: ManagedAssetShare[]; nextOffset: number | null }> => {
  const rows = await db.prepare(
    `SELECT ${assetShareColumns},
            COALESCE(r.filename, f.name) AS target_name,
            CASE WHEN sh.resource_id IS NOT NULL THEN 'resource' ELSE 'folder' END AS target_kind
     FROM asset_shares sh
     LEFT JOIN resources r ON r.id = sh.resource_id AND r.workspace_id = sh.workspace_id AND r.is_deleted = 0
     LEFT JOIN resource_folders f ON f.id = sh.folder_id AND f.workspace_id = sh.workspace_id AND f.deleted_at IS NULL
     WHERE sh.workspace_id = ?
       AND ((sh.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (sh.folder_id IS NOT NULL AND f.id IS NOT NULL))
     ORDER BY sh.updated_at DESC, sh.id DESC
     LIMIT ? OFFSET ?`,
  ).bind(workspaceId, limit + 1, offset).all<AssetShareTargetRow>();

  const shares: ManagedAssetShare[] = [];
  for (const row of rows.results.slice(0, limit)) {
    const resource = row.resource_id
      ? await getResourceRow(db, workspaceId, row.resource_id)
      : null;
    const folder = row.folder_id
      ? await getResourceFolderRow(db, workspaceId, row.folder_id)
      : null;
    const pathFolderId = folder?.id ?? resource?.folder_id;
    const path = pathFolderId
      ? await getResourceFolderBreadcrumb(db, workspaceId, pathFolderId)
      : [];
    shares.push({
      ...mapAssetShare(row),
      name: row.target_name ?? resource?.filename ?? folder?.name ?? row.id,
      path,
      resource: resource ? mapResource(resource) : null,
      folder: folder ? toResourceFolder(folder) : null,
    });
  }
  return {
    shares,
    nextOffset: rows.results.length > limit ? offset + limit : null,
  };
};

export const createAssetShare = async (
  context: AppContext,
  input: { resourceId?: string; folderId?: string },
): Promise<AssetShare> => {
  const db = context.env.storage.db;
  const workspaceId = context.get("auth").workspaceId;
  const target = await requireTarget(db, workspaceId, input.resourceId, input.folderId);
  const existing = await db.prepare(
    `SELECT ${assetShareColumns} FROM asset_shares sh
     WHERE sh.workspace_id = ?
       AND ((sh.resource_id IS NOT NULL AND sh.resource_id = ?)
         OR (sh.folder_id IS NOT NULL AND sh.folder_id = ?))
     LIMIT 1`,
  ).bind(workspaceId, input.resourceId ?? "", input.folderId ?? "").first<AssetShareRow>();
  if (existing) return mapAssetShare(existing);

  const now = isoNow();
  const id = createId("ash");
  const token = randomToken(32);
  await db.prepare(
    `INSERT INTO asset_shares (
       id, workspace_id, resource_id, folder_id, token, created_by, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id,
    workspaceId,
    target.resource?.id ?? null,
    target.folder?.id ?? null,
    token,
    context.get("auth").actorId,
    now,
    now,
  ).run();
  const row = await getAssetShare(db, workspaceId, id);
  if (!row) throw new AppError("internal_error", "Failed to create asset share.", 500);
  return mapAssetShare(row);
};

export const getAssetShare = async (
  db: DatabaseAdapter,
  workspaceId: string,
  shareId: string,
): Promise<AssetShareRow | null> => db.prepare(
  `SELECT ${assetShareColumns} FROM asset_shares sh WHERE sh.id = ? AND sh.workspace_id = ?`,
).bind(shareId, workspaceId).first<AssetShareRow>();

export const getAssetShareForManagement = async (
  context: AppContext,
  shareId: string,
): Promise<AssetShare> => {
  const row = await getAssetShare(context.env.storage.db, context.get("auth").workspaceId, shareId);
  if (!row) throw new AppError("not_found", "Asset share not found", 404);
  const password = row.password_hash
    ? await readSharePassword(row.password_encrypted, row.token, context.env, row.password_hash)
    : undefined;
  return { ...mapAssetShare(row), ...(password ? { password } : {}) };
};

export const getAssetShareByToken = async (
  db: DatabaseAdapter,
  token: string,
): Promise<AssetShareRow | null> => db.prepare(
  `SELECT ${assetShareColumns}
   FROM asset_shares sh
   LEFT JOIN resources r ON r.id = sh.resource_id AND r.is_deleted = 0
   LEFT JOIN resource_folders f ON f.id = sh.folder_id AND f.deleted_at IS NULL
   WHERE (sh.token = ? OR sh.slug = ?)
     AND ((sh.resource_id IS NOT NULL AND r.id IS NOT NULL)
       OR (sh.folder_id IS NOT NULL AND f.id IS NOT NULL))
   LIMIT 1`,
).bind(token, token).first<AssetShareRow>();

export const updateAssetShare = async (
  context: AppContext,
  shareId: string,
  input: { passwordProtected?: boolean; password?: string; slug?: string | null; expiresAt?: string | null },
): Promise<AssetShare> => {
  const db = context.env.storage.db;
  const workspaceId = context.get("auth").workspaceId;
  const existing = await getAssetShare(db, workspaceId, shareId);
  if (!existing) throw new AppError("not_found", "Asset share not found", 404);
  const now = isoNow();
  let passwordHash = existing.password_hash;
  let passwordEncrypted = existing.password_encrypted;
  let password: string | undefined;
  const slug = input.slug !== undefined ? input.slug : existing.slug;
  if (existing.folder_id && input.slug !== undefined) {
    throw new AppError("asset_share_slug_unsupported", "Custom public addresses are only available for files.", 400);
  }

  if (slug !== null && slug !== existing.slug) {
    await db.prepare(
      `INSERT OR IGNORE INTO asset_share_slug_claims (slug, workspace_id, created_at)
       VALUES (?, ?, ?)`,
    ).bind(slug, workspaceId, now).run();
    const claim = await db.prepare(
      `SELECT workspace_id FROM asset_share_slug_claims WHERE slug = ?`,
    ).bind(slug).first<{ workspace_id: string }>();
    if (claim?.workspace_id !== workspaceId) {
      throw new AppError("share_slug_taken", "This share address is already in use", 409);
    }
    const owner = await db.prepare(
      `SELECT id FROM asset_shares WHERE slug = ? AND id <> ? LIMIT 1`,
    ).bind(slug, shareId).first<{ id: string }>();
    if (owner) {
      throw new AppError("share_slug_taken", "This share address is already in use", 409);
    }
  }

  if (input.passwordProtected === false) {
    passwordHash = null;
    passwordEncrypted = null;
  } else if (input.password !== undefined || input.passwordProtected === true) {
    password = input.password ?? randomToken(6);
    if (password) {
      passwordHash = await hashPassword(password);
      passwordEncrypted = await encryptSharePassword(password, existing.token, context.env);
    }
  }

  const updateStatement = db.prepare(
    `UPDATE asset_shares
     SET password_hash = ?, password_encrypted = ?, slug = ?, expires_at = ?,
         unlock_failed_count = 0, unlock_window_started_at = NULL, unlock_blocked_until = NULL,
         updated_at = ?
     WHERE id = ? AND workspace_id = ?`,
  );
  try {
    await updateStatement.bind(
      passwordHash,
      passwordEncrypted,
      slug,
      input.expiresAt !== undefined ? input.expiresAt : existing.expires_at,
      now,
      shareId,
      workspaceId,
    ).run();
  } catch (error) {
    if (String(error).includes("UNIQUE") || String(error).includes("duplicate key")) {
      throw new AppError("share_slug_taken", "This share address is already in use", 409);
    }
    throw error;
  }
  const updated = await getAssetShare(db, workspaceId, shareId);
  if (!updated) throw new AppError("internal_error", "Failed to update asset share.", 500);
  return { ...mapAssetShare(updated), ...(password ? { password } : {}) };
};

export const revokeAssetShare = async (
  db: DatabaseAdapter,
  workspaceId: string,
  shareId: string,
): Promise<boolean> => {
  const result = await db.prepare(
    `DELETE FROM asset_shares WHERE id = ? AND workspace_id = ?`,
  ).bind(shareId, workspaceId).run();
  return Number(result.meta.changes ?? 0) > 0;
};

export const getPublicAssetShare = async (
  db: DatabaseAdapter,
  token: string,
  cursor: string | null = null,
  limit = 200,
): Promise<{
  row: AssetShareTargetRow;
  resource: Resource | null;
  folder: ResourceFolder | null;
  path: ResourceFolderBreadcrumbItem[];
  resources: ResourceListItem[];
  folders: ResourceFolder[];
  nextCursor: string | null;
} | null> => {
  const row = await db.prepare(
    `SELECT ${assetShareColumns},
            COALESCE(r.filename, f.name) AS target_name,
            CASE WHEN sh.resource_id IS NOT NULL THEN 'resource' ELSE 'folder' END AS target_kind
     FROM asset_shares sh
     LEFT JOIN resources r ON r.id = sh.resource_id AND r.is_deleted = 0
     LEFT JOIN resource_folders f ON f.id = sh.folder_id AND f.deleted_at IS NULL
     WHERE (sh.token = ? OR sh.slug = ?)
       AND ((sh.resource_id IS NOT NULL AND r.id IS NOT NULL)
         OR (sh.folder_id IS NOT NULL AND f.id IS NOT NULL))
     LIMIT 1`,
  ).bind(token, token).first<AssetShareTargetRow>();
  if (!row) return null;

  if (row.resource_id) {
    const resource = await getResourceRow(db, row.workspace_id, row.resource_id);
    if (!resource) return null;
    const path = await getResourceFolderBreadcrumb(db, row.workspace_id, resource.folder_id);
    return {
      row,
      resource: mapResource(resource),
      folder: null,
      path,
      resources: [mapListItem(resource, path)],
      folders: [],
      nextCursor: null,
    };
  }

  const folder = await getResourceFolderRow(db, row.workspace_id, row.folder_id!);
  if (!folder) return null;
  const path = await getResourceFolderBreadcrumb(db, row.workspace_id, folder.id);
  const folderRows = await db.prepare(
    `WITH RECURSIVE subtree(id) AS (
       SELECT id FROM resource_folders WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
       UNION
       SELECT child.id FROM resource_folders child
       INNER JOIN subtree parent ON child.parent_id = parent.id
       WHERE child.workspace_id = ? AND child.deleted_at IS NULL
     )
     SELECT id, workspace_id, parent_id, name, name_key, revision, created_at, updated_at, deleted_at
     FROM resource_folders WHERE id IN (SELECT id FROM subtree) AND id <> ?
     ORDER BY name_key ASC, id ASC`,
  ).bind(folder.id, row.workspace_id, row.workspace_id, folder.id).all<{
    id: string; workspace_id: string; parent_id: string | null; name: string;
    name_key: string; revision: number; created_at: string; updated_at: string; deleted_at: string | null;
  }>();
  const cursorParts = cursor?.split("~") ?? [];
  const cursorCreatedAt = cursorParts.length === 2 ? cursorParts[0] : null;
  const cursorId = cursorParts.length === 2 ? cursorParts[1] : null;
  const resourceRows = await db.prepare(
    `WITH RECURSIVE subtree(id) AS (
       SELECT id FROM resource_folders WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
       UNION
       SELECT child.id FROM resource_folders child
       INNER JOIN subtree parent ON child.parent_id = parent.id
       WHERE child.workspace_id = ? AND child.deleted_at IS NULL
     )
     SELECT ${resourceSelect} FROM resources r
     WHERE r.workspace_id = ? AND r.is_deleted = 0 AND r.folder_id IN (SELECT id FROM subtree)
       ${cursorCreatedAt && cursorId ? "AND (r.created_at < ? OR (r.created_at = ? AND r.id < ?))" : ""}
     ORDER BY r.created_at DESC, r.id DESC LIMIT ?`,
  ).bind(
    folder.id,
    row.workspace_id,
    row.workspace_id,
    row.workspace_id,
    ...(cursorCreatedAt && cursorId ? [cursorCreatedAt, cursorCreatedAt, cursorId] : []),
    limit + 1,
  )
    .all<ResourceRow>();
  const page = resourceRows.results.slice(0, limit);
  const last = page.at(-1);
  const resources = page.map((item) => mapListItem(item, path));
  return {
    row: { ...row, target_name: row.target_name ?? folder.name },
    resource: null,
    folder: toResourceFolder(folder),
    path,
    folders: folderRows.results.map(toResourceFolder),
    resources,
    nextCursor: resourceRows.results.length > limit && last
      ? `${last.created_at}~${last.id}`
      : null,
  };
};

export const getPublicAssetResource = async (
  db: DatabaseAdapter,
  token: string,
  resourceId: string,
): Promise<ResourceRow | null> => db.prepare(
  `SELECT ${resourceSelect}
   FROM asset_shares sh
   JOIN resources r ON r.workspace_id = sh.workspace_id
   WHERE (sh.token = ? OR sh.slug = ?) AND r.id = ? AND r.is_deleted = 0
     AND (
       (sh.resource_id IS NOT NULL AND sh.resource_id = r.id)
       OR (sh.folder_id IS NOT NULL AND r.folder_id IN (
         WITH RECURSIVE subtree(id) AS (
           SELECT id FROM resource_folders WHERE id = sh.folder_id AND workspace_id = sh.workspace_id AND deleted_at IS NULL
           UNION
           SELECT child.id FROM resource_folders child
           INNER JOIN subtree parent ON child.parent_id = parent.id
           WHERE child.workspace_id = sh.workspace_id AND child.deleted_at IS NULL
         )
         SELECT id FROM subtree
       ))
     )
   LIMIT 1`,
).bind(token, token, resourceId).first<ResourceRow>();

export const incrementAssetShareView = async (db: DatabaseAdapter, shareId: string) => {
  await db.prepare(
    `UPDATE asset_shares SET view_count = view_count + 1, last_viewed_at = ? WHERE id = ?`,
  ).bind(isoNow(), shareId).run();
};

export const verifyAssetSharePassword = async (row: AssetShareRow, password: string) =>
  row.password_hash ? verifyPassword(password, row.password_hash) : true;
