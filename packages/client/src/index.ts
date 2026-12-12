import type { ImportMemosInput, ImportMemosResponse } from "@edgeever/shared/note-import/types";
import type {
  AccountNoteProse,
  AssetShare,
  AuthSession,
  BackupState,
  BackupVersion,
  CreatedApiToken,
  LoginInput,
  LoginMfaInput,
  MemoDetail,
  MemoEditSession,
  ManagedAssetShare,
  MemoListScope,
  MfaChallenge,
  NotebookUpdateInput,
  NoteProsePatch,
  PublicAssetShare,
  PublicMemoShare,
  ResourceContent,
  ResourceFolder,
  ResourceFolderBreadcrumbItem,
  ResourceFolderItemsResponse,
  ResourceFolderTreeItem,
  ResourceLibraryResponse,
  TiptapDoc,
  TokenNotebookAccess,
  TokenNotebookAccessLevel,
  TokenResourceAccessLevel,
  TotpBatchConfirmInput,
  TotpConfirmResponse,
  TotpReauthInput,
  TotpRecoveryCodesResponse,
  TotpSetupResponse,
  TotpSetupVerifyInput,
  TotpStatus,
} from "@edgeever/shared";
import { createAiEndpoints } from "./ai-endpoints";
import { createBackupRestoreEndpoints } from "./backup-restore-client";
import type {
  ApiTokenUpdateResponse,
  EdgeEverClientOptions,
  InstanceHealth,
  InstanceRelease,
  InstanceStorageUsageResponse,
  JsonBackupPage,
  ListApiTokensResponse,
  ListLoginDeviceSessionsResponse,
  ListMemoRevisionsResponse,
  ListMemosResponse,
  ListNotebooksResponse,
  ListResourcesResponse,
  ListTagsResponse,
  ListTemplatesResponse,
  ListUsersResponse,
  MarkdownExportPage,
  MemoFilterMode,
  MemoResponse,
  MemoSortMode,
  MobileSyncBootstrapPage,
  MobileSyncChangesPage,
  NotebookResponse,
  ObjectStorageSettingsResponse,
  SyncBootstrapResponse,
  SyncChangesResponse,
  TemplateResponse,
  UserResponse,
} from "./client-types";
import { createConnectorEndpoints } from "./connectors-endpoints";
import { createPluginCapabilities } from "./plugin-capabilities";
import { createPluginAndTaskEndpoints } from "./plugins-tasks-endpoints";
import { ApiRequestError, createRequestTransport } from "./request-transport";
import { createResourceTransfer, type ResourceResponse } from "./resource-transfer";
import { createSharingEndpoints } from "./sharing-endpoints";

export type {
  AiProviderCreatePayload,
  AiProviderUpdatePayload,
  AiTranscriptionProviderCreatePayload,
  AiTranscriptionProviderUpdatePayload,
  ApiTokenUpdateResponse,
  EdgeEverClientOptions,
  InstanceHealth,
  InstanceRelease,
  InstanceStorageUsageResponse,
  JsonBackupPage,
  ListApiTokensResponse,
  ListLoginDeviceSessionsResponse,
  ListMemoRevisionsResponse,
  ListMemoSharesResponse,
  ListMemosResponse,
  ListNotebooksResponse,
  ListResourcesResponse,
  ListScheduledTasksResponse,
  ListTagsResponse,
  ListTemplatesResponse,
  ListUsersResponse,
  ListWorkspaceExtensionsResponse,
  MarkdownExportPage,
  MemoFilterMode,
  MemoResponse,
  MemoShareResponse,
  MemoSortMode,
  MobileSyncBootstrapPage,
  MobileSyncChange,
  MobileSyncChangesPage,
  NotebookResponse,
  ObjectStorageSettingsResponse,
  PublicMemoShareResponse,
  ScheduledTaskResponse,
  ScheduledTaskRunHistoryItem,
  ScheduledTaskRunHistoryResponse,
  ScheduledTaskRunResponse,
  ScheduledTaskRunsResponse,
  SyncBootstrapResponse,
  SyncChangesResponse,
  TemplateResponse,
  UserResponse,
  WorkspaceExtensionResponse,
} from "./client-types";
export { MAX_SINGLE_REQUEST_UPLOAD_BYTES } from "./resource-transfer";
export type {
  MultipartResourceUploadSource,
  ResourceResponse,
  ResourceUploadProgressOptions,
  ResourceUploadResponse,
} from "./resource-transfer";
export { ApiRequestError } from "./request-transport";
export type { ApiResponseDiagnostics, EdgeEverClientRequestContext } from "./request-transport";

