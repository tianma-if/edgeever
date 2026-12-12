import {
  createExcerpt,
  docToText,
  emptyDoc,
  getDiagramSummary,
  getInfographicSummary,
  getPosterSummary,
  getTableSummary,
  getWhiteboardSummary,
  markdownToDoc,
  type InternalAssetShare,
  type InternalMemoShare,
  type InternalNotebookShare,
  type InternalShareCreateInput,
  type InternalShareRecipient,
  type ResourceFolder,
  type ResourceFolderItemsResponse,
  type SharedWithMeAsset,
  type SharedWithMeMemoDetail,
  type SharedWithMeMemoSummary,
  type SharedWithMeNotebook,
  type SharedWithMeSummary,
  type TiptapDoc,
} from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { getResourceFolderBreadcrumb } from "./asset-library-service";
import { AppError } from "./app-error";
import { audit } from "./audit";
import { clampNumber, createId, isoNow, parseJsonArray } from "./entity-utils";
import { escapeLike, type MemoSummaryRow } from "./memo-list-service";
import { buildMemoSearchQuery } from "./memo-search-index";
import { mapResource, mapResourceListItem, type ResourceListRow, type ResourceRow } from "./resource-service";
import type { DatabaseAdapter } from "./storage-contract";
import { hydrateSharedMemo } from "./table-memo-storage";
import { notebookIdsBind } from "./token-notebook-access";

const DEFAULT_SHARED_MEMO_LIMIT = 50;
const MAX_SHARED_MEMO_LIMIT = 100;
const MAX_NOTEBOOK_DEPTH = 64;

type RecipientRow = {
  id: string;
  username: string;
  display_name: string | null;
};

type InternalShareRow = {
  id: string;
  target_id: string;
  target_user_id: string;
  target_username: string;
  target_display_name: string | null;
  permission: "read";
  created_at: string;
  updated_at: string;
};

type SharedNotebookTreeRow = {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  root_shared_notebook_id: string;
  shared_at: string;
  owner_user_id: string;
  owner_username: string;
  owner_display_name: string | null;
  depth: number;
};

type SharedMemoSummaryRow = MemoSummaryRow & {
  owner_user_id: string;
  owner_username: string;
  owner_display_name: string | null;
  notebook_name: string | null;
  direct_shared_at: string | null;
  share_sort_at: string;
};

type SharedMemoDetailRow = SharedMemoSummaryRow & {
  workspace_id: string;
  content_json: string;
  content_markdown: string;
  content_text: string;
  content_hash: string;
  shared_table_revision?: number | null;
  stored_shared_table_revision?: number | null;
  source_memo_ids: string;
  merge_source_count: number;
  merged_into_memo_id: string | null;
};

type SharedMemoCursor = {
  updatedAt: string;
  id: string;
};

const parseDoc = (raw: string): TiptapDoc => {
  try {
    return JSON.parse(raw) as TiptapDoc;
  } catch {
    return emptyDoc();
  }
};

const encodeCursor = (updatedAt: string, id: string) => {
  const bytes = new TextEncoder().encode(JSON.stringify({ updatedAt, id }));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const decodeCursor = (value: string | undefined): SharedMemoCursor | null => {
  if (!value) return null;
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<SharedMemoCursor>;
    if (typeof parsed.updatedAt === "string" && typeof parsed.id === "string") {
      return { updatedAt: parsed.updatedAt, id: parsed.id };
    }
    return null;
  } catch {
    return null;
  }
};

