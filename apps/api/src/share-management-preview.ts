import {
  markdownToDoc,
  type ShareManagementKind,
  type ShareManagementMethod,
  type ShareManagementRecord,
  type SharedContentPreview,
  type ShareViewRecordResponse,
} from "@edgeever/shared";
import type { AppContext } from "./api-context";
import { AppError } from "./app-error";
import { getSharedWithMeAssetResourceRow } from "./asset-internal-share-service";
import { isoNow } from "./entity-utils";
import { isInternalShareExpired } from "./internal-share-common";
import {
  getSharedWithMeMemoDetail,
  getSharedWithMeResourceRow,
} from "./internal-share-service";
import type { ResourceRow } from "./resource-service";
import { hydrateSectionRecords } from "./share-management-hydration";
import { queryShareManagementSectionCandidates } from "./share-management-query";
import { assetType } from "./share-management-records";
import type { DatabaseAdapter } from "./storage-contract";

export const findManagedRecord = async (
  context: AppContext,
  direction: "outgoing" | "incoming",
  kind: ShareManagementKind,
  contentId: string,
  userId: string,
  workspaceId: string,
  options: { method?: ShareManagementMethod; shareId?: string } = {},
): Promise<ShareManagementRecord | null> => {
  const now = isoNow();
  const shareIds = options.shareId ? [options.shareId] : undefined;
  const candidates = await queryShareManagementSectionCandidates(context.env.storage.db, {
    direction,
    kind,
    userId,
    workspaceId,
    query: {
      method: options.method,
      sortBy: "createdAt",
      sortDir: "desc",
    },
    limit: 1,
    includeTotal: false,
    contentId,
    shareIds,
    now,
  });
  const records = await hydrateSectionRecords(
    context,
    userId,
    workspaceId,
    direction,
    kind,
    candidates.rows,
    now,
  );
  return records[0] ?? null;
};

export const findIncomingShareRecord = async (
  context: AppContext,
  input: {
    kind: ShareManagementKind;
    contentId: string;
    shareId: string;
    userId: string;
    workspaceId: string;
  },
) => findManagedRecord(
  context,
  "incoming",
  input.kind,
  input.contentId,
  input.userId,
  input.workspaceId,
  { method: "internal", shareId: input.shareId },
);

export const recordSharedWithMeView = async (
  context: AppContext,
  input: {
    userId: string;
    viewerWorkspaceId: string;
    shareId: string;
    kind: ShareManagementKind;
  },
): Promise<ShareViewRecordResponse> => {
  const db = context.env.storage.db;
  const gate = input.kind === "note"
    ? await db.prepare(
      `SELECT s.workspace_id, s.expires_at, s.track_views
       FROM internal_memo_shares s
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       INNER JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id
       INNER JOIN memo_contents mc ON mc.memo_id = m.id
       INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       WHERE s.id = ? AND s.target_user_id = ? AND s.workspace_id <> ?
         AND m.is_deleted = 0 AND n.is_deleted = 0`,
    ).bind(input.shareId, input.userId, input.viewerWorkspaceId).first<{
      workspace_id: string;
      expires_at: string | null;
      track_views: number;
    }>()
    : input.kind === "notebook"
      ? await db.prepare(
        `SELECT s.workspace_id, s.expires_at, s.track_views
         FROM internal_notebook_shares s
         INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
         INNER JOIN notebooks n ON n.id = s.notebook_id AND n.workspace_id = s.workspace_id
         WHERE s.id = ? AND s.target_user_id = ? AND s.workspace_id <> ?
           AND n.is_deleted = 0`,
      ).bind(input.shareId, input.userId, input.viewerWorkspaceId).first<{
        workspace_id: string;
        expires_at: string | null;
        track_views: number;
      }>()
      : await db.prepare(
        `SELECT s.workspace_id, s.expires_at, s.track_views
         FROM internal_asset_shares s
         INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
         LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
         LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
         WHERE s.id = ? AND s.target_user_id = ? AND s.workspace_id <> ?
           AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL)
             OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))`,
      ).bind(input.shareId, input.userId, input.viewerWorkspaceId).first<{
        workspace_id: string;
        expires_at: string | null;
        track_views: number;
      }>();
  if (!gate) throw new AppError("not_found", "Received share not found", 404);
  const now = isoNow();
  if (isInternalShareExpired(gate.expires_at, Date.parse(now))) {
    throw new AppError("share_expired", "This share has expired", 410);
  }
  if (gate.track_views !== 1) return { ok: true, tracked: false };

  const table = input.kind === "note"
    ? "internal_memo_shares"
    : input.kind === "notebook"
      ? "internal_notebook_shares"
      : "internal_asset_shares";
  const updated = await db.prepare(
    `UPDATE ${table}
     SET view_count = view_count + 1, last_viewed_at = ?
     WHERE id = ? AND target_user_id = ? AND track_views = 1
     RETURNING view_count, last_viewed_at`,
  ).bind(now, input.shareId, input.userId).first<{
    view_count: number;
    last_viewed_at: string | null;
  }>();
  if (!updated) throw new AppError("not_found", "Received share not found", 404);
  return {
    ok: true,
    tracked: true,
    viewCount: Number(updated.view_count ?? 0),
    lastViewedAt: updated.last_viewed_at ?? now,
  };
};
const notebookNotes = async (db: DatabaseAdapter, notebookId: string) => db.prepare(
  `WITH RECURSIVE tree(id, parent_id, workspace_id, depth) AS (
     SELECT id, parent_id, workspace_id, 0
     FROM notebooks WHERE id = ? AND is_deleted = 0
     UNION ALL
     SELECT n.id, n.parent_id, n.workspace_id, tree.depth + 1
     FROM notebooks n
     INNER JOIN tree ON n.parent_id = tree.id AND n.workspace_id = tree.workspace_id
     WHERE n.is_deleted = 0 AND tree.depth < 64
   )
   SELECT m.id, m.title, m.notebook_id, n.name AS notebook_name, m.updated_at
   FROM memos m
   INNER JOIN tree ON tree.id = m.notebook_id AND tree.workspace_id = m.workspace_id
   INNER JOIN notebooks n ON n.id = m.notebook_id
   WHERE m.is_deleted = 0
   ORDER BY m.updated_at DESC, m.id DESC
   LIMIT 200`,
).bind(notebookId).all<{
  id: string;
  title: string | null;
  notebook_id: string;
  notebook_name: string;
  updated_at: string;
}>();

