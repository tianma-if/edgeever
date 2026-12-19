import {
  consumeIncomingWorkspaceRouteUrl,
  createWorkspaceUrlSyncTracker,
  initialWorkspaceSelection,
  recordProgrammaticWorkspaceUrl,
} from "@/lib/workspace-url";
import { EditorPane, NotebookPane } from "@/lib/workspace-panes";
import { DesktopAttachmentWritebacks } from "./attachments/DesktopAttachmentWritebacks";
import { useNoteImport } from "@/lib/note-import/use-note-import";
import { getRecentNotebookUpdate, getStartupNotebookTarget, resolveStartupNotebook, type StartupNotebookPreference } from "@edgeever/shared";
import { readStartupNotebookState, rememberWorkspaceNotebook, saveStartupNotebookPreference } from "@/lib/startup-notebook-preference";
import { excludedNotebookIds, resolveMemoListScope, type NotebookUpdateInput } from "@edgeever/shared";
import { startPosterClientRenderer } from "@/lib/poster-client-render";
import {
  Suspense,
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import { useInfiniteQuery, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { PluginNotificationInput, PluginPanelOpenOptions } from "@edgeever/plugin-api";
import { RefreshCw, Bell, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import * as m from "motion/react-m";
import { MemoListPane, MemoSelectionActionBar } from "./MemoListPane";
import { MobileBottomNav, MobileNotebookPicker } from "./WorkspaceMobileChrome";
import { WorkspaceDialogs } from "./WorkspaceDialogs";
import { shouldDiscardPluginNoteSearchRequest } from "./editor/note-search";
import { api, ApiRequestError, getConfiguredDesktopApiBaseUrl, getOrCreateClientDeviceId } from "@/lib/api";
import type { DesktopBackupStatus } from "@edgeever/shared";
import { useShowDescendantNotesPreference } from "@/lib/descendant-notes-preference";
import { MarkdownExportMemoryLimitError } from "@/lib/markdown-export-error";
import type { MarkdownExportProgress } from "@/lib/markdown-export";
import { createPluginScheduleAdapter } from "@/lib/plugins/plugin-schedule-adapter";
import { useDesktopConnectorScheduler } from "@/hooks/useDesktopConnectorScheduler";
import { createPluginCatalogAdapter } from "@/lib/plugins/plugin-catalog-sync";
import { hasAcknowledgedPluginTrustWarning } from "@/lib/plugins/plugin-trust";
import {
  clearMobileEditorReturnPreview,
  consumeStandaloneMobileEditorReturn,
  getStandaloneMobileEditorReturningMemoId,
  openStandaloneMobileEditor,
  readMobileEditorReturnPreview,
  requiresRemoteMemoForStandaloneMobileEditor,
  type MobileEditorReturnPreview,
} from "@/lib/mobile-editor";
import { cn } from "@/lib/utils";
import { isBrowserOffline, isBrowserOnline } from "@/lib/network-status";
import { createDefaultDiagramDocument, createDefaultInfographicDocument, createWhiteboardDocument, createHtmlDocument, createHtmlStarter, getBrowserTimeZone, hasPosterDocumentMarker, hasWhiteboardDocumentMarker, hasHtmlDocumentMarker, htmlFallbackMarkdown, serializeHtmlDocument, stripHtmlDocumentMarker, posterFallbackMarkdown, serializePosterDocument, serializeWhiteboardDocument, whiteboardFallbackMarkdown, createStarterTableDocument, diagramFallbackMarkdown, getNotebookDescendantIds, getNotebookScopeIds, getTablePageField, hasTableDocumentMarker, infographicFallbackMarkdown, markdownToDoc, parseDiagramDocument, parseInfographicDocument, parseTableDocument, serializeDiagramDocument, serializeInfographicDocument, serializeTableDocument, tableFallbackMarkdown, type NoteCreateKind, type Notebook, type AuthUser, type MemoSummary, type MemoDetail, type MemoTemplate as SavedMemoTemplate, getMemoDisplayTitle } from "@edgeever/shared";
import { toggleMobileMemoSelection } from "@edgeever/shared/mobile-ui";
import type {
  Pane,
  MemoView,
  MemoDeleteConfirmation,
  NotebookNameDialogState,
  AppNoticeDialogState,
  MobileBottomNavItem,
  NotebookDropPosition,
  MemoFilterMode,
  MemoSortMode,
  MemoDocumentAction,
  MemoDocumentActionRequest,
} from "@/lib/app-helpers";
import {
  getEditorPaneWidths,
  MIN_NOTEBOOK_SIDEBAR_WIDTH_PX,
  MAX_NOTEBOOK_SIDEBAR_WIDTH_PX,
  EDITOR_OUTLINE_COLLAPSED_STORAGE_KEY,
  isTextEntryTarget,
  getSearchShortcutScope,
  getShortcutActionForEvent,
  formatShortcutBinding,
  canToggleNotebookSidebar,
  getNotebookDropSortOrder,
  getNotebookMoveOptions,
  getMemoIdsNeedingMove,
  getCreateMemoNotebookId,
  resolveSelectionMoveTargetNotebookId,
  readMemoSortPreference,
  writeMemoSortPreference,
} from "@/lib/app-helpers";
import { useBrowserBackLayer } from "@/lib/app-hooks";
import { createFocusFullscreen } from "@/lib/focus-fullscreen";
import { refreshMemoSummaryInLists, sortTitleMemoSummaries, updateMemoSummaryInLists } from "@/lib/memo-list-cache";
import {
  cacheMemoDetail,
  evictIdleMemoDetails,
  memoDetailQueryKey,
  memoToSummary,
} from "@/lib/workspace-memo-cache";
import {
  getVerticalScrollContainer,
  isDesktopViewport,
  isStandaloneApp,
  PULL_TO_REFRESH_MAX_PX,
  PULL_TO_REFRESH_TRIGGER_PX,
  runWorkspaceViewTransition,
} from "@/lib/workspace-shell";
import { shouldAcceptRemoteMemoDetail } from "@/lib/memo-detail-freshness";
import {
  clearLocalScope,
  createLocalDataScope,
  putLocalMemo,
  putLocalNotebook,
} from "@/lib/local-mirror";
import { getPersistentDataScopeOrigin } from "@/lib/app-page-path";
import { localDb } from "@/lib/local-db";
import { createRepository } from "@/lib/repository";
import { notifyRepositoryMutation } from "@/lib/repository-events";
import { NOTEBOOK_LIST_REFRESHED_EVENT, type NotebookListRefresh } from "@/lib/sync-events";
import {
  refreshWorkspaceData,
  type WorkspaceRefreshMode,
} from "@/lib/workspace-refresh";
import { classifyNoteLinkLookupError } from "@/lib/note-link-validation";
import { useWorkspaceSyncLifecycle } from "@/hooks/useWorkspaceSyncLifecycle";
import { paneEnterMotion } from "@/lib/motion";
import { WorkspaceMotionProvider } from "./WorkspaceMotionProvider";
import {
  buildWorkspaceEditorUrl,
  useWorkspaceRoute,
  WORKSPACE_AI_PROMPTS_PATH,
  WORKSPACE_ASSETS_PATH,
  WORKSPACE_EXECUTION_CENTER_PATH,
  WORKSPACE_HOME_PATH,
  WORKSPACE_PLUGINS_PATH,
  WORKSPACE_SETTINGS_PATH,
  WORKSPACE_TAGS_PATH,
  WORKSPACE_TEMPLATES_PATH,
} from "@/hooks/useWorkspaceRoute";
import { useNoteProse } from "@/hooks/useNoteProse";
import { clearDemoNoteProse } from "@/lib/note-prose-local";
import { DEFAULT_NOTE_PROSE_STYLE_PREFERENCES, writeNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import { applyEditorBodyFontPreference, writeEditorBodyFontPreference } from "@/lib/editor-body-font";
import { useWorkspacePreferences } from "@/hooks/useWorkspacePreferences";
import { useHtmlDrafts } from "@/hooks/useHtmlDrafts";
import { useWorkspaceSelection } from "@/hooks/useWorkspaceSelection";
import { useMemoLinkNavigation } from "@/hooks/useMemoLinkNavigation";
import { useMemoSelectionReconciliation } from "@/hooks/useMemoSelectionReconciliation";
import { useNotebookSelectionReconciliation } from "@/hooks/useNotebookSelectionReconciliation";
import { useWorkspaceQueuedSync } from "@/hooks/useWorkspaceQueuedSync";
import { useWorkspaceMemoRemoval } from "@/hooks/useWorkspaceMemoRemoval";
import { useWorkspaceNoteWindows } from "@/hooks/useWorkspaceNoteWindows";
import { useWorkspacePaneResize } from "@/hooks/useWorkspacePaneResize";
import { usePluginMarketplaceCache } from "@/hooks/usePluginMarketplaceCache";
import { EdgeEverPluginHost, type RegisteredPluginPanel } from "@/lib/plugins/plugin-host";
import { createPluginAiAdapter, formatPluginLocalAgentError } from "@/lib/plugins/plugin-ai-adapter";
import { loadResolvedPluginMarketplace } from "@/lib/plugins/plugin-marketplace";
import { updateOfficialMarketplacePlugins } from "@/lib/plugins/plugin-updates";
import { createPublicNetworkAdapter } from "@/lib/plugins/public-network-adapter";
import { clearRendererRecoveryRequired, isRendererRecoveryRequired } from "@/lib/renderer-recovery";
import {
  readDesktopWorkspaceRestoreState,
  shouldRestoreDesktopWorkspace,
  writeDesktopWorkspaceRestoreState,
} from "@/lib/desktop-workspace-restore";
import { EditorPaneErrorBoundary, EditorRecoveryPane } from "./EditorPaneErrorBoundary";
import { NoteInSeparateWindowPane } from "./NoteInSeparateWindowPane";
import { isMarkdownFile, readMarkdownFile } from "@/lib/markdown-file-import";
import { isHtmlFile, readHtmlFile } from "@/lib/html-file-import";
import { importDesktopScreenshot, type DesktopScreenshotPayload } from "@/lib/desktop-screenshot-import";
import { importDesktopShare, type DesktopSharePayload } from "@/lib/desktop-share-import";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";

const findInboxNotebookId = (notebooks: Notebook[]) =>
  notebooks.find((notebook) => notebook.id === "nb_inbox" || notebook.slug === "inbox" || notebook.name === "等待分类")?.id ?? null;

const DiagramEditorPane = lazyWithRetry(() => import("./DiagramEditorPane"));
const TableEditorPane = lazyWithRetry(() => import("./TableEditorPane"));
const PosterEditorPane = lazyWithRetry(() => import("./PosterEditorPane"));
const WhiteboardEditorPane = lazyWithRetry(() => import("./WhiteboardEditorPane"));
const HtmlEditorPane = lazyWithRetry(() => import("./HtmlEditorPane"));
const InfographicEditorPane = lazyWithRetry(() => import("./InfographicEditorPane"));
const AssetsPane = lazyWithRetry(() => import("./AssetsPane").then((module) => ({ default: module.AssetsPane })));
const SettingsPane = lazyWithRetry(() => import("./SettingsPane").then((module) => ({ default: module.SettingsPane })));
const PluginMarketplacePane = lazyWithRetry(() => import("./PluginMarketplacePane").then((module) => ({ default: module.PluginMarketplacePane })));
const WeChatImportSetupNotice = lazyWithRetry(() => import("./settings/WeChatImportSetup").then((module) => ({ default: module.WeChatImportSetupNotice })));
const EvernoteImportGuidePane = lazyWithRetry(() =>
  import("./EvernoteImportGuidePane").then((module) => ({ default: module.EvernoteImportGuidePane }))
);
const TagsPane = lazyWithRetry(() => import("./TagsPane").then((module) => ({ default: module.TagsPane })));
const TemplatesPane = lazyWithRetry(() => import("./TemplatesPane").then((module) => ({ default: module.TemplatesPane })));
const AiPromptsPane = lazyWithRetry(() => import("./AiPromptsPane").then((module) => ({ default: module.AiPromptsPane })));
const ExecutionCenterPane = lazyWithRetry(() =>
  import("./execution/ExecutionCenterPane").then((module) => ({ default: module.ExecutionCenterPane }))
);

const PaneLoadingFallback = ({ label = "Loading" }: { label?: string }) => (
  <div className="flex h-full min-h-0 items-center justify-center bg-card text-sm font-medium text-slate-400" role="status">
    {label}
  </div>
);

export const WorkspaceApp = ({
  authRequired,
  demoMode,
  user,
  isLoggingOut,
  onLogout,
}: {
  authRequired: boolean;
  demoMode: boolean;
  user: AuthUser | null;
  isLoggingOut: boolean;
  onLogout: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const {
    route,
    navigateTo: navigateWorkspaceTo,
    navigateHome: navigateWorkspaceHome,
  } = useWorkspaceRoute();
  const localDataScope = useMemo(
    () => createLocalDataScope(getPersistentDataScopeOrigin(window.location.origin), user?.id),
    [user?.id]
  );
  const preferenceScope = createLocalDataScope(
    getConfiguredDesktopApiBaseUrl() || window.location.origin,
    user?.id,
  );
  const [startupNotebookState] = useState(() => readStartupNotebookState(preferenceScope));
  const [startupNotebookPreference, setStartupNotebookPreference] = useState(startupNotebookState.preference);
  const [startupNotebookSaveFailed, setStartupNotebookSaveFailed] = useState(false);
  const updateStartupNotebookPreference = (preference: StartupNotebookPreference) => {
    const saved = saveStartupNotebookPreference(preferenceScope, preference);
    setStartupNotebookSaveFailed(!saved);
    if (saved) setStartupNotebookPreference(preference);
  };
  const repository = useMemo(() => createRepository(localDataScope), [localDataScope]);
  const isInitialSettingsRoute = route.isSettings;
  const isInitialPluginsRoute = route.isPlugins;
  const isInitialTemplatesRoute = route.isTemplates;
  const isInitialAiPromptsRoute = route.isAiPrompts;
  const isInitialExecutionCenterRoute = route.isExecutionCenter;
  const isInitialAssetsRoute = route.isAssets;
  const isInitialTagsRoute = route.isTags;
  const isInitialMobileEditorReturn = Boolean(route.mobileEditorReturnMemoId);
  const hasInitialUrlWorkspaceState = route.hasExplicitWorkspaceState && !isInitialMobileEditorReturn;
  const isTrashRoute = route.isTrash;
  const [rendererRecoveryMode, setRendererRecoveryMode] = useState(() =>
    Boolean(window.edgeeverDesktop?.recoveredAfterAbnormalExit) || isRendererRecoveryRequired()
  );
  const [desktopWorkspaceRestore] = useState(() => (
    !hasInitialUrlWorkspaceState && shouldRestoreDesktopWorkspace() && !isRendererRecoveryRequired()
      ? readDesktopWorkspaceRestoreState(undefined, preferenceScope)
      : null
  ));
  const [startupNotebookTarget, setStartupNotebookTarget] = useState(() =>
    hasInitialUrlWorkspaceState || desktopWorkspaceRestore || isTrashRoute || isInitialMobileEditorReturn || rendererRecoveryMode
      ? null
      : getStartupNotebookTarget(startupNotebookState.preference, startupNotebookState.recent)
  );
  const [activePane, setActivePane] = useState<Pane>(() => (
    (route.isToolRoute || Boolean(route.memoId)) && !isInitialMobileEditorReturn ? "editor" : "memos"
  ));
  const [memoView, setMemoView] = useState<MemoView>(() => (
    hasInitialUrlWorkspaceState ? route.memoView : desktopWorkspaceRestore?.memoView ?? "notebook"
  ));
  const initialSelection = initialWorkspaceSelection(route, isInitialMobileEditorReturn, desktopWorkspaceRestore);
  const {
    beginMemoSelection,
    clearMemoSelection,
    memoSelectionMode,
    replaceMemoSelection,
    selectedMemoId,
    selectedMemoIdRef,
    selectedMemoIds,
    selectedNotebookId,
    selectionMoveTargetNotebookId,
    setMemoSelectionMode,
    setSelectedMemoId,
    setSelectedMemoIds,
    setSelectedNotebookId,
    setSelectionMoveTargetNotebookId,
  } = useWorkspaceSelection(initialSelection);
  const [selectedTag, setSelectedTag] = useState<string | null>(() => (hasInitialUrlWorkspaceState ? route.tag : null));
  const [selectedTableView, setSelectedTableView] = useState<{ memoId: string; viewId: string } | null>(() => (
    hasInitialUrlWorkspaceState && route.memoId && route.tableViewId
      ? { memoId: route.memoId, viewId: route.tableViewId }
      : null
  ));
  const demoNotebookAutoSelectionHandledRef = useRef(
    hasInitialUrlWorkspaceState || startupNotebookState.preference.mode !== "all"
  );
  const [createdMemoEditId, setCreatedMemoEditId] = useState<string | null>(null);
  const pendingCreatedMemoIdRef = useRef<string | null>(null);
  const pendingQuickSwitcherMemoIdRef = useRef<string | null>(
    hasInitialUrlWorkspaceState ? route.memoId : desktopWorkspaceRestore?.selectedMemoId ?? null
  ); // also link/companion/plugin/url opens not yet in the list
  useEffect(() => {
    if (!window.edgeeverDesktop?.isAvailable || startupNotebookTarget) return;
    writeDesktopWorkspaceRestoreState({
      selectedMemoId,
      selectedNotebookId,
      memoView,
    }, undefined, preferenceScope);
  }, [memoView, preferenceScope, selectedMemoId, selectedNotebookId, startupNotebookTarget]);
  const creatingMemoSelectionRef = useRef(false);
  const createMemoInFlightRef = useRef(false);
  const memoDocumentActionIdRef = useRef(0);
  const [memoDocumentActionRequest, setMemoDocumentActionRequest] = useState<MemoDocumentActionRequest | null>(null);
  const [listShareMemoId, setListShareMemoId] = useState<string | null>(null);
  const [memoDeleteConfirmation, setMemoDeleteConfirmation] = useState<MemoDeleteConfirmation | null>(null);
  const [emptyTrashConfirmationOpen, setEmptyTrashConfirmationOpen] = useState(false);
  const [appearanceNotebook, setAppearanceNotebook] = useState<Notebook | null>(null);
  const [notebookNameDialog, setNotebookNameDialog] = useState<NotebookNameDialogState | null>(null);
  const [notebookDeleteConfirmation, setNotebookDeleteConfirmation] = useState<Notebook | null>(null);
  const [appNoticeDialog, setAppNoticeDialog] = useState<AppNoticeDialogState | null>(null);
  const htmlDrafts = useHtmlDrafts(localDataScope);
  const pendingEditorSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerPendingEditorSave = useCallback((save: (() => Promise<boolean>) | null) => {
    pendingEditorSaveRef.current = save;
  }, []);
  const [wechatImportFailureId, setWeChatImportFailureId] = useState<string | null>(null);
  const [wechatImportsInProgress, setWeChatImportsInProgress] = useState(0);
  const [pendingWeChatShareCount, setPendingWeChatShareCount] = useState(0);
  const [sharedFileImportsInProgress, setSharedFileImportsInProgress] = useState(0);
  const [pendingCatalogTrustPluginIds, setPendingCatalogTrustPluginIds] = useState<string[]>([]);
  const [isExportingSelectedMemos, setIsExportingSelectedMemos] = useState(false);
  const [selectedMarkdownExportProgress, setSelectedMarkdownExportProgress] = useState<MarkdownExportProgress>({
    completed: 0,
    total: 0,
  });
  const [demoResetConfirmationOpen, setDemoResetConfirmationOpen] = useState(false);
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
  const pluginHost = useMemo(() => new EdgeEverPluginHost({
    repository,
    scope: localDataScope,
    aiAdapter: pluginAiAdapter,
    publicNetworkAdapter: pluginPublicNetworkAdapter,
    onNotice: (message) => setAppNoticeDialog({ title: t("plugins.noticeTitle"), description: message }),
    scheduleAdapter: pluginScheduleAdapter,
    catalogAdapter: pluginCatalogAdapter,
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
  }), [localDataScope, pluginAiAdapter, pluginCatalogAdapter, pluginPublicNetworkAdapter, pluginScheduleAdapter, queryClient, repository, t]);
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
    refetchInterval: 60_000,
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
  const [activePluginNotification, setActivePluginNotification] = useState<{
    pluginId: string;
    input: PluginNotificationInput;
  } | null>(null);
  const pluginNavigationRequestIdRef = useRef(0);
  const [pluginNavigationRequest, setPluginNavigationRequest] = useState<{ id: number; noteId: string; search?: string; heading?: string | null } | null>(null);

  useEffect(() => pluginHost.setPanelAdapter({
    openPanel(pluginId, panelId, options) {
      const panel = pluginHost.getSnapshot().panels.find((candidate) =>
        candidate.pluginId === pluginId && candidate.id === panelId);
      if (!panel) throw new Error("Plugin panel is not registered.");
      setRequestedPluginPanel({ panel, options });
    },
  }), [pluginHost]);

  useEffect(() => {
    const unsubscribe = pluginHost.subscribe(() => {
      setRequestedPluginPanel((current) => current && pluginHost.getSnapshot().panels.some(
        (panel) => panel.pluginId === current.panel.pluginId && panel.id === current.panel.id,
      ) ? current : null);
    });
    return () => {
      unsubscribe();
    };
  }, [pluginHost]);

  const resetDemoMutation = useMutation({
    mutationFn: async () => {
      await api.resetDemo();
      await clearLocalScope(localDataScope);
      await repository.sync();
    },
    onMutate: () => {
      const previousSelectedMemoId = selectedMemoIdRef.current;
      setSelectedMemoId(null);
      setCreatedMemoEditId(null);
      pendingCreatedMemoIdRef.current = null;
      pendingQuickSwitcherMemoIdRef.current = null;
      return { previousSelectedMemoId };
    },
    onSuccess: async () => {
      try {
        window.localStorage.removeItem(EDITOR_OUTLINE_COLLAPSED_STORAGE_KEY);
      } catch {
        // Local storage can be unavailable in private or restricted browser contexts.
      }
      clearDemoNoteProse();
      writeNoteProseStylePreference(DEFAULT_NOTE_PROSE_STYLE_PREFERENCES);
      const defaultBodyFont = { choice: "system" as const, customFamily: "" };
      writeEditorBodyFontPreference(defaultBodyFont);
      applyEditorBodyFontPreference(defaultBodyFont);
      setDemoResetConfirmationOpen(false);
      queryClient.removeQueries({ queryKey: ["memo"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
        queryClient.invalidateQueries({ queryKey: ["templates"] }),
        queryClient.invalidateQueries({ queryKey: ["resources"] }),
        queryClient.invalidateQueries({ queryKey: ["tags"] }),
      ]);
      setAppNoticeDialog({
        title: t("demo.resetSuccess"),
        description: t("demo.resetSuccess"),
      });
    },
    onError: (_error, _variables, context) => {
      setDemoResetConfirmationOpen(false);
      if (context?.previousSelectedMemoId) {
        setSelectedMemoId(context.previousSelectedMemoId);
      }
      setAppNoticeDialog({
        title: t("demo.resetFailed"),
        description: t("demo.resetFailed"),
      });
    },
  });
  const [multiSelectKeyDown, setMultiSelectKeyDown] = useState(false);
  const {
    desktopFocusMode,
    desktopFocusWidth,
    imageCompressionEnabled,
    memoListWidth,
    notebookSidebarCollapsed,
    notebookSidebarWidth,
    resetMemoListWidth,
    resetNotebookSidebarWidth,
    setDesktopFocusMode,
    setDesktopFocusWidth,
    setImageCompressionEnabled,
    setMemoListWidth,
    setNotebookSidebarCollapsed,
    setNotebookSidebarWidth,
    setShortcutSettings,
    shortcutSettings,
  } = useWorkspacePreferences();
  const { noteProse, updateNoteProse } = useNoteProse({ demoMode });
  const [rightView, setRightView] = useState<"editor" | "settings" | "plugins" | "assets" | "tags" | "templates" | "ai-prompts" | "execution-center" | "evernote-migration">(() =>
    isInitialSettingsRoute
      ? "settings"
      : isInitialPluginsRoute
        ? "plugins"
        : isInitialTemplatesRoute
          ? "templates"
          : isInitialAiPromptsRoute
            ? "ai-prompts"
            : isInitialExecutionCenterRoute
              ? "execution-center"
              : isInitialAssetsRoute
                ? "assets"
                : isInitialTagsRoute
                  ? "tags"
                  : "editor"
  );
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [mobileNotebookPickerOpen, setMobileNotebookPickerOpen] = useState(false);
  const [mobileBottomNavActive, setMobileBottomNavActive] = useState<MobileBottomNavItem>(() =>
    isInitialSettingsRoute && !isInitialMobileEditorReturn
      ? "settings"
      : isInitialTemplatesRoute || isInitialAiPromptsRoute
        ? "templates"
        : "home"
  );
  const [mobileSearchFocusToken, setMobileSearchFocusToken] = useState(0);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [quickSwitcherQuery, setQuickSwitcherQuery] = useState("");
  const [noteSearchFocusToken, setNoteSearchFocusToken] = useState(0);
  const [noteReplaceFocusToken, setNoteReplaceFocusToken] = useState(0);
  const [noteAiAssistantOpenToken, setNoteAiAssistantOpenToken] = useState(0);
  const [noteSaveAndSyncToken, setNoteSaveAndSyncToken] = useState(0);
  const [noteReadingProtectionToggleToken, setNoteReadingProtectionToggleToken] = useState(0);
  const [noteEditorModeToggleToken, setNoteEditorModeToggleToken] = useState(0);
  const [noteOutlineToggleToken, setNoteOutlineToggleToken] = useState(0);
  const [noteTitleFocusToken, setNoteTitleFocusToken] = useState(0);
  const [noteBodyFocusToken, setNoteBodyFocusToken] = useState(0);
  const [search, setSearch] = useState("");
  const [selectedSharedNotebookId, setSelectedSharedNotebookId] = useState<string | null>(() => (
    hasInitialUrlWorkspaceState && route.memoView === "shared" ? route.sharedNotebookId : null
  ));
  const [memoFilterMode, setMemoFilterMode] = useState<MemoFilterMode>("all");
  const sortNotebookId = memoView === "notebook" && !selectedTag ? selectedNotebookId : null;
  const [sessionSorts, setSessionSorts] = useState(new Map<string | null, MemoSortMode>());
  const memoSortMode = useMemo(() => sessionSorts.get(sortNotebookId) ?? readMemoSortPreference(sortNotebookId, sessionSorts.get(null)),
    [sessionSorts, sortNotebookId]);
  const [mobileEditorReturnPreview, setMobileEditorReturnPreview] = useState<MobileEditorReturnPreview | null>(() =>
    readMobileEditorReturnPreview(route.mobileEditorReturnMemoId)
  );
  const [isOnline, setIsOnline] = useState(isBrowserOnline);
  const [isDesktop, setIsDesktop] = useState(isDesktopViewport);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [isManualMemoSyncing, setIsManualMemoSyncing] = useState(false);
  const [isStandaloneRuntime] = useState(isStandaloneApp);
  const [pullToRefreshDistance, setPullToRefreshDistance] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const isPullRefreshingRef = useRef(false);
  const urlNavigationModeRef = useRef<"push" | "replace">("replace");
  const urlSyncTrackerRef = useRef(createWorkspaceUrlSyncTracker(route.rawUrl));

  const markUserUrlNavigation = useCallback(() => {
    urlNavigationModeRef.current = "push";
  }, []);

  const navigateToolRoute = useCallback((path: string) => {
    urlNavigationModeRef.current = "replace";
    if (recordProgrammaticWorkspaceUrl(urlSyncTrackerRef.current, route.rawUrl, path)) {
      navigateWorkspaceTo(path);
    }
  }, [navigateWorkspaceTo, route.rawUrl]);

  const [mobileListActionsOpen, setMobileListActionsOpen] = useState(false);
  const [mobileMoveOpen, setMobileMoveOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [desktopFilterOpen, setDesktopFilterOpen] = useState(false);
  const [desktopSortOpen, setDesktopSortOpen] = useState(false);
  const [desktopActionsOpen, setDesktopActionsOpen] = useState(false);

  const {
    discardConflictsNow,
    isSyncingQueuedChanges,
    runQueuedSync,
    setSyncSummary,
    syncSummary,
  } = useWorkspaceQueuedSync({
    isOnline,
    localDataScope,
    pendingCreatedMemoIdRef,
    queryClient,
    selectedMemoIdRef,
    setCreatedMemoEditId,
    setOnline: setIsOnline,
    setSelectedMemoId,
    setSelectedNotebookId,
  });

  const invalidateWorkspaceQueries = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["memos"] }),
      queryClient.invalidateQueries({ queryKey: ["memo"] }),
      queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
      queryClient.invalidateQueries({ queryKey: ["tags"] }),
      queryClient.invalidateQueries({ queryKey: ["resources"], refetchType: "all" }),
      queryClient.invalidateQueries({ queryKey: ["shared-with-me-summary"] }),
    ]);
  }, [queryClient]);

  useEffect(() => {
    if (demoMode || (authRequired && !user) || isLoggingOut) return;
    return startPosterClientRenderer(async () => {
      await repository.sync();
      await invalidateWorkspaceQueries();
    }, prefersChineseContent(i18n.language));
  }, [demoMode, authRequired, user?.id, isLoggingOut, repository, invalidateWorkspaceQueries, i18n.language]);

  const refreshWorkspaceFromServer = useCallback(async (mode: WorkspaceRefreshMode) => {
    if (isBrowserOffline()) {
      setIsOnline(false);
      return { changed: 0, skipped: true };
    }

    const isDesktopRuntime = Boolean(window.edgeeverDesktop?.isAvailable);

    return refreshWorkspaceData({
      mode,
      hasPendingLocalChanges: syncSummary.total > 0,
      // Desktop sync already pushes the outbox and pulls remote changes in
      // one operation. The web repository keeps those phases separate.
      pushLocalChanges: isDesktopRuntime ? async () => undefined : runQueuedSync,
      pullRemoteChanges: isDesktopRuntime
        ? async () => {
            await runQueuedSync();
            return { changed: 0 };
          }
        : repository.sync,
      invalidateWorkspaceQueries,
    });
  }, [invalidateWorkspaceQueries, repository, runQueuedSync, syncSummary.total]);

  const noteImport = useNoteImport(authRequired ? user?.id ?? null : null, user?.displayName || user?.username || "Local", async () => { await refreshWorkspaceFromServer("manual"); });
  const noteImportOpen = useSyncExternalStore(noteImport.subscribe, () => noteImport.getSnapshot().open);

  const refreshedBackupRestores = useRef(new Set<string>());
  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.backup || (authRequired && !user) || isLoggingOut) return;
    let active = true;
    const consume = (status: DesktopBackupStatus | null) => {
      if (!active || !status?.lastRestoreAt || status.task || status.importError
        || status.target.accountId !== (user?.id ?? "local")
        || status.target.baseUrl !== getConfiguredDesktopApiBaseUrl()) return;
      const key = `${status.backupSetId}:${status.lastRestoreAt}`;
      if (refreshedBackupRestores.current.has(key)) return;
      refreshedBackupRestores.current.add(key);
      void refreshWorkspaceFromServer("manual").catch(() => {
        if (active) setAppNoticeDialog({ title: t("desktopBackup.restoreTitle"), description: t("desktopBackup.restoreRefreshFailed") });
      });
    };
    const unsubscribe = bridge.onBackupStatus(consume);
    void bridge.backup("status").then(consume).catch(() => {});
    return () => { active = false; unsubscribe(); };
  }, [authRequired, user?.id, isLoggingOut, refreshWorkspaceFromServer, t]);

  const refreshLatestMemos = useCallback(async () => {
    if (isBrowserOffline()) {
      setIsOnline(false);
      setPullToRefreshDistance(0);
      return;
    }

    setIsPullRefreshing(true);

    try {
      await refreshWorkspaceFromServer("manual");
    } finally {
      setIsPullRefreshing(false);
      setPullToRefreshDistance(0);
    }
  }, [refreshWorkspaceFromServer]);

  const syncMemosManually = useCallback(async () => {
    if (isBrowserOffline()) {
      setIsOnline(false);
      return;
    }

    setIsManualMemoSyncing(true);

    try {
      await refreshWorkspaceFromServer("manual");
    } finally {
      setIsManualMemoSyncing(false);
    }
  }, [refreshWorkspaceFromServer]);

  useEffect(() => {
    const applyNotebookRefresh = (event: Event) => {
      const { scope, notebooks } = (event as CustomEvent<NotebookListRefresh>).detail;
      if (scope === localDataScope) queryClient.setQueryData(["notebooks"], { notebooks });
    };
    window.addEventListener(NOTEBOOK_LIST_REFRESHED_EVENT, applyNotebookRefresh);
    return () => window.removeEventListener(NOTEBOOK_LIST_REFRESHED_EVENT, applyNotebookRefresh);
  }, [localDataScope, queryClient]);

  const notebooksQueryOptions = {
    queryKey: ["notebooks"],
    queryFn: () => repository.listNotebooks(startupNotebookTarget),
    networkMode: "offlineFirst" as const,
  };
  const notebooksQuery = useQuery(notebooksQueryOptions);

  const templatesQuery = useQuery({
    queryKey: ["templates"],
    queryFn: () => repository.listTemplates(),
    enabled: rightView === "templates",
  });

  const savedTemplates = templatesQuery.data?.templates ?? [];

  const notebooks = notebooksQuery.data?.notebooks ?? [];
  useEffect(() => {
    if (!startupNotebookTarget) return;
    if (selectedNotebookId || selectedMemoId || pendingQuickSwitcherMemoIdRef.current || selectedTag || memoView !== "notebook") {
      setStartupNotebookTarget(null);
      return;
    }
    const target = resolveStartupNotebook(startupNotebookTarget,
      notebooksQuery.isSuccess && !notebooksQuery.isFetching ? notebooks : undefined);
    if (target === undefined && !notebooksQuery.isError) return;
    setSelectedNotebookId(target ?? null);
    setStartupNotebookTarget(null);
  }, [memoView, notebooks, notebooksQuery.isError, notebooksQuery.isFetching, notebooksQuery.isSuccess,
    selectedMemoId, selectedNotebookId, selectedTag, setSelectedNotebookId, startupNotebookTarget]);

  useEffect(() => {
    const recent = getRecentNotebookUpdate(memoView, selectedTag, notebooks.find(({ id }) => id === selectedNotebookId));
    if (recent !== undefined) rememberWorkspaceNotebook(preferenceScope, recent);
  }, [memoView, notebooks, preferenceScope, selectedNotebookId, selectedTag]);
  useEffect(() => {
    // Seeded demo notebooks exist only in Chinese and English (stored slugs/ids).
    const demoNotebook = prefersChineseContent(i18n.resolvedLanguage)
      ? { slug: "demo-features", id: "nb_demo_features" }
      : { slug: "feature-demos", id: "nb_demo_features_en" };
    const preferredNotebookId = notebooks.find((notebook) => notebook.slug === demoNotebook.slug)?.id
      ?? demoNotebook.id;

    if (!notebooks.some((notebook) => notebook.id === preferredNotebookId)) {
      return;
    }

    if (!demoNotebookAutoSelectionHandledRef.current && selectedNotebookId === null && selectedTag === null) {
      demoNotebookAutoSelectionHandledRef.current = true;
      setSelectedNotebookId(preferredNotebookId);
    }
  }, [i18n.resolvedLanguage, notebooks, selectedNotebookId, selectedTag]);

  const mobileEditorReturnMemoId = route.mobileEditorReturnMemoId;
  const visibleActivePane: Pane = mobileEditorReturnMemoId ? "memos" : activePane;
  const defaultMemoNotebookId = findInboxNotebookId(notebooks);
  const createMemoNotebookId = getCreateMemoNotebookId(selectedNotebookId, notebooks, defaultMemoNotebookId);
  const canCreateMemo = Boolean(createMemoNotebookId && memoView === "notebook");
  const memoSelectionModeActive = memoSelectionMode || selectedMemoIds.size > 0;
  const mobileSearchActive = mobileBottomNavActive === "search";
  const workspaceBackTargetActive = Boolean(
    appNoticeDialog ||
      pendingCatalogTrustPluginIds.length > 0 ||
      notebookDeleteConfirmation ||
      notebookNameDialog ||
      memoDeleteConfirmation ||
      emptyTrashConfirmationOpen ||
      mobileNotebookPickerOpen ||
      mobileListActionsOpen ||
      mobileMoveOpen ||
      mobileMoreOpen ||
      mobileSearchActive ||
      templatesOpen ||
      memoSelectionModeActive ||
      // Routed workspace views and open notes use real browser history; only
      // unrouted overlays/drawers need the synthetic modal back layer.
      rightView === "evernote-migration" ||
      (!isDesktop && visibleActivePane === "notebooks")
  );
  const mobilePullToRefreshActive = Boolean(
    !isDesktop &&
      visibleActivePane === "memos" &&
      !appNoticeDialog &&
      pendingCatalogTrustPluginIds.length === 0 &&
      !notebookDeleteConfirmation &&
      !notebookNameDialog &&
      !memoDeleteConfirmation &&
      !emptyTrashConfirmationOpen &&
      !mobileNotebookPickerOpen &&
      !mobileListActionsOpen &&
      !mobileMoveOpen &&
      !mobileMoreOpen &&
      !templatesOpen
  );

  const clearPendingCreatedMemo = useCallback(() => {
    pendingCreatedMemoIdRef.current = null;
    creatingMemoSelectionRef.current = false;
  }, []);

  const applyMobileEditorReturnPreview = useCallback((memoId: string | null) => {
    const returnPreview = readMobileEditorReturnPreview(memoId);
    if (!returnPreview) {
      return;
    }

    setMobileEditorReturnPreview(returnPreview);
    clearMobileEditorReturnPreview(memoId);
  }, []);

  useEffect(() => {
    const handleStandaloneMobileEditorReturn = () => {
      if (document.visibilityState === "hidden") {
        return;
      }

      const returnedMemoId = getStandaloneMobileEditorReturningMemoId();
      if (!returnedMemoId) {
        return;
      }

      applyMobileEditorReturnPreview(returnedMemoId);
      consumeStandaloneMobileEditorReturn(returnedMemoId);
      setRightView("editor");
      setMobileBottomNavActive("home");
      setActivePane("memos");
      setSelectedMemoId(null);
      setCreatedMemoEditId(null);
      clearMemoSelection();
    };

    handleStandaloneMobileEditorReturn();
    window.addEventListener("pageshow", handleStandaloneMobileEditorReturn);
    document.addEventListener("visibilitychange", handleStandaloneMobileEditorReturn);

    return () => {
      window.removeEventListener("pageshow", handleStandaloneMobileEditorReturn);
      document.removeEventListener("visibilitychange", handleStandaloneMobileEditorReturn);
    };
  }, [applyMobileEditorReturnPreview, clearMemoSelection]);

  useEffect(() => {
    const returnedMemoId = route.mobileEditorReturnMemoId;
    if (!returnedMemoId) {
      return;
    }

    applyMobileEditorReturnPreview(returnedMemoId);

    setRightView("editor");
    setMobileBottomNavActive("home");
    setActivePane("memos");
    setSelectedMemoId(null);
    setCreatedMemoEditId(null);
    clearMemoSelection();

    urlNavigationModeRef.current = "replace";
    if (recordProgrammaticWorkspaceUrl(urlSyncTrackerRef.current, route.rawUrl, WORKSPACE_HOME_PATH)) {
      navigateWorkspaceHome({ replace: true });
    }
  }, [applyMobileEditorReturnPreview, clearMemoSelection, navigateWorkspaceHome, route.mobileEditorReturnMemoId, route.rawUrl]);

  const enterMemoSelectionMode = useCallback(() => {
    beginMemoSelection();
    setActivePane("memos");
  }, [beginMemoSelection]);

  useEffect(() => {
    const syncModifierFromPointer = (event: MouseEvent | PointerEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        setMultiSelectKeyDown((current) => (current ? false : current));
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMultiSelectKeyDown(false);
        return;
      }

      if (isTextEntryTarget(event.target)) {
        setMultiSelectKeyDown(false);
        return;
      }

      if (event.ctrlKey || event.metaKey || event.key === "Control" || event.key === "Meta") {
        setMultiSelectKeyDown(true);
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (isTextEntryTarget(event.target)) {
        setMultiSelectKeyDown(false);
        return;
      }
      setMultiSelectKeyDown(event.ctrlKey || event.metaKey);
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (isTextEntryTarget(event.target)) {
        setMultiSelectKeyDown(false);
      }
    };

    const handleBlur = () => setMultiSelectKeyDown(false);
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        setMultiSelectKeyDown(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("mousedown", syncModifierFromPointer, true);
    window.addEventListener("pointerdown", syncModifierFromPointer, true);
    window.addEventListener("focusin", handleFocusIn, true);
    window.addEventListener("focus", handleBlur);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("mousedown", syncModifierFromPointer, true);
      window.removeEventListener("pointerdown", syncModifierFromPointer, true);
      window.removeEventListener("focusin", handleFocusIn, true);
      window.removeEventListener("focus", handleBlur);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    let timeoutId: number | null = null;
    let idleId: number | null = null;
    const prefetchEditor = () => {
      void EditorPane.preload().catch(() => undefined);
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (idleWindow.requestIdleCallback) {
      idleId = idleWindow.requestIdleCallback(prefetchEditor, { timeout: 2500 });
    } else {
      timeoutId = window.setTimeout(prefetchEditor, 1200);
    }
    return () => {
      if (idleId !== null) idleWindow.cancelIdleCallback?.(idleId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    const currentUrl = route.rawUrl;
    if (route.mobileEditorReturnMemoId) {
      return;
    }

    if (!consumeIncomingWorkspaceRouteUrl(urlSyncTrackerRef.current, currentUrl)) {
      return;
    }

    urlNavigationModeRef.current = "replace";

    if (route.isSettings) {
      setRightView("settings");
      setMobileBottomNavActive("settings");
      setActivePane("editor");
      return;
    }

    if (route.isPlugins) {
      setRightView("plugins");
      setMobileBottomNavActive("home");
      setActivePane("editor");
      return;
    }

    if (route.isTemplates) {
      setRightView("templates");
      setMobileBottomNavActive("templates");
      setActivePane("editor");
      return;
    }

    if (route.isAiPrompts) {
      setRightView("ai-prompts");
      setMobileBottomNavActive("templates");
      setActivePane("editor");
      return;
    }

    if (route.isExecutionCenter) {
      setRightView("execution-center");
      setMobileBottomNavActive("home");
      setActivePane("editor");
      return;
    }

    if (route.isAssets) {
      setRightView("assets");
      setMobileBottomNavActive("home");
      setActivePane("editor");
      return;
    }

    if (route.isTags) {
      setRightView("tags");
      setMobileBottomNavActive("home");
      setActivePane("editor");
      return;
    }

    setStartupNotebookTarget(null);
    demoNotebookAutoSelectionHandledRef.current = true;
    clearMemoSelection();
    clearPendingCreatedMemo();
    setCreatedMemoEditId(null);
    setRightView("editor");
    setMobileBottomNavActive("home");
    setMemoView(route.memoView);
    setSelectedNotebookId(route.memoView === "notebook" && !route.tag ? route.notebookId : null);
    setSelectedSharedNotebookId(route.memoView === "shared" ? route.sharedNotebookId : null);
    setSelectedTag(route.memoView === "notebook" ? route.tag : null);

    if (route.memoId) {
      pendingQuickSwitcherMemoIdRef.current = route.memoId;
      setSelectedMemoId(route.memoId);
      setSelectedTableView(route.tableViewId ? { memoId: route.memoId, viewId: route.tableViewId } : null);
      setActivePane("editor");
    } else {
      pendingQuickSwitcherMemoIdRef.current = null;
      setSelectedTableView(null);
      setSelectedMemoId(null);
      if (!isDesktopViewport()) {
        setActivePane("memos");
      }
    }
  }, [clearMemoSelection, clearPendingCreatedMemo, route, setSelectedMemoId, setSelectedNotebookId]);

  const effectiveUrlMemoId = isDesktop || activePane === "editor" ? selectedMemoId : null;
  const effectiveUrlTableViewId =
    effectiveUrlMemoId && selectedTableView?.memoId === effectiveUrlMemoId
      ? selectedTableView.viewId
      : null;

  useEffect(() => {
    const tracker = urlSyncTrackerRef.current;
    if (tracker.applyingRouteUrl === route.rawUrl) {
      tracker.applyingRouteUrl = null;
      return;
    }
    if (route.mobileEditorReturnMemoId || rendererRecoveryMode) return;
    if (rightView !== "editor") return;

    if (startupNotebookTarget) {
      if (route.isToolRoute) {
        const mode = urlNavigationModeRef.current;
        urlNavigationModeRef.current = "replace";
        if (recordProgrammaticWorkspaceUrl(tracker, route.rawUrl, WORKSPACE_HOME_PATH)) {
          navigateWorkspaceTo(WORKSPACE_HOME_PATH, { replace: mode === "replace" });
        }
      }
      return;
    }

    const desiredUrl = buildWorkspaceEditorUrl({
      memoId: effectiveUrlMemoId,
      memoView,
      notebookId: selectedNotebookId,
      sharedNotebookId: selectedSharedNotebookId,
      tag: selectedTag,
      tableViewId: effectiveUrlTableViewId,
    });

    if (desiredUrl === route.rawUrl) {
      if (tracker.pendingUrls.length === 0) {
        tracker.lastSyncedUrl = desiredUrl;
      }
      urlNavigationModeRef.current = "replace";
      return;
    }

    const mode = urlNavigationModeRef.current;
    urlNavigationModeRef.current = "replace";
    if (recordProgrammaticWorkspaceUrl(tracker, route.rawUrl, desiredUrl)) {
      navigateWorkspaceTo(desiredUrl, { replace: mode === "replace" });
    }
  }, [
    effectiveUrlMemoId,
    effectiveUrlTableViewId,
    memoView,
    navigateWorkspaceTo,
    rendererRecoveryMode,
    rightView,
    route.isToolRoute,
    route.mobileEditorReturnMemoId,
    route.rawUrl,
    selectedNotebookId,
    selectedSharedNotebookId,
    selectedTag,
    startupNotebookTarget,
  ]);

  useEffect(() => {
    if (window.edgeeverDesktop?.isAvailable) {
      let active = true;
      const update = async () => {
        const { getDesktopSyncSummary } = await import("@/lib/desktop-sync");
        if (active) setSyncSummary(await getDesktopSyncSummary());
      };
      void update();
      return () => { active = false; };
    }
    let unsubscribe: (() => void) | undefined;
    let active = true;

    void import("@/lib/sync-queue").then(({ observeSyncQueue }) => {
      if (!active) {
        return;
      }
      unsubscribe = observeSyncQueue(setSyncSummary);
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const updateDesktopState = () => setIsDesktop(mediaQuery.matches);

    updateDesktopState();
    mediaQuery.addEventListener("change", updateDesktopState);

    return () => mediaQuery.removeEventListener("change", updateDesktopState);
  }, []);

  useEffect(() => {
    isPullRefreshingRef.current = isPullRefreshing;
  }, [isPullRefreshing]);

  useEffect(() => {
    if (!mobilePullToRefreshActive) {
      setPullToRefreshDistance(0);
      return;
    }

    let tracking = false;
    let startX = 0;
    let startY = 0;
    let currentDistance = 0;
    let scrollContainer: HTMLElement | null = null;

    const reset = () => {
      tracking = false;
      startX = 0;
      startY = 0;
      currentDistance = 0;
      scrollContainer = null;
      setPullToRefreshDistance(0);
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || isPullRefreshingRef.current || isTextEntryTarget(event.target)) {
        return;
      }

      scrollContainer = getVerticalScrollContainer(event.target);

      if ((scrollContainer && scrollContainer.scrollTop > 0) || (!scrollContainer && window.scrollY > 0)) {
        return;
      }

      const touch = event.touches[0];
      tracking = true;
      startX = touch.clientX;
      startY = touch.clientY;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!tracking || event.touches.length !== 1) {
        return;
      }

      if ((scrollContainer && scrollContainer.scrollTop > 0) || (!scrollContainer && window.scrollY > 0)) {
        reset();
        return;
      }

      const touch = event.touches[0];
      const deltaY = touch.clientY - startY;
      const deltaX = Math.abs(touch.clientX - startX);

      if (deltaY <= 0 || deltaX > deltaY) {
        reset();
        return;
      }

      currentDistance = Math.min(PULL_TO_REFRESH_MAX_PX, deltaY * 0.55);

      if (currentDistance > 8) {
        event.preventDefault();
        setPullToRefreshDistance(currentDistance);
      }
    };

    const handleTouchEnd = () => {
      if (!tracking) {
        return;
      }

      const shouldRefresh = currentDistance >= PULL_TO_REFRESH_TRIGGER_PX;
      reset();

      if (shouldRefresh) {
        setPullToRefreshDistance(PULL_TO_REFRESH_TRIGGER_PX);
        void refreshLatestMemos();
      }
    };

    document.addEventListener("touchstart", handleTouchStart, { passive: true });
    document.addEventListener("touchmove", handleTouchMove, { passive: false });
    document.addEventListener("touchend", handleTouchEnd, { passive: true });
    document.addEventListener("touchcancel", reset, { passive: true });

    return () => {
      document.removeEventListener("touchstart", handleTouchStart);
      document.removeEventListener("touchmove", handleTouchMove);
      document.removeEventListener("touchend", handleTouchEnd);
      document.removeEventListener("touchcancel", reset);
    };
  }, [mobilePullToRefreshActive, refreshLatestMemos]);

  useWorkspaceSyncLifecycle({
    failedSyncCount: syncSummary.error,
    backgroundRefreshKey: localDataScope,
    refreshWorkspace: refreshWorkspaceFromServer,
    runQueuedSync,
    setOnline: setIsOnline,
  });

  const showDescendantNotes = useShowDescendantNotesPreference();
  const previousShowDescendantNotesRef = useRef(showDescendantNotes);
  const selectedNotebookScopeIds = useMemo(
    () => (selectedNotebookId && !selectedTag ? getNotebookScopeIds(notebooks, selectedNotebookId, showDescendantNotes) : []),
    [notebooks, selectedNotebookId, selectedTag, showDescendantNotes]
  );
  const sharedWithMeAvailable = authRequired && Boolean(user);
  const sharedWithMeSummaryQuery = useQuery({
    queryKey: ["shared-with-me-summary", user?.id],
    queryFn: async () => {
      try {
        return await api.getSharedWithMeSummary();
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 404) {
          return { hasShared: false };
        }
        throw error;
      }
    },
    enabled: sharedWithMeAvailable && isOnline && !isLoggingOut,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const showSharedWithMeEntry =
    sharedWithMeAvailable && (Boolean(sharedWithMeSummaryQuery.data?.hasShared) || memoView === "shared");
  const sharedNotebooksQuery = useQuery({
    queryKey: ["shared-with-me-notebooks", user?.id],
    queryFn: () => api.listSharedWithMeNotebooks(),
    enabled: sharedWithMeAvailable && memoView === "shared" && isOnline,
    retry: false,
  });
  const sharedNotebooks = sharedNotebooksQuery.data?.notebooks ?? [];

  const listScope = resolveMemoListScope({
    scope: memoView === "notebook" ? "all-notes" : undefined,
    notebookId: selectedNotebookId, q: search, tag: selectedTag,
  });
  const rowPreferenceKey = `edgeever.hideRowPages.${preferenceScope}`;
  const storedRowPreference = useMemo(() => {
    try { return localStorage.getItem(rowPreferenceKey) === "1"; } catch { return false; }
  }, [rowPreferenceKey]);
  const [rowPreference, setRowPreference] = useState({ key: rowPreferenceKey, hidden: storedRowPreference });
  const canHideRows = memoView === "notebook" && !search.trim() && !selectedTag;
  const hideRowPages = canHideRows && (rowPreference.key === rowPreferenceKey
    ? rowPreference.hidden : storedRowPreference);
  const hiddenNotebookIds = useMemo(() => excludedNotebookIds("all-notes", notebooks), [notebooks]);
  const hiddenNotebookKey = JSON.stringify(hiddenNotebookIds);
  useEffect(() => {
    if (!notebooksQuery.isSuccess) return;
    queryClient.removeQueries({
      queryKey: ["memos"], type: "inactive",
      predicate: ({ queryKey }) => queryKey[8] === "all-notes" && JSON.stringify(queryKey[9]) !== hiddenNotebookKey,
    });
  }, [hiddenNotebookKey, notebooksQuery.isSuccess, queryClient]);

  const memosQuery = useInfiniteQuery({
    // Repository reads can resolve from IndexedDB without a network request;
    // shared-with-me stays strictly online and never touches the local sync mirror.
    networkMode: memoView === "shared" ? "online" : "offlineFirst",
    queryKey: [
      "memos",
      memoView,
      memoView === "shared" ? selectedSharedNotebookId : selectedNotebookId,
      search,
      memoFilterMode,
      memoSortMode,
      selectedNotebookScopeIds,
      selectedTag,
      listScope,
      listScope ? hiddenNotebookIds : undefined,
      hideRowPages,
    ],
    enabled: !startupNotebookTarget && (memoView !== "shared" || (sharedWithMeAvailable && isOnline)),
    queryFn: async ({ pageParam }) => {
      if (memoView === "shared") {
        const result = await api.listSharedWithMeMemos({
          notebookId: selectedSharedNotebookId,
          q: search,
          cursor: pageParam,
        });
        return {
          memos: result.memos,
          totalCount: result.memos.length,
          nextCursor: result.nextCursor,
        };
      }
      return repository.listMemos({
        scope: listScope,
        hideRowPages,
        includeTotal: !pageParam,
        cursor: pageParam,
        notebookId: memoView === "notebook" && !selectedTag ? selectedNotebookId : null,
        notebookIds: memoView === "notebook" && !selectedTag ? selectedNotebookScopeIds : undefined,
        q: search,
        tag: memoView === "notebook" ? selectedTag ?? undefined : undefined,
        trash: memoView === "trash",
        filter: memoFilterMode,
        sort: memoSortMode,
        offset: pageParam ? Number(pageParam) : 0,
      });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const memos = useMemo(() => {
    const memoMap = new Map<string, MemoSummary>();

    for (const page of memosQuery.data?.pages ?? []) {
      for (const memo of page.memos) {
        const shouldUseReturnPreview =
          mobileEditorReturnPreview?.memoId === memo.id && memo.revision <= mobileEditorReturnPreview.baseRevision;

        memoMap.set(
          memo.id,
          shouldUseReturnPreview
            ? {
                ...memo,
                title: mobileEditorReturnPreview.title,
                excerpt: mobileEditorReturnPreview.excerpt,
                tags: mobileEditorReturnPreview.tags,
                updatedAt: mobileEditorReturnPreview.updatedAt,
              }
            : memo
        );
      }
    }

    const loadedMemos = Array.from(memoMap.values());
    return memoView === "notebook" && window.edgeeverDesktop?.isAvailable && (memoSortMode === "title-asc" || memoSortMode === "title-desc")
      ? sortTitleMemoSummaries(loadedMemos, memoSortMode, true)
      : loadedMemos;
  }, [memosQuery.data?.pages, mobileEditorReturnPreview, memoSortMode, memoView]);
  const totalMemoCount = memosQuery.data?.pages[0]?.totalCount ?? memos.length;
  const handleLoadMoreMemos = useCallback(() => {
    if (!memosQuery.hasNextPage || memosQuery.isFetchingNextPage) {
      return;
    }

    void memosQuery.fetchNextPage();
  }, [memosQuery]);
  const selectedMemoIndex = selectedMemoId ? memos.findIndex((memo) => memo.id === selectedMemoId) : -1;
  const previousMemoId = selectedMemoIndex > 0 ? memos[selectedMemoIndex - 1]?.id : null;
  const nextMemoId =
    selectedMemoIndex >= 0 && selectedMemoIndex < memos.length - 1 ? memos[selectedMemoIndex + 1]?.id : null;
  const detailMemoId = rendererRecoveryMode ? null : selectedMemoId ?? memos[0]?.id ?? null;

  const clearPendingMemoSelection = useMemoSelectionReconciliation({
    memos,
    selectedMemoId,
    setSelectedMemoId,
    rendererRecoveryMode,
    creatingMemoSelectionRef,
    pendingCreatedMemoIdRef,
    pendingOpenedMemoIdRef: pendingQuickSwitcherMemoIdRef,
    createdMemoEditId,
  });

  useEffect(() => {
    // A changed scope must not retain hidden notes in single or bulk selection.
    clearMemoSelection();
    if (previousShowDescendantNotesRef.current !== showDescendantNotes) {
      previousShowDescendantNotesRef.current = showDescendantNotes;
      clearPendingMemoSelection();
    }
  }, [showDescendantNotes, clearMemoSelection, clearPendingMemoSelection]);

  useEffect(() => {
    if (!rendererRecoveryMode || !selectedMemoId) return;
    clearRendererRecoveryRequired();
    setRendererRecoveryMode(false);
  }, [rendererRecoveryMode, selectedMemoId]);

  const memoQuery = useQuery({
    networkMode: memoView === "shared" ? "online" : "offlineFirst",
    queryKey: detailMemoId ? memoDetailQueryKey(detailMemoId, memoView) : ["memo", detailMemoId, memoView],
    queryFn: () =>
      memoView === "shared"
        ? api.getSharedWithMeMemo(detailMemoId as string)
        : repository.getMemo(detailMemoId as string, memoView === "trash"),
    enabled: Boolean(detailMemoId) && (memoView !== "shared" || (sharedWithMeAvailable && isOnline)),
  });

  const handledUnavailableMemoKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (memoQuery.isSuccess) {
      handledUnavailableMemoKeyRef.current = null;
    }
  }, [memoQuery.isSuccess, selectedMemoId, memoView]);

  useEffect(() => {
    const resolvedId = memoQuery.data?.memo.id;
    if (!resolvedId || !selectedMemoId || resolvedId === selectedMemoId) return;
    if (pendingQuickSwitcherMemoIdRef.current === selectedMemoId) {
      pendingQuickSwitcherMemoIdRef.current = resolvedId;
    }
    setSelectedTableView((current) =>
      current && current.memoId === selectedMemoId ? { ...current, memoId: resolvedId } : current
    );
    setSelectedMemoId(resolvedId);
  }, [memoQuery.data?.memo.id, selectedMemoId, setSelectedMemoId]);

  useEffect(() => {
    if (!memoQuery.isError || !detailMemoId || detailMemoId !== selectedMemoId) return;
    if (classifyNoteLinkLookupError(memoQuery.error).status !== "invalid") return;
    const failureKey = `${memoView}:${detailMemoId}`;
    if (handledUnavailableMemoKeyRef.current === failureKey) return;
    handledUnavailableMemoKeyRef.current = failureKey;

    let cancelled = false;
    const recoverUnavailableMemo = async () => {
      if (memoView === "notebook") {
        try {
          const { memo } = await repository.getMemo(detailMemoId, true);
          if (cancelled) return;
          if (memo.isDeleted) {
            cacheMemoDetail(queryClient, memo, "trash");
            pendingQuickSwitcherMemoIdRef.current = memo.id;
            setMemoView("trash");
            setSelectedNotebookId(null);
            setSelectedSharedNotebookId(null);
            setSelectedTag(null);
            setSelectedTableView(null);
            setSelectedMemoId(memo.id);
            return;
          }
        } catch {
          if (cancelled) return;
        }
      }
      pendingQuickSwitcherMemoIdRef.current = null;
      setSelectedTableView(null);
      setSelectedMemoId(null);
      if (!isDesktopViewport()) setActivePane("memos");
      setAppNoticeDialog({
        title: t("memoList.openMemo"),
        description: t("workspaceDialogs.openMemoFailed"),
      });
    };

    void recoverUnavailableMemo();
    return () => {
      cancelled = true;
    };
  }, [detailMemoId, memoQuery.error, memoQuery.isError, memoView, queryClient, repository, selectedMemoId, setSelectedMemoId, setSelectedNotebookId, t]);
  const prefetchMemoDetail = useCallback((memoId: string) => {
    if (memoView === "shared" && (!sharedWithMeAvailable || !isOnline)) return;
    void queryClient.prefetchQuery({
      networkMode: memoView === "shared" ? "online" : "offlineFirst",
      queryKey: memoDetailQueryKey(memoId, memoView),
      queryFn: () =>
        memoView === "shared"
          ? api.getSharedWithMeMemo(memoId)
          : repository.getMemo(memoId, memoView === "trash"),
    });
  }, [isOnline, memoView, queryClient, repository, sharedWithMeAvailable]);
  useEffect(() => {
    evictIdleMemoDetails(queryClient, detailMemoId);
  }, [detailMemoId, queryClient]);

  useEffect(() => {
    const handleMemoDetailRefreshed = (event: Event) => {
      const memo = (event as CustomEvent<MemoDetail>).detail;
      if (!memo?.id) return;

      // Repository already filters stale remotes; still refuse to regress the
      // in-memory query cache if a newer local snapshot is already present.
      let accepted = false;
      for (const view of ["notebook", "trash"] as const) {
        const key = memoDetailQueryKey(memo.id, view);
        const current = queryClient.getQueryData<{ memo: MemoDetail }>(key)?.memo;
        if (current && !shouldAcceptRemoteMemoDetail(current, memo)) {
          continue;
        }
        queryClient.setQueryData(key, { memo });
        accepted = true;
      }
      if (accepted) {
        refreshMemoSummaryInLists(queryClient, memoToSummary(memo));
      }
    };

    window.addEventListener("edgeever:memo-detail-refreshed", handleMemoDetailRefreshed);
    return () => window.removeEventListener("edgeever:memo-detail-refreshed", handleMemoDetailRefreshed);
  }, [queryClient]);

  const createNotebookMutation = useMutation({
    mutationFn: repository.createNotebook,
    networkMode: "always",
    onSuccess: async (data) => {
      clearPendingMemoSelection();
      setSelectedTag(null);
      setSelectedNotebookId(data.notebook.id);
      setActivePane("memos");
      await putLocalNotebook(localDataScope, data.notebook);
      await queryClient.invalidateQueries({ queryKey: ["notebooks"] });
    },
  });

  const updateNotebookMutation = useMutation({
    networkMode: "always",
    mutationFn: ({
      notebookId,
      payload,
    }: {
      notebookId: string;
      payload: NotebookUpdateInput;
    }) => repository.updateNotebook(notebookId, payload),
    onSuccess: async (data, { payload }) => {
      if (payload.hiddenFromAllNotes !== undefined) {
        queryClient.setQueryData<{ notebooks: Notebook[] }>(["notebooks"], (current) => current && ({
          notebooks: current.notebooks.map((book) => book.id === data.notebook.id
            ? { ...book, hiddenFromAllNotes: data.notebook.hiddenFromAllNotes } : book),
        }));
      }
      await queryClient.invalidateQueries({ queryKey: ["notebooks"] });
    },
  });

  const deleteNotebookMutation = useMutation({
    networkMode: "always",
    mutationFn: async (notebookId: string) => {
      const notebookIds = new Set(getNotebookDescendantIds(notebooks, notebookId));
      const openMemo = memoQuery.data?.memo;
      if (openMemo && notebookIds.has(openMemo.notebookId) && pendingEditorSaveRef.current
        && !await pendingEditorSaveRef.current()) {
        throw new Error("Could not save the open note before deleting its notebook");
      }
      return htmlDrafts.trashNotebook(repository, notebookId, notebookIds);
    },
    onSuccess: async (deletedNotebookIds) => {
      const activeMemo = memoQuery.data?.memo ?? memos.find((memo) => memo.id === selectedMemoId);
      if (selectedNotebookId && deletedNotebookIds.has(selectedNotebookId)) {
        setSelectedNotebookId(null);
        clearMemoSelection();
        setSelectedMemoId(null);
      } else if (memoView !== "trash" && activeMemo && deletedNotebookIds.has(activeMemo.notebookId)) {
        clearMemoSelection();
        setSelectedMemoId(null);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["memo"] }),
        queryClient.invalidateQueries({ queryKey: ["tags"] }),
        queryClient.invalidateQueries({ queryKey: ["resources"] }),
      ]);
    },
    onError: () => {
      setNotebookDeleteConfirmation(null);
      setAppNoticeDialog({
        title: t("workspaceDialogs.deleteNotebookFailedTitle"),
        description: t("workspaceDialogs.deleteNotebookFailed"),
      });
    },
  });

  useNotebookSelectionReconciliation({
    notebooks: notebooksQuery.isSuccess && !notebooksQuery.isFetching && !createNotebookMutation.isPending
      ? notebooksQuery.data.notebooks
      : undefined,
    selectedNotebookId,
    setSelectedNotebookId,
    setSelectedMemoId,
    clearMemoSelection,
  });

  const revealCreatedMemo = (memo: MemoDetail) => {
    const targetNotebookId = memo.notebookId;
    const isStructuredNote = Boolean(parseDiagramDocument(memo.contentMarkdown) || parseTableDocument(memo.contentMarkdown) || parseInfographicDocument(memo.contentMarkdown) || hasPosterDocumentMarker(memo.contentMarkdown) || hasHtmlDocumentMarker(memo.contentMarkdown));

    setMemoView("notebook");
    setSearch("");
    setSelectedTag(null);
    // A newly created memo is not pinned or otherwise guaranteed to match
    // the active list filter. Leave filtered views so the selected memo
    // remains visible instead of the list effect falling back to its first
    // item (for example, the currently pinned memo).
    setMemoFilterMode("all");
    if (targetNotebookId !== selectedNotebookId) {
      setSelectedNotebookId(targetNotebookId);
    }
    cacheMemoDetail(queryClient, memo, "notebook");
    const summary = memoToSummary(memo);
    if (memo.rowPage?.tableId === selectedMemo?.id && selectedMemo) {
      summary.rowSource = { id: selectedMemo.id, title: selectedMemo.title };
    }
    updateMemoSummaryInLists(queryClient, summary);
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
      queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
    ]);
    markUserUrlNavigation();
    setRightView("editor");
    pendingCreatedMemoIdRef.current = memo.id;
    setCreatedMemoEditId(isStructuredNote ? null : memo.id);
    setSelectedMemoId(memo.id);
    setActivePane("editor");

    if (!isDesktopViewport() && !isStructuredNote) {
      openStandaloneMobileEditor(memo.id);
    }
  };

  const createMemoMutation = useMutation({
    mutationFn: async (input: Parameters<typeof repository.createMemo>[0]) => {
      const requiresRemoteMemo = requiresRemoteMemoForStandaloneMobileEditor({
        mobileViewport: !isDesktopViewport(),
        desktopRuntime: Boolean(window.edgeeverDesktop?.isAvailable),
      });
      const data = requiresRemoteMemo ? await api.createMemo(input) : await repository.createMemo(input);
      if (requiresRemoteMemo) notifyRepositoryMutation(localDataScope, { type: "note.created", note: data.memo });
      await putLocalMemo(localDataScope, data.memo);
      return data;
    },
    onSuccess: (data) => {
      revealCreatedMemo(data.memo);
    },
    onError: () => {
      clearPendingCreatedMemo();
      setCreatedMemoEditId(null);
    },
    onSettled: () => {
      createMemoInFlightRef.current = false;
    },
  });

  const saveTemplateMutation = useMutation({
    mutationFn: (input: { name: string; memoId: string; title: string | null; contentMarkdown: string; tags: string[] }) => repository.createTemplate(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["templates"] });
      setAppNoticeDialog({ title: t("templates.templateSaved"), description: t("templates.templateSaved") });
    },
  });

  const createTemplateMutation = useMutation({
    mutationFn: (input: { name: string; description: string | null; title: string | null; contentMarkdown: string; tags: string[] }) =>
      repository.createTemplate(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["templates"] });
      setAppNoticeDialog({ title: t("templates.templateCreated"), description: t("templates.templateCreated") });
    },
    onError: () => {
      setAppNoticeDialog({ title: t("templates.createFailedTitle"), description: t("templates.createFailed") });
    },
  });

  const useTemplateMutation = useMutation({
    mutationFn: async (input: { templateId: string; notebookId: string; locale?: string }) => {
      const requiresRemoteMemo = requiresRemoteMemoForStandaloneMobileEditor({
        mobileViewport: !isDesktopViewport(),
        desktopRuntime: Boolean(window.edgeeverDesktop?.isAvailable),
      });
      const timeZone = getBrowserTimeZone();
      const data = requiresRemoteMemo
        ? await api.useTemplate(input.templateId, input.notebookId, input.locale, timeZone)
        : await repository.useTemplate(input.templateId, input.notebookId, input.locale, timeZone);
      if (requiresRemoteMemo) notifyRepositoryMutation(localDataScope, {
        type: "note.created",
        note: data.memo,
        origin: { kind: "template", templateId: input.templateId },
      });
      await putLocalMemo(localDataScope, data.memo);
      return data;
    },
    onSuccess: (data) => {
      const targetNotebookId = data.memo.notebookId;
      const isStructuredNote = Boolean(parseDiagramDocument(data.memo.contentMarkdown) || parseTableDocument(data.memo.contentMarkdown) || parseInfographicDocument(data.memo.contentMarkdown) || hasPosterDocumentMarker(data.memo.contentMarkdown) || hasWhiteboardDocumentMarker(data.memo.contentMarkdown) || hasHtmlDocumentMarker(data.memo.contentMarkdown));
      setTemplatesOpen(false);
      setMemoView("notebook");
      setSearch("");
      setSelectedTag(null);
      setSelectedNotebookId(targetNotebookId);
      cacheMemoDetail(queryClient, data.memo, "notebook");
      updateMemoSummaryInLists(queryClient, memoToSummary(data.memo));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
      ]);
      markUserUrlNavigation();
      setRightView("editor");
      setCreatedMemoEditId(isStructuredNote ? null : data.memo.id);
      setSelectedMemoId(data.memo.id);
      setActivePane("editor");
      if (!isDesktopViewport() && !isStructuredNote) openStandaloneMobileEditor(data.memo.id);
    },
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: (templateId: string) => repository.deleteTemplate(templateId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["templates"] });
    },
  });

  const updateTemplateMutation = useMutation({
    mutationFn: (input: {
      templateId: string;
      payload: { name: string; description: string | null; title: string | null; contentMarkdown: string; tags: string[] };
    }) => repository.updateTemplate(input.templateId, input.payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["templates"] });
    },
  });

  const mergeMutation = useMutation({
    mutationFn: repository.mergeMemos,
    onError: (error) => setAppNoticeDialog({
      title: t("memoList.mergeMemos"),
      description: error instanceof Error ? error.message : String(error),
    }),
    onSuccess: async (data) => {
      clearMemoSelection();
      cacheMemoDetail(queryClient, data.memo, "notebook");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
      ]);
      markUserUrlNavigation();
      setRightView("editor");
      setSelectedMemoId(data.memo.id);
      setActivePane("editor");
    },
  });

  const duplicateMemoMutation = useMutation({
    mutationFn: (input: { memoId: string; title: string }) => repository.duplicateMemo(input.memoId, { title: input.title }),
    onSuccess: async (data) => {
      cacheMemoDetail(queryClient, data.memo, "notebook");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
      ]);
      markUserUrlNavigation();
      setRightView("editor");
      setSelectedMemoId(data.memo.id);
      setActivePane("editor");
    },
    onError: (error) => {
      const code = error instanceof ApiRequestError ? error.code : error instanceof Error ? error.message : null;
      setAppNoticeDialog({
        title: t("editor.duplicateFailedTitle"),
        description: code === "memo_duplicate_offline"
          ? t("editor.duplicateOffline")
          : code === "memo_duplicate_pending_changes"
            ? t("editor.duplicatePendingChanges")
            : code === "duplicate_too_large"
              ? t("editor.duplicateTooLarge")
              : code === "duplicate_resource_missing" || code === "duplicate_unsupported"
                ? t("editor.duplicateFilesUnavailable")
                : t("editor.duplicateFailed"),
      });
    },
  });

  const moveMemosMutation = useMutation({
    mutationFn: repository.moveMemos,
    onSuccess: async () => {
      clearMemoSelection();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["memo"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
      ]);
    },
  });

  const pinMemosMutation = useMutation({
    mutationFn: repository.pinMemos,
    onMutate: async ({ memoIds, isPinned }) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ["memos"] }),
        queryClient.cancelQueries({ queryKey: ["memo"] }),
      ]);

      const memoIdSet = new Set(memoIds);
      const previousMemoDetailQueries = queryClient.getQueriesData<{ memo: MemoDetail }>({ queryKey: ["memo"] });

      queryClient.setQueriesData<{ memo: MemoDetail }>({ queryKey: ["memo"] }, (current) =>
        current && memoIdSet.has(current.memo.id)
          ? {
              memo: { ...current.memo, isPinned },
            }
          : current
      );

      return { previousMemoDetailQueries };
    },
    onError: (_error, _variables, context) => {
      context?.previousMemoDetailQueries.forEach(([queryKey, data]) => {
        queryClient.setQueryData(queryKey, data);
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["memo"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
      ]);
    },
  });

  const { deleteMemosMutation, deleteMemoMutation, emptyTrashMutation } = useWorkspaceMemoRemoval({
    activePane,
    clearMemoSelection,
    htmlDrafts,
    memos,
    queryClient,
    repository,
    selectedMemoId,
    setActivePane,
    setAppNoticeDialog,
    setEmptyTrashConfirmationOpen,
    setSelectedMemoId,
    t,
  });

  const restoreMemoMutation = useMutation({
    mutationFn: repository.restoreMemo,
    onSuccess: (data) => {
      setMemoView("notebook");
      setSelectedTag(null);
      cacheMemoDetail(queryClient, data.memo, "notebook");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
        queryClient.invalidateQueries({ queryKey: ["resources"], refetchType: "all" }),
      ]);
      setSelectedNotebookId(data.memo.notebookId);
      markUserUrlNavigation();
      pendingQuickSwitcherMemoIdRef.current = data.memo.id;
      setRightView("editor");
      setSelectedMemoId(data.memo.id);
      setActivePane("editor");
    },
  });

  const selectedNotebook = notebooks.find((notebook) => notebook.id === selectedNotebookId) ?? null;
  const cachedSelectedMemo = detailMemoId
    ? queryClient.getQueryData<{ memo: MemoDetail }>(memoDetailQueryKey(detailMemoId, memoView))?.memo ?? null
    : null;
  const selectedMemo = memoQuery.data?.memo ?? cachedSelectedMemo;
  useEffect(() => {
    if (!listScope || !selectedMemo || !hiddenNotebookIds.includes(selectedMemo.notebookId)) return;
    clearPendingMemoSelection();
    clearMemoSelection();
    setSelectedMemoId(null);
  }, [listScope, selectedMemo, hiddenNotebookIds, clearPendingMemoSelection, clearMemoSelection, setSelectedMemoId]);
  const rowPage = memoView === "notebook" ? selectedMemo?.rowPage : undefined;
  const parentTable = useQuery({
    queryKey: rowPage ? memoDetailQueryKey(rowPage.tableId, "notebook") : ["no-parent-table"],
    queryFn: () => repository.getMemo(rowPage!.tableId),
    enabled: !!rowPage,
    networkMode: "offlineFirst",
    retry: false,
  });
  const saveTableSnapshot = async (memo: MemoDetail, syncPages?: boolean) => {
    await putLocalMemo(localDataScope, memo);
    cacheMemoDetail(queryClient, memo, "notebook");
    updateMemoSummaryInLists(queryClient, memoToSummary(memo));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
      queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
    ]);
    if (syncPages) await runQueuedSync();
  };
  const openRowPage = async (tableId: string, recordId: string) => {
    await runQueuedSync();
    if (window.edgeeverDesktop?.isAvailable) {
      const { openDesktopRowPage } = await import("@/lib/desktop-repository");
      const { memo, cached } = await openDesktopRowPage(tableId, recordId);
      if (!cached) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["memos"] }),
          queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
        ]);
      }
      if (selectedMemoIdRef.current === tableId) await handleOpenLinkedMemo(memo.id);
      return;
    }
    const mapping = await localDb.idMappings.get([localDataScope, tableId]);
    const id = mapping?.remoteId ?? tableId;
    const pendingChange = (memoId: string) => localDb.syncQueue.where("memoId").equals(memoId)
      .filter(item => !item.scope || item.scope === localDataScope).first();
    const pending = await pendingChange(id);
    if (pending) throw new Error(t("structuredTable.unsaved"));
    const { memo } = await api.openTablePage(id, recordId);
    if (selectedMemoIdRef.current !== tableId && selectedMemoIdRef.current !== id) return;
    const draft = await pendingChange(memo.id);
    if (draft) {
      await handleOpenLinkedMemo(memo.id);
      return;
    }
    await putLocalMemo(localDataScope, memo);
    revealCreatedMemo(memo);
  };
  const selectedDiagram = parseDiagramDocument(selectedMemo?.contentMarkdown);
  const selectedTableNote = hasTableDocumentMarker(selectedMemo?.contentMarkdown);
  const selectedHtmlNote = hasHtmlDocumentMarker(selectedMemo?.contentMarkdown);
  const saveHtmlBeforeSwitch = useCallback((nextId: string) => {
    const save = pendingEditorSaveRef.current;
    if (!save || !selectedHtmlNote || !selectedMemo || selectedMemo.id === nextId
      || memoView === "trash" || memoView === "shared" || selectedMemo.isDeleted
      || !htmlDrafts.has(selectedMemo.id)) return null;
    // A later route change may have already replaced the editor while saving.
    return save().then(saved => saved && pendingEditorSaveRef.current === save);
  }, [htmlDrafts, memoView, selectedHtmlNote, selectedMemo]);
  const {
    selectedMemoDetached,
    noteWindowsAvailable,
    focusDetachedMemo,
    forwardSyncToNoteWindows,
    handleOpenMemoInNewWindow,
    noteWindowCommandRef,
  } = useWorkspaceNoteWindows({
    selectedMemo,
    selectedMemoId,
    canOpenSelectedMemo: !selectedDiagram && !selectedTableNote && !selectedHtmlNote,
    pendingEditorSaveRef,
    queryClient,
    runQueuedSync,
    setAppNoticeDialog,
    t,
  });
  const selectedPosterNote = hasPosterDocumentMarker(selectedMemo?.contentMarkdown);
  const selectedWhiteboardNote = hasWhiteboardDocumentMarker(selectedMemo?.contentMarkdown);
  const selectedInfographicNote = Boolean(parseInfographicDocument(selectedMemo?.contentMarkdown));
  const desktopNotebookSidebarCollapsed = Boolean(isDesktop && notebookSidebarCollapsed);
  const desktopFocusModeActive = Boolean(
    isDesktop && desktopFocusMode && rightView === "editor" && selectedMemo && !memoSelectionModeActive
  );
  const selectionMoveNotebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const selectedMemosInCurrentList = useMemo(
    () => memos.filter((memo) => selectedMemoIds.has(memo.id)),
    [memos, selectedMemoIds]
  );

  useEffect(() => {
    const nextTargetId = resolveSelectionMoveTargetNotebookId(
      selectionMoveTargetNotebookId,
      selectionMoveNotebookOptions.map((option) => option.id),
      selectedNotebook?.id
    );

    if (nextTargetId !== selectionMoveTargetNotebookId) {
      setSelectionMoveTargetNotebookId(nextTargetId);
    }
  }, [selectedNotebook?.id, selectionMoveNotebookOptions, selectionMoveTargetNotebookId]);

  const handleCreateNotebook = (parentId?: string | null) => {
    setNotebookNameDialog({ mode: "create", parentId: parentId ?? null });
  };

  const handleRenameNotebook = (notebook: Notebook) => {
    setNotebookNameDialog({ mode: "rename", notebook });
  };

  const handleToggleAllNotes = async (notebook: Notebook) => {
    const hiddenFromAllNotes = !notebook.hiddenFromAllNotes;
    const title = t(hiddenFromAllNotes ? "notebookTree.hideFromAllNotes" : "notebookTree.showInAllNotes");
    if (listScope && hiddenFromAllNotes && selectedMemo?.notebookId === notebook.id
      && pendingEditorSaveRef.current && !await pendingEditorSaveRef.current()) {
      setAppNoticeDialog({ title, description: t("notebookTree.noteSaveFailed") });
      return;
    }
    updateNotebookMutation.mutate({ notebookId: notebook.id, payload: { hiddenFromAllNotes } }, {
      onError: () => setAppNoticeDialog({ title, description: t("notebookTree.visibilitySaveFailed") }),
    });
  };

  const handleSubmitNotebookName = (name: string) => {
    if (!notebookNameDialog) {
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      return;
    }

    if (notebookNameDialog.mode === "create") {
      createNotebookMutation.mutate(
        { name: trimmedName, parentId: notebookNameDialog.parentId },
        { onSuccess: () => setNotebookNameDialog(null) }
      );
      return;
    }

    if (trimmedName === notebookNameDialog.notebook.name) {
      setNotebookNameDialog(null);
      return;
    }

    updateNotebookMutation.mutate(
      { notebookId: notebookNameDialog.notebook.id, payload: { name: trimmedName } },
      { onSuccess: () => setNotebookNameDialog(null) }
    );
  };

  const handleDeleteNotebook = (notebook: Notebook) => {
    if (notebook.id === "nb_inbox" || notebook.slug === "inbox" || notebook.name === "等待分类") {
      setAppNoticeDialog({
        title: t("workspace.inboxDeleteTitle"),
        description: t("workspace.inboxDeleteDescription"),
      });
      return;
    }
    setNotebookDeleteConfirmation(notebook);
  };

  const handleImportScreenshot = (payload: DesktopScreenshotPayload) => importDesktopScreenshot(payload, {
    resolveNotebookId: async () => {
      const data = notebooksQuery.data ?? await queryClient.fetchQuery(notebooksQueryOptions);
      const availableNotebooks = data?.notebooks ?? [];
      return selectedNotebookId && memoView !== "trash" && availableNotebooks.some((notebook) => notebook.id === selectedNotebookId)
        ? selectedNotebookId
        : findInboxNotebookId(availableNotebooks);
    },
    repository,
    imageCompressionEnabled,
    onStart: () => {
      setTemplatesOpen(false);
      setMobileBottomNavActive("home");
      creatingMemoSelectionRef.current = true;
    },
    onImported: async (memo) => {
      await putLocalMemo(localDataScope, memo);
      revealCreatedMemo(memo);
    },
    onFailure: (reason) => {
      if (reason === "save-failed") creatingMemoSelectionRef.current = false;
      setAppNoticeDialog({
        title: t("memoList.importScreenshotFailedTitle"),
        description: t(reason === "empty" ? "memoList.importScreenshotEmpty" : "memoList.importScreenshotFailed"),
      });
    },
  });
  const handleImportScreenshotRef = useRef(handleImportScreenshot);
  handleImportScreenshotRef.current = handleImportScreenshot;

  const desktopShareNotebookId = selectedNotebookId && memoView !== "trash" && notebooks.some((notebook) => notebook.id === selectedNotebookId)
    ? selectedNotebookId
    : defaultMemoNotebookId;
  const pendingDesktopShares = useRef<DesktopSharePayload[]>([]);
  const handleImportDesktopShare = (payload: DesktopSharePayload) => importDesktopShare(payload, {
    notebookId: desktopShareNotebookId,
    repository,
    imageCompressionEnabled,
    onPending: (item) => {
      pendingDesktopShares.current.push(item);
      if (item.kind !== "file") setPendingWeChatShareCount((count) => count + 1);
    },
    onStart: (kind) => {
      setTemplatesOpen(false);
      setMobileBottomNavActive("home");
      creatingMemoSelectionRef.current = true;
      const setInProgress = kind === "file" ? setSharedFileImportsInProgress : setWeChatImportsInProgress;
      setInProgress((count) => count + 1);
    },
    onImported: async (memo) => {
      await putLocalMemo(localDataScope, memo).catch(() => undefined);
      revealCreatedMemo(memo);
    },
    onFailure: (kind, failure) => {
      if (failure.type !== "invalid") creatingMemoSelectionRef.current = false;
      if (failure.type === "reveal") return;
      if (kind === "file") {
        const reason = failure.type === "invalid" ? failure.reason : undefined;
        const description = reason === "too-large" ? "memoList.importSharedFileTooLarge"
          : reason === "unreadable" ? "memoList.importSharedFileUnreadable"
          : "memoList.importSharedFileFailed";
        setAppNoticeDialog({ title: t("memoList.importSharedFileFailedTitle"), description: t(description) });
      } else if (failure.type === "save") {
        setWeChatImportFailureId(failure.importId);
      } else {
        const description = failure.reason === "unsupported-messages" ? "memoList.importWeChatUnsupportedMessages"
          : failure.reason === "unrecognized" ? "memoList.importWeChatUnrecognized"
          : "memoList.importWeChatFailed";
        setAppNoticeDialog({
          title: t("memoList.importWeChatFailedTitle"),
          description: t(description),
        });
      }
    },
    onFinish: (kind) => {
      const setInProgress = kind === "file" ? setSharedFileImportsInProgress : setWeChatImportsInProgress;
      setInProgress((count) => Math.max(0, count - 1));
    },
  });
  const handleImportDesktopShareRef = useRef(handleImportDesktopShare);
  handleImportDesktopShareRef.current = handleImportDesktopShare;

  useEffect(() => {
    if (!desktopShareNotebookId) return;
    const queued = pendingDesktopShares.current.splice(0);
    if (queued.length === 0) return;
    setPendingWeChatShareCount(0);
    for (const payload of queued) {
      void handleImportDesktopShareRef.current(payload);
    }
  }, [desktopShareNotebookId]);

  const handleCreateMemo = (kind?: NoteCreateKind) => {
    const targetNotebookId = createMemoNotebookId;

    if (!targetNotebookId || memoView === "trash") {
      return;
    }

    // Desktop Cmd+N is handled by both the native menu and the in-app shortcut.
    // A second click can also land before React Query flips `isPending`.
    if (createMemoInFlightRef.current || createMemoMutation.isPending) {
      return;
    }
    createMemoInFlightRef.current = true;

    setTemplatesOpen(false);
    setMobileBottomNavActive("home");
    creatingMemoSelectionRef.current = true;
    if (kind === "poster") {
      void import("@/lib/poster-design/templates").then(async ({ buildPosterDesign, posterTemplateSampleCopy }) => {
        const zh = prefersChineseContent(i18n.language);
        const poster = await buildPosterDesign({ id: "folio", ...posterTemplateSampleCopy("folio", zh), width: 1080, height: 1440, zh });
        createMemoMutation.mutate({ notebookId: targetNotebookId, title: t("poster.name"), contentJson: markdownToDoc(posterFallbackMarkdown(poster)), contentMarkdown: serializePosterDocument(poster), tags: [] });
      }).catch(() => {
        createMemoInFlightRef.current = false;
        clearPendingCreatedMemo();
        setCreatedMemoEditId(null);
        setAppNoticeDialog({ title: t("poster.name"), description: t("poster.error") });
      });
      return;
    }
    if (kind === "whiteboard") {
      const whiteboard = createWhiteboardDocument();
      createMemoMutation.mutate({
        notebookId: targetNotebookId,
        title: t("whiteboard.name"),
        contentJson: markdownToDoc(whiteboardFallbackMarkdown(whiteboard)),
        contentMarkdown: serializeWhiteboardDocument(whiteboard),
        tags: [],
      });
      return;
    }
    if (kind === "html") {
      const document = createHtmlDocument(createHtmlStarter(t("html.starterHeading"), t("html.starterBody")));
      createMemoMutation.mutate({
        notebookId: targetNotebookId,
        title: t("html.name"),
        contentJson: markdownToDoc(htmlFallbackMarkdown(document)),
        contentMarkdown: serializeHtmlDocument(document),
        tags: [],
      });
      return;
    }
    if (kind === "infographic") {
      const infographic = createDefaultInfographicDocument();
      createMemoMutation.mutate({
        notebookId: targetNotebookId,
        title: t("infographic.name"),
        contentJson: markdownToDoc(infographicFallbackMarkdown(infographic)),
        contentMarkdown: serializeInfographicDocument(infographic),
        tags: [],
      });
      return;
    }
    if (kind === "table") {
      const table = createStarterTableDocument({
        name: t("structuredTable.defaultFields.name"),
        status: t("structuredTable.defaultFields.status"),
        date: t("structuredTable.defaultFields.date"),
        effort: t("structuredTable.starterFields.effort"),
        cover: t("structuredTable.starterFields.cover"),
        sampleRows: [
          t("structuredTable.starterRows.first"),
          t("structuredTable.starterRows.second"),
          t("structuredTable.starterRows.third"),
        ],
        notStarted: t("structuredTable.defaultFields.notStarted"),
        inProgress: t("structuredTable.defaultFields.inProgress"),
        done: t("structuredTable.defaultFields.done"),
      });
      createMemoMutation.mutate({
        notebookId: targetNotebookId,
        title: t("structuredTable.name"),
        contentJson: markdownToDoc(tableFallbackMarkdown(table)),
        contentMarkdown: serializeTableDocument(table),
        tags: [],
      });
      return;
    }
    if (!kind) {
      createMemoMutation.mutate({ notebookId: targetNotebookId, title: "", contentMarkdown: "", tags: [] });
      return;
    }
    const seed = createDefaultDiagramDocument(kind, {
      mindMapRoot: t("diagram.seed.mindMapRoot"),
      mindMapCapture: t("diagram.seed.mindMapCapture"),
      mindMapOrganize: t("diagram.seed.mindMapOrganize"),
      mindMapShare: t("diagram.seed.mindMapShare"),
      mindMapQuickNotes: t("diagram.seed.mindMapQuickNotes"),
      mindMapSync: t("diagram.seed.mindMapSync"),
      mindMapNotebooks: t("diagram.seed.mindMapNotebooks"),
      mindMapPublicLinks: t("diagram.seed.mindMapPublicLinks"),
      flowchartStart: t("diagram.seed.flowchartStart"),
      flowchartProcess: t("diagram.seed.flowchartProcess"),
      flowchartEnd: t("diagram.seed.flowchartEnd"),
      architectureSystem: t("diagram.seed.architectureSystem"),
      architectureClient: t("diagram.seed.architectureClient"),
      architectureApi: t("diagram.seed.architectureApi"),
      architectureDatabase: t("diagram.seed.architectureDatabase"),
      architectureStorage: t("diagram.seed.architectureStorage"),
      architectureQuery: t("diagram.seed.architectureQuery"),
      architectureFiles: t("diagram.seed.architectureFiles"),
    });
    const createDiagramMemo = (diagram: typeof seed) => createMemoMutation.mutate({
      notebookId: targetNotebookId,
      title: kind === "mind-map" ? t("diagram.mindMap") : kind === "architecture" ? t("diagram.architecture") : t("diagram.flowchart"),
      contentJson: markdownToDoc(diagramFallbackMarkdown(diagram)),
      contentMarkdown: serializeDiagramDocument(diagram),
      tags: [],
    });
    // The layout module ships with the lazily loaded diagram editor. If it
    // cannot load, keep the starter geometry rather than failing the note.
    void import("@/lib/diagram-layout")
      .then(({ fitDefaultDiagramLabels }) => fitDefaultDiagramLabels(seed), () => seed)
      .then(createDiagramMemo);
  };

  const handleImportMarkdownFiles = async (files: File[]) => {
    const targetNotebookId = createMemoNotebookId;

    if (!targetNotebookId || memoView === "trash") return;
    if (files.length !== 1) {
      setAppNoticeDialog({
        title: t("memoList.importMarkdownFailedTitle"),
        description: t("memoList.importMarkdownSingleFile"),
      });
      return;
    }

    const [file] = files;
    const htmlFile = isHtmlFile(file);
    if (!isMarkdownFile(file) && !htmlFile) {
      setAppNoticeDialog({
        title: t("memoList.importMarkdownFailedTitle"),
        description: t("memoList.importMarkdownUnsupported"),
      });
      return;
    }

    try {
      const htmlPayload = htmlFile ? await readHtmlFile(file) : null;
      const payload = htmlPayload ?? await readMarkdownFile(file);
      setTemplatesOpen(false);
      setMobileBottomNavActive("home");
      creatingMemoSelectionRef.current = true;
      await createMemoMutation.mutateAsync({
        notebookId: targetNotebookId,
        title: payload.title,
        contentJson: htmlPayload?.contentJson,
        contentMarkdown: payload.contentMarkdown,
        tags: payload.tags ?? [],
      });
    } catch {
      setAppNoticeDialog({
        title: t("memoList.importMarkdownFailedTitle"),
        description: t("memoList.importMarkdownReadFailed"),
      });
    }
  };

  const handleSaveAsTemplate = async (memo: MemoDetail, name: string) => {
    await saveTemplateMutation.mutateAsync({
      name,
      memoId: memo.id,
      title: memo.title,
      contentMarkdown: memo.contentMarkdown,
      tags: memo.tags,
    });
  };

  const handleUseSavedTemplate = (template: SavedMemoTemplate) => {
    if (!createMemoNotebookId || memoView === "trash") return;
    useTemplateMutation.mutate({
      templateId: template.id,
      notebookId: createMemoNotebookId,
      locale: i18n.resolvedLanguage,
    });
  };

  const handleMobileDefaultEditConsumed = useCallback(() => {
    pendingCreatedMemoIdRef.current = null;
    setCreatedMemoEditId(null);
  }, []);

  const handleMoveNotebook = (
    notebookId: string,
    targetNotebookId: string,
    position: NotebookDropPosition
  ) => {
    if (notebookId === targetNotebookId) {
      return;
    }

    const target = notebooks.find((notebook) => notebook.id === targetNotebookId);
    if (!target) {
      return;
    }

    updateNotebookMutation.mutate({
      notebookId,
      payload: {
        parentId: position === "inside" ? target.id : target.parentId,
        sortOrder: position === "inside" ? Date.now() : getNotebookDropSortOrder(notebooks, target, position),
      },
    });
  };

  const handleMoveSelectedMemos = (targetNotebookId: string) => {
    if (selectedMemoIds.size === 0 || memoView === "trash") {
      return;
    }

    const memoIds = getMemoIdsNeedingMove(memos, Array.from(selectedMemoIds), targetNotebookId);
    if (memoIds.length === 0) {
      return;
    }

    moveMemosMutation.mutate({
      memoIds,
      notebookId: targetNotebookId,
    });
  };

  const handleMoveDraggedMemos = (memoIds: string[], targetNotebookId: string) => {
    if (memoView === "trash" || moveMemosMutation.isPending) {
      return;
    }

    const movableMemoIds = getMemoIdsNeedingMove(memos, memoIds, targetNotebookId);
    if (movableMemoIds.length === 0) {
      return;
    }

    moveMemosMutation.mutate({
      memoIds: movableMemoIds,
      notebookId: targetNotebookId,
    });
  };

  const handleMoveMemoFromList = (memoId: string, targetNotebookId: string) => {
    if (memoView !== "notebook") {
      return;
    }

    const memoIds = getMemoIdsNeedingMove(memos, [memoId], targetNotebookId);
    if (memoIds.length === 0) {
      return;
    }

    moveMemosMutation.mutate({
      memoIds,
      notebookId: targetNotebookId,
    });
  };

  const handleToggleMemoPinned = (memo: MemoSummary) => {
    if (memoView !== "notebook") {
      return;
    }

    pinMemosMutation.mutate({
      memoIds: [memo.id],
      isPinned: !memo.isPinned,
    });
  };

  const handlePinSelectedMemos = (isPinned: boolean) => {
    if (selectedMemoIds.size === 0 || memoView === "trash") {
      return;
    }

    pinMemosMutation.mutate(
      {
        memoIds: Array.from(selectedMemoIds),
        isPinned,
      },
      {
        onSuccess: clearMemoSelection,
      }
    );
  };

  const handleDuplicateMemo = (memo: { id: string; title: string | null }) => {
    if (duplicateMemoMutation.isPending || memoView !== "notebook") return;
    duplicateMemoMutation.mutate({
      memoId: memo.id,
      title: t("editor.duplicateTitle", { title: getMemoDisplayTitle(memo.title, t("common.untitledMemo")) }).slice(0, 160),
    });
  };

  const handleMerge = () => {
    if (mergeMutation.isPending || selectedMemoIds.size < 2 || memoView !== "notebook") {
      return;
    }

    mergeMutation.mutate({
      memoIds: Array.from(selectedMemoIds),
      notebookId: selectedNotebookId ?? undefined,
    });
  };

  const handleExportSelectedMemos = () => {
    if (selectedMemoIds.size === 0 || memoView === "trash" || isExportingSelectedMemos) {
      return;
    }

    setIsExportingSelectedMemos(true);
    setSelectedMarkdownExportProgress({ completed: 0, total: selectedMemoIds.size });
    void (async () => {
      const { exportSelectedMemosAsMarkdownZip } = await import("@/lib/selected-markdown-export");
      return exportSelectedMemosAsMarkdownZip({
        memoIds: Array.from(selectedMemoIds),
        listNotebooks: api.listNotebooks,
        getPage: api.getMarkdownExportPage,
        getResourceBlob: api.getResourceBlob,
        onProgress: setSelectedMarkdownExportProgress,
      });
    })().then((result) => {
      if (result.status === "too-many") {
        setAppNoticeDialog({
          title: t("workspace.selection.export"),
          description: t("workspace.selection.exportTooMany", { max: result.max }),
        });
        return;
      }
      if (result.status === "local-only") {
        setAppNoticeDialog({
          title: t("workspace.selection.export"),
          description: t("workspace.selection.exportLocalOnly"),
        });
        return;
      }
      if (result.status === "empty") {
        setAppNoticeDialog({
          title: t("workspace.selection.export"),
          description: t("workspace.selection.exportEmpty"),
        });
        return;
      }
      if (result.skippedLocal > 0) {
        setAppNoticeDialog({
          title: t("workspace.selection.export"),
          description: t("workspace.selection.exportCompleteWithSkipped", { count: result.skippedLocal }),
        });
      }
    }).catch((error: unknown) => {
      console.error("Failed to export selected notes as Markdown ZIP", error);
      setAppNoticeDialog({
        title: t("workspace.selection.export"),
        description: error instanceof MarkdownExportMemoryLimitError
          ? t("dataExport.largeBackupRequiresStreaming")
          : t("workspace.selection.exportError"),
      });
    }).finally(() => {
      setIsExportingSelectedMemos(false);
    });
  };

  const handleDeleteSelectedMemos = () => {
    if (selectedMemoIds.size === 0) {
      return;
    }

    if (memoView !== "trash") {
      deleteMemosMutation.mutate({
        memoIds: Array.from(selectedMemoIds),
        permanent: false,
      });
      return;
    }

    setMemoDeleteConfirmation({
      kind: "bulk",
      memoIds: Array.from(selectedMemoIds),
      permanent: true,
    });
  };

  const allSelectedMemosPinned =
    selectedMemosInCurrentList.length > 0 && selectedMemosInCurrentList.every((memo) => memo.isPinned);
  const selectedPinTarget = !allSelectedMemosPinned;
  const selectionPinLabel = allSelectedMemosPinned ? t("workspace.selection.unpin") : t("workspace.selection.pin");
  const selectionPinTitle =
    selectedMemoIds.size === 0
      ? t("workspace.selection.chooseMemo")
      : memoView === "trash"
        ? t("workspace.selection.trashCannotPin")
        : pinMemosMutation.isPending
          ? t("workspace.selection.updatingPin")
          : selectionPinLabel;
  const selectedMemosNeedingMove = getMemoIdsNeedingMove(
    memos,
    Array.from(selectedMemoIds),
    selectionMoveTargetNotebookId
  );
  const canMoveSelectedMemos = selectedMemosNeedingMove.length > 0;
  const selectionMoveTitle =
    selectedMemoIds.size === 0
      ? t("workspace.selection.chooseMemo")
      : memoView === "trash"
        ? t("workspace.selection.trashCannotMove")
        : notebooks.length === 0
          ? t("workspace.selection.noMovableNotebook")
          : moveMemosMutation.isPending
            ? t("workspace.selection.moving")
            : !canMoveSelectedMemos
              ? t("workspace.selection.alreadyInNotebook")
              : t("workspace.selection.move");
  const selectionMergeTitle =
    selectedMemoIds.size < 2
      ? t("workspace.selection.needTwoMemos")
      : memoView === "trash"
        ? t("workspace.selection.trashCannotMerge")
        : mergeMutation.isPending
          ? t("workspace.selection.merging")
          : t("workspace.selection.merge");
  const selectionExportTitle =
    selectedMemoIds.size === 0
      ? t("workspace.selection.chooseMemo")
      : memoView === "trash"
        ? t("workspace.selection.trashCannotExport")
        : isExportingSelectedMemos
          ? t("workspace.selection.exportProgress", {
            completed: selectedMarkdownExportProgress.completed,
            total: selectedMarkdownExportProgress.total,
          })
          : t("workspace.selection.exportHint");
  const selectionDeleteTitle =
    selectedMemoIds.size === 0
      ? t("workspace.selection.chooseMemo")
      : deleteMemosMutation.isPending || deleteMemoMutation.isPending
        ? t("workspace.selection.deleting")
        : memoView === "trash"
          ? t("workspace.selection.permanentDelete")
          : t("workspace.selection.delete");
  const memoSelectionActionBar = memoSelectionModeActive ? (
    <MemoSelectionActionBar
      canMove={canMoveSelectedMemos}
      deleteTitle={selectionDeleteTitle}
      exportTitle={selectionExportTitle}
      isDeleting={deleteMemosMutation.isPending || deleteMemoMutation.isPending}
      isExporting={isExportingSelectedMemos}
      isMerging={mergeMutation.isPending}
      isMoving={moveMemosMutation.isPending}
      isPinning={pinMemosMutation.isPending}
      isTrashView={memoView === "trash"}
      mergeTitle={selectionMergeTitle}
      moveNotebookOptions={selectionMoveNotebookOptions}
      moveTargetNotebookId={selectionMoveTargetNotebookId}
      moveTitle={selectionMoveTitle}
      onClearSelection={clearMemoSelection}
      onDelete={handleDeleteSelectedMemos}
      onExport={handleExportSelectedMemos}
      onMerge={handleMerge}
      onMove={() => handleMoveSelectedMemos(selectionMoveTargetNotebookId)}
      onMoveTargetChange={setSelectionMoveTargetNotebookId}
      onPin={() => handlePinSelectedMemos(selectedPinTarget)}
      pinLabel={selectionPinLabel}
      pinTarget={selectedPinTarget}
      pinTitle={selectionPinTitle}
      selectedCount={selectedMemoIds.size}
    />
  ) : null;

  const handleDeleteMemoFromList = (memoId: string) => {
    if (memoView === "shared") return;
    if (memoView !== "trash") {
      deleteMemoMutation.mutate({ memoId, permanent: false });
      return;
    }
    setMemoDeleteConfirmation({ kind: "single", memoIds: [memoId], permanent: true });
  };

  const handleConfirmMemoDeletion = () => {
    if (!memoDeleteConfirmation) {
      return;
    }

    const { kind, memoIds, permanent } = memoDeleteConfirmation;
    setMemoDeleteConfirmation(null);

    if (kind === "bulk") {
      deleteMemosMutation.mutate({ memoIds, permanent });
      return;
    }

    const [memoId] = memoIds;
    if (memoId) {
      deleteMemoMutation.mutate({ memoId, permanent });
    }
  };

  const handleRestoreMemoFromList = (memoId: string) => {
    restoreMemoMutation.mutate(memoId);
  };

  const handleEmptyTrash = () => {
    setEmptyTrashConfirmationOpen(true);
  };

  const handleConfirmEmptyTrash = () => {
    emptyTrashMutation.mutate();
  };

  const handleSelectNotebook = (notebookId: string) => {
    clearPendingMemoSelection();
    markUserUrlNavigation();
    setMemoView("notebook");
    setSelectedSharedNotebookId(null);
    setSelectedTag(null);
    setSelectedNotebookId(notebookId);
    setRightView("editor");
    setMobileBottomNavActive("home");
    clearMemoSelection();
    clearPendingCreatedMemo();
    setCreatedMemoEditId(null);
    setMobileNotebookPickerOpen(false);
    setActivePane("memos");
  };

  const handleSelectAllMemos = (remember = true) => {
    setStartupNotebookTarget(null);
    if (remember) rememberWorkspaceNotebook(preferenceScope, null);
    // An explicit All notes selection takes precedence over the startup default.
    demoNotebookAutoSelectionHandledRef.current = true;
    clearPendingMemoSelection();
    markUserUrlNavigation();
    setMemoView("notebook");
    setSelectedSharedNotebookId(null);
    setSelectedTag(null);
    setSelectedNotebookId(null);
    setRightView("editor");
    setMobileBottomNavActive("home");
    clearMemoSelection();
    clearPendingCreatedMemo();
    setCreatedMemoEditId(null);
    setMobileNotebookPickerOpen(false);
    setActivePane("memos");
  };

  const handleOpenSharedWithMe = () => {
    clearPendingMemoSelection();
    markUserUrlNavigation();
    setMemoView("shared");
    setSelectedSharedNotebookId(null);
    setSelectedTag(null);
    setRightView("editor");
    setMobileBottomNavActive("home");
    clearMemoSelection();
    clearPendingCreatedMemo();
    setCreatedMemoEditId(null);
    setSelectedMemoId(null);
    setMobileNotebookPickerOpen(false);
    setActivePane("memos");
  };

  const handleMobileHome = () => {
    setStartupNotebookTarget(null);
    if (memoView === "notebook" && !selectedTag) rememberWorkspaceNotebook(preferenceScope, null);
    clearPendingMemoSelection();
    markUserUrlNavigation();
    if (memoView === "trash") {
      setMemoView("notebook");
    }
    setMobileBottomNavActive("home");
    setSelectedTag(null);
    setSelectedNotebookId(null);
    setSearch("");
    clearMemoSelection();
    clearPendingCreatedMemo();
    setCreatedMemoEditId(null);
    setActivePane("memos");
  };

  const handleSelectTag = (tag: string) => {
    clearPendingMemoSelection();
    markUserUrlNavigation();
    setMemoView("notebook");
    setSelectedTag(tag);
    setSelectedNotebookId(null);
    setRightView("editor");
    setMobileBottomNavActive("home");
    clearMemoSelection();
    clearPendingCreatedMemo();
    setCreatedMemoEditId(null);
    setSelectedMemoId(null);
    setActivePane("memos");
  };

  const handleMobileSearch = useCallback(() => {
    setMobileBottomNavActive("search");
    setActivePane("memos");
    setMobileSearchFocusToken((value) => value + 1);
  }, []);

  const handleGlobalSearch = useCallback(() => {
    clearPendingMemoSelection();
    markUserUrlNavigation();
    setMemoView("notebook");
    setSelectedTag(null);
    setSelectedNotebookId(null);
    setMemoFilterMode("all");
    setRightView("editor");
    clearMemoSelection();
    handleMobileSearch();
  }, [clearMemoSelection, clearPendingMemoSelection, handleMobileSearch, markUserUrlNavigation, setSelectedNotebookId]);

  const handleOpenQuickSwitcherMemo = useCallback(async (memo: MemoSummary) => {
    const pending = saveHtmlBeforeSwitch(memo.id);
    if (pending && !await pending) {
      setQuickSwitcherOpen(false);
      return;
    }
    focusDetachedMemo(memo.id);
    pendingQuickSwitcherMemoIdRef.current = memo.id;
    setQuickSwitcherOpen(false);
    setQuickSwitcherQuery("");
    markUserUrlNavigation();
    setMemoView("notebook");
    setSelectedTag(null);
    setSelectedNotebookId(memo.notebookId);
    setSearch("");
    setMemoFilterMode("all");
    setRightView("editor");
    clearMemoSelection();
    clearPendingCreatedMemo();
    setCreatedMemoEditId(null);
    setSelectedMemoId(memo.id);
    setActivePane("editor");
  }, [clearMemoSelection, clearPendingCreatedMemo, focusDetachedMemo, markUserUrlNavigation, saveHtmlBeforeSwitch, setSelectedMemoId, setSelectedNotebookId]);

  const handleOpenPluginNote = useCallback((memoId: string, notebookId: string, options?: { search?: string; heading?: string | null }) => {
    focusDetachedMemo(memoId);
    setRequestedPluginPanel(null);
    markUserUrlNavigation();
    setMemoView("notebook");
    setSelectedTag(null);
    if (notebookId) setSelectedNotebookId(notebookId);
    setSearch("");
    setMemoFilterMode("all");
    setRightView("editor");
    setMobileBottomNavActive("home");
    clearMemoSelection();
    clearPendingCreatedMemo();
    setCreatedMemoEditId(null);
    pendingQuickSwitcherMemoIdRef.current = memoId;
    setSelectedMemoId(memoId);
    setActivePane("editor");
    if (options?.search || options?.heading) {
      pluginNavigationRequestIdRef.current += 1;
      setPluginNavigationRequest({
        id: pluginNavigationRequestIdRef.current,
        noteId: memoId,
        ...(options.search ? { search: options.search } : {}),
        ...(options.heading ? { heading: options.heading } : {}),
      });
    } else {
      setPluginNavigationRequest(null);
    }
  }, [clearMemoSelection, clearPendingCreatedMemo, focusDetachedMemo, markUserUrlNavigation, setSelectedMemoId, setSelectedNotebookId]);

  const handleOpenLinkedMemo = useMemoLinkNavigation({
    repository,
    navigationScope: JSON.stringify([
      route.pathname, route.search, memoView, selectedNotebookId, selectedMemoId,
      selectedTag, search, memoFilterMode, activePane, rightView,
    ]),
    onOpen: (memo, options) => {
      cacheMemoDetail(queryClient, memo, "notebook");
      handleOpenPluginNote(memo.id, memo.notebookId, options?.heading ? { heading: options.heading } : undefined);
    },
    onError: () => setAppNoticeDialog({
      title: t("memoList.openMemo"),
      description: t("workspaceDialogs.openMemoFailed"),
    }),
  });
  const linkedRowTable = useMemo(() => {
    const tableMemo = rowPage && parentTable.data?.memo && !parentTable.data.memo.isDeleted ? parentTable.data.memo : null;
    if (!tableMemo || !rowPage) return null;
    const tableDoc = parseTableDocument(tableMemo.contentMarkdown);
    if (!tableDoc || !getTablePageField(tableDoc) || !tableDoc.records.some((item) => item.id === rowPage.recordId)) return null;
    return {
      title: tableMemo.title?.trim() || t("structuredTable.name"),
      onOpen: () => { void handleOpenLinkedMemo(rowPage.tableId); },
    };
  }, [handleOpenLinkedMemo, parentTable.data?.memo, rowPage, t]);

  useEffect(() => {
    return pluginHost.setNavigationAdapter({ openNote: handleOpenPluginNote });
  }, [handleOpenPluginNote, pluginHost]);

  useEffect(() => {
    return pluginHost.setNotificationAdapter({
      permission: () => {
        if (window.edgeeverDesktop?.showNotification) return "granted";
        if (typeof Notification === "undefined") return "unsupported";
        return Notification.permission;
      },
      requestPermission: async () => {
        if (window.edgeeverDesktop?.showNotification) return "granted";
        if (typeof Notification === "undefined" || typeof Notification.requestPermission !== "function") {
          return "unsupported";
        }
        return await Notification.requestPermission();
      },
      send: async (pluginId, input) => {
        let systemShown = false;
        if (window.edgeeverDesktop?.showNotification) {
          try {
            const res = await window.edgeeverDesktop.showNotification({
              title: input.title,
              body: input.body,
              memoId: input.noteId ?? null,
            });
            systemShown = Boolean(res?.shown);
          } catch {
            systemShown = false;
          }
        } else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          try {
            const webNotification = new Notification(input.title, { body: input.body });
            webNotification.onclick = () => {
              window.focus();
              if (input.onClick) {
                void Promise.resolve(input.onClick()).catch(() => {});
              } else if (input.noteId) {
                void repository.getMemo(input.noteId).then(({ memo }) => {
                  if (!memo.isDeleted) handleOpenPluginNote(memo.id, memo.notebookId);
                }).catch(() => {});
              }
            };
            systemShown = true;
          } catch {
            systemShown = false;
          }
        }
        setActivePluginNotification({ pluginId, input });
        return { systemShown, bannerShown: true };
      },
      dismissForPlugin: (pluginId) => {
        setActivePluginNotification((current) => (current?.pluginId === pluginId ? null : current));
      },
    });
  }, [handleOpenPluginNote, pluginHost, repository]);

  useEffect(() => {
    if (shouldDiscardPluginNoteSearchRequest(pluginNavigationRequest, selectedMemoId)) {
      setPluginNavigationRequest(null);
    }
  }, [pluginNavigationRequest, selectedMemoId]);

  const handleCancelMobileSearch = () => {
    clearPendingMemoSelection();
    setSearch("");
    setMobileBottomNavActive("home");
    clearMemoSelection();
    setActivePane("memos");
  };

  const handleSearchChange = (query: string) => {
    if (query !== search) clearPendingMemoSelection();
    setSearch(query);
  };

  const handleFilterModeChange = (mode: MemoFilterMode) => {
    if (mode !== memoFilterMode) clearPendingMemoSelection();
    setMemoFilterMode(mode);
  };

  const handleSortModeChange = (mode: MemoSortMode) => {
    if (mode !== memoSortMode) clearPendingMemoSelection();
    setSessionSorts(previous => new Map(previous).set(sortNotebookId, mode));
    writeMemoSortPreference(mode, sortNotebookId);
  };

  const clearHiddenMobileSearch = () => {
    if (!isDesktopViewport()) {
      setSearch("");
    }
  };

  const handleOpenAssets = () => {
    clearHiddenMobileSearch();
    navigateToolRoute(WORKSPACE_ASSETS_PATH);
    setRightView("assets");
    setMobileBottomNavActive("home");
    setActivePane("editor");
  };

  const handleOpenTags = () => {
    clearHiddenMobileSearch();
    navigateToolRoute(WORKSPACE_TAGS_PATH);
    setRightView("tags");
    setMobileBottomNavActive("home");
    setActivePane("editor");
  };

  const handleOpenTemplates = () => {
    clearHiddenMobileSearch();
    navigateToolRoute(WORKSPACE_TEMPLATES_PATH);
    setRightView("templates");
    setMobileBottomNavActive("templates");
    setActivePane("editor");
  };

  const handleOpenAiPrompts = () => {
    clearHiddenMobileSearch();
    navigateToolRoute(WORKSPACE_AI_PROMPTS_PATH);
    setRightView("ai-prompts");
    setMobileBottomNavActive("templates");
    setActivePane("editor");
  };

  const handleOpenSettings = () => {
    clearHiddenMobileSearch();
    navigateToolRoute(WORKSPACE_SETTINGS_PATH);
    setRightView("settings");
    setMobileBottomNavActive("settings");
    setActivePane("editor");
  };

  const handleOpenPluginManager = () => {
    clearHiddenMobileSearch();
    navigateToolRoute(WORKSPACE_PLUGINS_PATH);
    setRightView("plugins");
    setMobileBottomNavActive("home");
    setActivePane("editor");
  };

  const handleOpenExecutionCenter = () => {
    clearHiddenMobileSearch();
    navigateToolRoute(WORKSPACE_EXECUTION_CENTER_PATH);
    setRightView("execution-center");
    setMobileBottomNavActive("home");
    setActivePane("editor");
  };

  const handleCloseExecutionCenter = () => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
    if (!isDesktopViewport()) {
      setActivePane("memos");
    }
  };

  const handleCloseAssets = () => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
  };

  const handleCloseTemplates = () => {
    setTemplatesOpen(false);
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
  };

  const handleCloseAiPrompts = () => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
  };

  const handleCloseSettings = () => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
    if (!isDesktopViewport()) {
      setActivePane("memos");
    }
  };

  const handleClosePluginMarketplace = () => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
    if (!isDesktopViewport()) {
      setActivePane("memos");
    }
  };

  const focusFullscreenRef = useRef<ReturnType<typeof createFocusFullscreen> | null>(null);
  useEffect(() => {
    if (window.edgeeverDesktop?.isAvailable) return;
    const fullscreen = createFocusFullscreen(document, () => {
      runWorkspaceViewTransition(() => setDesktopFocusMode(false));
    });
    focusFullscreenRef.current = fullscreen;
    return () => {
      focusFullscreenRef.current = null;
      fullscreen.dispose();
    };
  }, [setDesktopFocusMode]);

  useEffect(() => {
    if (!desktopFocusModeActive) focusFullscreenRef.current?.setEnabled(false);
  }, [desktopFocusModeActive]);

  const updateDesktopFocusMode = useCallback((enabled: boolean) => {
    focusFullscreenRef.current?.setEnabled(enabled);
    runWorkspaceViewTransition(() => {
      setDesktopFocusMode(enabled);
    });
  }, [setDesktopFocusMode]);

  const toggleDesktopFocusMode = useCallback(() => {
    updateDesktopFocusMode(!desktopFocusModeActive);
  }, [desktopFocusModeActive, updateDesktopFocusMode]);

  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.isAvailable) return;
    const removeCommandListener = bridge.onCommand((command) => {
      if (noteWindowCommandRef.current(command)) return;
      if (command === "new-memo") handleCreateMemo();
      if (command === "new-notebook") handleCreateNotebook();
      if (command === "focus-search") handleGlobalSearch();
      if (command === "toggle-focus-mode") toggleDesktopFocusMode();
      if (command === "sync-now") {
        void runQueuedSync();
      }
      if (command === "backup-now") {
        void bridge.sidecarRequest("storage.backup", {});
      }
      if (command.startsWith("open-memo:")) {
        const payload = command.slice("open-memo:".length);
        const hashIndex = payload.indexOf("#");
        const memoId = hashIndex >= 0 ? payload.slice(0, hashIndex) : payload;
        let heading: string | null = null;
        if (hashIndex >= 0) {
          try {
            heading = decodeURIComponent(payload.slice(hashIndex + 1)).trim() || null;
          } catch {
            heading = payload.slice(hashIndex + 1).trim() || null;
          }
        }
        if (memoId) {
          void handleOpenLinkedMemo(memoId, heading ? { heading } : undefined);
        }
      }
    });
    // Register screenshot and WeChat listeners before Markdown signals renderer readiness.
    const removeWeChatListener = bridge.onImportWeChatChat?.((payload) => {
      void handleImportDesktopShareRef.current(payload);
    }) ?? (() => {});
    const removeScreenshotListener = bridge.onImportScreenshot?.((payload) => {
      void handleImportScreenshotRef.current(payload);
    }) ?? (() => {});
    const removeMarkdownListener = bridge.onImportMarkdown((payload) => {
      const notebookId = selectedNotebookId && notebooks.some((notebook) => notebook.id === selectedNotebookId)
        ? selectedNotebookId
        : defaultMemoNotebookId;
      if (!notebookId) return;
      const title = payload.name.replace(/\.(?:md|markdown)$/i, "").trim();
      createMemoMutation.mutate({ notebookId, title, contentMarkdown: payload.content, tags: [] });
    });
    return () => {
      removeCommandListener();
      removeWeChatListener();
      removeMarkdownListener();
      removeScreenshotListener();
    };
  }, [createMemoMutation, defaultMemoNotebookId, handleCreateMemo, handleCreateNotebook, handleGlobalSearch, handleOpenLinkedMemo, notebooks, selectedNotebookId, toggleDesktopFocusMode]);

  const handleWorkspaceBackRequest = useCallback(() => {
    if (appNoticeDialog) {
      setAppNoticeDialog(null);
      return true;
    }

    if (pendingCatalogTrustPluginIds.length > 0) {
      setPendingCatalogTrustPluginIds([]);
      return true;
    }

    if (notebookDeleteConfirmation) {
      if (!deleteNotebookMutation.isPending) {
        setNotebookDeleteConfirmation(null);
      }
      return true;
    }

    if (notebookNameDialog) {
      if (!createNotebookMutation.isPending && !updateNotebookMutation.isPending) {
        setNotebookNameDialog(null);
      }
      return true;
    }

    if (memoDeleteConfirmation) {
      if (!deleteMemosMutation.isPending && !deleteMemoMutation.isPending) {
        setMemoDeleteConfirmation(null);
      }
      return true;
    }

    if (emptyTrashConfirmationOpen) {
      if (!emptyTrashMutation.isPending) {
        setEmptyTrashConfirmationOpen(false);
      }
      return true;
    }

	    if (mobileNotebookPickerOpen) {
	      setMobileNotebookPickerOpen(false);
	      return true;
	    }

	    if (mobileListActionsOpen) {
	      setMobileListActionsOpen(false);
	      return true;
	    }

	    if (mobileMoveOpen) {
	      setMobileMoveOpen(false);
	      return true;
	    }

	    if (mobileMoreOpen) {
	      setMobileMoreOpen(false);
	      return true;
	    }

	    if (mobileSearchActive) {
	      handleCancelMobileSearch();
      return true;
    }

    if (templatesOpen) {
      handleCloseTemplates();
      return true;
    }

    if (desktopFocusModeActive) {
      updateDesktopFocusMode(false);
      return true;
    }

    if (rightView === "settings") {
      handleCloseSettings();
      return true;
    }

    if (rightView === "plugins") {
      handleClosePluginMarketplace();
      return true;
    }

    if (rightView === "execution-center") {
      handleCloseExecutionCenter();
      return true;
    }

    if (rightView === "tags") {
      handleCloseAssets();
      return true;
    }

    if (rightView === "assets") {
      handleCloseAssets();
      return true;
    }

    if (memoSelectionModeActive) {
      clearMemoSelection();
      return true;
    }

    if (visibleActivePane === "editor" || visibleActivePane === "notebooks") {
      clearPendingCreatedMemo();
      setActivePane("memos");
      return true;
    }

    return false;
  }, [
    visibleActivePane,
    desktopFocusModeActive,
    appNoticeDialog,
    pendingCatalogTrustPluginIds,
    rightView,
    clearMemoSelection,
    createNotebookMutation.isPending,
    deleteMemoMutation.isPending,
    deleteMemosMutation.isPending,
    deleteNotebookMutation.isPending,
    emptyTrashConfirmationOpen,
    emptyTrashMutation.isPending,
    handleCloseAssets,
    handleCloseSettings,
    handleCloseExecutionCenter,
    handleCloseTemplates,
    handleSelectAllMemos,
    handleCancelMobileSearch,
	    memoDeleteConfirmation,
	    memoSelectionModeActive,
	    mobileListActionsOpen,
	    mobileNotebookPickerOpen,
	    mobileMoveOpen,
	    mobileMoreOpen,
	    mobileSearchActive,
    notebookDeleteConfirmation,
    notebookNameDialog,
    templatesOpen,
    updateNotebookMutation.isPending,
    updateDesktopFocusMode,
  ]);

  useBrowserBackLayer(workspaceBackTargetActive, handleWorkspaceBackRequest);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isBackShortcut =
        event.key === "Escape" ||
        event.key === "BrowserBack" ||
        (!event.ctrlKey && !event.metaKey && event.altKey && event.key === "ArrowLeft");

      if (!isBackShortcut || event.defaultPrevented || isTextEntryTarget(event.target)) {
        return;
      }

      if (!handleWorkspaceBackRequest()) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleWorkspaceBackRequest]);

  useEffect(() => {
    const handleWorkspaceShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }

      const action = getShortcutActionForEvent(event, shortcutSettings);
      if (!action) {
        return;
      }

      if (action === "openQuickSwitcher") {
        event.preventDefault();
        if (event.repeat || event.isComposing) {
          return;
        }
        setQuickSwitcherQuery("");
        setQuickSwitcherOpen(true);
        return;
      }

      const targetElement = event.target instanceof Element ? event.target : null;
      const isEditorTextTarget = Boolean(targetElement?.closest(".ProseMirror, .edgeever-markdown-source-editor"));

      const transientLayerOpen = Boolean(
        appNoticeDialog ||
          pendingCatalogTrustPluginIds.length > 0 ||
          rightView !== "editor" ||
          memoDeleteConfirmation ||
          emptyTrashConfirmationOpen ||
          mobileNotebookPickerOpen ||
          notebookDeleteConfirmation ||
          notebookNameDialog ||
          templatesOpen ||
          quickSwitcherOpen
      );

      if (
        action === "openAiAssistant"
        || action === "saveAndSync"
        || action === "toggleReadingProtection"
        || action === "toggleEditorMode"
        || action === "toggleOutline"
        || action === "focusTitle"
        || action === "focusBody"
        || action === "openPreviousMemo"
        || action === "openNextMemo"
      ) {
        // These replace browser-level commands, so consume them throughout the
        // workspace even when the current editor cannot perform the action.
        event.preventDefault();

        if (event.repeat || event.isComposing || transientLayerOpen || !selectedMemoId || memoView === "trash") {
          return;
        }

        if (action === "openAiAssistant") {
          setNoteAiAssistantOpenToken((value) => value + 1);
        } else if (action === "saveAndSync") {
          setNoteSaveAndSyncToken((value) => value + 1);
        } else if (action === "toggleReadingProtection") {
          setNoteReadingProtectionToggleToken((value) => value + 1);
        } else if (action === "toggleEditorMode") {
          setNoteEditorModeToggleToken((value) => value + 1);
        } else if (action === "toggleOutline") {
          setNoteOutlineToggleToken((value) => value + 1);
        } else if (action === "focusTitle") {
          setNoteTitleFocusToken((value) => value + 1);
        } else if (action === "focusBody") {
          setNoteBodyFocusToken((value) => value + 1);
        } else {
          const targetMemoId = action === "openPreviousMemo" ? previousMemoId : nextMemoId;
          if (targetMemoId) {
            clearPendingCreatedMemo();
            setCreatedMemoEditId(null);
            setSelectedMemoId(targetMemoId);
          }
        }
        return;
      }

      if ((action === "focusSearch" || action === "focusReplace") && isTextEntryTarget(event.target) && !isEditorTextTarget) {
        return;
      }

      if (transientLayerOpen) {
        return;
      }

      if (action === "toggleSidebar") {
        event.preventDefault();
        if (
          event.repeat
          || event.isComposing
          || !canToggleNotebookSidebar({ isDesktop, focusModeActive: desktopFocusModeActive })
        ) {
          return;
        }
        setNotebookSidebarCollapsed(!notebookSidebarCollapsed);
        return;
      }

      if (action === "focusSearch") {
        event.preventDefault();
        if (getSearchShortcutScope(selectedMemoId) === "memo-list") {
          clearMemoSelection();
          handleMobileSearch();
          return;
        }

        setNoteSearchFocusToken((value) => value + 1);
        return;
      }

      if (action === "focusGlobalSearch") {
        event.preventDefault();
        handleGlobalSearch();
        return;
      }

      if (action === "focusReplace") {
        if (!selectedMemoId || memoView === "trash" || !isDesktopViewport()) {
          return;
        }

        event.preventDefault();
        setNoteReplaceFocusToken((value) => value + 1);
        return;
      }

      event.preventDefault();

      if (action === "createNotebook") {
        if (!createNotebookMutation.isPending) {
          handleCreateNotebook(null);
        }
        return;
      }

      if (action === "createMemo" && canCreateMemo && !createMemoMutation.isPending) {
        handleCreateMemo();
      }
    };

    const handleEditorModeShortcutCapture = (event: KeyboardEvent) => {
      if (event.defaultPrevented || getShortcutActionForEvent(event, shortcutSettings) !== "toggleEditorMode") return;
      // Consume the configured mode shortcut before either editor handles it
      // (CodeMirror otherwise uses Mod-/ to comment out the current line).
      handleWorkspaceShortcut(event);
      if (event.defaultPrevented) event.stopPropagation();
    };

    window.addEventListener("keydown", handleEditorModeShortcutCapture, true);
    window.addEventListener("keydown", handleWorkspaceShortcut);
    return () => {
      window.removeEventListener("keydown", handleEditorModeShortcutCapture, true);
      window.removeEventListener("keydown", handleWorkspaceShortcut);
    };
  }, [
    rightView,
    appNoticeDialog,
    pendingCatalogTrustPluginIds,
    canCreateMemo,
    clearPendingCreatedMemo,
    clearMemoSelection,
    createNotebookMutation.isPending,
    createMemoMutation.isPending,
    handleCreateNotebook,
    handleCreateMemo,
    handleGlobalSearch,
    handleMobileSearch,
    shortcutSettings,
    isDesktop,
    desktopFocusModeActive,
    notebookSidebarCollapsed,
    setNotebookSidebarCollapsed,
    emptyTrashConfirmationOpen,
    memoDeleteConfirmation,
    memoView,
    mobileNotebookPickerOpen,
    notebookDeleteConfirmation,
    notebookNameDialog,
    nextMemoId,
    previousMemoId,
    quickSwitcherOpen,
    selectedMemoId,
    setSelectedMemoId,
    templatesOpen,
  ]);

  const {
    editorPaneWidths,
    handleResetMemoListWidth,
    handleMemoListResizePointerDown,
    handleMemoListResizeKeyDown,
    handleNotebookSidebarResizePointerDown,
    handleNotebookSidebarResizeKeyDown,
  } = useWorkspacePaneResize({
    viewportWidth,
    rightView,
    desktopNotebookSidebarCollapsed,
    notebookSidebarWidth,
    memoListWidth,
    setNotebookSidebarWidth,
    setMemoListWidth,
    resetMemoListWidth,
  });

  const shouldRenderRightPane = isDesktop || visibleActivePane === "editor";
  const rightPaneLoadingLabel =
    rightView === "settings"
      ? t("workspace.loading.settings")
      : rightView === "plugins"
        ? t("plugins.marketplace.loading")
      : rightView === "assets"
        ? t("workspace.loading.assets")
        : rightView === "tags"
          ? t("workspace.loading.tags")
        : rightView === "templates"
          ? t("templates.title")
        : rightView === "ai-prompts"
          ? t("aiPrompts.title")
        : rightView === "execution-center"
          ? t("executionHistory.centerTitle")
        : rightView === "evernote-migration"
          ? t("workspace.loading.migration")
          : t("workspace.loading.editor");
  const pullToRefreshVisible = pullToRefreshDistance > 0 || isPullRefreshing;
  const pullToRefreshReady = pullToRefreshDistance >= PULL_TO_REFRESH_TRIGGER_PX;
  const pullToRefreshLabel = isPullRefreshing
    ? isStandaloneRuntime
      ? t("workspace.pullToRefresh.refreshingNotes")
      : t("workspace.pullToRefresh.refreshingPage")
    : pullToRefreshReady
      ? isStandaloneRuntime
        ? t("workspace.pullToRefresh.releaseNotes")
        : t("workspace.pullToRefresh.releasePage")
      : isStandaloneRuntime
        ? t("workspace.pullToRefresh.pullNotes")
        : t("workspace.pullToRefresh.pullPage");
  const showMobileSettingsNav = visibleActivePane === "editor" && rightView === "settings";
  const wechatImportOverlayActive = wechatImportsInProgress > 0 || pendingWeChatShareCount > 0;

  return (
    <WorkspaceMotionProvider>
      <div className="edgeever-workspace-shell flex h-[100dvh] overflow-hidden text-slate-950">
      <DesktopAttachmentWritebacks scope={localDataScope} />
      {(sharedFileImportsInProgress > 0 || (wechatImportOverlayActive && visibleActivePane !== "editor")) && (
        <div
          className={cn(
            "pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center",
            sharedFileImportsInProgress === 0 && "lg:hidden",
          )}
          role="status"
          aria-live="polite"
        >
          <div className="rounded-full border border-slate-200 bg-card px-4 py-2 text-sm font-medium text-slate-700 shadow-lg">
            {sharedFileImportsInProgress > 0 ? t("memoList.importSharedFileInProgress") : t("memoList.importWeChatInProgress")}
          </div>
        </div>
      )}
      {activePluginNotification && (
        <div className="fixed bottom-4 right-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-emerald-200 bg-card p-3.5 shadow-xl" role="status" aria-live="polite">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <Bell className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-900">
                {activePluginNotification.input.title}
              </div>
              <div className="mt-0.5 truncate text-xs text-slate-700">
                {activePluginNotification.input.body}
              </div>
              {activePluginNotification.input.subtitle && (
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {activePluginNotification.input.subtitle}
                </div>
              )}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {(activePluginNotification.input.actions ?? []).map((action) => (
                  <Button
                    key={action.id}
                    type="button"
                    size="sm"
                    variant={action.variant === "primary" ? "solid" : action.variant === "ghost" ? "ghost" : "outline"}
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      const current = activePluginNotification.input;
                      setActivePluginNotification(null);
                      void Promise.resolve(current.onAction?.(action.id)).catch((error) => {
                        console.error("Plugin notification action failed", error);
                      });
                    }}
                  >
                    {action.label}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-slate-500"
                  onClick={() => setActivePluginNotification(null)}
                >
                  {t("common.close")}
                </Button>
              </div>
            </div>
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={() => setActivePluginNotification(null)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      {pullToRefreshVisible && (
        <div
          className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex justify-center lg:hidden"
          style={{ transform: `translateY(${Math.max(0, pullToRefreshDistance - 24)}px)` }}
          aria-hidden="true"
        >
          <div className="inline-flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-card/95 px-3 text-xs font-semibold text-slate-600 shadow-[0_10px_28px_rgba(15,23,42,0.12)] backdrop-blur">
            <RefreshCw className={cn("h-4 w-4 text-slate-500", (isPullRefreshing || pullToRefreshReady) && "animate-spin")} />
            <span>{pullToRefreshLabel}</span>
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {window.edgeeverDesktop?.claimWeChatShareSetup && (
          <Suspense fallback={null}>
            <WeChatImportSetupNotice />
          </Suspense>
        )}
        <main
          className={cn(
            "edgeever-workspace-grid grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)]",
            desktopFocusModeActive
              ? "edgeever-workspace-grid--focus"
              : rightView === "editor"
                ? "edgeever-workspace-grid--editor"
                : "edgeever-workspace-grid--single-right",
            !desktopFocusModeActive && desktopNotebookSidebarCollapsed && "edgeever-workspace-grid--sidebar-collapsed"
          )}
          style={{
            "--memo-list-width": `${editorPaneWidths.list}px`,
            "--notebook-sidebar-expanded-width": `${isDesktop && rightView === "editor" ? editorPaneWidths.sidebar : notebookSidebarWidth}px`,
          } as CSSProperties}
        >
          <aside
            id="edgeever-notebook-sidebar"
            className={cn(
              "edgeever-workspace-sidebar relative min-h-0 overflow-hidden border-r",
              desktopFocusModeActive
                ? "hidden"
                : visibleActivePane === "notebooks"
                  ? "block lg:block"
                  : "hidden lg:block"
            )}
          >
            {(isDesktop || visibleActivePane === "notebooks") && (
              <Suspense fallback={<PaneLoadingFallback label={t("workspace.loading.notebooks")} />}>
                <NotebookPane
                  notebooks={notebooks}
                  isLoading={notebooksQuery.isLoading}
                  authRequired={authRequired}
                  user={user}
                  selectedNotebookId={selectedNotebookId}
                  view={memoView}
                  canCreateMemo={canCreateMemo}
                  isCreatingMemo={createMemoMutation.isPending}
                  onSelect={handleSelectNotebook}
                  onCreateMemo={handleCreateMemo}
                  onCreateNotebook={handleCreateNotebook}
                  onRenameNotebook={handleRenameNotebook}
                  onImportMarkdown={notebookId => noteImport.open("markdown", notebookId)}
                  onImportHtml={notebookId => noteImport.open("html", notebookId)}
                  onEditNotebookAppearance={setAppearanceNotebook}
                  onToggleAllNotes={handleToggleAllNotes}
                  onDeleteNotebook={handleDeleteNotebook}
                  onMoveNotebook={handleMoveNotebook}
                  onMoveMemos={handleMoveDraggedMemos}
                  onBackToList={handleSelectAllMemos}
                  showSharedWithMe={showSharedWithMeEntry}
                  onOpenSharedWithMe={handleOpenSharedWithMe}
                  onLogout={onLogout}
                  isLoggingOut={isLoggingOut}
                  imageCompressionEnabled={imageCompressionEnabled}
                  onImageCompressionChange={setImageCompressionEnabled}
                  syncSummary={syncSummary}
                  isOnline={isOnline}
                  isSyncingQueuedChanges={isSyncingQueuedChanges}
                  onSyncQueuedChanges={() => void runQueuedSync()}
                  onDiscardConflicts={() => {
                    // Only a discard that ran changes what note windows show.
                    if (!isOnline) return;
                    void discardConflictsNow().then(
                      () => forwardSyncToNoteWindows(null),
                      (error) => console.error("Failed to discard sync conflicts", error),
                    );
                  }}
                  onOpenAssets={handleOpenAssets}
                  onOpenTags={handleOpenTags}
                  onOpenTemplates={handleOpenTemplates}
                  onOpenImport={() => noteImport.open(undefined, createMemoNotebookId ?? defaultMemoNotebookId ?? "")}
                  pluginHost={pluginHost}
                  onOpenPluginManager={handleOpenPluginManager}
                  onOpenSettings={handleOpenSettings}
                  onOpenTrash={() => {
                    clearPendingMemoSelection();
                    markUserUrlNavigation();
                    setRightView("editor");
                    setMemoView("trash");
                    setSelectedTag(null);
                    setSelectedNotebookId(null);
                    setSelectedSharedNotebookId(null);
                    setMobileBottomNavActive("home");
                    clearMemoSelection();
                    setSelectedMemoId(null);
                    setActivePane("memos");
                  }}
                  onEmptyTrash={handleEmptyTrash}
                  demoMode={demoMode}
                  onResetDemo={() => setDemoResetConfirmationOpen(true)}
                  isResettingDemo={resetDemoMutation.isPending}
                  collapsed={desktopNotebookSidebarCollapsed}
                  onToggleCollapsed={() => setNotebookSidebarCollapsed(!notebookSidebarCollapsed)}
                  collapseShortcutLabel={formatShortcutBinding(shortcutSettings.toggleSidebar)}
                />
              </Suspense>
            )}
            {!desktopNotebookSidebarCollapsed && (
              <div
                className="absolute inset-y-0 right-0 z-20 hidden w-1.5 touch-none cursor-col-resize transition hover:bg-slate-300/70 focus-visible:bg-slate-400/80 focus-visible:outline-none lg:block"
                role="separator"
                aria-orientation="vertical"
                aria-valuemin={MIN_NOTEBOOK_SIDEBAR_WIDTH_PX}
                aria-valuemax={rightView === "editor" ? getEditorPaneWidths(viewportWidth, MAX_NOTEBOOK_SIDEBAR_WIDTH_PX, memoListWidth).sidebar : MAX_NOTEBOOK_SIDEBAR_WIDTH_PX}
                aria-valuenow={rightView === "editor" ? editorPaneWidths.sidebar : notebookSidebarWidth}
                aria-label={t("workspaceDialogs.resizeNotebookSidebar")}
                tabIndex={0}
                onDoubleClick={resetNotebookSidebarWidth}
                onKeyDown={handleNotebookSidebarResizeKeyDown}
                onPointerDown={handleNotebookSidebarResizePointerDown}
              />
            )}
          </aside>

          <section
            className={cn(
              "edgeever-workspace-memo-list relative min-w-0 overflow-hidden border-r",
              desktopFocusModeActive
                ? "hidden"
                : rightView === "editor"
                  ? (visibleActivePane === "memos" ? "block lg:block" : "hidden lg:block")
                  : (visibleActivePane === "memos" ? "block lg:hidden" : "hidden lg:hidden")
            )}
          >
            <MemoListPane
              notebook={selectedTag ? null : selectedNotebook}
              selectedTag={selectedTag}
              notebooks={notebooks}
              view={memoView}
              sharedNotebooks={sharedNotebooks}
              selectedSharedNotebookId={selectedSharedNotebookId}
              onSelectSharedNotebook={(id) => {
                markUserUrlNavigation();
                setSelectedSharedNotebookId(id);
                setSelectedMemoId(null);
              }}
              isOnline={isOnline}
              memos={memos}
              totalMemoCount={totalMemoCount}
              hasMoreMemos={Boolean(memosQuery.hasNextPage)}
              isLoadingMoreMemos={memosQuery.isFetchingNextPage}
              selectedMemoId={selectedMemoId}
              selectedMemoIds={selectedMemoIds}
              selectionMode={memoSelectionModeActive}
              search={search}
              filterMode={memoFilterMode}
              hideRowPages={canHideRows ? hideRowPages : undefined}
              onHideRowPagesChange={(hidden) => {
                try { localStorage.setItem(rowPreferenceKey, hidden ? "1" : "0"); } catch {
                  // Keep the session preference when storage is unavailable.
                }
                setRowPreference({ key: rowPreferenceKey, hidden });
                setCreatedMemoEditId(null);
                clearPendingCreatedMemo();
                clearMemoSelection();
                clearPendingMemoSelection();
              }}
              sortMode={memoSortMode}
              mobileSearchActive={mobileSearchActive}
              searchFocusToken={mobileSearchFocusToken}
              onFilterModeChange={handleFilterModeChange}
              onSortModeChange={handleSortModeChange}
              onLoadMoreMemos={handleLoadMoreMemos}
              canCreateMemo={canCreateMemo}
              isLoading={Boolean(startupNotebookTarget) || memosQuery.isLoading}
              isRefreshing={memosQuery.isFetching}
              isError={memosQuery.isError}
              isCreating={createMemoMutation.isPending}
              isMerging={mergeMutation.isPending}
              isExporting={isExportingSelectedMemos}
              isMoving={moveMemosMutation.isPending}
              isPinning={pinMemosMutation.isPending}
              isDeleting={deleteMemosMutation.isPending || deleteMemoMutation.isPending}
              multiSelectKeyDown={multiSelectKeyDown}
              onRetry={() => void memosQuery.refetch()}
              onOpenNotebookPicker={() => setMobileNotebookPickerOpen(true)}
              onSearch={handleSearchChange}
              onCancelMobileSearch={handleCancelMobileSearch}
              onCreateMemo={handleCreateMemo}
              onImportMarkdownFiles={(files) => void handleImportMarkdownFiles(files)}
              onClearSelection={clearMemoSelection}
              onEnterSelectionMode={enterMemoSelectionMode}
              onReplaceSelection={replaceMemoSelection}
              onOpenAssets={handleOpenAssets}
              onOpenTags={handleOpenTags}
              onSyncMemos={() => void syncMemosManually()}
              isSyncingMemos={isManualMemoSyncing || isSyncingQueuedChanges || isPullRefreshing || memosQuery.isRefetching}
              canSyncMemos={isOnline}
              onOpenTrash={() => {
                clearPendingMemoSelection();
                markUserUrlNavigation();
                setRightView("editor");
                setMemoView("trash");
                setSelectedTag(null);
                setSelectedNotebookId(null);
                setSelectedSharedNotebookId(null);
                setMobileBottomNavActive("home");
                clearMemoSelection();
                clearPendingCreatedMemo();
                setCreatedMemoEditId(null);
                setSelectedMemoId(null);
                setActivePane("memos");
              }}
              onBackFromTrash={() => handleSelectAllMemos(false)}
              onClearTag={() => handleSelectAllMemos(false)}
              onOpenMemo={async (memoId) => {
                const pending = saveHtmlBeforeSwitch(memoId);
                if (pending && !await pending) return;
                focusDetachedMemo(memoId);
                clearPendingMemoSelection();
                markUserUrlNavigation();
                setRightView("editor");
                clearPendingCreatedMemo();
                setCreatedMemoEditId(null);
                setSelectedMemoId(memoId);
                setActivePane("editor");
              }}
              onPrefetchMemo={prefetchMemoDetail}
              onToggleMemo={(memoId, rangeMemoIds) => {
                setMemoSelectionMode(true);
                setSelectedMemoIds((current) => {
                  if (!rangeMemoIds?.length) {
                    return toggleMobileMemoSelection(current, memoId);
                  }
                  const next = new Set(current);
                  for (const rangeMemoId of rangeMemoIds) {
                    next.add(rangeMemoId);
                  }
                  return next;
                });
              }}
              onMerge={handleMerge}
              onDuplicateMemo={handleDuplicateMemo}
              onDeleteMemo={handleDeleteMemoFromList}
              onEmptyTrash={handleEmptyTrash}
              onRestoreMemo={handleRestoreMemoFromList}
              onMoveMemo={handleMoveMemoFromList}
              onRequestDocumentAction={async (memoId: string, action: MemoDocumentAction, printWindow?: Window | null) => {
                // Link sharing only needs the note ID, regardless of its editor type.
                if (action === "share") {
                  setListShareMemoId(memoId);
                  return;
                }
                const pending = saveHtmlBeforeSwitch(memoId);
                if (pending && !await pending) {
                  printWindow?.close();
                  return;
                }
                clearPendingMemoSelection();
                markUserUrlNavigation();
                setRightView("editor");
                clearPendingCreatedMemo();
                setCreatedMemoEditId(null);
                setSelectedMemoId(memoId);
                setActivePane("editor");
                memoDocumentActionIdRef.current += 1;
                setMemoDocumentActionRequest({
                  id: memoDocumentActionIdRef.current,
                  memoId,
                  action,
                  printWindow,
                });
              }}
              onCopyMemoToWeChat={async (memoId) => {
                const openTextNote = selectedMemo?.id === memoId
                  && !selectedDiagram
                  && !selectedTableNote
                  && !selectedInfographicNote && !selectedPosterNote && !selectedWhiteboardNote && !selectedHtmlNote;
                if (openTextNote) {
                  memoDocumentActionIdRef.current += 1;
                  setMemoDocumentActionRequest({
                    id: memoDocumentActionIdRef.current,
                    memoId,
                    action: "copy-wechat",
                  });
                  return "editor";
                }

                const { memo } = await repository.getMemo(memoId, memoView === "trash");
                const { copyMarkdownToWeChat } = await import("@/lib/wechat-copy");
                await copyMarkdownToWeChat(hasHtmlDocumentMarker(memo.contentMarkdown) ? stripHtmlDocumentMarker(memo.contentMarkdown) : memo.contentMarkdown);
                return "copied";
              }}
              onTogglePinMemo={handleToggleMemoPinned}
              onPinSelectedMemos={handlePinSelectedMemos}
              onExportSelectedMemos={handleExportSelectedMemos}
              onDeleteSelectedMemos={handleDeleteSelectedMemos}
              onMoveSelectedMemos={handleMoveSelectedMemos}
              mobileListActionsOpen={mobileListActionsOpen}
              setMobileListActionsOpen={setMobileListActionsOpen}
              mobileMoveOpen={mobileMoveOpen}
              setMobileMoveOpen={setMobileMoveOpen}
              mobileMoreOpen={mobileMoreOpen}
              setMobileMoreOpen={setMobileMoreOpen}
              desktopFilterOpen={desktopFilterOpen}
              setDesktopFilterOpen={setDesktopFilterOpen}
              desktopSortOpen={desktopSortOpen}
              setDesktopSortOpen={setDesktopSortOpen}
              desktopActionsOpen={desktopActionsOpen}
              setDesktopActionsOpen={setDesktopActionsOpen}
            />
            <div
              className="absolute inset-y-0 right-[-3px] z-20 hidden w-1.5 cursor-col-resize transition hover:bg-slate-300/70 focus-visible:bg-slate-400/80 focus-visible:outline-none lg:block"
              role="separator"
              aria-orientation="vertical"
              aria-valuemin={editorPaneWidths.minimum}
              aria-valuemax={editorPaneWidths.maximum}
              aria-valuenow={editorPaneWidths.list}
              aria-label={t("workspaceDialogs.resizeMemoList")}
              tabIndex={0}
              title={t("workspaceDialogs.resizeMemoListHint")}
              onDoubleClick={handleResetMemoListWidth}
              onKeyDown={handleMemoListResizeKeyDown}
              onPointerDown={handleMemoListResizePointerDown}
            />
          </section>

          <section className={cn("edgeever-workspace-editor relative min-h-0 min-w-0 lg:block", visibleActivePane === "editor" ? "block" : "hidden", showMobileSettingsNav && "pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0")}>
            {shouldRenderRightPane && (
              <Suspense fallback={<PaneLoadingFallback label={rightPaneLoadingLabel} />}>
                <m.div key={rightView} className="h-full min-h-0 min-w-0" {...paneEnterMotion}>
                  {rightView === "settings" ? (
                    <SettingsPane
                    onOpenExecutionCenter={handleOpenExecutionCenter}
                    onClose={handleCloseSettings}
                    onOpenTemplates={handleOpenTemplates}
                    onOpenAiPrompts={handleOpenAiPrompts}
                    onOpenMemo={handleOpenPluginNote}
                    onOpenNotebook={(notebookId) => {
                      setSearch("");
                      setMemoFilterMode("all");
                      handleSelectNotebook(notebookId);
                    }}
                    startupNotebook={{
                      preference: startupNotebookPreference,
                      notebooks: notebooksQuery.data?.notebooks,
                      onChange: updateStartupNotebookPreference,
                      saveFailed: startupNotebookSaveFailed,
                    }}
                    imageCompressionEnabled={imageCompressionEnabled}
                    onImageCompressionChange={setImageCompressionEnabled}
                    shortcutSettings={shortcutSettings}
                    onShortcutSettingsChange={setShortcutSettings}
                    noteProse={noteProse}
                    onNoteProseChange={updateNoteProse}
                    onLogout={onLogout}
                    isLoggingOut={isLoggingOut}
                    authRequired={authRequired}
                    demoMode={demoMode}
                    isOwner={authRequired && user?.role === "owner"}
                    user={user}
                    noteImport={noteImport}
                    defaultImportNotebookId={defaultMemoNotebookId}
                    refreshWorkspaceAfterImport={async () => {
                      await refreshWorkspaceFromServer("manual");
                    }}
                  />
                  ) : rightView === "plugins" ? (
                    <PluginMarketplacePane host={pluginHost} onClose={handleClosePluginMarketplace} onOpenExecutionCenter={handleOpenExecutionCenter} />
                  ) : rightView === "assets" ? (
                    <AssetsPane onClose={handleCloseAssets} repository={repository} onOpenExecutionCenter={handleOpenExecutionCenter} />
                  ) : rightView === "tags" ? (
                    <TagsPane onClose={handleCloseAssets} onSelectTag={handleSelectTag} repository={repository} onOpenExecutionCenter={handleOpenExecutionCenter} />
                  ) : rightView === "templates" ? (
                    <TemplatesPane
                    canCreateMemo={canCreateMemo}
                    isCreating={createMemoMutation.isPending || createTemplateMutation.isPending}
                    onClose={handleCloseTemplates}
                    onCreateSavedTemplate={async (payload) => {
                      await createTemplateMutation.mutateAsync(payload);
                    }}
                    savedTemplates={savedTemplates}
                    onUseSavedTemplate={handleUseSavedTemplate}
                    onDeleteSavedTemplate={(template) => deleteTemplateMutation.mutate(template.id)}
                    onUpdateSavedTemplate={async (templateId, payload) => {
                      await updateTemplateMutation.mutateAsync({ templateId, payload });
                    }}
                    onOpenExecutionCenter={handleOpenExecutionCenter}
                  />
                  ) : rightView === "ai-prompts" ? (
                    <AiPromptsPane key={localDataScope} onClose={handleCloseAiPrompts} onOpenExecutionCenter={handleOpenExecutionCenter} />
                  ) : rightView === "execution-center" ? (
                    <ExecutionCenterPane currentDeviceId={scheduledTaskDeviceId} onClose={handleCloseExecutionCenter} />
                  ) : rightView === "evernote-migration" ? (
                    <EvernoteImportGuidePane onClose={() => setRightView("settings")} onOpenExecutionCenter={handleOpenExecutionCenter} />
                  ) : rendererRecoveryMode ? (
                    <EditorRecoveryPane />
                  ) : memoSelectionModeActive ? (
                    <div className="flex h-full min-w-0 flex-col bg-transparent">
                      {memoSelectionActionBar}
                    </div>
                  ) : selectedMemo && selectedMemoDetached ? (
                    <NoteInSeparateWindowPane
                      title={selectedMemo.title}
                      onShowWindow={() => focusDetachedMemo(selectedMemo.id)}
                    />
                  ) : (
                    <EditorPaneErrorBoundary
                      resetKey={selectedMemo?.id ?? selectedMemoId}
                      onBackToList={() => {
                        setRendererRecoveryMode(true);
                        setSelectedMemoId(null);
                        setActivePane("memos");
                      }}
                    >
                      {selectedMemo && selectedDiagram ? (
                        <DiagramEditorPane
                          memo={selectedMemo}
                          notebooks={notebooks}
                          repository={repository}
                          readOnly={memoView === "trash" || memoView === "shared" || selectedMemo.isDeleted}
                          desktopFocusMode={desktopFocusModeActive}
                          onBackToList={() => {
                            markUserUrlNavigation();
                            clearPendingCreatedMemo();
                            setActivePane("memos");
                          }}
                          onDeleted={async (memoId) => {
                            deleteMemoMutation.mutate({ memoId, permanent: false });
                          }}
                          onPermanentDeleted={async (memoId) => {
                            setMemoDeleteConfirmation({ kind: "single", memoIds: [memoId], permanent: true });
                          }}
                          onRestored={async (memoId) => {
                            await restoreMemoMutation.mutateAsync(memoId);
                          }}
                          onSaved={async (memo) => {
                            await putLocalMemo(localDataScope, memo);
                            cacheMemoDetail(queryClient, memo, memoView);
                            updateMemoSummaryInLists(queryClient, memoToSummary(memo));
                            await Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
                              queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
                            ]);
                          }}
                          onSaveAsTemplate={handleSaveAsTemplate}
                          onToggleDesktopFocusMode={toggleDesktopFocusMode}
                          onOpenExecutionCenter={handleOpenExecutionCenter}
                          aiAssistantOpenToken={noteAiAssistantOpenToken}
                          shortcutSettings={shortcutSettings}
                          companionAvailable={authRequired && Boolean(user) && !demoMode}
                          beforeCompanionApply={async () => {
                            const { assertCompanionChangesSynced } = await import("@/lib/companion-actions");
                            await assertCompanionChangesSynced(localDataScope);
                          }}
                          onCompanionNotesChanged={async () => {
                            const result = await refreshWorkspaceFromServer("manual");
                            if ("skipped" in result && result.skipped) throw new Error("Workspace refresh was skipped.");
                          }}
                          onOpenCompanionNote={handleOpenPluginNote}
                        />
                      ) : selectedMemo && selectedPosterNote ? (
                        <PosterEditorPane
                          memo={selectedMemo}
                          notebooks={notebooks}
                          repository={repository}
                          readOnly={memoView === "trash" || memoView === "shared" || selectedMemo.isDeleted}
                          desktopFocusMode={desktopFocusModeActive}
                          onRegisterPendingSave={registerPendingEditorSave}
                          onBackToList={() => {
                            markUserUrlNavigation();
                            clearPendingCreatedMemo();
                            setSelectedMemoId(null);
                            setActivePane("memos");
                          }}
                          onOpenExecutionCenter={handleOpenExecutionCenter}
                          onToggleDesktopFocusMode={toggleDesktopFocusMode}
                          aiAssistantOpenToken={noteAiAssistantOpenToken}
                          shortcutSettings={shortcutSettings}
                          companionAvailable={authRequired && Boolean(user) && !demoMode}
                          beforeCompanionApply={async () => {
                            const { assertCompanionChangesSynced } = await import("@/lib/companion-actions");
                            await assertCompanionChangesSynced(localDataScope);
                          }}
                          onCompanionNotesChanged={async () => {
                            const result = await refreshWorkspaceFromServer("manual");
                            if ("skipped" in result && result.skipped) throw new Error("Workspace refresh was skipped.");
                          }}
                          onOpenCompanionNote={handleOpenPluginNote}
                          onSaved={async (memo) => {
                            await putLocalMemo(localDataScope, memo);
                            cacheMemoDetail(queryClient, memo, memoView);
                            updateMemoSummaryInLists(queryClient, memoToSummary(memo));
                            await Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
                              queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
                            ]);
                          }}
                        />
                      ) : selectedMemo && selectedWhiteboardNote ? (
                        <WhiteboardEditorPane
                          key={selectedMemo.id}
                          memo={selectedMemo}
                          notebooks={notebooks}
                          repository={repository}
                          readOnly={memoView === "trash" || memoView === "shared" || selectedMemo.isDeleted}
                          desktopFocusMode={desktopFocusModeActive}
                          onRegisterPendingSave={registerPendingEditorSave}
                          onBackToList={() => {
                            markUserUrlNavigation();
                            clearPendingCreatedMemo();
                            setSelectedMemoId(null);
                            setActivePane("memos");
                          }}
                          onOpenExecutionCenter={handleOpenExecutionCenter}
                          onToggleDesktopFocusMode={toggleDesktopFocusMode}
                          onSaved={async (memo) => {
                            await putLocalMemo(localDataScope, memo);
                            cacheMemoDetail(queryClient, memo, memoView);
                            updateMemoSummaryInLists(queryClient, memoToSummary(memo));
                            await Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
                              queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
                            ]);
                          }}
                        />
                      ) : selectedMemo && selectedHtmlNote ? (
                        <HtmlEditorPane
                          key={`${localDataScope}:${memoView}:${selectedMemo.id}`}
                          drafts={htmlDrafts}
                          memo={selectedMemo}
                          notebooks={notebooks}
                          repository={repository}
                          readOnly={memoView === "trash" || memoView === "shared" || selectedMemo.isDeleted}
                          isTrashView={memoView === "trash"}
                          desktopFocusMode={desktopFocusModeActive}
                          onRegisterPendingSave={registerPendingEditorSave}
                          onBackToList={() => {
                            clearPendingCreatedMemo();
                            setSelectedMemoId(null);
                            setActivePane("memos");
                          }}
                          onOpenExecutionCenter={handleOpenExecutionCenter}
                          onToggleDesktopFocusMode={toggleDesktopFocusMode}
                          onDeleted={async (memoId) => {
                            deleteMemoMutation.mutate({ memoId, permanent: false });
                          }}
                          onPermanentDeleted={async (memoId) => {
                            setMemoDeleteConfirmation({ kind: "single", memoIds: [memoId], permanent: true });
                          }}
                          onRestored={async (memoId) => {
                            await restoreMemoMutation.mutateAsync(memoId);
                          }}
                          onSaveAsTemplate={handleSaveAsTemplate}
                          onDuplicateMemo={handleDuplicateMemo}
                          documentActionRequest={memoDocumentActionRequest}
                          onDocumentActionConsumed={(requestId) => {
                            setMemoDocumentActionRequest((current) => current?.id === requestId ? null : current);
                          }}
                          onSaved={async (memo, options) => {
                            // A second full-row write could undo a concurrent move or ID remap.
                            if (!options?.persisted) await putLocalMemo(localDataScope, memo);
                            cacheMemoDetail(queryClient, memo, memoView);
                            updateMemoSummaryInLists(queryClient, memoToSummary(memo));
                            await Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
                              queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
                            ]);
                          }}
                        />
                      ) : selectedMemo && selectedInfographicNote ? (
                        <InfographicEditorPane
                          memo={selectedMemo}
                          notebooks={notebooks}
                          repository={repository}
                          readOnly={memoView === "trash" || memoView === "shared" || selectedMemo.isDeleted}
                          desktopFocusMode={desktopFocusModeActive}
                          onBackToList={() => {
                            markUserUrlNavigation();
                            clearPendingCreatedMemo();
                            setActivePane("memos");
                          }}
                          onOpenExecutionCenter={handleOpenExecutionCenter}
                          onToggleDesktopFocusMode={toggleDesktopFocusMode}
                          aiAssistantOpenToken={noteAiAssistantOpenToken}
                          shortcutSettings={shortcutSettings}
                          companionAvailable={authRequired && Boolean(user) && !demoMode}
                          beforeCompanionApply={async () => {
                            const { assertCompanionChangesSynced } = await import("@/lib/companion-actions");
                            await assertCompanionChangesSynced(localDataScope);
                          }}
                          onCompanionNotesChanged={async () => {
                            const result = await refreshWorkspaceFromServer("manual");
                            if ("skipped" in result && result.skipped) throw new Error("Workspace refresh was skipped.");
                          }}
                          onOpenCompanionNote={handleOpenPluginNote}
                          onSaved={async (memo) => {
                            await putLocalMemo(localDataScope, memo);
                            cacheMemoDetail(queryClient, memo, memoView);
                            updateMemoSummaryInLists(queryClient, memoToSummary(memo));
                            await Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
                              queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
                            ]);
                          }}
                        />
                      ) : selectedMemo && selectedTableNote ? (
                        <TableEditorPane
                          key={selectedMemo.id}
                          memo={selectedMemo}
                          notebooks={notebooks}
                          repository={repository}
                          readOnly={memoView === "trash" || memoView === "shared" || selectedMemo.isDeleted}
                          requestedViewId={selectedTableView?.memoId === selectedMemo.id ? selectedTableView.viewId : null}
                          onSelectViewId={(viewId, options) => {
                            if (options?.userInitiated) {
                              markUserUrlNavigation();
                            }
                            setSelectedTableView(viewId ? { memoId: selectedMemo.id, viewId } : null);
                          }}
                          aiAssistantOpenToken={noteAiAssistantOpenToken}
                          shortcutSettings={shortcutSettings}
                          companionAvailable={authRequired && Boolean(user) && !demoMode}
                          beforeCompanionApply={async () => {
                            const { assertCompanionChangesSynced } = await import("@/lib/companion-actions");
                            await assertCompanionChangesSynced(localDataScope);
                          }}
                          onCompanionNotesChanged={async () => {
                            const result = await refreshWorkspaceFromServer("manual");
                            if ("skipped" in result && result.skipped) throw new Error("Workspace refresh was skipped.");
                          }}
                          onOpenCompanionNote={handleOpenPluginNote}
                          onBackToList={() => {
                            markUserUrlNavigation();
                            clearPendingCreatedMemo();
                            setActivePane("memos");
                          }}
                          onSaved={saveTableSnapshot}
                          onOpenPage={openRowPage}
                        />
                      ) : (
                      <EditorPane
                      rowTableLink={linkedRowTable}
                      onCreatePoster={async (source, text) => {
                        const { buildPosterDesign } = await import("@/lib/poster-design/templates");
                        const poster = { ...await buildPosterDesign({ id: "folio", title: (source.title ?? t("poster.defaultHeading")).slice(0, 160), subtitle: text.slice(0, 240), width: 1080, height: 1440, zh: prefersChineseContent(i18n.language) }), sourceMemoId: source.id };
                        await createMemoMutation.mutateAsync({ notebookId: source.notebookId, title: `${source.title || t("poster.name")} · ${t("poster.name")}`, contentJson: markdownToDoc(posterFallbackMarkdown(poster)), contentMarkdown: serializePosterDocument(poster), tags: source.tags });
                      }}
                      demoMode={demoMode}
                      onOpenExecutionCenter={handleOpenExecutionCenter}
                      memo={selectedMemo}
                      repository={repository}
                      localDataScope={localDataScope}
                      pluginHost={pluginHost}
                      pluginNavigationRequest={pluginNavigationRequest}
                    onOpenAiPrompts={handleOpenAiPrompts}
                    companionAvailable={authRequired && Boolean(user) && !demoMode}
                    beforeCompanionApply={async () => {
                      const { assertCompanionChangesSynced } = await import("@/lib/companion-actions");
                      await assertCompanionChangesSynced(localDataScope);
                    }}
                    onCompanionNotesChanged={async () => {
                      const result = await refreshWorkspaceFromServer("manual");
                      if ("skipped" in result && result.skipped) throw new Error("Workspace refresh was skipped.");
                    }}
                    onOpenCompanionNote={handleOpenPluginNote}
                    desktopFocusMode={desktopFocusModeActive}
                    onToggleDesktopFocusMode={toggleDesktopFocusMode}
                    desktopFocusWidth={desktopFocusWidth}
                    onChangeDesktopFocusWidth={setDesktopFocusWidth}
                    noteProse={noteProse}
                    mobileDefaultEditMemoId={createdMemoEditId}
                    isTrashView={memoView === "trash"}
                    readOnly={memoView === "shared"}
                    sharedOwnerLabel={
                      memoView === "shared" && selectedMemo && "owner" in selectedMemo
                        ? ((selectedMemo as { owner: { username: string; displayName: string | null } }).owner.displayName ||
                          (selectedMemo as { owner: { username: string; displayName: string | null } }).owner.username)
                        : null
                    }
                    sharedNotebookName={
                      memoView === "shared" && selectedMemo && "notebookName" in selectedMemo
                        ? (selectedMemo as { notebookName?: string | null }).notebookName ?? null
                        : null
                    }
                    notebooks={notebooks}
                    isLoading={memoQuery.isLoading}
                    contentSearchQuery={search}
                    searchFocusToken={noteSearchFocusToken}
                    replaceFocusToken={noteReplaceFocusToken}
                    aiAssistantOpenToken={noteAiAssistantOpenToken}
                    saveAndSyncToken={noteSaveAndSyncToken}
                    readingProtectionToggleToken={noteReadingProtectionToggleToken}
                    editorModeToggleToken={noteEditorModeToggleToken}
                    outlineToggleToken={noteOutlineToggleToken}
                    titleFocusToken={noteTitleFocusToken}
                    bodyFocusToken={noteBodyFocusToken}
                    shortcutSettings={shortcutSettings}
                    onSyncRequested={syncMemosManually}
                    documentActionRequest={memoDocumentActionRequest}
                    onDocumentActionConsumed={(requestId) => {
                      setMemoDocumentActionRequest((current) => current?.id === requestId ? null : current);
                    }}
                    onOpenMemo={handleOpenLinkedMemo}
                    imageCompressionEnabled={imageCompressionEnabled}
                    selectionActionBar={memoSelectionActionBar}
                    onBackToList={() => {
                      markUserUrlNavigation();
                      applyMobileEditorReturnPreview(selectedMemo?.id ?? selectedMemoId);
                      clearPendingCreatedMemo();
                      setActivePane("memos");
                    }}
                    onSaved={async (memo) => {
                      await putLocalMemo(localDataScope, memo);
                      cacheMemoDetail(queryClient, memo, memoView);
                      updateMemoSummaryInLists(queryClient, memoToSummary(memo));
                      if (memo.rowPage && memo.title !== selectedMemo?.title) await runQueuedSync();
                      await Promise.all([
                        queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
                        ...(search.trim()
                          ? [
                              queryClient.invalidateQueries({
                                queryKey: [
                                  "memos",
                                  memoView,
                                  selectedNotebookId,
                                  search,
                                  memoFilterMode,
                                  memoSortMode,
                                  selectedNotebookScopeIds,
                                  selectedTag,
                                ],
                                exact: true,
                                refetchType: "active",
                              }),
                            ]
                          : []),
                        queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
                      ]);
                    }}
                    onDeleted={async (memoId) => {
                      deleteMemoMutation.mutate({ memoId, permanent: false });
                    }}
                    onPermanentDeleted={async (memoId) => {
                      setMemoDeleteConfirmation({ kind: "single", memoIds: [memoId], permanent: true });
                    }}
                    onRestored={async (memoId) => {
                      await restoreMemoMutation.mutateAsync(memoId);
                    }}
                    onMobileDefaultEditConsumed={handleMobileDefaultEditConsumed}
                    onSaveAsTemplate={handleSaveAsTemplate}
                    onDuplicateMemo={handleDuplicateMemo}
                    onOpenInNewWindow={noteWindowsAvailable && memoView === "notebook" ? handleOpenMemoInNewWindow : undefined}
                    onRegisterPendingSave={registerPendingEditorSave}
                    />
                      )}
                    </EditorPaneErrorBoundary>
                  )}
                </m.div>
              </Suspense>
            )}
            {wechatImportOverlayActive && (
              <div
                className="absolute inset-0 z-30 flex items-center justify-center bg-background/80 p-6 backdrop-blur-sm"
                role="status"
                aria-live="polite"
                aria-busy="true"
                data-testid="wechat-import-overlay"
              >
                <div className="flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-border bg-card/95 px-6 py-5 text-center shadow-[0_18px_48px_rgba(15,23,42,0.12)]">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-foreground">
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  </span>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">
                      {t("memoList.importWeChatInProgress")}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t("memoList.importWeChatInProgressHint")}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>

      <WorkspaceDialogs
        repository={repository}
        pluginHost={pluginHost}
        quickSwitcherOpen={quickSwitcherOpen}
        quickSwitcherQuery={quickSwitcherQuery}
        onQuickSwitcherOpenChange={(open) => {
          setQuickSwitcherOpen(open);
          if (!open) setQuickSwitcherQuery("");
        }}
        onQuickSwitcherQueryChange={setQuickSwitcherQuery}
        onOpenQuickSwitcherMemo={handleOpenQuickSwitcherMemo}
        memoDeleteConfirmation={memoDeleteConfirmation}
        isDeletingMemo={deleteMemosMutation.isPending || deleteMemoMutation.isPending}
        onCancelMemoDelete={() => setMemoDeleteConfirmation(null)}
        onConfirmMemoDelete={handleConfirmMemoDeletion}
        emptyTrashConfirmationOpen={emptyTrashConfirmationOpen}
        isEmptyingTrash={emptyTrashMutation.isPending}
        onCancelEmptyTrash={() => setEmptyTrashConfirmationOpen(false)}
        onConfirmEmptyTrash={handleConfirmEmptyTrash}
        appearanceNotebook={appearanceNotebook}
        onCancelAppearanceNotebook={() => setAppearanceNotebook(null)}
        onSubmitAppearanceNotebook={async (notebookId, appearance) => {
          await updateNotebookMutation.mutateAsync({ notebookId, payload: appearance });
        }}
        notebookNameDialog={notebookNameDialog}
        isSavingNotebookName={createNotebookMutation.isPending || updateNotebookMutation.isPending}
        onCancelNotebookName={() => setNotebookNameDialog(null)}
        onSubmitNotebookName={handleSubmitNotebookName}
        notebookDeleteConfirmation={notebookDeleteConfirmation}
        isDeletingNotebook={deleteNotebookMutation.isPending}
        onCancelDeleteNotebook={() => setNotebookDeleteConfirmation(null)}
        onConfirmDeleteNotebook={(notebookId) => {
          deleteNotebookMutation.mutate(notebookId, {
            onSuccess: () => setNotebookDeleteConfirmation(null),
          });
        }}
        appNoticeDialog={appNoticeDialog}
        onCloseAppNotice={() => setAppNoticeDialog(null)}
        onShowAppNotice={setAppNoticeDialog}
        wechatImportFailureId={wechatImportFailureId}
        onClearWeChatImportFailure={() => setWeChatImportFailureId(null)}
        pendingCatalogTrustPluginIds={pendingCatalogTrustPluginIds}
        onClearPendingCatalogTrustPlugins={() => setPendingCatalogTrustPluginIds([])}
        demoResetConfirmationOpen={demoResetConfirmationOpen}
        isResettingDemo={resetDemoMutation.isPending}
        onCancelDemoReset={() => setDemoResetConfirmationOpen(false)}
        onConfirmDemoReset={() => resetDemoMutation.mutate()}
        noteImportOpen={noteImportOpen}
        noteImport={noteImport}
        onOpenPluginNote={handleOpenPluginNote}
        listShareMemoId={listShareMemoId}
        onCloseListShareMemo={() => setListShareMemoId(null)}
        requestedPluginPanel={requestedPluginPanel}
        onClosePluginPanel={() => setRequestedPluginPanel(null)}
      />
      {(visibleActivePane !== "editor" || showMobileSettingsNav) && !memoSelectionModeActive && (
        <MobileBottomNav
          activeItem={mobileBottomNavActive}
          canCreateMemo={canCreateMemo && memoView === "notebook"}
          isCreating={createMemoMutation.isPending}
          onCreateMemo={handleCreateMemo}
          onHome={handleMobileHome}
          onOpenSettings={handleOpenSettings}
        />
      )}
      {mobileNotebookPickerOpen && (
        <MobileNotebookPicker
          currentLabel={memoView === "trash" ? t("notebookPane.trash") : memoView === "shared" ? t("notebookPane.sharedWithMe") : selectedTag ? `#${selectedTag}` : undefined}
          notebooks={notebooks}
          selectedNotebookId={selectedNotebookId}
          onClose={() => setMobileNotebookPickerOpen(false)}
          onSelectAll={handleSelectAllMemos}
          onSelect={handleSelectNotebook}
        />
      )}
      </div>
    </WorkspaceMotionProvider>
  );
};
export default WorkspaceApp;
