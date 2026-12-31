import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { PluginNotificationInput, PluginPanelOpenOptions } from "@edgeever/plugin-api";
import { api, getOrCreateClientDeviceId } from "@/lib/api";
import { isBrowserOffline } from "@/lib/network-status";
import { guardedPollInterval } from "@/lib/poll-guard";
import { createPluginAiAdapter, formatPluginLocalAgentError } from "@/lib/plugins/plugin-ai-adapter";
import { createPluginCatalogAdapter } from "@/lib/plugins/plugin-catalog-sync";
import { EdgeEverPluginHost, type RegisteredPluginPanel, type RegisteredPluginSidebarView } from "@/lib/plugins/plugin-host";
import { loadResolvedPluginMarketplace } from "@/lib/plugins/plugin-marketplace";
import { PluginNoticeManager } from "@/lib/plugins/plugin-notice-toast";
import { createPluginScheduleAdapter } from "@/lib/plugins/plugin-schedule-adapter";
import { createDesktopAgentSessionsAdapter } from "@/lib/plugins/plugin-agent-sessions-adapter";
import { createDesktopWindowMaterialAdapter } from "@/lib/plugins/plugin-window-material-adapter";
import { hasAcknowledgedPluginTrustWarning } from "@/lib/plugins/plugin-trust";
import { updateOfficialMarketplacePlugins } from "@/lib/plugins/plugin-updates";
import { createPublicNetworkAdapter } from "@/lib/plugins/public-network-adapter";
import type { EdgeEverRepository } from "@/lib/repository";
import { useDesktopConnectorScheduler } from "./useDesktopConnectorScheduler";
import { usePluginMarketplaceCache } from "./usePluginMarketplaceCache";

export type PluginNavigationRequest = {
  id: number;
  noteId: string;
  search?: string;
  heading?: string | null;
};

const ACTIVE_SIDEBAR_VIEW_STORAGE_PREFIX = "edgeever.plugin-sidebar-view.v1";

const readPreferredSidebarViewKey = (scope: string): string | null => {
  try {
    const value = window.localStorage.getItem(`${ACTIVE_SIDEBAR_VIEW_STORAGE_PREFIX}:${scope}`);
    return value?.trim() ? value : null;
  } catch {
    return null;
  }
};

