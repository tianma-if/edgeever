import type {
  AssetSearchHitsResponse,
  AssetShare,
  InternalAssetShare,
  InternalMemoShare,
  InternalShareBatchInput,
  InternalShareBatchResponse,
  InternalNotebookShare,
  InternalSharePermission,
  InternalShareRecipient,
  InternalShareUpdateInput,
  ManagedAssetShare,
  MemoNotebookSite,
  MemoShare,
  NotebookShare,
  NotebookSiteContents,
  NotebookSiteExclusions,
  NotebookSiteMemoPreview,
  NotebookSiteSearchResult,
  NotebookSiteUpdate,
  PublicAssetShare,
  PublicMemoShare,
  PublicNotebookShare,
  PublicShareViewInput,
  PublicTableForm,
  ResourceFolderItemsResponse,
  ShareManagementBatchCancelResponse,
  ShareManagementCancelItem,
  ShareManagementCounts,
  ShareManagementKind,
  ShareManagementMethod,
  ShareManagementRecord,
  ShareManagementResponse,
  ShareManagementResourceInfo,
  ShareManagementSection,
  ShareManagementSectionQuery,
  ShareManagementTransferInput,
  ShareManagementTransferResponse,
  SharedContentPreview,
  SharedWithMeAsset,
  SharedWithMeMemoDetail,
  SharedWithMeMemoSummary,
  SharedWithMeNotebook,
  SharedWithMeSummary,
  SharedWithMeViewInput,
  ShareViewRecordResponse,
  TableFormSettings,
  TableFormUpdateInput,
} from "@edgeever/shared";
import type {
  ListMemoSharesResponse,
  MemoShareResponse,
  PublicMemoShareResponse,
} from "./client-types";
import type { createRequestTransport } from "./request-transport";
import type { createResourceTransfer } from "./resource-transfer";

/**
 * Identifies the exact share record a preview or attachment read belongs to.
 * The same content can be shared publicly and internally at once, so content
 * id alone can resolve to the wrong record.
 */
export type ShareManagementRecordScope = {
  method?: ShareManagementMethod;
  shareId?: string;
};

const shareManagementScopeQuery = (
  scope: ShareManagementRecordScope,
  extra: Record<string, string> = {},
) => {
  const params = new URLSearchParams();
  if (scope.method) params.set("method", scope.method);
  if (scope.shareId) params.set("shareId", scope.shareId);
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  const query = params.toString();
  return query ? `?${query}` : "";
};

