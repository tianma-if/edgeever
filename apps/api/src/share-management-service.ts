import {
  docToText,
  markdownToDoc,
  type InternalSharePermission,
  type InternalShareUpdateInput,
  type ShareManagementAssetType,
  type ShareManagementKind,
  type ShareManagementMethod,
  type ShareManagementOwner,
  type ShareManagementRecord,
  type ShareManagementRecipient,
  type ShareManagementResponse,
  type ShareManagementSearchHit,
  type ShareManagementSection,
  type SharedContentPreview,
} from "@edgeever/shared";
import type { AppContext, Bindings } from "./api-context";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { getResourceFolderBreadcrumbs } from "./asset-library-service";
import type { DatabaseAdapter } from "./storage-contract";
import {
  getSharedWithMeAssetResourceRow,
  grantAssetInternalShare,
  listSharedWithMeAssetFolderItems,
  listSharedWithMeAssets,
  revokeAssetInternalShare,
} from "./asset-internal-share-service";
import { isInternalShareExpired } from "./internal-share-common";
import {
  getSharedWithMeMemoDetail,
  getSharedWithMeResourceRow,
  grantMemoInternalShare,
  grantNotebookInternalShare,
  listSharedWithMeMemos,
  listSharedWithMeNotebooks,
  revokeMemoInternalShare,
  revokeNotebookInternalShare,
} from "./internal-share-service";
import type { ResourceRow } from "./resource-service";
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
  share_id: string;
  root_folder_id: string;
  resource_id: string;
  folder_id: string | null;
  filename: string | null;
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

const recordStatus = (expiresAt: string | null) => isInternalShareExpired(expiresAt) ? "expired" : "valid";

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

const listAssetFolderSearchHits = async (
  db: DatabaseAdapter,
  input: {
    query: string;
    userId: string;
    workspaceId: string;
    direction: "outgoing" | "incoming";
  },
): Promise<Map<string, ShareManagementSearchHit[]>> => {
  const query = input.query.trim();
  if (!query) return new Map();
  const rootQuery = (source: "public" | "internal") => {
    const table = source === "public" ? "asset_shares" : "internal_asset_shares";
    const conditions = ["s.folder_id IS NOT NULL"];
    const binds: string[] = [];
    if (input.direction === "incoming") {
      conditions.push("s.target_user_id = ?", "s.workspace_id <> ?");
      binds.push(input.userId, input.workspaceId);
    } else {
      conditions.push("s.workspace_id = ?", "(s.created_by = ? OR s.created_by IS NULL)");
      binds.push(input.workspaceId, input.userId);
    }
    return {
      sql: `WITH RECURSIVE folder_tree(
               share_id, workspace_id, root_folder_id, folder_id, depth
             ) AS (
               SELECT s.id, s.workspace_id, s.folder_id, s.folder_id, 0
               FROM ${table} s
               WHERE ${conditions.join(" AND ")}
               UNION ALL
               SELECT tree.share_id, tree.workspace_id, tree.root_folder_id, child.id, tree.depth + 1
               FROM folder_tree tree
               INNER JOIN resource_folders child
                 ON child.parent_id = tree.folder_id AND child.workspace_id = tree.workspace_id
               WHERE child.deleted_at IS NULL AND tree.depth < 64
             )
             SELECT tree.share_id, tree.root_folder_id, r.id AS resource_id,
                    r.folder_id, r.filename, r.mime_type, r.byte_size
             FROM folder_tree tree
             INNER JOIN resources r
               ON r.workspace_id = tree.workspace_id AND r.folder_id = tree.folder_id AND r.is_deleted = 0
             WHERE instr(lower(COALESCE(r.filename, '')), lower(?)) > 0
             ORDER BY tree.share_id ASC, r.name_key ASC, r.id ASC
             LIMIT 500`,
      binds: [...binds, query],
    };
  };
  const queries = input.direction === "incoming"
    ? [rootQuery("internal")]
    : [rootQuery("public"), rootQuery("internal")];
  const results = await Promise.all(queries.map((entry) => db.prepare(entry.sql).bind(...entry.binds).all<AssetSearchHitRow>()));
  const rows = results.flatMap((result) => result.results);
  const paths = await getResourceFolderBreadcrumbs(
    db,
    rows.flatMap((row) => row.folder_id ? [row.folder_id] : []),
  );
  const grouped = new Map<string, ShareManagementSearchHit[]>();
  for (const row of rows) {
    const path = row.folder_id ? paths.get(row.folder_id) ?? [] : [];
    const rootIndex = path.findIndex((item) => item.id === row.root_folder_id);
    const relativeFolders = (rootIndex >= 0 ? path.slice(rootIndex + 1) : path).map((item) => item.name);
    const title = row.filename || row.resource_id;
    const hits = grouped.get(row.share_id) ?? [];
    if (hits.length >= 50) continue;
    hits.push({
      id: row.resource_id,
      resourceId: row.resource_id,
      title,
      folderId: row.folder_id,
      relativePath: [...relativeFolders, title].join(" / "),
      folderPath: relativeFolders.join(" / "),
      mimeType: row.mime_type,
      byteSize: row.byte_size,
      assetType: assetType({ mimeType: row.mime_type, filename: row.filename }),
    });
    grouped.set(row.share_id, hits);
  }
  return grouped;
};

