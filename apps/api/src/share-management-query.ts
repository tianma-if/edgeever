import type {
  InternalSharePermission,
  ShareManagementCounts,
  ShareManagementKind,
  ShareManagementMethod,
  ShareManagementSectionQuery,
  ShareManagementSortBy,
  ShareManagementSortDirection,
  ShareManagementStatus,
} from "@edgeever/shared";
import { AppError } from "./app-error";
import type { DatabaseAdapter } from "./storage-contract";

type BindValue = string | number;
type Direction = "outgoing" | "incoming";

export type ShareManagementCandidateRow = {
  record_key: string;
  content_id: string;
  share_id: string;
  method: ShareManagementMethod;
  title_text: string;
  owner_text: string;
  path_text: string;
  permission_text: InternalSharePermission;
  created_at: string;
  expires_at: string | null;
  is_expired: number;
  view_count: number;
  search_text: string;
  folder_id: string | null;
  folder_workspace_id: string | null;
  sort_value: string | number;
  total_count?: number | null;
};

type SectionCursor = {
  sortBy: ShareManagementSortBy;
  sortDir: ShareManagementSortDirection;
  value: string | number;
  key: string;
};

type SourceSql = {
  sql: string;
  binds: BindValue[];
};

type CandidateQueryInput = {
  direction: Direction;
  kind: ShareManagementKind;
  userId: string;
  workspaceId: string;
  query: ShareManagementSectionQuery;
  limit: number;
  includeTotal: boolean;
  contentId?: string;
  shareIds?: string[];
};

const DEFAULT_SECTION_LIMIT = 20;
const MAX_SECTION_LIMIT = 50;
const MAX_ASSET_FOLDER_DEPTH = 64;
const INCOMING_NOTEBOOK_PARENT_CTE = `WITH RECURSIVE ancestors(
  id, parent_id, workspace_id, depth
) AS (
  SELECT parent.id, parent.parent_id, parent.workspace_id, 0
  FROM notebooks child
  INNER JOIN notebooks parent
    ON parent.id = child.parent_id AND parent.workspace_id = child.workspace_id
  WHERE child.id = n.id AND child.workspace_id = n.workspace_id AND parent.is_deleted = 0
  UNION ALL
  SELECT parent.id, parent.parent_id, parent.workspace_id, ancestors.depth + 1
  FROM notebooks parent
  INNER JOIN ancestors
    ON parent.id = ancestors.parent_id AND parent.workspace_id = ancestors.workspace_id
  WHERE parent.is_deleted = 0 AND ancestors.depth < ${MAX_ASSET_FOLDER_DEPTH}
)`;

const SECTION_SORT_EXPRESSIONS: Record<ShareManagementSortBy, string> = {
  title: "COALESCE(title_text, '') COLLATE NOCASE",
  method: "method",
  owner: "COALESCE(owner_text, '') COLLATE NOCASE",
  path: "COALESCE(path_text, '') COLLATE NOCASE",
  permission: "permission_text",
  createdAt: "created_at",
  expiresAt: "COALESCE(expires_at, '')",
  status: "CASE WHEN is_expired = 1 THEN 'expired' ELSE 'valid' END",
  viewCount: "CAST(view_count AS INTEGER)",
};

const isSortBy = (value: string): value is ShareManagementSortBy =>
  Object.prototype.hasOwnProperty.call(SECTION_SORT_EXPRESSIONS, value);

const isSortDirection = (value: string): value is ShareManagementSortDirection =>
  value === "asc" || value === "desc";

const isMethod = (value: string): value is ShareManagementMethod =>
  value === "public" || value === "internal";

const isPermission = (value: string): value is InternalSharePermission =>
  value === "read" || value === "download";

const isStatus = (value: string): value is ShareManagementStatus =>
  value === "valid" || value === "expired";

const defaultSortDirection = (sortBy: ShareManagementSortBy): ShareManagementSortDirection => (
  sortBy === "createdAt" || sortBy === "expiresAt" || sortBy === "viewCount" ? "desc" : "asc"
);

