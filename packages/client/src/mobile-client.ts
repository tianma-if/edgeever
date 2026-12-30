import type {
  AiGenerateInput,
  AiModelCapabilityLimits,
  AiPromptTemplate,
  AiStreamEvent,
  AiTagSuggestionsRequestInput,
  AuthSession,
  LoginInput,
  LoginMfaInput,
  MemoEditSession,
  MemoShare,
  MfaChallenge,
  NotebookUpdateInput,
  TiptapDoc,
  TotpBatchConfirmInput,
  TotpConfirmResponse,
  TotpReauthInput,
  TotpRecoveryCodesResponse,
  TotpSetupResponse,
  TotpSetupVerifyInput,
  TotpStatus,
  TableQueryPage,
  TableQueryRequest,
} from "@edgeever/shared";
import { throwIfAborted } from "./abort-signal";
import { parsePreparedAiGeneration, streamDirectAiGeneration } from "./ai-direct-stream";
import { generateDirectAiTextFetch, parsePreparedTagSuggestions, suggestionsFromDirectText } from "./ai-direct-text";
import { runAiLongGeneration, type AiRunRequest } from "./ai-long-generation";
import { detectAiModelCapabilities } from "./ai-model-capabilities-direct";
import type {
  EdgeEverClientOptions,
  InstanceHealth,
  InstanceRelease,
  ListMemoRevisionsResponse,
  ListMemosResponse,
  ListNotebooksResponse,
  ListTagsResponse,
  ListTemplatesResponse,
  MemoFilterMode,
  MemoResponse,
  MemoShareResponse,
  MemoSortMode,
  MobileSyncBootstrapPage,
  MobileSyncChangesPage,
  NotebookResponse,
  ResourceResponse,
  SyncBootstrapResponse,
  SyncChangesResponse,
} from "./index";
import { ApiRequestError, createRequestTransport } from "./request-transport";
import { createResourceTransfer, MAX_SINGLE_REQUEST_UPLOAD_BYTES } from "./resource-transfer";

export { ApiRequestError, MAX_SINGLE_REQUEST_UPLOAD_BYTES };
export type {
  EdgeEverClientOptions,
  InstanceHealth,
  ListMemosResponse,
  MemoFilterMode,
  MemoSortMode,
  MobileSyncBootstrapPage,
  MobileSyncChangesPage,
  ResourceResponse,
  SyncBootstrapResponse,
  SyncChangesResponse,
};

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

export const isMfaRebindRequiredError = (error: unknown) =>
  error instanceof ApiRequestError && error.status === 403 && error.code === "mfa_rebind_required";

/**
 * Lightweight client for native mobile (Expo / React Native).
 * Keeps direct-to-provider AI streaming and tag suggestions via pure fetch,
 * while excluding Web/Desktop-only agent modules (Vercel AI SDK, companion,
 * infographic agent, discovery, backup restore, plugin store).
 */
