import type { ConnectorManifest } from "@edgeever/connectors";
import type {
  ConnectorBindingSummary,
  ConnectorBrowseResponse,
  ConnectorIngestResponse,
  ConnectorMemoLinkSummary,
  ConnectorPushResponse,
  ConnectorRecordSummary,
} from "@edgeever/shared";
import { api } from "@/lib/api";

export const isDesktopConnectorRuntimeAvailable = () =>
  Boolean(window.edgeeverDesktop?.isAvailable && window.edgeeverDesktop?.pullConnectorLocally);

export const canExecuteConnectorHere = (manifest: ConnectorManifest): boolean => {
  if (isDesktopConnectorRuntimeAvailable()) return manifest.runtimes.includes("desktop");
  return manifest.runtimes.includes("cloudflare") || manifest.runtimes.includes("docker");
};

export const testConnectorConnection = async (
  connector: ConnectorRecordSummary,
  manifest: ConnectorManifest,
): Promise<{ ok: boolean; accountLabel?: string; detail?: string }> => {
  const bridge = window.edgeeverDesktop;
  if (bridge?.isAvailable && bridge.testConnectorLocally && manifest.runtimes.includes("desktop")) {
    const creds = await api.getConnectorDesktopCredentials(connector.id);
    try {
      const result = await bridge.testConnectorLocally({
        providerId: creds.providerId,
        config: creds.config,
        secrets: creds.secrets,
      });
      await api.reportConnectorStatus(connector.id, {
        ok: result.ok,
        accountLabel: result.accountLabel ?? null,
        errorMessage: result.ok ? null : (result.detail ?? "Connection test failed."),
      });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await api.reportConnectorStatus(connector.id, { ok: false, errorMessage: message }).catch(() => {});
      throw error;
    }
  }
  return api.testConnector(connector.id);
};

export const browseConnectorItems = async (
  connector: ConnectorRecordSummary,
  manifest: ConnectorManifest,
  params: { query?: string; parentId?: string; cursor?: string; limit?: number } = {},
): Promise<ConnectorBrowseResponse> => {
  const bridge = window.edgeeverDesktop;
  if (bridge?.isAvailable && bridge.browseConnectorLocally && manifest.runtimes.includes("desktop")) {
    const creds = await api.getConnectorDesktopCredentials(connector.id);
    return bridge.browseConnectorLocally({
      providerId: creds.providerId,
      config: creds.config,
      secrets: creds.secrets,
      params,
    });
  }
  return api.browseConnector(connector.id, params);
};

export const runConnectorBindingNow = async (
  connector: ConnectorRecordSummary,
  binding: ConnectorBindingSummary,
  manifest: ConnectorManifest,
  options: {
    selectedExternalIds?: string[];
    limit?: number;
    deviceId?: string | null;
    triggerType?: "manual" | "scheduled";
    runId?: string;
  } = {},
): Promise<ConnectorIngestResponse> => {
  const bridge = window.edgeeverDesktop;
  if (bridge?.isAvailable && bridge.pullConnectorLocally && manifest.runtimes.includes("desktop")) {
    const creds = await api.getConnectorDesktopCredentials(connector.id);
    const pulled = await bridge.pullConnectorLocally({
      providerId: creds.providerId,
      config: creds.config,
      secrets: creds.secrets,
      bindingConfig: binding.config,
      cursor: options.selectedExternalIds?.length ? null : binding.syncCursor,
      selectedExternalIds: options.selectedExternalIds,
      limit: options.limit,
    });

    // When a scheduled pull finds 0 new items, finish the run directly without touching memo tables.
    if (pulled.documents.length === 0 && options.runId) {
      const { run } = await api.finishConnectorBindingRun(connector.id, binding.id, options.runId, {
        status: "succeeded",
        executorDeviceId: options.deviceId ?? null,
        itemsFetched: 0,
        itemsCreated: 0,
        itemsUpdated: 0,
        itemsSkipped: 0,
        nextCursor: pulled.nextCursor ?? binding.syncCursor,
      });
      return {
        run,
        createdMemoIds: [],
        updatedMemoIds: [],
        skippedCount: 0,
        syncCursor: pulled.nextCursor ?? binding.syncCursor,
      };
    }

    return api.ingestConnectorBindingDocuments(connector.id, binding.id, {
      runId: options.runId,
      triggerType: options.triggerType ?? "manual",
      executorDeviceId: options.deviceId ?? null,
      documents: pulled.documents,
      nextCursor: pulled.nextCursor ?? binding.syncCursor,
    });
  }

  return api.runConnectorBinding(connector.id, binding.id, {
    selectedExternalIds: options.selectedExternalIds,
    limit: options.limit,
  });
};

export const pushMemoViaConnector = async (input: {
  memoId: string;
  title: string;
  markdown: string;
  tags: string[];
  connector: ConnectorRecordSummary;
  manifest: ConnectorManifest;
  existingLink?: ConnectorMemoLinkSummary | null;
  targetExternalId?: string;
  force?: boolean;
  targetConfig?: Record<string, unknown>;
  deviceId?: string | null;
}): Promise<ConnectorPushResponse> => {
  const bridge = window.edgeeverDesktop;
  if (bridge?.isAvailable && bridge.pushConnectorLocally && input.manifest.runtimes.includes("desktop")) {
    const creds = await api.getConnectorDesktopCredentials(input.connector.id);
    const pushed = await bridge.pushConnectorLocally({
      providerId: creds.providerId,
      config: creds.config,
      secrets: creds.secrets,
      params: {
        memoId: input.memoId,
        title: input.title,
        markdown: input.markdown,
        tags: input.tags,
        targetExternalId: input.targetExternalId ?? input.existingLink?.externalId,
        expectedRevision: input.existingLink?.remoteRevision ?? null,
        force: Boolean(input.force),
        targetConfig: input.targetConfig,
      },
    });
    return api.recordMemoConnectorLink(input.memoId, input.connector.id, {
      externalId: pushed.externalId,
      externalUrl: pushed.externalUrl ?? null,
      revision: pushed.revision ?? null,
      updatedAt: pushed.updatedAt ?? null,
      created: pushed.created,
      executorDeviceId: input.deviceId ?? null,
    });
  }

  return api.pushMemoToConnector(input.memoId, input.connector.id, {
    targetExternalId: input.targetExternalId ?? input.existingLink?.externalId,
    force: Boolean(input.force),
    targetConfig: input.targetConfig,
  });
};
