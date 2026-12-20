import type {
  InternalSharePermission,
  ShareManagementCounts,
  ShareManagementKind,
  ShareManagementMethod,
  ShareManagementRecord,
  ShareManagementSection,
  ShareManagementSectionQuery,
} from "@edgeever/shared";
import type { AppContext } from "./api-context";
import { listAssetFolderSearchHits } from "./asset-library-service";
import { isoNow } from "./entity-utils";
import {
  normalizeShareManagementSectionLimit,
  queryShareManagementCounts,
  queryShareManagementSectionCandidates,
  type ShareManagementCandidateRow,
} from "./share-management-query";
import {
  assetType,
  dedupeAssetSearchHits,
  groupInternalRows,
  internalRecord,
  loadFolderBreadcrumbs,
  publicAssetRecord,
  publicNotebookRecord,
  publicNoteRecord,
  recordStatus,
  type InternalShareRow,
  type PublicAssetRow,
  type PublicNoteRow,
  type PublicNotebookRow,
} from "./share-management-records";

const MAX_ASSET_SEARCH_HITS = 50;
const MAX_ASSET_SEARCH_HITS_TOTAL = 500;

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

export const hydrateSectionRecords = async (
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
    limitPerRoot: MAX_ASSET_SEARCH_HITS,
    limitTotal: MAX_ASSET_SEARCH_HITS_TOTAL,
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