const dedupeAssetSearchHits = (hits: ShareManagementSearchHit[]): ShareManagementSearchHit[] => {
  const seen = new Set<string>();
  return hits.filter((hit) => {
    if (seen.has(hit.resourceId)) return false;
    seen.add(hit.resourceId);
    return true;
  });
};

const emptySection = (): ShareManagementSection => ({ records: [], totalCount: 0, nextCursor: null });

const internalRecord = (
  kind: ShareManagementKind,
  rows: InternalShareRow[],
): ShareManagementRecord | null => {
  const first = rows[0];
  if (!first) return null;
  const expiresAt = first.expires_at;
  const recipients: ShareManagementRecipient[] = rows.map((row) => ({
    id: row.target_id,
    username: row.target_username,
    displayName: row.target_display_name,
    shareId: row.share_id,
    permission: row.permission,
    expiresAt: row.expires_at,
    status: recordStatus(row.expires_at),
  }));
  const permission = rows.some((row) => row.permission === "download") ? "download" : "read";
  const status = recordStatus(expiresAt);
  const viewCount = rows.reduce((sum, row) => sum + (row.view_count ?? 0), 0);
  const lastViewedAt = rows
    .map((row) => row.last_viewed_at)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1) ?? null;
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
  status: recordStatus(row.expires_at),
  canPreview: true,
  canCopy: true,
  canDownload: false,
  canTransfer: false,
  canManage: true,
  canDeleteRecord: false,
  inherited: false,
  link: `/share/${encodeURIComponent(row.slug ?? row.token)}`,
  rawLink: `/share/${encodeURIComponent(row.slug ?? row.token)}.md`,
  customCode: row.slug,
  passwordProtected: Boolean(row.password_hash),
  password: row.password_hash
    ? await readSharePassword(row.password_encrypted, row.token, env, row.password_hash)
    : null,
  viewCount: row.view_count ?? 0,
  lastViewedAt: row.last_viewed_at,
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
  status: recordStatus(row.expires_at),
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
  status: recordStatus(row.expires_at),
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

