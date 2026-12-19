import type { ImportMemosInput, ImportMemosResponse } from "@edgeever/shared/note-import/types";
import type { MemoListScope, NotebookUpdateInput } from "@edgeever/shared";
import type { AiRunRequest } from "./ai-long-generation";
import { throwIfAborted } from "./abort-signal";
import { createBackupRestoreEndpoints } from "./backup-restore-client";
import { ApiRequestError, createRequestTransport, type EdgeEverClientRequestContext } from "./request-transport";
import {
  createResourceTransfer,
  type ResourceUploadProgressOptions,
  type ResourceResponse,
} from "./resource-transfer";
export type { ResourceUploadProgressOptions };

import { createPluginCapabilities } from './plugin-capabilities';
import type {
  CompanionMemory,
  CompanionDiscoverySettings,
  CompanionDiscoverySettingsInput,
  CompanionDiscoveryItem,
  CompanionAction,
  CompanionTurn,
  CompanionTurnInput,
  CompanionTurnResume,
  CompanionEvent,
  CompanionToolExecuteResult,
  ApiToken,
  TokenNotebookAccess,
  TokenNotebookAccessLevel,
  AuthSession,
  LoginInput,
  LoginMfaInput,
  MfaChallenge,
  TotpBatchConfirmInput,
  TotpConfirmResponse,
  TotpReauthInput,
  TotpRecoveryCodesResponse,
  TotpSetupResponse,
  TotpSetupVerifyInput,
  TotpStatus,
  LoginDeviceSession,
  InstanceUser,
  CreatedApiToken,
  JsonBackupRevision,
  BackupState,
  BackupVersion,
  MemoDetail,
  MemoEditSession,
  MemoRevision,
  MemoSummary,
  MemoShare,
  NotebookShare,
  InternalShareRecipient,
  InternalMemoShare,
  InternalNotebookShare,
  SharedWithMeSummary,
  SharedWithMeNotebook,
  SharedWithMeMemoSummary,
  SharedWithMeMemoDetail,
  PublicNotebookShare,
  NotebookSiteUpdate,
  NotebookSiteSearchResult,
  NotebookSiteExclusions,
  NotebookSiteContents,
  MemoNotebookSite,
  NotebookSiteMemoPreview,
  ManagedMemoShare,
  PublicTableForm,
  TableFormSettings,
  TableFormUpdateInput,
  MemoTemplate,
  ScheduledTask,
  ScheduledTaskRun,
  ConnectorBindingDirection,
  ConnectorBindingPushCandidatesResponse,
  ConnectorBindingSummary,
  ConnectorBrowseResponse,
  ConnectorDesktopCredentials,
  ConnectorIngestResponse,
  ConnectorMemoLinkSummary,
  ConnectorMemoPullResponse,
  ConnectorProvidersResponse,
  ConnectorPushResponse,
  ConnectorRecordSummary,
  ConnectorRunSummary,
  ConnectorsListResponse,
  WorkspaceExtension,
  WorkspaceExtensionUpsertInput,
  Notebook,
  Resource,
  ResourceListItem,
  ResourceStorageSummary,
  ObjectStorageSettings,
  AccountNoteProse,
  NoteProsePatch,
  PublicMemoShare,
  TagSummary,
  TiptapDoc,
  AiSettings,
  AiTranscriptionSettings,
  AiProvider,
  AiTranscriptionStandard,
  AiPromptTemplate,
  AiPromptTemplateCreateInput,
  AiModelConfigUpdateInput,
  AiModelCapabilities,
  AiModelCapabilityLimits,
  AiPromptTemplateUpdateInput,
  AiStreamEvent,
  AiGenerateInput,
  InfographicAgentEvent,
  InfographicAgentRequest,
  AiDecisionModelSettings,
  AiDecisionModelSettingsUpdateInput,
  AiNotebookClassificationInput,
  AiPreparedDecisionModel,
  AiTagSuggestionsRequestInput,
  SyncBootstrapResponse,
  SyncChange,
  SyncChangesResponse,
  DeploymentMetadata,
  PluginAiGenerateRequest,
  PluginPublicFetchRequest,
  PluginPublicFetchResponse,
} from "@edgeever/shared";

export { MAX_SINGLE_REQUEST_UPLOAD_BYTES } from "./resource-transfer";
export type { MultipartResourceUploadSource, ResourceResponse, ResourceUploadResponse } from "./resource-transfer";
export { ApiRequestError } from "./request-transport";
export type { ApiResponseDiagnostics, EdgeEverClientRequestContext } from "./request-transport";

export type EdgeEverClientOptions = {
  baseUrl?: string | (() => string);
  token?: string | null | (() => string | null | undefined);
  fetch?: typeof fetch;
  /** @deprecated All AI generation now uses client-direct transport. */
  directAiGeneration?: boolean;
  /** @deprecated Use allowAiServerFallback for browser transports. */
  tryDirectAiGeneration?: boolean;
  /** Web only: retry initial network/CORS failures through the instance. */
  allowAiServerFallback?: boolean;
  /** Used only for the model provider request; defaults to `fetch`. */
  providerFetch?: typeof fetch;
  localDecisionModel?: {
    (action: "prepare"): Promise<AiPreparedDecisionModel>;
    (action: "get" | "save" | "delete", input?: AiDecisionModelSettingsUpdateInput): Promise<
      Omit<AiDecisionModelSettings, "provider" | "baseUrl" | "modelId"> & Partial<AiDecisionModelSettings>
    >;
  };
  /**
   * Reads the public models.dev catalogue when a model service reports no limits (#652);
   * defaults to the global `fetch`, and `null` turns the fallback off.
   */
  modelCatalogFetch?: typeof fetch | null;
  beforeRequest?: (context: EdgeEverClientRequestContext) => void | Promise<void>;
  shouldAttachToken?: (path: string) => boolean;
  onUnauthorized?: (context: EdgeEverClientRequestContext) => void | Promise<void>;
};

export type InstanceHealth = {
  ok: true;
  tableSchemaVersion?: number;
  tableViewLayouts?: string[];
  tableCapabilities?: string[];
  name: string;
  runtime?: string | null;
  containerImageSource?: "official-ghcr" | "custom" | "unknown" | string | null;
  authMode?: string | null;
  build?: string | null;
  deployment?: DeploymentMetadata | null;
  deploymentVersionCreatedAt?: string | null;
  /** Self-hosted images only: when the container image was built. */
  buildCreatedAt?: string | null;
  /** Self-hosted images only: how the container image was built, not how it was deployed. */
  buildProvenance?: DeploymentMetadata | null;
  migration?: string | null;
  storage?: {
    database?: "d1" | "sqlite" | string | null;
    resources?: "r2" | "filesystem" | "s3" | string | null;
  } | null;
  objectStorageProvider?: "builtin" | "s3" | "unknown" | string | null;
};

export type InstanceRelease = {
  version: string;
  changes: Record<string, readonly string[]>;
};

export type MemoFilterMode = "all" | "tagged" | "untagged" | "pinned";
export type MemoSortMode = "updated-desc" | "updated-asc" | "created-desc" | "created-asc" | "title-asc" | "title-desc";