/** The second-step challenge carried by a 401 `mfa_required` login error. */
export const getMfaChallenge = (error: unknown): MfaChallenge | null => {
  if (!(error instanceof ApiRequestError) || error.status !== 401 || error.code !== "mfa_required") return null;
  const details = error.details as Partial<MfaChallenge> | undefined;
  if (!details || typeof details.challengeToken !== "string" || !details.challengeToken) return null;
  return {
    challengeToken: details.challengeToken,
    expiresAt: typeof details.expiresAt === "string" ? details.expiresAt : "",
    methods: Array.isArray(details.methods) ? details.methods : ["totp", "recovery_code"],
  };
};

/** A recovery-code session hit a business route before rebinding TOTP. */
export const isMfaRebindRequiredError = (error: unknown) =>
  error instanceof ApiRequestError && error.status === 403 && error.code === "mfa_rebind_required";

export const createEdgeEverClient = (options: EdgeEverClientOptions = {}) => {
  const transport = createRequestTransport(options);
  const { request, send, throwRequestError } = transport;
  const resources = createResourceTransfer(transport);
  const backupRestore = createBackupRestoreEndpoints(transport, resources);
  const pluginsAndTasks = createPluginAndTaskEndpoints(transport);
  const pluginCapabilities = createPluginCapabilities(request, pluginsAndTasks.requestPluginPublic);
  const aiEndpoints = createAiEndpoints(transport, options, pluginCapabilities.pluginAi.status);
  const sharingEndpoints = createSharingEndpoints(transport);
  const connectorEndpoints = createConnectorEndpoints(transport);

  return {
    getInstanceHealth: () => request<InstanceHealth>("/api/health"),
    ...pluginCapabilities,
    ...aiEndpoints,
    ...sharingEndpoints,
    ...pluginsAndTasks.endpoints,
    ...connectorEndpoints,

    getInstanceRelease: () => request<InstanceRelease>("/api/release"),

    getSession: (options?: { signal?: AbortSignal }) => request<AuthSession>("/api/v1/auth/session", options),

    updatePublishedNoteBodyFont: (bodyFont: PublicMemoShare["bodyFont"]) =>
      request<{ bodyFont: PublicMemoShare["bodyFont"] }>("/api/v1/me/note-body-font", {
        method: "PUT",
        body: JSON.stringify({ bodyFont }),
      }),

    getNoteProse: () => request<AccountNoteProse>("/api/v1/me/note-prose"),

    updateNoteProse: (patch: NoteProsePatch) =>
      request<AccountNoteProse>("/api/v1/me/note-prose", {
        method: "PUT",
        body: JSON.stringify(patch),
      }),

    listLoginDeviceSessions: () =>
      request<ListLoginDeviceSessionsResponse>("/api/v1/auth/sessions"),

    revokeLoginDeviceSession: (sessionId: string) =>
      request<{ ok: true }>(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }),

    updateLoginDeviceSession: (sessionId: string, payload: { label: string | null }) =>
      request<{ ok: true }>(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    revokeOtherLoginDeviceSessions: () =>
      request<{ ok: true }>("/api/v1/auth/sessions", { method: "DELETE" }),

    login: (payload: LoginInput) =>
      request<AuthSession>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    /** Second login step after `login` rejected with `getMfaChallenge(error)`. */
    completeMfaLogin: (payload: LoginMfaInput) =>
      request<AuthSession>("/api/v1/auth/login/mfa", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    getTotpStatus: () => request<TotpStatus>("/api/v1/auth/totp"),

    /** Starts enabling (password) or rebinding (password + code; none when restricted). */
    startTotpSetup: (payload: TotpReauthInput) =>
      request<TotpSetupResponse>("/api/v1/auth/totp/setup", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    /** Step 2: the code for the setup this client was shown (`setupId` from `startTotpSetup`). */
    verifyTotpSetup: (payload: TotpSetupVerifyInput) =>
      request<TotpRecoveryCodesResponse>("/api/v1/auth/totp/setup/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    /** Last step: activates exactly the batch the user saved (`batchId` from `verifyTotpSetup`). */
    confirmTotpSetup: (payload: TotpBatchConfirmInput) =>
      request<TotpConfirmResponse>("/api/v1/auth/totp/setup/confirm", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    regenerateRecoveryCodes: (payload: TotpReauthInput) =>
      request<TotpRecoveryCodesResponse>("/api/v1/auth/totp/recovery-codes", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    /** Activates exactly the batch from `regenerateRecoveryCodes`; a replaced batch answers 409. */
    confirmRecoveryCodes: (payload: TotpBatchConfirmInput) =>
      request<{ ok: true }>("/api/v1/auth/totp/recovery-codes/confirm", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    disableTotp: (payload: TotpReauthInput) =>
      request<{ ok: true }>("/api/v1/auth/totp/disable", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    changePassword: (payload: { currentPassword: string; newPassword: string; confirmPassword: string }) =>
      request<{ ok: true }>("/api/v1/auth/change-password", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    getObjectStorageSettings: () =>
      request<ObjectStorageSettingsResponse>("/api/v1/instance/object-storage"),

    testObjectStorageConnection: (payload: {
      endpoint: string;
      region: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey?: string;
      forcePathStyle: boolean;
      objectPrefix: string;
    }) => request<{ ok: true }>("/api/v1/instance/object-storage/test", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

    updateObjectStorageSettings: (payload:
      | { provider: "builtin" }
      | {
          provider: "s3";
          displayName: string;
          endpoint: string;
          region: string;
          bucket: string;
          accessKeyId: string;
          secretAccessKey?: string;
          forcePathStyle: boolean;
          objectPrefix: string;
        }) => request<ObjectStorageSettingsResponse>("/api/v1/instance/object-storage", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

    listUsers: () => request<ListUsersResponse>("/api/v1/users"),

    getInstanceStorageUsage: () => request<InstanceStorageUsageResponse>("/api/v1/instance/storage-usage"),

    createUser: (payload: { username: string; displayName?: string | null; password: string }) =>
      request<UserResponse>("/api/v1/users", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    updateUser: (userId: string, payload: { displayName?: string | null; password?: string; isDisabled?: boolean }) =>
      request<UserResponse>(`/api/v1/users/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    deleteUser: (userId: string) =>
      request<{ ok: true }>(`/api/v1/users/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      }),

    logout: (options?: { signal?: AbortSignal }) =>
      request<{ ok: true }>("/api/v1/auth/logout", {
        signal: options?.signal,
        method: "POST",
        body: JSON.stringify({}),
      }),

    listNotebooks: () => request<ListNotebooksResponse>("/api/v1/notebooks"),

    syncBootstrap: (params?: { afterId?: string | null; limit?: number }) => {
      const search = new URLSearchParams();
      if (params?.afterId) {
        search.set("afterId", params.afterId);
        search.set("includeMetadata", "0");
      }
      if (params?.limit) search.set("limit", String(params.limit));
      const suffix = search.toString() ? `?${search.toString()}` : "";
      return request<SyncBootstrapResponse>(`/api/v1/sync/bootstrap${suffix}`);
    },

    syncChanges: (params: { cursor: number; limit?: number; tableRecords?: boolean }) => {
      const search = new URLSearchParams({ cursor: String(params.cursor) });
      if (params.limit) search.set("limit", String(params.limit));
      if (params.tableRecords) search.set("tableRecords", "1");
      return request<SyncChangesResponse>(`/api/v1/sync/changes?${search.toString()}`);
    },

    getMobileSyncBootstrapPage: (afterId: string | null = null, limit = 100) => {
      const search = new URLSearchParams({ limit: String(limit) });
      if (afterId) {
        search.set("afterId", afterId);
        search.set("includeMetadata", "0");
      }
      return request<MobileSyncBootstrapPage>(`/api/v1/sync/bootstrap?${search.toString()}`);
    },

    getMobileSyncChanges: (cursor: number, limit = 100) =>
      request<MobileSyncChangesPage>(`/api/v1/sync/changes?cursor=${cursor}&limit=${limit}`),

    createNotebook: (payload: { name: string; parentId?: string | null }) =>
      request<NotebookResponse>("/api/v1/notebooks", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    updateNotebook: (notebookId: string, payload: NotebookUpdateInput) =>
      request<NotebookResponse>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    deleteNotebook: (notebookId: string) =>
      request<{ ok: true }>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}`, {
        method: "DELETE",
      }),

    trashNotebook: (notebookId: string) =>
      request<{ ok: true }>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}/trash`, {
        method: "POST",
      }),

    restoreNotebook: (notebookId: string) =>
      request<NotebookResponse>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}/restore`, {
        method: "POST",
      }),

    listTags: () => request<ListTagsResponse>("/api/v1/tags"),

    renameTag: (tag: string, name: string) =>
      request<{ ok: true; updated: number }>(`/api/v1/tags/${encodeURIComponent(tag)}`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      }),

    deleteTag: (tag: string) =>
      request<{ ok: true; updated: number }>(`/api/v1/tags/${encodeURIComponent(tag)}`, {
        method: "DELETE",
      }),

    listApiTokens: () => request<ListApiTokensResponse>("/api/v1/api-tokens"),

    createApiToken: (payload: {
      name: string;
      scopes: string[];
      expiresAt?: string | null;
      notebookAccess?: TokenNotebookAccess[] | null;
      notebookAccessLevel?: TokenNotebookAccessLevel;
      resourceAccess?: string[] | null;
      resourceAccessLevel?: TokenResourceAccessLevel;
    }) =>
      request<CreatedApiToken>("/api/v1/api-tokens", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    updateApiToken: (tokenId: string, payload: {
      name?: string;
      scopes?: string[];
      expiresAt?: string | null;
      notebookAccess?: TokenNotebookAccess[] | null;
      notebookAccessLevel?: TokenNotebookAccessLevel;
      resourceAccess?: string[] | null;
      resourceAccessLevel?: TokenResourceAccessLevel;
    }) =>
      request<ApiTokenUpdateResponse>(`/api/v1/api-tokens/${encodeURIComponent(tokenId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    revokeApiToken: (tokenId: string) =>
      request<{ ok: true }>(`/api/v1/api-tokens/${encodeURIComponent(tokenId)}`, {
        method: "DELETE",
      }),

    listMemos: (params: {
      scope?: MemoListScope;
      notebookId?: string | null;
      hideRowPages?: boolean;
      includeTotal?: boolean;
      includeDescendants?: boolean;
      q?: string;
      tag?: string;
      trash?: boolean;
      sort?: MemoSortMode;
      filter?: MemoFilterMode;
      cursor?: string | null;
      limit?: number;
    }) => {
      const search = new URLSearchParams();

      if (params.scope) search.set("scope", params.scope);

      if (params.notebookId) {
        search.set("notebookId", params.notebookId);
      }

      if (params.includeDescendants) {
        search.set("includeDescendants", "1");
      }

      if (params.q?.trim()) {
        search.set("q", params.q.trim());
      }

      if (params.tag?.trim()) {
        search.set("tag", params.tag.trim());
      }

      if (params.trash) {
        search.set("trash", "1");
      }

      if (params.sort) {
        search.set("sort", params.sort);
      }

      if (params.filter && params.filter !== "all") {
        search.set("filter", params.filter);
      }

      if (params.cursor) {
        search.set("cursor", params.cursor);
      }

      if (params.limit) {
        search.set("limit", String(params.limit));
      }

      if (params.hideRowPages !== undefined) search.set("hideRowPages", params.hideRowPages ? "1" : "0");
      if (params.includeTotal === false) search.set("includeTotal", "0");
      return request<ListMemosResponse>(`/api/v1/memos?${search.toString()}`);
    },

    getImportCapabilities: () => request<{ protocolVersion: number; maxBatchSize: number; formats: string[]; importContext: string; accountId: string | null }>("/api/v1/imports/capabilities"),

    importMemos: (payload: ImportMemosInput) => request<ImportMemosResponse>("/api/v1/imports/memos", { method: "POST", body: JSON.stringify(payload) }),

    createMemo: (payload: {
      notebookId: string;
      title?: string;
      contentJson?: TiptapDoc;
      contentMarkdown?: string;
      tags?: string[];
      createdAt?: string;
      updatedAt?: string;
    }) =>
      request<MemoResponse>("/api/v1/memos", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    listTemplates: () => request<ListTemplatesResponse>("/api/v1/templates"),

    createTemplate: (payload: {
      name: string;
      description?: string | null;
      memoId?: string;
      title?: string | null;
      contentMarkdown?: string;
      tags?: string[];
    }) => request<TemplateResponse>("/api/v1/templates", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

    updateTemplate: (templateId: string, payload: {
      name?: string;
      description?: string | null;
      title?: string | null;
      contentMarkdown?: string;
      tags?: string[];
    }) => request<TemplateResponse>(`/api/v1/templates/${encodeURIComponent(templateId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

    useTemplate: (templateId: string, notebookId: string, locale?: string, timeZone?: string) =>
      request<MemoResponse>(`/api/v1/templates/${encodeURIComponent(templateId)}/use`, {
        method: "POST",
        body: JSON.stringify({
          notebookId,
          ...(locale ? { locale } : {}),
          ...(timeZone ? { timeZone } : {}),
        }),
      }),

    deleteTemplate: (templateId: string) =>
      request<{ ok: true }>(`/api/v1/templates/${encodeURIComponent(templateId)}`, { method: "DELETE" }),

    moveMemos: (payload: { memoIds: string[]; notebookId: string }) =>
      request<{ ok: true; moved: number }>("/api/v1/memos/batch/move", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    deleteMemos: (payload: { memoIds: string[]; permanent?: boolean }) =>
      request<{ ok: true; deleted: number }>("/api/v1/memos/batch/delete", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    emptyTrash: () =>
      request<{ ok: true; deleted: number }>("/api/v1/memos/trash/empty", {
        method: "DELETE",
      }),

    getMemo: (memoId: string, options?: { includeDeleted?: boolean }) => {
      const search = new URLSearchParams();

      if (options?.includeDeleted) {
        search.set("includeDeleted", "1");
      }

      const suffix = search.toString() ? `?${search.toString()}` : "";
      return request<MemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}${suffix}`);
    },

    openTablePage: (memoId: string, recordId: string) =>
      request<{ memo: MemoDetail }>(`/api/v1/memos/${encodeURIComponent(memoId)}/table/page`, {
        method: "POST", body: JSON.stringify({ recordId }),
      }),

    createMemoEditSession: (memoId: string) =>
      request<{ editSession: MemoEditSession }>(`/api/v1/memos/${encodeURIComponent(memoId)}/edit-sessions`, {
        method: "POST",
        body: JSON.stringify({}),
      }),

    tableFunctions: () => request<{ functions: import("@edgeever/shared").TableFunction[] }>("/api/v1/table-functions"),
    publishTableFunction: (fn: import("@edgeever/shared").TableFunction) =>
      request<{ published: import("@edgeever/shared").TableFunction }>("/api/v1/table-functions", { method: "POST", body: JSON.stringify(fn) }),

    tablePropertyHistory: (memoId: string, payload: { since?: number; through: number; after?: import("@edgeever/shared").TableHistoryCursor }) =>
      request<import("@edgeever/shared").TableHistoryPage>(`/api/v1/memos/${encodeURIComponent(memoId)}/table/history`, {
        method: "POST", body: JSON.stringify(payload),
      }),

    tableRecordChanges: (memoId: string, payload: { since: number; through?: number; after?: import("@edgeever/shared").TableChangeCursor }) =>
      request<import("@edgeever/shared").TableChangesPage>(`/api/v1/memos/${encodeURIComponent(memoId)}/table/changes`, {
        method: "POST", body: JSON.stringify(payload),
      }),

    updateTableRecords: (memoId: string, payload: import("@edgeever/shared").TableRowMutation) =>
      request<{ receipt: import("@edgeever/shared").TableRowReceipt }>(`/api/v1/memos/${encodeURIComponent(memoId)}/table/records`, {
        method: "PATCH", body: JSON.stringify(payload),
      }),

    listMemoRevisions: (memoId: string) => request<ListMemoRevisionsResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/revisions`),

    restoreMemoRevision: (memoId: string, revisionId: string) =>
      request<MemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/revisions/${encodeURIComponent(revisionId)}/restore`, {
        method: "POST",
        body: JSON.stringify({}),
      }),

    listResources: () => request<ListResourcesResponse>("/api/v1/resources"),

    listAssetLibrary: (options: {
      category?: "image" | "document" | "other" | null;
      folderId?: string | null;
      query?: string | null;
      cursor?: string | null;
      limit?: number;
    } = {}) => {
      const search = new URLSearchParams();
      if (options.category) search.set("category", options.category);
      if (options.folderId) search.set("folderId", options.folderId);
      if (options.query?.trim()) search.set("query", options.query.trim());
      if (options.cursor) search.set("cursor", options.cursor);
      if (options.limit) search.set("limit", String(options.limit));
      return request<ResourceLibraryResponse>(`/api/v1/resources${search.size ? `?${search}` : ""}`);
    },

    listResourceFolderTree: () => request<{ folders: ResourceFolderTreeItem[] }>("/api/v1/resource-folders/tree"),

    getResourceFolderBreadcrumb: (folderId: string) =>
      request<{ breadcrumb: ResourceFolderBreadcrumbItem[] }>(
        `/api/v1/resource-folders/${encodeURIComponent(folderId)}/breadcrumb`,
      ),

    listResourceFolderItems: (folderId: string, options: {
      category?: "image" | "document" | "other" | null;
      query?: string | null;
      cursor?: string | null;
      limit?: number;
    } = {}) => {
      const search = new URLSearchParams();
      if (options.category) search.set("category", options.category);
      if (options.query?.trim()) search.set("query", options.query.trim());
      if (options.cursor) search.set("cursor", options.cursor);
      if (options.limit) search.set("limit", String(options.limit));
      return request<ResourceFolderItemsResponse>(
        `/api/v1/resource-folders/${encodeURIComponent(folderId)}/items${search.size ? `?${search}` : ""}`,
      );
    },

    createResourceFolder: (input: { name: string; parentId: string }) =>
      request<{ folder: ResourceFolder }>("/api/v1/resource-folders", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    renameResourceFolder: (folderId: string, name: string) =>
      request<{ folder: ResourceFolder }>(`/api/v1/resource-folders/${encodeURIComponent(folderId)}`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      }),

    deleteResourceFolder: (folderId: string) =>
      request<{ ok: true }>(`/api/v1/resource-folders/${encodeURIComponent(folderId)}`, {
        method: "DELETE",
      }),

    createTextResource: (input: { folderId: string; filename: string; content: string }) =>
      request<ResourceResponse>("/api/v1/resource-folders/text", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    uploadFolderResource: resources.uploadFolderResource,

    moveAssetEntries: (input: { resourceIds: string[]; folderIds: string[]; targetFolderId: string }) =>
      request<{ ok: true }>("/api/v1/resource-entries/move", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    getEditableResourceContent: (resourceId: string) =>
      request<ResourceContent>(`/api/v1/resources/${encodeURIComponent(resourceId)}/content`),

    saveEditableResourceContent: async (resourceId: string, content: string | Uint8Array, etag: string) => {
      const normalizedEtag = etag.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
      const bytes = typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
      const { context, response } = await send(
        `/api/v1/resources/${encodeURIComponent(resourceId)}/content`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "If-Match": `"${normalizedEtag}"`,
          },
          body: new Blob([bytes]),
        },
        { setJsonContentType: false },
      );
      if (!response.ok) await throwRequestError(context, response, "Resource content save failed");
      return response.json() as Promise<ResourceResponse & { etag: string }>;
    },

    listAssetShares: (offset = 0, limit = 50) =>
      request<{ shares: ManagedAssetShare[]; nextOffset: number | null }>(
        `/api/v1/asset-shares?offset=${offset}&limit=${limit}`,
      ),

    getAssetShare: (shareId: string) =>
      request<{ share: AssetShare }>(`/api/v1/asset-shares/${encodeURIComponent(shareId)}`),

    createAssetShare: (input: { resourceId?: string; folderId?: string }) =>
      request<{ share: AssetShare }>("/api/v1/asset-shares", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    updateAssetShare: (shareId: string, input: {
      passwordProtected?: boolean;
      password?: string;
      slug?: string | null;
      expiresAt?: string | null;
    }) => request<{ share: AssetShare }>(`/api/v1/asset-shares/${encodeURIComponent(shareId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),

    revokeAssetShare: (shareId: string) =>
      request<{ ok: true }>(`/api/v1/asset-shares/${encodeURIComponent(shareId)}`, { method: "DELETE" }),

    getPublicAssetShare: (token: string, cursor?: string | null, limit = 200) => {
      const search = new URLSearchParams({ limit: String(limit) });
      if (cursor) search.set("cursor", cursor);
      return request<{ share: PublicAssetShare }>(
        `/api/public/asset-shares/${encodeURIComponent(token)}?${search}`,
      );
    },

    unlockPublicAssetShare: (token: string, password: string) =>
      request<{ ok: true }>(`/api/public/asset-shares/${encodeURIComponent(token)}/unlock`, {
        method: "POST",
        body: JSON.stringify({ password }),
      }),

    renameResource: (resourceId: string, filename: string) =>
      request<ResourceResponse>(`/api/v1/resources/${encodeURIComponent(resourceId)}`, {
        method: "PATCH",
        body: JSON.stringify({ filename }),
      }),

    updateResourceContent: resources.updateResourceContent,

    deleteResource: (resourceId: string) =>
      request<{ ok: true }>(`/api/v1/resources/${encodeURIComponent(resourceId)}`, {
        method: "DELETE",
      }),

    getMarkdownExportPage: (offset = 0, limit = 50, memoIds?: string[], cursor?: string) => {
      const search = new URLSearchParams({
        offset: String(offset),
        limit: String(limit),
      });
      if (memoIds && memoIds.length > 0) {
        search.set("ids", memoIds.join(","));
      }
      if (offset > 0) search.set("includeTotal", "0");
      if (cursor !== undefined) search.set("cursor", cursor);
      return request<MarkdownExportPage>(`/api/v1/exports/markdown?${search.toString()}`);
    },

    getJsonBackupPage: (offset = 0, limit = 25, cursor?: string) => {
      const search = new URLSearchParams({ offset: String(offset), limit: String(limit) });
      if (offset > 0) search.set("includeTotal", "0");
      if (cursor !== undefined) search.set("cursor", cursor);
      return request<JsonBackupPage>(`/api/v1/backups/json?${search}`);
    },

    getJsonBackupState: () => request<BackupState>("/api/v1/backups/state"),

    getJsonBackupData: <T>(version: BackupVersion, query: Record<string, string>) => {
      const search = new URLSearchParams({ ...query, identity: version.identity, revision: version.backupRevision });
      return request<T>(`/api/v1/backups/data?${search}`);
    },

    ...backupRestore,
    getResourceMetadata: resources.getResourceMetadata,
    getResourceUploadStatus: resources.getResourceUploadStatus,
    getResourceResponse: resources.getResourceResponse,
    getResourceBlob: resources.getResourceBlob,

    uploadPublishImage: (image: Blob) => request<{ url: string }>("/api/v1/publish-images", {
      method: "POST",
      headers: { "Content-Type": image.type },
      body: image,
    }),

    uploadMemoResource: resources.uploadMemoResource,

    claimPosterRender: () => request<{ job: null | { id: string; memoId: string; expectedRevision: number; templateId: string | null; claimToken: string; expiresAt: string } }>("/api/v1/poster-render/claim", { method: "POST", body: "{}" }),
    completePosterRender: (id: string, input: { claimToken: string; document?: import("@edgeever/shared").PosterDocument; errorCode?: "render_failed" | "revision_conflict" | "client_timeout" }) => request<{ job: { status: string } }>(`/api/v1/poster-render/${encodeURIComponent(id)}/complete`, { method: "POST", body: JSON.stringify(input) }),
    uploadMemoResourceParts: resources.uploadMemoResourceParts,

    updateMemo: (
      memoId: string,
      payload: {
        expectedRevision?: number;
        expectedContentHash?: string;
        editSessionId?: string;
        notebookId?: string;
        title?: string;
        isPinned?: boolean;
        contentJson?: TiptapDoc;
        contentMarkdown?: string;
        tags?: string[];
        createdAt?: string;
        updatedAt?: string;
        allowDestructiveOverwrite?: boolean;
      },
    ) =>
      request<MemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    deleteMemo: (memoId: string, options?: { permanent?: boolean }) => {
      const search = new URLSearchParams();

      if (options?.permanent) {
        search.set("permanent", "1");
      }

      const suffix = search.toString() ? `?${search.toString()}` : "";
      return request<{ ok: true }>(`/api/v1/memos/${encodeURIComponent(memoId)}${suffix}`, {
        method: "DELETE",
      });
    },

    restoreMemo: (memoId: string) =>
      request<MemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/restore`, {
        method: "POST",
        body: JSON.stringify({}),
      }),

    duplicateMemo: (memoId: string, payload: { notebookId?: string; title?: string } = {}) =>
      request<MemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/duplicate`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    mergeMemos: (payload: { memoIds: string[]; notebookId?: string; title?: string }) =>
      request<MemoResponse>("/api/v1/memos/merge", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    resetDemo: () =>
      request<{ success: true }>("/api/v1/demo/reset", {
        method: "POST",
      }),
  };
};