const mapSharedMemoSummary = (
  row: SharedMemoSummaryRow,
  notebookShareMap: Map<string, SharedWithMeNotebook>,
): SharedWithMeMemoSummary => {
  const nbShare = notebookShareMap.get(row.notebook_id);
  const shareSource: "memo" | "notebook" = row.direct_shared_at ? "memo" : "notebook";
  const sharedAt = row.direct_shared_at ?? nbShare?.sharedAt ?? row.updated_at;
  const tableSummary = getTableSummary(row.content_markdown);
  if (tableSummary.tablePreview && row.shared_table_count != null) {
    tableSummary.tablePreview.recordCount = row.shared_table_count;
  }
  return {
    id: row.id,
    notebookId: row.notebook_id,
    title: row.title,
    excerpt:
      row.excerpt ||
      createExcerpt(row.content_text ?? "") ||
      createExcerpt(docToText(markdownToDoc(row.content_markdown ?? ""))),
    ...getDiagramSummary(row.content_markdown),
    ...getInfographicSummary(row.content_markdown),
    ...getPosterSummary(row.content_markdown),
    ...(row.is_poster !== undefined ? { poster: Boolean(row.is_poster) } : {}),
    ...getWhiteboardSummary(row.content_markdown),
    ...(row.is_whiteboard !== undefined ? { whiteboard: Boolean(row.is_whiteboard) } : {}),
    ...tableSummary,
    tags: parseJsonArray(row.tags_json),
    isPinned: Boolean(row.is_pinned),
    isArchived: Boolean(row.is_archived),
    isDeleted: Boolean(row.is_deleted),
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    owner: {
      id: row.owner_user_id,
      username: row.owner_username,
      displayName: row.owner_display_name,
    },
    notebookName: row.notebook_name,
    shareSource,
    sharedAt,
    permission: "read",
  };
};

const resolveRecipientUser = async (
  db: DatabaseAdapter,
  currentUserId: string,
  workspaceId: string,
  input: InternalShareCreateInput,
) => {
  const row = input.userId
    ? await db.prepare(
      `SELECT u.id, u.username, u.display_name, wm.workspace_id
       FROM users u
       INNER JOIN workspace_members wm ON wm.user_id = u.id
       WHERE u.id = ? AND u.is_disabled = 0`,
    ).bind(input.userId).first<RecipientRow & { workspace_id: string }>()
    : await db.prepare(
      `SELECT u.id, u.username, u.display_name, wm.workspace_id
       FROM users u
       INNER JOIN workspace_members wm ON wm.user_id = u.id
       WHERE u.username = ? AND u.is_disabled = 0`,
    ).bind(input.username?.trim() ?? "").first<RecipientRow & { workspace_id: string }>();

  if (!row) {
    throw new AppError("not_found", "Target user not found or disabled", 404);
  }
  if (row.id === currentUserId || row.workspace_id === workspaceId) {
    throw new AppError("cannot_share_with_self", "Cannot share with your own account", 400);
  }
  return row;
};

export const listInternalShareRecipients = async (
  db: DatabaseAdapter,
  currentUserId: string,
  query?: string,
): Promise<InternalShareRecipient[]> => {
  const trimmed = query?.trim() ?? "";
  const hasQuery = trimmed.length > 0;
  const like = `%${escapeLike(trimmed)}%`;
  const sql = `SELECT u.id, u.username, u.display_name
    FROM users u
    INNER JOIN workspace_members wm ON wm.user_id = u.id
    WHERE u.is_disabled = 0 AND u.id <> ?
      ${hasQuery ? "AND (u.username LIKE ? ESCAPE '\\' OR COALESCE(u.display_name, '') LIKE ? ESCAPE '\\')" : ""}
    ORDER BY u.username ASC
    LIMIT 50`;
  const rows = await (hasQuery
    ? db.prepare(sql).bind(currentUserId, like, like)
    : db.prepare(sql).bind(currentUserId)).all<RecipientRow>();
  return rows.results.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
  }));
};

