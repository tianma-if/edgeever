import type {
  AssetSearchHitsResponse,
  InternalAssetShare,
  InternalShareCreateInput,
  InternalSharePermission,
  ResourceFolderItemsResponse,
  SharedWithMeAsset,
} from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import {
  getResourceFolderBreadcrumb,
  getResourceFolderBreadcrumbs,
  listAssetFolderSearchHits,
  mapResourceFolder,
} from "./asset-library-service";
import { audit } from "./audit";
import { clampNumber, createId, isoNow } from "./entity-utils";
import {
  decodeInternalShareCursor,
  encodeInternalShareCursor,
  internalShareCapabilities,
  mapInternalShareFields,
  normalizeInternalShareExpiry,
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
  ...mapInternalShareFields(row),
});

const internalAssetShareSelect = `
  SELECT s.id, COALESCE(s.resource_id, s.folder_id) AS target_id,
         s.resource_id, s.folder_id, s.target_user_id,
         u.username AS target_username, u.display_name AS target_display_name,
         s.permission, s.expires_at, s.view_count, s.last_viewed_at,
         s.track_views, s.show_location, s.created_at, s.updated_at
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
  const permission = input.permission ?? "read";
  const expiresAt = normalizeInternalShareExpiry(input.expiresAt);
  const trackViews = input.trackViews ?? false;
  const showLocation = input.showLocation ?? true;

  await db.prepare(
    `INSERT INTO internal_asset_shares (
       id, workspace_id, resource_id, folder_id, target_user_id, permission,
       expires_at, track_views, show_location, created_by, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET
       permission = excluded.permission,
       expires_at = excluded.expires_at,
       track_views = excluded.track_views,
       show_location = excluded.show_location,
       updated_at = excluded.updated_at`,
  ).bind(
    id,
    workspaceId,
    resourceId,
    folderId,
    recipient.id,
    permission,
    expiresAt,
    Number(trackViews),
    Number(showLocation),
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
    { targetUserId: recipient.id, permission, expiresAt, trackViews, showLocation },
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
             AND (ias.expires_at IS NULL OR ias.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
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
             AND (ias.expires_at IS NULL OR ias.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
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

type SharedAssetFolderAccessRow = SharedAssetFolderRow & {
  share_root_folder_id: string;
  show_location: number;
};

type SharedAssetFolderCountRow = {
  id: string;
  parent_id: string | null;
  depth: number;
  direct_file_count: number;
};

type SharedAssetListRow = {
  result_id: string;
  target_type: "resource" | "folder";
  target_id: string;
  share_id: string;
  shared_at: string;
  owner_user_id: string;
  owner_username: string;
  owner_display_name: string | null;
  path_folder_id: string | null;
  resource_id: string | null;
  resource_public_code: string | null;
  resource_workspace_id: string | null;
  resource_folder_id: string | null;
  resource_memo_id: string | null;
  resource_original_memo_id: string | null;
  resource_bucket_name: string | null;
  resource_object_key: string | null;
  resource_storage_config_id: string | null;
  resource_kind: ResourceRow["kind"] | null;
  resource_asset_category: ResourceRow["asset_category"] | null;
  resource_mime_type: string | null;
  resource_filename: string | null;
  resource_name_key: string | null;
  resource_byte_size: number | null;
  resource_sha256: string | null;
  resource_width: number | null;
  resource_height: number | null;
  resource_revision: number | null;
  resource_created_at: string | null;
  resource_updated_at: string | null;
  resource_is_deleted: number | null;
  folder_record_id: string | null;
  folder_workspace_id: string | null;
  folder_parent_id: string | null;
  folder_name: string | null;
  folder_revision: number | null;
  folder_created_at: string | null;
  folder_updated_at: string | null;
};


const getSharedWithMeAssetFolderRow = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
  folderId: string,
): Promise<SharedAssetFolderAccessRow | null> => db.prepare(
  `WITH RECURSIVE ancestors(id, parent_id, workspace_id, depth) AS (
     SELECT f0.id, f0.parent_id, f0.workspace_id, 0
     FROM resource_folders f0
     WHERE f0.id = ? AND f0.workspace_id <> ? AND f0.deleted_at IS NULL
     UNION ALL
     SELECT p.id, p.parent_id, p.workspace_id, a.depth + 1
     FROM resource_folders p
     INNER JOIN ancestors a ON p.id = a.parent_id AND p.workspace_id = a.workspace_id
     WHERE p.deleted_at IS NULL AND a.depth < ${MAX_SHARED_ASSET_FOLDER_DEPTH}
   )
   SELECT f.id, f.workspace_id, f.parent_id, f.name, f.revision, f.created_at, f.updated_at,
          a.id AS share_root_folder_id, ias.show_location
   FROM resource_folders f
   INNER JOIN users tu ON tu.id = ? AND tu.is_disabled = 0
   INNER JOIN ancestors a ON a.workspace_id = f.workspace_id
   INNER JOIN internal_asset_shares ias
     ON ias.folder_id = a.id
    AND ias.workspace_id = a.workspace_id
    AND ias.target_user_id = ?
    AND (ias.expires_at IS NULL OR ias.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   WHERE f.id = ? AND f.workspace_id <> ? AND f.deleted_at IS NULL
   ORDER BY a.depth ASC, ias.updated_at DESC
   LIMIT 1`,
).bind(folderId, viewerWorkspaceId, targetUserId, targetUserId, folderId, viewerWorkspaceId)
  .first<SharedAssetFolderAccessRow>();

const clipSharedFolderPath = <T extends { id: string }>(path: T[], rootId: string | null | undefined) => {
  if (!rootId) return [];
  const rootIndex = path.findIndex((item) => item.id === rootId);
  return rootIndex >= 0 ? path.slice(rootIndex) : [];
};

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
    return { where: conditions.join(" AND "), binds };
  };
  const resourceFilter = sharedAssetFilter("r.filename");
  const folderFilter = sharedAssetFilter("f.name");
  const sharedFolderConditions = [
    "s.target_user_id = ?",
    "s.workspace_id <> ?",
    "s.folder_id IS NOT NULL",
  ];
  const sharedFolderBinds: Array<string | number> = [targetUserId, viewerWorkspaceId];
  if (sharedFrom) {
    sharedFolderConditions.push("s.created_at >= ?");
    sharedFolderBinds.push(sharedFrom);
  }
  if (sharedTo) {
    sharedFolderConditions.push("s.created_at < ?");
    sharedFolderBinds.push(sharedTo);
  }
  const nestedFilter = searchPattern
    ? "lower(COALESCE(r.filename, '')) LIKE lower(?) ESCAPE '\\'"
    : "0 = 1";
  const cursorClause = cursor
    ? "AND (shared_at < ? OR (shared_at = ? AND result_id < ?))"
    : "";
  const binds: Array<string | number> = [
    ...resourceFilter.binds,
    ...folderFilter.binds,
    ...(searchPattern ? sharedFolderBinds : []),
    ...(searchPattern ? [searchPattern] : []),
    ...(cursor ? [cursor.updatedAt, cursor.updatedAt, cursor.id] : []),
    limit + 1,
  ];
  const nestedCtes = searchPattern
    ? `,
       shared_folder_roots AS (
         SELECT s.id AS share_id, s.created_at AS shared_at,
                u.id AS owner_user_id, u.username AS owner_username,
                u.display_name AS owner_display_name, f.workspace_id, f.id AS folder_id
         FROM internal_asset_shares s
         INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
         INNER JOIN users u ON u.id = s.created_by AND u.is_disabled = 0
         INNER JOIN resource_folders f
           ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
         WHERE ${sharedFolderConditions.join(" AND ")}
       ),
       folder_tree(
         share_id, shared_at, owner_user_id, owner_username, owner_display_name,
         workspace_id, root_folder_id, folder_id, depth
       ) AS (
         SELECT share_id, shared_at, owner_user_id, owner_username, owner_display_name,
                workspace_id, folder_id, folder_id, 0
         FROM shared_folder_roots
         UNION ALL
         SELECT ft.share_id, ft.shared_at, ft.owner_user_id, ft.owner_username, ft.owner_display_name,
                ft.workspace_id, ft.root_folder_id, child.id, ft.depth + 1
         FROM folder_tree ft
         INNER JOIN resource_folders child
           ON child.parent_id = ft.folder_id AND child.workspace_id = ft.workspace_id
         WHERE child.deleted_at IS NULL AND ft.depth < ${MAX_SHARED_ASSET_FOLDER_DEPTH}
       ),
       nested_resource_hits AS (
         SELECT 'resource' AS target_type, 1 AS source_rank,
                ft.share_id || ':' || r.id AS result_id, r.id AS target_id,
                ft.share_id, ft.shared_at,
                ft.owner_user_id, ft.owner_username, ft.owner_display_name,
                r.folder_id AS path_folder_id,
                r.id AS resource_id, r.public_code AS resource_public_code,
                r.workspace_id AS resource_workspace_id, r.folder_id AS resource_folder_id,
                r.memo_id AS resource_memo_id, r.original_memo_id AS resource_original_memo_id,
                r.bucket_name AS resource_bucket_name, r.object_key AS resource_object_key,
                r.storage_config_id AS resource_storage_config_id, r.kind AS resource_kind,
                r.asset_category AS resource_asset_category, r.mime_type AS resource_mime_type,
                r.filename AS resource_filename, r.name_key AS resource_name_key,
                r.byte_size AS resource_byte_size, r.sha256 AS resource_sha256,
                r.width AS resource_width, r.height AS resource_height,
                r.revision AS resource_revision, r.created_at AS resource_created_at,
                r.updated_at AS resource_updated_at, r.is_deleted AS resource_is_deleted,
                NULL AS folder_record_id, NULL AS folder_workspace_id,
                NULL AS folder_parent_id, NULL AS folder_name,
                NULL AS folder_revision, NULL AS folder_created_at, NULL AS folder_updated_at
         FROM folder_tree ft
         INNER JOIN resources r
           ON r.workspace_id = ft.workspace_id AND r.folder_id = ft.folder_id AND r.is_deleted = 0
         WHERE ${nestedFilter}
       )`
    : "";
  const nestedCandidates = searchPattern
    ? `UNION ALL
       SELECT * FROM nested_resource_hits`
    : "";
  const rows = await db.prepare(
    `WITH RECURSIVE
       direct_resource_hits AS (
         SELECT 'resource' AS target_type, 0 AS source_rank,
                s.id AS result_id, r.id AS target_id, s.id AS share_id, s.created_at AS shared_at,
                u.id AS owner_user_id, u.username AS owner_username,
                u.display_name AS owner_display_name, r.folder_id AS path_folder_id,
                r.id AS resource_id, r.public_code AS resource_public_code,
                r.workspace_id AS resource_workspace_id, r.folder_id AS resource_folder_id,
                r.memo_id AS resource_memo_id, r.original_memo_id AS resource_original_memo_id,
                r.bucket_name AS resource_bucket_name, r.object_key AS resource_object_key,
                r.storage_config_id AS resource_storage_config_id, r.kind AS resource_kind,
                r.asset_category AS resource_asset_category, r.mime_type AS resource_mime_type,
                r.filename AS resource_filename, r.name_key AS resource_name_key,
                r.byte_size AS resource_byte_size, r.sha256 AS resource_sha256,
                r.width AS resource_width, r.height AS resource_height,
                r.revision AS resource_revision, r.created_at AS resource_created_at,
                r.updated_at AS resource_updated_at, r.is_deleted AS resource_is_deleted,
                NULL AS folder_record_id, NULL AS folder_workspace_id,
                NULL AS folder_parent_id, NULL AS folder_name,
                NULL AS folder_revision, NULL AS folder_created_at, NULL AS folder_updated_at
         FROM internal_asset_shares s
         INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
         INNER JOIN users u ON u.id = s.created_by AND u.is_disabled = 0
         INNER JOIN resources r
           ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
         WHERE ${resourceFilter.where}
       ),
       direct_folder_hits AS (
         SELECT 'folder' AS target_type, 0 AS source_rank,
                s.id AS result_id, f.id AS target_id, s.id AS share_id, s.created_at AS shared_at,
                u.id AS owner_user_id, u.username AS owner_username,
                u.display_name AS owner_display_name, f.id AS path_folder_id,
                NULL AS resource_id, NULL AS resource_public_code,
                NULL AS resource_workspace_id, NULL AS resource_folder_id,
                NULL AS resource_memo_id, NULL AS resource_original_memo_id,
                NULL AS resource_bucket_name, NULL AS resource_object_key,
                NULL AS resource_storage_config_id, NULL AS resource_kind,
                NULL AS resource_asset_category, NULL AS resource_mime_type,
                NULL AS resource_filename, NULL AS resource_name_key,
                NULL AS resource_byte_size, NULL AS resource_sha256,
                NULL AS resource_width, NULL AS resource_height,
                NULL AS resource_revision, NULL AS resource_created_at,
                NULL AS resource_updated_at, NULL AS resource_is_deleted,
                f.id AS folder_record_id, f.workspace_id AS folder_workspace_id,
                f.parent_id AS folder_parent_id, f.name AS folder_name,
                f.revision AS folder_revision, f.created_at AS folder_created_at,
                f.updated_at AS folder_updated_at
         FROM internal_asset_shares s
         INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
         INNER JOIN users u ON u.id = s.created_by AND u.is_disabled = 0
         INNER JOIN resource_folders f
           ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
         WHERE ${folderFilter.where}
       )${nestedCtes},
       candidate_hits AS (
         SELECT * FROM direct_resource_hits
         UNION ALL
         SELECT * FROM direct_folder_hits
         ${nestedCandidates}
       ),
       ranked_hits AS (
         SELECT candidate_hits.*,
                ROW_NUMBER() OVER (
                  PARTITION BY target_type, target_id
                  ORDER BY source_rank ASC, shared_at DESC, share_id DESC, result_id DESC
                ) AS hit_rank
         FROM candidate_hits
       )
     SELECT result_id, target_type, target_id, share_id, shared_at,
            owner_user_id, owner_username, owner_display_name, path_folder_id,
            resource_id, resource_public_code, resource_workspace_id, resource_folder_id,
            resource_memo_id, resource_original_memo_id, resource_bucket_name,
            resource_object_key, resource_storage_config_id, resource_kind,
            resource_asset_category, resource_mime_type, resource_filename,
            resource_name_key, resource_byte_size, resource_sha256, resource_width,
            resource_height, resource_revision, resource_created_at, resource_updated_at,
            resource_is_deleted, folder_record_id, folder_workspace_id, folder_parent_id,
            folder_name, folder_revision, folder_created_at, folder_updated_at
     FROM ranked_hits
     WHERE hit_rank = 1
       ${cursorClause}
     ORDER BY shared_at DESC, result_id DESC
     LIMIT ?`,
  ).bind(...binds).all<SharedAssetListRow>();

  const page = rows.results.slice(0, limit);
  const last = page.at(-1);
  const shareIds = Array.from(new Set(page.map((row) => row.share_id).filter(Boolean)));
  const shareRows = shareIds.length > 0
    ? await db.prepare(
      `SELECT id, permission, expires_at, view_count, last_viewed_at,
              track_views, show_location, resource_id, folder_id
       FROM internal_asset_shares
       WHERE id IN (SELECT value FROM json_each(?))`,
    ).bind(JSON.stringify(shareIds)).all<{
      id: string;
      permission: InternalSharePermission;
      expires_at: string | null;
      view_count: number;
      last_viewed_at: string | null;
      track_views: number;
      show_location: number;
      resource_id: string | null;
      folder_id: string | null;
    }>()
    : { results: [] };
  const shareMeta = new Map(shareRows.results.map((row) => [row.id, row]));
  const paths = await getResourceFolderBreadcrumbs(
    db,
    page.flatMap((row) => row.path_folder_id ? [row.path_folder_id] : []),
  );

  const assets = page.map<SharedWithMeAsset>((row) => {
    const share = shareMeta.get(row.share_id);
    const owner = {
      id: row.owner_user_id,
      username: row.owner_username,
      displayName: row.owner_display_name,
    };
    const fullPath = row.path_folder_id ? paths.get(row.path_folder_id) ?? [] : [];
    const path = share?.show_location === 0
      ? clipSharedFolderPath(fullPath, share.folder_id)
      : fullPath;
    if (row.target_type === "folder") {
      return {
        id: row.result_id,
        targetType: "folder",
        resourceId: null,
        folderId: row.target_id,
        name: row.folder_name ?? row.target_id,
        path,
        owner,
        shareId: row.share_id,
        sharedAt: row.shared_at,
        trackViews: share?.track_views === 1,
        showLocation: share?.show_location !== 0,
        ...internalShareCapabilities(share?.permission ?? "read", share?.expires_at ?? null),
        resource: null,
        folder: mapResourceFolder({
          id: row.folder_record_id!,
          workspace_id: row.folder_workspace_id!,
          parent_id: row.folder_parent_id,
          name: row.folder_name!,
          revision: row.folder_revision!,
          created_at: row.folder_created_at!,
          updated_at: row.folder_updated_at!,
        }),
      };
    }
    const resourceRow: ResourceRow = {
      id: row.resource_id!,
      public_code: row.resource_public_code!,
      workspace_id: row.resource_workspace_id!,
      folder_id: row.resource_folder_id!,
      memo_id: row.resource_memo_id,
      original_memo_id: row.resource_original_memo_id,
      bucket_name: row.resource_bucket_name!,
      object_key: row.resource_object_key!,
      storage_config_id: row.resource_storage_config_id!,
      kind: row.resource_kind!,
      asset_category: row.resource_asset_category!,
      mime_type: row.resource_mime_type,
      filename: row.resource_filename,
      name_key: row.resource_name_key!,
      byte_size: row.resource_byte_size!,
      sha256: row.resource_sha256,
      width: row.resource_width,
      height: row.resource_height,
      revision: row.resource_revision!,
      created_at: row.resource_created_at!,
      updated_at: row.resource_updated_at!,
      is_deleted: row.resource_is_deleted ?? 0,
    };
    return {
      id: row.result_id,
      targetType: "resource",
      resourceId: row.target_id,
      folderId: null,
      name: row.resource_filename ?? row.target_id,
      path,
      owner,
      shareId: row.share_id,
      sharedAt: row.shared_at,
      trackViews: share?.track_views === 1,
      showLocation: share?.show_location !== 0,
      ...internalShareCapabilities(share?.permission ?? "read", share?.expires_at ?? null),
      resource: mapResource(resourceRow),
      folder: null,
    };
  });
  return {
    assets,
    nextCursor: rows.results.length > limit && last
      ? encodeInternalShareCursor(last.shared_at, last.result_id)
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
    includeRecursiveCounts?: boolean;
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

  const [folders, rows, fullBreadcrumb, recursiveCounts] = await Promise.all([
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
    input.includeRecursiveCounts
      ? db.prepare(
        `WITH RECURSIVE subtree(id, parent_id, depth) AS (
           SELECT id, parent_id, 0
           FROM resource_folders
           WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
           UNION ALL
           SELECT child.id, child.parent_id, subtree.depth + 1
           FROM resource_folders child
           INNER JOIN subtree ON child.parent_id = subtree.id
           WHERE child.workspace_id = ? AND child.deleted_at IS NULL AND subtree.depth < 64
         )
         SELECT subtree.id, subtree.parent_id, subtree.depth,
                COUNT(resources.id) AS direct_file_count
         FROM subtree
         LEFT JOIN resources
           ON resources.folder_id = subtree.id
          AND resources.workspace_id = ?
          AND resources.is_deleted = 0
         GROUP BY subtree.id, subtree.parent_id, subtree.depth`,
      ).bind(folder.id, folder.workspace_id, folder.workspace_id, folder.workspace_id)
        .all<SharedAssetFolderCountRow>()
      : Promise.resolve(null),
  ]);
  const breadcrumb = folder.show_location === 0
    ? clipSharedFolderPath(fullBreadcrumb, folder.share_root_folder_id)
    : fullBreadcrumb;
  const page = rows.results.slice(0, limit);
  const last = page[page.length - 1];
  const rootFolder = mapResourceFolder(folder);
  const counts = new Map(recursiveCounts?.results.map((row) => [row.id, {
    fileCount: row.direct_file_count,
    folderCount: 0,
    parentId: row.parent_id,
    depth: row.depth,
  }]) ?? []);
  if (counts.size > 0) {
    const ordered = [...counts.entries()].sort((left, right) => right[1].depth - left[1].depth);
    for (const [, count] of ordered) {
      if (!count.parentId) continue;
      const parent = counts.get(count.parentId);
      if (!parent) continue;
      parent.fileCount += count.fileCount;
      parent.folderCount += count.folderCount + 1;
    }
    const root = counts.get(folder.id);
    if (root) {
      rootFolder.recursiveFileCount = root.fileCount;
      rootFolder.recursiveFolderCount = root.folderCount;
    }
  }
  const childFolders = folders.results.map((child) => {
    const count = counts.get(child.id);
    return {
      ...mapResourceFolder(child),
      ...(count ? {
        recursiveFileCount: count.fileCount,
        recursiveFolderCount: count.folderCount,
      } : {}),
    };
  });
  return {
    folder: rootFolder,
    breadcrumb,
    folders: childFolders,
    resources: page.map(mapResourceListItem),
    nextCursor: rows.results.length > limit && last
      ? encodeInternalShareCursor(last.created_at, last.id)
      : null,
  };
};
export const listSharedWithMeAssetFolderSearchHits = async (
  db: DatabaseAdapter,
  input: {
    userId: string;
    viewerWorkspaceId: string;
    folderId: string;
    query?: string | null;
    limit?: number;
  },
): Promise<AssetSearchHitsResponse> => {
  // Recipients may only search folders that sit inside a share granted to them.
  const folder = await getSharedWithMeAssetFolderRow(
    db,
    input.userId,
    input.viewerWorkspaceId,
    input.folderId,
  );
  if (!folder) throw new AppError("not_found", "Shared attachment folder not found", 404);
  const query = input.query?.trim() ?? "";
  if (!query) return { hits: [] };
  const hits = await listAssetFolderSearchHits(db, {
    query,
    roots: [{ key: "root", workspaceId: folder.workspace_id, folderId: folder.id }],
    limitPerRoot: clampNumber(input.limit ?? 50, 1, 100),
  });
  return { hits: hits.get("root") ?? [] };
};