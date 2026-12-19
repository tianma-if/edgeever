import {
  markdownToDoc,
  publicNoteSharePath,
  type InternalSharePermission,
  type InternalShareUpdateInput,
  type ShareManagementAssetType,
  type ShareManagementBatchCancelResponse,
  type ShareManagementCancelItem,
  type ShareManagementCounts,
  type ShareManagementKind,
  type ShareManagementMethod,
  type ShareManagementOwner,
  type ShareManagementRecord,
  type ShareManagementRecipient,
  type ShareManagementResponse,
  type ShareManagementSearchHit,
  type ShareManagementSection,
  type ShareManagementSectionQuery,
  type SharedContentPreview,
  type ShareViewRecordResponse,
} from "@edgeever/shared";
import type { AppContext, Bindings } from "./api-context";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import { getResourceFolderBreadcrumbs } from "./asset-library-service";
import { createId, isoNow } from "./entity-utils";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";
import {
  getSharedWithMeAssetResourceRow,
  grantAssetInternalShare,
  revokeAssetInternalShare,
} from "./asset-internal-share-service";
import { isInternalShareExpired, resolveRecipientUsers } from "./internal-share-common";
import {
  getSharedWithMeMemoDetail,
  getSharedWithMeResourceRow,
  grantMemoInternalShare,
  grantNotebookInternalShare,
  revokeMemoInternalShare,
  revokeNotebookInternalShare,
} from "./internal-share-service";
import type { ResourceRow } from "./resource-service";
import {
  normalizeShareManagementSectionLimit,
  queryShareManagementCounts,
  queryShareManagementSectionCandidates,
  type ShareManagementCandidateRow,
} from "./share-management-query";
import { readSharePassword } from "./share-password-encryption";

type ShareOwnerRow = {
  owner_id: string | null;
  owner_username: string | null;
  owner_display_name: string | null;
};

type PublicNoteRow = ShareOwnerRow & {
  share_id: string;
  content_id: string;
  title: string | null;
  notebook_id: string;
  notebook_name: string | null;
  created_at: string;
  updated_at: string;
  content_updated_at: string;
  expires_at: string | null;
  token: string;
  slug: string | null;
  password_hash: string | null;
  password_encrypted: string | null;
  view_count: number;
  last_viewed_at: string | null;
  track_views: number;
};

type PublicNotebookRow = ShareOwnerRow & {
  share_id: string;
  content_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  content_updated_at: string;
  expires_at: string | null;
  token: string;
  site_slug: string | null;
  password_hash: string | null;
  password_encrypted: string | null;
  view_count: number;
  last_viewed_at: string | null;
  track_views: number;
  note_count: number;
  child_notebook_count: number;
};

type PublicAssetRow = ShareOwnerRow & {
  share_id: string;
  content_id: string;
  resource_id: string | null;
  folder_id: string | null;
  title: string;
  created_at: string;
  updated_at: string;
  content_updated_at: string;
  expires_at: string | null;
  token: string;
  public_code: string;
  password_hash: string | null;
  password_encrypted: string | null;
  view_count: number;
  last_viewed_at: string | null;
  track_views: number;
  mime_type: string | null;
  filename: string | null;
  byte_size: number | null;
  folder_path_id: string | null;
};

type InternalShareRow = ShareOwnerRow & {
  share_id: string;
  content_id: string;
  title: string;
  notebook_id?: string | null;
  notebook_name?: string | null;
  created_at: string;
  updated_at: string;
  content_updated_at: string;
  permission: InternalSharePermission;
  expires_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  track_views: number;
  show_location: number;
  target_id: string;
  target_username: string;
  target_display_name: string | null;
  note_count?: number | null;
  child_notebook_count?: number | null;
  resource_id?: string | null;
  folder_id?: string | null;
  mime_type?: string | null;
  filename?: string | null;
  byte_size?: number | null;
  folder_path_id?: string | null;
};

type InternalShareGroup = {
  owner: ShareManagementOwner | null;
  shares: InternalShareRow[];
};

type AssetSearchHitRow = {
  root_key: string;
  root_folder_id: string;
  target_type: "resource" | "folder";
  target_id: string;
  parent_folder_id: string | null;
  name: string | null;
  mime_type: string | null;
  byte_size: number | null;
};

const ownerFromRow = (row: ShareOwnerRow): ShareManagementOwner | null => row.owner_id
  ? {
      id: row.owner_id,
      username: row.owner_username ?? "",
      displayName: row.owner_display_name,
    }
  : null;

const MAX_ASSET_FOLDER_DEPTH = 64;
const MAX_ASSET_SEARCH_HITS = 50;
const MAX_ASSET_SEARCH_HITS_TOTAL = 500;
const MAX_BREADCRUMB_BATCH = 80;

const recordStatus = (expiresAt: string | null, now?: string) => isInternalShareExpired(
  expiresAt,
  now ? Date.parse(now) : Date.now(),
) ? "expired" : "valid";

const assetType = (input: {
  folderId?: string | null;
  mimeType?: string | null;
  filename?: string | null;
}): ShareManagementAssetType => {
  if (input.folderId) return "folder";
  const mime = input.mimeType?.toLowerCase() ?? "";
  const name = input.filename?.toLowerCase() ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (mime.startsWith("text/") || /\.(?:md|txt|csv|json|xml|html?)$/.test(name)) return "text";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "file";
};

