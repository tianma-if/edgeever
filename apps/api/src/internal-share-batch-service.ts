import type {
  InternalShareBatchResponse,
  InternalShareBatchTarget,
  InternalShareGrantInput,
  InternalSharePermission,
  InternalShareRevokeInput,
} from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import { createId, isoNow } from "./entity-utils";
import {
  normalizeInternalShareExpiry,
  resolveInternalShareRecipient,
} from "./internal-share-common";
import type { DatabaseAdapter } from "./storage-contract";

type BatchInternalShareTargetRow = {
  kind: InternalShareBatchTarget["kind"];
  target_id: string;
  target_exists: number;
  share_id: string | null;
  created_by: string | null;
  permission: InternalSharePermission | null;
  expires_at: string | null;
  track_views: number | null;
  show_location: number | null;
};

const batchTargetKey = (target: Pick<InternalShareBatchTarget, "kind" | "targetId">) =>
  `${target.kind}:${target.targetId}`;

const batchTargetMeta = (kind: InternalShareBatchTarget["kind"]) => {
  if (kind === "memo") {
    return {
      table: "internal_memo_shares",
      column: "memo_id",
      entityType: "memo",
      grantAction: "internal_memo_share.grant",
      revokeAction: "internal_memo_share.revoke",
      createPrefix: "ish",
    } as const;
  }
  if (kind === "notebook") {
    return {
      table: "internal_notebook_shares",
      column: "notebook_id",
      entityType: "notebook",
      grantAction: "internal_notebook_share.grant",
      revokeAction: "internal_notebook_share.revoke",
      createPrefix: "inb",
    } as const;
  }
  return {
    table: "internal_asset_shares",
    column: kind === "resource" ? "resource_id" : "folder_id",
    entityType: kind === "resource" ? "resource" : "resource_folder",
    grantAction: kind === "resource" ? "internal_resource_share.grant" : "internal_folder_share.grant",
    revokeAction: kind === "resource" ? "internal_resource_share.revoke" : "internal_folder_share.revoke",
    createPrefix: "ias",
  } as const;
};

type BatchInternalSharesInput =
  | (InternalShareGrantInput & { action: "grant" })
  | (InternalShareRevokeInput & { action: "revoke" });