export const listMemoInternalShares = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
): Promise<InternalMemoShare[] | null> => {
  const memo = await db.prepare(
    `SELECT m.id
     FROM memos m
     INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
     WHERE m.id = ? AND m.workspace_id = ? AND m.is_deleted = 0 AND n.is_deleted = 0`,
  ).bind(memoId, workspaceId).first<{ id: string }>();
  if (!memo) return null;

  const rows = await db.prepare(
    `SELECT s.id, s.memo_id AS target_id, s.target_user_id, u.username AS target_username,
            u.display_name AS target_display_name, s.permission, s.created_at, s.updated_at
     FROM internal_memo_shares s
     INNER JOIN users u ON u.id = s.target_user_id
     WHERE s.memo_id = ? AND s.workspace_id = ? AND u.is_disabled = 0
     ORDER BY s.updated_at DESC, u.username ASC`,
  ).bind(memoId, workspaceId).all<InternalShareRow>();

  return rows.results.map((row) => ({
    id: row.id,
    memoId: row.target_id,
    targetUserId: row.target_user_id,
    targetUsername: row.target_username,
    targetDisplayName: row.target_display_name,
    permission: row.permission,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
};

export const grantMemoInternalShare = async (
  db: DatabaseAdapter,
  workspaceId: string,
  currentUserId: string,
  memoId: string,
  input: InternalShareCreateInput,
  actor: AuditActor,
): Promise<InternalMemoShare> => {
  const memo = await db.prepare(
    `SELECT m.id
     FROM memos m
     INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
     WHERE m.id = ? AND m.workspace_id = ? AND m.is_deleted = 0 AND n.is_deleted = 0`,
  ).bind(memoId, workspaceId).first<{ id: string }>();
  if (!memo) throw new AppError("not_found", "Memo not found", 404);

  const recipient = await resolveRecipientUser(db, currentUserId, workspaceId, input);
  const now = isoNow();
  const id = createId("ish");

  await db.prepare(
    `INSERT INTO internal_memo_shares (id, memo_id, workspace_id, target_user_id, permission, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'read', ?, ?, ?)
     ON CONFLICT(memo_id, target_user_id) DO UPDATE SET
       permission = excluded.permission,
       updated_at = excluded.updated_at`,
  ).bind(id, memoId, workspaceId, recipient.id, actor.actorId, now, now).run();

  await audit(db, actor.actorType, actor.actorId, "internal_memo_share.grant", "memo", memoId, {
    targetUserId: recipient.id,
    permission: "read",
  });

  const saved = await db.prepare(
    `SELECT s.id, s.memo_id AS target_id, s.target_user_id, u.username AS target_username,
            u.display_name AS target_display_name, s.permission, s.created_at, s.updated_at
     FROM internal_memo_shares s
     INNER JOIN users u ON u.id = s.target_user_id
     WHERE s.memo_id = ? AND s.workspace_id = ? AND s.target_user_id = ?`,
  ).bind(memoId, workspaceId, recipient.id).first<InternalShareRow>();
  if (!saved) throw new AppError("internal_error", "Failed to read saved share", 500);

  return {
    id: saved.id,
    memoId: saved.target_id,
    targetUserId: saved.target_user_id,
    targetUsername: saved.target_username,
    targetDisplayName: saved.target_display_name,
    permission: saved.permission,
    createdAt: saved.created_at,
    updatedAt: saved.updated_at,
  };
};

export const revokeMemoInternalShare = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
  targetUserId: string,
  actor: AuditActor,
): Promise<boolean> => {
  const memo = await db.prepare(`SELECT id FROM memos WHERE id = ? AND workspace_id = ?`)
    .bind(memoId, workspaceId).first<{ id: string }>();
  if (!memo) throw new AppError("not_found", "Memo not found", 404);

  const deleted = await db.prepare(
    `DELETE FROM internal_memo_shares WHERE memo_id = ? AND workspace_id = ? AND target_user_id = ?`,
  ).bind(memoId, workspaceId, targetUserId).run();
  if ((deleted.meta?.changes ?? 0) === 0) return false;

  await audit(db, actor.actorType, actor.actorId, "internal_memo_share.revoke", "memo", memoId, {
    targetUserId,
  });
  return true;
};

export const listNotebookInternalShares = async (
  db: DatabaseAdapter,
  workspaceId: string,
  notebookId: string,
): Promise<InternalNotebookShare[] | null> => {
  const notebook = await db.prepare(
    `SELECT id FROM notebooks WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
  ).bind(notebookId, workspaceId).first<{ id: string }>();
  if (!notebook) return null;

  const rows = await db.prepare(
    `SELECT s.id, s.notebook_id AS target_id, s.target_user_id, u.username AS target_username,
            u.display_name AS target_display_name, s.permission, s.created_at, s.updated_at
     FROM internal_notebook_shares s
     INNER JOIN users u ON u.id = s.target_user_id
     WHERE s.notebook_id = ? AND s.workspace_id = ? AND u.is_disabled = 0
     ORDER BY s.updated_at DESC, u.username ASC`,
  ).bind(notebookId, workspaceId).all<InternalShareRow>();

  return rows.results.map((row) => ({
    id: row.id,
    notebookId: row.target_id,
    targetUserId: row.target_user_id,
    targetUsername: row.target_username,
    targetDisplayName: row.target_display_name,
    permission: row.permission,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
};

export const grantNotebookInternalShare = async (
  db: DatabaseAdapter,
  workspaceId: string,
  currentUserId: string,
  notebookId: string,
  input: InternalShareCreateInput,
  actor: AuditActor,
): Promise<InternalNotebookShare> => {
  const notebook = await db.prepare(
    `SELECT id FROM notebooks WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
  ).bind(notebookId, workspaceId).first<{ id: string }>();
  if (!notebook) throw new AppError("not_found", "Notebook not found", 404);

  const recipient = await resolveRecipientUser(db, currentUserId, workspaceId, input);
  const now = isoNow();
  const id = createId("inb");

  await db.prepare(
    `INSERT INTO internal_notebook_shares (id, notebook_id, workspace_id, target_user_id, permission, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'read', ?, ?, ?)
     ON CONFLICT(notebook_id, target_user_id) DO UPDATE SET
       permission = excluded.permission,
       updated_at = excluded.updated_at`,
  ).bind(id, notebookId, workspaceId, recipient.id, actor.actorId, now, now).run();

  await audit(db, actor.actorType, actor.actorId, "internal_notebook_share.grant", "notebook", notebookId, {
    targetUserId: recipient.id,
    permission: "read",
  });

  const saved = await db.prepare(
    `SELECT s.id, s.notebook_id AS target_id, s.target_user_id, u.username AS target_username,
            u.display_name AS target_display_name, s.permission, s.created_at, s.updated_at
     FROM internal_notebook_shares s
     INNER JOIN users u ON u.id = s.target_user_id
     WHERE s.notebook_id = ? AND s.workspace_id = ? AND s.target_user_id = ?`,
  ).bind(notebookId, workspaceId, recipient.id).first<InternalShareRow>();
  if (!saved) throw new AppError("internal_error", "Failed to read saved share", 500);

  return {
    id: saved.id,
    notebookId: saved.target_id,
    targetUserId: saved.target_user_id,
    targetUsername: saved.target_username,
    targetDisplayName: saved.target_display_name,
    permission: saved.permission,
    createdAt: saved.created_at,
    updatedAt: saved.updated_at,
  };
};

export const revokeNotebookInternalShare = async (
  db: DatabaseAdapter,
  workspaceId: string,
  notebookId: string,
  targetUserId: string,
  actor: AuditActor,
): Promise<boolean> => {
  const notebook = await db.prepare(`SELECT id FROM notebooks WHERE id = ? AND workspace_id = ?`)
    .bind(notebookId, workspaceId).first<{ id: string }>();
  if (!notebook) throw new AppError("not_found", "Notebook not found", 404);

  const deleted = await db.prepare(
    `DELETE FROM internal_notebook_shares WHERE notebook_id = ? AND workspace_id = ? AND target_user_id = ?`,
  ).bind(notebookId, workspaceId, targetUserId).run();
  if ((deleted.meta?.changes ?? 0) === 0) return false;

  await audit(db, actor.actorType, actor.actorId, "internal_notebook_share.revoke", "notebook", notebookId, {
    targetUserId,
  });
  return true;
};

export const getSharedWithMeSummary = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
): Promise<SharedWithMeSummary> => {
  const row = await db.prepare(
    `SELECT (
       EXISTS (
         SELECT 1
         FROM internal_memo_shares ims
         INNER JOIN users tu ON tu.id = ims.target_user_id AND tu.is_disabled = 0
         INNER JOIN memos m ON m.id = ims.memo_id AND m.workspace_id = ims.workspace_id AND m.is_deleted = 0
         INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id AND n.is_deleted = 0
         INNER JOIN workspace_members wm ON wm.workspace_id = ims.workspace_id
         INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
         WHERE ims.target_user_id = ? AND ims.workspace_id <> ?
       )
       OR EXISTS (
         SELECT 1
         FROM internal_notebook_shares ins
         INNER JOIN users tu ON tu.id = ins.target_user_id AND tu.is_disabled = 0
         INNER JOIN notebooks n ON n.id = ins.notebook_id AND n.workspace_id = ins.workspace_id AND n.is_deleted = 0
         INNER JOIN workspace_members wm ON wm.workspace_id = ins.workspace_id
         INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
         WHERE ins.target_user_id = ? AND ins.workspace_id <> ?
       )
     ) AS has_shared`,
  ).bind(targetUserId, viewerWorkspaceId, targetUserId, viewerWorkspaceId).first<{ has_shared: number }>();

  return {
    hasShared: Boolean(row?.has_shared),
  };
};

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
  const recipient = await resolveRecipientUser(db, currentUserId, workspaceId, input);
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

export const getSharedWithMeAssetResourceRow = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
  resourceId: string,
): Promise<ResourceRow | null> => {
  const row = await db.prepare(
    `SELECT r.id, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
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
             WHERE p.deleted_at IS NULL AND a.depth < ${MAX_NOTEBOOK_DEPTH}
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
const MAX_SHARED_ASSET_FOLDER_DEPTH = 64;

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
  const cursor = decodeCursor(input.cursor ?? undefined);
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
      `SELECT r.id, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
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
      ? encodeCursor(last.created_at, last.id)
      : null,
  };
};
export const listSharedWithMeNotebooks = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
): Promise<SharedWithMeNotebook[]> => {
  const rows = await db.prepare(
    `WITH RECURSIVE tree(
       id, parent_id, workspace_id, name, sort_order, root_shared_notebook_id,
       shared_at, owner_user_id, owner_username, owner_display_name, depth
     ) AS (
       SELECT n.id, n.parent_id, n.workspace_id, n.name, n.sort_order, n.id,
              ins.updated_at, u.id, u.username, u.display_name, 0
       FROM internal_notebook_shares ins
       INNER JOIN users tu ON tu.id = ins.target_user_id AND tu.is_disabled = 0
       INNER JOIN notebooks n ON n.id = ins.notebook_id AND n.workspace_id = ins.workspace_id
       INNER JOIN workspace_members wm ON wm.workspace_id = ins.workspace_id
       INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
       WHERE ins.target_user_id = ? AND ins.workspace_id <> ? AND n.is_deleted = 0

       UNION

       SELECT c.id, c.parent_id, c.workspace_id, c.name, c.sort_order, t.root_shared_notebook_id,
              t.shared_at, t.owner_user_id, t.owner_username, t.owner_display_name, t.depth + 1
       FROM notebooks c
       INNER JOIN tree t ON c.parent_id = t.id AND c.workspace_id = t.workspace_id
       WHERE c.is_deleted = 0 AND t.depth < ?
     )
     SELECT id, parent_id, name, sort_order, root_shared_notebook_id,
            shared_at, owner_user_id, owner_username, owner_display_name, depth
     FROM tree
     ORDER BY depth ASC, shared_at DESC, sort_order ASC, name ASC`,
  ).bind(targetUserId, viewerWorkspaceId, MAX_NOTEBOOK_DEPTH).all<SharedNotebookTreeRow>();

  const byId = new Map<string, SharedNotebookTreeRow>();
  for (const row of rows.results) {
    const existing = byId.get(row.id);
    if (!existing || row.depth < existing.depth || (row.depth === existing.depth && row.shared_at > existing.shared_at)) {
      byId.set(row.id, row);
    }
  }

  return Array.from(byId.values()).map((row) => ({
    id: row.id,
    name: row.name,
    parentId: row.parent_id && byId.has(row.parent_id) ? row.parent_id : null,
    rootSharedNotebookId: row.root_shared_notebook_id,
    owner: {
      id: row.owner_user_id,
      username: row.owner_username,
      displayName: row.owner_display_name,
    },
    sharedAt: row.shared_at,
    permission: "read",
  }));
};