const normalizeSort = (query: ShareManagementSectionQuery) => {
  const rawSortBy = query.sortBy ?? "createdAt";
  if (!isSortBy(rawSortBy)) {
    throw new AppError("invalid_sort", "sortBy is not supported.", 400);
  }
  const rawSortDir = query.sortDir ?? defaultSortDirection(rawSortBy);
  if (!isSortDirection(rawSortDir)) {
    throw new AppError("invalid_sort", "sortDir must be asc or desc.", 400);
  }
  return { sortBy: rawSortBy, sortDir: rawSortDir };
};

export const normalizeShareManagementSectionLimit = (value: number | undefined) => {
  if (value === undefined) return DEFAULT_SECTION_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_SECTION_LIMIT) {
    throw new AppError("invalid_limit", `limit must be an integer between 1 and ${MAX_SECTION_LIMIT}.`, 400);
  }
  return value;
};

const parseDateBoundary = (value: string | undefined, field: string, endExclusive = false) => {
  const normalized = value?.trim();
  if (!normalized) return null;
  const date = new Date(`${normalized}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(normalized)
    || Number.isNaN(date.getTime())
    || date.toISOString().slice(0, 10) !== normalized
  ) {
    throw new AppError("invalid_date", `${field} must use YYYY-MM-DD.`, 400);
  }
  if (endExclusive) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
};

const encodeCursor = (cursor: SectionCursor) => {
  const bytes = new TextEncoder().encode(JSON.stringify(cursor));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const decodeCursor = (
  value: string | null | undefined,
  sortBy: ShareManagementSortBy,
  sortDir: ShareManagementSortDirection,
): SectionCursor | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<SectionCursor>;
    const valueType = sortBy === "viewCount" ? "number" : "string";
    if (
      parsed.sortBy !== sortBy
      || parsed.sortDir !== sortDir
      || typeof parsed.value !== valueType
      || (valueType === "number" && !Number.isFinite(parsed.value))
      || typeof parsed.key !== "string"
      || !parsed.key
    ) {
      throw new Error("cursor does not match the active sort");
    }
    if (parsed.value === undefined) {
      throw new Error("cursor value is missing");
    }
    return {
      sortBy,
      sortDir,
      value: parsed.value,
      key: parsed.key,
    };
  } catch {
    throw new AppError("invalid_cursor", "Invalid share management cursor.", 400);
  }
};

const outgoingNoteSource = (workspaceId: string, userId: string): SourceSql => ({
  sql: `
    SELECT
      'public:note:' || ms.memo_id AS record_key,
      ms.memo_id AS content_id,
      ms.id AS share_id,
      'public' AS method,
      COALESCE(NULLIF(TRIM(m.title), ''), ms.memo_id) AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      CASE
        WHEN n.name IS NOT NULL AND n.name <> ''
          THEN n.name || ' / ' || COALESCE(NULLIF(TRIM(m.title), ''), ms.memo_id)
        ELSE COALESCE(NULLIF(TRIM(m.title), ''), ms.memo_id)
      END AS path_text,
      'read' AS permission_text,
      ms.created_at AS created_at,
      ms.expires_at AS expires_at,
      COALESCE(ms.view_count, 0) AS view_count,
      TRIM(
        COALESCE(m.title, '') || ' ' || COALESCE(n.name, '') || ' ' ||
        COALESCE(u.display_name, '') || ' ' || COALESCE(u.username, '') || ' ' ||
        COALESCE(ms.token, '') || ' ' || COALESCE(ms.slug, '')
      ) AS search_text,
      NULL AS folder_id,
      NULL AS folder_workspace_id
    FROM memo_shares ms
    INNER JOIN memos m ON m.id = ms.memo_id AND m.workspace_id = ms.workspace_id
    INNER JOIN memo_contents mc ON mc.memo_id = m.id
    INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
    LEFT JOIN users u ON u.id = ms.created_by
    WHERE ms.workspace_id = ? AND (ms.created_by = ? OR ms.created_by IS NULL)
      AND m.is_deleted = 0 AND n.is_deleted = 0
    UNION ALL
    SELECT
      'internal:note:' || s.memo_id AS record_key,
      s.memo_id AS content_id,
      MIN(s.id) AS share_id,
      'internal' AS method,
      COALESCE(NULLIF(TRIM(m.title), ''), s.memo_id) AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      CASE
        WHEN n.name IS NOT NULL AND n.name <> ''
          THEN n.name || ' / ' || COALESCE(NULLIF(TRIM(m.title), ''), s.memo_id)
        ELSE COALESCE(NULLIF(TRIM(m.title), ''), s.memo_id)
      END AS path_text,
      CASE WHEN MAX(CASE WHEN s.permission = 'download' THEN 1 ELSE 0 END) = 1
        THEN 'download' ELSE 'read' END AS permission_text,
      MIN(s.created_at) AS created_at,
      CASE WHEN MAX(CASE WHEN s.expires_at IS NULL THEN 1 ELSE 0 END) = 1
        THEN NULL ELSE MAX(s.expires_at) END AS expires_at,
      COALESCE(SUM(s.view_count), 0) AS view_count,
      TRIM(
        COALESCE(m.title, '') || ' ' || COALESCE(n.name, '') || ' ' ||
        COALESCE(u.display_name, '') || ' ' || COALESCE(u.username, '') || ' ' ||
        COALESCE(GROUP_CONCAT(COALESCE(tu.username, '') || ' ' || COALESCE(tu.display_name, ''), ' '), '')
      ) AS search_text,
      NULL AS folder_id,
      NULL AS folder_workspace_id
    FROM internal_memo_shares s
    INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
    INNER JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id
    INNER JOIN memo_contents mc ON mc.memo_id = m.id
    INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
    LEFT JOIN users u ON u.id = s.created_by
    WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
      AND m.is_deleted = 0 AND n.is_deleted = 0
    GROUP BY s.memo_id, m.title, n.name, u.display_name, u.username
  `,
  binds: [workspaceId, userId, workspaceId, userId],
});

const outgoingNotebookSource = (workspaceId: string, userId: string): SourceSql => ({
  sql: `
    SELECT
      'public:notebook:' || ns.notebook_id AS record_key,
      ns.notebook_id AS content_id,
      ns.id AS share_id,
      'public' AS method,
      n.name AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      n.name AS path_text,
      'read' AS permission_text,
      ns.created_at AS created_at,
      ns.expires_at AS expires_at,
      COALESCE(ns.view_count, 0) AS view_count,
      TRIM(
        COALESCE(n.name, '') || ' ' || COALESCE(u.display_name, '') || ' ' ||
        COALESCE(u.username, '') || ' ' || COALESCE(ns.token, '') || ' ' || COALESCE(ns.site_slug, '')
      ) AS search_text,
      NULL AS folder_id,
      NULL AS folder_workspace_id
    FROM notebook_shares ns
    INNER JOIN notebooks n ON n.id = ns.notebook_id AND n.workspace_id = ns.workspace_id
    LEFT JOIN users u ON u.id = ns.created_by
    WHERE ns.workspace_id = ? AND (ns.created_by = ? OR ns.created_by IS NULL) AND n.is_deleted = 0
    UNION ALL
    SELECT
      'internal:notebook:' || s.notebook_id AS record_key,
      s.notebook_id AS content_id,
      MIN(s.id) AS share_id,
      'internal' AS method,
      n.name AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      n.name AS path_text,
      CASE WHEN MAX(CASE WHEN s.permission = 'download' THEN 1 ELSE 0 END) = 1
        THEN 'download' ELSE 'read' END AS permission_text,
      MIN(s.created_at) AS created_at,
      CASE WHEN MAX(CASE WHEN s.expires_at IS NULL THEN 1 ELSE 0 END) = 1
        THEN NULL ELSE MAX(s.expires_at) END AS expires_at,
      COALESCE(SUM(s.view_count), 0) AS view_count,
      TRIM(
        COALESCE(n.name, '') || ' ' || COALESCE(u.display_name, '') || ' ' || COALESCE(u.username, '') || ' ' ||
        COALESCE(GROUP_CONCAT(COALESCE(tu.username, '') || ' ' || COALESCE(tu.display_name, ''), ' '), '')
      ) AS search_text,
      NULL AS folder_id,
      NULL AS folder_workspace_id
    FROM internal_notebook_shares s
    INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
    INNER JOIN notebooks n ON n.id = s.notebook_id AND n.workspace_id = s.workspace_id
    LEFT JOIN users u ON u.id = s.created_by
    WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL) AND n.is_deleted = 0
    GROUP BY s.notebook_id, n.name, u.display_name, u.username
  `,
  binds: [workspaceId, userId, workspaceId, userId],
});

const outgoingAssetSource = (workspaceId: string, userId: string): SourceSql => ({
  sql: `
    SELECT
      'public:asset:' || COALESCE(s.resource_id, s.folder_id) AS record_key,
      COALESCE(s.resource_id, s.folder_id) AS content_id,
      s.id AS share_id,
      'public' AS method,
      COALESCE(r.filename, f.name, '') AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      CASE
        WHEN pf.name IS NOT NULL AND pf.name <> '' AND COALESCE(r.filename, f.name, '') <> ''
          THEN pf.name || ' / ' || COALESCE(r.filename, f.name, '')
        ELSE COALESCE(pf.name, r.filename, f.name, '')
      END AS path_text,
      'read' AS permission_text,
      s.created_at AS created_at,
      s.expires_at AS expires_at,
      COALESCE(s.view_count, 0) AS view_count,
      TRIM(
        COALESCE(r.filename, '') || ' ' || COALESCE(f.name, '') || ' ' || COALESCE(pf.name, '') || ' ' ||
        COALESCE(u.display_name, '') || ' ' || COALESCE(u.username, '') || ' ' ||
        COALESCE(s.token, '') || ' ' || COALESCE(s.public_code, '')
      ) AS search_text,
      s.folder_id AS folder_id,
      CASE WHEN s.folder_id IS NOT NULL THEN s.workspace_id ELSE NULL END AS folder_workspace_id
    FROM asset_shares s
    LEFT JOIN resources r
      ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
    LEFT JOIN resource_folders f
      ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
    LEFT JOIN resource_folders pf
      ON pf.id = COALESCE(r.folder_id, f.parent_id)
     AND pf.workspace_id = s.workspace_id AND pf.deleted_at IS NULL
    LEFT JOIN users u ON u.id = s.created_by
    WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
      AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))
    UNION ALL
    SELECT
      'internal:asset:' || COALESCE(s.resource_id, s.folder_id) AS record_key,
      COALESCE(s.resource_id, s.folder_id) AS content_id,
      MIN(s.id) AS share_id,
      'internal' AS method,
      COALESCE(r.filename, f.name, '') AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      CASE
        WHEN pf.name IS NOT NULL AND pf.name <> '' AND COALESCE(r.filename, f.name, '') <> ''
          THEN pf.name || ' / ' || COALESCE(r.filename, f.name, '')
        ELSE COALESCE(pf.name, r.filename, f.name, '')
      END AS path_text,
      CASE WHEN MAX(CASE WHEN s.permission = 'download' THEN 1 ELSE 0 END) = 1
        THEN 'download' ELSE 'read' END AS permission_text,
      MIN(s.created_at) AS created_at,
      CASE WHEN MAX(CASE WHEN s.expires_at IS NULL THEN 1 ELSE 0 END) = 1
        THEN NULL ELSE MAX(s.expires_at) END AS expires_at,
      COALESCE(SUM(s.view_count), 0) AS view_count,
      TRIM(
        COALESCE(r.filename, '') || ' ' || COALESCE(f.name, '') || ' ' || COALESCE(pf.name, '') || ' ' ||
        COALESCE(u.display_name, '') || ' ' || COALESCE(u.username, '') || ' ' ||
        COALESCE(GROUP_CONCAT(COALESCE(tu.username, '') || ' ' || COALESCE(tu.display_name, ''), ' '), '')
      ) AS search_text,
      CASE WHEN MAX(CASE WHEN s.folder_id IS NOT NULL THEN 1 ELSE 0 END) = 1
        THEN MAX(s.folder_id) ELSE NULL END AS folder_id,
      CASE WHEN MAX(CASE WHEN s.folder_id IS NOT NULL THEN 1 ELSE 0 END) = 1
        THEN MAX(s.workspace_id) ELSE NULL END AS folder_workspace_id
    FROM internal_asset_shares s
    INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
    LEFT JOIN resources r
      ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
    LEFT JOIN resource_folders f
      ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
    LEFT JOIN resource_folders pf
      ON pf.id = COALESCE(r.folder_id, f.parent_id)
     AND pf.workspace_id = s.workspace_id AND pf.deleted_at IS NULL
    LEFT JOIN users u ON u.id = s.created_by
    WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
      AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))
    GROUP BY COALESCE(s.resource_id, s.folder_id), r.filename, f.name, pf.name, u.display_name, u.username
  `,
  binds: [workspaceId, userId, workspaceId, userId],
});

const incomingNoteSource = (userId: string, workspaceId: string): SourceSql => ({
  sql: `
    SELECT
      'incoming:note:' || s.id || ':' || s.memo_id AS record_key,
      s.memo_id AS content_id,
      s.id AS share_id,
      'internal' AS method,
      COALESCE(NULLIF(TRIM(m.title), ''), s.memo_id) AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      CASE
        WHEN s.show_location = 0 THEN COALESCE(NULLIF(TRIM(m.title), ''), s.memo_id)
        WHEN n.name IS NOT NULL AND n.name <> ''
          THEN n.name || ' / ' || COALESCE(NULLIF(TRIM(m.title), ''), s.memo_id)
        ELSE COALESCE(NULLIF(TRIM(m.title), ''), s.memo_id)
      END AS path_text,
      s.permission AS permission_text,
      s.created_at AS created_at,
      s.expires_at AS expires_at,
      COALESCE(s.view_count, 0) AS view_count,
      TRIM(
        COALESCE(m.title, '') || ' ' ||
        CASE WHEN s.show_location = 0 THEN '' ELSE COALESCE(n.name, '') END || ' ' ||
        COALESCE(u.display_name, '') || ' ' || COALESCE(u.username, '')
      ) AS search_text,
      NULL AS folder_id,
      NULL AS folder_workspace_id
    FROM internal_memo_shares s
    INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
    INNER JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id
    INNER JOIN memo_contents mc ON mc.memo_id = m.id
    INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
    INNER JOIN workspace_members wm
      ON wm.workspace_id = s.workspace_id
    INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
    WHERE s.target_user_id = ? AND s.workspace_id <> ?
      AND m.is_deleted = 0 AND n.is_deleted = 0
  `,
  binds: [userId, workspaceId],
});

const incomingNotebookSource = (userId: string, workspaceId: string): SourceSql => ({
  sql: `
    SELECT
      'incoming:notebook:' || s.id || ':' || s.notebook_id AS record_key,
      s.notebook_id AS content_id,
      s.id AS share_id,
      'internal' AS method,
      n.name AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      n.name AS path_text,
      s.permission AS permission_text,
      s.created_at AS created_at,
      s.expires_at AS expires_at,
      COALESCE(s.view_count, 0) AS view_count,
      TRIM(
        COALESCE(n.name, '') || ' ' || COALESCE(u.display_name, '') || ' ' || COALESCE(u.username, '')
      ) AS search_text,
      NULL AS folder_id,
      NULL AS folder_workspace_id
    FROM internal_notebook_shares s
    INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
    INNER JOIN notebooks n ON n.id = s.notebook_id AND n.workspace_id = s.workspace_id
    INNER JOIN workspace_members wm
      ON wm.workspace_id = s.workspace_id
    INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
    WHERE s.target_user_id = ? AND s.workspace_id <> ? AND n.is_deleted = 0
      AND NOT EXISTS (
        ${INCOMING_NOTEBOOK_PARENT_CTE}
        SELECT 1
        FROM ancestors a
        INNER JOIN internal_notebook_shares ancestor_share
          ON ancestor_share.notebook_id = a.id
         AND ancestor_share.workspace_id = a.workspace_id
         AND ancestor_share.target_user_id = s.target_user_id
      )
  `,
  binds: [userId, workspaceId],
});

const incomingAssetSource = (userId: string, workspaceId: string): SourceSql => ({
  sql: `
    SELECT
      'incoming:asset:' || s.id || ':' || COALESCE(s.resource_id, s.folder_id) AS record_key,
      COALESCE(s.resource_id, s.folder_id) AS content_id,
      s.id AS share_id,
      'internal' AS method,
      COALESCE(r.filename, f.name, '') AS title_text,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, '') AS owner_text,
      CASE
        WHEN s.show_location = 0 THEN COALESCE(r.filename, f.name, '')
        WHEN pf.name IS NOT NULL AND pf.name <> '' AND COALESCE(r.filename, f.name, '') <> ''
          THEN pf.name || ' / ' || COALESCE(r.filename, f.name, '')
        ELSE COALESCE(pf.name, r.filename, f.name, '')
      END AS path_text,
      s.permission AS permission_text,
      s.created_at AS created_at,
      s.expires_at AS expires_at,
      COALESCE(s.view_count, 0) AS view_count,
      TRIM(
        COALESCE(r.filename, '') || ' ' || COALESCE(f.name, '') || ' ' ||
        CASE WHEN s.show_location = 0 THEN '' ELSE COALESCE(pf.name, '') END || ' ' ||
        COALESCE(u.display_name, '') || ' ' || COALESCE(u.username, '')
      ) AS search_text,
      s.folder_id AS folder_id,
      CASE WHEN s.folder_id IS NOT NULL THEN s.workspace_id ELSE NULL END AS folder_workspace_id
    FROM internal_asset_shares s
    INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
    LEFT JOIN resources r
      ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
    LEFT JOIN resource_folders f
      ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
    LEFT JOIN resource_folders pf
      ON pf.id = COALESCE(r.folder_id, f.parent_id)
     AND pf.workspace_id = s.workspace_id AND pf.deleted_at IS NULL
    INNER JOIN workspace_members wm
      ON wm.workspace_id = s.workspace_id
    INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
    WHERE s.target_user_id = ? AND s.workspace_id <> ?
      AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))
  `,
  binds: [userId, workspaceId],
});

const sectionSource = (
  direction: Direction,
  kind: ShareManagementKind,
  userId: string,
  workspaceId: string,
): SourceSql => {
  if (direction === "outgoing") {
    if (kind === "note") return outgoingNoteSource(workspaceId, userId);
    if (kind === "notebook") return outgoingNotebookSource(workspaceId, userId);
    return outgoingAssetSource(workspaceId, userId);
  }
  if (kind === "note") return incomingNoteSource(userId, workspaceId);
  if (kind === "notebook") return incomingNotebookSource(userId, workspaceId);
  return incomingAssetSource(userId, workspaceId);
};

const buildFilterSql = (
  query: ShareManagementSectionQuery,
  sortBy: ShareManagementSortBy,
  sortDir: ShareManagementSortDirection,
  cursor: SectionCursor | null,
  input: Pick<CandidateQueryInput, "contentId" | "shareIds">,
) => {
  const clauses: string[] = [];
  const binds: BindValue[] = [];
  if (query.method) {
    if (!isMethod(query.method)) {
      throw new AppError("invalid_method", "method must be public or internal.", 400);
    }
    clauses.push("method = ?");
    binds.push(query.method);
  }
  if (query.permission) {
    if (!isPermission(query.permission)) {
      throw new AppError("invalid_permission", "permission must be read or download.", 400);
    }
    clauses.push("permission_text = ?");
    binds.push(query.permission);
  }
  if (query.status) {
    if (!isStatus(query.status)) {
      throw new AppError("invalid_status", "status must be valid or expired.", 400);
    }
    clauses.push("is_expired = ?");
    binds.push(query.status === "expired" ? 1 : 0);
  }
  const sharedFrom = parseDateBoundary(query.sharedFrom, "sharedFrom");
  const sharedTo = parseDateBoundary(query.sharedTo, "sharedTo", true);
  if (sharedFrom && sharedTo && sharedFrom >= sharedTo) {
    throw new AppError("invalid_date_range", "sharedFrom must not be after sharedTo.", 400);
  }
  if (sharedFrom) {
    clauses.push("created_at >= ?");
    binds.push(sharedFrom);
  }
  if (sharedTo) {
    clauses.push("created_at < ?");
    binds.push(sharedTo);
  }
  if (input.contentId) {
    clauses.push("content_id = ?");
    binds.push(input.contentId);
  }
  if (input.shareIds) {
    clauses.push("share_id IN (SELECT value FROM json_each(?))");
    binds.push(JSON.stringify(input.shareIds));
  }
  const search = query.q?.trim().toLocaleLowerCase();
  if (search) {
    clauses.push(`(
      instr(lower(COALESCE(search_text, '')), ?) > 0
      OR (
        folder_id IS NOT NULL
        AND EXISTS (
          WITH RECURSIVE descendants(id, parent_id, workspace_id, name, depth) AS (
            SELECT f.id, f.parent_id, f.workspace_id, f.name, 0
            FROM resource_folders f
            WHERE f.id = folder_id AND f.workspace_id = folder_workspace_id AND f.deleted_at IS NULL
            UNION ALL
            SELECT child.id, child.parent_id, child.workspace_id, child.name, descendants.depth + 1
            FROM resource_folders child
            INNER JOIN descendants
              ON child.parent_id = descendants.id AND child.workspace_id = descendants.workspace_id
            WHERE child.deleted_at IS NULL AND descendants.depth < ${MAX_ASSET_FOLDER_DEPTH}
          )
          SELECT 1
          FROM descendants
          LEFT JOIN resources r
            ON r.folder_id = descendants.id
           AND r.workspace_id = descendants.workspace_id
           AND r.is_deleted = 0
          WHERE instr(lower(COALESCE(r.filename, '')), ?) > 0
             OR (
               descendants.depth > 0
               AND instr(lower(COALESCE(descendants.name, '')), ?) > 0
             )
        )
      )
    )`);
    binds.push(search, search, search);
  }
  const cursorClause = cursor
    ? `(${cursor.sortDir === "asc" ? "sort_value > ?" : "sort_value < ?"}
        OR (sort_value = ? AND record_key ${cursor.sortDir === "asc" ? ">" : "<"} ?))`
    : "";
  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    binds,
    cursorClause,
    cursorBinds: cursor ? [cursor.value, cursor.value, cursor.key] : [],
    sortBy,
    sortDir,
  };
};

export type ShareManagementSectionCandidates = {
  rows: ShareManagementCandidateRow[];
  totalCount: number | null;
  nextCursor: string | null;
  sortBy: ShareManagementSortBy;
  sortDir: ShareManagementSortDirection;
};

export const queryShareManagementSectionCandidates = async (
  db: DatabaseAdapter,
  input: CandidateQueryInput & { now: string },
): Promise<ShareManagementSectionCandidates> => {
  const { sortBy, sortDir } = normalizeSort(input.query);
  const cursor = decodeCursor(input.query.cursor, sortBy, sortDir);
  const source = sectionSource(input.direction, input.kind, input.userId, input.workspaceId);
  const filter = buildFilterSql(input.query, sortBy, sortDir, cursor, input);
  const order = sortDir === "asc" ? "ASC" : "DESC";
  const totalExpression = input.includeTotal ? "COUNT(*) OVER()" : "NULL";
  const sql = `
    WITH candidate_rows AS (
      ${source.sql}
    ),
    normalized_rows AS (
      SELECT candidate_rows.*,
             CASE WHEN expires_at IS NULL OR expires_at > ? THEN 0 ELSE 1 END AS is_expired
      FROM candidate_rows
    ),
    filtered_rows AS (
      SELECT normalized_rows.*, ${SECTION_SORT_EXPRESSIONS[sortBy]} AS sort_value
      FROM normalized_rows
      ${filter.where}
    ),
    counted_rows AS (
      SELECT filtered_rows.*, ${totalExpression} AS total_count
      FROM filtered_rows
    )
    SELECT *
    FROM counted_rows
    ${cursor ? `WHERE ${filter.cursorClause}` : ""}
    ORDER BY sort_value ${order}, record_key ${order}
    LIMIT ?
  `;
  const result = await db.prepare(sql).bind(
    ...source.binds,
    input.now,
    ...filter.binds,
    ...filter.cursorBinds,
    input.limit + 1,
  ).all<ShareManagementCandidateRow>();
  const page = result.results.slice(0, input.limit);
  const last = page.at(-1);
  return {
    rows: page,
    totalCount: input.includeTotal ? Number(result.results[0]?.total_count ?? 0) : null,
    nextCursor: result.results.length > input.limit && last
      ? encodeCursor({
          sortBy,
          sortDir,
          value: last.sort_value,
          key: last.record_key,
        })
      : null,
    sortBy,
    sortDir,
  };
};

export const queryShareManagementCounts = async (
  db: DatabaseAdapter,
  userId: string,
  workspaceId: string,
): Promise<ShareManagementCounts> => {
  const row = await db.prepare(
    `SELECT
      (
        (SELECT COUNT(*) FROM memo_shares ms
         INNER JOIN memos m ON m.id = ms.memo_id AND m.workspace_id = ms.workspace_id
         INNER JOIN memo_contents mc ON mc.memo_id = m.id
         INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
         WHERE ms.workspace_id = ? AND (ms.created_by = ? OR ms.created_by IS NULL)
           AND m.is_deleted = 0 AND n.is_deleted = 0)
        + (SELECT COUNT(DISTINCT s.memo_id) FROM internal_memo_shares s
           INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
           INNER JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id
           INNER JOIN memo_contents mc ON mc.memo_id = m.id
           INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
           WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
             AND m.is_deleted = 0 AND n.is_deleted = 0)
      ) AS outgoing_notes,
      (
        (SELECT COUNT(*) FROM notebook_shares ns
         INNER JOIN notebooks n ON n.id = ns.notebook_id AND n.workspace_id = ns.workspace_id
         WHERE ns.workspace_id = ? AND (ns.created_by = ? OR ns.created_by IS NULL)
           AND n.is_deleted = 0)
        + (SELECT COUNT(DISTINCT s.notebook_id) FROM internal_notebook_shares s
           INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
           INNER JOIN notebooks n ON n.id = s.notebook_id AND n.workspace_id = s.workspace_id
           WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
             AND n.is_deleted = 0)
      ) AS outgoing_notebooks,
      (
        (SELECT COUNT(*) FROM asset_shares s
         LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
         LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
         WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
           AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL)))
        + (SELECT COUNT(DISTINCT COALESCE(s.resource_id, s.folder_id)) FROM internal_asset_shares s
           INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
           LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
           LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
           WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
             AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL)))
      ) AS outgoing_assets,
      (SELECT COUNT(*) FROM internal_memo_shares s
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       INNER JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id
       INNER JOIN memo_contents mc ON mc.memo_id = m.id
       INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       INNER JOIN workspace_members wm ON wm.workspace_id = s.workspace_id
       INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
       WHERE s.target_user_id = ? AND s.workspace_id <> ?
         AND m.is_deleted = 0 AND n.is_deleted = 0) AS incoming_notes,
      (SELECT COUNT(*) FROM internal_notebook_shares s
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       INNER JOIN notebooks n ON n.id = s.notebook_id AND n.workspace_id = s.workspace_id
       INNER JOIN workspace_members wm ON wm.workspace_id = s.workspace_id
       INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
       WHERE s.target_user_id = ? AND s.workspace_id <> ? AND n.is_deleted = 0
         AND NOT EXISTS (
           ${INCOMING_NOTEBOOK_PARENT_CTE}
           SELECT 1 FROM ancestors a
           INNER JOIN internal_notebook_shares ancestor_share
             ON ancestor_share.notebook_id = a.id
            AND ancestor_share.workspace_id = a.workspace_id
            AND ancestor_share.target_user_id = s.target_user_id
         )) AS incoming_notebooks,
      (SELECT COUNT(*) FROM internal_asset_shares s
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
       LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
       INNER JOIN workspace_members wm ON wm.workspace_id = s.workspace_id
       INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
       WHERE s.target_user_id = ? AND s.workspace_id <> ?
         AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))) AS incoming_assets
    `,
  ).bind(
    workspaceId, userId, workspaceId, userId,
    workspaceId, userId, workspaceId, userId,
    workspaceId, userId, workspaceId, userId,
    userId, workspaceId,
    userId, workspaceId,
    userId, workspaceId,
  ).first<{
    outgoing_notes: number;
    outgoing_notebooks: number;
    outgoing_assets: number;
    incoming_notes: number;
    incoming_notebooks: number;
    incoming_assets: number;
  }>();
  return {
    outgoing: {
      notes: Number(row?.outgoing_notes ?? 0),
      notebooks: Number(row?.outgoing_notebooks ?? 0),
      assets: Number(row?.outgoing_assets ?? 0),
    },
    incoming: {
      notes: Number(row?.incoming_notes ?? 0),
      notebooks: Number(row?.incoming_notebooks ?? 0),
      assets: Number(row?.incoming_assets ?? 0),
    },
  };
};