export const getShareManagementPreview = async (
  context: AppContext,
  input: {
    direction: "outgoing" | "incoming";
    kind: ShareManagementKind;
    contentId: string;
    userId: string;
    workspaceId: string;
    method?: ShareManagementMethod;
    shareId?: string;
  },
): Promise<SharedContentPreview> => {
  const db = context.env.storage.db;
  const record = await findManagedRecord(
    context,
    input.direction,
    input.kind,
    input.contentId,
    input.userId,
    input.workspaceId,
    { method: input.method, shareId: input.shareId },
  );
  if (!record) throw new AppError("not_found", "Shared content not found", 404);
  // Only recipients are bound by expiry; sharers keep previewing their own content.
  if (input.direction === "incoming" && record.status === "expired") {
    throw new AppError("share_expired", "This share has expired", 410);
  }

  if (input.kind === "note") {
    if (input.direction === "incoming") {
      const memo = await getSharedWithMeMemoDetail(db, input.userId, input.workspaceId, input.contentId);
      if (!memo) throw new AppError("not_found", "Shared note not found", 404);
      return {
        kind: "note",
        id: memo.id,
        title: memo.title?.trim() || memo.id,
        notebookName: memo.notebookName,
        contentJson: memo.contentJson,
        contentMarkdown: memo.contentMarkdown,
        updatedAt: memo.updatedAt,
        permission: memo.permission,
        expiresAt: memo.expiresAt,
        status: memo.expired ? "expired" : "valid",
        owner: memo.owner,
      };
    }
    const row = await db.prepare(
      `SELECT m.id, m.title, m.notebook_id, n.name AS notebook_name, m.updated_at,
              mc.content_json, mc.content_markdown
       FROM memos m
       INNER JOIN memo_contents mc ON mc.memo_id = m.id
       INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       WHERE m.id = ? AND m.workspace_id = ? AND m.is_deleted = 0 AND n.is_deleted = 0`,
    ).bind(input.contentId, input.workspaceId).first<{
      id: string;
      title: string | null;
      notebook_id: string;
      notebook_name: string;
      updated_at: string;
      content_json: string;
      content_markdown: string;
    }>();
    if (!row) throw new AppError("not_found", "Note not found", 404);
    let contentJson: unknown;
    try {
      contentJson = JSON.parse(row.content_json);
    } catch {
      contentJson = markdownToDoc(row.content_markdown);
    }
    return {
      kind: "note",
      id: row.id,
      title: row.title?.trim() || row.id,
      notebookName: row.notebook_name,
      contentJson,
      contentMarkdown: row.content_markdown,
      updatedAt: row.updated_at,
      permission: record.permission,
      expiresAt: record.expiresAt,
      status: record.status,
      owner: record.owner,
    };
  }

  if (input.kind === "notebook") {
    const notebook = await db.prepare(
      `SELECT id, name, updated_at FROM notebooks WHERE id = ? AND is_deleted = 0`,
    ).bind(input.contentId).first<{ id: string; name: string; updated_at: string }>();
    if (!notebook || (input.direction === "outgoing" && !await db.prepare(
      `SELECT 1 AS ok FROM notebooks WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
    ).bind(input.contentId, input.workspaceId).first())) {
      throw new AppError("not_found", "Notebook not found", 404);
    }
    const rows = await notebookNotes(db, input.contentId);
    return {
      kind: "notebook",
      id: notebook.id,
      title: notebook.name,
      updatedAt: notebook.updated_at,
      permission: record.permission,
      expiresAt: record.expiresAt,
      status: record.status,
      owner: record.owner,
      notes: rows.results.map((row) => ({
        id: row.id,
        title: row.title?.trim() || row.id,
        notebookId: row.notebook_id,
        notebookName: input.direction === "incoming" && !record.showLocation ? null : row.notebook_name,
        updatedAt: row.updated_at,
      })),
    };
  }

  if (record.folderId) {
    const folder = await db.prepare(
      `SELECT f.id, f.name, f.updated_at, f.workspace_id
       FROM resource_folders f
       WHERE f.id = ? AND f.deleted_at IS NULL`,
    ).bind(record.folderId).first<{ id: string; name: string; updated_at: string; workspace_id: string }>();
    if (!folder) throw new AppError("not_found", "Attachment folder not found", 404);
    if (input.direction === "outgoing" && folder.workspace_id !== input.workspaceId) {
      throw new AppError("not_found", "Attachment folder not found", 404);
    }
    return {
      kind: "asset",
      id: folder.id,
      title: folder.name,
      assetType: "folder",
      mimeType: null,
      byteSize: null,
      permission: record.permission,
      expiresAt: record.expiresAt,
      status: record.status,
      owner: record.owner,
      resourceId: null,
      folderId: folder.id,
    };
  }

  if (!record.resourceId) throw new AppError("not_found", "Shared attachment not found", 404);
  let resource: { id: string; filename: string | null; mime_type: string | null; byte_size: number | null } | null = null;
  if (input.direction === "incoming") {
    const row = await getSharedWithMeResourceRow(db, input.userId, input.workspaceId, record.resourceId)
      ?? await getSharedWithMeAssetResourceRow(db, input.userId, input.workspaceId, record.resourceId);
    resource = row ? {
      id: row.id,
      filename: row.filename,
      mime_type: row.mime_type,
      byte_size: row.byte_size,
    } : null;
  } else {
    resource = await db.prepare(
      `SELECT id, filename, mime_type, byte_size
       FROM resources WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
    ).bind(record.resourceId, input.workspaceId).first<{
      id: string;
      filename: string | null;
      mime_type: string | null;
      byte_size: number | null;
    }>();
  }
  if (!resource) throw new AppError("not_found", "Shared attachment not found", 404);
  return {
    kind: "asset",
    id: resource.id,
    title: resource.filename ?? resource.id,
    assetType: assetType({ mimeType: resource.mime_type, filename: resource.filename }),
    mimeType: resource.mime_type,
    byteSize: resource.byte_size,
    permission: record.permission,
    expiresAt: record.expiresAt,
    status: record.status,
    owner: record.owner,
    resourceId: resource.id,
    folderId: null,
  };
};

const assertResourceWithinRecordScope = async (
  db: DatabaseAdapter,
  record: ShareManagementRecord,
  resourceId: string,
) => {
  let allowed = false;
  if (record.kind === "note") {
    allowed = Boolean(await db.prepare(
      `SELECT 1 AS ok
       FROM memo_resource_references
       WHERE memo_id = ? AND resource_id = ?`,
    ).bind(record.contentId, resourceId).first());
  } else if (record.kind === "notebook") {
    allowed = Boolean(await db.prepare(
      `WITH RECURSIVE tree(id, parent_id, workspace_id, depth) AS (
         SELECT id, parent_id, workspace_id, 0
         FROM notebooks WHERE id = ? AND is_deleted = 0
         UNION ALL
         SELECT n.id, n.parent_id, n.workspace_id, tree.depth + 1
         FROM notebooks n
         INNER JOIN tree ON n.parent_id = tree.id AND n.workspace_id = tree.workspace_id
         WHERE n.is_deleted = 0 AND tree.depth < 64
       )
       SELECT 1 AS ok
       FROM tree
       INNER JOIN memos m ON m.notebook_id = tree.id AND m.workspace_id = tree.workspace_id AND m.is_deleted = 0
       INNER JOIN memo_resource_references ref ON ref.memo_id = m.id
       WHERE ref.resource_id = ?
       LIMIT 1`,
    ).bind(record.contentId, resourceId).first());
  } else if (record.resourceId) {
    allowed = record.resourceId === resourceId;
  } else if (record.folderId) {
    allowed = Boolean(await db.prepare(
      `WITH RECURSIVE tree(id, parent_id, workspace_id, depth) AS (
         SELECT id, parent_id, workspace_id, 0
         FROM resource_folders WHERE id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT f.id, f.parent_id, f.workspace_id, tree.depth + 1
         FROM resource_folders f
         INNER JOIN tree ON f.parent_id = tree.id AND f.workspace_id = tree.workspace_id
         WHERE f.deleted_at IS NULL AND tree.depth < 64
       )
       SELECT 1 AS ok
       FROM tree
       INNER JOIN resources r ON r.folder_id = tree.id AND r.workspace_id = tree.workspace_id AND r.is_deleted = 0
       WHERE r.id = ?
       LIMIT 1`,
    ).bind(record.folderId, resourceId).first());
  }
  if (!allowed) throw new AppError("not_found", "Shared attachment not found", 404);
};

export const resolveShareManagementResource = async (
  context: AppContext,
  input: {
    direction: "outgoing" | "incoming";
    kind: ShareManagementKind;
    contentId: string;
    resourceId: string;
    userId: string;
    workspaceId: string;
    method?: ShareManagementMethod;
    shareId?: string;
  },
): Promise<ResourceRow> => {
  const record = await findManagedRecord(
    context,
    input.direction,
    input.kind,
    input.contentId,
    input.userId,
    input.workspaceId,
    { method: input.method, shareId: input.shareId },
  );
  if (!record) throw new AppError("not_found", "Shared content not found", 404);
  // Only recipients are bound by expiry; sharers keep reading their own attachments.
  if (input.direction === "incoming" && record.status === "expired") {
    throw new AppError("share_expired", "This share has expired", 410);
  }

  const db = context.env.storage.db;
  const resource = input.direction === "incoming"
    ? (await getSharedWithMeResourceRow(db, input.userId, input.workspaceId, input.resourceId))
      ?? (await getSharedWithMeAssetResourceRow(db, input.userId, input.workspaceId, input.resourceId))
    : await db.prepare(
      `SELECT id, public_code, workspace_id, folder_id, memo_id, original_memo_id, bucket_name,
              object_key, storage_config_id, kind, asset_category, mime_type, filename, name_key,
              byte_size, sha256, width, height, revision, created_at, updated_at, is_deleted
       FROM resources
       WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
    ).bind(input.resourceId, input.workspaceId).first<ResourceRow>();
  if (!resource) throw new AppError("not_found", "Shared attachment not found", 404);
  await assertResourceWithinRecordScope(db, record, input.resourceId);
  return resource;
};

export const assertShareManagementDownload = async (
  context: AppContext,
  input: {
    direction: "outgoing" | "incoming";
    kind: ShareManagementKind;
    contentId: string;
    userId: string;
    workspaceId: string;
    method?: ShareManagementMethod;
    shareId?: string;
  },
) => {
  if (input.direction !== "incoming") return;
  const record = await findManagedRecord(
    context,
    input.direction,
    input.kind,
    input.contentId,
    input.userId,
    input.workspaceId,
    { method: input.method, shareId: input.shareId },
  );
  if (!record) throw new AppError("not_found", "Shared content not found", 404);
  if (record.status === "expired") throw new AppError("share_expired", "This share has expired", 410);
  if (!record.canDownload) {
    throw new AppError("forbidden", "This share does not allow download", 403);
  }
};
