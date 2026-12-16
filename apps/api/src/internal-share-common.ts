import type { InternalSharePermission } from "@edgeever/shared";
import { AppError } from "./app-error";
import type { DatabaseAdapter } from "./storage-contract";

export type RecipientRow = {
  id: string;
  username: string;
  display_name: string | null;
};

export type InternalShareRow = {
  id: string;
  target_id: string;
  target_user_id: string;
  target_username: string;
  target_display_name: string | null;
  permission: InternalSharePermission;
  expires_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  track_views: number;
  show_location: number;
  created_at: string;
  updated_at: string;
};

export type InternalShareRecipientLookup = {
  userId?: string;
  username?: string;
};

export type InternalShareCursor = {
  updatedAt: string;
  id: string;
};

export const encodeInternalShareCursor = (updatedAt: string, id: string) => {
  const bytes = new TextEncoder().encode(JSON.stringify({ updatedAt, id }));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

export const decodeInternalShareCursor = (value: string | undefined): InternalShareCursor | null => {
  if (!value) return null;
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<InternalShareCursor>;
    if (typeof parsed.updatedAt === "string" && typeof parsed.id === "string") {
      return { updatedAt: parsed.updatedAt, id: parsed.id };
    }
    return null;
  } catch {
    return null;
  }
};

export const isInternalShareExpired = (expiresAt: string | null | undefined, now = Date.now()) =>
  Boolean(expiresAt && Date.parse(expiresAt) <= now);

export const normalizeInternalShareExpiry = (expiresAt: string | null | undefined) => {
  if (!expiresAt) return null;
  const normalized = new Date(expiresAt).toISOString();
  if (Date.parse(normalized) <= Date.now()) {
    throw new AppError("share_expiry_invalid", "The expiry must be in the future", 400);
  }
  return normalized;
};

export const internalShareCapabilities = (
  permission: InternalSharePermission,
  expiresAt: string | null,
) => {
  const expired = isInternalShareExpired(expiresAt);
  return {
    permission,
    expiresAt,
    expired,
    canPreview: !expired,
    canDownload: !expired && permission === "download",
    canTransfer: !expired && permission === "download",
  };
};

export const mapInternalShareFields = (row: InternalShareRow) => ({
  permission: row.permission,
  expiresAt: row.expires_at,
  viewCount: row.view_count ?? 0,
  lastViewedAt: row.last_viewed_at,
  trackViews: row.track_views === 1,
  showLocation: row.show_location !== 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const resolveInternalShareRecipient = async (
  db: DatabaseAdapter,
  currentUserId: string,
  workspaceId: string,
  input: InternalShareRecipientLookup,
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

export const resolveRecipientUsers = async (
  db: DatabaseAdapter,
  currentUserId: string,
  workspaceId: string,
  userIds: string[],
) => {
  const uniqueIds = [...new Set(userIds)];
  if (uniqueIds.length === 0) return [];
  const rows = await db.prepare(
    `SELECT u.id, u.username, u.display_name,
            MAX(CASE WHEN wm.workspace_id = ? THEN 1 ELSE 0 END) AS in_current_workspace
     FROM users u
     INNER JOIN workspace_members wm ON wm.user_id = u.id
     WHERE u.id IN (SELECT value FROM json_each(?)) AND u.is_disabled = 0
     GROUP BY u.id, u.username, u.display_name`,
  ).bind(workspaceId, JSON.stringify(uniqueIds)).all<RecipientRow & { in_current_workspace: number }>();
  if (rows.results.length !== uniqueIds.length) {
    throw new AppError("not_found", "Target user not found or disabled", 404);
  }
  if (rows.results.some((row) => row.id === currentUserId || row.in_current_workspace === 1)) {
    throw new AppError("cannot_share_with_self", "Cannot share with your own account", 400);
  }
  return rows.results.map(({ id, username, display_name }) => ({ id, username, display_name }));
};