const listOutgoingRecords = async (
  db: DatabaseAdapter,
  workspaceId: string,
  userId: string,
  env: Bindings,
  assetQuery?: string,
): Promise<ShareManagementResponse["outgoing"]> => {
  const [publicNotes, internalNotes, publicNotebooks, internalNotebooks, publicAssets, internalAssets] = await Promise.all([
    db.prepare(
      `SELECT ms.id AS share_id, ms.memo_id AS content_id, m.title, m.notebook_id,
              n.name AS notebook_name, ms.created_at, ms.updated_at,
              m.updated_at AS content_updated_at, ms.expires_at, ms.token, ms.slug,
              ms.password_hash, ms.password_encrypted, ms.view_count, ms.last_viewed_at,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM memo_shares ms
       INNER JOIN memos m ON m.id = ms.memo_id AND m.workspace_id = ms.workspace_id
       INNER JOIN memo_contents mc ON mc.memo_id = m.id
       INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       LEFT JOIN users u ON u.id = ms.created_by
       WHERE ms.workspace_id = ? AND (ms.created_by = ? OR ms.created_by IS NULL)
         AND m.is_deleted = 0 AND n.is_deleted = 0
       ORDER BY ms.updated_at DESC, ms.id DESC`,
    ).bind(workspaceId, userId).all<PublicNoteRow>(),
    db.prepare(
      `SELECT s.id AS share_id, s.memo_id AS content_id, m.title, m.notebook_id,
              n.name AS notebook_name, s.created_at, s.updated_at,
              m.updated_at AS content_updated_at, s.permission, s.expires_at,
              s.view_count, s.last_viewed_at, tu.id AS target_id,
              tu.username AS target_username, tu.display_name AS target_display_name,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM internal_memo_shares s
       INNER JOIN memos m ON m.id = s.memo_id AND m.workspace_id = s.workspace_id
       INNER JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
         AND m.is_deleted = 0 AND n.is_deleted = 0
       ORDER BY s.updated_at DESC, s.id DESC`,
    ).bind(workspaceId, userId).all<InternalShareRow>(),
    db.prepare(
      `SELECT ns.id AS share_id, ns.notebook_id AS content_id, n.name AS title,
              ns.created_at, ns.updated_at, n.updated_at AS content_updated_at,
              ns.expires_at, ns.token, ns.site_slug, ns.password_hash, ns.password_encrypted,
              ns.view_count, ns.last_viewed_at,
              (SELECT COUNT(*) FROM memos m WHERE m.notebook_id = n.id AND m.is_deleted = 0) AS note_count,
              (SELECT COUNT(*) FROM notebooks c WHERE c.parent_id = n.id AND c.is_deleted = 0) AS child_notebook_count,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM notebook_shares ns
       INNER JOIN notebooks n ON n.id = ns.notebook_id AND n.workspace_id = ns.workspace_id
       LEFT JOIN users u ON u.id = ns.created_by
       WHERE ns.workspace_id = ? AND (ns.created_by = ? OR ns.created_by IS NULL) AND n.is_deleted = 0
       ORDER BY ns.updated_at DESC, ns.id DESC`,
    ).bind(workspaceId, userId).all<PublicNotebookRow>(),
    db.prepare(
      `SELECT s.id AS share_id, s.notebook_id AS content_id, n.name AS title,
              s.created_at, s.updated_at, n.updated_at AS content_updated_at,
              s.permission, s.expires_at, s.view_count, s.last_viewed_at,
              (SELECT COUNT(*) FROM memos m WHERE m.notebook_id = n.id AND m.is_deleted = 0) AS note_count,
              (SELECT COUNT(*) FROM notebooks c WHERE c.parent_id = n.id AND c.is_deleted = 0) AS child_notebook_count,
              tu.id AS target_id, tu.username AS target_username, tu.display_name AS target_display_name,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM internal_notebook_shares s
       INNER JOIN notebooks n ON n.id = s.notebook_id AND n.workspace_id = s.workspace_id
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL) AND n.is_deleted = 0
       ORDER BY s.updated_at DESC, s.id DESC`,
    ).bind(workspaceId, userId).all<InternalShareRow>(),
    db.prepare(
      `SELECT s.id AS share_id, COALESCE(s.resource_id, s.folder_id) AS content_id,
              r.id AS resource_id, f.id AS folder_id, COALESCE(r.filename, f.name, '') AS title,
              s.created_at, s.updated_at, COALESCE(r.updated_at, f.updated_at, s.updated_at) AS content_updated_at,
              s.expires_at, s.token, s.public_code, s.password_hash, s.password_encrypted,
              s.view_count, s.last_viewed_at, r.mime_type, r.filename, r.byte_size,
              COALESCE(r.folder_id, f.parent_id) AS folder_path_id,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM asset_shares s
       LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
       LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
         AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))
       ORDER BY s.updated_at DESC, s.id DESC`,
    ).bind(workspaceId, userId).all<PublicAssetRow>(),
    db.prepare(
      `SELECT s.id AS share_id, COALESCE(s.resource_id, s.folder_id) AS content_id,
              r.id AS resource_id, f.id AS folder_id, COALESCE(r.filename, f.name, '') AS title,
              s.created_at, s.updated_at, COALESCE(r.updated_at, f.updated_at, s.updated_at) AS content_updated_at,
              s.permission, s.expires_at, s.view_count, s.last_viewed_at, r.mime_type, r.filename, r.byte_size,
              COALESCE(r.folder_id, f.parent_id) AS folder_path_id,
              tu.id AS target_id, tu.username AS target_username, tu.display_name AS target_display_name,
              u.id AS owner_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM internal_asset_shares s
       LEFT JOIN resources r ON r.id = s.resource_id AND r.workspace_id = s.workspace_id AND r.is_deleted = 0
       LEFT JOIN resource_folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id AND f.deleted_at IS NULL
       INNER JOIN users tu ON tu.id = s.target_user_id AND tu.is_disabled = 0
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.workspace_id = ? AND (s.created_by = ? OR s.created_by IS NULL)
         AND ((s.resource_id IS NOT NULL AND r.id IS NOT NULL) OR (s.folder_id IS NOT NULL AND f.id IS NOT NULL))
       ORDER BY s.updated_at DESC, s.id DESC`,
    ).bind(workspaceId, userId).all<InternalShareRow>(),
  ]);

  const folderIds = [
    ...publicAssets.results.map((row) => row.folder_path_id),
    ...internalAssets.results.map((row) => row.folder_path_id),
  ].filter((value): value is string => Boolean(value));
  const paths = await getResourceFolderBreadcrumbs(db, folderIds);
  const pathFor = (folderId: string | null | undefined, fallback: string) => {
    const segments = folderId ? paths.get(folderId)?.map((item) => item.name) ?? [] : [];
    return [...segments, fallback].filter(Boolean).join(" / ");
  };
  const assetHits = assetQuery?.trim()
    ? await listAssetFolderSearchHits(db, {
        query: assetQuery,
        userId,
        workspaceId,
        direction: "outgoing",
      })
    : new Map<string, ShareManagementSearchHit[]>();

  const notes = await Promise.all(publicNotes.results.map((row) => publicNoteRecord(row, env)));
  notes.push(...groupInternalRows(internalNotes.results)
    .map((group) => internalRecord("note", group.shares))
    .filter((record): record is ShareManagementRecord => Boolean(record)));
  const notebooks = await Promise.all(publicNotebooks.results.map((row) => publicNotebookRecord(row, env)));
  notebooks.push(...groupInternalRows(internalNotebooks.results)
    .map((group) => internalRecord("notebook", group.shares))
    .filter((record): record is ShareManagementRecord => Boolean(record)));
  const assets = await Promise.all(publicAssets.results.map(async (row) => {
    const record = await publicAssetRecord(row, env, pathFor(row.folder_path_id, row.title));
    const searchHits = dedupeAssetSearchHits(assetHits.get(row.share_id) ?? []);
    return {
      ...record,
      searchHits,
      searchText: [record.searchText, ...searchHits.map((hit) => `${hit.title} ${hit.relativePath}`)]
        .filter(Boolean)
        .join(" "),
    };
  }));
  for (const group of groupInternalRows(internalAssets.results)) {
    const first = group.shares[0];
    const record = internalRecord("asset", group.shares);
    if (record) {
      const searchHits = dedupeAssetSearchHits(
        record.shareIds.flatMap((shareId) => assetHits.get(shareId) ?? []),
      );
      assets.push({
        ...record,
        path: pathFor(first.folder_path_id, first.title),
        searchHits,
        searchText: [record.searchText, ...searchHits.map((hit) => `${hit.title} ${hit.relativePath}`)]
          .filter(Boolean)
          .join(" "),
      });
    }
  }
  const normalizedAssetQuery = assetQuery?.trim().toLocaleLowerCase();
  const filteredAssets = normalizedAssetQuery
    ? assets.filter((record) => record.searchText.toLocaleLowerCase().includes(normalizedAssetQuery))
    : assets;
  return {
    notes: { records: notes, totalCount: notes.length, nextCursor: null },
    notebooks: { records: notebooks, totalCount: notebooks.length, nextCursor: null },
    assets: { records: filteredAssets, totalCount: assets.length, nextCursor: null },
  };
};

