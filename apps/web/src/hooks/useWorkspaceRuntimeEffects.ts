import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { useMutation, type QueryClient } from "@tanstack/react-query";
import type { i18n as I18nInstance, TFunction } from "i18next";
import type { AuthUser, DesktopBackupStatus } from "@edgeever/shared";
import { api, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import {
  EDITOR_OUTLINE_COLLAPSED_STORAGE_KEY,
  type AppNoticeDialogState,
  type MemoView,
  type MobileBottomNavItem,
  type Pane,
} from "@/lib/app-helpers";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import { writeDesktopWorkspaceRestoreState } from "@/lib/desktop-workspace-restore";
import {
  DEFAULT_EDITOR_MONO_FONT,
  applyEditorBodyFontPreference,
  applyEditorMonoFontPreference,
  writeEditorBodyFontPreference,
  writeEditorMonoFontPreference,
} from "@/lib/editor-body-font";
import { clearLocalScope } from "@/lib/local-mirror";
import {
  clearMobileEditorReturnPreview,
  consumeStandaloneMobileEditorReturn,
  getStandaloneMobileEditorReturningMemoId,
  readMobileEditorReturnPreview,
  type MobileEditorReturnPreview,
} from "@/lib/mobile-editor";
import { isBrowserOffline } from "@/lib/network-status";
import { useNoteImport } from "@/lib/note-import/use-note-import";
import { clearDemoNoteProse } from "@/lib/note-prose-local";
import { DEFAULT_NOTE_PROSE_STYLE_PREFERENCES, writeNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import { startPosterClientRenderer } from "@/lib/poster-client-render";
import type { EdgeEverRepository } from "@/lib/repository";
import { NOTEBOOK_LIST_REFRESHED_EVENT, type NotebookListRefresh } from "@/lib/sync-events";
import { EditorPane } from "@/lib/workspace-panes";
import { refreshWorkspaceData, type WorkspaceRefreshMode } from "@/lib/workspace-refresh";
import { isDesktopViewport } from "@/lib/workspace-shell";
import {
  recordProgrammaticWorkspaceUrl,
  type WorkspaceUrlSyncTracker,
} from "@/lib/workspace-url";
import { WORKSPACE_HOME_PATH, type useWorkspaceRoute } from "./useWorkspaceRoute";
import type { WorkspaceRightView } from "./useWorkspaceRouteSync";
import { useWorkspaceSyncLifecycle } from "./useWorkspaceSyncLifecycle";
import type { useWorkspaceQueuedSync } from "./useWorkspaceQueuedSync";

type UseWorkspaceRuntimeEffectsParams = {
  authRequired: boolean;
  demoMode: boolean;
  user: AuthUser | null;
  isLoggingOut: boolean;
  repository: EdgeEverRepository;
  queryClient: QueryClient;
  localDataScope: string;
  preferenceScope: string;
  route: ReturnType<typeof useWorkspaceRoute>["route"];
  navigateWorkspaceHome: ReturnType<typeof useWorkspaceRoute>["navigateHome"];
  urlSyncTrackerRef: MutableRefObject<WorkspaceUrlSyncTracker>;
  urlNavigationModeRef: MutableRefObject<"push" | "replace">;
  memoView: MemoView;
  selectedMemoId: string | null;
  selectedMemoIdRef: MutableRefObject<string | null>;
  selectedNotebookId: string | null;
  startupNotebookTarget: unknown;
  pendingCreatedMemoIdRef: MutableRefObject<string | null>;
  pendingQuickSwitcherMemoIdRef: MutableRefObject<string | null>;
  syncSummaryTotal: number;
  syncSummaryError: number;
  syncAutoRetryBlocked?: boolean;
  runQueuedSync: ReturnType<typeof useWorkspaceQueuedSync>["runQueuedSync"];
  setSyncSummary: ReturnType<typeof useWorkspaceQueuedSync>["setSyncSummary"];
  setIsOnline: Dispatch<SetStateAction<boolean>>;
  setSelectedMemoId: Dispatch<SetStateAction<string | null>>;
  setCreatedMemoEditId: Dispatch<SetStateAction<string | null>>;
  setDemoResetConfirmationOpen: Dispatch<SetStateAction<boolean>>;
  setAppNoticeDialog: Dispatch<SetStateAction<AppNoticeDialogState | null>>;
  setRightView: Dispatch<SetStateAction<WorkspaceRightView>>;
  setMobileBottomNavActive: Dispatch<SetStateAction<MobileBottomNavItem>>;
  setActivePane: Dispatch<SetStateAction<Pane>>;
  clearMemoSelection: () => void;
  i18n: I18nInstance;
  t: TFunction;
};

export function useWorkspaceRuntimeEffects({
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
  selectedMemoId,
  selectedMemoIdRef,
  selectedNotebookId,
  startupNotebookTarget,
  pendingCreatedMemoIdRef,
  pendingQuickSwitcherMemoIdRef,
  syncSummaryTotal,
  syncSummaryError,
  syncAutoRetryBlocked = false,
  runQueuedSync,
  setSyncSummary,
  setIsOnline,
  setSelectedMemoId,
  setCreatedMemoEditId,
  setDemoResetConfirmationOpen,
  setAppNoticeDialog,
  setRightView,
  setMobileBottomNavActive,
  setActivePane,
  clearMemoSelection,
  i18n,
  t,
}: UseWorkspaceRuntimeEffectsParams) {
  const [isDesktop, setIsDesktop] = useState(isDesktopViewport);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [isManualMemoSyncing, setIsManualMemoSyncing] = useState(false);
  const [mobileEditorReturnPreview, setMobileEditorReturnPreview] = useState<MobileEditorReturnPreview | null>(() =>
    readMobileEditorReturnPreview(route.mobileEditorReturnMemoId),
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const updateDesktopState = () => setIsDesktop(mediaQuery.matches);

    updateDesktopState();
    mediaQuery.addEventListener("change", updateDesktopState);

    return () => mediaQuery.removeEventListener("change", updateDesktopState);
  }, []);

  useEffect(() => {
    if (!window.edgeeverDesktop?.isAvailable || startupNotebookTarget) return;
    writeDesktopWorkspaceRestoreState({
      selectedMemoId,
      selectedNotebookId,
      memoView,
    }, undefined, preferenceScope);
  }, [memoView, preferenceScope, selectedMemoId, selectedNotebookId, startupNotebookTarget]);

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
      writeEditorMonoFontPreference(DEFAULT_EDITOR_MONO_FONT);
      applyEditorMonoFontPreference(DEFAULT_EDITOR_MONO_FONT);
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
  }, [demoMode, authRequired, user, isLoggingOut, repository, invalidateWorkspaceQueries, i18n.language]);

  const refreshWorkspaceFromServer = useCallback(async (mode: WorkspaceRefreshMode) => {
    if (isBrowserOffline()) {
      setIsOnline(false);
      return { changed: 0, skipped: true };
    }

    const isDesktopRuntime = Boolean(window.edgeeverDesktop?.isAvailable);

    return refreshWorkspaceData({
      mode,
      hasPendingLocalChanges: syncSummaryTotal > 0,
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
  }, [invalidateWorkspaceQueries, repository, runQueuedSync, setIsOnline, syncSummaryTotal]);

  const noteImport = useNoteImport(
    authRequired ? user?.id ?? null : null,
    user?.displayName || user?.username || "Local",
    async () => {
      await refreshWorkspaceFromServer("manual");
    },
  );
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
  }, [authRequired, user, isLoggingOut, refreshWorkspaceFromServer, setAppNoticeDialog, t]);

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
  }, [refreshWorkspaceFromServer, setIsOnline]);

  useEffect(() => {
    const applyNotebookRefresh = (event: Event) => {
      const { scope, notebooks } = (event as CustomEvent<NotebookListRefresh>).detail;
      if (scope === localDataScope) queryClient.setQueryData(["notebooks"], { notebooks });
    };
    window.addEventListener(NOTEBOOK_LIST_REFRESHED_EVENT, applyNotebookRefresh);
    return () => window.removeEventListener(NOTEBOOK_LIST_REFRESHED_EVENT, applyNotebookRefresh);
  }, [localDataScope, queryClient]);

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
  }, [
    applyMobileEditorReturnPreview,
    clearMemoSelection,
    setActivePane,
    setCreatedMemoEditId,
    setMobileBottomNavActive,
    setRightView,
    setSelectedMemoId,
  ]);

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
  }, [
    applyMobileEditorReturnPreview,
    clearMemoSelection,
    navigateWorkspaceHome,
    route.mobileEditorReturnMemoId,
    route.rawUrl,
    setActivePane,
    setCreatedMemoEditId,
    setMobileBottomNavActive,
    setRightView,
    setSelectedMemoId,
    urlNavigationModeRef,
    urlSyncTrackerRef,
  ]);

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
  }, [setSyncSummary]);

  useWorkspaceSyncLifecycle({
    failedSyncCount: syncSummaryError,
    autoRetryFailedSync: !syncAutoRetryBlocked,
    backgroundRefreshKey: localDataScope,
    refreshWorkspace: refreshWorkspaceFromServer,
    runQueuedSync,
    setOnline: setIsOnline,
  });

  return {
    isDesktop,
    viewportWidth,
    isManualMemoSyncing,
    mobileEditorReturnPreview,
    applyMobileEditorReturnPreview,
    resetDemoMutation,
    refreshWorkspaceFromServer,
    syncMemosManually,
    noteImport,
    noteImportOpen,
  };
}