const collectSubtreeIds = (notebooks: SharedWithMeNotebook[], rootId: string): string[] => {
  if (!notebooks.some((item) => item.id === rootId)) return [];
  const childrenByParent = new Map<string, string[]>();
  for (const item of notebooks) {
    if (!item.parentId) continue;
    const list = childrenByParent.get(item.parentId) ?? [];
    list.push(item.id);
    childrenByParent.set(item.parentId, list);
  }
  const result: string[] = [];
  const queue = [rootId];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (seen.has(current)) continue;
    seen.add(current);
    result.push(current);
    for (const childId of childrenByParent.get(current) ?? []) {
      queue.push(childId);
    }
  }
  return result;
};

export const listSharedWithMeMemos = async (
  db: DatabaseAdapter,
  input: {
    userId: string;
    viewerWorkspaceId: string;
    notebookId?: string;
    query?: string;
    limit?: number;
    cursor?: string;
  },
): Promise<{ memos: SharedWithMeMemoSummary[]; nextCursor: string | null }> => {
  const limit = clampNumber(input.limit ?? DEFAULT_SHARED_MEMO_LIMIT, 1, MAX_SHARED_MEMO_LIMIT);
  const cursor = decodeCursor(input.cursor);
  const query = input.query?.trim() ?? "";

  const sharedNotebooks = await listSharedWithMeNotebooks(db, input.userId, input.viewerWorkspaceId);
  const notebookMap = new Map(sharedNotebooks.map((item) => [item.id, item]));

  let scopeClause: string;
  let scopeBinds: unknown[];
  if (input.notebookId) {
    const scopedNotebookIds = collectSubtreeIds(sharedNotebooks, input.notebookId);
    if (scopedNotebookIds.length === 0) {
      return { memos: [], nextCursor: null };
    }
    scopeClause = `m.notebook_id IN (SELECT value FROM json_each(?))`;
    scopeBinds = [notebookIdsBind(scopedNotebookIds)];
  } else {
    const notebookIds = sharedNotebooks.map((item) => item.id);
    scopeClause = notebookIds.length > 0
      ? `(ims.memo_id IS NOT NULL OR m.notebook_id IN (SELECT value FROM json_each(?)))`
      : `ims.memo_id IS NOT NULL`;
    scopeBinds = notebookIds.length > 0 ? [notebookIdsBind(notebookIds)] : [];
  }

  const conditions = [
    "m.is_deleted = 0",
    "n.is_deleted = 0",
    "u.is_disabled = 0",
    "tu.is_disabled = 0",
    "m.workspace_id <> ?",
    scopeClause,
  ];
  const binds: unknown[] = [input.userId, input.userId, input.viewerWorkspaceId, ...scopeBinds];

  if (cursor) {
    conditions.push("(m.updated_at < ? OR (m.updated_at = ? AND m.id < ?))");
    binds.push(cursor.updatedAt, cursor.updatedAt, cursor.id);
  }

  let ctePrefix = "";
  let searchJoin = "";
  let searchPrefixBinds: unknown[] = [];
  if (query) {
    const like = `%${escapeLike(query)}%`;
    const searchQuery = buildMemoSearchQuery(query);
    if (searchQuery.strict) {
      ctePrefix = `WITH raw_matches(memo_id) AS (
        SELECT memo_id FROM memos_fts WHERE memos_fts MATCH ?
        UNION ALL
        SELECT m.id
        FROM memo_search_documents s
        INNER JOIN memos m ON m.id = s.memo_id
        INNER JOIN memo_contents c ON c.memo_id = m.id
        WHERE s.segmented_version = 0
          AND (m.title LIKE ? ESCAPE '\\' OR c.content_text LIKE ? ESCAPE '\\' OR m.tags_json LIKE ? ESCAPE '\\')
      ),
      search_matches AS (
        SELECT DISTINCT memo_id FROM raw_matches
      ) `;
      searchJoin = "INNER JOIN search_matches sm ON sm.memo_id = m.id";
      searchPrefixBinds = [searchQuery.strict, like, like, like];
    } else {
      conditions.push("(m.title LIKE ? ESCAPE '\\' OR mc.content_text LIKE ? ESCAPE '\\' OR m.tags_json LIKE ? ESCAPE '\\')");
      binds.push(like, like, like);
    }
  }

  const sql = `${ctePrefix}
    SELECT m.id, m.notebook_id, n.name AS notebook_name, m.title, m.excerpt, m.tags_json,
           m.is_pinned, m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at,
           mc.revision, mc.content_text, mc.content_markdown,
           CASE WHEN mc.shared_table_revision IS NOT NULL THEN (
             SELECT row_count FROM ee_table_heads h
             WHERE h.workspace_id = m.workspace_id AND h.table_id = m.id
             ORDER BY h.migration_run_id DESC LIMIT 1
           ) END AS shared_table_count,
           u.id AS owner_user_id, u.username AS owner_username, u.display_name AS owner_display_name,
           ims.updated_at AS direct_shared_at,
           m.updated_at AS share_sort_at
    FROM memos m
    INNER JOIN memo_contents mc ON mc.memo_id = m.id
    INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
    INNER JOIN workspace_members wm ON wm.workspace_id = m.workspace_id
    INNER JOIN users u ON u.id = wm.user_id
    INNER JOIN users tu ON tu.id = ?
    LEFT JOIN internal_memo_shares ims ON ims.memo_id = m.id AND ims.target_user_id = ?
    ${searchJoin}
    WHERE ${conditions.join(" AND ")}
    ORDER BY m.updated_at DESC, m.id DESC
    LIMIT ?`;

  const rows = await db.prepare(sql)
    .bind(...searchPrefixBinds, ...binds, limit + 1)
    .all<SharedMemoSummaryRow>();

  const hasMore = rows.results.length > limit;
  const pageRows = hasMore ? rows.results.slice(0, limit) : rows.results;
  const last = pageRows[pageRows.length - 1];
  return {
    memos: pageRows.map((row) => mapSharedMemoSummary(row, notebookMap)),
    nextCursor: hasMore && last ? encodeCursor(last.updated_at, last.id) : null,
  };
};

