import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { MemoView, MobileBottomNavItem, Pane } from "@/lib/app-helpers";
import { isDesktopViewport } from "@/lib/workspace-shell";
import {
  consumeIncomingWorkspaceRouteUrl,
  recordProgrammaticWorkspaceUrl,
  type WorkspaceUrlSyncTracker,
} from "@/lib/workspace-url";
import {
  buildWorkspaceEditorUrl,
  WORKSPACE_HOME_PATH,
  type useWorkspaceRoute,
} from "@/hooks/useWorkspaceRoute";

export type WorkspaceRightView =
  | "editor"
  | "workbench"
  | "settings"
  | "plugins"
  | "assets"
  | "tags"
  | "templates"
  | "ai-prompts"
  | "execution-center"
  | "evernote-migration";

type UseWorkspaceRouteSyncParams = {
  route: ReturnType<typeof useWorkspaceRoute>["route"];
  navigateWorkspaceTo: ReturnType<typeof useWorkspaceRoute>["navigateTo"];
  urlSyncTrackerRef: MutableRefObject<WorkspaceUrlSyncTracker>;
  urlNavigationModeRef: MutableRefObject<"push" | "replace">;
  demoNotebookAutoSelectionHandledRef: MutableRefObject<boolean>;
  pendingQuickSwitcherMemoIdRef: MutableRefObject<string | null>;
  isDesktop: boolean;
  activePane: Pane;
  rightView: WorkspaceRightView;
  rendererRecoveryMode: boolean;
  startupNotebookTarget: unknown;
  memoView: MemoView;
  selectedMemoId: string | null;
  selectedNotebookId: string | null;
  selectedSharedNotebookId: string | null;
  selectedTag: string | null;
  selectedTableView: { memoId: string; viewId: string } | null;
  setRightView: Dispatch<SetStateAction<WorkspaceRightView>>;
  setMobileBottomNavActive: Dispatch<SetStateAction<MobileBottomNavItem>>;
  setActivePane: Dispatch<SetStateAction<Pane>>;
  setStartupNotebookTarget: Dispatch<SetStateAction<any>>;
  clearMemoSelection: () => void;
  clearPendingCreatedMemo: () => void;
  setCreatedMemoEditId: Dispatch<SetStateAction<string | null>>;
  setMemoView: Dispatch<SetStateAction<MemoView>>;
  setSelectedNotebookId: Dispatch<SetStateAction<string | null>>;
  setSelectedSharedNotebookId: Dispatch<SetStateAction<string | null>>;
  setSelectedTag: Dispatch<SetStateAction<string | null>>;
  setSelectedMemoId: Dispatch<SetStateAction<string | null>>;
  setSelectedTableView: Dispatch<SetStateAction<{ memoId: string; viewId: string } | null>>;
};

export function useWorkspaceRouteSync({
  route,
  navigateWorkspaceTo,
  urlSyncTrackerRef,
  urlNavigationModeRef,
  demoNotebookAutoSelectionHandledRef,
  pendingQuickSwitcherMemoIdRef,
  isDesktop,
  activePane,
  rightView,
  rendererRecoveryMode,
  startupNotebookTarget,
  memoView,
  selectedMemoId,
  selectedNotebookId,
  selectedSharedNotebookId,
  selectedTag,
  selectedTableView,
  setRightView,
  setMobileBottomNavActive,
  setActivePane,
  setStartupNotebookTarget,
  clearMemoSelection,
  clearPendingCreatedMemo,
  setCreatedMemoEditId,
  setMemoView,
  setSelectedNotebookId,
  setSelectedSharedNotebookId,
  setSelectedTag,
  setSelectedMemoId,
  setSelectedTableView,
}: UseWorkspaceRouteSyncParams) {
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

    if (route.isWorkbench) {
      setRightView("workbench");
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
  }, [
    clearMemoSelection,
    clearPendingCreatedMemo,
    demoNotebookAutoSelectionHandledRef,
    pendingQuickSwitcherMemoIdRef,
    route,
    setActivePane,
    setCreatedMemoEditId,
    setMemoView,
    setMobileBottomNavActive,
    setRightView,
    setSelectedMemoId,
    setSelectedNotebookId,
    setSelectedSharedNotebookId,
    setSelectedTableView,
    setSelectedTag,
    setStartupNotebookTarget,
    urlNavigationModeRef,
    urlSyncTrackerRef,
  ]);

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
    urlNavigationModeRef,
    urlSyncTrackerRef,
  ]);
}