export const createMobileEdgeEverClient = (options: EdgeEverClientOptions = {}) => {
  const transport = createRequestTransport(options);
  const { getFetch, send, request, throwRequestError } = transport;
  const resources = createResourceTransfer(transport);

  const modelCatalogFetch = () =>
    options.modelCatalogFetch === null ? undefined : options.modelCatalogFetch ?? globalThis.fetch;

  const providerFetch = (): typeof fetch => async (url, init) => {
    const directFetch = options.providerFetch ?? getFetch();
    return directFetch(url, { ...init, credentials: "omit", redirect: "error" });
  };

  const directAiUnavailable = () => new ApiRequestError(
    "This instance does not support direct AI preparation. Update the instance before using AI.",
    409,
    "ai_direct_unavailable",
  );

  return {
    getInstanceHealth: () => request<InstanceHealth>("/api/health"),

    getInstanceRelease: () => request<InstanceRelease>("/api/release"),

    getSession: (requestOptions?: { signal?: AbortSignal }) =>
      request<AuthSession>("/api/v1/auth/session", requestOptions),

    login: (payload: LoginInput) =>
      request<AuthSession>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    completeMfaLogin: (payload: LoginMfaInput) =>
      request<AuthSession>("/api/v1/auth/login/mfa", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    logout: (requestOptions?: { signal?: AbortSignal }) =>
      request<{ ok: true }>("/api/v1/auth/logout", {
        signal: requestOptions?.signal,
        method: "POST",
        body: JSON.stringify({}),
      }),

    getTotpStatus: () => request<TotpStatus>("/api/v1/auth/totp"),

    startTotpSetup: (payload: TotpReauthInput) =>
      request<TotpSetupResponse>("/api/v1/auth/totp/setup", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    verifyTotpSetup: (payload: TotpSetupVerifyInput) =>
      request<TotpRecoveryCodesResponse>("/api/v1/auth/totp/setup/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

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

    listAiPrompts: (locale?: string) => {
      const search = locale ? `?locale=${encodeURIComponent(locale)}` : "";
      return request<{ prompts: AiPromptTemplate[] }>(`/api/v1/ai/prompts${search}`);
    },

    suggestAiTags: async (payload: AiTagSuggestionsRequestInput, signal?: AbortSignal) => {
      throwIfAborted(signal);
      const { context, response } = await send("/api/v1/ai/tag-suggestions/prepare", {
        method: "POST",
        body: JSON.stringify(payload),
        signal,
      });
      if (response.status === 404 || response.status === 410) throw directAiUnavailable();
      if (!response.ok) await throwRequestError(context, response);
      const prepared = parsePreparedTagSuggestions(await response.json());
      if (!prepared) throw new ApiRequestError("The AI prepare response is invalid", 502, "ai_tag_suggestions_failed");
      throwIfAborted(signal);
      const text = await generateDirectAiTextFetch(prepared, { fetch: providerFetch(), signal });
      return { suggestions: suggestionsFromDirectText(text, prepared) };
    },

    streamAiGeneration: async (
      payload: AiGenerateInput,
      streamOptions: { signal?: AbortSignal; onEvent: (event: AiStreamEvent) => void },
    ) => {
      throwIfAborted(streamOptions.signal);
      const prepare = async (run: AiRunRequest = { segmentation: {} }) => {
        const { context, response } = await send("/api/v1/ai/generate/prepare", {
          method: "POST",
          body: JSON.stringify({ ...payload, ...run, allowUnboundedOutput: true }),
          signal: streamOptions.signal,
        });
        if (response.status === 404 || response.status === 410) throw directAiUnavailable();
        if (!response.ok) await throwRequestError(context, response);
        const parsed = parsePreparedAiGeneration(await response.json());
        if (!parsed) throw new ApiRequestError("The AI prepare response is invalid", 502, "ai_generation_failed");
        return parsed;
      };
      let prepared = await prepare();
      const target = prepared.capabilityTarget;
      const report = (limits: AiModelCapabilityLimits) => target
        ? request(
          `/api/v1/ai/providers/${encodeURIComponent(target.providerConfigId)}/models/${encodeURIComponent(target.modelConfigId)}/capabilities`,
          {
            method: "PUT",
            body: JSON.stringify({
              provider: prepared.provider,
              modelId: prepared.modelId,
              baseUrl: prepared.baseUrl,
              configVersion: target.configVersion,
              ...limits,
            }),
          },
        ).then(() => true, () => false)
        : Promise.resolve(false);
      if (target && prepared.detectCapabilities) {
        const limits = await detectAiModelCapabilities(prepared, providerFetch(), streamOptions.signal, {
          catalogFetch: modelCatalogFetch(),
        });
        const hasLimits = Boolean(limits && (limits.maxOutputTokens || limits.maxInputTokens || limits.contextWindowTokens));
        if (limits && await report(limits) && hasLimits) prepared = await prepare();
      }
      await runAiLongGeneration({
        first: prepared,
        prepare,
        signal: streamOptions.signal,
        onEvent: streamOptions.onEvent,
        stream: (next, onEvent) => streamDirectAiGeneration(next, payload.attachments, {
          fetch: providerFetch(),
          signal: streamOptions.signal,
          onEvent: (event) => { if (event.type !== "start") onEvent(event); },
          onOutputLimit: async (maxOutputTokens) => {
            if (!target) return;
            await report({ maxOutputTokens, maxInputTokens: null, contextWindowTokens: null, source: "provider-error" });
          },
        }),
      });
    },

    listNotebooks: () => request<ListNotebooksResponse>("/api/v1/notebooks"),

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

    listTags: () => request<ListTagsResponse>("/api/v1/tags"),

    getMobileSyncBootstrapPage: (afterId: string | null = null, limit = 100, options?: { tableRecords?: boolean }) => {
      const search = new URLSearchParams({ limit: String(limit) });
      if (afterId) {
        search.set("afterId", afterId);
        search.set("includeMetadata", "0");
      }
      if (options?.tableRecords) search.set("tableRecords", "1");
      return request<MobileSyncBootstrapPage>(`/api/v1/sync/bootstrap?${search.toString()}`);
    },

    getMobileSyncChanges: (cursor: number, limit = 100, options?: { tableRecords?: boolean }) => {
      const search = new URLSearchParams({ cursor: String(cursor), limit: String(limit) });
      if (options?.tableRecords) search.set("tableRecords", "1");
      return request<MobileSyncChangesPage>(`/api/v1/sync/changes?${search.toString()}`);
    },

    listMemos: (params: {
      notebookId?: string | null;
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
      if (params.notebookId) search.set("notebookId", params.notebookId);
      if (params.includeDescendants) search.set("includeDescendants", "1");
      if (params.q?.trim()) search.set("q", params.q.trim());
      if (params.tag?.trim()) search.set("tag", params.tag.trim());
      if (params.trash) search.set("trash", "1");
      if (params.sort) search.set("sort", params.sort);
      if (params.filter && params.filter !== "all") search.set("filter", params.filter);
      if (params.cursor) search.set("cursor", params.cursor);
      if (params.limit) search.set("limit", String(params.limit));
      if (params.includeTotal === false) search.set("includeTotal", "0");
      return request<ListMemosResponse>(`/api/v1/memos?${search.toString()}`);
    },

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

    getMemo: (memoId: string, requestOptions?: { includeDeleted?: boolean; compactTable?: boolean; tableRecords?: boolean }) => {
      const search = new URLSearchParams();
      if (requestOptions?.includeDeleted) search.set("includeDeleted", "1");
      if (requestOptions?.compactTable) search.set("compactTable", "1");
      if (requestOptions?.tableRecords) search.set("tableRecords", "1");
      const suffix = search.toString() ? `?${search.toString()}` : "";
      return request<MemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}${suffix}`);
    },

    queryTableRecords: (memoId: string, payload: TableQueryRequest) =>
      request<TableQueryPage>(`/api/v1/memos/${encodeURIComponent(memoId)}/table/query`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    applyTableOperations: (
      memoId: string,
      payload: { expectedRevision: number; operations: unknown[] },
      requestOptions?: { compactTable?: boolean },
    ) => {
      const suffix = requestOptions?.compactTable ? "?compactTable=1" : "";
      return request<MemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/table/operations${suffix}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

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

    deleteMemo: (memoId: string, requestOptions?: { permanent?: boolean }) => {
      const suffix = requestOptions?.permanent ? "?permanent=1" : "";
      return request<{ ok: true }>(`/api/v1/memos/${encodeURIComponent(memoId)}${suffix}`, {
        method: "DELETE",
      });
    },

    restoreMemo: (memoId: string) =>
      request<MemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/restore`, {
        method: "POST",
        body: JSON.stringify({}),
      }),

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

    mergeMemos: (payload: { memoIds: string[]; notebookId?: string; title?: string }) =>
      request<MemoResponse>("/api/v1/memos/merge", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    createMemoEditSession: (memoId: string) =>
      request<{ editSession: MemoEditSession }>(`/api/v1/memos/${encodeURIComponent(memoId)}/edit-sessions`, {
        method: "POST",
        body: JSON.stringify({}),
      }),

    listMemoRevisions: (memoId: string) =>
      request<ListMemoRevisionsResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/revisions`),

    restoreMemoRevision: (memoId: string, revisionId: string) =>
      request<MemoResponse>(
        `/api/v1/memos/${encodeURIComponent(memoId)}/revisions/${encodeURIComponent(revisionId)}/restore`,
        { method: "POST", body: JSON.stringify({}) },
      ),

    getMemoShare: (memoId: string) =>
      request<MemoShareResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`),

    createMemoShare: (memoId: string) =>
      request<{ share: MemoShare }>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`, {
        method: "POST",
        body: JSON.stringify({}),
      }),

    revokeMemoShare: (memoId: string) =>
      request<{ ok: true }>(`/api/v1/memos/${encodeURIComponent(memoId)}/share`, {
        method: "DELETE",
      }),

    listTemplates: () => request<ListTemplatesResponse>("/api/v1/templates"),

    useTemplate: (templateId: string, notebookId: string, locale?: string, timeZone?: string) =>
      request<MemoResponse>(`/api/v1/templates/${encodeURIComponent(templateId)}/use`, {
        method: "POST",
        body: JSON.stringify({
          notebookId,
          ...(locale ? { locale } : {}),
          ...(timeZone ? { timeZone } : {}),
        }),
      }),

    renameResource: (resourceId: string, filename: string) =>
      request<ResourceResponse>(`/api/v1/resources/${encodeURIComponent(resourceId)}`, {
        method: "PATCH",
        body: JSON.stringify({ filename }),
      }),

    deleteResource: (resourceId: string) =>
      request<{ ok: true }>(`/api/v1/resources/${encodeURIComponent(resourceId)}`, {
        method: "DELETE",
      }),

    getResourceMetadata: resources.getResourceMetadata,
    getResourceUploadStatus: resources.getResourceUploadStatus,
    getResourceBlob: resources.getResourceBlob,
    uploadMemoResource: resources.uploadMemoResource,
    uploadMemoResourceParts: resources.uploadMemoResourceParts,
  };
};

export type MobileEdgeEverClient = ReturnType<typeof createMobileEdgeEverClient>;
