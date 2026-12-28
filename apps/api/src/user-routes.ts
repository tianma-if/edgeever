import { UserCreateSchema, UserUpdateSchema, type InstanceUser } from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import { auditStatement } from "./audit";
import type { AppContext, AppEnv, AuthContext } from "./api-context";
import { hashPassword } from "./auth-crypto";
import { hashPasswordForUser } from "./auth-totp";
import { isProtectedDemoAccount } from "./demo-mode";
import { createId, isoNow } from "./entity-utils";
import { apiError, badRequest, conflict, forbidden, notFound, unauthorized } from "./http-errors";
import { getMaxUsers, isManagedCloudEdition } from "./instance-policy";
import { deleteStoredObjects } from "./object-storage";
import { requireOwner } from "./request-auth";
import { mapResourceStorageSummary, type ResourceStatsRow } from "./resource-service";
import { dropSavedIndexesForMemos } from "./shared-table-index";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";
import { markWorkspaceExampleSeedPendingStatement } from "./workspace-example-seed";
import {
  DEFAULT_WORKSPACE_ID,
  createDefaultNotebookRows,
  markWorkspaceSeedLocalizationPendingStatement,
} from "./workspace-provisioning";

export type InstanceUserRow = {
  id: string;
  username: string;
  password_hash: string;
  display_name: string | null;
  avatar_url?: string | null;
  is_disabled: number;
  last_login_at: string | null;
  created_at: string;
  role: "owner" | "member";
};

type UserRouteDependencies = {
  authenticateRequest: (context: AppContext, touch: boolean) => Promise<AuthContext | null>;
  getInstanceUser: (database: DatabaseAdapter, userId: string) => Promise<InstanceUserRow | null>;
};

export const mapInstanceUser = (row: InstanceUserRow): InstanceUser => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  avatarUrl: row.avatar_url ?? null,
  role: row.role,
  isDisabled: Boolean(row.is_disabled),
  lastLoginAt: row.last_login_at,
  createdAt: row.created_at,
});

const requireOwnerRequest = async (
  context: AppContext,
  authenticateRequest: UserRouteDependencies["authenticateRequest"],
) => {
  const auth = await authenticateRequest(context, true);
  if (!auth) return unauthorized(context, "Authentication required.");
  context.set("auth", auth);
  return requireOwner(context);
};

const rejectUserManagementInManagedCloud = (context: AppContext) =>
  isManagedCloudEdition(context.env)
    ? apiError(
        context,
        "user_management_disabled",
        "Member management is not available in EdgeEver Cloud.",
        403,
      )
    : null;