const listIncomingRecords = async (
  db: DatabaseAdapter,
  workspaceId: string,
  userId: string,
  assetQuery?: string,
): Promise<ShareManagementResponse["incoming"]> => {
  const [memosResult, notebooks, assetsResult] = await Promise.all([
    listSharedWithMeMemos(db, {
      userId,
      viewerWorkspaceId: workspaceId,
      limit: 100,
      directOnly: true,
    }),
    listSharedWithMeNotebooks(db, userId, workspaceId),
    listSharedWithMeAssets(db, userId, workspaceId, { limit: 100 }),
  ]);
  const assetHits = assetQuery?.trim()
    ? await listAssetFolderSearchHits(db, {
        query: assetQuery,
        userId,
        workspaceId,
        direction: "incoming",
      })
    : new Map<string, ShareManagementSearchHit[]>();
  const memos: ShareManagementRecord[] = memosResult.memos.map((memo) => ({
    id: `incoming:note:${memo.shareId}:${memo.id}`,
    kind: "note",
    method: "internal",
    contentId: memo.id,
    shareId: memo.shareId,
    shareIds: [memo.shareId],
    title: memo.title?.trim() || memo.id,
    notebookId: memo.notebookId,
    notebookName: memo.notebookName,
    path: [memo.notebookName, memo.title].filter(Boolean).join(" / "),
    metadata: [],
    searchText: [memo.title, memo.notebookName, memo.owner.displayName, memo.owner.username].filter(Boolean).join(" "),
    owner: memo.owner,
    recipients: [],
    permission: memo.permission,
    createdAt: memo.sharedAt,
    updatedAt: memo.updatedAt,
    expiresAt: memo.expiresAt,
    status: memo.expired ? "expired" : "valid",
    canPreview: memo.canPreview,
    canCopy: memo.canPreview,
    canDownload: memo.canDownload,
    canTransfer: memo.canTransfer,
    canManage: false,
    canDeleteRecord: memo.shareSource === "memo",
    inherited: memo.shareSource === "notebook",
    link: null,
    rawLink: null,
    customCode: null,
    passwordProtected: false,
    password: null,
    viewCount: 0,
    lastViewedAt: null,
    resourceId: null,
    folderId: null,
    assetType: null,
    mimeType: null,
    byteSize: null,
    noteCount: null,
    childNotebookCount: null,
  }));
  const rootNotebooks = notebooks.filter((notebook) => notebook.id === notebook.rootSharedNotebookId);
  const rootNotebookIds = rootNotebooks.map((notebook) => notebook.id);
  const notebookCountRows = rootNotebookIds.length > 0
    ? await db.prepare(
      `SELECT n.id,
              (SELECT COUNT(*) FROM memos m
               WHERE m.notebook_id = n.id AND m.workspace_id = n.workspace_id AND m.is_deleted = 0) AS note_count,
              (SELECT COUNT(*) FROM notebooks c
               WHERE c.parent_id = n.id AND c.workspace_id = n.workspace_id AND c.is_deleted = 0) AS child_notebook_count
       FROM notebooks n
       WHERE n.id IN (SELECT value FROM json_each(?))`,
    ).bind(JSON.stringify(rootNotebookIds)).all<{
      id: string;
      note_count: number;
      child_notebook_count: number;
    }>()
    : { results: [] };
  const notebookCounts = new Map(
    notebookCountRows.results.map((row) => [
      row.id,
      { noteCount: row.note_count, childNotebookCount: row.child_notebook_count },
    ]),
  );
  const notebookRecords: ShareManagementRecord[] = rootNotebooks.map((notebook) => ({
    id: `incoming:notebook:${notebook.shareId}:${notebook.id}`,
    kind: "notebook",
    method: "internal",
    contentId: notebook.id,
    shareId: notebook.shareId,
    shareIds: [notebook.shareId],
    title: notebook.name,
    notebookId: notebook.id,
    notebookName: notebook.name,
    path: notebook.name,
    metadata: [],
    searchText: [notebook.name, notebook.owner.displayName, notebook.owner.username].filter(Boolean).join(" "),
    owner: notebook.owner,
    recipients: [],
    permission: notebook.permission,
    createdAt: notebook.sharedAt,
    updatedAt: notebook.sharedAt,
    expiresAt: notebook.expiresAt,
    status: notebook.expired ? "expired" : "valid",
    canPreview: notebook.canDownload || notebook.permission === "read",
    canCopy: !notebook.expired,
    canDownload: notebook.canDownload,
    canTransfer: notebook.canTransfer,
    canManage: false,
    canDeleteRecord: true,
    inherited: false,
    link: null,
    rawLink: null,
    customCode: null,
    passwordProtected: false,
    password: null,
    viewCount: 0,
    lastViewedAt: null,
    resourceId: null,
    folderId: null,
    assetType: null,
    mimeType: null,
    byteSize: null,
    noteCount: notebookCounts.get(notebook.id)?.noteCount ?? 0,
    childNotebookCount: notebookCounts.get(notebook.id)?.childNotebookCount ?? 0,
  }));
  const assetRecords: ShareManagementRecord[] = assetsResult.assets.map((asset) => {
    const searchHits = assetHits.get(asset.shareId) ?? [];
    const pathItems = asset.folderId ? asset.path.slice(0, -1) : asset.path;
    return {
      id: `incoming:asset:${asset.shareId}:${asset.id}`,
      kind: "asset",
      method: "internal",
      contentId: asset.folderId ?? asset.resourceId ?? asset.id,
      shareId: asset.shareId,
      shareIds: [asset.shareId],
      title: asset.name,
      notebookId: null,
      notebookName: null,
      path: pathItems.map((item) => item.name).concat(asset.name).join(" / "),
      metadata: [],
      searchText: [
        asset.name,
        asset.owner.displayName,
        asset.owner.username,
        asset.resource?.mimeType,
        ...searchHits.map((hit) => `${hit.title} ${hit.relativePath}`),
      ].filter(Boolean).join(" "),
      owner: asset.owner,
      recipients: [],
      permission: asset.permission,
      createdAt: asset.sharedAt,
      updatedAt: asset.resource?.updatedAt ?? asset.folder?.updatedAt ?? asset.sharedAt,
      expiresAt: asset.expiresAt,
      status: asset.expired ? "expired" : "valid",
      canPreview: asset.canPreview,
      canCopy: asset.canPreview,
      canDownload: asset.canDownload,
      canTransfer: asset.canTransfer,
      canManage: false,
      canDeleteRecord: true,
      inherited: false,
      link: null,
      rawLink: null,
      customCode: null,
      passwordProtected: false,
      password: null,
      viewCount: 0,
      lastViewedAt: null,
      resourceId: asset.resourceId,
      folderId: asset.folderId,
      assetType: assetType({
        folderId: asset.folderId,
        mimeType: asset.resource?.mimeType,
        filename: asset.resource?.filename,
      }),
      mimeType: asset.resource?.mimeType ?? null,
      byteSize: asset.resource?.byteSize ?? null,
      noteCount: null,
      childNotebookCount: null,
      searchHits,
    };
  });
  const normalizedAssetQuery = assetQuery?.trim().toLocaleLowerCase();
  const filteredAssetRecords = normalizedAssetQuery
    ? assetRecords.filter((record) => record.searchText.toLocaleLowerCase().includes(normalizedAssetQuery))
    : assetRecords;
  return {
    notes: { records: memos, totalCount: memos.length, nextCursor: memosResult.nextCursor },
    notebooks: { records: notebookRecords, totalCount: notebookRecords.length, nextCursor: null },
    assets: { records: filteredAssetRecords, totalCount: assetRecords.length, nextCursor: assetsResult.nextCursor },
  };
};

