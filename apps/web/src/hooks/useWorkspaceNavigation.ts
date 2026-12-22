import { useCallback, useEffect, useMemo, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import {
  getTablePageField,
  parseTableDocument,
  type MemoDetail,
  type MemoSummary,
} from "@edgeever/shared";
import { shouldDiscardPluginNoteSearchRequest } from "@/components/editor/note-search";
import {
  writeMemoSortPreference,
  type AppNoticeDialogState,
  type MemoFilterMode,
  type MemoSortMode,
  type MemoView,
  type MobileBottomNavItem,
  type Pane,
} from "@/lib/app-helpers";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import { getPluginDetailPath } from "@/lib/plugins/plugin-navigation";
import type { useWorkspacePluginHost } from "./useWorkspacePluginHost";
import type { EdgeEverRepository } from "@/lib/repository";
import { rememberWorkspaceNotebook } from "@/lib/startup-notebook-preference";
import { cacheMemoDetail } from "@/lib/workspace-memo-cache";
import { isDesktopViewport } from "@/lib/workspace-shell";
import { useMemoLinkNavigation } from "./useMemoLinkNavigation";
import {
  WORKSPACE_AI_PROMPTS_PATH,
  WORKSPACE_ASSETS_PATH,
  WORKSPACE_EXECUTION_CENTER_PATH,
  WORKSPACE_PLUGINS_PATH,
  WORKSPACE_SETTINGS_PATH,
  WORKSPACE_TAGS_PATH,
  WORKSPACE_TEMPLATES_PATH,
} from "./useWorkspaceRoute";
import type { WorkspaceRightView } from "./useWorkspaceRouteSync";

type UseWorkspaceNavigationParams = {
  repository: EdgeEverRepository;
  queryClient: QueryClient;
  pluginHost: EdgeEverPluginHost;
  preferenceScope: string;
  routePathname: string;
  routeSearch: string;
  memoView: MemoView;
  selectedNotebookId: string | null;
  selectedMemoId: string | null;
  selectedTag: string | null;
  search: string;
  memoFilterMode: MemoFilterMode;
  memoSortMode: MemoSortMode;
  sortNotebookId: string | null;
  activePane: Pane;
  rightView: WorkspaceRightView;
  rowPage: MemoDetail["rowPage"] | undefined;
  parentTableMemo: MemoDetail | undefined;
  demoNotebookAutoSelectionHandledRef: MutableRefObject<boolean>;
  pendingQuickSwitcherMemoIdRef: MutableRefObject<string | null>;
  pluginNavigationRequestIdRef: MutableRefObject<number>;
  pluginNavigationRequest: { id: number; noteId: string; search?: string; heading?: string | null } | null;
  clearPendingMemoSelection: () => void;
  clearMemoSelection: () => void;
  clearPendingCreatedMemo: () => void;
  markUserUrlNavigation: () => void;
  navigateToolRoute: (path: string) => void;
  focusDetachedMemo: (memoId: string) => void;
  setStartupNotebookTarget: Dispatch<SetStateAction<any>>;
  setMemoView: Dispatch<SetStateAction<MemoView>>;
  setSelectedSharedNotebookId: Dispatch<SetStateAction<string | null>>;
  setSelectedTag: Dispatch<SetStateAction<string | null>>;
  setSelectedNotebookId: Dispatch<SetStateAction<string | null>>;
  setSelectedMemoId: Dispatch<SetStateAction<string | null>>;
  setRightView: Dispatch<SetStateAction<WorkspaceRightView>>;
  setMobileBottomNavActive: Dispatch<SetStateAction<MobileBottomNavItem>>;
  setCreatedMemoEditId: Dispatch<SetStateAction<string | null>>;
  setMobileNotebookPickerOpen: Dispatch<SetStateAction<boolean>>;
  setActivePane: Dispatch<SetStateAction<Pane>>;
  setSearch: Dispatch<SetStateAction<string>>;
  setMemoFilterMode: Dispatch<SetStateAction<MemoFilterMode>>;
  setSessionSorts: Dispatch<SetStateAction<Map<string | null, MemoSortMode>>>;
  setMobileSearchFocusToken: Dispatch<SetStateAction<number>>;
  setQuickSwitcherOpen: Dispatch<SetStateAction<boolean>>;
  setQuickSwitcherQuery: Dispatch<SetStateAction<string>>;
  setTemplatesOpen: Dispatch<SetStateAction<boolean>>;
  setRequestedPluginPanel: ReturnType<typeof useWorkspacePluginHost>["setRequestedPluginPanel"];
  setPluginNavigationRequest: ReturnType<typeof useWorkspacePluginHost>["setPluginNavigationRequest"];
  setActivePluginNotification: ReturnType<typeof useWorkspacePluginHost>["setActivePluginNotification"];
  activeSidebarViewLayout?: "two-column" | "three-column" | null;
  closePluginSidebarView?: () => void;
  setAppNoticeDialog: Dispatch<SetStateAction<AppNoticeDialogState | null>>;
  t: TFunction;
};

export function useWorkspaceNavigation({
  repository,
  queryClient,
  pluginHost,
  preferenceScope,
  routePathname,
  routeSearch,
  memoView,
  selectedNotebookId,
  selectedMemoId,
  selectedTag,
  search,
  memoFilterMode,
  memoSortMode,
  sortNotebookId,
  activePane,
  rightView,
  rowPage,
  parentTableMemo,
  demoNotebookAutoSelectionHandledRef,
  pendingQuickSwitcherMemoIdRef,
  pluginNavigationRequestIdRef,
  pluginNavigationRequest,
  clearPendingMemoSelection,
  clearMemoSelection,
  clearPendingCreatedMemo,
  markUserUrlNavigation,
  navigateToolRoute,
  focusDetachedMemo,
  setStartupNotebookTarget,
  setMemoView,
  setSelectedSharedNotebookId,
  setSelectedTag,
  setSelectedNotebookId,
  setSelectedMemoId,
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
  setRequestedPluginPanel,
  setPluginNavigationRequest,
  setActivePluginNotification,
  activeSidebarViewLayout = null,
  closePluginSidebarView,
  setAppNoticeDialog,
  t,
}: UseWorkspaceNavigationParams) {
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

  const handleOpenTrash = () => {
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
  }, [setActivePane, setMobileBottomNavActive, setMobileSearchFocusToken]);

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
  }, [
    clearMemoSelection,
    clearPendingMemoSelection,
    handleMobileSearch,
    markUserUrlNavigation,
    setMemoFilterMode,
    setMemoView,
    setRightView,
    setSelectedNotebookId,
    setSelectedTag,
  ]);

  const handleOpenQuickSwitcherMemo = useCallback((memo: MemoSummary) => {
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
  }, [
    clearMemoSelection,
    clearPendingCreatedMemo,
    closePluginSidebarView,
    focusDetachedMemo,
    markUserUrlNavigation,
    pendingQuickSwitcherMemoIdRef,
    setActivePane,
    setCreatedMemoEditId,
    setMemoFilterMode,
    setMemoView,
    setQuickSwitcherOpen,
    setQuickSwitcherQuery,
    setRightView,
    setSearch,
    setSelectedMemoId,
    setSelectedNotebookId,
    setSelectedTag,
  ]);

  const handleOpenPluginNote = useCallback((
    memoId: string,
    notebookId: string,
    options?: { search?: string; heading?: string | null; exitSidebarView?: boolean },
  ) => {
    if (options?.exitSidebarView === true) {
      closePluginSidebarView?.();
    }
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
  }, [
    clearMemoSelection,
    clearPendingCreatedMemo,
    closePluginSidebarView,
    focusDetachedMemo,
    markUserUrlNavigation,
    pendingQuickSwitcherMemoIdRef,
    pluginNavigationRequestIdRef,
    setActivePane,
    setCreatedMemoEditId,
    setMemoFilterMode,
    setMemoView,
    setMobileBottomNavActive,
    setPluginNavigationRequest,
    setRequestedPluginPanel,
    setRightView,
    setSearch,
    setSelectedMemoId,
    setSelectedNotebookId,
    setSelectedTag,
  ]);

  const handleOpenLinkedMemo = useMemoLinkNavigation({
    repository,
    navigationScope: JSON.stringify([
      routePathname, routeSearch, memoView, selectedNotebookId, selectedMemoId,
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
    const tableMemo = rowPage && parentTableMemo && !parentTableMemo.isDeleted ? parentTableMemo : null;
    if (!tableMemo || !rowPage) return null;
    const tableDoc = parseTableDocument(tableMemo.contentMarkdown);
    if (!tableDoc || !getTablePageField(tableDoc) || !tableDoc.records.some((item) => item.id === rowPage.recordId)) return null;
    return {
      title: tableMemo.title?.trim() || t("structuredTable.name"),
      onOpen: () => { void handleOpenLinkedMemo(rowPage.tableId); },
    };
  }, [handleOpenLinkedMemo, parentTableMemo, rowPage, t]);

  const navigationHandlersRef = useRef({
    handleSelectNotebook,
    handleSelectTag,
    activeSidebarViewLayout,
    closePluginSidebarView,
  });
  navigationHandlersRef.current = {
    handleSelectNotebook,
    handleSelectTag,
    activeSidebarViewLayout,
    closePluginSidebarView,
  };

  useEffect(() => {
    return pluginHost.setNavigationAdapter({
      openNote: handleOpenPluginNote,
      openNotebook: (notebookId) => {
        if (navigationHandlersRef.current.activeSidebarViewLayout === "two-column") {
          navigationHandlersRef.current.closePluginSidebarView?.();
        }
        navigationHandlersRef.current.handleSelectNotebook(notebookId);
      },
      openTag: (tag) => {
        if (navigationHandlersRef.current.activeSidebarViewLayout === "two-column") {
          navigationHandlersRef.current.closePluginSidebarView?.();
        }
        navigationHandlersRef.current.handleSelectTag(tag);
      },
    });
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
  }, [handleOpenPluginNote, pluginHost, repository, setActivePluginNotification]);

  useEffect(() => {
    if (shouldDiscardPluginNoteSearchRequest(pluginNavigationRequest, selectedMemoId)) {
      setPluginNavigationRequest(null);
    }
  }, [pluginNavigationRequest, selectedMemoId, setPluginNavigationRequest]);

  const handleCancelMobileSearch = useCallback(() => {
    clearPendingMemoSelection();
    setSearch("");
    setMobileBottomNavActive("home");
    clearMemoSelection();
    setActivePane("memos");
  }, [clearMemoSelection, clearPendingMemoSelection, setActivePane, setMobileBottomNavActive, setSearch]);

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
    setSessionSorts((previous) => new Map(previous).set(sortNotebookId, mode));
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

  const handleOpenPluginLogs = useCallback((pluginId: string) => {
    clearHiddenMobileSearch();
    navigateToolRoute(getPluginDetailPath(pluginId, "logs"));
    setRightView("plugins");
    setMobileBottomNavActive("home");
    setActivePane("editor");
  }, [clearHiddenMobileSearch, navigateToolRoute, setActivePane, setMobileBottomNavActive, setRightView]);

  const handleOpenExecutionCenter = () => {
    clearHiddenMobileSearch();
    navigateToolRoute(WORKSPACE_EXECUTION_CENTER_PATH);
    setRightView("execution-center");
    setMobileBottomNavActive("home");
    setActivePane("editor");
  };

  const handleCloseExecutionCenter = useCallback(() => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
    if (!isDesktopViewport()) {
      setActivePane("memos");
    }
  }, [markUserUrlNavigation, setActivePane, setMobileBottomNavActive, setRightView]);

  const handleCloseAssets = useCallback(() => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
  }, [markUserUrlNavigation, setMobileBottomNavActive, setRightView]);

  const handleCloseTemplates = useCallback(() => {
    setTemplatesOpen(false);
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
  }, [markUserUrlNavigation, setMobileBottomNavActive, setRightView, setTemplatesOpen]);

  const handleCloseAiPrompts = useCallback(() => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
  }, [markUserUrlNavigation, setMobileBottomNavActive, setRightView]);

  const handleCloseSettings = useCallback(() => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
    if (!isDesktopViewport()) {
      setActivePane("memos");
    }
  }, [markUserUrlNavigation, setActivePane, setMobileBottomNavActive, setRightView]);

  const handleClosePluginMarketplace = useCallback(() => {
    markUserUrlNavigation();
    setRightView("editor");
    setMobileBottomNavActive("home");
    if (!isDesktopViewport()) {
      setActivePane("memos");
    }
  }, [markUserUrlNavigation, setActivePane, setMobileBottomNavActive, setRightView]);

  return {
    handleSelectNotebook,
    handleSelectAllMemos,
    handleOpenSharedWithMe,
    handleOpenTrash,
    handleMobileHome,
    handleSelectTag,
    handleMobileSearch,
    handleGlobalSearch,
    handleOpenQuickSwitcherMemo,
    handleOpenPluginNote,
    handleOpenLinkedMemo,
    linkedRowTable,
    handleCancelMobileSearch,
    handleSearchChange,
    handleFilterModeChange,
    handleSortModeChange,
    handleOpenAssets,
    handleOpenTags,
    handleOpenTemplates,
    handleOpenAiPrompts,
    handleOpenSettings,
    handleOpenPluginManager,
    handleOpenPluginLogs,
    handleOpenExecutionCenter,
    handleCloseExecutionCenter,
    handleCloseAssets,
    handleCloseTemplates,
    handleCloseAiPrompts,
    handleCloseSettings,
    handleClosePluginMarketplace,
  };
}