export const batchInternalShares = async (
  db: DatabaseAdapter,
  workspaceId: string,
  currentUserId: string,
  input: BatchInternalSharesInput,
  actor: AuditActor,
): Promise<InternalShareBatchResponse> => {
  const targets = [...new Map(input.targets.map((target) => [batchTargetKey(target), target])).values()];
  if (targets.length === 0) return { changed: 0, skipped: 0, results: [] };
  const recipient = input.action === "grant"
    ? await resolveInternalShareRecipient(db, currentUserId, workspaceId, input)
    : await db.prepare("SELECT id FROM users WHERE id = ? AND is_disabled = 0")
      .bind(input.userId).first<{ id: string }>();
  if (!recipient) throw new AppError("not_found", "Target user not found or disabled", 404);

  const rows = await db.prepare(
    `WITH requested(kind, target_id) AS (
       SELECT json_extract(value, '$.kind'), json_extract(value, '$.targetId')
       FROM json_each(?)
     )
     SELECT q.kind, q.target_id,
            CASE q.kind
              WHEN 'memo' THEN m.id IS NOT NULL
              WHEN 'notebook' THEN n.id IS NOT NULL
              WHEN 'resource' THEN r.id IS NOT NULL
              WHEN 'folder' THEN f.id IS NOT NULL
              ELSE 0
            END AS target_exists,
            COALESCE(ims.id, ins.id, ias.id) AS share_id,
            COALESCE(ims.created_by, ins.created_by, ias.created_by) AS created_by,
            COALESCE(ims.permission, ins.permission, ias.permission) AS permission,
            COALESCE(ims.expires_at, ins.expires_at, ias.expires_at) AS expires_at,
            COALESCE(ims.track_views, ins.track_views, ias.track_views) AS track_views,
            COALESCE(ims.show_location, ins.show_location, ias.show_location) AS show_location
     FROM requested q
     LEFT JOIN memos m
       ON q.kind = 'memo' AND m.id = q.target_id AND m.workspace_id = ? AND m.is_deleted = 0
     LEFT JOIN internal_memo_shares ims
       ON q.kind = 'memo' AND ims.memo_id = q.target_id AND ims.workspace_id = ? AND ims.target_user_id = ?
     LEFT JOIN notebooks n
       ON q.kind = 'notebook' AND n.id = q.target_id AND n.workspace_id = ? AND n.is_deleted = 0
     LEFT JOIN internal_notebook_shares ins
       ON q.kind = 'notebook' AND ins.notebook_id = q.target_id AND ins.workspace_id = ? AND ins.target_user_id = ?
     LEFT JOIN resources r
       ON q.kind = 'resource' AND r.id = q.target_id AND r.workspace_id = ? AND r.is_deleted = 0
     LEFT JOIN resource_folders f
       ON q.kind = 'folder' AND f.id = q.target_id AND f.workspace_id = ? AND f.deleted_at IS NULL
     LEFT JOIN internal_asset_shares ias
       ON ias.workspace_id = ? AND ias.target_user_id = ?
      AND ((q.kind = 'resource' AND ias.resource_id = q.target_id)
        OR (q.kind = 'folder' AND ias.folder_id = q.target_id))`,
  ).bind(
    JSON.stringify(targets),
    workspaceId,
    workspaceId,
    recipient.id,
    workspaceId,
    workspaceId,
    recipient.id,
    workspaceId,
    workspaceId,
    workspaceId,
    recipient.id,
  ).all<BatchInternalShareTargetRow>();
  const stateByKey = new Map(rows.results.map((row) => [batchTargetKey({
    kind: row.kind,
    targetId: row.target_id,
  }), row]));
  if (rows.results.some((row) => row.share_id && row.created_by && row.created_by !== currentUserId)) {
    throw new AppError("forbidden", "You can only manage shares you created", 403);
  }

  const expiresAt = input.action === "grant" ? normalizeInternalShareExpiry(input.expiresAt) : null;
  const permission = input.action === "grant" ? input.permission ?? "read" : "read";
  const trackViews = input.action === "grant" ? input.trackViews ?? false : false;
  const showLocation = input.action === "grant" ? input.showLocation ?? true : true;
  const now = isoNow();
  const statements: ReturnType<DatabaseAdapter["prepare"]>[] = [];
  const results: InternalShareBatchResponse["results"] = [];

  for (const target of targets) {
    const key = batchTargetKey(target);
    const state = stateByKey.get(key);
    if (!state?.target_exists) {
      results.push({ ...target, status: "missing", targetKey: key });
      continue;
    }
    if (input.action === "revoke") {
      if (!state.share_id) {
        results.push({ ...target, status: "skipped", targetKey: key });
        continue;
      }
      const meta = batchTargetMeta(target.kind);
      statements.push(db.prepare(`DELETE FROM ${meta.table} WHERE id = ? AND workspace_id = ?`)
        .bind(state.share_id, workspaceId));
      statements.push(auditStatement(
        db,
        actor.actorType,
        actor.actorId,
        meta.revokeAction,
        meta.entityType,
        target.targetId,
        { targetUserId: recipient.id },
      ));
      results.push({ ...target, status: "revoked", targetKey: key });
      continue;
    }

    const unchanged = state.share_id
      && state.permission === permission
      && state.expires_at === expiresAt
      && state.track_views === Number(trackViews)
      && state.show_location === Number(showLocation);
    if (unchanged) {
      results.push({ ...target, status: "skipped", targetKey: key });
      continue;
    }

    const meta = batchTargetMeta(target.kind);
    if (state.share_id) {
      statements.push(db.prepare(
        `UPDATE ${meta.table}
         SET permission = ?, expires_at = ?, track_views = ?, show_location = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      ).bind(
        permission,
        expiresAt,
        Number(trackViews),
        Number(showLocation),
        now,
        state.share_id,
        workspaceId,
      ));
    } else if (target.kind === "resource" || target.kind === "folder") {
      statements.push(db.prepare(
        `INSERT INTO internal_asset_shares (
           id, workspace_id, resource_id, folder_id, target_user_id, permission,
           expires_at, track_views, show_location, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        createId(meta.createPrefix),
        workspaceId,
        target.kind === "resource" ? target.targetId : null,
        target.kind === "folder" ? target.targetId : null,
        recipient.id,
        permission,
        expiresAt,
        Number(trackViews),
        Number(showLocation),
        actor.actorId,
        now,
        now,
      ));
    } else {
      statements.push(db.prepare(
        `INSERT INTO ${meta.table} (
           id, ${meta.column}, workspace_id, target_user_id, permission,
           expires_at, track_views, show_location, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        createId(meta.createPrefix),
        target.targetId,
        workspaceId,
        recipient.id,
        permission,
        expiresAt,
        Number(trackViews),
        Number(showLocation),
        actor.actorId,
        now,
        now,
      ));
    }
    statements.push(auditStatement(
      db,
      actor.actorType,
      actor.actorId,
      meta.grantAction,
      meta.entityType,
      target.targetId,
      { targetUserId: recipient.id, permission, expiresAt, trackViews, showLocation },
    ));
    results.push({ ...target, status: "granted", targetKey: key });
  }

  if (statements.length > 0) await db.batch(statements);
  const changed = results.filter((item) => item.status === "granted" || item.status === "revoked").length;
  return {
    changed,
    skipped: results.length - changed,
    results,
  };
};
