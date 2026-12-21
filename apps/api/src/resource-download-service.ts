import { audit } from "./audit";
import type { AppContext, AuthContext } from "./api-context";
import { AppError } from "./app-error";
import { randomToken } from "./auth-crypto";
import { API_TOKEN_WORKSPACE_ENABLED_SQL } from "./auth-service";
import { parseByteRange, rangeNotSatisfiable } from "./byte-range";
import { createId, isoNow, parseJsonArray } from "./entity-utils";
import { sha256 } from "./hash-utils";
import { resolveObjectStorage } from "./object-storage";
import { resolvePublicRequestOrigin } from "./request-origin";
import {
  createResourceBlobResponse,
  getResourceRow,
  mapResource,
} from "./resource-service";
import type { DatabaseAdapter } from "./storage-contract";
import {
  assertNotebookAccess,
  parseNotebookAccessJson,
  parseNotebookAccessLevel,
  resolveNotebookAccess,
  type NotebookAccess,
} from "./token-notebook-access";

/**
 * Short-lived, single-resource download credentials let an MCP agent with
 * shell access download an attachment or large image with plain curl without
 * ever putting its primary EdgeEver API token into a shell command.
 *
 * Every download re-validates expiry, active resource state, the issuing
 * credential's revocation/scope state, and the current notebook whitelist.
 */
export const RESOURCE_DOWNLOAD_PATH = "/api/public/resource-downloads";
export const RESOURCE_DOWNLOAD_TTL_MS = 15 * 60 * 1000;
/** Active download URLs allowed per workspace at once. */
export const RESOURCE_DOWNLOAD_OPEN_LIMIT = 50;
const CLEANUP_BATCH_SIZE = 25;
const TOKEN_PREFIX = "eed_";
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^eed_[A-Za-z0-9_-]{43}$/;

type ResourceDownloadTokenRow = {
  id: string;
  workspace_id: string;
  resource_id: string;
  actor_type: "user" | "agent";
  actor_id: string | null;
  api_token_id: string | null;
  session_id: string | null;
  expires_at: string;
};

type ActiveApiTokenRow = {
  id: string;
  scopes_json: string;
  notebook_access_json: string | null;
  notebook_access_level: string | null;
};

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
const later = (from: number, ms: number) => new Date(from + ms).toISOString();

const invalidToken = () => new AppError("invalid_download_token", "Download token is invalid.", 401);
const tokenExpired = () => new AppError("download_token_expired", "This download URL has expired. Request a new one.", 410);

const readDownloadToken = (authorization: string | undefined) => {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization?.trim() ?? "");
  return match && TOKEN_PATTERN.test(match[1]) ? match[1] : null;
};

/**
 * Deletes at most one bounded batch of expired download credentials using the
 * expires_at index.
 */
export const cleanupExpiredResourceDownloadTokens = async (
  db: DatabaseAdapter,
  now = isoNow(),
) => {
  const result = await db.prepare(
    `DELETE FROM resource_download_tokens
     WHERE id IN (
       SELECT id FROM resource_download_tokens
       WHERE expires_at <= ?
       ORDER BY expires_at ASC
       LIMIT ?
     )`,
  ).bind(now, CLEANUP_BATCH_SIZE).run();
  return Number(result.meta.changes ?? 0);
};

export const createResourceDownloadUrl = async (
  context: AppContext,
  auth: AuthContext,
  resourceId: string,
  notebookAccess: NotebookAccess,
) => {
  const db = context.env.storage.db;
  const resource = await getResourceRow(db, auth.workspaceId, resourceId);
  if (!resource) {
    throw new AppError("not_found", "Resource not found", 404);
  }
  const memo = await db.prepare(
    `SELECT notebook_id FROM memos WHERE id = ? AND workspace_id = ?`,
  ).bind(resource.memo_id, auth.workspaceId).first<{ notebook_id: string }>();
  if (!memo) {
    throw new AppError("not_found", "Resource not found", 404);
  }
  assertNotebookAccess(notebookAccess, "read", memo.notebook_id, "download this resource");

  const startedAt = Date.now();
  const now = new Date(startedAt).toISOString();
  await cleanupExpiredResourceDownloadTokens(db, now);

  const id = createId("rdl");
  const token = `${TOKEN_PREFIX}${randomToken(TOKEN_BYTES)}`;
  const expiresAt = later(startedAt, RESOURCE_DOWNLOAD_TTL_MS);

  const inserted = await db.prepare(
    `INSERT INTO resource_download_tokens (
      id, workspace_id, resource_id, token_hash, actor_type, actor_id,
      api_token_id, session_id, created_at, expires_at
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    FROM (
      SELECT COUNT(*) AS active_count
      FROM resource_download_tokens
      WHERE workspace_id = ? AND expires_at > ?
    ) AS usage
    WHERE usage.active_count < ?`,
  ).bind(
    id,
    auth.workspaceId,
    resource.id,
    await sha256(token),
    auth.actorType,
    auth.actorId,
    auth.tokenId ?? null,
    auth.sessionId ?? null,
    now,
    expiresAt,
    auth.workspaceId,
    now,
    RESOURCE_DOWNLOAD_OPEN_LIMIT,
  ).run();

  if (Number(inserted.meta.changes) !== 1) {
    throw new AppError(
      "resource_download_limit",
      `This workspace has reached its active download URL limit (${RESOURCE_DOWNLOAD_OPEN_LIMIT}). Wait for existing URLs to expire and try again.`,
      429,
    );
  }

  // Record the resource download grant in the audit log, never the secret token.
  await audit(db, auth.actorType, auth.actorId, "resource_download_token.create", "resource", resource.id, {
    workspaceId: auth.workspaceId,
    memoId: resource.memo_id,
    byteSize: resource.byte_size,
    expiresAt,
  });

  const downloadUrl = `${resolvePublicRequestOrigin(context)}${RESOURCE_DOWNLOAD_PATH}`;
  return {
    downloadUrl,
    method: "GET" as const,
    headers: { Authorization: `Bearer ${token}` },
    expiresAt,
    resource: mapResource(resource),
    curl: [
      "curl --fail-with-body -sS -o <path-to-file>",
      `-H ${shellQuote(`Authorization: Bearer ${token}`)}`,
      shellQuote(downloadUrl),
    ].join(" "),
  };
};