const loadFolderBreadcrumbs = async (
  db: DatabaseAdapter,
  folderIds: Array<string | null | undefined>,
): Promise<Map<string, Array<{ id: string; name: string }>>> => {
  const ids = [...new Set(folderIds.filter((value): value is string => Boolean(value)))];
  const paths = new Map<string, Array<{ id: string; name: string }>>();
  for (let index = 0; index < ids.length; index += MAX_BREADCRUMB_BATCH) {
    const batch = ids.slice(index, index + MAX_BREADCRUMB_BATCH);
    const batchPaths = await getResourceFolderBreadcrumbs(db, batch);
    for (const [id, path] of batchPaths) paths.set(id, path);
  }
  return paths;
};

const listAssetFolderSearchHits = async (
  db: DatabaseAdapter,
  input: {
    query: string;
    roots: Array<{ key: string; workspaceId: string; folderId: string }>;
  },
): Promise<Map<string, ShareManagementSearchHit[]>> => {
  const query = input.query.trim().toLocaleLowerCase();
  const roots = input.roots.filter((root) => root.folderId);
  if (!query || roots.length === 0) return new Map();
  const result = await db.prepare(
    `WITH RECURSIVE
       roots(root_key, workspace_id, folder_id) AS (
         SELECT json_extract(value, '$.key'),
                json_extract(value, '$.workspaceId'),
                json_extract(value, '$.folderId')
         FROM json_each(?)
       ),
       folder_tree(root_key, workspace_id, root_folder_id, folder_id, depth) AS (
         SELECT roots.root_key, roots.workspace_id, roots.folder_id, roots.folder_id, 0
         FROM roots
         INNER JOIN resource_folders f
           ON f.id = roots.folder_id AND f.workspace_id = roots.workspace_id AND f.deleted_at IS NULL
         UNION ALL
         SELECT tree.root_key, tree.workspace_id, tree.root_folder_id, child.id, tree.depth + 1
         FROM folder_tree tree
         INNER JOIN resource_folders child
           ON child.parent_id = tree.folder_id AND child.workspace_id = tree.workspace_id
         WHERE child.deleted_at IS NULL AND tree.depth < ${MAX_ASSET_FOLDER_DEPTH}
       ),
       matches AS (
         SELECT tree.root_key, tree.root_folder_id, 'resource' AS target_type,
                r.id AS target_id, r.folder_id AS parent_folder_id,
                r.filename AS name, r.mime_type, r.byte_size, r.name_key
         FROM folder_tree tree
         INNER JOIN resources r
           ON r.workspace_id = tree.workspace_id
          AND r.folder_id = tree.folder_id
          AND r.is_deleted = 0
         WHERE instr(lower(COALESCE(r.filename, '')), ?) > 0
         UNION ALL
         SELECT tree.root_key, tree.root_folder_id, 'folder' AS target_type,
                f.id AS target_id, f.parent_id AS parent_folder_id,
                f.name AS name, NULL AS mime_type, NULL AS byte_size, f.name_key
         FROM folder_tree tree
         INNER JOIN resource_folders f
           ON f.id = tree.folder_id
          AND f.workspace_id = tree.workspace_id
         WHERE tree.depth > 0
           AND f.deleted_at IS NULL
           AND instr(lower(COALESCE(f.name, '')), ?) > 0
       ),
       ranked AS (
         SELECT matches.*,
                ROW_NUMBER() OVER (
                  PARTITION BY matches.root_key
                  ORDER BY matches.name_key ASC, matches.target_id ASC
                ) AS hit_rank
         FROM matches
       )
     SELECT root_key, root_folder_id, target_type, target_id, parent_folder_id, name, mime_type, byte_size
     FROM ranked
     WHERE hit_rank <= ${MAX_ASSET_SEARCH_HITS}
     ORDER BY root_key ASC, hit_rank ASC
     LIMIT ${MAX_ASSET_SEARCH_HITS_TOTAL}`,
  ).bind(JSON.stringify(roots), query, query).all<AssetSearchHitRow>();
  const paths = await loadFolderBreadcrumbs(db, result.results.map((row) => row.parent_folder_id));
  const grouped = new Map<string, ShareManagementSearchHit[]>();
  for (const row of result.results) {
    const path = row.parent_folder_id ? paths.get(row.parent_folder_id) ?? [] : [];
    const rootIndex = path.findIndex((item) => item.id === row.root_folder_id);
    const relativeFolders = (rootIndex >= 0 ? path.slice(rootIndex + 1) : path).map((item) => item.name);
    const isFolder = row.target_type === "folder";
    const title = row.name || row.target_id;
    const hits = grouped.get(row.root_key) ?? [];
    if (hits.length >= MAX_ASSET_SEARCH_HITS) continue;
    hits.push({
      id: row.target_id,
      targetType: row.target_type,
      resourceId: isFolder ? null : row.target_id,
      title,
      folderId: row.parent_folder_id,
      relativePath: [...relativeFolders, title].join(" / "),
      folderPath: relativeFolders.join(" / "),
      mimeType: isFolder ? null : row.mime_type,
      byteSize: isFolder ? null : row.byte_size,
      assetType: isFolder ? "folder" : assetType({ mimeType: row.mime_type, filename: row.name }),
    });
    grouped.set(row.root_key, hits);
  }
  return grouped;
};

