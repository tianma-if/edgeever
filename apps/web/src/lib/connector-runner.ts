import type { ConnectorManifest } from "@edgeever/connectors";
import type {
  ConnectorBindingSummary,
  ConnectorBrowseResponse,
  ConnectorIngestResponse,
  ConnectorMemoLinkSummary,
  ConnectorMemoPullResponse,
  ConnectorPushResponse,
  ConnectorRecordSummary,
} from "@edgeever/shared";
import { api } from "@/lib/api";

export const isDesktopConnectorRuntimeAvailable = () =>
  Boolean(window.edgeeverDesktop?.isAvailable && window.edgeeverDesktop?.pullConnectorLocally);

export const isServerExecutableConnector = (manifest: ConnectorManifest): boolean =>
  manifest.runtimes.includes("cloudflare") && manifest.runtimes.includes("docker");

export const isDesktopOnlyConnector = (manifest: ConnectorManifest): boolean =>
  manifest.runtimes.includes("desktop") && !isServerExecutableConnector(manifest);

export const canExecuteConnectorHere = (manifest: ConnectorManifest): boolean => {
  if (isDesktopConnectorRuntimeAvailable()) return manifest.runtimes.includes("desktop");
  return isServerExecutableConnector(manifest);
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
    pullOnly?: boolean;
    ignoreCursor?: boolean;
  } = {},
): Promise<ConnectorIngestResponse> => {
  const bridge = window.edgeeverDesktop;
  const direction = binding.direction ?? "pull";
  const pullOnly = Boolean(options.pullOnly);
  if (pullOnly && direction === "push") {
    throw new Error("Initial pull-only sync cannot run on a push-only binding.");
  }
  const effectiveDirection = pullOnly && direction === "bidirectional" ? "pull" : direction;
  const effectiveCursor = (options.selectedExternalIds?.length || options.ignoreCursor)
    ? null
    : binding.syncCursor;
  const canRunDesktop = Boolean(
    bridge?.isAvailable
    && manifest.runtimes.includes("desktop")
    && ((effectiveDirection === "push" ? bridge.pushConnectorLocally : bridge.pullConnectorLocally)),
  );

  if (canRunDesktop && bridge) {
    const creds = await api.getConnectorDesktopCredentials(connector.id);

    if (effectiveDirection === "pull") {
      const pulled = await bridge.pullConnectorLocally!({
        providerId: creds.providerId,
        config: creds.config,
        secrets: creds.secrets,
        bindingConfig: binding.config,
        cursor: effectiveCursor,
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
          itemsPushed: 0,
          itemsConflicted: 0,
          nextCursor: pulled.nextCursor ?? binding.syncCursor,
        });
        return {
          run,
          createdMemoIds: [],
          updatedMemoIds: [],
          pushedMemoIds: [],
          conflictedMemoIds: [],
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

    // Push or Bidirectional on desktop
    let activeRunId = options.runId;
    let pullCreatedMemoIds: string[] = [];
    let pullUpdatedMemoIds: string[] = [];
    let pullConflictedMemoIds: string[] = [];
    let pullSkippedCount = 0;
    let nextCursor: string | null = binding.syncCursor;

    if (effectiveDirection === "bidirectional" && bridge.pullConnectorLocally) {
      const pulled = await bridge.pullConnectorLocally({
        providerId: creds.providerId,
        config: creds.config,
        secrets: creds.secrets,
        bindingConfig: binding.config,
        cursor: effectiveCursor,
        selectedExternalIds: options.selectedExternalIds,
        limit: options.limit,
      });
      nextCursor = pulled.nextCursor ?? nextCursor;
      const pullIngest = await api.ingestConnectorBindingDocuments(connector.id, binding.id, {
        runId: activeRunId,
        triggerType: options.triggerType ?? "manual",
        executorDeviceId: options.deviceId ?? null,
        documents: pulled.documents,
        nextCursor,
        keepOpen: true,
      });
      activeRunId = pullIngest.run.id;
      pullCreatedMemoIds = pullIngest.createdMemoIds;
      pullUpdatedMemoIds = pullIngest.updatedMemoIds;
      pullConflictedMemoIds = pullIngest.conflictedMemoIds;
      pullSkippedCount = pullIngest.skippedCount;
    }

    const { candidates } = await api.listConnectorBindingPushCandidates(connector.id, binding.id, {
      limit: options.limit,
    });

    const pushResults: Array<{
      memoId: string;
      externalId?: string | null;
      externalUrl?: string | null;
      revision?: string | null;
      updatedAt?: string | null;
      created?: boolean;
      status: "pushed" | "conflict" | "failed";
      conflictRemoteRevision?: string | null;
      errorMessage?: string | null;
    }> = [];

    for (const candidate of candidates) {
      if (!bridge.pushConnectorLocally) break;
      try {
        const pushed = await bridge.pushConnectorLocally({
          providerId: creds.providerId,
          config: creds.config,
          secrets: creds.secrets,
          params: {
            memoId: candidate.memoId,
            title: candidate.title,
            markdown: candidate.markdown,
            tags: candidate.tags,
            targetExternalId: candidate.externalId ?? undefined,
            expectedRevision: candidate.expectedRevision,
            force: false,
            targetConfig: candidate.targetConfig,
          },
        });
        pushResults.push({
          memoId: candidate.memoId,
          externalId: pushed.externalId,
          externalUrl: pushed.externalUrl ?? null,
          revision: pushed.revision ?? null,
          updatedAt: pushed.updatedAt ?? null,
          created: pushed.created,
          status: "pushed",
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const isConflict = message.includes("modified remotely") || message.includes("connector_push_conflict") || message.includes("conflict");
        pushResults.push({
          memoId: candidate.memoId,
          externalId: candidate.externalId,
          status: isConflict ? "conflict" : "failed",
          errorMessage: message,
        });
      }
    }

    const finalResult = await api.applyConnectorBindingPushResults(connector.id, binding.id, {
      runId: activeRunId,
      triggerType: options.triggerType ?? "manual",
      executorDeviceId: options.deviceId ?? null,
      results: pushResults,
      nextCursor,
    });
    return {
      ...finalResult,
      createdMemoIds: pullCreatedMemoIds,
      updatedMemoIds: pullUpdatedMemoIds,
      conflictedMemoIds: Array.from(new Set([...pullConflictedMemoIds, ...finalResult.conflictedMemoIds])),
      skippedCount: pullSkippedCount,
    };
  }

  return api.runConnectorBinding(connector.id, binding.id, {
    selectedExternalIds: options.selectedExternalIds,
    limit: options.limit,
    ...(pullOnly ? { pullOnly: true } : {}),
    ...(options.ignoreCursor ? { ignoreCursor: true } : {}),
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

export const pullMemoViaConnector = async (input: {
  memoId: string;
  connector: ConnectorRecordSummary;
  manifest: ConnectorManifest;
  existingLink: ConnectorMemoLinkSummary;
  deviceId?: string | null;
}): Promise<ConnectorMemoPullResponse> => {
  const bridge = window.edgeeverDesktop;
  if (bridge?.isAvailable && bridge.pullConnectorLocally && input.manifest.runtimes.includes("desktop")) {
    const creds = await api.getConnectorDesktopCredentials(input.connector.id);
    const pulled = await bridge.pullConnectorLocally({
      providerId: creds.providerId,
      config: creds.config,
      secrets: creds.secrets,
      bindingConfig: {},
      cursor: null,
      selectedExternalIds: [input.existingLink.externalId],
      limit: 1,
    });
    const doc = pulled.documents[0];
    if (!doc) {
      throw new Error("Remote document could not be fetched.");
    }
    return api.applyMemoConnectorPull(input.memoId, input.connector.id, {
      document: doc,
      executorDeviceId: input.deviceId ?? null,
    });
  }

  return api.pullMemoFromConnector(input.memoId, input.connector.id, {
    targetExternalId: input.existingLink.externalId,
    force: true,
  });
};