export type ListNotebooksResponse = {
  notebooks: Notebook[];
};

export type ListMemosResponse = {
  memos: MemoSummary[];
  totalCount?: number;
  nextCursor: string | null;
};

export type ListMemoRevisionsResponse = {
  revisions: MemoRevision[];
};

export type ListResourcesResponse = {
  resources: ResourceListItem[];
  summary: ResourceStorageSummary;
};

export type ListTagsResponse = {
  tags: TagSummary[];
};

export type ListApiTokensResponse = {
  apiTokens: ApiToken[];
  availableScopes: string[];
};

export type ApiTokenUpdateResponse = {
  apiToken: ApiToken;
};

export type InstanceStorageUsageResponse = {
  summary: ResourceStorageSummary;
  users: { userId: string; summary: ResourceStorageSummary }[];
};

export type ListUsersResponse = {
  users: InstanceUser[];
};

export type UserResponse = {
  user: InstanceUser;
};

export type ListLoginDeviceSessionsResponse = {
  sessions: LoginDeviceSession[];
};

export type ObjectStorageSettingsResponse = {
  settings: ObjectStorageSettings;
  externalSettings?: ObjectStorageSettings | null;
};

export type MemoResponse = {
  memo: MemoDetail;
};

export type ListTemplatesResponse = {
  templates: MemoTemplate[];
};

export type TemplateResponse = {
  template: MemoTemplate;
};

export type ListScheduledTasksResponse = {
  tasks: ScheduledTask[];
};

export type ListWorkspaceExtensionsResponse = {
  extensions: WorkspaceExtension[];
};

export type WorkspaceExtensionResponse = {
  extension: WorkspaceExtension;
};

export type ScheduledTaskResponse = {
  task: ScheduledTask;
};

export type ScheduledTaskRunResponse = {
  run: ScheduledTaskRun;
};

export type ScheduledTaskRunsResponse = {
  runs: ScheduledTaskRun[];
  totalCount: number;
  nextOffset: number | null;
};

export type ScheduledTaskRunHistoryItem = ScheduledTaskRun & {
  taskName: string;
  pluginId: string;
  ownerPluginId: string | null;
  pluginScheduleKey: string | null;
};

export type ScheduledTaskRunHistoryResponse = {
  runs: ScheduledTaskRunHistoryItem[];
  totalCount: number;
  nextOffset: number | null;
};

export type MemoShareResponse = {
  share: MemoShare | null;
};

export type ListMemoSharesResponse = {
  shares: ManagedMemoShare[];
  nextOffset: number | null;
};

export type PublicMemoShareResponse = {
  share: PublicMemoShare;
};

export type NotebookResponse = {
  notebook: Notebook;
};

export type MarkdownExportPage = {
  memos: MemoDetail[];
  resources: Resource[];
  totalCount?: number;
  nextOffset: number | null;
  nextCursor?: string | null;
};

export type JsonBackupPage = MarkdownExportPage & {
  revisions: JsonBackupRevision[];
};

export type AiProviderCreatePayload = {
  provider: AiProvider;
  displayName: string;
  baseUrl: string;
  apiKey: string;
  isEnabled: boolean;
  initialModelId?: string;
  customHeaders?: Record<string, string> | null;
};

export type AiProviderUpdatePayload = {
  provider: AiProvider;
  displayName: string;
  baseUrl: string;
  apiKey?: string;
  isEnabled: boolean;
  customHeaders?: Record<string, string> | null;
};

export type AiTranscriptionProviderCreatePayload = {
  provider: AiTranscriptionStandard;
  displayName: string;
  baseUrl: string;
  apiKey: string;
  isEnabled: boolean;
  initialModelId?: string;
};

export type AiTranscriptionProviderUpdatePayload = {
  provider: AiTranscriptionStandard;
  displayName: string;
  baseUrl: string;
  apiKey?: string;
  isEnabled: boolean;
};

/** @deprecated Use SyncBootstrapResponse; kept for mobile source compatibility. */
export type MobileSyncBootstrapPage = SyncBootstrapResponse;

/** @deprecated Use SyncChange; kept for mobile source compatibility. */
export type MobileSyncChange = SyncChange;

/** @deprecated Use SyncChangesResponse; kept for mobile source compatibility. */
export type MobileSyncChangesPage = SyncChangesResponse;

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

export type { SyncBootstrapResponse, SyncChangesResponse };

