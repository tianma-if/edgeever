import type {
  InternalAssetShare,
  InternalShareCreateInput,
  ResourceFolderItemsResponse,
  SharedWithMeAsset,
} from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import {
  getResourceFolderBreadcrumb,
  getResourceFolderBreadcrumbs,
  mapResourceFolder,
} from "./asset-library-service";
import { audit } from "./audit";
import { clampNumber, createId, isoNow } from "./entity-utils";
import {
  decodeInternalShareCursor,
  encodeInternalShareCursor,
  resolveInternalShareRecipient,
  type InternalShareRow,
} from "./internal-share-common";
import { escapeLike } from "./memo-list-service";
import {
  mapResource,
  mapResourceListItem,
  type ResourceListRow,
  type ResourceRow,
} from "./resource-service";
import type { DatabaseAdapter } from "./storage-contract";

export type InternalAssetTargetKind = "resource" | "folder";

const internalAssetTarget = (kind: InternalAssetTargetKind) => kind === "resource"
  ? { column: "resource_id", entityType: "resource", auditPrefix: "internal_resource_share" }
  : { column: "folder_id", entityType: "resource_folder", auditPrefix: "internal_folder_share" };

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
  const { column } = internalAssetTarget(kind);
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
  const target = internalAssetTarget(kind);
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
    `${target.auditPrefix}.grant`,
    target.entityType,
    targetId,
    { targetUserId: recipient.id, permission: "read" },
  );

  const saved = await db.prepare(
    `${internalAssetShareSelect}
     WHERE s.${target.column} = ? AND s.workspace_id = ? AND s.target_user_id = ?`,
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
  const target = internalAssetTarget(kind);
  const deleted = await db.prepare(
    `DELETE FROM internal_asset_shares
     WHERE ${target.column} = ? AND workspace_id = ? AND target_user_id = ?`,
  ).bind(targetId, workspaceId, targetUserId).run();
  if ((deleted.meta?.changes ?? 0) === 0) return false;

  await audit(
    db,
    actor.actorType,
    actor.actorId,
    `${target.auditPrefix}.revoke`,
    target.entityType,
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
  input: {
    cursor?: string | null;
    limit?: number;
    query?: string | null;
    sharedFrom?: string | null;
    sharedTo?: string | null;
  } = {},
): Promise<{ assets: SharedWithMeAsset[]; nextCursor: string | null }> => {
  const limit = clampNumber(input.limit ?? 60, 1, 100);
  const cursor = decodeInternalShareCursor(input.cursor ?? undefined);
  const searchPattern = input.query?.trim()
    ? `%${escapeLike(input.query.trim())}%`
    : null;
  const sharedFrom = input.sharedFrom?.trim() || null;
  const sharedTo = input.sharedTo?.trim() || null;
  const sharedAssetFilter = (nameColumn: "r.filename" | "f.name") => {
    const conditions = [
      "s.target_user_id = ?",
      "s.workspace_id <> ?",
      nameColumn === "r.filename" ? "s.resource_id IS NOT NULL" : "s.folder_id IS NOT NULL",
    ];
    const binds: Array<string | number> = [targetUserId, viewerWorkspaceId];
    if (searchPattern) {
      conditions.push(
        `(lower(COALESCE(${nameColumn}, '')) LIKE lower(?) ESCAPE '\\'
          OR lower(u.username) LIKE lower(?) ESCAPE '\\'
          OR lower(COALESCE(u.display_name, '')) LIKE lower(?) ESCAPE '\\')`,
      );
      binds.push(searchPattern, searchPattern, searchPattern);
    }
    if (sharedFrom) {
      conditions.push("s.created_at >= ?");
      binds.push(sharedFrom);
    }
    if (sharedTo) {
      conditions.push("s.created_at < ?");
      binds.push(sharedTo);
    }
    if (cursor) {
      conditions.push("(s.created_at < ? OR (s.created_at = ? AND s.id < ?))");
      binds.push(cursor.updatedAt, cursor.updatedAt, cursor.id);
    }
    return { where: conditions.join(" AND "), binds };
  };
  const resourceFilter = sharedAssetFilter("r.filename");
  const folderFilter = sharedAssetFilter("f.name");
  const [resourceRows, folderRows] = await Promise.all([db.prepare(
    `SELECT s.id AS share_id, s.created_at AS shared_at,
            u.id AS owner_user_id, u.username AS owner_username, u.display_name AS owner_display_name,
            r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
            r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
            r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
            r.created_at, r.updated_at, r.is_deleted
     FROM internal_asset_shares s
     INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
     INNER JOIN users u ON u.id = s.created_by AND u.is_disabled = 0
     INNER JOIN resources r
       ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
     WHERE ${resourceFilter.where}
     ORDER BY s.created_at DESC, s.id DESC
     LIMIT ?`,
  ).bind(...resourceFilter.binds, limit + 1).all<SharedAssetResourceRow>(), db.prepare(
    `SELECT s.id AS share_id, s.created_at AS shared_at,
            u.id AS owner_user_id, u.username AS owner_username, u.display_name AS owner_display_name,
            f.id, f.workspace_id, f.parent_id, f.name, f.revision, f.created_at, f.updated_at
     FROM internal_asset_shares s
     INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
     INNER JOIN users u ON u.id = s.created_by AND u.is_disabled = 0
     INNER JOIN resource_folders f
       ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
     WHERE ${folderFilter.where}
     ORDER BY s.created_at DESC, s.id DESC
     LIMIT ?`,
  ).bind(...folderFilter.binds, limit + 1).all<SharedAssetFolderShareRow>()]);

  const rows = [
    ...resourceRows.results.map((row) => ({ kind: "resource" as const, row })),
    ...folderRows.results.map((row) => ({ kind: "folder" as const, row })),
  ].sort((left, right) => right.row.shared_at.localeCompare(left.row.shared_at)
    || right.row.share_id.localeCompare(left.row.share_id));
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const paths = await getResourceFolderBreadcrumbs(db, page.map((item) => (
    item.kind === "resource" ? (item.row as SharedAssetResourceRow).folder_id : item.row.id
  )));

  const assets: SharedWithMeAsset[] = [];
  for (const item of page) {
    if (item.kind === "resource") {
      const row = item.row as SharedAssetResourceRow;
      assets.push({
        id: row.share_id,
        targetType: "resource",
        resourceId: row.id,
        folderId: null,
        name: row.filename ?? row.id,
        path: paths.get(row.folder_id) ?? [],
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
      continue;
    }
    const row = item.row as SharedAssetFolderShareRow;
    assets.push({
      id: row.share_id,
      targetType: "folder",
      resourceId: null,
      folderId: row.id,
      name: row.name,
      path: paths.get(row.id) ?? [],
      owner: {
        id: row.owner_user_id,
        username: row.owner_username,
        displayName: row.owner_display_name,
      },
      sharedAt: row.shared_at,
      permission: "read",
      resource: null,
      folder: mapResourceFolder(row),
    });
  }
  return {
    assets,
    nextCursor: rows.length > limit && last
      ? encodeInternalShareCursor(last.row.shared_at, last.row.share_id)
      : null,
  };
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
    folder: mapResourceFolder(folder),
    breadcrumb,
    folders: folders.results.map(mapResourceFolder),
    resources: page.map(mapResourceListItem),
    nextCursor: rows.results.length > limit && last
      ? encodeInternalShareCursor(last.created_at, last.id)
      : null,
  };
};