export const registerUserRoutes = (
  app: Hono<AppEnv>,
  dependencies: UserRouteDependencies,
) => {
  app.get("/api/v1/instance/storage-usage", async (context) => {
    const denied = await requireOwnerRequest(context, dependencies.authenticateRequest);
    if (denied) return denied;

    const [stats, userStats] = await Promise.all([
      context.env.storage.db.prepare(
        `SELECT COUNT(*) AS total_count,
                COALESCE(SUM(r.byte_size), 0) AS total_bytes,
                COALESCE(SUM(CASE WHEN r.kind = 'image' THEN 1 ELSE 0 END), 0) AS image_count,
                COALESCE(SUM(CASE WHEN r.kind = 'attachment' THEN 1 ELSE 0 END), 0) AS attachment_count
         FROM resources r
         INNER JOIN memos m ON m.id = r.memo_id
         WHERE r.is_deleted = 0`,
      ).first<ResourceStatsRow>(),
      context.env.storage.db.prepare(
        `SELECT wm.user_id, COUNT(r.memo_id) AS total_count,
                COALESCE(SUM(r.byte_size), 0) AS total_bytes,
                COALESCE(SUM(CASE WHEN r.kind = 'image' THEN 1 ELSE 0 END), 0) AS image_count,
                COALESCE(SUM(CASE WHEN r.kind = 'attachment' THEN 1 ELSE 0 END), 0) AS attachment_count
         FROM workspace_members wm
         LEFT JOIN memos m ON m.workspace_id = wm.workspace_id
         LEFT JOIN resources r ON r.memo_id = m.id AND r.is_deleted = 0
         GROUP BY wm.user_id`,
      ).all<ResourceStatsRow & { user_id: string }>(),
    ]);

    return context.json({
      summary: mapResourceStorageSummary(stats),
      users: userStats.results.map((row) => ({
        userId: row.user_id,
        summary: mapResourceStorageSummary(row),
      })),
    });
  });

  app.get("/api/v1/users", async (context) => {
    const denied = await requireOwnerRequest(context, dependencies.authenticateRequest);
    if (denied) return denied;
    const cloudDenied = rejectUserManagementInManagedCloud(context);
    if (cloudDenied) return cloudDenied;

    const rows = await context.env.storage.db.prepare(
      `SELECT u.id, u.username, u.password_hash, u.display_name, u.avatar_url, u.is_disabled,
              u.last_login_at, u.created_at, wm.role
       FROM users u
       INNER JOIN workspace_members wm ON wm.user_id = u.id
       ORDER BY wm.role = 'owner' DESC, u.created_at ASC`,
    ).all<InstanceUserRow>();

    return context.json({ users: rows.results.map(mapInstanceUser) });
  });

  app.post("/api/v1/users", zValidator("json", UserCreateSchema), async (context) => {
    const denied = await requireOwnerRequest(context, dependencies.authenticateRequest);
    if (denied) return denied;
    const cloudDenied = rejectUserManagementInManagedCloud(context);
    if (cloudDenied) return cloudDenied;

    const input = context.req.valid("json");
    const maxUsers = getMaxUsers(context.env);
    if (maxUsers !== null) {
      const userCount = await context.env.storage.db
        .prepare(`SELECT COUNT(*) AS count FROM users`)
        .first<{ count: number }>();
      if ((userCount?.count ?? 0) >= maxUsers) {
        return apiError(
          context,
          "max_users_exceeded",
          `This instance has reached its maximum limit of ${maxUsers} user(s).`,
          403,
        );
      }
    }
    const existing = await context.env.storage.db.prepare(`SELECT id FROM users WHERE username = ?`)
      .bind(input.username)
      .first();
    if (existing) return conflict(context, "username_exists", "Username already exists.");

    const userId = createId("usr");
    const workspaceId = createId("ws");
    const now = isoNow();
    const passwordHash = await hashPassword(input.password);
    // The owner's language is not the member's. Notebooks start in the owner's
    // locale and, together with the default templates, are localized at the
    // member's first sign-in.
    const notebooks = createDefaultNotebookRows(workspaceId, context.req.header("accept-language"));
    const statements = [
      context.env.storage.db.prepare(
        `INSERT INTO users (id, username, password_hash, display_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(userId, input.username, passwordHash, input.displayName ?? input.username, now, now),
      context.env.storage.db.prepare(
        `INSERT INTO workspaces (id, name, is_personal, created_at, updated_at) VALUES (?, ?, 1, ?, ?)`,
      ).bind(workspaceId, `${input.displayName ?? input.username}'s workspace`, now, now),
      context.env.storage.db.prepare(
        `INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, 'member', ?)`,
      ).bind(workspaceId, userId, now),
      ...notebooks.map((notebook) => context.env.storage.db.prepare(
        `INSERT INTO notebooks (id, workspace_id, parent_id, name, slug, icon, color, sort_order, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, 'notebook', ?, ?, ?, ?)`,
      ).bind(notebook.id, workspaceId, notebook.name, notebook.slug, notebook.color, notebook.sortOrder, now, now)),
      markWorkspaceSeedLocalizationPendingStatement(context.env.storage.db, workspaceId, now),
      markWorkspaceExampleSeedPendingStatement(context.env.storage.db, workspaceId, now),
      auditStatement(context.env.storage.db, "user", context.get("auth").actorId, "user.create", "user", userId, {
        username: input.username,
      }),
    ];
    await context.env.storage.db.batch(statements);

    const user = await dependencies.getInstanceUser(context.env.storage.db, userId);
    return context.json({ user: user ? mapInstanceUser(user) : null }, 201);
  });

  app.patch("/api/v1/users/:id", zValidator("json", UserUpdateSchema), async (context) => {
    const denied = await requireOwnerRequest(context, dependencies.authenticateRequest);
    if (denied) return denied;
    const cloudDenied = rejectUserManagementInManagedCloud(context);
    if (cloudDenied) return cloudDenied;

    const userId = context.req.param("id");
    const input = context.req.valid("json");
    const current = await dependencies.getInstanceUser(context.env.storage.db, userId);
    if (!current) return notFound(context, "User not found");
    if (
      isProtectedDemoAccount(
        context.env.EDGE_EVER_DEMO_MODE,
        context.env.EDGE_EVER_AUTH_USERNAME,
        current.username,
      ) && (input.password !== undefined || input.isDisabled !== undefined)
    ) {
      return forbidden(context, "The demo owner account uses fixed credentials and cannot be modified.");
    }
    if (current.role === "owner" && input.isDisabled === true) {
      return badRequest(context, "The instance owner cannot be disabled.");
    }

    const updates: string[] = [];
    const binds: unknown[] = [];
    if (input.displayName !== undefined) {
      updates.push("display_name = ?");
      binds.push(input.displayName);
    }
    if (input.password !== undefined) {
      updates.push("password_hash = ?");
      binds.push(await hashPasswordForUser(context.env.storage.db, userId, input.password));
    }
    if (input.isDisabled !== undefined) {
      updates.push("is_disabled = ?");
      binds.push(input.isDisabled ? 1 : 0);
    }
    updates.push("updated_at = ?");
    binds.push(isoNow(), userId);

    const statements = [
      context.env.storage.db.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).bind(...binds),
      auditStatement(context.env.storage.db, "user", context.get("auth").actorId, "user.update", "user", userId, {
        passwordReset: input.password !== undefined,
        isDisabled: input.isDisabled,
      }),
    ];
    if (input.password !== undefined || input.isDisabled === true) {
      statements.push(
        context.env.storage.db.prepare(
          `UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
        ).bind(isoNow(), userId),
      );
    }
    await context.env.storage.db.batch(statements);

    const user = await dependencies.getInstanceUser(context.env.storage.db, userId);
    return context.json({ user: user ? mapInstanceUser(user) : null });
  });

  app.delete("/api/v1/users/:id", async (context) => {
    const denied = await requireOwnerRequest(context, dependencies.authenticateRequest);
    if (denied) return denied;
    const cloudDenied = rejectUserManagementInManagedCloud(context);
    if (cloudDenied) return cloudDenied;

    const userId = context.req.param("id");
    const db = context.env.storage.db;
    const current = await dependencies.getInstanceUser(db, userId);
    if (!current) return notFound(context, "User not found");
    if (
      isProtectedDemoAccount(
        context.env.EDGE_EVER_DEMO_MODE,
        context.env.EDGE_EVER_AUTH_USERNAME,
        current.username,
      )
    ) {
      return forbidden(context, "The demo owner account uses fixed credentials and cannot be deleted.");
    }
    if (current.role === "owner" || current.id === context.get("auth").actorId) {
      return badRequest(context, "The instance owner cannot be deleted.");
    }

    const memberships = await db.prepare(
      `SELECT wm.workspace_id, wm.role, w.is_personal
       FROM workspace_members wm
       INNER JOIN workspaces w ON w.id = wm.workspace_id
       WHERE wm.user_id = ?`,
    ).bind(userId).all<{ workspace_id: string; role: "owner" | "member"; is_personal: number }>();

    const workspaceIds = memberships.results.map((row) => row.workspace_id);
    const hasUnsafeMembership = memberships.results.some(
      (row) => row.workspace_id === DEFAULT_WORKSPACE_ID || row.role !== "member" || row.is_personal !== 1,
    );
    if (hasUnsafeMembership) {
      return conflict(
        context,
        "workspace_in_use",
        "This member belongs to a shared or non-personal workspace that cannot be deleted automatically.",
      );
    }

    let objectsToDelete: Array<{ object_key: string; storage_config_id: string | null }> = [];
    if (workspaceIds.length > 0) {
      const placeholders = workspaceIds.map(() => "?").join(", ");
      const sharedMember = await db.prepare(
        `SELECT 1 FROM workspace_members WHERE workspace_id IN (${placeholders}) AND user_id != ? LIMIT 1`,
      ).bind(...workspaceIds, userId).first();
      if (sharedMember) {
        return conflict(
          context,
          "workspace_in_use",
          "This member belongs to a shared workspace that cannot be deleted automatically.",
        );
      }

      const objectRows = await db.prepare(
        `SELECT object_key, storage_config_id FROM resources
         WHERE memo_id IN (SELECT id FROM memos WHERE workspace_id IN (${placeholders}))
         UNION
         SELECT object_key, storage_config_id FROM pending_resources
         WHERE workspace_id IN (${placeholders})
         UNION
         SELECT object_key, storage_config_id FROM publish_images
         WHERE workspace_id IN (${placeholders})
         UNION
         SELECT object_key, storage_config_id FROM resource_uploads
         WHERE workspace_id IN (${placeholders})`,
      ).bind(...workspaceIds, ...workspaceIds, ...workspaceIds, ...workspaceIds)
        .all<{ object_key: string; storage_config_id: string | null }>();
      objectsToDelete = objectRows.results;

      if (objectsToDelete.length > 0) {
        await deleteStoredObjects(context.env, objectsToDelete);
      }
    }

    const statements: PreparedStatementAdapter[] = [];
    for (const workspaceId of workspaceIds) {
      statements.push(
        ...await dropSavedIndexesForMemos(db, "m.workspace_id = ?", [workspaceId]),
        db.prepare(`DELETE FROM resource_download_tokens WHERE workspace_id = ?`).bind(workspaceId),
        db.prepare(`DELETE FROM resources WHERE memo_id IN (SELECT id FROM memos WHERE workspace_id = ?)`).bind(workspaceId),
        db.prepare(`UPDATE memos SET merged_into_memo_id = NULL WHERE workspace_id = ? AND merged_into_memo_id IS NOT NULL`).bind(workspaceId),
        db.prepare(`DELETE FROM memos WHERE workspace_id = ?`).bind(workspaceId),
        db.prepare(`UPDATE notebooks SET parent_id = NULL WHERE workspace_id = ? AND parent_id IS NOT NULL`).bind(workspaceId),
        db.prepare(`DELETE FROM notebooks WHERE workspace_id = ?`).bind(workspaceId),
        db.prepare(`DELETE FROM api_tokens WHERE workspace_id = ?`).bind(workspaceId),
        db.prepare(`DELETE FROM memo_share_slug_claims WHERE workspace_id = ?`).bind(workspaceId),
        db.prepare(`DELETE FROM companion_turn_attachments WHERE workspace_id = ?`).bind(workspaceId),
        db.prepare(`DELETE FROM mobile_sync_changes WHERE workspace_id = ?`).bind(workspaceId),
        db.prepare(`DELETE FROM workspaces WHERE id = ?`).bind(workspaceId),
      );
    }

    statements.push(
      db.prepare(`DELETE FROM ee_table_migration_dirty WHERE memo_id NOT IN (SELECT id FROM memos)`),
      db.prepare(`DELETE FROM users WHERE id = ?`).bind(userId),
      auditStatement(db, "user", context.get("auth").actorId, "user.delete", "user", userId, {
        username: current.username,
        workspaceIds,
        deletedObjectCount: objectsToDelete.length,
      }),
    );

    await db.batch(statements);
    return context.json({ ok: true });
  });
};