export const listShareManagement = async (
  context: AppContext,
  userId: string,
  workspaceId: string,
  assetQuery?: string,
): Promise<ShareManagementResponse> => {
  const db = context.env.storage.db;
  const [outgoing, incoming] = await Promise.all([
    listOutgoingRecords(db, workspaceId, userId, context.env, assetQuery),
    listIncomingRecords(db, workspaceId, userId, assetQuery),
  ]);
  return { outgoing, incoming };
};

const findManagedRecord = async (
  context: AppContext,
  direction: "outgoing" | "incoming",
  kind: ShareManagementKind,
  contentId: string,
  userId: string,
  workspaceId: string,
) => {
  const response = await listShareManagement(context, userId, workspaceId);
  const section = response[direction][kind === "note" ? "notes" : kind === "notebook" ? "notebooks" : "assets"];
  return section.records.find((record) => record.contentId === contentId) ?? null;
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
  );
  if (!record) throw new AppError("not_found", "Shared content not found", 404);
  if (record.status === "expired") throw new AppError("share_expired", "This share has expired", 410);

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
        notebookName: row.notebook_name,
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
  },
): Promise<ResourceRow> => {
  const record = await findManagedRecord(
    context,
    input.direction,
    input.kind,
    input.contentId,
    input.userId,
    input.workspaceId,
  );
  if (!record) throw new AppError("not_found", "Shared content not found", 404);
  if (record.status === "expired") throw new AppError("share_expired", "This share has expired", 410);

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
  if (input.kind === "asset") {
    const target = await db.prepare(
      `SELECT target_user_id, created_by, resource_id, folder_id
       FROM internal_asset_shares
       WHERE (resource_id = ? OR folder_id = ?) AND workspace_id = ?`,
    ).bind(input.contentId, input.contentId, input.workspaceId)
      .all<{ target_user_id: string; created_by: string | null; resource_id: string | null; folder_id: string | null }>();
    if (rowsEmpty(target.results)) throw new AppError("not_found", "Internal share not found", 404);
    if (target.results.some((row) => row.created_by && row.created_by !== input.userId)) {
      throw new AppError("forbidden", "You can only manage shares you created", 403);
    }
    const existingTargets = new Set(target.results.map((row) => row.target_user_id));
    const nextTargets = new Set(input.update.recipientIds);
    const first = target.results[0];
    const shareKind = first.resource_id ? "resource" : "folder";
    for (const targetUserId of existingTargets) {
      if (nextTargets.has(targetUserId)) continue;
      await revokeAssetInternalShare(
        db,
        input.workspaceId,
        shareKind,
        input.contentId,
        targetUserId,
        input.actor,
      );
    }
    for (const targetUserId of nextTargets) {
      await grantAssetInternalShare(
        db,
        input.workspaceId,
        input.userId,
        shareKind,
        input.contentId,
        { userId: targetUserId, permission: input.update.permission, expiresAt: input.update.expiresAt },
        input.actor,
      );
    }
  } else {
    const { table, contentColumn } = internalShareTable(input.kind);
    const existing = await db.prepare(
      `SELECT target_user_id, created_by FROM ${table} WHERE ${contentColumn} = ? AND workspace_id = ?`,
    ).bind(input.contentId, input.workspaceId)
      .all<{ target_user_id: string; created_by: string | null }>();
    if (rowsEmpty(existing.results)) throw new AppError("not_found", "Internal share not found", 404);
    if (existing.results.some((row) => row.created_by && row.created_by !== input.userId)) {
      throw new AppError("forbidden", "You can only manage shares you created", 403);
    }
    const existingTargets = new Set(existing.results.map((row) => row.target_user_id));
    const nextTargets = new Set(input.update.recipientIds);
    for (const targetUserId of existingTargets) {
      if (nextTargets.has(targetUserId)) continue;
      if (input.kind === "note") {
        await revokeMemoInternalShare(db, input.workspaceId, input.contentId, targetUserId, input.actor);
      } else {
        await revokeNotebookInternalShare(db, input.workspaceId, input.contentId, targetUserId, input.actor);
      }
    }
    for (const targetUserId of nextTargets) {
      const payload = {
        userId: targetUserId,
        permission: input.update.permission,
        expiresAt: input.update.expiresAt,
      };
      if (input.kind === "note") {
        await grantMemoInternalShare(db, input.workspaceId, input.userId, input.contentId, payload, input.actor);
      } else {
        await grantNotebookInternalShare(db, input.workspaceId, input.userId, input.contentId, payload, input.actor);
      }
    }
  }
  const response = await listShareManagement(context, input.userId, input.workspaceId);
  const section = response.outgoing[input.kind === "note" ? "notes" : input.kind === "notebook" ? "notebooks" : "assets"];
  return section.records.find((record) => record.contentId === input.contentId && record.method === "internal") ?? null;
};