const sharedAncestorCheckSql = `EXISTS (
  WITH RECURSIVE ancestors(id, parent_id, workspace_id, depth) AS (
    SELECT n.id, n.parent_id, n.workspace_id, 0
    FROM notebooks n
    WHERE n.id = m.notebook_id AND n.workspace_id = m.workspace_id AND n.is_deleted = 0
    UNION
    SELECT p.id, p.parent_id, p.workspace_id, a.depth + 1
    FROM notebooks p
    INNER JOIN ancestors a ON p.id = a.parent_id AND p.workspace_id = a.workspace_id
    WHERE p.is_deleted = 0 AND a.depth < ${MAX_NOTEBOOK_DEPTH}
  )
  SELECT 1
  FROM ancestors a
  INNER JOIN internal_notebook_shares ins
    ON ins.notebook_id = a.id AND ins.workspace_id = a.workspace_id AND ins.target_user_id = ?
)`;

export const canUserReadInternallySharedMemo = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
  memoId: string,
): Promise<boolean> => {
  const row = await db.prepare(
    `SELECT 1 AS ok
     FROM memos m
     INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
     INNER JOIN workspace_members wm ON wm.workspace_id = m.workspace_id
     INNER JOIN users u ON u.id = wm.user_id
     INNER JOIN users tu ON tu.id = ?
     WHERE m.id = ? AND m.is_deleted = 0 AND n.is_deleted = 0
       AND u.is_disabled = 0 AND tu.is_disabled = 0 AND m.workspace_id <> ?
       AND (
         EXISTS (
           SELECT 1 FROM internal_memo_shares ims
           WHERE ims.memo_id = m.id AND ims.workspace_id = m.workspace_id AND ims.target_user_id = ?
         )
         OR ${sharedAncestorCheckSql}
       )
     LIMIT 1`,
  ).bind(targetUserId, memoId, viewerWorkspaceId, targetUserId, targetUserId).first<{ ok: number }>();
  return Boolean(row?.ok);
};