export const createSharingEndpoints = (transport: ReturnType<typeof createRequestTransport>, resources: ReturnType<typeof createResourceTransfer>) => {
  const { request } = transport;
  return {
    getPublicNotebookShare: (token: string) =>
      request<{ share: PublicNotebookShare }>(`/api/public/notebook-shares/${encodeURIComponent(token)}`),
    resolveNotebookSite: (slug: string) => request<{ token: string }>(`/api/public/notebook-sites/${encodeURIComponent(slug)}/resolve`),
    searchPublicNotebook: (token: string, input: { q?: string; tag?: string; cursor?: string | null }) => {
      const params = new URLSearchParams();
      if (input.q) params.set("q", input.q);
      if (input.tag) params.set("tag", input.tag);
      if (input.cursor) params.set("cursor", input.cursor);
      return request<NotebookSiteSearchResult>(`/api/public/notebook-shares/${encodeURIComponent(token)}/search?${params}`);
    },
    previewPublicNotebookMemo: (token: string, memoId: string) => request<{ memo: NotebookSiteMemoPreview }>(`/api/public/notebook-shares/${encodeURIComponent(token)}/memos/${encodeURIComponent(memoId)}/preview`),
    updateNotebookSite: (id: string, input: NotebookSiteUpdate) => request<{ share: NotebookShare }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share/site`, { method: "PATCH", body: JSON.stringify(input) }),
    getMemoNotebookSites: (memoId: string) => request<{ sites: MemoNotebookSite[] }>(`/api/v1/memos/${encodeURIComponent(memoId)}/notebook-sites`),
    listNotebookSiteMemos: (id: string, input: { q?: string; visibility?: "all" | "public" | "excluded"; cursor?: string | null; limit?: number }) => {
      const params = new URLSearchParams();
      if (input.q) params.set("q", input.q);
      if (input.visibility) params.set("visibility", input.visibility);
      if (input.cursor) params.set("cursor", input.cursor);
      if (input.limit !== undefined) params.set("limit", String(input.limit));
      return request<NotebookSiteContents>(`/api/v1/notebooks/${encodeURIComponent(id)}/share/memos?${params}`);
    },
    listNotebookSiteExclusions: (id: string, cursor?: string | null) => request<NotebookSiteExclusions>(`/api/v1/notebooks/${encodeURIComponent(id)}/share/excluded-memos${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`),
    setNotebookSiteExclusion: (id: string, memoId: string, excluded: boolean) => request<{ memoId: string; excluded: boolean }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share/memos/${encodeURIComponent(memoId)}`, { method: "PATCH", body: JSON.stringify({ excluded }) }),
    getPublicNotebookMemo: (token: string, memoId: string) =>
      request<{ share: PublicMemoShare; memoUrls: Record<string, string> }>(`/api/public/notebook-shares/${encodeURIComponent(token)}/memos/${encodeURIComponent(memoId)}`),
    unlockPublicNotebookShare: (token: string, password: string) =>
      request<{ ok: true }>(`/api/public/notebook-shares/${encodeURIComponent(token)}/unlock`, { method: "POST", body: JSON.stringify({ password }) }),
    updateNotebookShare: (id: string, input: { passwordProtected?: boolean; password?: string; expiresAt?: string | null; trackViews?: boolean }) =>
      request<{ share: NotebookShare }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share`, { method: "PATCH", body: JSON.stringify(input) }),
    listNotebookShares: () => request<{ shares: NotebookShare[] }>("/api/v1/notebook-shares"),
    getNotebookShare: (id: string) => request<{ share: NotebookShare | null }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share`),
    createNotebookShare: (id: string, input?: { codeLength?: number; trackViews?: boolean }) =>
      request<{ share: NotebookShare }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share`, {
        method: "POST",
        ...(input ? { body: JSON.stringify(input) } : {}),
      }),
    revokeNotebookShare: (id: string) => request<{ ok: true }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share`, { method: "DELETE" }),

    listInternalShareRecipients: (q?: string) =>
      request<{ recipients: InternalShareRecipient[] }>(`/api/v1/share/recipients${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    listMemoInternalShares: (memoId: string) =>
      request<{ shares: InternalMemoShare[] }>(`/api/v1/memos/${encodeURIComponent(memoId)}/internal-shares`),
    createMemoInternalShare: (memoId: string, input: { userId?: string; username?: string; permission?: InternalSharePermission; expiresAt?: string | null; trackViews?: boolean; showLocation?: boolean }) =>
      request<{ share: InternalMemoShare }>(`/api/v1/memos/${encodeURIComponent(memoId)}/internal-shares`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    revokeMemoInternalShare: (memoId: string, userId: string) =>
      request<{ ok: true }>(`/api/v1/memos/${encodeURIComponent(memoId)}/internal-shares/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      }),
    listNotebookInternalShares: (notebookId: string) =>
      request<{ shares: InternalNotebookShare[] }>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}/internal-shares`),
    createNotebookInternalShare: (notebookId: string, input: { userId?: string; username?: string; permission?: InternalSharePermission; expiresAt?: string | null; trackViews?: boolean; showLocation?: boolean }) =>
      request<{ share: InternalNotebookShare }>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}/internal-shares`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    revokeNotebookInternalShare: (notebookId: string, userId: string) =>
      request<{ ok: true }>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}/internal-shares/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      }),
    getSharedWithMeSummary: () =>
      request<SharedWithMeSummary>("/api/v1/shared-with-me/summary"),
    listResourceInternalShares: (resourceId: string) =>
      request<{ shares: InternalAssetShare[] }>(`/api/v1/assets/files/${encodeURIComponent(resourceId)}/grants`),
    createResourceInternalShare: (resourceId: string, input: { userId?: string; username?: string; permission?: InternalSharePermission; expiresAt?: string | null; trackViews?: boolean; showLocation?: boolean }) =>
      request<{ share: InternalAssetShare }>(`/api/v1/assets/files/${encodeURIComponent(resourceId)}/grants`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    revokeResourceInternalShare: (resourceId: string, userId: string) =>
      request<{ ok: true }>(`/api/v1/assets/files/${encodeURIComponent(resourceId)}/grants/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      }),
    listFolderInternalShares: (folderId: string) =>
      request<{ shares: InternalAssetShare[] }>(`/api/v1/assets/folders/${encodeURIComponent(folderId)}/grants`),
    createFolderInternalShare: (folderId: string, input: { userId?: string; username?: string; permission?: InternalSharePermission; expiresAt?: string | null; trackViews?: boolean; showLocation?: boolean }) =>
      request<{ share: InternalAssetShare }>(`/api/v1/assets/folders/${encodeURIComponent(folderId)}/grants`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    revokeFolderInternalShare: (folderId: string, userId: string) =>
      request<{ ok: true }>(`/api/v1/assets/folders/${encodeURIComponent(folderId)}/grants/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      }),
    listSharedWithMeNotebooks: () =>
      request<{ notebooks: SharedWithMeNotebook[] }>("/api/v1/shared-with-me/notebooks"),
    listSharedWithMeMemos: (input: { notebookId?: string | null; q?: string; limit?: number; cursor?: string | null } = {}) => {
      const params = new URLSearchParams();
      if (input.notebookId) params.set("notebookId", input.notebookId);
      if (input.q) params.set("q", input.q);
      if (input.limit !== undefined) params.set("limit", String(input.limit));
      if (input.cursor) params.set("cursor", input.cursor);
      const query = params.toString();
      return request<{ memos: SharedWithMeMemoSummary[]; nextCursor: string | null }>(`/api/v1/shared-with-me/memos${query ? `?${query}` : ""}`);
    },
    listSharedWithMeAssets: (options: {
      cursor?: string | null;
      limit?: number;
      query?: string | null;
      sharedFrom?: string | null;
      sharedTo?: string | null;
      signal?: AbortSignal;
    } = {}) => {
      const search = new URLSearchParams();
      if (options.cursor) search.set("cursor", options.cursor);
      if (options.limit) search.set("limit", String(options.limit));
      if (options.query?.trim()) search.set("q", options.query.trim());
      if (options.sharedFrom) search.set("sharedFrom", options.sharedFrom);
      if (options.sharedTo) search.set("sharedTo", options.sharedTo);
      return request<{ assets: SharedWithMeAsset[]; nextCursor: string | null }>(
        `/api/v1/assets/received${search.size ? `?${search}` : ""}`,
        { signal: options.signal },
      );
    },
    listSharedWithMeAssetFolderItems: (folderId: string, options: {
      category?: "image" | "document" | "other" | null;
      query?: string | null;
      cursor?: string | null;
      limit?: number;
      includeRecursiveCounts?: boolean;
      signal?: AbortSignal;
    } = {}) => {
      const search = new URLSearchParams();
      if (options.category) search.set("category", options.category);
      if (options.query?.trim()) search.set("query", options.query.trim());
      if (options.cursor) search.set("cursor", options.cursor);
      if (options.limit) search.set("limit", String(options.limit));
      if (options.includeRecursiveCounts) search.set("includeRecursiveCounts", "1");
      return request<ResourceFolderItemsResponse>(
        `/api/v1/assets/received/folders/${encodeURIComponent(folderId)}/items${search.size ? `?${search}` : ""}`,
        { signal: options.signal },
      );
    },
    listSharedWithMeAssetFolderSearchHits: (folderId: string, options: {
      query?: string | null;
      limit?: number;
      signal?: AbortSignal;
    } = {}) => {
      const search = new URLSearchParams();
      if (options.query?.trim()) search.set("query", options.query.trim());
      if (options.limit) search.set("limit", String(options.limit));
      return request<AssetSearchHitsResponse>(
        `/api/v1/assets/received/folders/${encodeURIComponent(folderId)}/search-hits${search.size ? `?${search}` : ""}`,
        { signal: options.signal },
      );
    },
    getSharedWithMeMemo: (memoId: string) =>
      request<{ memo: SharedWithMeMemoDetail }>(`/api/v1/shared-with-me/memos/${encodeURIComponent(memoId)}`),
    recordSharedWithMeView: (input: SharedWithMeViewInput) =>
      request<ShareViewRecordResponse>("/api/v1/shared-with-me/views", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    batchInternalShares: (input: InternalShareBatchInput) =>
      request<InternalShareBatchResponse>("/api/v1/internal-shares/batch", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    getShareManagement: (options: { q?: string; signal?: AbortSignal } = {}) => {
      const search = new URLSearchParams();
      if (options.q?.trim()) search.set("q", options.q.trim());
      return request<ShareManagementResponse>(
        `/api/v1/share-management${search.size ? `?${search}` : ""}`,
        { signal: options.signal },
      );
    },

    getShareManagementCounts: () =>
      request<ShareManagementCounts>("/api/v1/share-management/counts"),

    getShareManagementSection: (
      direction: "outgoing" | "incoming",
      kind: ShareManagementKind,
      options: ShareManagementSectionQuery & { signal?: AbortSignal } = {},
    ) => {
      const search = new URLSearchParams();
      if (options.cursor) search.set("cursor", options.cursor);
      if (options.limit !== undefined) search.set("limit", String(options.limit));
      if (options.q?.trim()) search.set("q", options.q.trim());
      if (options.method) search.set("method", options.method);
      if (options.permission) search.set("permission", options.permission);
      if (options.status) search.set("status", options.status);
      if (options.sharedFrom) search.set("sharedFrom", options.sharedFrom);
      if (options.sharedTo) search.set("sharedTo", options.sharedTo);
      if (options.sortBy) search.set("sortBy", options.sortBy);
      if (options.sortDir) search.set("sortDir", options.sortDir);
      return request<ShareManagementSection>(
        `/api/v1/share-management/${direction}/${kind}${search.size ? `?${search}` : ""}`,
        { signal: options.signal },
      );
    },

    cancelShareManagement: (
      method: "public" | "internal",
      kind: ShareManagementKind,
      contentId: string,
    ) => request<{ ok: true }>(
      `/api/v1/share-management/outgoing/${kind}/${encodeURIComponent(contentId)}?method=${method}`,
      { method: "DELETE" },
    ),

    cancelShareManagementBatch: (items: ShareManagementCancelItem[]) =>
      request<ShareManagementBatchCancelResponse>("/api/v1/share-management/outgoing/batch-cancel", {
        method: "POST",
        body: JSON.stringify({ items }),
      }),

    transferShareManagement: (input: ShareManagementTransferInput) =>
      request<ShareManagementTransferResponse>("/api/v1/share-management/transfers", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    getShareManagementResourceInfo: (
      direction: "outgoing" | "incoming",
      kind: ShareManagementKind,
      contentId: string,
      resourceId: string,
      scope: ShareManagementRecordScope = {},
    ) => request<{ resource: ShareManagementResourceInfo }>(
      `/api/v1/share-management/resources/${direction}/${kind}/${encodeURIComponent(contentId)}/${encodeURIComponent(resourceId)}${shareManagementScopeQuery(scope)}`,
    ),

    readShareManagementAsset: (
      direction: "outgoing" | "incoming",
      kind: ShareManagementKind,
      contentId: string,
      resourceId: string,
      options: ShareManagementRecordScope & { download?: boolean } = {},
    ) => resources.getResourceBlob(
      `/api/v1/share-management/resource-bytes/${direction}/${kind}/${encodeURIComponent(contentId)}/${encodeURIComponent(resourceId)}${shareManagementScopeQuery(options, options.download ? { download: "1" } : {})}`,
    ),

    updateInternalShareManagement: (kind: ShareManagementKind, contentId: string, input: InternalShareUpdateInput) =>
      request<{ share: ShareManagementRecord }>(
        `/api/v1/share-management/outgoing/internal/${kind}/${encodeURIComponent(contentId)}`,
        { method: "PATCH", body: JSON.stringify(input) },
      ),

    deleteIncomingShareRecord: (kind: ShareManagementKind, shareId: string) =>
      request<{ ok: true }>(
        `/api/v1/share-management/incoming/${kind}/${encodeURIComponent(shareId)}`,
        { method: "DELETE" },
      ),

    getShareManagementPreview: (
      direction: "outgoing" | "incoming",
      kind: ShareManagementKind,
      contentId: string,
      scope: ShareManagementRecordScope = {},
    ) => request<{ preview: SharedContentPreview }>(
      `/api/v1/share-management/preview/${direction}/${kind}/${encodeURIComponent(contentId)}${shareManagementScopeQuery(scope)}`,
    ),

    getPublicMemoShare: (token: string) =>
      request<PublicMemoShareResponse>(`/api/public/shares/${encodeURIComponent(token)}`),

    recordPublicShareView: (input: PublicShareViewInput) => {
      const token = encodeURIComponent(input.token);
      const path = input.kind === "asset"
        ? `/share/asset/${token}/views`
        : input.kind === "notebook"
          ? `/api/public/notebook-shares/${token}/views`
          : `/api/public/shares/${token}/views`;
      return request<ShareViewRecordResponse>(path, { method: "POST" });
    },

    unlockPublicMemoShare: (token: string, password: string) =>
      request<{ ok: true }>(`/api/public/shares/${encodeURIComponent(token)}/unlock`, {
        method: "POST",
        body: JSON.stringify({ password }),
      }),

    getMemoShare: (memoId: string) =>
      request<MemoShareResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`),

    listMemoShares: (offset = 0, limit = 50) =>
      request<ListMemoSharesResponse>(`/api/v1/memo-shares?offset=${offset}&limit=${limit}`),

    createMemoShare: (memoId: string, input: { codeLength?: number; trackViews?: boolean } = {}) =>
      request<{ share: MemoShare }>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`, {
        method: "POST",
        body: JSON.stringify(input),
      }),

    updateMemoShare: (memoId: string, payload: { passwordProtected?: boolean; password?: string; slug?: string | null; showUpdatedAt?: boolean; showBranding?: boolean; expiresAt?: string | null; trackViews?: boolean }) =>
      request<{ share: MemoShare }>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    revokeMemoShare: (memoId: string) =>
      request<{ ok: true }>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`, { method: "DELETE" }),

    listAssetShares: (offset = 0, limit = 50) =>
      request<{ shares: ManagedAssetShare[]; nextOffset: number | null }>(
        `/api/v1/assets/shares?offset=${offset}&limit=${limit}`,
      ),

    getAssetShare: (shareId: string) =>
      request<{ share: AssetShare }>(`/api/v1/assets/shares/${encodeURIComponent(shareId)}`),

    createAssetShare: (input: { resourceId?: string; folderId?: string; codeLength?: number; trackViews?: boolean }) =>
      request<{ share: AssetShare }>("/api/v1/assets/shares", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    updateAssetShare: (shareId: string, input: {
      passwordProtected?: boolean;
      password?: string;
      code?: string | null;
      codeLength?: number;
      expiresAt?: string | null;
      trackViews?: boolean;
    }) => request<{ share: AssetShare }>(`/api/v1/assets/shares/${encodeURIComponent(shareId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),

    revokeAssetShare: (shareId: string) =>
      request<{ ok: true }>(`/api/v1/assets/shares/${encodeURIComponent(shareId)}`, { method: "DELETE" }),

    getPublicAssetShare: (code: string, cursor?: string | null, limit = 200) => {
      const search = new URLSearchParams({ limit: String(limit) });
      if (cursor) search.set("cursor", cursor);
      return request<{ share: PublicAssetShare }>(
        `/share/asset/${encodeURIComponent(code)}/data?${search}`,
      );
    },

    unlockPublicAssetShare: (code: string, password: string) =>
      request<{ ok: true }>(`/share/asset/${encodeURIComponent(code)}/unlock`, {
        method: "POST",
        body: JSON.stringify({ password }),
      }),

    getTableForm: (memoId: string) =>
      request<{ form: TableFormSettings | null }>(`/api/v1/memos/${encodeURIComponent(memoId)}/form`),

    updateTableForm: (memoId: string, payload: TableFormUpdateInput) =>
      request<{ form: TableFormSettings }>(`/api/v1/memos/${encodeURIComponent(memoId)}/form`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),

    getPublicTableForm: (token: string) =>
      request<{ form: PublicTableForm }>(`/api/public/forms/${encodeURIComponent(token)}`),

    unlockPublicTableForm: (token: string, password: string) =>
      request<{ ok: true }>(`/api/public/forms/${encodeURIComponent(token)}/unlock`, {
        method: "POST",
        body: JSON.stringify({ password }),
      }),

    submitPublicTableForm: (token: string, cells: Record<string, unknown>) =>
      request<{ ok: true }>(`/api/public/forms/${encodeURIComponent(token)}/submissions`, {
        method: "POST",
        body: JSON.stringify({ cells }),
      }),

    uploadPublicTableFormFile: (token: string, file: File) => {
      const form = new FormData();
      form.append("file", file, file.name || "attachment");
      return request<{ resource: { id: string; filename: string; mimeType: string; byteSize: number } }>(
        `/api/public/forms/${encodeURIComponent(token)}/resources`,
        { method: "POST", body: form },
      );
    },
  };
};
