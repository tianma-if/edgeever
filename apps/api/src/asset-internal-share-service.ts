import type {
  InternalAssetShare,
  InternalShareCreateInput,
  ResourceFolder,
  ResourceFolderItemsResponse,
  SharedWithMeAsset,
} from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { getResourceFolderBreadcrumb } from "./asset-library-service";
import { audit } from "./audit";
import { clampNumber, createId, isoNow } from "./entity-utils";
import {
  decodeInternalShareCursor,
  encodeInternalShareCursor,
  resolveInternalShareRecipient,
  type InternalShareRow,
} from "./internal-share-common";
import {
  mapResource,
  mapResourceListItem,
  type ResourceListRow,
  type ResourceRow,
} from "./resource-service";
import type { DatabaseAdapter } from "./storage-contract";

export type InternalAssetTargetKind = "resource" | "folder";

type InternalAssetShareRow = InternalShareRow & {
  resource_id: string | null;
  folder_id: string | null;
};

const requireAssetTarget = async (
  db: DatabaseAdapter,
  workspaceId: string,
  kind: InternalAssetTargetKind,
  targetId: string,
) => {
  const target = kind === "resource"
    ? await db.prepare(
      `SELECT id FROM resources WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
    ).bind(targetId, workspaceId).first<{ id: string }>()
    : await db.prepare(
      `SELECT id FROM resource_folders WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`,
    ).bind(targetId, workspaceId).first<{ id: string }>();
  if (!target) {
    throw new AppError(
      "not_found",
      kind === "resource" ? "Resource not found" : "Attachment folder not found",
      404,
    );
  }
  return target;
};

const mapInternalAssetShare = (row: InternalAssetShareRow): InternalAssetShare => ({
  id: row.id,
  resourceId: row.resource_id,
  folderId: row.folder_id,
  targetUserId: row.target_user_id,
  targetUsername: row.target_username,
  targetDisplayName: row.target_display_name,
  permission: row.permission,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const internalAssetShareSelect = `
  SELECT s.id, COALESCE(s.resource_id, s.folder_id) AS target_id,
         s.resource_id, s.folder_id, s.target_user_id,
         u.username AS target_username, u.display_name AS target_display_name,
         s.permission, s.created_at, s.updated_at
  FROM internal_asset_shares s
  INNER JOIN users u ON u.id = s.target_user_id`;

export const listAssetInternalShares = async (
  db: DatabaseAdapter,
  workspaceId: string,
  kind: InternalAssetTargetKind,
  targetId: string,
): Promise<InternalAssetShare[] | null> => {
  await requireAssetTarget(db, workspaceId, kind, targetId);
  const column = kind === "resource" ? "resource_id" : "folder_id";
  const rows = await db.prepare(
    `${internalAssetShareSelect}
     WHERE s.${column} = ? AND s.workspace_id = ? AND u.is_disabled = 0
     ORDER BY s.updated_at DESC, u.username ASC`,
  ).bind(targetId, workspaceId).all<InternalAssetShareRow>();
  return rows.results.map(mapInternalAssetShare);
};

export const grantAssetInternalShare = async (
  db: DatabaseAdapter,
  workspaceId: string,
  currentUserId: string,
  kind: InternalAssetTargetKind,
  targetId: string,
  input: InternalShareCreateInput,
  actor: AuditActor,
): Promise<InternalAssetShare> => {
  await requireAssetTarget(db, workspaceId, kind, targetId);
  const recipient = await resolveInternalShareRecipient(db, currentUserId, workspaceId, input);
  const now = isoNow();
  const id = createId("ias");
  const resourceId = kind === "resource" ? targetId : null;
  const folderId = kind === "folder" ? targetId : null;

  await db.prepare(
    `INSERT INTO internal_asset_shares (
       id, workspace_id, resource_id, folder_id, target_user_id, permission,
       created_by, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, 'read', ?, ?, ?)
     ON CONFLICT DO UPDATE SET
       permission = excluded.permission,
       updated_at = excluded.updated_at`,
  ).bind(
    id,
    workspaceId,
    resourceId,
    folderId,
    recipient.id,
    actor.actorId,
    now,
    now,
  ).run();

  await audit(
    db,
    actor.actorType,
    actor.actorId,
    kind === "resource" ? "internal_resource_share.grant" : "internal_folder_share.grant",
    kind === "resource" ? "resource" : "resource_folder",
    targetId,
    { targetUserId: recipient.id, permission: "read" },
  );

  const column = kind === "resource" ? "resource_id" : "folder_id";
  const saved = await db.prepare(
    `${internalAssetShareSelect}
     WHERE s.${column} = ? AND s.workspace_id = ? AND s.target_user_id = ?`,
  ).bind(targetId, workspaceId, recipient.id).first<InternalAssetShareRow>();
  if (!saved) throw new AppError("internal_error", "Failed to read saved share", 500);
  return mapInternalAssetShare(saved);
};

export const revokeAssetInternalShare = async (
  db: DatabaseAdapter,
  workspaceId: string,
  kind: InternalAssetTargetKind,
  targetId: string,
  targetUserId: string,
  actor: AuditActor,
): Promise<boolean> => {
  await requireAssetTarget(db, workspaceId, kind, targetId);
  const column = kind === "resource" ? "resource_id" : "folder_id";
  const deleted = await db.prepare(
    `DELETE FROM internal_asset_shares
     WHERE ${column} = ? AND workspace_id = ? AND target_user_id = ?`,
  ).bind(targetId, workspaceId, targetUserId).run();
  if ((deleted.meta?.changes ?? 0) === 0) return false;

  await audit(
    db,
    actor.actorType,
    actor.actorId,
    kind === "resource" ? "internal_resource_share.revoke" : "internal_folder_share.revoke",
    kind === "resource" ? "resource" : "resource_folder",
    targetId,
    { targetUserId },
  );
  return true;
};

const MAX_SHARED_ASSET_FOLDER_DEPTH = 64;

export const getSharedWithMeAssetResourceRow = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
  resourceId: string,
): Promise<ResourceRow | null> => {
  const row = await db.prepare(
    `SELECT r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
            r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
            r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
            r.created_at, r.updated_at, r.is_deleted
     FROM resources r
     INNER JOIN users tu ON tu.id = ?
     WHERE r.id = ? AND r.is_deleted = 0 AND tu.is_disabled = 0
       AND r.workspace_id <> ?
       AND (
         EXISTS (
           SELECT 1 FROM internal_asset_shares ias
           WHERE ias.resource_id = r.id
             AND ias.workspace_id = r.workspace_id
             AND ias.target_user_id = ?
         )
         OR EXISTS (
           WITH RECURSIVE ancestors(id, parent_id, workspace_id, depth) AS (
             SELECT f.id, f.parent_id, f.workspace_id, 0
             FROM resource_folders f
             WHERE f.id = r.folder_id AND f.workspace_id = r.workspace_id AND f.deleted_at IS NULL
             UNION
             SELECT p.id, p.parent_id, p.workspace_id, a.depth + 1
             FROM resource_folders p
             INNER JOIN ancestors a ON p.id = a.parent_id AND p.workspace_id = a.workspace_id
             WHERE p.deleted_at IS NULL AND a.depth < ${MAX_SHARED_ASSET_FOLDER_DEPTH}
           )
           SELECT 1
           FROM ancestors a
           INNER JOIN internal_asset_shares ias
             ON ias.folder_id = a.id
             AND ias.workspace_id = a.workspace_id
             AND ias.target_user_id = ?
         )
       )
     LIMIT 1`,
  ).bind(targetUserId, resourceId, viewerWorkspaceId, targetUserId, targetUserId).first<ResourceRow>();
  return row ?? null;
};

type SharedAssetFolderRow = {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  name: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

type SharedAssetResourceRow = ResourceRow & {
  share_id: string;
  owner_user_id: string;
  owner_username: string;
  owner_display_name: string | null;
  shared_at: string;
};

type SharedAssetFolderShareRow = SharedAssetFolderRow & {
  share_id: string;
  owner_user_id: string;
  owner_username: string;
  owner_display_name: string | null;
  shared_at: string;
};

const mapSharedAssetFolder = (row: SharedAssetFolderRow): ResourceFolder => ({
  id: row.id,
  workspaceId: row.workspace_id,
  parentId: row.parent_id,
  name: row.name,
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const sharedAssetFolderAccessSql = `EXISTS (
  WITH RECURSIVE ancestors(id, parent_id, workspace_id, depth) AS (
    SELECT f0.id, f0.parent_id, f0.workspace_id, 0
    FROM resource_folders f0
    WHERE f0.id = f.id AND f0.workspace_id = f.workspace_id AND f0.deleted_at IS NULL
    UNION ALL
    SELECT p.id, p.parent_id, p.workspace_id, a.depth + 1
    FROM resource_folders p
    INNER JOIN ancestors a ON p.id = a.parent_id AND p.workspace_id = a.workspace_id
    WHERE p.deleted_at IS NULL AND a.depth < ${MAX_SHARED_ASSET_FOLDER_DEPTH}
  )
  SELECT 1
  FROM ancestors a
  INNER JOIN internal_asset_shares ias
    ON ias.folder_id = a.id
    AND ias.workspace_id = a.workspace_id
    AND ias.target_user_id = ?
)`;

const getSharedWithMeAssetFolderRow = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
  folderId: string,
): Promise<SharedAssetFolderRow | null> => db.prepare(
  `SELECT f.id, f.workspace_id, f.parent_id, f.name, f.revision, f.created_at, f.updated_at
   FROM resource_folders f
   INNER JOIN users tu ON tu.id = ? AND tu.is_disabled = 0
   WHERE f.id = ? AND f.workspace_id <> ? AND f.deleted_at IS NULL
     AND ${sharedAssetFolderAccessSql}
   LIMIT 1`,
).bind(targetUserId, folderId, viewerWorkspaceId, targetUserId).first<SharedAssetFolderRow>();

export const listSharedWithMeAssets = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
): Promise<SharedWithMeAsset[]> => {
  const resourceRows = await db.prepare(
    `SELECT s.id AS share_id, s.updated_at AS shared_at,
            u.id AS owner_user_id, u.username AS owner_username, u.display_name AS owner_display_name,
            r.id, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
            r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
            r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
            r.created_at, r.updated_at, r.is_deleted
     FROM internal_asset_shares s
     INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
     INNER JOIN users u ON u.id = s.created_by AND u.is_disabled = 0
     INNER JOIN resources r
       ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
     WHERE s.target_user_id = ? AND s.workspace_id <> ? AND s.resource_id IS NOT NULL
     ORDER BY s.updated_at DESC, s.id DESC
     LIMIT 100`,
  ).bind(targetUserId, viewerWorkspaceId).all<SharedAssetResourceRow>();
  const folderRows = await db.prepare(
    `SELECT s.id AS share_id, s.updated_at AS shared_at,
            u.id AS owner_user_id, u.username AS owner_username, u.display_name AS owner_display_name,
            f.id, f.workspace_id, f.parent_id, f.name, f.revision, f.created_at, f.updated_at
     FROM internal_asset_shares s
     INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
     INNER JOIN users u ON u.id = s.created_by AND u.is_disabled = 0
     INNER JOIN resource_folders f
       ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
     WHERE s.target_user_id = ? AND s.workspace_id <> ? AND s.folder_id IS NOT NULL
     ORDER BY s.updated_at DESC, s.id DESC
     LIMIT 100`,
  ).bind(targetUserId, viewerWorkspaceId).all<SharedAssetFolderShareRow>();

  const assets: SharedWithMeAsset[] = [];
  for (const row of resourceRows.results) {
    const path = await getResourceFolderBreadcrumb(db, row.workspace_id, row.folder_id);
    assets.push({
      id: row.share_id,
      targetType: "resource",
      resourceId: row.id,
      folderId: null,
      name: row.filename ?? row.id,
      path,
      owner: {
        id: row.owner_user_id,
        username: row.owner_username,
        displayName: row.owner_display_name,
      },
      sharedAt: row.shared_at,
      permission: "read",
      resource: mapResource(row),
      folder: null,
    });
  }
  for (const row of folderRows.results) {
    const path = await getResourceFolderBreadcrumb(db, row.workspace_id, row.id);
    assets.push({
      id: row.share_id,
      targetType: "folder",
      resourceId: null,
      folderId: row.id,
      name: row.name,
      path,
      owner: {
        id: row.owner_user_id,
        username: row.owner_username,
        displayName: row.owner_display_name,
      },
      sharedAt: row.shared_at,
      permission: "read",
      resource: null,
      folder: mapSharedAssetFolder(row),
    });
  }
  return assets.sort((left, right) => right.sharedAt.localeCompare(left.sharedAt));
};

export const listSharedWithMeAssetFolderItems = async (
  db: DatabaseAdapter,
  input: {
    userId: string;
    viewerWorkspaceId: string;
    folderId: string;
    category?: "image" | "document" | "other" | null;
    query?: string | null;
    cursor?: string | null;
    limit?: number;
  },
): Promise<ResourceFolderItemsResponse> => {
  const folder = await getSharedWithMeAssetFolderRow(
    db,
    input.userId,
    input.viewerWorkspaceId,
    input.folderId,
  );
  if (!folder) throw new AppError("not_found", "Shared attachment folder not found", 404);

  const limit = clampNumber(input.limit ?? 60, 1, 100);
  const cursor = decodeInternalShareCursor(input.cursor ?? undefined);
  const conditions = ["r.workspace_id = ?", "r.folder_id = ?", "r.is_deleted = 0"];
  const binds: Array<string | number> = [folder.workspace_id, folder.id];
  if (input.category) {
    conditions.push("r.asset_category = ?");
    binds.push(input.category);
  }
  if (input.query?.trim()) {
    conditions.push("lower(COALESCE(r.filename, '')) LIKE ?");
    binds.push(`%${input.query.trim().toLowerCase()}%`);
  }
  if (cursor) {
    conditions.push("(r.created_at < ? OR (r.created_at = ? AND r.id < ?))");
    binds.push(cursor.updatedAt, cursor.updatedAt, cursor.id);
  }

  const [folders, rows, breadcrumb] = await Promise.all([
    db.prepare(
      `SELECT id, workspace_id, parent_id, name, revision, created_at, updated_at
       FROM resource_folders
       WHERE workspace_id = ? AND parent_id = ? AND deleted_at IS NULL
       ORDER BY name_key ASC, id ASC`,
    ).bind(folder.workspace_id, folder.id).all<SharedAssetFolderRow>(),
    db.prepare(
      `SELECT r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
              r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
              r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
              r.created_at, r.updated_at, m.title AS memo_title, m.excerpt AS memo_excerpt,
              m.is_deleted AS memo_is_deleted
       FROM resources r
       LEFT JOIN memos m ON m.id = r.memo_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ?`,
    ).bind(...binds, limit + 1).all<ResourceListRow>(),
    getResourceFolderBreadcrumb(db, folder.workspace_id, folder.id),
  ]);
  const page = rows.results.slice(0, limit);
  const last = page[page.length - 1];
  return {
    folder: mapSharedAssetFolder(folder),
    breadcrumb,
    folders: folders.results.map(mapSharedAssetFolder),
    resources: page.map(mapResourceListItem),
    nextCursor: rows.results.length > limit && last
      ? encodeInternalShareCursor(last.created_at, last.id)
      : null,
  };
};
