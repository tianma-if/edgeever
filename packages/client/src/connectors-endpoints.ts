import type {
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
} from "@edgeever/shared";
import type { createRequestTransport } from "./request-transport";

export const createConnectorEndpoints = (transport: ReturnType<typeof createRequestTransport>) => {
  const { request } = transport;
  return {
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