const dedupeAssetSearchHits = (hits: ShareManagementSearchHit[]): ShareManagementSearchHit[] => {
  const seen = new Set<string>();
  return hits.filter((hit) => {
    const key = `${hit.targetType}:${hit.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const internalRecord = (
  kind: ShareManagementKind,
  rows: InternalShareRow[],
  now = isoNow(),
): ShareManagementRecord | null => {
  const first = rows[0];
  if (!first) return null;
  const nowMs = Date.parse(now);
  const recipients: ShareManagementRecipient[] = rows.map((row) => ({
    id: row.target_id,
    username: row.target_username,
    displayName: row.target_display_name,
    shareId: row.share_id,
    permission: row.permission,
    expiresAt: row.expires_at,
    status: recordStatus(row.expires_at, now),
  }));
  const permission = rows.some((row) => row.permission === "download") ? "download" : "read";
  const status = rows.some((row) => !isInternalShareExpired(row.expires_at, nowMs)) ? "valid" : "expired";
  const expiryDates = rows
    .map((row) => row.expires_at)
    .filter((value): value is string => Boolean(value))
    .sort();
  const activeExpiryDates = rows
    .filter((row) => row.expires_at && !isInternalShareExpired(row.expires_at, nowMs))
    .map((row) => row.expires_at)
    .filter((value): value is string => Boolean(value))
    .sort();
  const expiresAt = rows.some((row) => !row.expires_at)
    ? null
    : activeExpiryDates.at(-1) ?? expiryDates.at(-1) ?? null;
  const trackedRows = rows.filter((row) => row.track_views === 1);
  const viewCount = trackedRows.reduce((sum, row) => sum + (row.view_count ?? 0), 0);
  const lastViewedAt = trackedRows
    .map((row) => row.last_viewed_at)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1) ?? null;
  const trackViews = rows.length > 0 && trackedRows.length === rows.length;
  const showLocation = rows.length > 0 && rows.every((row) => row.show_location !== 0);
  return {
    id: `internal:${kind}:${first.content_id}`,
    kind,
    method: "internal",
    contentId: first.content_id,
    shareId: first.share_id,
    shareIds: rows.map((row) => row.share_id),
    title: first.title,
    notebookId: first.notebook_id ?? null,
    notebookName: first.notebook_name ?? null,
    path: [first.notebook_name, first.title].filter(Boolean).join(" / "),
    metadata: [],
    searchText: [first.title, first.notebook_name, ...rows.map((row) => row.target_display_name ?? row.target_username)]
      .filter(Boolean)
      .join(" "),
    owner: ownerFromRow(first),
    recipients,
    permission,
    createdAt: rows.map((row) => row.created_at).sort()[0] ?? first.created_at,
    updatedAt: rows.map((row) => row.updated_at).sort().at(-1) ?? first.updated_at,
    expiresAt,
    status,
    canPreview: true,
    canCopy: false,
    canDownload: false,
    canTransfer: false,
    canManage: true,
    canDeleteRecord: false,
    inherited: false,
    link: null,
    rawLink: null,
    customCode: null,
    passwordProtected: false,
    password: null,
    viewCount,
    lastViewedAt,
    trackViews,
    showLocation,
    resourceId: first.resource_id ?? null,
    folderId: first.folder_id ?? null,
    assetType: kind === "asset"
      ? assetType({ folderId: first.folder_id, mimeType: first.mime_type, filename: first.filename })
      : null,
    mimeType: first.mime_type ?? null,
    byteSize: first.byte_size ?? null,
    noteCount: first.note_count ?? null,
    childNotebookCount: first.child_notebook_count ?? null,
  };
};

const publicNoteRecord = async (
  row: PublicNoteRow,
  env: Bindings,
  now?: string,
): Promise<ShareManagementRecord> => ({
  id: `public:note:${row.content_id}`,
  kind: "note",
  method: "public",
  contentId: row.content_id,
  shareId: row.share_id,
  shareIds: [row.share_id],
  title: row.title?.trim() || row.content_id,
  notebookId: row.notebook_id,
  notebookName: row.notebook_name,
  path: [row.notebook_name, row.title].filter(Boolean).join(" / "),
  metadata: [],
  searchText: [row.title, row.notebook_name, "public"].filter(Boolean).join(" "),
  owner: ownerFromRow(row),
  recipients: [],
  permission: "read",
  createdAt: row.created_at,
  updatedAt: row.content_updated_at,
  expiresAt: row.expires_at,
  status: recordStatus(row.expires_at, now),
  canPreview: true,
  canCopy: true,
  canDownload: false,
  canTransfer: false,
  canManage: true,
  canDeleteRecord: false,
  inherited: false,
  link: publicNoteSharePath(row.slug ?? row.token),
  rawLink: publicNoteSharePath(row.slug ?? row.token, { markdown: true }),
  customCode: row.slug,
  passwordProtected: Boolean(row.password_hash),
  password: row.password_hash
    ? await readSharePassword(row.password_encrypted, row.token, env, row.password_hash)
    : null,
  viewCount: row.view_count ?? 0,
  lastViewedAt: row.last_viewed_at,
  trackViews: row.track_views === 1,
  showLocation: true,
  resourceId: null,
  folderId: null,
  assetType: null,
  mimeType: null,
  byteSize: null,
  noteCount: null,
  childNotebookCount: null,
});

const publicNotebookRecord = async (
  row: PublicNotebookRow,
  env: Bindings,
  now?: string,
): Promise<ShareManagementRecord> => ({
  id: `public:notebook:${row.content_id}`,
  kind: "notebook",
  method: "public",
  contentId: row.content_id,
  shareId: row.share_id,
  shareIds: [row.share_id],
  title: row.title,
  notebookId: row.content_id,
  notebookName: row.title,
  path: row.title,
  metadata: [],
  searchText: [row.title, "notebook", "public"].join(" "),
  owner: ownerFromRow(row),
  recipients: [],
  permission: "read",
  createdAt: row.created_at,
  updatedAt: row.content_updated_at,
  expiresAt: row.expires_at,
  status: recordStatus(row.expires_at, now),
  canPreview: true,
  canCopy: true,
  canDownload: false,
  canTransfer: false,
  canManage: true,
  canDeleteRecord: false,
  inherited: false,
  link: row.site_slug ? `/s/${encodeURIComponent(row.site_slug)}` : `/share/notebook/${encodeURIComponent(row.token)}`,
  rawLink: null,
  customCode: row.site_slug,
  passwordProtected: Boolean(row.password_hash),
  password: row.password_hash
    ? await readSharePassword(row.password_encrypted, row.token, env, row.password_hash)
    : null,
  viewCount: row.view_count ?? 0,
  lastViewedAt: row.last_viewed_at,
  trackViews: row.track_views === 1,
  showLocation: true,
  resourceId: null,
  folderId: null,
  assetType: null,
  mimeType: null,
  byteSize: null,
  noteCount: row.note_count,
  childNotebookCount: row.child_notebook_count,
});

const publicAssetRecord = async (
  row: PublicAssetRow,
  env: Bindings,
  path: string,
  now?: string,
): Promise<ShareManagementRecord> => ({
  id: `public:asset:${row.content_id}`,
  kind: "asset",
  method: "public",
  contentId: row.content_id,
  shareId: row.share_id,
  shareIds: [row.share_id],
  title: row.title,
  notebookId: null,
  notebookName: null,
  path,
  metadata: [],
  searchText: [row.title, row.filename, "asset", "public"].filter(Boolean).join(" "),
  owner: ownerFromRow(row),
  recipients: [],
  permission: "read",
  createdAt: row.created_at,
  updatedAt: row.content_updated_at,
  expiresAt: row.expires_at,
  status: recordStatus(row.expires_at, now),
  canPreview: true,
  canCopy: true,
  canDownload: false,
  canTransfer: false,
  canManage: true,
  canDeleteRecord: false,
  inherited: false,
  link: `/share/asset/${encodeURIComponent(row.public_code)}`,
  rawLink: row.resource_id ? `/share/asset/${encodeURIComponent(row.public_code)}/raw` : null,
  customCode: row.public_code,
  passwordProtected: Boolean(row.password_hash),
  password: row.password_hash
    ? await readSharePassword(row.password_encrypted, row.token, env, row.password_hash)
    : null,
  viewCount: row.view_count ?? 0,
  lastViewedAt: row.last_viewed_at,
  trackViews: row.track_views === 1,
  showLocation: true,
  resourceId: row.resource_id,
  folderId: row.folder_id,
  assetType: assetType({ folderId: row.folder_id, mimeType: row.mime_type, filename: row.filename }),
  mimeType: row.mime_type,
  byteSize: row.byte_size,
  noteCount: null,
  childNotebookCount: null,
});

const groupInternalRows = (rows: InternalShareRow[]) => {
  const groups = new Map<string, InternalShareGroup>();
  for (const row of rows) {
    const group = groups.get(row.content_id) ?? { owner: ownerFromRow(row), shares: [] };
    group.shares.push(row);
    groups.set(row.content_id, group);
  }
  return Array.from(groups.values());
};

type IncomingNoteHydrationRow = {
  share_id: string;
  content_id: string;
  permission: InternalSharePermission;
  expires_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  track_views: number;
  show_location: number;
  shared_at: string;
  title: string | null;
  notebook_id: string;
  notebook_name: string | null;
  updated_at: string;
  owner_id: string;
  owner_username: string;
  owner_display_name: string | null;
};

type IncomingNotebookHydrationRow = {
  share_id: string;
  content_id: string;
  permission: InternalSharePermission;
  expires_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  track_views: number;
  show_location: number;
  shared_at: string;
  title: string;
  note_count: number;
  child_notebook_count: number;
  owner_id: string;
  owner_username: string;
  owner_display_name: string | null;
};

type IncomingAssetHydrationRow = {
  share_id: string;
  content_id: string;
  resource_id: string | null;
  folder_id: string | null;
  permission: InternalSharePermission;
  expires_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  track_views: number;
  show_location: number;
  shared_at: string;
  title: string;
  mime_type: string | null;
  filename: string | null;
  byte_size: number | null;
  folder_path_id: string | null;
  updated_at: string;
  owner_id: string;
  owner_username: string;
  owner_display_name: string | null;
};

const batchContentIds = (rows: ShareManagementCandidateRow[], method: ShareManagementMethod) =>
  [...new Set(rows.filter((row) => row.method === method).map((row) => row.content_id))];

const hydrateOutgoingRecords = async (
  context: AppContext,
  rows: ShareManagementCandidateRow[],
  kind: ShareManagementKind,
  userId: string,
  workspaceId: string,
  now: string,
): Promise<Map<string, ShareManagementRecord>> => {
  const db = context.env.storage.db;
  const records = new Map<string, ShareManagementRecord>();
  const publicIds = batchContentIds(rows, "public");
  const internalIds = batchContentIds(rows, "internal");

  if (kind === "note") {
    const publicRows = publicIds.length > 0
      ? await db.prepare(
        `SELECT ms.id AS share_id, ms.memo_id AS content_id, m.title, m.notebook_id,
                n.name AS notebook_name, ms.created_at, ms.updated_at,
                m.updated_at AS content_updated_at, ms.expires_at, ms.token, ms.slug,
                ms.password_hash, ms.password_encrypted, ms.view_count, ms.last_viewed_at, ms.track_views,
                u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
         FROM memo_shares ms
         INNER JOIN memos m ON m.id = ms.memo_id AND m.workspace_id = ms.workspace_id
         INNER JOIN memo_contents mc ON mc.memo_id = m.id
         INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
         LEFT JOIN users u ON u.id = ms.created_by
         WHERE ms.workspace_id = ? AND (ms.created_by = ? OR ms.created_by IS NULL)
           AND ms.memo_id IN (SELECT value FROM json_each(?))
           AND m.is_deleted = 0 AND n.is_deleted = 0`,
      ).bind(workspaceId, userId, JSON.stringify(publicIds)).all<PublicNoteRow>()
      : { results: [] };
    for (const row of publicRows.results) {
      const record = await publicNoteRecord(row, context.env, now);
      records.set(record.id, record);
    }

    const internalRows = internalIds.length > 0
      ? await db.prepare(
        `SELECT s.id AS share_id, s.memo_id AS content_id, m.title, m.notebook_id,
                n.name AS notebook_name, s.created_at, s.updated_at,
                m.updated_at AS content_updated_at, s.permission, s.expires_at,
                s.view_count, s.last_viewed_at, s.track_views, s.show_location, tu.id AS target_id,
                tu.username AS target_username, tu.display_name AS target_display_name,
                u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
         FROM internal_memo_shares s
         INNER JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id
         INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
         INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
         LEFT JOIN users u ON u.id = s.created_by
         WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
           AND s.memo_id IN (SELECT value FROM json_each(?))
           AND m.is_deleted = 0 AND n.is_deleted = 0
         ORDER BY s.created_at ASC, s.id ASC`,
      ).bind(workspaceId, userId, JSON.stringify(internalIds)).all<InternalShareRow>()
      : { results: [] };
    for (const group of groupInternalRows(internalRows.results)) {
      const record = internalRecord("note", group.shares, now);
      if (record) records.set(record.id, record);
    }
    return records;
  }

  if (kind === "notebook") {
    const publicRows = publicIds.length > 0
      ? await db.prepare(
        `SELECT ns.id AS share_id, ns.notebook_id AS content_id, n.name AS title,
                ns.created_at, ns.updated_at, n.updated_at AS content_updated_at,
                ns.expires_at, ns.token, ns.site_slug, ns.password_hash, ns.password_encrypted,
                ns.view_count, ns.last_viewed_at, ns.track_views,
                (SELECT COUNT(*) FROM memos m WHERE m.notebook_id = n.id AND m.is_deleted = 0) AS note_count,
                (SELECT COUNT(*) FROM notebooks c WHERE c.parent_id = n.id AND c.is_deleted = 0) AS child_notebook_count,
                u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
         FROM notebook_shares ns
         INNER JOIN notebooks n ON n.id = ns.notebook_id AND n.workspace_id = ns.workspace_id
         LEFT JOIN users u ON u.id = ns.created_by
         WHERE ns.workspace_id = ? AND (ns.created_by = ? OR ns.created_by IS NULL)
           AND ns.notebook_id IN (SELECT value FROM json_each(?)) AND n.is_deleted = 0`,
      ).bind(workspaceId, userId, JSON.stringify(publicIds)).all<PublicNotebookRow>()
      : { results: [] };
    for (const row of publicRows.results) {
      const record = await publicNotebookRecord(row, context.env, now);
      records.set(record.id, record);
    }

    const internalRows = internalIds.length > 0
      ? await db.prepare(
        `SELECT s.id AS share_id, s.notebook_id AS content_id, n.name AS title,
                s.created_at, s.updated_at, n.updated_at AS content_updated_at,
                s.permission, s.expires_at, s.view_count, s.last_viewed_at, s.track_views, s.show_location,
                (SELECT COUNT(*) FROM memos m WHERE m.notebook_id = n.id AND m.is_deleted = 0) AS note_count,
                (SELECT COUNT(*) FROM notebooks c WHERE c.parent_id = n.id AND c.is_deleted = 0) AS child_notebook_count,
                tu.id AS target_id, tu.username AS target_username, tu.display_name AS target_display_name,
                u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
         FROM internal_notebook_shares s
         INNER JOIN notebooks n ON n.id = s.notebook_id AND n.workspace_id = s.workspace_id
         INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
         LEFT JOIN users u ON u.id = s.created_by
         WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
           AND s.notebook_id IN (SELECT value FROM json_each(?)) AND n.is_deleted = 0
         ORDER BY s.created_at ASC, s.id ASC`,
      ).bind(workspaceId, userId, JSON.stringify(internalIds)).all<InternalShareRow>()
      : { results: [] };
    for (const group of groupInternalRows(internalRows.results)) {
      const record = internalRecord("notebook", group.shares, now);
      if (record) records.set(record.id, record);
    }
    return records;
  }

  const publicRows = publicIds.length > 0
    ? await db.prepare(
      `SELECT s.id AS share_id, COALESCE(s.resource_id, s.folder_id) AS content_id,
              r.id AS resource_id, f.id AS folder_id, COALESCE(r.filename, f.name, '') AS title,
              s.created_at, s.updated_at, COALESCE(r.updated_at, f.updated_at, s.updated_at) AS content_updated_at,
              s.expires_at, s.token, s.public_code, s.password_hash, s.password_encrypted,
              s.view_count, s.last_viewed_at, s.track_views, r.mime_type, r.filename, r.byte_size,
              COALESCE(r.folder_id, f.parent_id) AS folder_path_id,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM asset_shares s
       LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
       LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
         AND COALESCE(s.resource_id, s.folder_id) IN (SELECT value FROM json_each(?))
         AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))`,
    ).bind(workspaceId, userId, JSON.stringify(publicIds)).all<PublicAssetRow>()
    : { results: [] };
  const publicPaths = await loadFolderBreadcrumbs(db, publicRows.results.map((row) => row.folder_path_id));
  for (const row of publicRows.results) {
    const path = [...(row.folder_path_id ? publicPaths.get(row.folder_path_id)?.map((item) => item.name) ?? [] : []), row.title]
      .filter(Boolean).join(" / ");
    const record = await publicAssetRecord(row, context.env, path, now);
    records.set(record.id, record);
  }

  const internalRows = internalIds.length > 0
    ? await db.prepare(
      `SELECT s.id AS share_id, COALESCE(s.resource_id, s.folder_id) AS content_id,
              r.id AS resource_id, f.id AS folder_id, COALESCE(r.filename, f.name, '') AS title,
              s.created_at, s.updated_at, COALESCE(r.updated_at, f.updated_at, s.updated_at) AS content_updated_at,
              s.permission, s.expires_at, s.view_count, s.last_viewed_at, s.track_views, s.show_location, r.mime_type, r.filename, r.byte_size,
              COALESCE(r.folder_id, f.parent_id) AS folder_path_id,
              tu.id AS target_id, tu.username AS target_username, tu.display_name AS target_display_name,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM internal_asset_shares s
       LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
       LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
         AND COALESCE(s.resource_id, s.folder_id) IN (SELECT value FROM json_each(?))
         AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))
       ORDER BY s.created_at ASC, s.id ASC`,
    ).bind(workspaceId, userId, JSON.stringify(internalIds)).all<InternalShareRow>()
    : { results: [] };
  const internalPaths = await loadFolderBreadcrumbs(
    db,
    internalRows.results.map((row) => row.folder_path_id),
  );
  for (const group of groupInternalRows(internalRows.results)) {
    const first = group.shares[0];
    const record = internalRecord("asset", group.shares, now);
    if (!record || !first) continue;
    records.set(record.id, {
      ...record,
      path: [...(first.folder_path_id ? internalPaths.get(first.folder_path_id)?.map((item) => item.name) ?? [] : []), first.title]
        .filter(Boolean).join(" / "),
    });
  }
  return records;
};

const hydrateIncomingRecords = async (
  context: AppContext,
  rows: ShareManagementCandidateRow[],
  kind: ShareManagementKind,
  userId: string,
  workspaceId: string,
  now: string,
): Promise<Map<string, ShareManagementRecord>> => {
  const db = context.env.storage.db;
  const records = new Map<string, ShareManagementRecord>();
  const shareIds = [...new Set(rows.map((row) => row.share_id))];
  if (shareIds.length === 0) return records;
  const idsJson = JSON.stringify(shareIds);

  if (kind === "note") {
    const result = await db.prepare(
      `SELECT s.id AS share_id, s.memo_id AS content_id, s.permission, s.expires_at,
              COALESCE(s.view_count, 0) AS view_count, s.last_viewed_at, s.track_views, s.show_location, s.created_at AS shared_at,
              m.title, m.notebook_id, n.name AS notebook_name, m.updated_at,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM internal_memo_shares s
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       INNER JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id
       INNER JOIN memo_contents mc ON mc.memo_id = m.id
       INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       INNER JOIN workspace_members wm ON wm.workspace_id = s.workspace_id
       INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
       WHERE s.id IN (SELECT value FROM json_each(?))
         AND s.target_user_id = ? AND s.workspace_id <> ?
         AND m.is_deleted = 0 AND n.is_deleted = 0`,
    ).bind(idsJson, userId, workspaceId).all<IncomingNoteHydrationRow>();
    for (const row of result.results) {
      const title = row.title?.trim() || row.content_id;
      const showLocation = row.show_location !== 0;
      const notebookName = showLocation ? row.notebook_name : null;
      const path = [notebookName, title].filter(Boolean).join(" / ");
      const expired = recordStatus(row.expires_at, now) === "expired";
      const owner = {
        id: row.owner_id,
        username: row.owner_username,
        displayName: row.owner_display_name,
      };
      records.set(`incoming:note:${row.share_id}:${row.content_id}`, {
        id: `incoming:note:${row.share_id}:${row.content_id}`,
        kind: "note",
        method: "internal",
        contentId: row.content_id,
        shareId: row.share_id,
        shareIds: [row.share_id],
        title,
        notebookId: row.notebook_id,
        notebookName,
        path,
        metadata: [],
        searchText: [title, notebookName, owner.displayName, owner.username].filter(Boolean).join(" "),
        owner,
        recipients: [],
        permission: row.permission,
        createdAt: row.shared_at,
        updatedAt: row.updated_at,
        expiresAt: row.expires_at,
        status: expired ? "expired" : "valid",
        canPreview: !expired,
        canCopy: !expired && row.permission === "download",
        canDownload: !expired && row.permission === "download",
        canTransfer: !expired && row.permission === "download",
        canManage: false,
        canDeleteRecord: true,
        inherited: false,
        link: null,
        rawLink: null,
        customCode: null,
        passwordProtected: false,
        password: null,
        viewCount: Number(row.view_count ?? 0),
        lastViewedAt: row.last_viewed_at,
        trackViews: row.track_views === 1,
        showLocation,
        resourceId: null,
        folderId: null,
        assetType: null,
        mimeType: null,
        byteSize: null,
        noteCount: null,
        childNotebookCount: null,
      });
    }
    return records;
  }

  if (kind === "notebook") {
    const result = await db.prepare(
      `SELECT s.id AS share_id, s.notebook_id AS content_id, s.permission, s.expires_at,
              COALESCE(s.view_count, 0) AS view_count, s.last_viewed_at, s.track_views, s.show_location, s.created_at AS shared_at,
              n.name AS title,
              (SELECT COUNT(*) FROM memos m
               WHERE m.notebook_id = n.id AND m.workspace_id = n.workspace_id AND m.is_deleted = 0) AS note_count,
              (SELECT COUNT(*) FROM notebooks c
               WHERE c.parent_id = n.id AND c.workspace_id = n.workspace_id AND c.is_deleted = 0) AS child_notebook_count,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM internal_notebook_shares s
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       INNER JOIN notebooks n ON n.id = s.notebook_id AND n.workspace_id = s.workspace_id
       INNER JOIN workspace_members wm ON wm.workspace_id = s.workspace_id
       INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
       WHERE s.id IN (SELECT value FROM json_each(?))
         AND s.target_user_id = ? AND s.workspace_id <> ?
         AND n.is_deleted = 0`,
    ).bind(idsJson, userId, workspaceId).all<IncomingNotebookHydrationRow>();
    for (const row of result.results) {
      const expired = recordStatus(row.expires_at, now) === "expired";
      const owner = {
        id: row.owner_id,
        username: row.owner_username,
        displayName: row.owner_display_name,
      };
      const showLocation = row.show_location !== 0;
      records.set(`incoming:notebook:${row.share_id}:${row.content_id}`, {
        id: `incoming:notebook:${row.share_id}:${row.content_id}`,
        kind: "notebook",
        method: "internal",
        contentId: row.content_id,
        shareId: row.share_id,
        shareIds: [row.share_id],
        title: row.title,
        notebookId: row.content_id,
        notebookName: row.title,
        path: row.title,
        metadata: [],
        searchText: [row.title, owner.displayName, owner.username].filter(Boolean).join(" "),
        owner,
        recipients: [],
        permission: row.permission,
        createdAt: row.shared_at,
        updatedAt: row.shared_at,
        expiresAt: row.expires_at,
        status: expired ? "expired" : "valid",
        canPreview: !expired,
        canCopy: !expired && row.permission === "download",
        canDownload: !expired && row.permission === "download",
        canTransfer: !expired && row.permission === "download",
        canManage: false,
        canDeleteRecord: true,
        inherited: false,
        link: null,
        rawLink: null,
        customCode: null,
        passwordProtected: false,
        password: null,
        viewCount: Number(row.view_count ?? 0),
        lastViewedAt: row.last_viewed_at,
        trackViews: row.track_views === 1,
        showLocation,
        resourceId: null,
        folderId: null,
        assetType: null,
        mimeType: null,
        byteSize: null,
        noteCount: row.note_count,
        childNotebookCount: row.child_notebook_count,
      });
    }
    return records;
  }

  const result = await db.prepare(
    `SELECT s.id AS share_id, COALESCE(s.resource_id, s.folder_id) AS content_id,
            s.resource_id, s.folder_id, s.permission, s.expires_at,
            COALESCE(s.view_count, 0) AS view_count, s.last_viewed_at, s.track_views, s.show_location, s.created_at AS shared_at,
            COALESCE(r.filename, f.name, '') AS title, r.mime_type, r.filename, r.byte_size,
            COALESCE(r.updated_at, f.updated_at, s.created_at) AS updated_at,
            COALESCE(r.folder_id, f.parent_id) AS folder_path_id,
            u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
     FROM internal_asset_shares s
     INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
     LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
     LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
     INNER JOIN workspace_members wm ON wm.workspace_id = s.workspace_id
     INNER JOIN users u ON u.id = wm.user_id AND u.is_disabled = 0
     WHERE s.id IN (SELECT value FROM json_each(?))
       AND s.target_user_id = ? AND s.workspace_id <> ?
       AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))`,
  ).bind(idsJson, userId, workspaceId).all<IncomingAssetHydrationRow>();
  const paths = await loadFolderBreadcrumbs(db, result.results.map((row) => row.folder_path_id));
  for (const row of result.results) {
    const expired = recordStatus(row.expires_at, now) === "expired";
    const owner = {
      id: row.owner_id,
      username: row.owner_username,
      displayName: row.owner_display_name,
    };
    const showLocation = row.show_location !== 0;
    const path = showLocation
      ? [
          ...(row.folder_path_id ? paths.get(row.folder_path_id)?.map((item) => item.name) ?? [] : []),
          row.title,
        ].filter(Boolean).join(" / ")
      : row.title;
    records.set(`incoming:asset:${row.share_id}:${row.content_id}`, {
      id: `incoming:asset:${row.share_id}:${row.content_id}`,
      kind: "asset",
      method: "internal",
      contentId: row.content_id,
      shareId: row.share_id,
      shareIds: [row.share_id],
      title: row.title,
      notebookId: null,
      notebookName: null,
      path,
      metadata: [],
      searchText: [row.title, path, owner.displayName, owner.username, row.mime_type].filter(Boolean).join(" "),
      owner,
      recipients: [],
      permission: row.permission,
      createdAt: row.shared_at,
      updatedAt: row.updated_at,
      expiresAt: row.expires_at,
      status: expired ? "expired" : "valid",
      canPreview: !expired,
      canCopy: !expired && row.permission === "download",
      canDownload: !expired && row.permission === "download",
      canTransfer: !expired && row.permission === "download",
      canManage: false,
      canDeleteRecord: true,
      inherited: false,
      link: null,
      rawLink: null,
      customCode: null,
      passwordProtected: false,
      password: null,
      viewCount: Number(row.view_count ?? 0),
      lastViewedAt: row.last_viewed_at,
      trackViews: row.track_views === 1,
      showLocation: row.show_location !== 0,
      resourceId: row.resource_id,
      folderId: row.folder_id,
      assetType: assetType({ folderId: row.folder_id, mimeType: row.mime_type, filename: row.filename }),
      mimeType: row.mime_type,
      byteSize: row.byte_size,
      noteCount: null,
      childNotebookCount: null,
    });
  }
  return records;
};

const hydrateSectionRecords = async (
  context: AppContext,
  userId: string,
  workspaceId: string,
  direction: "outgoing" | "incoming",
  kind: ShareManagementKind,
  rows: ShareManagementCandidateRow[],
  now: string,
  searchQuery?: string,
): Promise<ShareManagementRecord[]> => {
  if (rows.length === 0) return [];
  const byKey = direction === "outgoing"
    ? await hydrateOutgoingRecords(context, rows, kind, userId, workspaceId, now)
    : await hydrateIncomingRecords(context, rows, kind, userId, workspaceId, now);
  const records = rows
    .map((row) => byKey.get(row.record_key))
    .filter((record): record is ShareManagementRecord => Boolean(record));
  if (kind !== "asset" || !searchQuery?.trim()) return records;

  const rowByKey = new Map(rows.map((row) => [row.record_key, row]));
  const roots = records
    .map((record) => {
      const row = rowByKey.get(record.id);
      return row?.folder_id && row.folder_workspace_id
        ? { key: record.id, workspaceId: row.folder_workspace_id, folderId: row.folder_id }
        : null;
    })
    .filter((root): root is { key: string; workspaceId: string; folderId: string } => Boolean(root));
  const hits = await listAssetFolderSearchHits(context.env.storage.db, {
    query: searchQuery,
    roots,
  });
  return records.map((record) => {
    const searchHits = dedupeAssetSearchHits(hits.get(record.id) ?? []);
    return {
      ...record,
      searchHits,
      searchText: [
        record.searchText,
        ...searchHits.map((hit) => `${hit.title} ${hit.relativePath}`),
      ].filter(Boolean).join(" "),
    };
  });
};

export const getShareManagementCounts = async (
  context: AppContext,
  userId: string,
  workspaceId: string,
): Promise<ShareManagementCounts> => queryShareManagementCounts(
  context.env.storage.db,
  userId,
  workspaceId,
);

export const listShareManagementSection = async (
  context: AppContext,
  userId: string,
  workspaceId: string,
  direction: "outgoing" | "incoming",
  kind: ShareManagementKind,
  query: ShareManagementSectionQuery = {},
): Promise<ShareManagementSection> => {
  const limit = normalizeShareManagementSectionLimit(query.limit);
  const includeTotal = !query.cursor?.trim();
  const now = isoNow();
  const candidates = await queryShareManagementSectionCandidates(context.env.storage.db, {
    direction,
    kind,
    userId,
    workspaceId,
    query,
    limit,
    includeTotal,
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
    query.q,
  );
  return {
    records,
    totalCount: includeTotal ? Number(candidates.totalCount ?? 0) : null,
    nextCursor: candidates.nextCursor,
  };
};

const findManagedRecord = async (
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
export const listShareManagement = async (
  context: AppContext,
  userId: string,
  workspaceId: string,
  assetQuery?: string,
): Promise<ShareManagementResponse> => {
  const query: ShareManagementSectionQuery = { q: assetQuery?.trim() || undefined };
  const [
    outgoingNotes,
    outgoingNotebooks,
    outgoingAssets,
    incomingNotes,
    incomingNotebooks,
    incomingAssets,
  ] = await Promise.all([
    listShareManagementSection(context, userId, workspaceId, "outgoing", "note", query),
    listShareManagementSection(context, userId, workspaceId, "outgoing", "notebook", query),
    listShareManagementSection(context, userId, workspaceId, "outgoing", "asset", query),
    listShareManagementSection(context, userId, workspaceId, "incoming", "note", query),
    listShareManagementSection(context, userId, workspaceId, "incoming", "notebook", query),
    listShareManagementSection(context, userId, workspaceId, "incoming", "asset", query),
  ]);
  return {
    outgoing: { notes: outgoingNotes, notebooks: outgoingNotebooks, assets: outgoingAssets },
    incoming: { notes: incomingNotes, notebooks: incomingNotebooks, assets: incomingAssets },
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
