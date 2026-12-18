import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryKey } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { Directory, File } from "expo-file-system";
import { extractWeChatArchive } from "../../modules/edgeever-wechat-archive";
import {
  getSharedWeChatArchive,
  getWeChatArchiveErrorCode,
  getWeChatArchiveExtractionHint,
  saveMobileWeChatChat,
  WECHAT_ARCHIVE_STORAGE_HINT,
  WeChatImportCleanupError,
} from "../lib/mobile-wechat-import";
import { uploadMobileResource } from "../lib/mobile-resource-upload";
import type { ListMemosResponse, MemoFilterMode, MemoSortMode } from "@edgeever/client/mobile";
import {
  ActivityIndicator,
  Home,
  Plus,
  UserRound,
} from "../components/icons";
import {
  BackHandler,
  InteractionManager,
  Modal,
  Share as NativeShare,
  Vibration,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Alert, Pressable, Text } from "../components/LocalizedText";
import { ApiRequestError } from "@edgeever/client/mobile";
import { DEFAULT_MEMO_TITLE, getRecentNotebookUpdate, getStartupNotebookTarget, resolveStartupNotebook, getNotebookScopeIds, type StartupNotebookPreference, hasDiagramDocumentMarker, markdownToDoc, type MemoDetail, type MemoSummary, type Notebook } from "@edgeever/shared/mobile-native";
import { MOBILE_UI_METRICS } from "@edgeever/shared/mobile-ui";
import { clearMobileMemoDraft, readMobileMemoDraft, type MobileMemoDraft } from "../lib/mobile-drafts";
import {
  readMobileImageCompressionEnabled,
  readMobileShowDescendantNotes,
  readMobileTapBodyToEdit,
  readMobileMemoListDensity,
  writeMobileImageCompressionEnabled,
  saveMobileShowDescendantNotes,
  writeMobileTapBodyToEdit,
  writeMobileMemoListDensity,
  type MobileMemoListDensity,
  readMobileStartupNotebookState,
  rememberMobileNotebook,
  writeMobileStartupNotebookPreference,
} from "../lib/preferences";
import { localizeUntitledMemoTitle, localizeMissingNotebookName, toMobileSyncErrorSourceText, useMobileLocale, getMobileCatalog } from "../lib/mobile-locale";
import { useSession } from "../lib/session";
import {
  clearMobileMemoUpdateQueueItem,
  deleteMobileSyncQueueItem,
  discardMobileMemoConflict,
  getMobileConflictDraftClipboardText,
  getMobileSyncErrorMessage,
  isMobileSyncConflictError,
  listMobileSyncQueueItems,
  markMobileMemoUpdateConflict,
  markMobileMemoUpdateError,
  queueMobileMemoUpdate,
  shouldQueueMobileMemoSaveError,
} from "../lib/sync-queue";
import { deleteMobileMemos } from "../lib/mobile-memo-delete";
import { removeMobileMemosFromListCache } from "../lib/mobile-memo-list-cache";
import {
  createMobileDataScope,
  getLocalMemo,
  listLocalMemos,
  listLocalNotebooks,
  upsertLocalNotebook,
  resolveLocalMemo,
  syncMobileLocalMirror,
  upsertLocalMemo,
} from "../lib/local-mirror";
import { beginEditorStartup, markStartup } from "../lib/startup-performance";
import MobileWebClipCapture from "../components/MobileWebClipCapture";
import { NotebookDirectoryDrawer } from "../components/NotebookDirectoryDrawer";
import { MobileCreateChoiceModal, MobileTemplatePickerModal } from "../components/MobileTemplatePicker";
import { useMobileTheme } from "../lib/mobile-theme";
import { useMobileUpdateAvailable } from "../lib/mobile-update";
import { type MobileCreateMemoSeed } from "../lib/mobile-templates";
import {
  buildMobileWebClipDraft,
  buildMobileWebClipDraftFromRenderedPage,
  getSharedImages,
  getSharedWebUrl,
  isWeChatArticleUrl,
  type MobileRenderedWebPage,
  type MobileSharedImage,
  type MobileSharedPayload,
  type MobileWebClipDraft,
} from "../lib/mobile-web-clip";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { useMobileAutomaticSync } from "../hooks/useMobileAutomaticSync";
import { useMobileLocalMirrorSync } from "../hooks/useMobileLocalMirrorSync";
import { useMobileWorkspaceSelection } from "../hooks/useMobileWorkspaceSelection";
import { useNotebookDrawerAnimation } from "../hooks/useNotebookDrawerAnimation";
import {
  flattenNotebooks,
  isEnglishMobileLocale,
} from "./workspace-utils";
import {
  applyOptimisticMemoToCache,
  createOptimisticMemo,
  findCachedMemoDetail,
  memoQueriesShareScope,
  type MobileMemoUpdatePayload,
} from "./workspace-memo-cache";
import { refreshWorkspaceThemeStyles, styles } from "./workspace-styles";
import { NotesView } from "./WorkspaceNotesView";
import { SettingsView, type MobileLocaleMode } from "./WorkspaceSettingsView";
import { MemoDetailModal } from "./WorkspaceMemoDetail";
import {
  MoveSelectionModal,
  TagPickerModal,
} from "./WorkspacePickers";
import { RevisionHistoryModal } from "./WorkspaceRevisionHistory";
import { CreateMemoModal } from "./WorkspaceEditors";
import {
  NotesActionsModal,
  SelectionActionBar,
  SelectionMoreModal,
} from "./WorkspaceActionSheets";
import {
  deleteMobileResourceFromDoc,
  getMobileResourceUpdatePayload,
  renameMobileResourceInDoc,
  type MobileResourceTarget,
} from "../lib/mobile-attachments";

const ALL_NOTES_ID = "all";

const removeStagedWeChatFile = (entry: File | Directory) => {
  try {
    entry.delete();
  } catch {
    // Android may have already reclaimed the cache.
  }
};
type MobileView = "notes" | "settings";
type MemoView = "notebook" | "trash";
type RichEditingSession = {
  draft: MobileMemoDraft | null;
  initialFocus: "body" | "title";
  initialBodyTargetJson?: string | null;
  memo: MemoDetail;
};
type MobileMemoListCacheSnapshot = Array<[QueryKey, InfiniteData<ListMemosResponse> | undefined]>;