export const getSharedWithMeResourceRow = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
  resourceId: string,
): Promise<ResourceRow | null> => {
  const row = await db.prepare(
    `SELECT r.id, r.workspace_id, r.folder_id, r.memo_id, r.original_memo_id, r.bucket_name,
            r.object_key, r.storage_config_id, r.kind, r.asset_category, r.mime_type,
            r.filename, r.name_key, r.byte_size, r.sha256, r.width, r.height, r.revision,
            r.created_at, r.updated_at, r.is_deleted
     FROM resources r
     INNER JOIN memo_resource_references ref ON ref.resource_id = r.id
     INNER JOIN memos m ON m.id = ref.memo_id
     INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
     INNER JOIN workspace_members wm ON wm.workspace_id = m.workspace_id
     INNER JOIN users u ON u.id = wm.user_id
     INNER JOIN users tu ON tu.id = ?
     WHERE r.id = ? AND r.is_deleted = 0 AND m.is_deleted = 0 AND n.is_deleted = 0
       AND u.is_disabled = 0 AND tu.is_disabled = 0 AND m.workspace_id <> ?
       AND (
         EXISTS (
           SELECT 1 FROM internal_memo_shares ims
           WHERE ims.memo_id = m.id AND ims.workspace_id = m.workspace_id AND ims.target_user_id = ?
         )
         OR ${sharedAncestorCheckSql}
       )
     LIMIT 1`,
  ).bind(targetUserId, resourceId, viewerWorkspaceId, targetUserId, targetUserId).first<ResourceRow>();
  return row ?? null;
};

