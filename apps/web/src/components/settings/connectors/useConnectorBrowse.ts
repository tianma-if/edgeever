import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ConnectorBrowseItem, ConnectorManifest } from "@edgeever/connectors";
import type { ConnectorRecordSummary, Notebook } from "@edgeever/shared";
import { api } from "@/lib/api";
import { browseConnectorItems, runConnectorBindingNow } from "@/lib/connector-runner";
import { classifySyncOutcome } from "@/lib/connector-setup";
import type { ConnectorFeedbackState } from "./connector-form-helpers";

export type UseConnectorBrowseOptions = {
  manifestById: Map<string, ConnectorManifest>;
  notebooks: Notebook[];
  currentDeviceId: string | null;
  invalidateConnectors: () => Promise<void>;
  onImported?: () => Promise<void>;
  onFeedback: (feedback: ConnectorFeedbackState) => void;
  t: (key: string) => string;
};

export function useConnectorBrowse({
  manifestById,
  notebooks,
  currentDeviceId,
  invalidateConnectors,
  onImported,
  onFeedback,
  t,
}: UseConnectorBrowseOptions) {
  const queryClient = useQueryClient();
  const [browseConnector, setBrowseConnector] = useState<ConnectorRecordSummary | null>(null);
  const [browseQuery, setBrowseQuery] = useState("");
  const [browseParentId, setBrowseParentId] = useState("");
  const [browseItems, setBrowseItems] = useState<ConnectorBrowseItem[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [selectedBrowseIds, setSelectedBrowseIds] = useState<Set<string>>(new Set());
  const [browseNotebookId, setBrowseNotebookId] = useState("");
  const [importingSelected, setImportingSelected] = useState(false);

  const loadBrowseItems = async (
    connector: ConnectorRecordSummary,
    query: string,
    parentId: string,
  ) => {
    const manifest = manifestById.get(connector.providerId);
    if (!manifest) return;
    setBrowseLoading(true);
    setBrowseError(null);
    try {
      const result = await browseConnectorItems(connector, manifest, {
        query: query.trim() || undefined,
        parentId: parentId.trim() || undefined,
        limit: 30,
      });
      setBrowseItems(result.items);
    } catch (error) {
      setBrowseError(error instanceof Error ? error.message : String(error));
    } finally {
      setBrowseLoading(false);
    }
  };

  const openBrowseDialog = (connector: ConnectorRecordSummary) => {
    setBrowseConnector(connector);
    setBrowseQuery("");
    setBrowseParentId("");
    setBrowseItems([]);
    setSelectedBrowseIds(new Set());
    setBrowseNotebookId(connector.bindings[0]?.notebookId ?? notebooks[0]?.id ?? "");
    void loadBrowseItems(connector, "", "");
  };

  const toggleBrowseItem = (id: string, checked: boolean) => {
    setSelectedBrowseIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleImportBrowseSelection = async () => {
    if (!browseConnector || selectedBrowseIds.size === 0 || !browseNotebookId) return;
    const manifest = manifestById.get(browseConnector.providerId);
    if (!manifest) return;
    setImportingSelected(true);
    setBrowseError(null);
    try {
      let targetBinding = browseConnector.bindings.find(
        (item) => item.notebookId === browseNotebookId,
      );
      const createdFreshBinding = !targetBinding;
      if (!targetBinding) {
        const created = await api.createConnectorBinding(browseConnector.id, {
          name: `${browseConnector.name} · ${t("connectors.browse.quickImportBinding")}`,
          direction: "pull",
          notebookId: browseNotebookId,
          defaultTags: [browseConnector.providerId],
          isEnabled: true,
        });
        targetBinding = created.binding;
      }
      const result = await runConnectorBindingNow(browseConnector, targetBinding, manifest, {
        selectedExternalIds: Array.from(selectedBrowseIds),
        deviceId: currentDeviceId,
        triggerType: "manual",
        pullOnly: true,
      });
      const outcome = classifySyncOutcome(result, {
        isInitialSync: createdFreshBinding,
        hadSyncedBefore:
          !createdFreshBinding && Boolean(targetBinding.lastSyncedAt || targetBinding.lastRun),
      });
      const activeConnector = browseConnector;
      setBrowseConnector(null);
      await Promise.all([
        invalidateConnectors(),
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
        queryClient.invalidateQueries({ queryKey: ["memo-connector-links"] }),
        onImported?.(),
      ]);
      onFeedback({
        kind: "sync-result",
        connector: activeConnector,
        binding: targetBinding,
        outcome,
        isInitialSync: createdFreshBinding,
        pullOnly: true,
      });
    } catch (error) {
      setBrowseError(error instanceof Error ? error.message : String(error));
    } finally {
      setImportingSelected(false);
    }
  };

  return {
    browseConnector,
    browseQuery,
    setBrowseQuery,
    browseItems,
    browseLoading,
    browseError,
    selectedBrowseIds,
    browseNotebookId,
    setBrowseNotebookId,
    importingSelected,
    openBrowseDialog,
    closeBrowseDialog: () => setBrowseConnector(null),
    refreshBrowseItems: () =>
      browseConnector && void loadBrowseItems(browseConnector, browseQuery, browseParentId),
    toggleBrowseItem,
    handleImportBrowseSelection,
  };
}