const writePreferredSidebarViewKey = (scope: string, key: string | null) => {
  try {
    const storageKey = `${ACTIVE_SIDEBAR_VIEW_STORAGE_PREFIX}:${scope}`;
    if (key) window.localStorage.setItem(storageKey, key);
    else window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
};

type UseWorkspacePluginHostOptions = {
  repository: EdgeEverRepository;
  localDataScope: string;
  demoMode: boolean;
  queryClient: QueryClient;
  t: (key: string) => string;
  onOpenWorkspacePluginPanel?: () => void;
  onWorkspacePluginPanelClosed?: () => void;
  onOpenPluginSidebarView?: () => void;
};

export const useWorkspacePluginHost = ({
  repository,
  localDataScope,
  demoMode,
  queryClient,
  t,
  onOpenWorkspacePluginPanel,
  onWorkspacePluginPanelClosed,
  onOpenPluginSidebarView,
}: UseWorkspacePluginHostOptions) => {
  const [pendingCatalogTrustPluginIds, setPendingCatalogTrustPluginIds] = useState<string[]>([]);
  const pluginNoticeManager = useMemo(() => new PluginNoticeManager(), []);
  const pluginNotices = useSyncExternalStore(
    pluginNoticeManager.subscribe,
    pluginNoticeManager.getSnapshot,
    pluginNoticeManager.getSnapshot,
  );
  useEffect(() => () => {
    pluginNoticeManager.dispose();
  }, [pluginNoticeManager]);
  const scheduledTaskDeviceId = useMemo(
    () => window.edgeeverDesktop?.isAvailable ? getOrCreateClientDeviceId() : null,
    [],
  );
  const pluginScheduleAdapter = useMemo(() => scheduledTaskDeviceId
    ? createPluginScheduleAdapter(scheduledTaskDeviceId, () =>
        queryClient.invalidateQueries({ queryKey: ["scheduled-tasks"] }))
    : undefined, [queryClient, scheduledTaskDeviceId]);
  const pluginPublicNetworkAdapter = useMemo(() => createPublicNetworkAdapter(api.pluginNetwork, {
    desktop: window.edgeeverDesktop?.isAvailable ? window.edgeeverDesktop : undefined,
  }), []);
  const pluginAiAdapter = useMemo(() => createPluginAiAdapter(api.pluginAi, {
    formatError: (code, adapterId) => formatPluginLocalAgentError(code, adapterId, (key) => t(key)),
  }), [t]);
  const pluginCatalogAdapter = useMemo(() => demoMode ? undefined : createPluginCatalogAdapter(), [demoMode]);
  const pluginWindowMaterialAdapter = useMemo(
    () => createDesktopWindowMaterialAdapter(window.edgeeverDesktop),
    [],
  );
  const pluginAgentSessionsAdapter = useMemo(
    () => createDesktopAgentSessionsAdapter(window.edgeeverDesktop),
    [],
  );

  const pluginHost = useMemo(() => new EdgeEverPluginHost({
    repository,
    scope: localDataScope,
    aiAdapter: pluginAiAdapter,
    agentSessionsAdapter: pluginAgentSessionsAdapter,
    publicNetworkAdapter: pluginPublicNetworkAdapter,
    onNotice: (message) => {
      pluginNoticeManager.push(message);
    },
    scheduleAdapter: pluginScheduleAdapter,
    catalogAdapter: pluginCatalogAdapter,
    windowMaterialAdapter: pluginWindowMaterialAdapter,
    onWorkspaceChanged: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["memo"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
        queryClient.invalidateQueries({ queryKey: ["tags"] }),
        queryClient.invalidateQueries({ queryKey: ["templates"] }),
        queryClient.invalidateQueries({ queryKey: ["resources"] }),
      ]);
    },
  }), [
    localDataScope,
    pluginAiAdapter,
    pluginAgentSessionsAdapter,
    pluginCatalogAdapter,
    pluginNoticeManager,
    pluginPublicNetworkAdapter,
    pluginScheduleAdapter,
    pluginWindowMaterialAdapter,
    queryClient,
    repository,
  ]);

  const [pluginHostReady, setPluginHostReady] = useState(false);
  const pluginHostSnapshot = useSyncExternalStore(pluginHost.subscribe, pluginHost.getSnapshot, pluginHost.getSnapshot);

  useEffect(() => {
    let active = true;
    setPluginHostReady(false);
    void pluginHost.activateEnabled().then((pendingTrustPluginIds) => {
      if (!active) return;
      setPluginHostReady(true);
      if (pendingTrustPluginIds.length > 0) setPendingCatalogTrustPluginIds(pendingTrustPluginIds);
    }).catch(() => {
      if (active) setPluginHostReady(false);
    });
    return () => {
      active = false;
      void pluginHost.dispose();
    };
  }, [pluginHost]);

  useEffect(() => {
    if (!pluginHostReady) return;
    let active = true;
    let running = false;
    let lastCheckedAt = Number.NEGATIVE_INFINITY;
    const updateOfficialPlugins = async () => {
      if (!active || running || document.visibilityState === "hidden" || isBrowserOffline()) return;
      running = true;
      try {
        const pendingTrustPluginIds = await pluginHost.syncFromCatalog();
        if (active && pendingTrustPluginIds.length > 0 && !hasAcknowledgedPluginTrustWarning()) {
          setPendingCatalogTrustPluginIds(pendingTrustPluginIds);
        }
        await pluginHost.refreshStaleManifests().catch(() => undefined);
        // Catalog enable/disable changes remain immediate on focus. Only the
        // release/package update lookup is throttled.
        if (Date.now() - lastCheckedAt < 5 * 60_000) return;
        lastCheckedAt = Date.now();
        const marketplace = await loadResolvedPluginMarketplace();
        await updateOfficialMarketplacePlugins(pluginHost, marketplace.entries);
        const firstResolutionError = Object.entries(marketplace.resolutionErrors)[0];
        if (firstResolutionError) {
          console.error(`Official plugin ${firstResolutionError[0]} update resolution failed.`, firstResolutionError[1]);
        }
      } catch (error) {
        console.error("Official plugin update check failed.", error);
      } finally {
        running = false;
      }
    };
    const handleFocus = () => { void updateOfficialPlugins(); };
    const intervalId = window.setInterval(() => void updateOfficialPlugins(), 30 * 60_000);
    window.addEventListener("focus", handleFocus);
    void updateOfficialPlugins();
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [pluginHost, pluginHostReady]);

  usePluginMarketplaceCache({ enabled: pluginHostReady, host: pluginHost });

  const scheduledTasksQuery = useQuery({
    queryKey: ["scheduled-tasks", scheduledTaskDeviceId],
    queryFn: () => api.listScheduledTasks(scheduledTaskDeviceId ?? undefined),
    enabled: Boolean(scheduledTaskDeviceId && pluginHostReady),
    staleTime: 60_000,
    refetchInterval: (query) => guardedPollInterval(5 * 60_000, query.state.error),
    retry: false,
  });

  const runningScheduledTaskIdsRef = useRef(new Set<string>());
  const runnableScheduledTasks = useMemo(() => {
    const commandKeys = new Set(pluginHostSnapshot.commands.map((command) => `${command.pluginId}\0${command.id}`));
    return (scheduledTasksQuery.data?.tasks ?? []).filter((task) =>
      commandKeys.has(`${task.taskPayload.pluginId}\0${task.taskPayload.commandId}`));
  }, [pluginHostSnapshot.commands, scheduledTasksQuery.data?.tasks]);

  useEffect(() => {
    if (!scheduledTaskDeviceId || !scheduledTasksQuery.data?.tasks) return;
    const interrupted = scheduledTasksQuery.data.tasks.filter((task) =>
      task.lastRun?.status === "running" && !runningScheduledTaskIdsRef.current.has(task.id));
    if (interrupted.length === 0) return;
    void Promise.all(interrupted.map((task) => api.finishScheduledTaskRun(task.id, task.lastRun!.id, {
      executorDeviceId: scheduledTaskDeviceId,
      status: "failed",
      errorMessage: "The desktop app stopped before the scheduled task completed.",
    }).catch(() => null))).then(() => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["scheduled-tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["scheduled-task-run-history"] }),
      ]);
    });
  }, [queryClient, scheduledTaskDeviceId, scheduledTasksQuery.data?.tasks]);

  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.isAvailable || !scheduledTaskDeviceId || !pluginHostReady) return;
    void bridge.syncScheduledTasks(runnableScheduledTasks).catch(() => {});
  }, [pluginHostReady, runnableScheduledTasks, scheduledTaskDeviceId]);

  useEffect(() => () => {
    void window.edgeeverDesktop?.syncScheduledTasks([]).catch(() => {});
  }, []);

  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.isAvailable || !scheduledTaskDeviceId || !pluginHostReady) return;
    return bridge.onScheduledTask(async ({ task, scheduledFor }) => {
      if (task.executorDeviceId !== scheduledTaskDeviceId || runningScheduledTaskIdsRef.current.has(task.id)) return;
      runningScheduledTaskIdsRef.current.add(task.id);
      let runId: string | null = null;
      try {
        const claimed = await api.claimScheduledTaskRun(task.id, {
          scheduledFor,
          executorDeviceId: scheduledTaskDeviceId,
        });
        runId = claimed.run.id;
        if (task.taskType !== "plugin-command") throw new Error("Unsupported scheduled task type.");
        await pluginHost.runCommand(task.taskPayload.pluginId, task.taskPayload.commandId);
        await api.finishScheduledTaskRun(task.id, runId, {
          executorDeviceId: scheduledTaskDeviceId,
          status: "succeeded",
        });
      } catch (error) {
        if (runId) {
          await api.finishScheduledTaskRun(task.id, runId, {
            executorDeviceId: scheduledTaskDeviceId,
            status: "failed",
            errorMessage: error instanceof Error ? error.message : String(error),
          }).catch(() => {});
        }
      } finally {
        runningScheduledTaskIdsRef.current.delete(task.id);
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: ["scheduled-tasks"] }),
          queryClient.invalidateQueries({ queryKey: ["scheduled-task-run-history"] }),
        ]);
      }
    });
  }, [pluginHost, pluginHostReady, queryClient, scheduledTaskDeviceId]);

  useDesktopConnectorScheduler({
    enabled: Boolean(scheduledTaskDeviceId && !demoMode),
    deviceId: scheduledTaskDeviceId,
  });

  const [requestedPluginPanel, setRequestedPluginPanel] = useState<{
    panel: RegisteredPluginPanel;
    options?: PluginPanelOpenOptions;
  } | null>(null);
  const [activeWorkspacePluginPanel, setActiveWorkspacePluginPanel] = useState<{
    panel: RegisteredPluginPanel;
    options?: PluginPanelOpenOptions;
  } | null>(null);
  const onOpenWorkspacePluginPanelRef = useRef(onOpenWorkspacePluginPanel);
  const onWorkspacePluginPanelClosedRef = useRef(onWorkspacePluginPanelClosed);
  const onOpenPluginSidebarViewRef = useRef(onOpenPluginSidebarView);
  onOpenWorkspacePluginPanelRef.current = onOpenWorkspacePluginPanel;
  onWorkspacePluginPanelClosedRef.current = onWorkspacePluginPanelClosed;
  onOpenPluginSidebarViewRef.current = onOpenPluginSidebarView;
  const [preferredSidebarViewKey, setPreferredSidebarViewKey] = useState<string | null>(() =>
    readPreferredSidebarViewKey(localDataScope),
  );
  useEffect(() => {
    setPreferredSidebarViewKey(readPreferredSidebarViewKey(localDataScope));
  }, [localDataScope]);

  const selectPluginSidebarView = useCallback((view: Pick<RegisteredPluginSidebarView, "pluginId" | "id">) => {
    const key = `${view.pluginId}:${view.id}`;
    setPreferredSidebarViewKey(key);
    writePreferredSidebarViewKey(localDataScope, key);
    onOpenPluginSidebarViewRef.current?.();
  }, [localDataScope]);

  const closePluginSidebarView = useCallback(() => {
    setPreferredSidebarViewKey(null);
    writePreferredSidebarViewKey(localDataScope, null);
  }, [localDataScope]);

  const sidebarViews = pluginHostSnapshot.sidebarViews;
  const activeSidebarView = useMemo(
    () => (preferredSidebarViewKey
      ? sidebarViews.find((view) => `${view.pluginId}:${view.id}` === preferredSidebarViewKey) ?? null
      : null),
    [preferredSidebarViewKey, sidebarViews],
  );
  const activeSidebarViewKey = activeSidebarView ? `${activeSidebarView.pluginId}:${activeSidebarView.id}` : null;

  useEffect(() => {
    if (!pluginHostReady || !preferredSidebarViewKey) return;
    if (!sidebarViews.some((view) => `${view.pluginId}:${view.id}` === preferredSidebarViewKey)) {
      setPreferredSidebarViewKey(null);
      writePreferredSidebarViewKey(localDataScope, null);
    }
  }, [localDataScope, pluginHostReady, preferredSidebarViewKey, sidebarViews]);

  useEffect(() => pluginHost.setSidebarViewAdapter({
    openSidebarView(pluginId, viewId) {
      selectPluginSidebarView({ pluginId, id: viewId });
    },
    closeSidebarView() {
      closePluginSidebarView();
    },
  }), [closePluginSidebarView, pluginHost, selectPluginSidebarView]);
  const [activePluginNotification, setActivePluginNotification] = useState<{
    pluginId: string;
    input: PluginNotificationInput;
  } | null>(null);
  const pluginNavigationRequestIdRef = useRef(0);
  const [pluginNavigationRequest, setPluginNavigationRequest] = useState<PluginNavigationRequest | null>(null);

  useEffect(() => pluginHost.setPanelAdapter({
    openPanel(pluginId, panelId, options) {
      const panel = pluginHost.getSnapshot().panels.find((candidate) =>
        candidate.pluginId === pluginId && candidate.id === panelId);
      if (!panel) throw new Error("Plugin panel is not registered.");
      if (panel.presentation === "workspace") {
        setActiveWorkspacePluginPanel({ panel, options });
        onOpenWorkspacePluginPanelRef.current?.();
        return;
      }
      setRequestedPluginPanel({ panel, options });
    },
  }), [pluginHost]);

  useEffect(() => {
    const unsubscribe = pluginHost.subscribe(() => {
      const panels = pluginHost.getSnapshot().panels;
      setRequestedPluginPanel((current) => current && panels.some(
        (panel) => panel.pluginId === current.panel.pluginId && panel.id === current.panel.id,
      ) ? current : null);
      setActiveWorkspacePluginPanel((current) => {
        if (!current) return null;
        const stillRegistered = panels.some(
          (panel) => panel.pluginId === current.panel.pluginId && panel.id === current.panel.id,
        );
        if (!stillRegistered) {
          onWorkspacePluginPanelClosedRef.current?.();
          return null;
        }
        return current;
      });
    });
    return () => {
      unsubscribe();
    };
  }, [pluginHost]);

  return {
    sidebarItems: pluginHostSnapshot.sidebarItems,
    sidebarViews,
    activeSidebarView,
    activeSidebarViewKey,
    selectPluginSidebarView,
    closePluginSidebarView,
    scheduledTaskDeviceId,
    pluginHost,
    pendingCatalogTrustPluginIds,
    setPendingCatalogTrustPluginIds,
    requestedPluginPanel,
    setRequestedPluginPanel,
    activeWorkspacePluginPanel,
    setActiveWorkspacePluginPanel,
    activePluginNotification,
    setActivePluginNotification,
    pluginNotices,
    dismissPluginNotice: pluginNoticeManager.dismiss,
    activePluginProgress: pluginHostSnapshot.activeProgress,
    pluginNavigationRequestIdRef,
    pluginNavigationRequest,
    setPluginNavigationRequest,
  };
};
