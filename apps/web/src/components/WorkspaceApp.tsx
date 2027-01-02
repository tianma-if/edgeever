import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  getStartupNotebookTarget,
  type AuthUser,
  type CloudInstanceInfo,
  type Notebook,
  type StartupNotebookPreference,
} from "@edgeever/shared";
import { getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import type {
  AppNoticeDialogState,
  MemoDeleteConfirmation,
  MemoDocumentActionRequest,
  MemoFilterMode,
  MemoSortMode,
  MemoView,
  MobileBottomNavItem,
  NotebookNameDialogState,
  Pane,
} from "@/lib/app-helpers";
import {
  formatShortcutBinding,
  getNotebookMoveOptions,
  readMemoSortPreference,
  resolveSelectionMoveTargetNotebookId,
} from "@/lib/app-helpers";
import { getPersistentDataScopeOrigin } from "@/lib/app-page-path";
import {
  readDesktopWorkspaceRestoreState,
  shouldRestoreDesktopWorkspace,
} from "@/lib/desktop-workspace-restore";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import { createLocalDataScope } from "@/lib/local-mirror";
import { resolveMemoNotebookViewSync } from "@/lib/memo-notebook-view-sync";
import { isBrowserOnline } from "@/lib/network-status";
import { isRendererRecoveryRequired } from "@/lib/renderer-recovery";
import { usePinnedTags } from "@/lib/pinned-tags";
import { createRepository } from "@/lib/repository";
import {
  readStartupNotebookState,
  saveStartupNotebookPreference,
} from "@/lib/startup-notebook-preference";
import { cn } from "@/lib/utils";
import { isDesktopViewport } from "@/lib/workspace-shell";
import {
  createWorkspaceUrlSyncTracker,
  initialWorkspaceSelection,
  recordProgrammaticWorkspaceUrl,
} from "@/lib/workspace-url";
import { useDeployedUpdateNotice } from "@/hooks/useDeployedUpdateNotice";
import { useNoteProse } from "@/hooks/useNoteProse";
import { useWorkspaceDesktopImports } from "@/hooks/useWorkspaceDesktopImports";
import type { DesktopMarkdownOpenConflict } from "@/lib/desktop-markdown-open";
import { useWorkspaceMutations } from "@/hooks/useWorkspaceMutations";
import { useWorkspaceNavigation } from "@/hooks/useWorkspaceNavigation";
import { useWorkspaceNoteWindows } from "@/hooks/useWorkspaceNoteWindows";
import { useWorkspacePaneResize } from "@/hooks/useWorkspacePaneResize";
import { useWorkspacePluginHost } from "@/hooks/useWorkspacePluginHost";
import { useWorkspacePreferences } from "@/hooks/useWorkspacePreferences";
import { useWorkspacePullToRefresh } from "@/hooks/useWorkspacePullToRefresh";
import { useWorkspaceQueries } from "@/hooks/useWorkspaceQueries";
import { useWorkspaceQueuedSync } from "@/hooks/useWorkspaceQueuedSync";
import { useWorkspaceRoute } from "@/hooks/useWorkspaceRoute";
import { useWorkspaceRouteSync, type WorkspaceRightView } from "@/hooks/useWorkspaceRouteSync";
import { useWorkspaceRuntimeEffects } from "@/hooks/useWorkspaceRuntimeEffects";
import { useWorkspaceSelection } from "@/hooks/useWorkspaceSelection";
import { useWorkspaceSelectionActions } from "@/hooks/useWorkspaceSelectionActions";
import { useWorkspaceShortcutsAndBack } from "@/hooks/useWorkspaceShortcutsAndBack";
import { DesktopAttachmentWritebacks } from "./attachments/DesktopAttachmentWritebacks";
import {
  PLUGIN_ACTIVITY_BAR_WIDTH_PX,
  PluginSidebarActivityBar,
} from "./plugins/PluginSidebarActivityBar";
import { WorkspaceDialogs } from "./WorkspaceDialogs";
import { MobileBottomNav, MobileNotebookPicker } from "./WorkspaceMobileChrome";
import { WorkspaceMotionProvider } from "./WorkspaceMotionProvider";
import { WorkspaceRightPane } from "./workspace/WorkspaceRightPane";
import { WorkspaceSidebarAndList } from "./workspace/WorkspaceSidebarAndList";
import { WorkspaceStatusOverlays } from "./workspace/WorkspaceStatusOverlays";

const WeChatImportSetupNotice = lazyWithRetry(() =>
  import("./settings/WeChatImportSetup").then((module) => ({ default: module.WeChatImportSetupNotice }))
);

export const WorkspaceApp = ({
  authRequired,
  demoMode,
  allowExternalObjectStorage = true,
  cloud = null,
  cloudReadOnly = false,
  user,
  isLoggingOut,
  onLogout,
}: {
  authRequired: boolean;
  demoMode: boolean;
  allowExternalObjectStorage?: boolean;
  cloud?: CloudInstanceInfo | null;
  cloudReadOnly?: boolean;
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
    user?.id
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

  const isInitialMobileEditorReturn = Boolean(route.mobileEditorReturnMemoId);
  const hasInitialUrlWorkspaceState = route.hasExplicitWorkspaceState && !isInitialMobileEditorReturn;
  const [rendererRecoveryMode, setRendererRecoveryMode] = useState(() =>
    Boolean(window.edgeeverDesktop?.recoveredAfterAbnormalExit) || isRendererRecoveryRequired()
  );
  const [desktopWorkspaceRestore] = useState(() => (
    !hasInitialUrlWorkspaceState && shouldRestoreDesktopWorkspace() && !rendererRecoveryMode
      ? readDesktopWorkspaceRestoreState(undefined, preferenceScope)
      : null
  ));
  const [startupNotebookTarget, setStartupNotebookTarget] = useState(() =>
    hasInitialUrlWorkspaceState || desktopWorkspaceRestore || route.isTrash || isInitialMobileEditorReturn || rendererRecoveryMode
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
  const selection = useWorkspaceSelection(initialSelection);
  const [selectedTag, setSelectedTag] = useState<string | null>(() => (hasInitialUrlWorkspaceState ? route.tag : null));
  const [selectedTableView, setSelectedTableView] = useState<{ memoId: string; viewId: string } | null>(() => (
    hasInitialUrlWorkspaceState && route.memoId && route.tableViewId
      ? { memoId: route.memoId, viewId: route.tableViewId }
      : null
  ));
  const demoNotebookAutoSelectionHandledRef = useRef(
    !demoMode || hasInitialUrlWorkspaceState || startupNotebookState.preference.mode !== "all"
  );
  const [createdMemoEditId, setCreatedMemoEditId] = useState<string | null>(null);
  const pendingCreatedMemoIdRef = useRef<string | null>(null);
  const pendingQuickSwitcherMemoIdRef = useRef<string | null>(
    hasInitialUrlWorkspaceState ? route.memoId : desktopWorkspaceRestore?.selectedMemoId ?? null
  );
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
  const [desktopMarkdownConflictQueue, setDesktopMarkdownConflictQueue] = useState<DesktopMarkdownOpenConflict[]>([]);
  const desktopMarkdownConflict = desktopMarkdownConflictQueue[0] ?? null;
  const pendingEditorSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerPendingEditorSave = useCallback((save: (() => Promise<boolean>) | null) => {
    pendingEditorSaveRef.current = save;
  }, []);
  const [wechatImportFailureId, setWeChatImportFailureId] = useState<string | null>(null);
  const [wechatImportsInProgress, setWeChatImportsInProgress] = useState(0);
  const [pendingWeChatShareCount, setPendingWeChatShareCount] = useState(0);
  const [sharedFileImportsInProgress, setSharedFileImportsInProgress] = useState(0);
  const [demoResetConfirmationOpen, setDemoResetConfirmationOpen] = useState(false);

  const [rightView, setRightView] = useState<WorkspaceRightView>(() =>
    route.isSettings
      ? "settings"
      : route.isPlugins
        ? "plugins"
        : route.isTemplates
          ? "templates"
          : route.isAiPrompts
            ? "ai-prompts"
            : route.isExecutionCenter
              ? "execution-center"
              : route.isAssets
                ? "assets"
                : route.isTags
                  ? "tags"
                  : "editor"
  );
  const [mobileBottomNavActive, setMobileBottomNavActive] = useState<MobileBottomNavItem>(() =>
    route.isSettings && !isInitialMobileEditorReturn
      ? "settings"
      : route.isTemplates || route.isAiPrompts
        ? "templates"
        : "home"
  );
  const prefs = useWorkspacePreferences(preferenceScope);
  const tagPins = usePinnedTags(preferenceScope, localDataScope);
  const { unseen: deployedUpdateUnseen } = useDeployedUpdateNotice();
  const plugin = useWorkspacePluginHost({
    repository,
    localDataScope,
    demoMode,
    queryClient,
    t,
    onOpenWorkspacePluginPanel: () => {
      setRightView("plugin-panel");
      setMobileBottomNavActive("home");
      setActivePane("editor");
    },
    onWorkspacePluginPanelClosed: () => {
      setRightView((current) => (current === "plugin-panel" ? "editor" : current));
      setMobileBottomNavActive("home");
      if (!isDesktopViewport()) {
        setActivePane("memos");
      }
    },
    onOpenPluginSidebarView: () => {
      if (isDesktopViewport()) {
        prefs.setNotebookSidebarCollapsed(false);
      } else {
        setActivePane("notebooks");
      }
    },
  });
  const { noteProse, updateNoteProse } = useNoteProse({ demoMode });
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [mobileNotebookPickerOpen, setMobileNotebookPickerOpen] = useState(false);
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
  const sortNotebookId = memoView === "notebook" && !selectedTag ? selection.selectedNotebookId : null;
  const [sessionSorts, setSessionSorts] = useState(new Map<string | null, MemoSortMode>());
  const memoSortMode = useMemo(
    () => sessionSorts.get(sortNotebookId) ?? readMemoSortPreference(sortNotebookId, sessionSorts.get(null)),
    [sessionSorts, sortNotebookId]
  );
  const [isOnline, setIsOnline] = useState(isBrowserOnline);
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

  const clearPendingCreatedMemo = useCallback(() => {
    pendingCreatedMemoIdRef.current = null;
    creatingMemoSelectionRef.current = false;
  }, []);
  const enterMemoSelectionMode = useCallback(() => {
    selection.beginMemoSelection();
    setActivePane("memos");
  }, [selection]);
  const handleMobileDefaultEditConsumed = useCallback(() => {
    pendingCreatedMemoIdRef.current = null;
    setCreatedMemoEditId(null);
  }, []);

  const queuedSync = useWorkspaceQueuedSync({
    isOnline,
    localDataScope,
    pendingCreatedMemoIdRef,
    queryClient,
    selectedMemoIdRef: selection.selectedMemoIdRef,
    setCreatedMemoEditId,
    setOnline: setIsOnline,
    setSelectedMemoId: selection.setSelectedMemoId,
    setSelectedNotebookId: selection.setSelectedNotebookId,
  });

  const runtime = useWorkspaceRuntimeEffects({
    authRequired,
    demoMode,
    user,
    isLoggingOut,
    repository,
    queryClient,
    localDataScope,
    preferenceScope,
    route,
    navigateWorkspaceHome,
    urlSyncTrackerRef,
    urlNavigationModeRef,
    memoView,
    selectedMemoId: selection.selectedMemoId,
    selectedMemoIdRef: selection.selectedMemoIdRef,
    selectedNotebookId: selection.selectedNotebookId,
    startupNotebookTarget,
    pendingCreatedMemoIdRef,
    pendingQuickSwitcherMemoIdRef,
    syncSummaryTotal: queuedSync.syncSummary.total,
    syncSummaryError: queuedSync.syncSummary.error,
    syncAutoRetryBlocked: queuedSync.syncAutoRetryBlocked,
    runQueuedSync: queuedSync.runQueuedSync,
    setSyncSummary: queuedSync.setSyncSummary,
    setIsOnline,
    setSelectedMemoId: selection.setSelectedMemoId,
    setCreatedMemoEditId,
    setDemoResetConfirmationOpen,
    setAppNoticeDialog,
    setRightView,
    setMobileBottomNavActive,
    setActivePane,
    clearMemoSelection: selection.clearMemoSelection,
    i18n,
    t,
  });

  const visibleActivePane: Pane = route.mobileEditorReturnMemoId ? "memos" : activePane;
  const memoSelectionModeActive = selection.memoSelectionMode || selection.selectedMemoIds.size > 0;
  const mobileSearchActive = mobileBottomNavActive === "search";
  const workspaceBackTargetActive = Boolean(
    appNoticeDialog ||
      desktopMarkdownConflict ||
      plugin.pendingCatalogTrustPluginIds.length > 0 ||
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
      rightView === "evernote-migration" ||
      (!runtime.isDesktop && visibleActivePane === "notebooks")
  );
  const mobilePullToRefreshActive = Boolean(
    !runtime.isDesktop &&
      visibleActivePane === "memos" &&
      !appNoticeDialog &&
      !desktopMarkdownConflict &&
      plugin.pendingCatalogTrustPluginIds.length === 0 &&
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

  useWorkspaceRouteSync({
    route,
    navigateWorkspaceTo,
    urlSyncTrackerRef,
    urlNavigationModeRef,
    demoNotebookAutoSelectionHandledRef,
    pendingQuickSwitcherMemoIdRef,
    isDesktop: runtime.isDesktop,
    activePane,
    rightView,
    rendererRecoveryMode,
    startupNotebookTarget,
    memoView,
    selectedMemoId: selection.selectedMemoId,
    selectedNotebookId: selection.selectedNotebookId,
    selectedSharedNotebookId,
    selectedTag,
    selectedTableView,
    setRightView,
    setMobileBottomNavActive,
    setActivePane,
    setStartupNotebookTarget,
    clearMemoSelection: selection.clearMemoSelection,
    clearPendingCreatedMemo,
    setCreatedMemoEditId,
    setMemoView,
    setSelectedNotebookId: selection.setSelectedNotebookId,
    setSelectedSharedNotebookId,
    setSelectedTag,
    setSelectedMemoId: selection.setSelectedMemoId,
    setSelectedTableView,
  });

  const pullToRefresh = useWorkspacePullToRefresh({
    mobilePullToRefreshActive,
    refreshWorkspaceFromServer: runtime.refreshWorkspaceFromServer,
    setIsOnline,
    t,
  });

  const queries = useWorkspaceQueries({
    authRequired,
    demoMode,
    user,
    isLoggingOut,
    isOnline,
    repository,
    queryClient,
    localDataScope,
    preferenceScope,
    rightView,
    memoView,
    selectedNotebookId: selection.selectedNotebookId,
    selectedSharedNotebookId,
    selectedMemoId: selection.selectedMemoId,
    selectedTag,
    search,
    memoFilterMode,
    memoSortMode,
    startupNotebookTarget,
    rendererRecoveryMode,
    createdMemoEditId,
    mobileEditorReturnPreview: runtime.mobileEditorReturnPreview,
    creatingMemoSelectionRef,
    pendingCreatedMemoIdRef,
    pendingQuickSwitcherMemoIdRef,
    demoNotebookAutoSelectionHandledRef,
    clearMemoSelection: selection.clearMemoSelection,
    setStartupNotebookTarget,
    setSelectedNotebookId: selection.setSelectedNotebookId,
    setSelectedSharedNotebookId,
    setSelectedMemoId: selection.setSelectedMemoId,
    setSelectedTag,
    setSelectedTableView,
    setMemoView,
    setActivePane,
    setRendererRecoveryMode,
    setAppNoticeDialog,
    runQueuedSync: queuedSync.runQueuedSync,
    i18n,
    t,
  });

  const mutations = useWorkspaceMutations({
    repository,
    queryClient,
    localDataScope,
    notebooks: queries.notebooks,
    notebooksQueryReadyData: queries.notebooksQuery.isSuccess && !queries.notebooksQuery.isFetching
      ? queries.notebooksQuery.data.notebooks
      : undefined,
    memos: queries.memos,
    openMemoDetail: queries.memoQuery.data?.memo,
    selectedMemo: queries.selectedMemo,
    selectedMemoId: selection.selectedMemoId,
    selectedNotebookId: selection.selectedNotebookId,
    createMemoNotebookId: queries.createMemoNotebookId,
    memoView,
    activePane,
    listScope: queries.listScope,
    notebookNameDialog,
    memoDeleteConfirmation,
    pendingEditorSaveRef,
    creatingMemoSelectionRef,
    createMemoInFlightRef,
    pendingCreatedMemoIdRef,
    pendingQuickSwitcherMemoIdRef,
    clearPendingMemoSelection: queries.clearPendingMemoSelection,
    clearMemoSelection: selection.clearMemoSelection,
    clearPendingCreatedMemo,
    markUserUrlNavigation,
    setSelectedTag,
    setSelectedNotebookId: selection.setSelectedNotebookId,
    setSelectedMemoId: selection.setSelectedMemoId,
    setActivePane,
    setRightView,
    setMemoView,
    setSearch,
    setMemoFilterMode,
    setCreatedMemoEditId,
    setTemplatesOpen,
    setMobileBottomNavActive,
    setNotebookNameDialog,
    setNotebookDeleteConfirmation,
    setMemoDeleteConfirmation,
    setEmptyTrashConfirmationOpen,
    setAppNoticeDialog,
    i18n,
    t,
  });

  const noteWindows = useWorkspaceNoteWindows({
    selectedMemo: queries.selectedMemo,
    selectedMemoId: selection.selectedMemoId,
    canOpenSelectedMemo: !queries.selectedDiagram && !queries.selectedTableNote,
    pendingEditorSaveRef,
    queryClient,
    runQueuedSync: queuedSync.runQueuedSync,
    setAppNoticeDialog,
    t,
  });

  const desktopNotebookSidebarCollapsed = Boolean(runtime.isDesktop && prefs.notebookSidebarCollapsed);
  const desktopFocusModeActive = Boolean(
    runtime.isDesktop && prefs.desktopFocusMode && rightView === "editor" && queries.selectedMemo && !memoSelectionModeActive
  );
  const selectionMoveNotebookOptions = useMemo(() => getNotebookMoveOptions(queries.notebooks), [queries.notebooks]);
  const selectedMemosInCurrentList = useMemo(
    () => queries.memos.filter((memo) => selection.selectedMemoIds.has(memo.id)),
    [queries.memos, selection.selectedMemoIds]
  );

  useEffect(() => {
    const nextTargetId = resolveSelectionMoveTargetNotebookId(
      selection.selectionMoveTargetNotebookId,
      selectionMoveNotebookOptions.map((option) => option.id),
      queries.selectedNotebook?.id
    );
    if (nextTargetId !== selection.selectionMoveTargetNotebookId) {
      selection.setSelectionMoveTargetNotebookId(nextTargetId);
    }
  }, [queries.selectedNotebook?.id, selection, selectionMoveNotebookOptions]);

  const selectionActions = useWorkspaceSelectionActions({
    memos: queries.memos,
    notebooks: queries.notebooks,
    memoView,
    selectedNotebookId: selection.selectedNotebookId,
    selectedMemoIds: selection.selectedMemoIds,
    selectedMemosInCurrentList,
    selectionMoveTargetNotebookId: selection.selectionMoveTargetNotebookId,
    clearMemoSelection: selection.clearMemoSelection,
    setAppNoticeDialog,
    setMemoDeleteConfirmation,
    moveMemosMutation: mutations.moveMemosMutation,
    pinMemosMutation: mutations.pinMemosMutation,
    duplicateMemoMutation: mutations.duplicateMemoMutation,
    mergeMutation: mutations.mergeMutation,
    deleteMemosMutation: mutations.deleteMemosMutation,
    deleteMemoMutation: mutations.deleteMemoMutation,
    t,
  });

  const handleEditorMemoNotebookChanged = useCallback((memo: { id: string; notebookId: string }) => {
    const sync = resolveMemoNotebookViewSync({
      memoView,
      selectedNotebookId: selection.selectedNotebookId,
      selectedNotebookScopeIds: queries.selectedNotebookScopeIds,
      search,
      selectedTag,
      memoId: memo.id,
      notebookId: memo.notebookId,
    });
    if (!sync) return;
    // Keep the edited note in the list and the editor while the destination
    // notebook loads instead of letting selection reconciliation jump away.
    pendingQuickSwitcherMemoIdRef.current = sync.memoId;
    selection.setSelectedNotebookId(sync.notebookId);
    selection.setSelectedMemoId(sync.memoId);
  }, [memoView, pendingQuickSwitcherMemoIdRef, queries.selectedNotebookScopeIds, search, selectedTag, selection]);

  const nav = useWorkspaceNavigation({
    repository,
    queryClient,
    pluginHost: plugin.pluginHost,
    preferenceScope,
    routePathname: route.pathname,
    routeSearch: route.search,
    memoView,
    selectedNotebookId: selection.selectedNotebookId,
    selectedMemoId: selection.selectedMemoId,
    selectedTag,
    search,
    memoFilterMode,
    memoSortMode,
    sortNotebookId,
    activePane,
    rightView,
    rowPage: queries.rowPage,
    parentTableMemo: queries.parentTableMemo,
    demoNotebookAutoSelectionHandledRef,
    pendingQuickSwitcherMemoIdRef,
    pluginNavigationRequestIdRef: plugin.pluginNavigationRequestIdRef,
    pluginNavigationRequest: plugin.pluginNavigationRequest,
    clearPendingMemoSelection: queries.clearPendingMemoSelection,
    clearMemoSelection: selection.clearMemoSelection,
    clearPendingCreatedMemo,
    markUserUrlNavigation,
    navigateToolRoute,
    focusDetachedMemo: noteWindows.focusDetachedMemo,
    setStartupNotebookTarget,
    setMemoView,
    setSelectedSharedNotebookId,
    setSelectedTag,
    setSelectedNotebookId: selection.setSelectedNotebookId,
    setSelectedMemoId: selection.setSelectedMemoId,
    setRightView,
    setMobileBottomNavActive,
    setCreatedMemoEditId,
    setMobileNotebookPickerOpen,
    setActivePane,
    setSearch,
    setMemoFilterMode,
    setSessionSorts,
    setMobileSearchFocusToken,
    setQuickSwitcherOpen,
    setQuickSwitcherQuery,
    setTemplatesOpen,
    setRequestedPluginPanel: plugin.setRequestedPluginPanel,
    setPluginNavigationRequest: plugin.setPluginNavigationRequest,
    setActivePluginNotification: plugin.setActivePluginNotification,
    activeSidebarViewLayout: plugin.activeSidebarView?.layout ?? null,
    closePluginSidebarView: plugin.closePluginSidebarView,
    setAppNoticeDialog,
    t,
  });

  const shortcuts = useWorkspaceShortcutsAndBack({
    isDesktop: runtime.isDesktop,
    desktopFocusModeActive,
    setDesktopFocusMode: prefs.setDesktopFocusMode,
    notebookSidebarCollapsed: prefs.notebookSidebarCollapsed,
    setNotebookSidebarCollapsed: prefs.setNotebookSidebarCollapsed,
    shortcutSettings: prefs.shortcutSettings,
    visibleActivePane,
    rightView,
    memoView,
    selectedMemoId: selection.selectedMemoId,
    previousMemoId: queries.previousMemoId,
    nextMemoId: queries.nextMemoId,
    canCreateMemo: queries.canCreateMemo,
    workspaceBackTargetActive,
    memoSelectionModeActive,
    appNoticeDialog,
    pendingCatalogTrustPluginIds: plugin.pendingCatalogTrustPluginIds,
    notebookDeleteConfirmation,
    notebookNameDialog,
    memoDeleteConfirmation,
    emptyTrashConfirmationOpen,
    mobileNotebookPickerOpen,
    mobileListActionsOpen,
    mobileMoveOpen,
    mobileMoreOpen,
    mobileSearchActive,
    templatesOpen,
    quickSwitcherOpen,
    isDeletingNotebook: mutations.deleteNotebookMutation.isPending,
    isSavingNotebookName: mutations.createNotebookMutation.isPending || mutations.updateNotebookMutation.isPending,
    isDeletingMemo: mutations.deleteMemosMutation.isPending || mutations.deleteMemoMutation.isPending,
    isEmptyingTrash: mutations.emptyTrashMutation.isPending,
    isCreatingNotebook: mutations.createNotebookMutation.isPending,
    isCreatingMemo: mutations.createMemoMutation.isPending,
    setAppNoticeDialog,
    setPendingCatalogTrustPluginIds: plugin.setPendingCatalogTrustPluginIds,
    setNotebookDeleteConfirmation,
    setNotebookNameDialog,
    setMemoDeleteConfirmation,
    setEmptyTrashConfirmationOpen,
    setMobileNotebookPickerOpen,
    setMobileListActionsOpen,
    setMobileMoveOpen,
    setMobileMoreOpen,
    setQuickSwitcherOpen,
    setQuickSwitcherQuery,
    setActivePane,
    setSelectedMemoId: selection.setSelectedMemoId,
    setCreatedMemoEditId,
    setNoteAiAssistantOpenToken,
    setNoteSaveAndSyncToken,
    setNoteReadingProtectionToggleToken,
    setNoteEditorModeToggleToken,
    setNoteOutlineToggleToken,
    setNoteTitleFocusToken,
    setNoteBodyFocusToken,
    setNoteSearchFocusToken,
    setNoteReplaceFocusToken,
    clearMemoSelection: selection.clearMemoSelection,
    clearPendingCreatedMemo,
    handleCancelMobileSearch: nav.handleCancelMobileSearch,
    handleCloseTemplates: nav.handleCloseTemplates,
    handleCloseSettings: nav.handleCloseSettings,
    handleClosePluginMarketplace: nav.handleClosePluginMarketplace,
    handleCloseExecutionCenter: nav.handleCloseExecutionCenter,
    handleCloseAssets: nav.handleCloseAssets,
    handleMobileSearch: nav.handleMobileSearch,
    handleGlobalSearch: nav.handleGlobalSearch,
    handleCreateNotebook: mutations.handleCreateNotebook,
    handleCreateMemo: mutations.handleCreateMemo,
  });

  const {
    handleImportMarkdownFiles,
    isResolvingDesktopMarkdownConflict,
    resolveDesktopMarkdownConflict,
    dismissDesktopMarkdownConflict,
  } = useWorkspaceDesktopImports({
    repository,
    queryClient,
    localDataScope,
    notebooks: queries.notebooks,
    notebooksQueryData: queries.notebooksQuery.data,
    notebooksQueryOptions: queries.notebooksQueryOptions,
    memoView,
    selectedNotebookId: selection.selectedNotebookId,
    defaultMemoNotebookId: queries.defaultMemoNotebookId,
    createMemoNotebookId: queries.createMemoNotebookId,
    imageCompressionEnabled: prefs.imageCompressionEnabled,
    creatingMemoSelectionRef,
    selectedMemoIdRef: selection.selectedMemoIdRef,
    pendingEditorSaveRef,
    noteWindowCommandRef: noteWindows.noteWindowCommandRef,
    setTemplatesOpen,
    setMobileBottomNavActive,
    setPendingWeChatShareCount,
    setSharedFileImportsInProgress,
    setWeChatImportsInProgress,
    setWeChatImportFailureId,
    setAppNoticeDialog,
    desktopMarkdownConflictQueue,
    setDesktopMarkdownConflictQueue,
    revealCreatedMemo: mutations.revealCreatedMemo,
    createMemoMutateAsync: mutations.createMemoMutation.mutateAsync,
    handleCreateMemo: mutations.handleCreateMemo,
    handleCreateNotebook: mutations.handleCreateNotebook,
    handleGlobalSearch: nav.handleGlobalSearch,
    handleOpenLinkedMemo: nav.handleOpenLinkedMemo,
    toggleDesktopFocusMode: shortcuts.toggleDesktopFocusMode,
    runQueuedSync: queuedSync.runQueuedSync,
    t,
  });

  const hasPluginSidebarViews = plugin.sidebarViews.length > 0;
  const desktopActivityBarVisible = Boolean(runtime.isDesktop && hasPluginSidebarViews && !desktopFocusModeActive);
  const hideSidebarPane = Boolean(desktopFocusModeActive || (desktopActivityBarVisible && desktopNotebookSidebarCollapsed));
  const hideMemoListForPluginSidebar = Boolean(
    runtime.isDesktop
      && plugin.activeSidebarView
      && plugin.activeSidebarView.layout !== "three-column"
      && rightView === "editor"
      && !desktopFocusModeActive
  );
  const hideMemoListPane = Boolean(desktopFocusModeActive || rightView !== "editor" || hideMemoListForPluginSidebar);
  const workspaceGridLayoutClass = hideSidebarPane
    ? (hideMemoListPane ? "edgeever-workspace-grid--focus" : "edgeever-workspace-grid--memo-and-editor")
    : (hideMemoListPane ? "edgeever-workspace-grid--single-right" : "edgeever-workspace-grid--editor");

  const paneResize = useWorkspacePaneResize({
    viewportWidth: Math.max(0, runtime.viewportWidth - (desktopActivityBarVisible ? PLUGIN_ACTIVITY_BAR_WIDTH_PX : 0)),
    rightView: hideMemoListPane ? "plugin-panel" : rightView,
    desktopNotebookSidebarCollapsed,
    notebookSidebarWidth: prefs.notebookSidebarWidth,
    memoListWidth: prefs.memoListWidth,
    setNotebookSidebarWidth: prefs.setNotebookSidebarWidth,
    setMemoListWidth: prefs.setMemoListWidth,
    resetMemoListWidth: prefs.resetMemoListWidth,
  });

  const shouldRenderRightPane = runtime.isDesktop || visibleActivePane === "editor";
  const showMobileSettingsNav = visibleActivePane === "editor" && rightView === "settings";
  const wechatImportOverlayActive = wechatImportsInProgress > 0 || pendingWeChatShareCount > 0;

  return (
    <WorkspaceMotionProvider>
      <div
        className="edgeever-workspace-shell flex h-[100dvh] overflow-hidden text-slate-950"
        data-edgeever-plugin-sidebar-view={plugin.activeSidebarViewKey ?? undefined}
      >
        <DesktopAttachmentWritebacks scope={localDataScope} />
        <WorkspaceStatusOverlays
          sharedFileImportsInProgress={sharedFileImportsInProgress}
          wechatImportOverlayActive={wechatImportOverlayActive}
          visibleActivePane={visibleActivePane}
          plugin={plugin}
          onOpenPluginLogs={nav.handleOpenPluginLogs}
          pullToRefreshVisible={pullToRefresh.pullToRefreshVisible}
          pullToRefreshDistance={pullToRefresh.pullToRefreshDistance}
          isPullRefreshing={pullToRefresh.isPullRefreshing}
          pullToRefreshReady={pullToRefresh.pullToRefreshReady}
          pullToRefreshLabel={pullToRefresh.pullToRefreshLabel}
        />
        {hasPluginSidebarViews && !desktopFocusModeActive ? (
          <PluginSidebarActivityBar
            views={plugin.sidebarViews}
            activeViewKey={plugin.activeSidebarViewKey}
            sidebarCollapsed={desktopNotebookSidebarCollapsed}
            collapseShortcutLabel={formatShortcutBinding(prefs.shortcutSettings.toggleSidebar)}
            settingsNotice={deployedUpdateUnseen}
            onSelectNotes={() => {
              plugin.closePluginSidebarView();
              prefs.setNotebookSidebarCollapsed(false);
            }}
            onSelectView={plugin.selectPluginSidebarView}
            onOpenSettings={nav.handleOpenSettings}
            onToggleCollapsed={() => prefs.setNotebookSidebarCollapsed(!prefs.notebookSidebarCollapsed)}
          />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          {window.edgeeverDesktop?.claimWeChatShareSetup && (
            <Suspense fallback={null}>
              <WeChatImportSetupNotice />
            </Suspense>
          )}
          <main
            className={cn(
              "edgeever-workspace-grid grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)]",
              workspaceGridLayoutClass,
              !hideSidebarPane && desktopNotebookSidebarCollapsed && "edgeever-workspace-grid--sidebar-collapsed"
            )}
            style={{
              "--memo-list-width": `${paneResize.editorPaneWidths.list}px`,
              "--notebook-sidebar-expanded-width": `${runtime.isDesktop && !hideMemoListPane ? paneResize.editorPaneWidths.sidebar : prefs.notebookSidebarWidth}px`,
            } as CSSProperties}
          >
            <WorkspaceSidebarAndList
              runtime={runtime}
              prefs={prefs}
              tagPins={tagPins}
              paneResize={paneResize}
              queries={queries}
              mutations={mutations}
              nav={nav}
              selection={selection}
              selectionActions={selectionActions}
              queuedSync={queuedSync}
              noteWindows={noteWindows}
              plugin={plugin}
              pullToRefresh={pullToRefresh}
              authRequired={authRequired}
              user={user}
              cloud={cloud}
              cloudReadOnly={cloudReadOnly}
              demoMode={demoMode}
              isLoggingOut={isLoggingOut}
              onLogout={onLogout}
              repository={repository}
              visibleActivePane={visibleActivePane}
              rightView={rightView}
              memoView={memoView}
              selectedTag={selectedTag}
              selectedSharedNotebookId={selectedSharedNotebookId}
              setSelectedSharedNotebookId={setSelectedSharedNotebookId}
              search={search}
              memoFilterMode={memoFilterMode}
              memoSortMode={memoSortMode}
              hasStartupNotebookTarget={Boolean(startupNotebookTarget)}
              isOnline={isOnline}
              desktopFocusModeActive={desktopFocusModeActive}
              desktopNotebookSidebarCollapsed={desktopNotebookSidebarCollapsed}
              hideSidebarPane={hideSidebarPane}
              hideMemoListPane={hideMemoListPane}
              memoSelectionModeActive={memoSelectionModeActive}
              mobileSearchActive={mobileSearchActive}
              mobileSearchFocusToken={mobileSearchFocusToken}
              multiSelectKeyDown={shortcuts.multiSelectKeyDown}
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
              memoDocumentActionIdRef={memoDocumentActionIdRef}
              setMemoDocumentActionRequest={setMemoDocumentActionRequest}
              setListShareMemoId={setListShareMemoId}
              setAppearanceNotebook={setAppearanceNotebook}
              setMobileNotebookPickerOpen={setMobileNotebookPickerOpen}
              setCreatedMemoEditId={setCreatedMemoEditId}
              setRightView={setRightView}
              setActivePane={setActivePane}
              onOpenResetDemo={() => setDemoResetConfirmationOpen(true)}
              enterMemoSelectionMode={enterMemoSelectionMode}
              clearPendingCreatedMemo={clearPendingCreatedMemo}
              markUserUrlNavigation={markUserUrlNavigation}
              onImportMarkdownFiles={handleImportMarkdownFiles}
            />

            <WorkspaceRightPane
              runtime={runtime}
              prefs={prefs}
              tagPins={tagPins}
              queries={queries}
              mutations={mutations}
              nav={nav}
              selection={selection}
              selectionActions={selectionActions}
              queuedSync={queuedSync}
              noteWindows={noteWindows}
              plugin={plugin}
              shortcuts={shortcuts}
              visibleActivePane={visibleActivePane}
              showMobileSettingsNav={showMobileSettingsNav}
              shouldRenderRightPane={shouldRenderRightPane}
              rightView={rightView}
              setRightView={setRightView}
              setActivePane={setActivePane}
              rendererRecoveryMode={rendererRecoveryMode}
              setRendererRecoveryMode={setRendererRecoveryMode}
              memoSelectionModeActive={memoSelectionModeActive}
              selectionMoveNotebookOptions={selectionMoveNotebookOptions}
              wechatImportOverlayActive={wechatImportOverlayActive}
              repository={repository}
              queryClient={queryClient}
              localDataScope={localDataScope}
              authRequired={authRequired}
              demoMode={demoMode}
              allowExternalObjectStorage={allowExternalObjectStorage}
              cloud={cloud}
              user={user}
              isLoggingOut={isLoggingOut}
              onLogout={onLogout}
              startupNotebookPreference={startupNotebookPreference}
              onStartupNotebookPreferenceChange={updateStartupNotebookPreference}
              startupNotebookSaveFailed={startupNotebookSaveFailed}
              noteProse={noteProse}
              onNoteProseChange={updateNoteProse}
              memoView={memoView}
              selectedTag={selectedTag}
              selectedTableView={selectedTableView}
              setSelectedTableView={setSelectedTableView}
              search={search}
              setSearch={setSearch}
              memoFilterMode={memoFilterMode}
              setMemoFilterMode={setMemoFilterMode}
              memoSortMode={memoSortMode}
              desktopFocusModeActive={desktopFocusModeActive}
              createdMemoEditId={createdMemoEditId}
              noteSearchFocusToken={noteSearchFocusToken}
              noteReplaceFocusToken={noteReplaceFocusToken}
              noteAiAssistantOpenToken={noteAiAssistantOpenToken}
              noteSaveAndSyncToken={noteSaveAndSyncToken}
              noteReadingProtectionToggleToken={noteReadingProtectionToggleToken}
              noteEditorModeToggleToken={noteEditorModeToggleToken}
              noteOutlineToggleToken={noteOutlineToggleToken}
              noteTitleFocusToken={noteTitleFocusToken}
              noteBodyFocusToken={noteBodyFocusToken}
              memoDocumentActionRequest={memoDocumentActionRequest}
              setMemoDocumentActionRequest={setMemoDocumentActionRequest}
              setMemoDeleteConfirmation={setMemoDeleteConfirmation}
              markUserUrlNavigation={markUserUrlNavigation}
              clearPendingCreatedMemo={clearPendingCreatedMemo}
              onMobileDefaultEditConsumed={handleMobileDefaultEditConsumed}
              onRegisterPendingEditorSave={registerPendingEditorSave}
              onEditorMemoNotebookChanged={handleEditorMemoNotebookChanged}
            />
          </main>
        </div>

        <WorkspaceDialogs
          repository={repository}
          pluginHost={plugin.pluginHost}
          notebooks={queries.notebooks}
          onOpenQuickSwitcherNotebook={(id) => {
            setQuickSwitcherOpen(false);
            setQuickSwitcherQuery("");
            setSearch("");
            setMemoFilterMode("all");
            nav.handleSelectNotebook(id);
          }}
          quickSwitcherOpen={quickSwitcherOpen}
          quickSwitcherQuery={quickSwitcherQuery}
          onQuickSwitcherOpenChange={(open) => {
            setQuickSwitcherOpen(open);
            if (!open) setQuickSwitcherQuery("");
          }}
          onQuickSwitcherQueryChange={setQuickSwitcherQuery}
          onOpenQuickSwitcherMemo={nav.handleOpenQuickSwitcherMemo}
          memoDeleteConfirmation={memoDeleteConfirmation}
          isDeletingMemo={mutations.deleteMemosMutation.isPending || mutations.deleteMemoMutation.isPending}
          onCancelMemoDelete={() => setMemoDeleteConfirmation(null)}
          onConfirmMemoDelete={mutations.handleConfirmMemoDeletion}
          emptyTrashConfirmationOpen={emptyTrashConfirmationOpen}
          isEmptyingTrash={mutations.emptyTrashMutation.isPending}
          onCancelEmptyTrash={() => setEmptyTrashConfirmationOpen(false)}
          onConfirmEmptyTrash={mutations.handleConfirmEmptyTrash}
          appearanceNotebook={appearanceNotebook}
          onCancelAppearanceNotebook={() => setAppearanceNotebook(null)}
          onSubmitAppearanceNotebook={async (notebookId, appearance) => {
            await mutations.updateNotebookMutation.mutateAsync({ notebookId, payload: appearance });
          }}
          notebookNameDialog={notebookNameDialog}
          isSavingNotebookName={mutations.createNotebookMutation.isPending || mutations.updateNotebookMutation.isPending}
          onCancelNotebookName={() => setNotebookNameDialog(null)}
          onSubmitNotebookName={mutations.handleSubmitNotebookName}
          notebookDeleteConfirmation={notebookDeleteConfirmation}
          isDeletingNotebook={mutations.deleteNotebookMutation.isPending}
          onCancelDeleteNotebook={() => setNotebookDeleteConfirmation(null)}
          onConfirmDeleteNotebook={(notebookId) => {
            mutations.deleteNotebookMutation.mutate(notebookId, {
              onSuccess: () => setNotebookDeleteConfirmation(null),
            });
          }}
          appNoticeDialog={appNoticeDialog}
          onCloseAppNotice={() => setAppNoticeDialog(null)}
          onShowAppNotice={setAppNoticeDialog}
          desktopMarkdownConflict={desktopMarkdownConflict}
          isResolvingDesktopMarkdownConflict={isResolvingDesktopMarkdownConflict}
          onResolveDesktopMarkdownConflict={(action) => { void resolveDesktopMarkdownConflict(action); }}
          onCancelDesktopMarkdownConflict={dismissDesktopMarkdownConflict}
          wechatImportFailureId={wechatImportFailureId}
          onClearWeChatImportFailure={() => setWeChatImportFailureId(null)}
          pendingCatalogTrustPluginIds={plugin.pendingCatalogTrustPluginIds}
          onClearPendingCatalogTrustPlugins={() => plugin.setPendingCatalogTrustPluginIds([])}
          demoResetConfirmationOpen={demoResetConfirmationOpen}
          isResettingDemo={runtime.resetDemoMutation.isPending}
          onCancelDemoReset={() => setDemoResetConfirmationOpen(false)}
          onConfirmDemoReset={() => runtime.resetDemoMutation.mutate()}
          noteImportOpen={runtime.noteImportOpen}
          noteImport={runtime.noteImport}
          onOpenPluginNote={nav.handleOpenPluginNote}
          listShareMemoId={listShareMemoId}
          onCloseListShareMemo={() => setListShareMemoId(null)}
          requestedPluginPanel={plugin.requestedPluginPanel}
          onClosePluginPanel={() => plugin.setRequestedPluginPanel(null)}
        />
        {(visibleActivePane !== "editor" || showMobileSettingsNav) && !memoSelectionModeActive && (
          <MobileBottomNav
            activeItem={mobileBottomNavActive}
            canCreateMemo={queries.canCreateMemo && memoView === "notebook"}
            isCreating={mutations.createMemoMutation.isPending}
            onCreateMemo={mutations.handleCreateMemo}
            onHome={nav.handleMobileHome}
            onOpenSettings={nav.handleOpenSettings}
          />
        )}
        {mobileNotebookPickerOpen && (
          <MobileNotebookPicker
            currentLabel={
              memoView === "trash"
                ? t("notebookPane.trash")
                : memoView === "shared"
                  ? t("notebookPane.sharedWithMe")
                  : selectedTag
                    ? `#${selectedTag}`
                    : undefined
            }
            notebooks={queries.notebooks}
            selectedNotebookId={selection.selectedNotebookId}
            userId={user?.id ?? null}
            onClose={() => setMobileNotebookPickerOpen(false)}
            onSelectAll={nav.handleSelectAllMemos}
            onSelect={nav.handleSelectNotebook}
            onCreateNotebook={mutations.handleCreateNotebook}
            onRenameNotebook={mutations.handleRenameNotebook}
            onImportMarkdown={(notebookId) => runtime.noteImport.open("markdown", notebookId)}
            onEditNotebookAppearance={setAppearanceNotebook}
            onToggleAllNotes={mutations.handleToggleAllNotes}
            onDeleteNotebook={mutations.handleDeleteNotebook}
          />
        )}
      </div>
    </WorkspaceMotionProvider>
  );
};

export default WorkspaceApp;