export const createEdgeEverClient = (options: EdgeEverClientOptions = {}) => {
  const transport = createRequestTransport(options);
  const { getFetch, send, request, throwRequestError } = transport;
  const resources = createResourceTransfer(transport);
  const backupRestore = createBackupRestoreEndpoints(transport, resources);
  // models.dev allows any origin, so it is read directly, never through the model relay (#652).
  const modelCatalogFetch = () => options.modelCatalogFetch === null ? undefined : options.modelCatalogFetch ?? globalThis.fetch;
  const providerFetch = (): typeof fetch => async (url, init) => {
    const directFetch = options.providerFetch ?? getFetch();
    if (!options.allowAiServerFallback) return directFetch(url, { ...init, credentials: "omit", redirect: "error" });
    const { fetchAiWithServerFallback } = await import("./ai-provider-relay");
    return fetchAiWithServerFallback(url, init, directFetch, async target => {
      const { response } = await send("/api/v1/ai/provider-relay", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "x-edgeever-ai-target": target.url,
          "x-edgeever-ai-method": target.method,
          "x-edgeever-ai-headers": JSON.stringify(Object.fromEntries(target.headers)),
        },
        body: target.method === "GET" ? undefined : await target.arrayBuffer(),
        signal: target.signal,
      });
      return response;
    });
  };
  const requestPluginPublic = async (input: PluginPublicFetchRequest, signal?: AbortSignal): Promise<PluginPublicFetchResponse> => {
    const { context, response } = await send("/api/v1/plugins/network/fetch", {
      method: "POST",
      body: JSON.stringify(input),
      signal,
    });
    const upstreamStatus = response.headers.get("x-edgeever-upstream-status");
    if (!response.ok || !upstreamStatus) await throwRequestError(context, response, "Public network request failed");
    const status = Number(upstreamStatus);
    if (!Number.isInteger(status) || status < 100 || status > 599) throw new Error("Invalid public network response status");
    const headers: Record<string, string> = {};
    for (const [key, value] of response.headers) {
      const prefix = "x-edgeever-upstream-header-";
      if (key.startsWith(prefix)) headers[key.slice(prefix.length)] = value;
    }
    return {
      url: input.url,
      status,
      statusText: decodeURIComponent(response.headers.get("x-edgeever-upstream-status-text") ?? ""),
      headers,
      body: await response.arrayBuffer(),
    };
  };

  const requestArrayBuffer = async (path: string) => {
    const { context, response } = await send(path, undefined, { setJsonContentType: false });
    if (!response.ok) await throwRequestError(context, response, "Binary download failed");
    return response.arrayBuffer();
  };

  const runPreparedCompanion = async (
    prepared: import("@edgeever/shared").CompanionPreparedTurn,
    streamOptions: { signal?: AbortSignal; onEvent: (event: CompanionEvent) => void },
  ) => {
    const { streamDirectCompanion } = await import("./companion-direct-stream");
    const turnId = prepared.turn.id;
    await streamDirectCompanion(prepared, {
      fetch: providerFetch(),
      signal: streamOptions.signal,
      onEvent: streamOptions.onEvent,
      executeTool: (body) => request<CompanionToolExecuteResult>(
        `/api/v1/companion/turns/${encodeURIComponent(turnId)}/tools`,
        { method: "POST", body: JSON.stringify(body), signal: streamOptions.signal },
      ),
      checkpoint: (body) => request(
        `/api/v1/companion/turns/${encodeURIComponent(turnId)}/checkpoint`,
        { method: "POST", body: JSON.stringify(body), signal: streamOptions.signal },
      ),
      complete: (body) => request<{ turn: CompanionTurn }>(
        `/api/v1/companion/turns/${encodeURIComponent(turnId)}/complete`,
        { method: "POST", body: JSON.stringify(body), signal: streamOptions.signal },
      ),
    });
  };

  const directAiUnavailable = () => new ApiRequestError(
    "This instance does not support direct AI preparation. Update the instance before using AI.",
    409,
    "ai_direct_unavailable",
  );

  const runCompanionDirect = async (
    preparePath: string,
    payload: unknown,
    streamOptions: { signal?: AbortSignal; onEvent: (event: CompanionEvent) => void },
  ) => {
    throwIfAborted(streamOptions.signal);
    const { context, response } = await send(preparePath, {
      method: "POST", body: JSON.stringify(payload), signal: streamOptions.signal,
    });
    if (response.status === 404 || response.status === 410) throw directAiUnavailable();
    if (!response.ok) await throwRequestError(context, response);
    const { parsePreparedCompanion } = await import("./companion-direct-stream");
    const prepared = parsePreparedCompanion(await response.json());
    if (!prepared) throw new ApiRequestError("The companion prepare response is invalid", 502, "companion_failed");
    await runPreparedCompanion(prepared, streamOptions);
  };

  const runDirectAi = async <T, P>(args: {
    signal?: AbortSignal;
    prepare: () => Promise<P | null>;
    run: (prepared: P) => Promise<T>;
  }): Promise<T> => {
    throwIfAborted(args.signal);
    const prepared = await args.prepare();
    if (prepared == null) throw directAiUnavailable();
    throwIfAborted(args.signal);
    return args.run(prepared);
  };

  const localDecision = options.localDecisionModel;
  const localSettings = async (action: "get" | "save" | "delete", input?: AiDecisionModelSettingsUpdateInput) => {
    const { AI_DECISION_MODEL_PROVIDER_PRESETS, AiDecisionModelSettingsUpdateSchema } = await import("@edgeever/shared");
    const { id, baseUrl, modelId } = AI_DECISION_MODEL_PROVIDER_PRESETS.typesafe;
    const saved = await localDecision!(action, input && AiDecisionModelSettingsUpdateSchema.parse(input));
    return { provider: id, baseUrl, modelId, ...saved };
  };

  const prepareDecisionModel = async (signal?: AbortSignal): Promise<AiPreparedDecisionModel> => {
    const { parsePreparedDecisionModel } = await import("./decision-model-direct");
    const prepared = parsePreparedDecisionModel(localDecision ? await localDecision("prepare").catch(error => {
      const code = String(error).includes("decision_model_not_configured")
        ? "decision_model_not_configured" : "decision_model_credentials_unavailable";
      throw new ApiRequestError("Desktop decision model unavailable.", 409, code);
    }) : await request("/api/v1/ai/decision-model/prepare", {
      method: "POST", body: "{}", signal,
    }));
    if (!prepared) throw new ApiRequestError("Invalid decision model configuration.", 502, "decision_model_prepare_invalid");
    return prepared;
  };

  const pluginCapabilities = createPluginCapabilities(request, requestPluginPublic);

  return {
    fetchAiProvider: providerFetch(),
    getInstanceHealth: () => request<InstanceHealth>("/api/health"),
    ...pluginCapabilities,
    pluginAi: {
      status: pluginCapabilities.pluginAi.status,
      generate: async (input: PluginAiGenerateRequest & { signal?: AbortSignal }) => {
        const { signal, ...payload } = input;
        return runDirectAi({
          signal,
          prepare: async () => {
            const { context, response } = await send("/api/v1/plugins/ai/generate/prepare", {
              method: "POST", body: JSON.stringify(payload), signal,
            });
            if (response.ok) {
              const { parsePreparedAiText } = await import("./ai-direct-generate");
              const prepared = parsePreparedAiText(await response.json());
              if (!prepared) throw new ApiRequestError("The AI prepare response is invalid", 502, "plugin_ai_failed");
              return prepared;
            }
            if (response.status !== 404) await throwRequestError(context, response);
            return null;
          },
          run: async (prepared) => {
            const { generateDirectAiText } = await import("./ai-direct-generate");
            return { text: await generateDirectAiText(prepared, { fetch: providerFetch(), signal }) };
          },
        });
      },
    },

    getInstanceRelease: () => request<InstanceRelease>("/api/release"),

    getSession: (options?: { signal?: AbortSignal }) => request<AuthSession>("/api/v1/auth/session", options),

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
    updateNotebookShare: (id: string, input: { passwordProtected: boolean }) =>
      request<{ share: NotebookShare }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share`, { method: "PATCH", body: JSON.stringify(input) }),
    listNotebookShares: () => request<{ shares: NotebookShare[] }>("/api/v1/notebook-shares"),
    getNotebookShare: (id: string) => request<{ share: NotebookShare | null }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share`),
    createNotebookShare: (id: string) => request<{ share: NotebookShare }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share`, { method: "POST" }),
    revokeNotebookShare: (id: string) => request<{ ok: true }>(`/api/v1/notebooks/${encodeURIComponent(id)}/share`, { method: "DELETE" }),

    listInternalShareRecipients: (q?: string) =>
      request<{ recipients: InternalShareRecipient[] }>(`/api/v1/internal-shares/recipients${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    listMemoInternalShares: (memoId: string) =>
      request<{ shares: InternalMemoShare[] }>(`/api/v1/memos/${encodeURIComponent(memoId)}/internal-shares`),
    createMemoInternalShare: (memoId: string, input: { userId?: string; username?: string }) =>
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
    createNotebookInternalShare: (notebookId: string, input: { userId?: string; username?: string }) =>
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
    getSharedWithMeMemo: (memoId: string) =>
      request<{ memo: SharedWithMeMemoDetail }>(`/api/v1/shared-with-me/memos/${encodeURIComponent(memoId)}`),

    getPublicMemoShare: (token: string) =>
      request<PublicMemoShareResponse>(`/api/public/shares/${encodeURIComponent(token)}`),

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

    unlockPublicMemoShare: (token: string, password: string) =>
      request<{ ok: true }>(`/api/public/shares/${encodeURIComponent(token)}/unlock`, {
        method: "POST",
        body: JSON.stringify({ password }),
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

    getAiSettings: (locale?: string) => {
      const search = locale ? `?locale=${encodeURIComponent(locale)}` : "";
      return request<AiSettings>(`/api/v1/ai/settings${search}`);
    },

    getAiTranscriptionSettings: () =>
      request<AiTranscriptionSettings>("/api/v1/ai/transcription-settings"),

    createAiTranscriptionProvider: (payload: AiTranscriptionProviderCreatePayload) =>
      request<AiTranscriptionSettings>("/api/v1/ai/transcription-providers", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    updateAiTranscriptionProvider: (providerId: string, payload: AiTranscriptionProviderUpdatePayload) =>
      request<AiTranscriptionSettings>(`/api/v1/ai/transcription-providers/${encodeURIComponent(providerId)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),

    deleteAiTranscriptionProvider: (providerId: string) =>
      request<AiTranscriptionSettings>(`/api/v1/ai/transcription-providers/${encodeURIComponent(providerId)}`, {
        method: "DELETE",
      }),

    addAiTranscriptionModel: (providerId: string, payload: { modelId: string; displayName?: string }) =>
      request<AiTranscriptionSettings>(`/api/v1/ai/transcription-providers/${encodeURIComponent(providerId)}/models`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    deleteAiTranscriptionModel: (providerId: string, modelConfigId: string) =>
      request<AiTranscriptionSettings>(
        `/api/v1/ai/transcription-providers/${encodeURIComponent(providerId)}/models/${encodeURIComponent(modelConfigId)}`,
        { method: "DELETE" },
      ),

    updateDefaultAiTranscriptionModel: (modelConfigId: string | null) =>
      request<AiTranscriptionSettings>("/api/v1/ai/transcription-default-model", {
        method: "PUT",
        body: JSON.stringify({ modelConfigId }),
      }),

    prepareNoteResourceTranscription: (memoId: string, resourceId: string, signal?: AbortSignal) =>
      request<{ baseUrl: string; modelId: string; apiKey: string; resourceId: string; filename: string }>(
        `/api/v1/memos/${encodeURIComponent(memoId)}/resources/${encodeURIComponent(resourceId)}/transcription-target`,
        { method: "POST", signal },
      ),

    getAiTranscriptionDirectCredential: (providerId: string, signal?: AbortSignal) =>
      request<{ apiKey: string }>(
        `/api/v1/ai/transcription-providers/${encodeURIComponent(providerId)}/direct-credential`,
        { method: "POST", signal },
      ),

    createAiProvider: (payload: AiProviderCreatePayload) =>
      request<AiSettings>("/api/v1/ai/providers", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    updateAiProvider: (providerConfigId: string, payload: AiProviderUpdatePayload) =>
      request<AiSettings>(`/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),

    deleteAiProvider: (providerConfigId: string) =>
      request<AiSettings>(`/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}`, {
        method: "DELETE",
      }),

    testAiProvider: async (providerConfigId: string, payload: { modelId: string; provider?: AiProvider; baseUrl?: string; apiKey?: string; customHeaders?: Record<string, string> }) => {
      const prepared = await request<import("@edgeever/shared").AiPreparedTextGeneration>(`/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}/direct-credential`, { method: "POST", body: JSON.stringify(payload) });
      const { generateDirectAiText } = await import("./ai-direct-generate");
      const text = await generateDirectAiText({ ...prepared, system: "Follow the user instruction exactly.", prompt: "Reply with only: OK", maxOutputTokens: 16 }, { fetch: providerFetch(), signal: AbortSignal.timeout(20_000) });
      return { ok: true, response: text.trim() };
    },
    discoverAiProviderModels: async (providerConfigId: string) => {
      const prepared = await request<{ provider: AiProvider; baseUrl: string; apiKey: string; requestHeaders?: Record<string, string> }>(`/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}/direct-credential`, { method: "POST", body: "{}" });
      const { discoverAiModels } = await import("./ai-provider-direct");
      return { models: await discoverAiModels(prepared, providerFetch()) };
    },

    addAiModel: (providerConfigId: string, payload: { modelId: string; displayName?: string }) =>
      request<AiSettings>(`/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}/models`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    /** Omitted fields keep their value; `null` restores the default budget. */
    updateAiModel: (providerConfigId: string, modelConfigId: string, payload: AiModelConfigUpdateInput) =>
      request<AiSettings>(`/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}/models/${encodeURIComponent(modelConfigId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    deleteAiModel: (providerConfigId: string, modelConfigId: string) =>
      request<AiSettings>(`/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}/models/${encodeURIComponent(modelConfigId)}`, {
        method: "DELETE",
      }),

    updateDefaultAiModel: (modelConfigId: string | null) =>
      request<AiSettings>("/api/v1/ai/default-model", {
        method: "PUT",
        body: JSON.stringify({ modelConfigId }),
      }),

    listAiPrompts: (locale?: string) => {
      const search = locale ? `?locale=${encodeURIComponent(locale)}` : "";
      return request<{ prompts: AiPromptTemplate[] }>(`/api/v1/ai/prompts${search}`);
    },

    createAiPrompt: (payload: AiPromptTemplateCreateInput) =>
      request<{ prompt: AiPromptTemplate }>("/api/v1/ai/prompts", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    updateAiPrompt: (
      promptId: string,
      payload: AiPromptTemplateUpdateInput,
    ) =>
      request<{ prompt: AiPromptTemplate }>(`/api/v1/ai/prompts/${encodeURIComponent(promptId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    deleteAiPrompt: (promptId: string) =>
      request<{ ok: true }>(`/api/v1/ai/prompts/${encodeURIComponent(promptId)}`, {
        method: "DELETE",
      }),

    restoreDefaultAiPrompts: (locale?: string) => {
      const search = locale ? `?locale=${encodeURIComponent(locale)}` : "";
      return request<{ prompts: AiPromptTemplate[]; restoredCount: number }>(`/api/v1/ai/prompts/restore-defaults${search}`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    },

    suggestAiTags: (payload: AiTagSuggestionsRequestInput, signal?: AbortSignal) =>
      runDirectAi({
        signal,
        prepare: async () => {
          const { context, response } = await send("/api/v1/ai/tag-suggestions/prepare", {
            method: "POST", body: JSON.stringify(payload), signal,
          });
          if (response.ok) {
            const { parsePreparedTagSuggestions } = await import("./ai-direct-generate");
            const prepared = parsePreparedTagSuggestions(await response.json());
            if (!prepared) throw new ApiRequestError("The AI prepare response is invalid", 502, "ai_tag_suggestions_failed");
            return prepared;
          }
          if (response.status !== 404) await throwRequestError(context, response);
          return null;
        },
        run: async (prepared) => {
          const { generateDirectAiText, suggestionsFromDirectText } = await import("./ai-direct-generate");
          const text = await generateDirectAiText(prepared, { fetch: providerFetch(), signal });
          return { suggestions: suggestionsFromDirectText(text, prepared) };
        },
      }),

    getDecisionModelSettings: () => localDecision ? localSettings("get") : request<AiDecisionModelSettings>("/api/v1/ai/decision-model/settings"),

    deleteDecisionModelSettings: () => localDecision ? localSettings("delete") :
      request<AiDecisionModelSettings>("/api/v1/ai/decision-model/settings", { method: "DELETE" }),

    updateDecisionModelSettings: (payload: AiDecisionModelSettingsUpdateInput) =>
      localDecision ? localSettings("save", payload) : request<AiDecisionModelSettings>("/api/v1/ai/decision-model/settings", {
        method: "PUT", body: JSON.stringify(payload),
      }),

    testDecisionModelSettings: async (signal?: AbortSignal) => {
      signal ??= AbortSignal.timeout(20_000);
      const prepared = await prepareDecisionModel(signal);
      const { testDecisionModelConnectionDirect } = await import("./decision-model-direct");
      return testDecisionModelConnectionDirect(prepared, { fetch: providerFetch(), signal });
    },

    classifyNotebookWithDecisionModel: (input: AiNotebookClassificationInput, signal?: AbortSignal) => {
      const requestSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(60_000)])
        : AbortSignal.timeout(60_000);
      return runDirectAi({
        signal: requestSignal,
        prepare: () => prepareDecisionModel(requestSignal),
        run: async (prepared) => {
          const { classifyNotebookWithDecisionModelDirect } = await import("./decision-model-direct");
          return classifyNotebookWithDecisionModelDirect(prepared, input, { fetch: providerFetch(), signal: requestSignal });
        },
      });
    },

    listCompanionMemories: () => request<{ memories: CompanionMemory[] }>("/api/v1/companion/memories"),
    getCompanionDiscoverySettings: () => request<{ settings: CompanionDiscoverySettings }>("/api/v1/companion/discovery/settings"),
    saveCompanionDiscoverySettings: (input: CompanionDiscoverySettingsInput) => request<{ settings: CompanionDiscoverySettings }>("/api/v1/companion/discovery/settings", { method: "PUT", body: JSON.stringify(input) }),
    listCompanionDiscoveries: () => request<{ items: CompanionDiscoveryItem[] }>("/api/v1/companion/discovery"),
    checkCompanionDiscoveries: (locale: string, signal?: AbortSignal) =>
      runDirectAi({
        signal,
        prepare: async () => {
          const { context, response } = await send(
            `/api/v1/companion/discovery/check/prepare?locale=${encodeURIComponent(locale)}`,
            { method: "POST", body: "{}", signal },
          );
          if (response.ok) {
            const { parsePreparedDiscovery } = await import("./ai-direct-generate");
            const prepared = parsePreparedDiscovery(await response.json());
            if (!prepared) throw new ApiRequestError("The companion prepare response is invalid", 502, "companion_failed");
            return prepared;
          }
          if (response.status !== 404) await throwRequestError(context, response);
          return null;
        },
        run: async (prepared) => {
          if (prepared.quiet) return { items: prepared.items };
          const { generateDirectDiscoveryOutput } = await import("./ai-direct-generate");
          const output = await generateDirectDiscoveryOutput(prepared, { fetch: providerFetch(), signal });
          return request<{ items: CompanionDiscoveryItem[] }>("/api/v1/companion/discovery/check/complete", {
            method: "POST", body: JSON.stringify({ turnId: prepared.turnId, output }), signal,
          });
        },
      }),
    acknowledgeCompanionDiscovery: (id: string, dismiss = false) => request<{ ok: true }>(`/api/v1/companion/discovery/${encodeURIComponent(id)}/${dismiss ? "dismiss" : "seen"}`, { method: "POST", body: "{}" }),
    rememberCompanionDiscoveryFeedback: (id: string) => request<{ ok: true }>(`/api/v1/companion/discovery/${encodeURIComponent(id)}/feedback`, { method: "POST", body: "{}" }),
    listCompanionActions: () => request<{ actions: CompanionAction[] }>("/api/v1/companion/actions"),
    applyCompanionAction: (id: string) => request<{ action: CompanionAction }>(`/api/v1/companion/actions/${encodeURIComponent(id)}/apply`, { method: "POST", body: "{}" }),
    dismissCompanionAction: (id: string) => request<{ action: CompanionAction }>(`/api/v1/companion/actions/${encodeURIComponent(id)}/dismiss`, { method: "POST", body: "{}" }),
    saveCompanionMemory: (content: string, sourceTurnId?: string) => request<{ memory: CompanionMemory }>("/api/v1/companion/memories", {
      method: "POST", body: JSON.stringify({ content, sourceTurnId }),
    }),
    updateCompanionMemory: (memory: CompanionMemory, content: string) => request<{ memory: CompanionMemory }>(`/api/v1/companion/memories/${encodeURIComponent(memory.id)}`, {
      method: "PATCH", body: JSON.stringify({ content, version: memory.version }),
    }),
    forgetCompanionMemory: (memory: CompanionMemory) => request<{ ok: true }>(`/api/v1/companion/memories/${encodeURIComponent(memory.id)}?version=${memory.version}`, { method: "DELETE" }),
    listCompanionTurns: () => request<{ turns: CompanionTurn[] }>("/api/v1/companion/turns"),
    getCompanionTurn: (id: string) => request<{ turn: CompanionTurn }>(`/api/v1/companion/turns/${encodeURIComponent(id)}`),
    cancelCompanionTurn: (id: string) => request<{ ok: true }>(`/api/v1/companion/turns/${encodeURIComponent(id)}/cancel`, { method: "POST", body: "{}" }),
    resumeCompanionTurn: async (id: string, payload: CompanionTurnResume = {}, options: { signal?: AbortSignal; onEvent: (event: CompanionEvent) => void }) => {
      await runCompanionDirect(`/api/v1/companion/turns/${encodeURIComponent(id)}/resume/prepare`, payload, options);
    },
    clearCompanionHistory: () => request<{ ok: true }>("/api/v1/companion/history", { method: "DELETE" }),
    uploadCompanionAttachment: (attachment: { filename: string; mediaType: string; base64Data: string }) =>
      request<{ attachment: { id: string; filename: string; mediaType: string; byteLength: number; expiresAt: string } }>(
        "/api/v1/companion/attachments",
        { method: "POST", body: JSON.stringify(attachment) },
      ),
    exportCompanion: () => request<{ version: 2; controls: { useMemory: boolean; learningEnabled: boolean }; exportedAt: string; memories: CompanionMemory[]; turns: CompanionTurn[]; actions: CompanionAction[] }>("/api/v1/companion/export"),
    importCompanionMemories: (memories: { content: string; kind?: "explicit" | "inferred" }[], controls?: { useMemory: boolean; learningEnabled: boolean }) => request<{ memories: CompanionMemory[] }>("/api/v1/companion/import-memories", {
      method: "POST", body: JSON.stringify({ version: 2, memories, controls }),
    }),
    streamCompanion: async (payload: CompanionTurnInput, streamOptions: { signal?: AbortSignal; onEvent: (event: CompanionEvent) => void }) => {
      await runCompanionDirect("/api/v1/companion/turns/prepare", payload, streamOptions);
    },

    streamInfographicAgent: async (payload: InfographicAgentRequest, streamOptions: { signal?: AbortSignal; onEvent: (event: InfographicAgentEvent) => void }) => {
      const prepared = await request<import("@edgeever/shared").AiPreparedTextGeneration>("/api/v1/ai/infographic-agent/prepare", {
        method: "POST", body: JSON.stringify(payload), signal: streamOptions.signal,
      });
      const { runInfographicAgent } = await import("./infographic-direct");
      const { createClientAiModel } = await import("./ai-model");
      await runInfographicAgent({ input: payload, model: createClientAiModel({ ...prepared, fetch: providerFetch() }),
        signal: streamOptions.signal ?? new AbortController().signal, onEvent: streamOptions.onEvent });
    },

    streamAiGeneration: async (payload: AiGenerateInput, streamOptions: { signal?: AbortSignal; onEvent: (event: AiStreamEvent) => void }) => {
      throwIfAborted(streamOptions.signal);
      const { parsePreparedAiGeneration, streamDirectAiGeneration } = await import("./ai-direct-stream");
      const prepare = async (run: AiRunRequest = { segmentation: {} }) => {
        const { context, response } = await send("/api/v1/ai/generate/prepare", {
          // This client can send a request without an output limit when none is known, and can run
          // a long task in parts or continue a cut-off result (#652).
          method: "POST", body: JSON.stringify({ ...payload, ...run, allowUnboundedOutput: true }), signal: streamOptions.signal,
        });
        if (response.status === 404 || response.status === 410) throw directAiUnavailable();
        if (!response.ok) await throwRequestError(context, response);
        const parsed = parsePreparedAiGeneration(await response.json());
        if (!parsed) throw new ApiRequestError("The AI prepare response is invalid", 502, "ai_generation_failed");
        return parsed;
      };
      let prepared = await prepare();
      // Reporting and detecting are separate: a fresh cache is not read again, but a limit learned
      // from a provider error is still reported so a cached value that is too high gets corrected.
      const target = prepared.capabilityTarget;
      const report = (limits: AiModelCapabilityLimits) => target
        ? request(`/api/v1/ai/providers/${encodeURIComponent(target.providerConfigId)}/models/${encodeURIComponent(target.modelConfigId)}/capabilities`, {
          method: "PUT",
          body: JSON.stringify({
            provider: prepared.provider,
            modelId: prepared.modelId,
            baseUrl: prepared.baseUrl,
            configVersion: target.configVersion,
            ...limits,
          }),
        }).then(() => true, () => false)
        : Promise.resolve(false);
      if (target && prepared.detectCapabilities) {
        // The instance has no fresh limits for this model: read them from the provider once,
        // save them for every client, and prepare again so this request already uses them.
        const { detectAiModelCapabilities } = await import("./ai-model-capabilities-direct");
        const limits = await detectAiModelCapabilities(prepared, providerFetch(), streamOptions.signal, { catalogFetch: modelCatalogFetch() });
        const hasLimits = Boolean(limits && (limits.maxOutputTokens || limits.maxInputTokens || limits.contextWindowTokens));
        if (limits && await report(limits) && hasLimits) prepared = await prepare();
      }
      const { runAiLongGeneration } = await import("./ai-long-generation");
      await runAiLongGeneration({
        first: prepared,
        prepare,
        signal: streamOptions.signal,
        onEvent: streamOptions.onEvent,
        stream: (next, onEvent) => streamDirectAiGeneration(next, payload.attachments, {
          fetch: providerFetch(),
          signal: streamOptions.signal,
          // The run reports one start for all of its requests.
          onEvent: (event) => { if (event.type !== "start") onEvent(event); },
          onOutputLimit: async (maxOutputTokens) => {
            if (!target) return;
            await report({ maxOutputTokens, maxInputTokens: null, contextWindowTokens: null, source: "provider-error" });
          },
        }),
      });
    },

    /** Read a saved model's limits from its provider and store them on the instance (#652). */
    detectAiModelCapabilities: async (providerConfigId: string, modelConfigId: string, modelId: string, signal?: AbortSignal) => {
      const credential = await request<{ provider: AiProvider; baseUrl: string; apiKey: string; configVersion: string }>(
        `/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}/direct-credential`,
        { method: "POST", body: JSON.stringify({ modelId }), signal },
      );
      const { detectAiModelCapabilities } = await import("./ai-model-capabilities-direct");
      const limits = await detectAiModelCapabilities({ ...credential, modelId }, providerFetch(), signal, { catalogFetch: modelCatalogFetch() });
      if (!limits) return null;
      return request<{ detectedCapabilities: AiModelCapabilities | null }>(
        `/api/v1/ai/providers/${encodeURIComponent(providerConfigId)}/models/${encodeURIComponent(modelConfigId)}/capabilities`,
        {
          method: "PUT",
          body: JSON.stringify({ provider: credential.provider, modelId, baseUrl: credential.baseUrl, configVersion: credential.configVersion, ...limits }),
          signal,
        },
      );
    },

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

    createApiToken: (payload: { name: string; scopes: string[]; expiresAt?: string | null; notebookAccess?: TokenNotebookAccess[] | null; notebookAccessLevel?: TokenNotebookAccessLevel }) =>
      request<CreatedApiToken>("/api/v1/api-tokens", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    updateApiToken: (tokenId: string, payload: { name?: string; scopes?: string[]; expiresAt?: string | null; notebookAccess?: TokenNotebookAccess[] | null; notebookAccessLevel?: TokenNotebookAccessLevel }) =>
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

    listScheduledTasks: (executorDeviceId?: string) => {
      const search = new URLSearchParams();
      if (executorDeviceId) search.set("executorDeviceId", executorDeviceId);
      const suffix = search.size > 0 ? `?${search.toString()}` : "";
      return request<ListScheduledTasksResponse>(`/api/v1/scheduled-tasks${suffix}`);
    },

    listWorkspaceExtensions: () => request<ListWorkspaceExtensionsResponse>("/api/v1/workspace-extensions"),

    upsertWorkspaceExtension: (extensionId: string, payload: WorkspaceExtensionUpsertInput) =>
      request<WorkspaceExtensionResponse>(
        `/api/v1/workspace-extensions/${encodeURIComponent(extensionId)}`,
        { method: "PUT", body: JSON.stringify(payload) },
      ),

    deleteWorkspaceExtension: (extensionId: string) =>
      request<WorkspaceExtensionResponse>(
        `/api/v1/workspace-extensions/${encodeURIComponent(extensionId)}`,
        { method: "DELETE" },
      ),

    listScheduledTaskRunHistory: (offset = 0, limit = 50) => {
      const search = new URLSearchParams({ offset: String(offset), limit: String(limit) });
      return request<ScheduledTaskRunHistoryResponse>(`/api/v1/scheduled-task-runs?${search.toString()}`);
    },

    listPluginScheduledTasks: (pluginId: string) => request<ListScheduledTasksResponse>(
      `/api/v1/scheduled-tasks/plugin/${encodeURIComponent(pluginId)}`,
    ),

    upsertPluginScheduledTask: (payload: {
      pluginId: string;
      scheduleKey: string;
      name: string;
      commandId: string;
      cronExpression: string;
      timezone: string;
      executorDeviceId: string;
      missedRunPolicy?: "run-once" | "skip";
      isEnabled?: boolean;
    }) => request<ScheduledTaskResponse>("/api/v1/scheduled-tasks/plugin-upsert", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

    deletePluginScheduledTask: (pluginId: string, scheduleKey: string) => request<{ ok: true }>(
      `/api/v1/scheduled-tasks/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(scheduleKey)}`,
      { method: "DELETE" },
    ),

    createScheduledTask: (payload: {
      name: string;
      taskType: "plugin-command";
      taskPayload: { pluginId: string; commandId: string };
      cronExpression: string;
      timezone: string;
      executorDeviceId: string;
      missedRunPolicy?: "run-once" | "skip";
      isEnabled?: boolean;
    }) => request<ScheduledTaskResponse>("/api/v1/scheduled-tasks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

    updateScheduledTask: (taskId: string, payload: {
      name?: string;
      taskPayload?: { pluginId: string; commandId: string };
      cronExpression?: string;
      timezone?: string;
      executorDeviceId?: string;
      missedRunPolicy?: "run-once" | "skip";
      isEnabled?: boolean;
    }) => request<ScheduledTaskResponse>(`/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

    deleteScheduledTask: (taskId: string) => request<{ ok: true }>(
      `/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}`,
      { method: "DELETE" },
    ),

    listScheduledTaskRuns: (taskId: string, offset = 0, limit = 50) => {
      const search = new URLSearchParams({ offset: String(offset), limit: String(limit) });
      return request<ScheduledTaskRunsResponse>(
        `/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}/runs?${search.toString()}`,
      );
    },

    claimScheduledTaskRun: (taskId: string, payload: {
      scheduledFor: string;
      executorDeviceId: string;
    }) => request<ScheduledTaskRunResponse>(
      `/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}/runs/claim`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

    finishScheduledTaskRun: (taskId: string, runId: string, payload: {
      executorDeviceId: string;
      status: "succeeded" | "failed";
      errorMessage?: string | null;
    }) => request<ScheduledTaskRunResponse>(
      `/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}/runs/${encodeURIComponent(runId)}/finish`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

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

    getMemoShare: (memoId: string) =>
      request<MemoShareResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`),

    listMemoShares: (offset = 0, limit = 50) =>
      request<ListMemoSharesResponse>(`/api/v1/memo-shares?offset=${offset}&limit=${limit}`),

    createMemoShare: (memoId: string) =>
      request<{ share: MemoShare }>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`, {
        method: "POST",
        body: JSON.stringify({}),
      }),

    updateMemoShare: (memoId: string, payload: { passwordProtected?: boolean; password?: string; slug?: string | null; showUpdatedAt?: boolean; showBranding?: boolean; expiresAt?: string | null }) =>
      request<{ share: MemoShare }>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    openTablePage: (memoId: string, recordId: string) =>
      request<{ memo: MemoDetail }>(`/api/v1/memos/${encodeURIComponent(memoId)}/table/page`, {
        method: "POST", body: JSON.stringify({ recordId }),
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

    revokeMemoShare: (memoId: string) =>
      request<{ ok: true }>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`, { method: "DELETE" }),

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

    downloadGithubPluginAsset: (
      owner: string,
      repository: string,
      releaseTag: string,
      assetName: "manifest.json" | "main.js" | "styles.css",
    ) => requestArrayBuffer(
      `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/releases/${encodeURIComponent(releaseTag)}/assets/${encodeURIComponent(assetName)}`,
    ),

    downloadGithubPluginAssetById: (
      owner: string,
      repository: string,
      assetId: string,
      assetName: "manifest.json" | "main.js" | "styles.css",
    ) => requestArrayBuffer(
      `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/assets/${encodeURIComponent(assetId)}/${encodeURIComponent(assetName)}`,
    ),

    getGithubPluginRepositoryManifest: async (owner: string, repository: string) => {
      const path = `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/manifest`;
      const { context, response } = await send(path, undefined, { setJsonContentType: false });
      if (!response.ok) await throwRequestError(context, response, "GitHub plugin manifest request failed");
      return response.text();
    },

    getGithubPluginLatestManifest: async (owner: string, repository: string) => {
      const path = `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/latest-manifest`;
      const { context, response } = await send(path, undefined, { setJsonContentType: false });
      if (!response.ok) await throwRequestError(context, response, "GitHub plugin latest-release manifest request failed");
      return response.text();
    },

    getCommunityPluginRegistry: async () => {
      const { context, response } = await send("/api/v1/plugins/community-registry", undefined, { setJsonContentType: false });
      if (response.status === 404) return null;
      if (!response.ok) await throwRequestError(context, response, "Community registry request failed");
      return {
        bytes: await response.arrayBuffer(),
        signatureBase64: response.headers.get("x-edgeever-community-registry-signature") ?? "",
      };
    },

    getCommunityPluginStats: async () => {
      const { context, response } = await send("/api/v1/plugins/community-stats", undefined, { setJsonContentType: false });
      if (response.status === 404) return null;
      if (!response.ok) await throwRequestError(context, response, "Community plugin stats request failed");
      return response.json() as Promise<unknown>;
    },

    getGithubPluginSubmissionMetadata: async (owner: string, repository: string, releaseTag: string) => {
      const path = `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/releases/tags/${encodeURIComponent(releaseTag)}/submission-metadata`;
      const { context, response } = await send(path, undefined, { setJsonContentType: false });
      if (response.status === 404) return null;
      if (!response.ok) await throwRequestError(context, response, "GitHub plugin submission metadata request failed");
      return response.json() as Promise<{
        licenseSpdx: string | null;
        sourceRevision: string | null;
      }>;
    },

    getGithubPluginRelease: async (owner: string, repository: string, releaseTag: string) => {
      const path = `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/releases/tags/${encodeURIComponent(releaseTag)}`;
      const { context, response } = await send(path, undefined, { setJsonContentType: false });
      if (response.status === 404) return null;
      if (!response.ok) await throwRequestError(context, response, "GitHub plugin release request failed");
      return response.json() as Promise<{
        tag_name: string;
        draft: boolean;
        assets: Array<{
          id: number;
          name: string;
          size: number;
          url: string;
          browser_download_url: string;
          digest?: string;
        }>;
      }>;
    },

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
      }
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

    listConnectorProviders: () =>
      request<ConnectorProvidersResponse>("/api/v1/connectors/providers"),

    listConnectors: () =>
      request<ConnectorsListResponse>("/api/v1/connectors"),

    createConnector: (payload: {
      providerId: string;
      name: string;
      config?: Record<string, unknown>;
      secrets?: Record<string, string>;
      isEnabled?: boolean;
    }) =>
      request<{ connector: ConnectorRecordSummary }>("/api/v1/connectors", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    updateConnector: (
      connectorId: string,
      payload: {
        name?: string;
        config?: Record<string, unknown>;
        secrets?: Record<string, string>;
        isEnabled?: boolean;
      },
    ) =>
      request<{ connector: ConnectorRecordSummary }>(`/api/v1/connectors/${encodeURIComponent(connectorId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),

    deleteConnector: (connectorId: string) =>
      request<{ deleted: true }>(`/api/v1/connectors/${encodeURIComponent(connectorId)}`, {
        method: "DELETE",
      }),

    testConnector: (connectorId: string) =>
      request<{ ok: boolean; accountLabel?: string; detail?: string }>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/test`,
        { method: "POST", body: "{}" },
      ),

    reportConnectorStatus: (
      connectorId: string,
      payload: { ok: boolean; accountLabel?: string | null; errorMessage?: string | null },
    ) =>
      request<{ ok: true }>(`/api/v1/connectors/${encodeURIComponent(connectorId)}/status`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    getConnectorDesktopCredentials: (connectorId: string) =>
      request<ConnectorDesktopCredentials>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/desktop-credentials`,
        { method: "POST", body: "{}" },
      ),

    browseConnector: (
      connectorId: string,
      payload: { query?: string; parentId?: string; cursor?: string; limit?: number } = {},
    ) =>
      request<ConnectorBrowseResponse>(`/api/v1/connectors/${encodeURIComponent(connectorId)}/browse`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    createConnectorBinding: (
      connectorId: string,
      payload: {
        name: string;
        direction?: ConnectorBindingDirection;
        notebookId: string;
        config?: Record<string, unknown>;
        defaultTags?: string[];
        scheduleCron?: string | null;
        scheduleTimezone?: string;
        executorDeviceId?: string | null;
        missedRunPolicy?: "run-once" | "skip";
        isEnabled?: boolean;
      },
    ) =>
      request<{ binding: ConnectorBindingSummary }>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    updateConnectorBinding: (
      connectorId: string,
      bindingId: string,
      payload: {
        name?: string;
        direction?: ConnectorBindingDirection;
        notebookId?: string;
        config?: Record<string, unknown>;
        defaultTags?: string[];
        syncCursor?: string | null;
        scheduleCron?: string | null;
        scheduleTimezone?: string;
        executorDeviceId?: string | null;
        missedRunPolicy?: "run-once" | "skip";
        isEnabled?: boolean;
      },
    ) =>
      request<{ binding: ConnectorBindingSummary }>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings/${encodeURIComponent(bindingId)}`,
        { method: "PATCH", body: JSON.stringify(payload) },
      ),

    deleteConnectorBinding: (connectorId: string, bindingId: string) =>
      request<{ deleted: true }>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings/${encodeURIComponent(bindingId)}`,
        { method: "DELETE" },
      ),

    runConnectorBinding: (
      connectorId: string,
      bindingId: string,
      payload: { selectedExternalIds?: string[]; limit?: number; pullOnly?: boolean; ignoreCursor?: boolean } = {},
    ) =>
      request<ConnectorIngestResponse>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings/${encodeURIComponent(bindingId)}/run`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    claimConnectorBindingRun: (
      connectorId: string,
      bindingId: string,
      payload: { scheduledFor: string; executorDeviceId: string },
    ) =>
      request<{ run: ConnectorRunSummary }>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings/${encodeURIComponent(bindingId)}/claim`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    ingestConnectorBindingDocuments: (
      connectorId: string,
      bindingId: string,
      payload: {
        runId?: string;
        triggerType?: "manual" | "scheduled";
        executorDeviceId?: string | null;
        documents: import("@edgeever/connectors").ConnectorDocument[];
        nextCursor?: string | null;
        keepOpen?: boolean;
      },
    ) =>
      request<ConnectorIngestResponse>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings/${encodeURIComponent(bindingId)}/ingest`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    listConnectorBindingPushCandidates: (
      connectorId: string,
      bindingId: string,
      options: { limit?: number } = {},
    ) => {
      const query = options.limit ? `?limit=${encodeURIComponent(String(options.limit))}` : "";
      return request<ConnectorBindingPushCandidatesResponse>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings/${encodeURIComponent(bindingId)}/push-candidates${query}`,
      );
    },

    applyConnectorBindingPushResults: (
      connectorId: string,
      bindingId: string,
      payload: {
        runId?: string;
        triggerType?: "manual" | "scheduled";
        executorDeviceId?: string | null;
        results: Array<{
          memoId: string;
          externalId?: string | null;
          externalUrl?: string | null;
          revision?: string | null;
          updatedAt?: string | null;
          created?: boolean;
          status: "pushed" | "conflict" | "failed";
          conflictRemoteRevision?: string | null;
          errorMessage?: string | null;
        }>;
        nextCursor?: string | null;
      },
    ) =>
      request<ConnectorIngestResponse>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings/${encodeURIComponent(bindingId)}/push-results`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    finishConnectorBindingRun: (
      connectorId: string,
      bindingId: string,
      runId: string,
      payload: {
        status: "succeeded" | "failed";
        executorDeviceId?: string | null;
        itemsFetched?: number;
        itemsCreated?: number;
        itemsUpdated?: number;
        itemsSkipped?: number;
        itemsPushed?: number;
        itemsConflicted?: number;
        nextCursor?: string | null;
        errorMessage?: string | null;
      },
    ) =>
      request<{ run: ConnectorRunSummary }>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/bindings/${encodeURIComponent(bindingId)}/runs/${encodeURIComponent(runId)}/finish`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    listConnectorRuns: (connectorId: string) =>
      request<{ runs: ConnectorRunSummary[] }>(
        `/api/v1/connectors/${encodeURIComponent(connectorId)}/runs`,
      ),

    listMemoConnectorLinks: (memoId: string) =>
      request<{ links: ConnectorMemoLinkSummary[] }>(
        `/api/v1/memos/${encodeURIComponent(memoId)}/connector-links`,
      ),

    pushMemoToConnector: (
      memoId: string,
      connectorId: string,
      payload: { targetExternalId?: string; force?: boolean; targetConfig?: Record<string, unknown> } = {},
    ) =>
      request<ConnectorPushResponse>(
        `/api/v1/memos/${encodeURIComponent(memoId)}/connectors/${encodeURIComponent(connectorId)}/push`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    recordMemoConnectorLink: (
      memoId: string,
      connectorId: string,
      payload: {
        externalId: string;
        externalUrl?: string | null;
        revision?: string | null;
        updatedAt?: string | null;
        created?: boolean;
        executorDeviceId?: string | null;
      },
    ) =>
      request<ConnectorPushResponse>(
        `/api/v1/memos/${encodeURIComponent(memoId)}/connectors/${encodeURIComponent(connectorId)}/link`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    pullMemoFromConnector: (
      memoId: string,
      connectorId: string,
      payload: { targetExternalId?: string; force?: boolean } = {},
    ) =>
      request<ConnectorMemoPullResponse>(
        `/api/v1/memos/${encodeURIComponent(memoId)}/connectors/${encodeURIComponent(connectorId)}/pull`,
        { method: "POST", body: JSON.stringify(payload) },
      ),

    applyMemoConnectorPull: (
      memoId: string,
      connectorId: string,
      payload: {
        document: import("@edgeever/connectors").ConnectorDocument;
        executorDeviceId?: string | null;
      },
    ) =>
      request<ConnectorMemoPullResponse>(
        `/api/v1/memos/${encodeURIComponent(memoId)}/connectors/${encodeURIComponent(connectorId)}/pull-apply`,
        { method: "POST", body: JSON.stringify(payload) },
      ),
  };
};
