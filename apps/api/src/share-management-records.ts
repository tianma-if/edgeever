import {
  publicNoteRawSharePath,
  publicNoteSharePath,
  type InternalSharePermission,
  type ShareManagementAssetType,
  type ShareManagementKind,
  type ShareManagementOwner,
  type ShareManagementRecord,
  type ShareManagementRecipient,
  type ShareManagementSearchHit,
} from "@edgeever/shared";
import type { Bindings } from "./api-context";
import { getResourceFolderBreadcrumbs } from "./asset-library-service";
import { isoNow } from "./entity-utils";
import { isInternalShareExpired } from "./internal-share-common";
import { readSharePassword } from "./share-password-encryption";
import type { DatabaseAdapter } from "./storage-contract";

export type ShareOwnerRow = {
  owner_id: string | null;
  owner_username: string | null;
  owner_display_name: string | null;
};

export type PublicNoteRow = ShareOwnerRow & {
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

export type PublicNotebookRow = ShareOwnerRow & {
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

export type PublicAssetRow = ShareOwnerRow & {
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

export type InternalShareRow = ShareOwnerRow & {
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

export type InternalShareGroup = {
  owner: ShareManagementOwner | null;
  shares: InternalShareRow[];
};

const ownerFromRow = (row: ShareOwnerRow): ShareManagementOwner | null => row.owner_id
  ? {
      id: row.owner_id,
      username: row.owner_username ?? "",
      displayName: row.owner_display_name,
    }
  : null;

const MAX_BREADCRUMB_BATCH = 80;

export const recordStatus = (expiresAt: string | null, now?: string) => isInternalShareExpired(
  expiresAt,
  now ? Date.parse(now) : Date.now(),
) ? "expired" : "valid";

export const assetType = (input: {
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

export const loadFolderBreadcrumbs = async (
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

export const dedupeAssetSearchHits = (hits: ShareManagementSearchHit[]): ShareManagementSearchHit[] => {
  const seen = new Set<string>();
  return hits.filter((hit) => {
    const key = `${hit.targetType}:${hit.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const internalRecord = (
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

export const publicNoteRecord = async (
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
  rawLink: publicNoteRawSharePath(row.slug ?? row.token),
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

export const publicNotebookRecord = async (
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

export const publicAssetRecord = async (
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

export const groupInternalRows = (rows: InternalShareRow[]) => {
  const groups = new Map<string, InternalShareGroup>();
  for (const row of rows) {
    const group = groups.get(row.content_id) ?? { owner: ownerFromRow(row), shares: [] };
    group.shares.push(row);
    groups.set(row.content_id, group);
  }
  return Array.from(groups.values());
};