const rowsEmpty = <T>(rows: T[]) => rows.length === 0;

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
  const db = context.env.storage.db;
  if (input.method === "public") {
    if (input.kind === "asset") {
      const share = await db.prepare(
        `SELECT created_by FROM asset_shares
         WHERE workspace_id = ? AND (resource_id = ? OR folder_id = ?)`,
      ).bind(input.workspaceId, input.contentId, input.contentId)
        .first<{ created_by: string | null }>();
      if (!share) return false;
      if (share.created_by && share.created_by !== input.userId) {
        throw new AppError("forbidden", "You can only cancel shares you created", 403);
      }
      const deleted = await db.prepare(
        `DELETE FROM asset_shares
         WHERE workspace_id = ? AND (resource_id = ? OR folder_id = ?)
           AND (created_by = ? OR created_by IS NULL)`,
      ).bind(input.workspaceId, input.contentId, input.contentId, input.userId).run();
      return Number(deleted.meta?.changes ?? 0) > 0;
    }
    const target = input.kind === "note"
      ? { table: "memo_shares", contentColumn: "memo_id" }
      : { table: "notebook_shares", contentColumn: "notebook_id" };
    const share = await db.prepare(
      `SELECT created_by FROM ${target.table}
       WHERE workspace_id = ? AND ${target.contentColumn} = ?`,
    ).bind(input.workspaceId, input.contentId).first<{ created_by: string | null }>();
    if (!share) return false;
    if (share.created_by && share.created_by !== input.userId) {
      throw new AppError("forbidden", "You can only cancel shares you created", 403);
    }
    const deleted = await db.prepare(
      `DELETE FROM ${target.table}
       WHERE workspace_id = ? AND ${target.contentColumn} = ?
         AND (created_by = ? OR created_by IS NULL)`,
    ).bind(input.workspaceId, input.contentId, input.userId).run();
    return Number(deleted.meta?.changes ?? 0) > 0;
  }

  if (input.kind === "asset") {
    const rows = await db.prepare(
      `SELECT target_user_id, created_by, resource_id, folder_id
       FROM internal_asset_shares
       WHERE workspace_id = ? AND (resource_id = ? OR folder_id = ?)`,
    ).bind(input.workspaceId, input.contentId, input.contentId)
      .all<{ target_user_id: string; created_by: string | null; resource_id: string | null; folder_id: string | null }>();
    if (rowsEmpty(rows.results)) return false;
    if (rows.results.some((row) => row.created_by && row.created_by !== input.userId)) {
      throw new AppError("forbidden", "You can only cancel shares you created", 403);
    }
    const targetIds = new Set(rows.results.map((row) => row.target_user_id));
    const shareKind = rows.results[0]?.resource_id ? "resource" : "folder";
    for (const targetUserId of targetIds) {
      await revokeAssetInternalShare(
        db,
        input.workspaceId,
        shareKind,
        input.contentId,
        targetUserId,
        input.actor,
      );
    }
    return targetIds.size > 0;
  }

  const { table, contentColumn } = internalShareTable(input.kind);
  const rows = await db.prepare(
    `SELECT target_user_id, created_by FROM ${table}
     WHERE workspace_id = ? AND ${contentColumn} = ?`,
  ).bind(input.workspaceId, input.contentId)
    .all<{ target_user_id: string; created_by: string | null }>();
  if (rowsEmpty(rows.results)) return false;
  if (rows.results.some((row) => row.created_by && row.created_by !== input.userId)) {
    throw new AppError("forbidden", "You can only cancel shares you created", 403);
  }
  for (const row of rows.results) {
    if (input.kind === "note") {
      await revokeMemoInternalShare(db, input.workspaceId, input.contentId, row.target_user_id, input.actor);
    } else {
      await revokeNotebookInternalShare(db, input.workspaceId, input.contentId, row.target_user_id, input.actor);
    }
  }
  return rows.results.length > 0;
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
