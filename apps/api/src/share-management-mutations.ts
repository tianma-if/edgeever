import type {
  InternalShareUpdateInput,
  ShareManagementBatchCancelResponse,
  ShareManagementCancelItem,
  ShareManagementKind,
  ShareManagementMethod,
} from "@edgeever/shared";
import type { AppContext, AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import { createId, isoNow } from "./entity-utils";
import { resolveRecipientUsers } from "./internal-share-common";
import { findManagedRecord } from "./share-management-preview";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";

const internalShareTable = (kind: ShareManagementKind) => {
  if (kind === "note") return { table: "internal_memo_shares", contentColumn: "memo_id" } as const;
  if (kind === "notebook") return { table: "internal_notebook_shares", contentColumn: "notebook_id" } as const;
  return { table: "internal_asset_shares", contentColumn: "resource_id" } as const;
};

export const updateOutgoingInternalShare = async (
  context: AppContext,
  input: {
    kind: ShareManagementKind;
    contentId: string;
    userId: string;
    workspaceId: string;
    update: InternalShareUpdateInput;
    actor: AuditActor;
  },
) => {
  const db = context.env.storage.db;
  const now = isoNow();
  const nextTargetIds = [...new Set(input.update.recipientIds)];
  const expiresAt = input.update.expiresAt
    ? new Date(input.update.expiresAt).toISOString()
    : null;
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
    throw new AppError("share_expiry_invalid", "The expiry must be in the future", 400);
  }
  const trackViews = Number(input.update.trackViews);
  const showLocation = Number(input.update.showLocation);
  await resolveRecipientUsers(db, input.userId, input.workspaceId, nextTargetIds);

  type ExistingTarget = {
    id: string;
    target_user_id: string;
    created_by: string | null;
  };
  const assetRows = input.kind === "asset"
    ? await db.prepare(
      `SELECT id, target_user_id, created_by, resource_id, folder_id
       FROM internal_asset_shares
       WHERE (resource_id = ? OR folder_id = ?) AND workspace_id = ?`,
    ).bind(input.contentId, input.contentId, input.workspaceId)
      .all<ExistingTarget & { resource_id: string | null; folder_id: string | null }>()
    : null;
  const simpleTable = input.kind === "note"
    ? { table: "internal_memo_shares", column: "memo_id", entityType: "memo", auditPrefix: "internal_memo_share", createPrefix: "ish" } as const
    : input.kind === "notebook"
      ? { table: "internal_notebook_shares", column: "notebook_id", entityType: "notebook", auditPrefix: "internal_notebook_share", createPrefix: "inb" } as const
      : null;
  const simpleRows = simpleTable
    ? await db.prepare(
      `SELECT id, target_user_id, created_by
       FROM ${simpleTable.table}
       WHERE ${simpleTable.column} = ? AND workspace_id = ?`,
    ).bind(input.contentId, input.workspaceId).all<ExistingTarget>()
    : null;
  const existingRows = assetRows?.results ?? simpleRows?.results ?? [];
  if (rowsEmpty(existingRows)) throw new AppError("not_found", "Internal share not found", 404);
  if (existingRows.some((row) => row.created_by && row.created_by !== input.userId)) {
    throw new AppError("forbidden", "You can only manage shares you created", 403);
  }

  const existingByTarget = new Map(existingRows.map((row) => [row.target_user_id, row]));
  const nextTargetSet = new Set(nextTargetIds);
  const statements: ReturnType<DatabaseAdapter["prepare"]>[] = [];
  const assetFirst = assetRows?.results[0];
  const assetKind = assetFirst?.resource_id ? "resource" : "folder";
  const metadata = {
    entityType: simpleTable?.entityType ?? (assetKind === "resource" ? "resource" : "resource_folder"),
    auditPrefix: simpleTable?.auditPrefix ?? (assetKind === "resource" ? "internal_resource_share" : "internal_folder_share"),
    createPrefix: simpleTable?.createPrefix ?? "ias",
  };

  for (const row of existingRows) {
    if (nextTargetSet.has(row.target_user_id)) continue;
    const table = simpleTable?.table ?? "internal_asset_shares";
    statements.push(db.prepare(`DELETE FROM ${table} WHERE id = ? AND workspace_id = ?`)
      .bind(row.id, input.workspaceId));
    statements.push(auditStatement(
      db,
      input.actor.actorType,
      input.actor.actorId,
      `${metadata.auditPrefix}.revoke`,
      metadata.entityType,
      input.contentId,
      { targetUserId: row.target_user_id },
    ));
  }

  for (const targetUserId of nextTargetIds) {
    const existing = existingByTarget.get(targetUserId);
    if (existing) {
      const table = simpleTable?.table ?? "internal_asset_shares";
      statements.push(db.prepare(
        `UPDATE ${table}
         SET permission = ?, expires_at = ?, track_views = ?, show_location = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      ).bind(
        input.update.permission,
        expiresAt,
        trackViews,
        showLocation,
        now,
        existing.id,
        input.workspaceId,
      ));
    } else if (simpleTable) {
      statements.push(db.prepare(
        `INSERT INTO ${simpleTable.table} (
           id, ${simpleTable.column}, workspace_id, target_user_id, permission,
           expires_at, track_views, show_location, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        createId(simpleTable.createPrefix),
        input.contentId,
        input.workspaceId,
        targetUserId,
        input.update.permission,
        expiresAt,
        trackViews,
        showLocation,
        input.userId,
        now,
        now,
      ));
    } else {
      statements.push(db.prepare(
        `INSERT INTO internal_asset_shares (
           id, workspace_id, resource_id, folder_id, target_user_id, permission,
           expires_at, track_views, show_location, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        createId(metadata.createPrefix),
        input.workspaceId,
        assetKind === "resource" ? input.contentId : null,
        assetKind === "folder" ? input.contentId : null,
        targetUserId,
        input.update.permission,
        expiresAt,
        trackViews,
        showLocation,
        input.userId,
        now,
        now,
      ));
    }
    statements.push(auditStatement(
      db,
      input.actor.actorType,
      input.actor.actorId,
      `${metadata.auditPrefix}.grant`,
      metadata.entityType,
      input.contentId,
      {
        targetUserId,
        permission: input.update.permission,
        expiresAt,
        trackViews: input.update.trackViews,
        showLocation: input.update.showLocation,
      },
    ));
  }

  if (statements.length > 0) await db.batch(statements);
  return findManagedRecord(
    context,
    "outgoing",
    input.kind,
    input.contentId,
    input.userId,
    input.workspaceId,
    { method: "internal" },
  );
};
const rowsEmpty = <T>(rows: T[]) => rows.length === 0;

type CancelOutgoingShareRow = {
  method: ShareManagementMethod;
  kind: ShareManagementKind;
  content_id: string;
  asset_target: "resource" | "folder" | null;
  has_foreign: number;
};

const cancelShareKey = (
  method: ShareManagementMethod,
  kind: ShareManagementKind,
  contentId: string,
) => `${method}:${kind}:${contentId}`;

export const cancelOutgoingShares = async (
  context: AppContext,
  input: {
    items: ShareManagementCancelItem[];
    userId: string;
    workspaceId: string;
    actor: AuditActor;
  },
): Promise<ShareManagementBatchCancelResponse> => {
  const db = context.env.storage.db;
  const uniqueItems = [...new Map(input.items.map((item) => [
    cancelShareKey(item.method, item.kind, item.contentId),
    item,
  ])).values()];
  if (uniqueItems.length === 0) return { ok: true, cancelled: 0, missing: 0 };

  const requestedIds = (method: ShareManagementMethod, kind: ShareManagementKind) => (
    uniqueItems
      .filter((item) => item.method === method && item.kind === kind)
      .map((item) => item.contentId)
  );
  const requested = {
    publicNote: requestedIds("public", "note"),
    publicNotebook: requestedIds("public", "notebook"),
    publicAsset: requestedIds("public", "asset"),
    internalNote: requestedIds("internal", "note"),
    internalNotebook: requestedIds("internal", "notebook"),
    internalAsset: requestedIds("internal", "asset"),
  };

  const lookupQueries: string[] = [];
  const lookupBinds: unknown[] = [];
  const addLookup = (ids: string[], query: string) => {
    if (ids.length === 0) return;
    lookupQueries.push(query);
    lookupBinds.push(input.userId, input.workspaceId, JSON.stringify(ids));
  };
  addLookup(
    requested.publicNote,
    `SELECT 'public' AS method, 'note' AS kind,
            s.memo_id AS content_id, NULL AS asset_target,
            CASE WHEN s.created_by IS NOT NULL AND s.created_by <> ? THEN 1 ELSE 0 END AS has_foreign
     FROM memo_shares s
     WHERE s.workspace_id = ?
       AND s.memo_id IN (SELECT value FROM json_each(?))`,
  );
  addLookup(
    requested.publicNotebook,
    `SELECT 'public' AS method, 'notebook' AS kind,
            s.notebook_id AS content_id, NULL AS asset_target,
            CASE WHEN s.created_by IS NOT NULL AND s.created_by <> ? THEN 1 ELSE 0 END AS has_foreign
     FROM notebook_shares s
     WHERE s.workspace_id = ?
       AND s.notebook_id IN (SELECT value FROM json_each(?))`,
  );
  addLookup(
    requested.publicAsset,
    `SELECT 'public' AS method, 'asset' AS kind,
            s.resource_id AS content_id, 'resource' AS asset_target,
            CASE WHEN s.created_by IS NOT NULL AND s.created_by <> ? THEN 1 ELSE 0 END AS has_foreign
     FROM asset_shares s
     WHERE s.workspace_id = ?
       AND s.resource_id IN (SELECT value FROM json_each(?))`,
  );
  addLookup(
    requested.publicAsset,
    `SELECT 'public' AS method, 'asset' AS kind,
            s.folder_id AS content_id, 'folder' AS asset_target,
            CASE WHEN s.created_by IS NOT NULL AND s.created_by <> ? THEN 1 ELSE 0 END AS has_foreign
     FROM asset_shares s
     WHERE s.workspace_id = ?
       AND s.folder_id IN (SELECT value FROM json_each(?))`,
  );
  addLookup(
    requested.internalNote,
    `SELECT 'internal' AS method, 'note' AS kind,
            s.memo_id AS content_id, NULL AS asset_target,
            MAX(CASE WHEN s.created_by IS NOT NULL AND s.created_by <> ? THEN 1 ELSE 0 END) AS has_foreign
     FROM internal_memo_shares s
     WHERE s.workspace_id = ?
       AND s.memo_id IN (SELECT value FROM json_each(?))
     GROUP BY s.memo_id`,
  );
  addLookup(
    requested.internalNotebook,
    `SELECT 'internal' AS method, 'notebook' AS kind,
            s.notebook_id AS content_id, NULL AS asset_target,
            MAX(CASE WHEN s.created_by IS NOT NULL AND s.created_by <> ? THEN 1 ELSE 0 END) AS has_foreign
     FROM internal_notebook_shares s
     WHERE s.workspace_id = ?
       AND s.notebook_id IN (SELECT value FROM json_each(?))
     GROUP BY s.notebook_id`,
  );
  addLookup(
    requested.internalAsset,
    `SELECT 'internal' AS method, 'asset' AS kind,
            s.resource_id AS content_id, 'resource' AS asset_target,
            MAX(CASE WHEN s.created_by IS NOT NULL AND s.created_by <> ? THEN 1 ELSE 0 END) AS has_foreign
     FROM internal_asset_shares s
     WHERE s.workspace_id = ?
       AND s.resource_id IN (SELECT value FROM json_each(?))
     GROUP BY s.resource_id`,
  );
  addLookup(
    requested.internalAsset,
    `SELECT 'internal' AS method, 'asset' AS kind,
            s.folder_id AS content_id, 'folder' AS asset_target,
            MAX(CASE WHEN s.created_by IS NOT NULL AND s.created_by <> ? THEN 1 ELSE 0 END) AS has_foreign
     FROM internal_asset_shares s
     WHERE s.workspace_id = ?
       AND s.folder_id IN (SELECT value FROM json_each(?))
     GROUP BY s.folder_id`,
  );

  const rows = await db.prepare(lookupQueries.join("\nUNION ALL\n"))
    .bind(...lookupBinds)
    .all<CancelOutgoingShareRow>();
  for (const row of rows.results) {
    if (Number(row.has_foreign) > 0) {
      throw new AppError("forbidden", "You can only cancel shares you created", 403);
    }
  }
  const existingKeys = new Set(
    rows.results.map((row) => cancelShareKey(row.method, row.kind, row.content_id)),
  );
  if (existingKeys.size === 0) {
    return { ok: true, cancelled: 0, missing: uniqueItems.length };
  }

  const publicNoteIds = new Set<string>();
  const publicNotebookIds = new Set<string>();
  const publicAssetResourceIds = new Set<string>();
  const publicAssetFolderIds = new Set<string>();
  const internalNoteIds = new Set<string>();
  const internalNotebookIds = new Set<string>();
  const internalAssetResourceIds = new Set<string>();
  const internalAssetFolderIds = new Set<string>();
  for (const row of rows.results) {
    if (row.method === "public") {
      if (row.kind === "note") publicNoteIds.add(row.content_id);
      else if (row.kind === "notebook") publicNotebookIds.add(row.content_id);
      else if (row.asset_target === "resource") publicAssetResourceIds.add(row.content_id);
      else if (row.asset_target === "folder") publicAssetFolderIds.add(row.content_id);
      continue;
    }
    if (row.kind === "note") internalNoteIds.add(row.content_id);
    else if (row.kind === "notebook") internalNotebookIds.add(row.content_id);
    else if (row.asset_target === "resource") internalAssetResourceIds.add(row.content_id);
    else if (row.asset_target === "folder") internalAssetFolderIds.add(row.content_id);
  }

  const statements: PreparedStatementAdapter[] = [];
  const auditQueries: string[] = [];
  const auditBinds: unknown[] = [];
  const addAudit = (
    table: string,
    column: string,
    action: string,
    entityType: string,
    ids: Set<string>,
  ) => {
    if (ids.size === 0) return;
    auditQueries.push(
      `SELECT '${action}' AS action, '${entityType}' AS entity_type,
              s.${column} AS entity_id, s.target_user_id
       FROM ${table} s
       WHERE s.workspace_id = ?
         AND s.${column} IN (SELECT value FROM json_each(?))
         AND (s.created_by = ? OR s.created_by IS NULL)`,
    );
    auditBinds.push(input.workspaceId, JSON.stringify([...ids]), input.userId);
  };
  addAudit(
    "internal_memo_shares",
    "memo_id",
    "internal_memo_share.revoke",
    "memo",
    internalNoteIds,
  );
  addAudit(
    "internal_notebook_shares",
    "notebook_id",
    "internal_notebook_share.revoke",
    "notebook",
    internalNotebookIds,
  );
  addAudit(
    "internal_asset_shares",
    "resource_id",
    "internal_resource_share.revoke",
    "resource",
    internalAssetResourceIds,
  );
  addAudit(
    "internal_asset_shares",
    "folder_id",
    "internal_folder_share.revoke",
    "resource_folder",
    internalAssetFolderIds,
  );
  if (auditQueries.length > 0) {
    statements.push(db.prepare(
      `INSERT INTO audit_events (
         id, actor_type, actor_id, action, entity_type, entity_id, metadata_json, created_at
       )
       SELECT
         'audit_' || lower(hex(randomblob(16))),
         ?, ?, revoked.action, revoked.entity_type, revoked.entity_id,
         json_object('targetUserId', revoked.target_user_id), ?
       FROM (${auditQueries.join("\nUNION ALL\n")}) revoked`,
    ).bind(input.actor.actorType, input.actor.actorId, isoNow(), ...auditBinds));
  }

  const addContentDelete = (table: string, column: string, ids: Set<string>) => {
    if (ids.size === 0) return;
    statements.push(db.prepare(
      `DELETE FROM ${table}
       WHERE workspace_id = ?
         AND ${column} IN (SELECT value FROM json_each(?))
         AND (created_by = ? OR created_by IS NULL)`,
    ).bind(input.workspaceId, JSON.stringify([...ids]), input.userId));
  };
  addContentDelete("memo_shares", "memo_id", publicNoteIds);
  addContentDelete("notebook_shares", "notebook_id", publicNotebookIds);
  addContentDelete("asset_shares", "resource_id", publicAssetResourceIds);
  addContentDelete("asset_shares", "folder_id", publicAssetFolderIds);
  addContentDelete("internal_memo_shares", "memo_id", internalNoteIds);
  addContentDelete("internal_notebook_shares", "notebook_id", internalNotebookIds);
  addContentDelete("internal_asset_shares", "resource_id", internalAssetResourceIds);
  addContentDelete("internal_asset_shares", "folder_id", internalAssetFolderIds);
  await db.batch(statements);

  return {
    ok: true,
    cancelled: existingKeys.size,
    missing: uniqueItems.length - existingKeys.size,
  };
};

export const cancelOutgoingShare = async (
  context: AppContext,
  input: {
    method: ShareManagementMethod;
    kind: ShareManagementKind;
    contentId: string;
    userId: string;
    workspaceId: string;
    actor: AuditActor;
  },
) => {
  const result = await cancelOutgoingShares(context, {
    items: [{
      method: input.method,
      kind: input.kind,
      contentId: input.contentId,
    }],
    userId: input.userId,
    workspaceId: input.workspaceId,
    actor: input.actor,
  });
  return result.cancelled > 0;
};

export const deleteIncomingShareRecord = async (
  db: DatabaseAdapter,
  input: {
    kind: ShareManagementKind;
    shareId: string;
    userId: string;
  },
) => {
  const { table } = internalShareTable(input.kind);
  const deleted = await db.prepare(
    `DELETE FROM ${table} WHERE id = ? AND target_user_id = ?`,
  ).bind(input.shareId, input.userId).run();
  return Number(deleted.meta?.changes ?? 0) > 0;
};