export const consumeResourceDownload = async (
  context: AppContext,
  request: {
    authorization: string | undefined;
    rangeHeader: string | undefined;
  },
) => {
  const db = context.env.storage.db;
  const token = readDownloadToken(request.authorization);
  if (!token) throw invalidToken();

  const downloadRow = await db.prepare(
    `SELECT id, workspace_id, resource_id, actor_type, actor_id, api_token_id, session_id, expires_at
     FROM resource_download_tokens
     WHERE token_hash = ?`,
  ).bind(await sha256(token)).first<ResourceDownloadTokenRow>();
  if (!downloadRow) throw invalidToken();

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  if (Date.parse(downloadRow.expires_at) <= nowMs) {
    throw tokenExpired();
  }

  let notebookAccess: NotebookAccess | null = null;
  if (downloadRow.api_token_id) {
    const apiToken = await db.prepare(
      `SELECT t.id, t.scopes_json, t.notebook_access_json, t.notebook_access_level
       FROM api_tokens t
       WHERE t.id = ? AND t.workspace_id = ? AND t.is_revoked = 0
         AND (t.expires_at IS NULL OR t.expires_at > ?)
         AND ${API_TOKEN_WORKSPACE_ENABLED_SQL}`,
    ).bind(downloadRow.api_token_id, downloadRow.workspace_id, now).first<ActiveApiTokenRow>();
    if (!apiToken) throw invalidToken();
    const scopes = parseJsonArray(apiToken.scopes_json);
    if (!scopes.includes("read:resources")) throw invalidToken();
    notebookAccess = await resolveNotebookAccess(
      db,
      downloadRow.workspace_id,
      parseNotebookAccessJson(apiToken.notebook_access_json),
      parseNotebookAccessLevel(apiToken.notebook_access_level),
    );
  } else if (downloadRow.session_id) {
    const activeSession = await db.prepare(
      `SELECT s.id
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.is_disabled = 0`,
    ).bind(downloadRow.session_id, now).first<{ id: string }>();
    if (!activeSession) throw invalidToken();
  }

  const resource = await getResourceRow(db, downloadRow.workspace_id, downloadRow.resource_id);
  if (!resource) {
    throw new AppError("not_found", "Resource not found", 404);
  }

  if (notebookAccess?.restricted) {
    const memo = await db.prepare(
      `SELECT notebook_id FROM memos WHERE id = ? AND workspace_id = ?`,
    ).bind(resource.memo_id, downloadRow.workspace_id).first<{ notebook_id: string }>();
    if (!memo) {
      throw new AppError("not_found", "Resource not found", 404);
    }
    assertNotebookAccess(notebookAccess, "read", memo.notebook_id, "download this resource");
  }

  const byteRange = parseByteRange(request.rangeHeader, resource.byte_size);
  if (byteRange.kind === "invalid") {
    return rangeNotSatisfiable(resource.byte_size);
  }

  const source = await resolveObjectStorage(context.env, resource.storage_config_id);
  const object = await source.store.get(
    resource.object_key,
    byteRange.kind === "range" ? { range: byteRange.range } : undefined,
  );
  if (!object) {
    throw new AppError("not_found", "Resource object not found", 404);
  }

  return createResourceBlobResponse(resource, object, byteRange, {
    defaultCacheControl: "no-store",
    extraHeaders: { "Cache-Control": "no-store" },
  });
};