export const getSharedWithMeMemoDetail = async (
  db: DatabaseAdapter,
  targetUserId: string,
  viewerWorkspaceId: string,
  memoId: string,
): Promise<SharedWithMeMemoDetail | null> => {
  const row = await db.prepare(
    `SELECT m.id, m.workspace_id, m.notebook_id, n.name AS notebook_name, m.title, m.excerpt, m.tags_json,
            m.is_pinned, m.is_archived, m.is_deleted, m.created_at, m.updated_at, m.deleted_at,
            c.revision, c.content_json, c.content_markdown, c.content_text, c.content_hash,
            c.shared_table_revision, c.stored_shared_table_revision,
            m.source_memo_ids, m.merge_source_count, m.merged_into_memo_id,
            u.id AS owner_user_id, u.username AS owner_username, u.display_name AS owner_display_name,
            ims.updated_at AS direct_shared_at,
            COALESCE(
              ims.updated_at,
              (
                WITH RECURSIVE ancestors(id, parent_id, workspace_id, depth) AS (
                  SELECT n0.id, n0.parent_id, n0.workspace_id, 0
                  FROM notebooks n0
                  WHERE n0.id = m.notebook_id AND n0.workspace_id = m.workspace_id AND n0.is_deleted = 0
                  UNION
                  SELECT p.id, p.parent_id, p.workspace_id, a.depth + 1
                  FROM notebooks p
                  INNER JOIN ancestors a ON p.id = a.parent_id AND p.workspace_id = a.workspace_id
                  WHERE p.is_deleted = 0 AND a.depth < ${MAX_NOTEBOOK_DEPTH}
                )
                SELECT MAX(ins.updated_at)
                FROM ancestors a
                INNER JOIN internal_notebook_shares ins
                  ON ins.notebook_id = a.id AND ins.workspace_id = a.workspace_id AND ins.target_user_id = ?
              ),
              m.updated_at
            ) AS share_sort_at
     FROM memos m
     INNER JOIN memo_contents_for_read c ON c.memo_id = m.id
     INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
     INNER JOIN workspace_members wm ON wm.workspace_id = m.workspace_id
     INNER JOIN users u ON u.id = wm.user_id
     INNER JOIN users tu ON tu.id = ?
     LEFT JOIN internal_memo_shares ims
       ON ims.memo_id = m.id AND ims.workspace_id = m.workspace_id AND ims.target_user_id = ?
     WHERE m.id = ? AND m.is_deleted = 0 AND n.is_deleted = 0
       AND u.is_disabled = 0 AND tu.is_disabled = 0 AND m.workspace_id <> ?
       AND (ims.memo_id IS NOT NULL OR ${sharedAncestorCheckSql})
     LIMIT 1`,
  ).bind(
    targetUserId,
    targetUserId,
    targetUserId,
    memoId,
    viewerWorkspaceId,
    targetUserId,
  ).first<SharedMemoDetailRow>();

  if (!row) return null;
  const hydrated = await hydrateSharedMemo(db, row.workspace_id, row.id, row);
  const summary = mapSharedMemoSummary(hydrated, new Map());
  return {
    ...summary,
    shareSource: row.direct_shared_at ? "memo" : "notebook",
    sharedAt: row.direct_shared_at ?? row.share_sort_at ?? row.updated_at,
    contentJson: parseDoc(hydrated.content_json),
    contentMarkdown: hydrated.content_markdown,
    contentText: hydrated.content_text,
    contentHash: hydrated.content_hash,
    ...(hydrated.shared_table_revision != null ? { sharedTableRevision: hydrated.shared_table_revision } : {}),
    sourceMemoIds: parseJsonArray(hydrated.source_memo_ids),
    mergeSourceCount: hydrated.merge_source_count ?? 0,
    mergedIntoMemoId: hydrated.merged_into_memo_id ?? null,
  };
};