export const WorkspaceScreen = ({
  incomingShareError = null,
  incomingShareIsResolving = false,
  incomingSharePayloads = [],
  onIncomingShareHandled,
}: {
  incomingShareError?: Error | null;
  incomingShareIsResolving?: boolean;
  incomingSharePayloads?: MobileSharedPayload[];
  onIncomingShareHandled?: () => void;
}) => {
  const { resolvedTheme } = useMobileTheme();
  const { preference: localePreference, resolvedLocale, setPreference: setLocalePreference, translate } = useMobileLocale();
  const hasUpdate = useMobileUpdateAvailable();
  refreshWorkspaceThemeStyles(resolvedTheme);
  const { client, session, signOut } = useSession();
  const queryClient = useQueryClient();
  const safeAreaInsets = useSafeAreaInsets();
  const syncQueueScope = session?.baseUrl ?? "";
  const dataScope = createMobileDataScope(session?.baseUrl ?? "", session?.user?.id);
  const [activeView, setActiveView] = useState<MobileView>("notes");
  const [activeNotebookId, setActiveNotebookId] = useState<string>(ALL_NOTES_ID);
  const [initialStartupNotebookState, setInitialStartupNotebookState] = useState<Awaited<ReturnType<typeof readMobileStartupNotebookState>> | null>(null);
  const [startupNotebookPreference, setStartupNotebookPreference] = useState<StartupNotebookPreference | null>(null);
  const [startupNotebookPending, setStartupNotebookPending] = useState(true);
  const [startupNotebookSaving, setStartupNotebookSaving] = useState(false);
  const [startupNotebookSaveFailed, setStartupNotebookSaveFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void readMobileStartupNotebookState(dataScope).then((state) => {
      if (!active) return;
      setInitialStartupNotebookState(state);
      setStartupNotebookPreference(state.preference);
    });
    return () => { active = false; };
  }, [dataScope]);

  const updateStartupNotebookPreference = async (preference: StartupNotebookPreference) => {
    setStartupNotebookSaving(true);
    try {
      await writeMobileStartupNotebookPreference(dataScope, preference);
      setStartupNotebookPreference(preference);
      setStartupNotebookSaveFailed(false);
    } catch {
      setStartupNotebookSaveFailed(true);
    } finally {
      setStartupNotebookSaving(false);
    }
  };

  const autoSelectedDemoNotebookRef = useRef(false);
  const [memoView, setMemoView] = useState<MemoView>("notebook");
  const [memoFilterMode, setMemoFilterMode] = useState<MemoFilterMode>("all");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [memoSortMode, setMemoSortMode] = useState<MemoSortMode>("updated-desc");
  const [memoListDensity, setMemoListDensity] = useState<MobileMemoListDensity>("preview");
  const [imageCompressionEnabled, setImageCompressionEnabled] = useState(true);
  // Null until the stored value loads, so lists never flash the wrong notebook scope.
  const [showDescendantNotes, setShowDescendantNotes] = useState<boolean | null>(null);
  const [showDescendantNotesSaveFailed, setShowDescendantNotesSaveFailed] = useState(false);
  const [tapBodyToEditEnabled, setTapBodyToEditEnabled] = useState(false);
  const [selectedMemoId, setSelectedMemoId] = useState<string | null>(null);
  const [imageShareFromList, setImageShareFromList] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [finishCreateForIncomingShare, setFinishCreateForIncomingShare] = useState(false);
  const [createSeed, setCreateSeed] = useState<MobileCreateMemoSeed | null>(null);
  const [createChoiceOpen, setCreateChoiceOpen] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [incomingClipDraft, setIncomingClipDraft] = useState<MobileWebClipDraft | null>(null);
  const [incomingClipCaptureUrl, setIncomingClipCaptureUrl] = useState<string | null>(null);
  const [incomingShareImages, setIncomingShareImages] = useState<MobileSharedImage[]>([]);
  const [shareImportKind, setShareImportKind] = useState<"article" | "wechat" | null>(null);
  const [notesActionsOpen, setNotesActionsOpen] = useState(false);
  const notebookDrawer = useNotebookDrawerAnimation();
  const [tagFilterPickerOpen, setTagFilterPickerOpen] = useState(false);
  const [richEditingSession, setRichEditingSession] = useState<RichEditingSession | null>(null);
  const [revisionMemo, setRevisionMemo] = useState<MemoDetail | null>(null);
  const {
    clearSelection,
    enterSelectionMode,
    remapSelectedMemoId,
    restoreSelection,
    selectedMemoIds,
    selectionMode,
    selectionMoreOpen,
    selectionMoveOpen,
    selectSingleMemo,
    setSelectionMoreOpen,
    setSelectionMoveOpen,
    toggleSelectedMemo,
    toggleVisibleSelection,
  } = useMobileWorkspaceSelection();
  const memoDraftPrefetchRef = useRef(new Map<string, Promise<MobileMemoDraft | null>>());
  const memoDraftValueRef = useRef(new Map<string, MobileMemoDraft | null>());
  const processedShareUrlRef = useRef<string | null>(null);
  const incomingShareTaskRef = useRef<object | null>(null);
  useEffect(() => () => {
    incomingShareTaskRef.current = null;
  }, []);
  const onIncomingShareHandledRef = useRef(onIncomingShareHandled);
  onIncomingShareHandledRef.current = onIncomingShareHandled;
  const debouncedSearchText = useDebouncedValue(searchText.trim(), 250);
  const incomingShareUrl = useMemo(() => getSharedWebUrl(incomingSharePayloads), [incomingSharePayloads]);
  const sharedWeChatArchive = useMemo(() => getSharedWeChatArchive(incomingSharePayloads), [incomingSharePayloads]);
  const sharedImages = useMemo(() => getSharedImages(incomingSharePayloads), [incomingSharePayloads]);
  const handleMemoIdRemapped = useCallback((temporaryId: string, memo: MemoDetail) => {
    setSelectedMemoId((current) => current === temporaryId ? memo.id : current);
    remapSelectedMemoId(temporaryId, memo.id);
  }, [remapSelectedMemoId]);
  const {
    refreshSyncQueueItems,
    runForcedSync,
    syncQueueItems,
  } = useMobileAutomaticSync({
    client,
    dataScope,
    onMemoIdRemapped: handleMemoIdRemapped,
    syncQueueScope,
  });
  const {
    isInitialNotebookRefreshPending,
    initialSyncError: initialMirrorSyncError,
    initialSyncProgress: initialMirrorSyncProgress,
    isInitialStatusPending: isInitialMirrorStatusPending,
    retryInitialSync,
  } = useMobileLocalMirrorSync({ client, dataScope });

  const notebooksQuery = useQuery({
    queryKey: ["mobile", "notebooks"],
    queryFn: async () => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      return listLocalNotebooks(dataScope);
    },
    enabled: Boolean(client),
  });

  const notebooks = notebooksQuery.data?.notebooks ?? [];
  useEffect(() => {
    if (!startupNotebookPending || !initialStartupNotebookState) return;
    if (activeNotebookId !== ALL_NOTES_ID || selectedTag || memoView !== "notebook") {
      setStartupNotebookPending(false);
      return;
    }
    const target = getStartupNotebookTarget(initialStartupNotebookState.preference, initialStartupNotebookState.recent);
    const catalog = notebooksQuery.isSuccess && !notebooksQuery.isFetching ? notebooks : undefined;
    const resolved = resolveStartupNotebook(target, catalog);
    // A target missing from the cached list may arrive with startup sync.
    if ((resolved === undefined || (target && resolved === null && isInitialNotebookRefreshPending)) && !notebooksQuery.isError) return;
    setActiveNotebookId(resolved ?? ALL_NOTES_ID);
    setStartupNotebookPending(false);
  }, [activeNotebookId, initialStartupNotebookState, isInitialNotebookRefreshPending,
    memoView, notebooks, notebooksQuery.isError, notebooksQuery.isFetching, notebooksQuery.isSuccess,
    selectedTag, startupNotebookPending]);

  useEffect(() => {
    if (initialStartupNotebookState?.preference.mode !== "all") return;
    const english = isEnglishMobileLocale(localePreference);
    const notebookIdForSlug = (slug: string, fallbackId: string) =>
      notebooks.find((notebook) => notebook.slug === slug)?.id ?? fallbackId;
    const preferredNotebookId = notebookIdForSlug(
      english ? "feature-demos" : "demo-features",
      english ? "nb_demo_features_en" : "nb_demo_features",
    );
    const alternateNotebookId = notebookIdForSlug(
      english ? "demo-features" : "feature-demos",
      english ? "nb_demo_features" : "nb_demo_features_en",
    );

    if (!notebooks.some((notebook) => notebook.id === preferredNotebookId)) {
      return;
    }

    if (!autoSelectedDemoNotebookRef.current && activeNotebookId === ALL_NOTES_ID && !selectedTag) {
      autoSelectedDemoNotebookRef.current = true;
      setActiveNotebookId(preferredNotebookId);
      return;
    }

    if (activeNotebookId === alternateNotebookId) {
      setActiveNotebookId(preferredNotebookId);
    }
  }, [activeNotebookId, initialStartupNotebookState, localePreference, notebooks, selectedTag]);

  const activeNotebook = notebooks.find((notebook) => notebook.id === activeNotebookId) ?? null;
  useEffect(() => {
    if (notebooksQuery.isSuccess && !notebooksQuery.isFetching && activeNotebookId !== ALL_NOTES_ID && !activeNotebook) {
      setActiveNotebookId(ALL_NOTES_ID);
    }
    const recent = getRecentNotebookUpdate(memoView, selectedTag, activeNotebook);
    if (recent !== undefined) void rememberMobileNotebook(dataScope, recent);
  }, [activeNotebook, activeNotebookId, dataScope, memoView, notebooksQuery.isFetching, notebooksQuery.isSuccess, selectedTag]);

  const activeNotebookScopeIds = useMemo(
    () => (activeNotebookId === ALL_NOTES_ID || selectedTag ? [] : getNotebookScopeIds(notebooks, activeNotebookId, showDescendantNotes ?? true)),
    [activeNotebookId, notebooks, selectedTag, showDescendantNotes]
  );

  const memosQueryKey = ["mobile", "memos", memoView, activeNotebookId, memoFilterMode, memoSortMode, activeNotebookScopeIds, selectedTag, "paged-v3"] as const;
  const memosQuery = useInfiniteQuery({
    queryKey: memosQueryKey,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      return listLocalMemos(dataScope, {
        notebookIds: activeNotebookScopeIds,
        filter: memoFilterMode,
        tag: memoView === "notebook" ? selectedTag ?? undefined : undefined,
        limit: 50,
        offset: pageParam,
        sort: memoSortMode,
        trash: memoView === "trash",
      });
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ? Number(lastPage.nextCursor) : undefined,
    enabled: Boolean(client) && showDescendantNotes !== null && !startupNotebookPending,
    placeholderData: (previousData, previousQuery) =>
      previousQuery && memoQueriesShareScope("memos", previousQuery.queryKey, memosQueryKey) ? previousData : undefined,
  });

  const searchQueryKey = ["mobile", "search", memoView, debouncedSearchText, activeNotebookId, memoFilterMode, memoSortMode, activeNotebookScopeIds, selectedTag, "paged-v5"] as const;
  const searchQuery = useInfiniteQuery({
    queryKey: searchQueryKey,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      return listLocalMemos(dataScope, {
        q: debouncedSearchText,
        notebookIds: activeNotebookScopeIds,
        filter: memoFilterMode,
        tag: memoView === "notebook" ? selectedTag ?? undefined : undefined,
        limit: 50,
        offset: pageParam,
        sort: memoSortMode,
        trash: memoView === "trash",
      });
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ? Number(lastPage.nextCursor) : undefined,
    enabled: Boolean(client && debouncedSearchText.length > 0) && showDescendantNotes !== null,
    placeholderData: (previousData, previousQuery) =>
      previousQuery && memoQueriesShareScope("search", previousQuery.queryKey, searchQueryKey) ? previousData : undefined,
  });

  const memoDetailQuery = useQuery({
    queryKey: ["mobile", "memo", memoView, selectedMemoId],
    queryFn: async () => {
      if (!client || !selectedMemoId) {
        throw new Error("Memo is not selected");
      }

      const local = await getLocalMemo(dataScope, selectedMemoId);
      if (local) {
        return { memo: local };
      }
      const response = await client.getMemo(selectedMemoId, { includeDeleted: memoView === "trash" });
      await upsertLocalMemo(dataScope, response.memo);
      return response;
    },
    enabled: Boolean(client && selectedMemoId),
  });

  useEffect(() => {
    markStartup("workspace-first-commit");
    const task = InteractionManager.runAfterInteractions(() => markStartup("workspace-interactive"));
    return () => task.cancel();
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (selectedMemoId) {
        setSelectedMemoId(null);
        return true;
      }
      if (notebookDrawer.handleHardwareBack()) {
        return true;
      }
      if (selectionMode) {
        clearSelection();
        return true;
      }
      if (searchText.trim()) {
        setSearchText("");
        return true;
      }
      if (activeView !== "notes") {
        setActiveView("notes");
        if (memoView === "trash") {
          setMemoView("notebook");
          setActiveNotebookId(ALL_NOTES_ID);
        }
        return true;
      }
      if (selectedTag) {
        setSelectedTag(null);
        setMemoFilterMode("all");
        return true;
      }
      if (memoView === "trash") {
        setMemoView("notebook");
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [activeView, clearSelection, memoView, notebookDrawer.handleHardwareBack, searchText, selectedMemoId, selectedTag, selectionMode]);

  useEffect(() => {
    if (notebooksQuery.data && memosQuery.data) {
      markStartup("workspace-data-ready");
    }
  }, [memosQuery.data, notebooksQuery.data]);

  const refresh = async () => {
    // Pull-to-refresh must push the outbox first; previously it only pulled
    // the server mirror, so pending local edits stayed stuck on "待同步".
    if (client) {
      await runForcedSync();
      await syncMobileLocalMirror(client, dataScope);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "search"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "memo"] }),
      refreshSyncQueueItems(),
    ]);
  };

  const handleMemoPress = (memoId: string) => {
    if (selectionMode) {
      toggleSelectedMemo(memoId);
      return;
    }

    setImageShareFromList(false);
    setSelectedMemoId(memoId);
  };

  const showAllNotes = () => {
    setStartupNotebookPending(false);
    autoSelectedDemoNotebookRef.current = true;
    if (memoView === "notebook" && !selectedTag) void rememberMobileNotebook(dataScope, null);
    setActiveView("notes");
    setMemoView("notebook");
    setActiveNotebookId(ALL_NOTES_ID);
    setSelectedTag(null);
    setSearchText("");
    clearSelection();
  };

  const clearTagFilter = () => {
    setSelectedTag(null);
    setMemoFilterMode("all");
    clearSelection();
  };

  const handleMemoFilterModeChange = (nextFilterMode: MemoFilterMode) => {
    if (nextFilterMode !== "all") {
      setSelectedTag(null);
    }
    setMemoFilterMode(nextFilterMode);
  };

  const showTrash = () => {
    setMemoView("trash");
    setActiveNotebookId(ALL_NOTES_ID);
    setSelectedTag(null);
    setSearchText("");
    clearSelection();
  };

  const openSettings = () => {
    setSearchText("");
    setActiveView("settings");
  };

  const closeSettings = () => {
    setActiveView("notes");
    if (memoView === "trash") {
      setMemoView("notebook");
      setActiveNotebookId(ALL_NOTES_ID);
    }
  };

  const closeDetail = () => {
    setSelectedMemoId(null);
    setImageShareFromList(false);
  };

  const closeRichEditor = () => {
    const memoId = richEditingSession?.memo.id ?? null;
    setRichEditingSession(null);
    setSelectedMemoId(null);
    if (memoId) {
      memoDraftPrefetchRef.current.delete(memoId);
      void loadMemoDraft(memoId);
    }
  };

  const loadMemoDraft = useCallback((memoId: string) => {
    const cached = memoDraftPrefetchRef.current.get(memoId);
    if (cached) {
      return cached;
    }
    const pending = readMobileMemoDraft(memoId).then((draft) => {
      memoDraftValueRef.current.set(memoId, draft);
      return draft;
    });
    memoDraftPrefetchRef.current.set(memoId, pending);
    return pending;
  }, []);

  const openRichEditor = useCallback((
    memo: MemoDetail,
    initialFocus: "body" | "title" = "body",
    initialBodyTargetJson: string | null = null,
  ) => {
    if (hasDiagramDocumentMarker(memo.contentMarkdown)) {
      Alert.alert(
        getMobileCatalog(resolvedLocale).mobile.workspace.diagramReadOnly,
        getMobileCatalog(resolvedLocale).mobile.workspace.diagramReadOnlyHint
      );
      return;
    }
    // Keep the detail DomWebView mounted and switch it in place. Remounting the
    // editor costs ~1s, and waiting on a network refresh made tap-to-edit feel like 2-3s.
    beginEditorStartup();
    const open = (draft: MobileMemoDraft | null) => {
      memoDraftPrefetchRef.current.delete(memo.id);
      setRichEditingSession({ draft, initialFocus, initialBodyTargetJson, memo });
    };
    if (memoDraftValueRef.current.has(memo.id)) {
      open(memoDraftValueRef.current.get(memo.id) ?? null);
      return;
    }
    void loadMemoDraft(memo.id).then(open);
  }, [loadMemoDraft, resolvedLocale]);

  const memos = useMemo(() => memosQuery.data?.pages.flatMap((page) => page.memos) ?? [], [memosQuery.data]);
  const searchResults = useMemo(() => searchQuery.data?.pages.flatMap((page) => page.memos) ?? [], [searchQuery.data]);
  const searchActive = searchText.trim().length > 0;
  const visibleMemos = searchActive ? searchResults : memos;
  const selectedMemo = memoDetailQuery.data?.memo ?? null;
  const selectedMemoSyncItem = selectedMemo
    ? syncQueueItems.find((item) => item.memoId === selectedMemo.id) ?? null
    : null;
  const selectedMemoSyncStatus = selectedMemoSyncItem?.status ?? null;
  const selectedMemoSyncError = toMobileSyncErrorSourceText(selectedMemoSyncItem?.lastError ?? null);
  const isRefreshing = notebooksQuery.isFetching || memosQuery.isFetching || searchQuery.isFetching || memoDetailQuery.isFetching;
  const selectedMemoIdList = Array.from(selectedMemoIds);
  const selectedMemos = visibleMemos.filter((memo) => selectedMemoIds.has(memo.id));
  const canToggleVisibleSelection = visibleMemos.length > 0;
  const allVisibleMemosSelected = canToggleVisibleSelection && visibleMemos.every((memo) => selectedMemoIds.has(memo.id));
  const nextSelectionPinValue = selectedMemos.some((memo) => !memo.isPinned);
  const defaultMemoNotebookId = notebooks.find(
    (notebook) => notebook.id === "nb_inbox" || notebook.slug === "inbox" || notebook.name === "等待分类"
  )?.id ?? "";
  const createMemoNotebookId =
    activeNotebookId !== ALL_NOTES_ID && notebooks.some((notebook) => notebook.id === activeNotebookId)
      ? activeNotebookId
      : defaultMemoNotebookId;
  const canCreateMemo = memoView !== "trash" && Boolean(createMemoNotebookId);
  const openCreateMemo = useCallback((seed: MobileCreateMemoSeed | null = null) => {
    beginEditorStartup();
    // Drop detail / selection so no other DomWebView stays mounted under the editor.
    // Multiple WebViews make Android IME attach to the wrong (often read-only) view.
    setSelectedMemoId(null);
    clearSelection();
    setIncomingClipDraft(null);
    setIncomingShareImages([]);
    setCreateSeed(seed);
    setCreateOpen(true);
  }, [clearSelection]);

  const openCreateFromTemplate = useCallback(() => {
    if (!canCreateMemo) {
      return;
    }
    setSelectedMemoId(null);
    setTemplatePickerOpen(true);
  }, [canCreateMemo]);

  const openIncomingClipDraft = useCallback((draft: MobileWebClipDraft) => {
    beginEditorStartup();
    setSelectedMemoId(null);
    setCreateSeed(null);
    setIncomingClipDraft(draft);
    setActiveView("notes");
    setMemoView("notebook");
    setCreateOpen(true);
  }, []);

  const finishIncomingShare = useCallback(() => {
    setIncomingClipCaptureUrl(null);
    setShareImportKind(null);
    onIncomingShareHandledRef.current?.();
  }, []);

  const handleRenderedClipCaptured = useCallback((page: MobileRenderedWebPage) => {
    if (!incomingClipCaptureUrl) return;
    openIncomingClipDraft(
      buildMobileWebClipDraftFromRenderedPage(incomingClipCaptureUrl, page, { locale: resolvedLocale }),
    );
    finishIncomingShare();
  }, [finishIncomingShare, incomingClipCaptureUrl, openIncomingClipDraft, resolvedLocale]);

  const handleRenderedClipFailed = useCallback((message: string) => {
    const sourceUrl = incomingClipCaptureUrl;
    if (!sourceUrl) return;
    setIncomingClipCaptureUrl(null);
    void buildMobileWebClipDraft(sourceUrl, { locale: resolvedLocale })
      .then((draft) => {
        openIncomingClipDraft(draft);
        Alert.alert(
          "正文剪藏失败",
          `${translate(message)} ${translate("已保留文章链接，你可以稍后重新分享重试。")}`,
        );
      })
      .finally(finishIncomingShare);
  }, [finishIncomingShare, incomingClipCaptureUrl, openIncomingClipDraft, resolvedLocale, translate]);

  useEffect(() => {
    if (incomingShareIsResolving || shareImportKind) {
      return;
    }

    const archiveErrorCode = incomingShareError && getWeChatArchiveErrorCode(incomingShareError);
    if (archiveErrorCode === "ERR_WECHAT_ARCHIVE_STORAGE" || archiveErrorCode === "ERR_WECHAT_ARCHIVE_COUNT") {
      if (processedShareUrlRef.current !== archiveErrorCode) {
        processedShareUrlRef.current = archiveErrorCode;
        Alert.alert("无法导入微信聊天记录", archiveErrorCode === "ERR_WECHAT_ARCHIVE_STORAGE"
          ? WECHAT_ARCHIVE_STORAGE_HINT
          : "请每次分享一份微信聊天记录压缩包。");
        onIncomingShareHandledRef.current?.();
      }
      return;
    }

    if (incomingShareError && incomingSharePayloads.length === 0) {
      if (processedShareUrlRef.current !== "invalid-share-resolution") {
        processedShareUrlRef.current = "invalid-share-resolution";
        Alert.alert(translate("无法读取分享内容"), translate("请重新分享后再试。"));
        onIncomingShareHandledRef.current?.();
      }
      return;
    }

    if (incomingShareError && sharedImages.some((image) => !image.uri.startsWith("file:"))) {
      if (processedShareUrlRef.current !== "invalid-binary-share") {
        processedShareUrlRef.current = "invalid-binary-share";
        Alert.alert(translate("无法读取分享图片"), translate("请重新分享后再试。"));
        onIncomingShareHandledRef.current?.();
      }
      return;
    }

    // A second external share must not replace props on the mounted create
    // editor: its document and upload target belong to the previous note.
    // Keep the new payload pending until that editor has saved and unmounted.
    const pendingShareKey = sharedWeChatArchive?.uri ?? (sharedImages.length > 0
      ? `images:${sharedImages.map((image) => image.uri).join("|")}`
      : incomingShareUrl);
    if (createOpen && pendingShareKey && processedShareUrlRef.current !== pendingShareKey && notebooks.length > 0) {
      setFinishCreateForIncomingShare(true);
      return;
    }

    if (sharedWeChatArchive) {
      const { uri, filename } = sharedWeChatArchive;
      if (processedShareUrlRef.current === uri || !client || !notebooksQuery.isSuccess) return;
      processedShareUrlRef.current = uri;
      // Own this staged file now. Clearing the native slot before any awaits
      // lets another incoming share wait without being cleared by this import.
      onIncomingShareHandledRef.current?.();
      const notebookId = createMemoNotebookId || notebooks[0]?.id;
      if (!notebookId) {
        removeStagedWeChatFile(new File(uri));
        Alert.alert("无法导入微信聊天记录", "请先在 EdgeEver 中创建一个笔记本。");
        return;
      }

      const task = {};
      incomingShareTaskRef.current = task;
      const isActive = () => incomingShareTaskRef.current === task;
      setShareImportKind("wechat");
      void (async () => {
        let cacheUri: string | undefined;
        try {
          const archive = await extractWeChatArchive(uri);
          cacheUri = archive.cacheUri;
          if (!isActive()) return;

          const memo = await saveMobileWeChatChat({
            client,
            notebookId,
            filename,
            transcript: archive.transcript,
            media: archive.media,
            upload: async (memoId, asset) => (await uploadMobileResource(client, memoId, asset)).resource.url,
          });

          await upsertLocalMemo(dataScope, memo).catch(() => undefined);
          if (!isActive()) return;

          queryClient.setQueryData(["mobile", "memo", "notebook", memo.id], { memo });
          void queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] });
          void queryClient.invalidateQueries({ queryKey: ["mobile", "search"] });

          if (richEditingSession) {
            Alert.alert("微信聊天记录已保存");
          } else {
            setActiveView("notes");
            setActiveNotebookId(notebookId);
            setMemoView("notebook");
            setImageShareFromList(false);
            setSelectedMemoId(memo.id);
          }
        } catch (error) {
          if (isActive()) {
            Alert.alert("无法导入微信聊天记录",
              error instanceof WeChatImportCleanupError
                ? "导入中断，可能留下了一条未完成的笔记。"
                : cacheUri
                  ? "请检查网络连接，然后从微信重新分享。"
                  : getWeChatArchiveExtractionHint(error));
          }
        } finally {
          if (cacheUri) removeStagedWeChatFile(new Directory(cacheUri));
          removeStagedWeChatFile(new File(uri));
          if (isActive()) {
            incomingShareTaskRef.current = null;
            setShareImportKind(null);
          }
        }
      })();
      return;
    }

    if (sharedImages.length > 0) {
      const shareKey = `images:${sharedImages.map((image) => image.uri).join("|")}`;
      if (processedShareUrlRef.current === shareKey) {
        return;
      }
      if (notebooks.length === 0) {
        if (notebooksQuery.isSuccess) {
          processedShareUrlRef.current = shareKey;
          Alert.alert("无法保存图片", "请先在 EdgeEver 中创建一个笔记本。");
          onIncomingShareHandledRef.current?.();
        }
        return;
      }

      processedShareUrlRef.current = shareKey;
      beginEditorStartup();
      setSelectedMemoId(null);
      setIncomingClipDraft(null);
      setIncomingShareImages(sharedImages);
      setCreateSeed({
        contentMarkdown: "",
        tagsText: "",
        title: translate(sharedImages.length === 1 ? "分享的图片" : `分享的图片（${sharedImages.length} 张）`),
      });
      setActiveView("notes");
      setMemoView("notebook");
      setCreateOpen(true);
      onIncomingShareHandledRef.current?.();
      return;
    }

    const sourceUrl = incomingShareUrl;
    if (!sourceUrl) {
      if (incomingSharePayloads.length > 0 && processedShareUrlRef.current !== "invalid-share") {
        processedShareUrlRef.current = "invalid-share";
        Alert.alert(
          "无法读取分享内容",
          incomingShareError?.message || "分享内容里没有可识别的网页链接或图片。",
        );
        onIncomingShareHandledRef.current?.();
        return;
      }
      processedShareUrlRef.current = null;
      return;
    }
    if (processedShareUrlRef.current === sourceUrl) {
      return;
    }
    if (notebooks.length === 0) {
      if (notebooksQuery.isSuccess) {
        processedShareUrlRef.current = sourceUrl;
        Alert.alert("无法保存剪藏", "请先在 EdgeEver 中创建一个笔记本。");
        onIncomingShareHandledRef.current?.();
      }
      return;
    }

    // Payload resolution and notebook refreshes rerun this effect. They must not
    // cancel an accepted clip or skip its cleanup just because its URL is unchanged.
    const task = {};
    incomingShareTaskRef.current = task;
    const isActive = () => incomingShareTaskRef.current === task;
    processedShareUrlRef.current = sourceUrl;
    setShareImportKind("article");
    if (isWeChatArticleUrl(sourceUrl)) {
      setIncomingClipCaptureUrl(sourceUrl);
      return;
    }
    void buildMobileWebClipDraft(sourceUrl, { locale: resolvedLocale })
      .then((draft) => {
        if (!isActive()) {
          return;
        }
        openIncomingClipDraft(draft);
      })
      .catch(() => {
        if (isActive()) {
          Alert.alert("剪藏失败", "无法读取分享的网页，请稍后重试。");
        }
      })
      .finally(() => {
        if (isActive()) {
          incomingShareTaskRef.current = null;
          setShareImportKind(null);
          onIncomingShareHandledRef.current?.();
        }
      });
  }, [
    client,
    createMemoNotebookId,
    createOpen,
    dataScope,
    incomingShareError,
    incomingShareIsResolving,
    incomingSharePayloads.length,
    incomingShareUrl,
    notebooks,
    notebooksQuery.isSuccess,
    openIncomingClipDraft,
    queryClient,
    resolvedLocale,
    richEditingSession,
    shareImportKind,
    sharedImages,
    sharedWeChatArchive,
    translate,
  ]);

  useEffect(() => {
    if (selectedMemo && !selectedMemo.isDeleted) {
      void loadMemoDraft(selectedMemo.id);
    }
  }, [loadMemoDraft, selectedMemo]);

  useEffect(() => {
    clearSelection();
  }, [activeNotebookId, clearSelection, memoFilterMode, memoSortMode, memoView, selectedTag]);

  useEffect(() => {
    let mounted = true;

    refreshSyncQueueItems().then((items) => {
      if (!mounted) {
        return;
      }

      for (const item of items) {
        const cachedMemo = findCachedMemoDetail(queryClient, item.memoId);
        if (cachedMemo) {
          const optimisticMemo = createOptimisticMemo(cachedMemo, item.payload);
          applyOptimisticMemoToCache(queryClient, cachedMemo, { ...optimisticMemo, updatedAt: item.updatedAt });
        }
      }
    });

    return () => {
      mounted = false;
    };
  }, [queryClient, refreshSyncQueueItems]);

  useEffect(() => {
    let mounted = true;

    readMobileImageCompressionEnabled().then((enabled) => {
      if (mounted) {
        setImageCompressionEnabled(enabled);
      }
    });
    readMobileShowDescendantNotes().then((enabled) => {
      if (mounted) {
        setShowDescendantNotes(enabled);
      }
    });
    readMobileTapBodyToEdit().then((enabled) => {
      if (mounted) {
        setTapBodyToEditEnabled(enabled);
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;

    readMobileMemoListDensity().then((density) => {
      if (mounted) {
        setMemoListDensity(density);
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  const handleMemoListDensityChange = (density: MobileMemoListDensity) => {
    setMemoListDensity(density);
    void writeMobileMemoListDensity(density);
  };

  const handleLocalePreferenceChange = (locale: MobileLocaleMode) => {
    setLocalePreference(locale);
  };

  const handleImageCompressionChange = (enabled: boolean) => {
    setImageCompressionEnabled(enabled);
    void writeMobileImageCompressionEnabled(enabled);
  };

  const handleShowDescendantNotesChange = async (enabled: boolean) => {
    const result = await saveMobileShowDescendantNotes(enabled);
    setShowDescendantNotes(result.value);
    setShowDescendantNotesSaveFailed(!result.saved);
  };

  const handleTapBodyToEditChange = (enabled: boolean) => {
    setTapBodyToEditEnabled(enabled);
    void writeMobileTapBodyToEdit(enabled).catch(() => undefined);
  };

  const optimisticallyRemoveMemoIds = async (memoIds: string[]): Promise<MobileMemoListCacheSnapshot> => {
    const queryKeys: QueryKey[] = [
      ["mobile", "memos"],
      ["mobile", "search"],
    ];
    await Promise.all(queryKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
    const snapshot = queryKeys.flatMap((queryKey) =>
      queryClient.getQueriesData<InfiniteData<ListMemosResponse>>({ queryKey })
    );
    const memoIdSet = new Set(memoIds);
    for (const queryKey of queryKeys) {
      queryClient.setQueriesData<InfiniteData<ListMemosResponse>>({ queryKey }, (current) =>
        removeMobileMemosFromListCache(current, memoIdSet)
      );
    }
    return snapshot;
  };

  const restoreMemoListCache = (snapshot: MobileMemoListCacheSnapshot | undefined) => {
    for (const [queryKey, data] of snapshot ?? []) {
      queryClient.setQueryData(queryKey, data);
    }
  };

  const invalidateWorkspace = async () => {
    if (client) {
      await syncMobileLocalMirror(client, dataScope);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "search"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "memo"] }),
    ]);
  };

  const updateMemoMutation = useMutation({
    mutationFn: async ({ memo, payload }: { memo: MemoDetail; payload: MobileMemoUpdatePayload }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      const editSessionResponse = payload.contentMarkdown !== undefined
        ? await client.createMemoEditSession(memo.id)
        : null;
      const response = await client.updateMemo(memo.id, {
        expectedRevision: memo.revision,
        ...(editSessionResponse
          ? {
              expectedContentHash: memo.contentHash,
              editSessionId: editSessionResponse.editSession.id,
            }
          : {}),
        ...payload,
      });

      return response.memo;
    },
    onSuccess: async (memo) => {
      await invalidateWorkspace();
      queryClient.setQueryData(["mobile", "memo", memoView, memo.id], { memo });
    },
  });

  const localUpdateMemoMutation = useMutation({
    mutationFn: async ({ localOnly = false, memo, payload }: { localOnly?: boolean; memo: MemoDetail; payload: MobileMemoUpdatePayload }) => {
      const syncBaseMemo = await resolveLocalMemo(dataScope, memo.id) ?? memo;
      const optimisticMemo = createOptimisticMemo(syncBaseMemo, payload);
      const queuePayload = {
        memoId: syncBaseMemo.id,
        expectedRevision: syncBaseMemo.revision,
        expectedContentHash: syncBaseMemo.contentHash,
        title: optimisticMemo.title?.trim() || DEFAULT_MEMO_TITLE,
        contentMarkdown: optimisticMemo.contentMarkdown,
        notebookId: optimisticMemo.notebookId,
        tags: optimisticMemo.tags,
      };

      // Online-first in the foreground so common edits never sit in "待同步".
      // Background flushes pass `localOnly: true` to persist durably to SQLite
      // and the outbox first without risking process termination mid-HTTP.
      if (!localOnly && client && !syncBaseMemo.id.startsWith("local:")) {
        try {
          const editSessionResponse = payload.contentMarkdown !== undefined
            ? await client.createMemoEditSession(syncBaseMemo.id)
            : null;

          if (
            editSessionResponse
            && (
              editSessionResponse.editSession.baseRevision !== syncBaseMemo.revision
              || editSessionResponse.editSession.baseContentHash !== syncBaseMemo.contentHash
            )
          ) {
            throw new ApiRequestError("Note changed before the offline draft could sync.", 409, "revision_conflict");
          }

          const response = await client.updateMemo(syncBaseMemo.id, {
            expectedRevision: syncBaseMemo.revision,
            ...(editSessionResponse
              ? {
                  expectedContentHash: syncBaseMemo.contentHash,
                  editSessionId: editSessionResponse.editSession.id,
                }
              : {}),
            ...payload,
          });

          await clearMobileMemoUpdateQueueItem(syncQueueScope, syncBaseMemo.id);
          await refreshSyncQueueItems();
          return response.memo;
        } catch (error) {
          const message = getMobileSyncErrorMessage(error);

          if (isMobileSyncConflictError(error)) {
            await upsertLocalMemo(dataScope, optimisticMemo);
            await queueMobileMemoUpdate(syncQueueScope, queuePayload);
            await markMobileMemoUpdateConflict(syncQueueScope, syncBaseMemo.id, message);
            await refreshSyncQueueItems();
            return optimisticMemo;
          }

          await upsertLocalMemo(dataScope, optimisticMemo);
          await queueMobileMemoUpdate(syncQueueScope, queuePayload);
          if (!shouldQueueMobileMemoSaveError(error)) {
            await markMobileMemoUpdateError(syncQueueScope, syncBaseMemo.id, message);
          }
          await refreshSyncQueueItems();
          // Durable local save succeeded; outbox will retry. Do not fail the editor.
          return optimisticMemo;
        }
      }

      await upsertLocalMemo(dataScope, optimisticMemo);
      await queueMobileMemoUpdate(syncQueueScope, queuePayload);
      await refreshSyncQueueItems();
      return optimisticMemo;
    },
    onSuccess: async (memo, variables) => {
      await upsertLocalMemo(dataScope, memo);
      applyOptimisticMemoToCache(queryClient, variables.memo, memo);
      void runForcedSync();
    },
  });

  const applyAiDraftToMemo = async (memo: MemoDetail, draft: string, mode: "append" | "replace") => {
    const normalizedDraft = draft.trim();
    const contentMarkdown = mode === "append"
      ? [memo.contentMarkdown.trimEnd(), normalizedDraft].filter(Boolean).join("\n\n")
      : normalizedDraft;
    await localUpdateMemoMutation.mutateAsync({
      memo,
      payload: {
        contentMarkdown,
        contentJson: markdownToDoc(contentMarkdown),
      },
    });
  };

  const deleteMemoMutation = useMutation({
    onMutate: async ({ memo }) => {
      const cacheSnapshot = await optimisticallyRemoveMemoIds([memo.id]);
      const reopenMemoId = selectedMemoId === memo.id ? memo.id : null;
      setSelectedMemoId(null);
      return { cacheSnapshot, reopenMemoId };
    },
    mutationFn: async ({ memo, permanent }: { memo: MemoDetail; permanent: boolean }) => {
      await deleteMobileMemos({
        client,
        dataScope,
        syncQueueScope,
        memoIds: [memo.id],
        permanent,
      });
      await refreshSyncQueueItems();
      return { memo, permanent };
    },
    onSuccess: async () => {
      await invalidateWorkspace();
      setRichEditingSession(null);
      setSelectedMemoId(null);
    },
    onError: (error, _variables, context) => {
      restoreMemoListCache(context?.cacheSnapshot);
      if (context?.reopenMemoId) {
        setSelectedMemoId(context.reopenMemoId);
      }
      Alert.alert("删除失败", error instanceof Error ? error.message : "请检查网络后重试");
    },
  });

  const restoreMemoMutation = useMutation({
    mutationFn: async (memo: MemoDetail) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      const response = await client.restoreMemo(memo.id);
      return response.memo;
    },
    onSuccess: async (memo) => {
      await invalidateWorkspace();
      setMemoView("notebook");
      setSelectedMemoId(memo.id);
    },
  });

  const shareMemoMutation = useMutation({
    mutationFn: async (memo: Pick<MemoSummary, "id" | "title">) => {
      if (!client || !session) {
        throw new Error("Client is not ready");
      }

      const response = await client.createMemoShare(memo.id);
      const shareUrl = `${session.baseUrl.replace(/\/+$/, "")}/share/${encodeURIComponent(response.share.token)}`;
      const shareTitle = localizeUntitledMemoTitle(memo.title, resolvedLocale);
      await NativeShare.share({
        message: `${shareTitle}\n${shareUrl}`,
        title: shareTitle,
        url: shareUrl,
      });
    },
    onError: () => {
      Alert.alert("分享失败", "无法创建分享链接，请检查网络后重试。");
    },
  });

  const moveMemosMutation = useMutation({
    mutationFn: async ({ memoIds, notebookId }: { memoIds: string[]; notebookId: string }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      return client.moveMemos({ memoIds, notebookId });
    },
    onSuccess: async () => {
      await invalidateWorkspace();
      clearSelection();
    },
  });

  const pinMemosMutation = useMutation({
    mutationFn: async ({ memoIds, isPinned }: { memoIds: string[]; isPinned: boolean }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      await Promise.all(memoIds.map((memoId) => client.updateMemo(memoId, { isPinned })));
      return { ok: true };
    },
    onSuccess: async () => {
      await invalidateWorkspace();
      clearSelection();
    },
  });

  const deleteMemosMutation = useMutation({
    onMutate: async ({ memoIds }) => {
      const cacheSnapshot = await optimisticallyRemoveMemoIds(memoIds);
      const previousSelectionMode = selectionMode;
      const previousSelectedMemoIds = new Set(selectedMemoIds);
      clearSelection();
      return { cacheSnapshot, previousSelectionMode, previousSelectedMemoIds };
    },
    mutationFn: async ({ memoIds, permanent }: { memoIds: string[]; permanent: boolean }) => {
      const result = await deleteMobileMemos({
        client,
        dataScope,
        syncQueueScope,
        memoIds,
        permanent,
      });
      await refreshSyncQueueItems();
      return result;
    },
    onSuccess: async () => {
      await invalidateWorkspace();
      clearSelection();
    },
    onError: (error, _variables, context) => {
      restoreMemoListCache(context?.cacheSnapshot);
      restoreSelection(
        context?.previousSelectionMode ?? false,
        context?.previousSelectedMemoIds ?? new Set(),
      );
      Alert.alert("删除失败", error instanceof Error ? error.message : "请检查网络后重试");
    },
  });

  const handleDeleteMemo = (memo: MemoDetail) => {
    const permanent = memoView === "trash" || memo.isDeleted;
    if (!permanent) {
      deleteMemoMutation.mutate({ memo, permanent: false });
      return;
    }
    Alert.alert("永久删除笔记", "这个操作不可恢复。", [
      { text: "取消", style: "cancel" },
      {
        text: "永久删除",
        style: "destructive",
        onPress: () => deleteMemoMutation.mutate({ memo, permanent: true }),
      },
    ]);
  };

  const handleRenameResource = async (memo: MemoDetail, target: MobileResourceTarget, filename: string) => {
    if (!client) throw new Error("当前无法连接实例，请稍后重试");
    const { resource } = await client.renameResource(target.resourceId, filename);
    const contentJson = renameMobileResourceInDoc(
      memo.contentJson,
      target,
      resource.filename || filename,
      getMobileCatalog(resolvedLocale).mobile.common.attachmentPrefix
    );
    await localUpdateMemoMutation.mutateAsync({
      memo,
      payload: getMobileResourceUpdatePayload(contentJson),
    });
  };

  const handleDeleteResource = async (memo: MemoDetail, target: MobileResourceTarget) => {
    if (!client) throw new Error("当前无法连接实例，请稍后重试");
    await client.deleteResource(target.resourceId);
    const contentJson = deleteMobileResourceFromDoc(memo.contentJson, target);
    await localUpdateMemoMutation.mutateAsync({
      memo,
      payload: getMobileResourceUpdatePayload(contentJson),
    });
  };

  const handleCopyConflictDraft = useCallback(async (memo: MemoDetail) => {
    try {
      const text = await getMobileConflictDraftClipboardText(syncQueueScope, memo.id);
      if (!text?.trim()) {
        Alert.alert("复制失败", "没有可复制的本地草稿。");
        return;
      }
      await Clipboard.setStringAsync(text);
      Alert.alert("已复制", "本地草稿已复制到剪贴板。");
    } catch (error) {
      Alert.alert("复制失败", error instanceof Error ? error.message : "请重试");
    }
  }, [syncQueueScope]);

  const handleAdoptCloudVersion = useCallback(async (memo: MemoDetail) => {
    if (!client) {
      return;
    }

    try {
      const remoteMemo = await discardMobileMemoConflict(client, syncQueueScope, memo.id);
      await Promise.all([
        clearMobileMemoDraft(memo.id),
        upsertLocalMemo(dataScope, remoteMemo),
      ]);
      queryClient.setQueryData(["mobile", "memo", "notebook", memo.id], { memo: remoteMemo });
      queryClient.setQueryData(["mobile", "memo", "trash", memo.id], { memo: remoteMemo });
      await Promise.all([
        refreshSyncQueueItems(),
        queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
        queryClient.invalidateQueries({ queryKey: ["mobile", "search"] }),
        queryClient.invalidateQueries({ queryKey: ["mobile", "memo", "notebook", memo.id] }),
        queryClient.invalidateQueries({ queryKey: ["mobile", "memo", "trash", memo.id] }),
      ]);
    } catch (error) {
      Alert.alert("采用云端版本失败", error instanceof Error ? error.message : "请检查网络后重试");
    }
  }, [client, dataScope, queryClient, refreshSyncQueueItems, syncQueueScope]);

  const handleMemoSyncConflict = useCallback((memo: MemoDetail) => {
    Alert.alert(
      "同步冲突",
      "云端笔记已在其他标签页、设备，或离线期间被更新，本地草稿无法直接覆盖。可先复制本地草稿，再采用云端版本后继续编辑。",
      [
        { text: "取消", style: "cancel" },
        {
          text: "复制本地草稿",
          onPress: () => {
            void handleCopyConflictDraft(memo);
          },
        },
        { text: "查看历史", onPress: () => setRevisionMemo(memo) },
        {
          text: "采用云端并重新加载",
          style: "destructive",
          onPress: () => {
            void handleAdoptCloudVersion(memo);
          },
        },
      ]
    );
  }, [handleAdoptCloudVersion, handleCopyConflictDraft]);

  const handleDeleteSelection = () => {
    const permanent = memoView === "trash";
    if (!permanent) {
      deleteMemosMutation.mutate({ memoIds: selectedMemoIdList, permanent: false });
      return;
    }
    Alert.alert(`永久删除 ${selectedMemoIdList.length} 条笔记`, "这个操作不可恢复。", [
      { text: "取消", style: "cancel" },
      {
        text: "永久删除",
        style: "destructive",
        onPress: () => deleteMemosMutation.mutate({ memoIds: selectedMemoIdList, permanent: true }),
      },
    ]);
  };

  // Full-tree create — never stack a second DomWebView inside an RN Modal over
  // list/detail WebViews; that breaks Android soft-input attachment.
  // Existing-note edits stay on the detail viewer and switch it in place.
  if (createOpen) {
    return (
      <CreateMemoModal
        baseUrl={session?.baseUrl ?? ""}
        client={client}
        dataScope={dataScope}
        defaultNotebookId={createMemoNotebookId}
        finishForIncomingShare={finishCreateForIncomingShare}
        imageCompressionEnabled={imageCompressionEnabled}
        initialDraft={incomingClipDraft ?? createSeed}
        initialSharedImages={incomingShareImages}
        notebooks={notebooks}
        onCreated={() => {
          setFinishCreateForIncomingShare(false);
          setCreateOpen(false);
          setIncomingClipDraft(null);
          setIncomingShareImages([]);
          setCreateSeed(null);
          setActiveView("notes");
          setMemoView("notebook");
          setSelectedMemoId(null);
        }}
        onDismiss={() => {
          setFinishCreateForIncomingShare(false);
          setCreateOpen(false);
          setIncomingClipDraft(null);
          setIncomingShareImages([]);
          setCreateSeed(null);
        }}
        onQueued={runForcedSync}
        syncQueueScope={syncQueueScope}
        updateMutation={localUpdateMemoMutation}
      />
    );
  }

  return (
    <View style={{ flex: 1 }}>
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safeArea}>

      {activeView === "notes" ? (
        <NotesView
          activeNotebook={activeNotebook}
          showDescendantNotes={showDescendantNotes ?? true}
          initialSyncProgress={initialMirrorSyncProgress}
          isLoading={startupNotebookPending || notebooksQuery.isLoading || (searchActive ? searchQuery.isLoading : memosQuery.isLoading) || (isInitialMirrorStatusPending && visibleMemos.length === 0)}
          isLoadingMore={searchActive ? searchQuery.isFetchingNextPage : memosQuery.isFetchingNextPage}
          isRefreshing={isRefreshing}
          memoFilterMode={memoFilterMode}
          memoListDensity={memoListDensity}
          memoSortMode={memoSortMode}
          memoView={memoView}
          memos={visibleMemos}
          notebooks={notebooks}
          onCreate={() => openCreateMemo()}
          onCreateFromTemplate={canCreateMemo ? openCreateFromTemplate : undefined}
          onClearTag={clearTagFilter}
          onClearSelection={clearSelection}
          onFilterModeChange={handleMemoFilterModeChange}
          onOpenActions={() => setNotesActionsOpen(true)}
          onOpenTagFilter={() => setTagFilterPickerOpen(true)}
          onOpenNotebookPicker={notebookDrawer.openDrawer}
          canSwipeOpenNotebookDrawer={memoView === "notebook" && !selectedTag && !selectionMode && !notebookDrawer.drawerOpen}
          onNotebookDrawerDragStart={notebookDrawer.handleOpenDragStart}
          onNotebookDrawerDragUpdate={notebookDrawer.handleOpenDragUpdate}
          onNotebookDrawerDragEnd={notebookDrawer.handleOpenDragEnd}
          onMemoPress={handleMemoPress}
          onMemoLongPress={(memo) => {
            Vibration.vibrate(8);
            selectSingleMemo(memo.id);
          }}
          onLoadMore={() => {
            const query = searchActive ? searchQuery : memosQuery;
            if (query.hasNextPage && !query.isFetchingNextPage) {
              void query.fetchNextPage();
            }
          }}
          onRefresh={refresh}
          onSearchTextChange={(value) => {
            setSearchText(value);
            clearSelection();
          }}
          onSetMemoView={(nextMemoView) => nextMemoView === "trash" ? showTrash() : showAllNotes()}
          searchText={searchText}
          selectedTag={selectedTag}
          totalMemoCount={searchActive
            ? searchQuery.data?.pages[0]?.totalCount ?? searchResults.length
            : memosQuery.data?.pages[0]?.totalCount ?? memos.length}
          selectionMode={selectionMode}
          selectedMemoIds={selectedMemoIds}
          error={initialMirrorSyncError ?? notebooksQuery.error ?? (searchActive ? searchQuery.error : memosQuery.error)}
          isError={Boolean(initialMirrorSyncError) || notebooksQuery.isError || (searchActive ? searchQuery.isError : memosQuery.isError)}
          onRetry={retryInitialSync}
        />
      ) : null}

      {activeView === "settings" ? (
        <SettingsView
          currentUser={session?.user ?? null}
          onClose={closeSettings}
          localePreference={localePreference}
          onLocalePreferenceChange={handleLocalePreferenceChange}
          imageCompressionEnabled={imageCompressionEnabled}
          onImageCompressionChange={handleImageCompressionChange}
          showDescendantNotes={showDescendantNotes ?? true}
          showDescendantNotesSaveFailed={showDescendantNotesSaveFailed}
          onShowDescendantNotesChange={(enabled) => void handleShowDescendantNotesChange(enabled)}
          tapBodyToEditEnabled={tapBodyToEditEnabled}
          onTapBodyToEditChange={handleTapBodyToEditChange}
          startupNotebook={{
            preference: startupNotebookPreference,
            notebooks: notebooksQuery.data?.notebooks,
            onChange: (preference) => void updateStartupNotebookPreference(preference),
            saveFailed: startupNotebookSaveFailed,
            saving: startupNotebookSaving,
          }}
          onSignOut={signOut}
        />
      ) : null}

      <MemoDetailModal
        editingSession={richEditingSession}
        imageCompressionEnabled={imageCompressionEnabled}
        imageShareFromList={imageShareFromList}
        initialSearchQuery={selectedMemoId ? searchText.trim() : ""}
        isDeleting={deleteMemoMutation.isPending}
        isLoading={memoDetailQuery.isLoading}
        isRestoring={restoreMemoMutation.isPending}
        isSaving={updateMemoMutation.isPending || localUpdateMemoMutation.isPending}
        isSharing={shareMemoMutation.isPending}
        memo={selectedMemo}
        notebookName={notebooks.find((notebook) => notebook.id === selectedMemo?.notebookId)?.name ?? localizeMissingNotebookName(resolvedLocale)}
        notebooks={notebooks}
        onClose={closeDetail}
        onCloseEditor={closeRichEditor}
        onDelete={handleDeleteMemo}
        onDeleteResource={handleDeleteResource}
        onRichEdit={openRichEditor}
        onOpenRevisions={setRevisionMemo}
        onRenameResource={handleRenameResource}
        onAdoptCloudVersion={(memo) => void handleAdoptCloudVersion(memo)}
        onApplyAiDraft={applyAiDraftToMemo}
        onCopyLocalDraft={(memo) => void handleCopyConflictDraft(memo)}
        onResolveSyncConflict={handleMemoSyncConflict}
        onRetrySync={() => {
          void runForcedSync();
        }}
        onRestore={(memo) => restoreMemoMutation.mutate(memo)}
        onShare={(memo) => shareMemoMutation.mutate(memo)}
        syncError={selectedMemoSyncError}
        syncStatus={selectedMemoSyncStatus}
        tapBodyToEditEnabled={tapBodyToEditEnabled}
        updateMutation={localUpdateMemoMutation}
        visible={Boolean(selectedMemoId)}
      />

      {tagFilterPickerOpen ? <TagPickerModal
        allowCreate={false}
        dataScope={dataScope}
        description="选择一个标签，只查看带有该标签的笔记"
        maxSelections={1}
        onChange={(tags) => {
          setSelectedTag(tags[0] ?? null);
          setMemoFilterMode("all");
          setMemoView("notebook");
          setActiveNotebookId(ALL_NOTES_ID);
          setSearchText("");
          clearSelection();
          setTagFilterPickerOpen(false);
        }}
        onClose={() => setTagFilterPickerOpen(false)}
        selectedTags={selectedTag ? [selectedTag] : []}
        title="按标签筛选"
        visible
      /> : null}

      {revisionMemo ? <RevisionHistoryModal
        memo={revisionMemo}
        onClose={() => setRevisionMemo(null)}
        onRestored={async (memo) => {
          const queuedItems = (await listMobileSyncQueueItems(syncQueueScope))
            .filter((item) => item.memoId === memo.id);
          await Promise.all([
            ...queuedItems.map((item) => deleteMobileSyncQueueItem(syncQueueScope, item.id)),
            clearMobileMemoDraft(memo.id),
            upsertLocalMemo(dataScope, memo),
          ]);
          queryClient.setQueryData(["mobile", "memo", "notebook", memo.id], { memo });
          queryClient.setQueryData(["mobile", "memo", "trash", memo.id], { memo });
          await refreshSyncQueueItems();
          setRevisionMemo(null);
          setSelectedMemoId(memo.id);
        }}
      /> : null}

      <MobileCreateChoiceModal
        bottomOffset={58 + safeAreaInsets.bottom}
        canCreate={canCreateMemo}
        onBlank={() => openCreateMemo()}
        onClose={() => setCreateChoiceOpen(false)}
        onTemplate={openCreateFromTemplate}
        visible={createChoiceOpen}
      />

      <MobileTemplatePickerModal
        bottomOffset={58 + safeAreaInsets.bottom}
        client={client}
        onClose={() => setTemplatePickerOpen(false)}
        onSelect={(seed) => openCreateMemo(seed)}
        visible={templatePickerOpen}
      />

      <Modal animationType="fade" statusBarTranslucent transparent visible={shareImportKind !== null}>
        <View style={styles.shareImportBackdrop}>
          <View style={styles.shareImportCard}>
            <ActivityIndicator color="#059669" size="large" />
            <Text style={styles.shareImportTitle}>
              {shareImportKind === "wechat" ? "正在导入微信聊天记录" : "正在剪藏文章"}
            </Text>
            <Text style={styles.shareImportDescription}>
              {shareImportKind === "wechat" ? "正在保存消息和附件…" : "正在提取标题、正文和图片链接…"}
            </Text>
          </View>
          {incomingClipCaptureUrl ? (
            <MobileWebClipCapture
              onCaptured={handleRenderedClipCaptured}
              onFailed={handleRenderedClipFailed}
              url={incomingClipCaptureUrl}
            />
          ) : null}
        </View>
      </Modal>

      {selectionMoveOpen ? <MoveSelectionModal
        bottomOffset={58 + safeAreaInsets.bottom}
        isMoving={moveMemosMutation.isPending}
        notebooks={notebooks}
        onClose={() => setSelectionMoveOpen(false)}
        onMove={(notebookId) => moveMemosMutation.mutate({ memoIds: selectedMemoIdList, notebookId })}
        selectedCount={selectedMemoIds.size}
        selectedNotebookId={activeNotebookId === ALL_NOTES_ID ? flattenNotebooks(notebooks)[0]?.notebook.id ?? "" : activeNotebookId}
        visible
      /> : null}

      {notesActionsOpen ? <NotesActionsModal
        bottomOffset={52 + safeAreaInsets.bottom}
        canEnterSelection={visibleMemos.length > 0}
        memoListDensity={memoListDensity}
        memoSortMode={memoSortMode}
        listDescription={`${searchActive ? searchQuery.data?.pages[0]?.totalCount ?? searchResults.length : memosQuery.data?.pages[0]?.totalCount ?? memos.length} 条笔记`}
        listTitle={memoView === "trash" ? "回收站" : selectedTag ? `#${selectedTag}` : activeNotebook?.name ?? "全部笔记"}
        onClose={() => setNotesActionsOpen(false)}
        onEnterSelection={() => {
          setNotesActionsOpen(false);
          enterSelectionMode();
        }}
        onMemoListDensityChange={handleMemoListDensityChange}
        onOpenTagFilter={() => {
          setNotesActionsOpen(false);
          setTagFilterPickerOpen(true);
        }}
        onSortModeChange={setMemoSortMode}
        selectionMode={selectionMode}
        visible
      /> : null}

      {selectionMoreOpen ? <SelectionMoreModal
        bottomOffset={58 + safeAreaInsets.bottom}
        canPin={memoView !== "trash" && selectedMemoIds.size > 0 && !pinMemosMutation.isPending}
        canShare={memoView !== "trash" && selectedMemoIds.size === 1 && selectedMemos.length === 1 && !selectedMemos[0]?.isDeleted && !shareMemoMutation.isPending}
        canToggleVisibleSelection={canToggleVisibleSelection}
        onClear={clearSelection}
        onClose={() => setSelectionMoreOpen(false)}
        onPin={() => {
          setSelectionMoreOpen(false);
          pinMemosMutation.mutate({ memoIds: selectedMemoIdList, isPinned: nextSelectionPinValue });
        }}
        onShare={() => {
          const memo = selectedMemos[0];
          if (!memo) return;
          setSelectionMoreOpen(false);
          shareMemoMutation.mutate(memo);
        }}
        onShareImage={() => {
          const memo = selectedMemos[0];
          if (!memo) return;
          setSelectionMoreOpen(false);
          clearSelection();
          setImageShareFromList(true);
          setSelectedMemoId(memo.id);
        }}
        onToggleVisibleSelection={() => {
          setSelectionMoreOpen(false);
          toggleVisibleSelection(visibleMemos.map((memo) => memo.id));
        }}
        pinLabel={nextSelectionPinValue ? "置顶" : "取消置顶"}
        selectedCount={selectedMemoIds.size}
        selectionToggleLabel={allVisibleMemosSelected ? "全不选当前列表" : "全选当前列表"}
        visible
      /> : null}

      {activeView === "notes" && selectionMode ? (
        <SelectionActionBar
          bottomInset={safeAreaInsets.bottom}
          canMove={memoView !== "trash" && selectedMemoIds.size > 0}
          isBusy={deleteMemosMutation.isPending || moveMemosMutation.isPending || pinMemosMutation.isPending}
          isTrashView={memoView === "trash"}
          onDelete={handleDeleteSelection}
          onMore={() => setSelectionMoreOpen(true)}
          onMove={() => setSelectionMoveOpen(true)}
          selectedCount={selectedMemoIds.size}
        />
      ) : null}

      {!selectionMode ? (
        <View
          style={[styles.bottomNav, { height: MOBILE_UI_METRICS.bottomNavigationHeight + safeAreaInsets.bottom, paddingBottom: safeAreaInsets.bottom }]}
        >
        <BottomNavItem
          active={activeView === "notes"}
          icon={<Home color={activeView === "notes" ? styles.bottomNavIconActive.color : styles.bottomNavText.color} size={20} />}
          label="首页"
          onPress={showAllNotes}
        />
        <Pressable
          accessibilityLabel="新建笔记"
          accessibilityRole="button"
          disabled={!canCreateMemo}
          onLongPress={() => {
            if (!canCreateMemo) {
              return;
            }
            Vibration.vibrate(8);
            setCreateChoiceOpen(true);
          }}
          onPress={() => openCreateMemo()}
          style={[styles.bottomCreateButton, !canCreateMemo && styles.bottomCreateButtonDisabled]}
        >
          <Plus color={canCreateMemo ? "#ffffff" : "#e2e8f0"} size={28} />
        </Pressable>
        <BottomNavItem
          active={activeView === "settings"}
          badge={hasUpdate}
          icon={<UserRound color={activeView === "settings" ? styles.bottomNavIconActive.color : styles.bottomNavText.color} size={20} />}
          label="我的"
          onPress={openSettings}
        />
        </View>
      ) : null}
    </SafeAreaView>

    <NotebookDirectoryDrawer
      activeNotebookId={activeNotebookId}
      drawerWidth={notebookDrawer.drawerWidth}
      isOpen={notebookDrawer.drawerOpen}
      notebooks={notebooks}
      onCancelDrag={notebookDrawer.cancelCloseDrag}
      onClose={notebookDrawer.closeDrawer}
      onCreate={async (name, parentId, appearance) => {
        if (!client) {
          throw new Error("连接尚未就绪");
        }
        const created = await client.createNotebook({ name, parentId });
        let notebook = created.notebook;
        if (appearance && (appearance.icon !== undefined || appearance.color !== undefined)) {
          const updated = await client.updateNotebook(notebook.id, {
            icon: appearance.icon ?? null,
            color: appearance.color ?? null,
          });
          notebook = updated.notebook;
        }
        queryClient.setQueryData<{ notebooks: Notebook[] }>(["mobile", "notebooks"], (current) => ({
          notebooks: [...(current?.notebooks ?? []).filter((item) => item.id !== notebook.id), notebook],
        }));
        try {
          await upsertLocalNotebook(dataScope, notebook);
          void queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] });
        } catch {
          Alert.alert("笔记本已创建", "本机缓存更新失败，正在重新同步。", [{ text: "好的" }]);
          void syncMobileLocalMirror(client, dataScope)
            .then(() => queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }))
            .catch(() => undefined);
        }
        return notebook.id;
      }}
      onRegisterBackHandler={notebookDrawer.registerBackHandler}
      onSelect={(notebookId) => {
        setStartupNotebookPending(false);
        if (notebookId === ALL_NOTES_ID) {
          autoSelectedDemoNotebookRef.current = true;
          if (memoView === "notebook") void rememberMobileNotebook(dataScope, null);
        }
        setSelectedTag(null);
        setActiveNotebookId(notebookId);
        notebookDrawer.closeDrawer();
      }}
      onUpdateAppearance={async (notebookId, appearance) => {
        if (!client) {
          throw new Error("连接尚未就绪");
        }
        const { notebook } = await client.updateNotebook(notebookId, {
          icon: appearance.icon,
          color: appearance.color,
        });
        queryClient.setQueryData<{ notebooks: Notebook[] }>(["mobile", "notebooks"], (current) => ({
          notebooks: (current?.notebooks ?? []).map((item) => (item.id === notebook.id ? notebook : item)),
        }));
        try {
          await upsertLocalNotebook(dataScope, notebook);
          void queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] });
        } catch {
          Alert.alert("更新外观失败，请重试", "更新笔记本外观失败，本地缓存尚未保存。", [{ text: "好的" }]);
          void syncMobileLocalMirror(client, dataScope)
            .then(() => queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }))
            .catch(() => undefined);
        }
      }}
      translateX={notebookDrawer.translateX}
      visible={notebookDrawer.drawerVisible}
    />
    </View>
  );
};

const BottomNavItem = ({ active = false, badge = false, icon, label, onPress }: { active?: boolean; badge?: boolean; icon: ReactNode; label: string; onPress: () => void }) => (
  <Pressable
    accessibilityLabel={badge ? `${label}，发现新版本` : label}
    accessibilityRole="button"
    accessibilityState={{ selected: active }}
    onPress={onPress}
    style={styles.bottomNavItem}
  >
    {active ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.bottomNavActiveIndicator} /> : null}
    <View style={styles.bottomNavIcon}>
      {icon}
      {badge ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.bottomNavBadge} /> : null}
    </View>
    <Text style={[styles.bottomNavText, active && styles.bottomNavTextActive]}>{label}</Text>
  </Pressable>
);
