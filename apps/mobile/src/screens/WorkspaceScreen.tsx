import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import type { MemoFilterMode, MemoSortMode } from "@edgeever/client/mobile";
import { ApiRequestError } from "@edgeever/client/mobile";
import { Vibration, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { MOBILE_UI_METRICS } from "@edgeever/shared/mobile-ui";
import { ActivityIndicator } from "../components/icons";
import { Alert, Pressable, Text } from "../components/LocalizedText";
import { DEFAULT_MEMO_TITLE, hasOnlyUntitledMemos, type MemoDetail } from "@edgeever/shared/mobile-native";
import { rememberMobileNotebook } from "../lib/preferences";
import { useMobileClipboardClip } from "../hooks/useMobileClipboardClip";
import {
  formatMobileCopy,
  getMobileCatalog,
  localizeMissingNotebookName,
  toMobileSyncErrorSourceText,
  useMobileLocale,
} from "../lib/mobile-locale";
import { useSession } from "../lib/session";
import {
  clearMobileMemoUpdateQueueItem,
  getMobileSyncErrorMessage,
  isMobileSyncConflictError,
  markMobileMemoUpdateConflict,
  markMobileMemoUpdateError,
  queueMobileMemoUpdate,
  shouldQueueMobileMemoSaveError,
} from "../lib/sync-queue";
import {
  createMobileDataScope,
  resolveLocalMemo,
  upsertLocalMemo,
} from "../lib/local-mirror";
import { beginEditorStartup } from "../lib/startup-performance";
import { NotebookDirectoryDrawer } from "../components/NotebookDirectoryDrawer";
import { useMobileTheme } from "../lib/mobile-theme";
import { useMobileUpdateAvailable } from "../lib/mobile-update";
import type { MobileCreateMemoSeed } from "../lib/mobile-templates";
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
  applyOptimisticMemoToCache,
  createOptimisticMemo,
  type MobileMemoUpdatePayload,
} from "./workspace-memo-cache";
import { refreshWorkspaceThemeStyles, styles } from "./workspace-styles";
import { NotesView } from "./WorkspaceNotesView";
import { SettingsView } from "./WorkspaceSettingsView";
import { MemoDetailModal } from "./WorkspaceMemoDetail";
import { CreateMemoModal } from "./WorkspaceEditors";
import { WorkspaceBottomNav, WorkspaceModalsAndSheets } from "./workspace/WorkspaceChromeModals";
import {
  buildSelectionMoveUndoGroups,
  MOVE_FEEDBACK_AUTO_DISMISS_MS,
  type SelectionMoveFeedback,
} from "./workspace/selection-move-utils";
import { useWorkspaceMutations } from "./workspace/useWorkspaceMutations";
import { useWorkspaceNavigationAndEditors, type RichEditingSession } from "./workspace/useWorkspaceNavigation";
import { ALL_NOTES_ID, useWorkspacePreferences } from "./workspace/useWorkspacePreferences";
import { useWorkspaceQueries } from "./workspace/useWorkspaceQueries";

const removeStagedWeChatFile = (entry: File | Directory) => {
  try {
    entry.delete();
  } catch {
    // Android may have already reclaimed the cache.
  }
};
type MobileView = "notes" | "settings";
type MemoView = "notebook" | "trash";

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
  const [inSettingsSubpage, setInSettingsSubpage] = useState(false);
  const [activeNotebookId, setActiveNotebookId] = useState<string>(ALL_NOTES_ID);

  useEffect(() => {
    if (activeView !== "settings") {
      setInSettingsSubpage(false);
    }
  }, [activeView]);
  const [memoView, setMemoView] = useState<MemoView>("notebook");
  const [memoFilterMode, setMemoFilterMode] = useState<MemoFilterMode>("all");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [memoSortMode, setMemoSortMode] = useState<MemoSortMode>("updated-desc");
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
  const [moveSelectionError, setMoveSelectionError] = useState<string | null>(null);
  const [moveFeedback, setMoveFeedback] = useState<SelectionMoveFeedback | null>(null);
  const moveFeedbackIdRef = useRef(0);
  useEffect(() => {
    if (!moveFeedback) {
      return;
    }
    const feedbackId = moveFeedback.id;
    const timer = setTimeout(() => {
      setMoveFeedback((current) => (current?.id === feedbackId ? null : current));
    }, MOVE_FEEDBACK_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [moveFeedback]);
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
    setSelectedMemoId((current) => (current === temporaryId ? memo.id : current));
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

  const [startupNotebookPendingState, setStartupNotebookPendingState] = useState(true);
  const [showDescendantNotesState, setShowDescendantNotesState] = useState<boolean | null>(null);

  const queries = useWorkspaceQueries({
    activeNotebookId,
    client,
    dataScope,
    debouncedSearchText,
    memoFilterMode,
    memoSortMode,
    memoView,
    queryClient,
    refreshSyncQueueItems,
    runForcedSync,
    selectedMemoId,
    selectedTag,
    showDescendantNotes: showDescendantNotesState,
    startupNotebookPending: startupNotebookPendingState,
  });
  const { notebooksQuery, notebooks, activeNotebook, memosQuery, searchQuery, memoDetailQuery, memos, searchResults, selectedMemo, isRefreshing, refresh } = queries;

  const preferences = useWorkspacePreferences({
    activeNotebook,
    activeNotebookId,
    dataScope,
    isInitialNotebookRefreshPending,
    memoView,
    notebooks,
    notebooksQueryIsError: notebooksQuery.isError,
    notebooksQueryIsFetching: notebooksQuery.isFetching,
    notebooksQueryIsSuccess: notebooksQuery.isSuccess,
    selectedTag,
    setActiveNotebookId,
  });
  useEffect(() => {
    setStartupNotebookPendingState(preferences.startupNotebookPending);
  }, [preferences.startupNotebookPending]);
  useEffect(() => {
    setShowDescendantNotesState(preferences.showDescendantNotes);
  }, [preferences.showDescendantNotes]);

  const searchActive = searchText.trim().length > 0;
  const visibleMemos = searchActive ? searchResults : memos;
  const selectedMemoSyncItem = selectedMemo
    ? syncQueueItems.find((item) => item.memoId === selectedMemo.id) ?? null
    : null;
  const selectedMemoSyncStatus = selectedMemoSyncItem?.status ?? null;
  const selectedMemoSyncError = toMobileSyncErrorSourceText(selectedMemoSyncItem?.lastError ?? null);
  const selectedMemoIdList = Array.from(selectedMemoIds);
  const selectedMemos = visibleMemos.filter((memo) => selectedMemoIds.has(memo.id));
  const canToggleVisibleSelection = visibleMemos.length > 0;
  const allVisibleMemosSelected = canToggleVisibleSelection && visibleMemos.every((memo) => selectedMemoIds.has(memo.id));
  const nextSelectionPinValue = selectedMemos.some((memo) => !memo.isPinned);
  const defaultMemoNotebookId = notebooks.find(
    (notebook) => notebook.id === "nb_inbox" || notebook.slug === "inbox" || notebook.name === "等待分类",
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

  const clipboardClip = useMobileClipboardClip({
    activeView,
    canCreateMemo,
    clipboardUrlDetectionEnabled: preferences.clipboardUrlDetectionEnabled,
    clipboardUrlDetectionLoaded: preferences.clipboardUrlDetectionLoaded,
    createOpen,
    hasNotebooks: notebooks.length > 0,
    hasIncomingSharePayloads: incomingSharePayloads.length > 0,
    memoView,
    onOpenClipDraft: openIncomingClipDraft,
    onOpenCreateSeed: openCreateMemo,
    resolvedLocale,
    selectedMemoId,
    setIncomingClipCaptureUrl,
    setShareImportKind,
    shareImportKind,
  });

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
            Alert.alert(
              "无法导入微信聊天记录",
              error instanceof WeChatImportCleanupError
                ? "导入中断，可能留下了一条未完成的笔记。"
                : cacheUri
                  ? "请检查网络连接，然后从微信重新分享。"
                  : getWeChatArchiveExtractionHint(error),
            );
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
    clearSelection();
  }, [activeNotebookId, clearSelection, memoFilterMode, memoSortMode, memoView, selectedTag]);

  const localUpdateMemoMutation = useMutation({
    mutationFn: async ({ localOnly = false, memo, payload }: { localOnly?: boolean; memo: MemoDetail; payload: MobileMemoUpdatePayload }) => {
      const syncBaseMemo = await resolveLocalMemo(dataScope, memo.id) ?? memo;
      const optimisticMemo = createOptimisticMemo(syncBaseMemo, payload);
      const queuePayload = {
        memoId: syncBaseMemo.id,
        expectedRevision: syncBaseMemo.revision,
        expectedContentHash: syncBaseMemo.contentHash,
        title: optimisticMemo.title?.trim() || DEFAULT_MEMO_TITLE,
        contentJson: optimisticMemo.contentJson,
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

  const nav = useWorkspaceNavigationAndEditors({
    activeView,
    clearSelection,
    client,
    dataScope,
    localUpdateMemoMutateAsync: localUpdateMemoMutation.mutateAsync,
    memoView,
    notebookDrawerHandleHardwareBack: notebookDrawer.handleHardwareBack,
    resolvedLocale,
    richEditingSession,
    searchText,
    selectedMemo,
    selectedMemoId,
    selectedTag,
    selectionMode,
    setActiveNotebookId,
    setActiveView,
    setImageShareFromList,
    setMemoFilterMode,
    setMemoView,
    setRichEditingSession,
    setSearchText,
    setSelectedMemoId,
    setSelectedTag,
    setStartupNotebookPending: preferences.setStartupNotebookPending,
    toggleSelectedMemo,
  });

  const mutations = useWorkspaceMutations({
    clearSelection,
    client,
    dataScope,
    memoView,
    onMoveError: (message) => setMoveSelectionError(message),
    onMoveSuccess: ({ count, notebookId, previousMoves }) => {
      setMoveSelectionError(null);
      const targetName = notebooks.find((notebook) => notebook.id === notebookId)?.name ?? localizeMissingNotebookName(resolvedLocale);
      const undoGroups = buildSelectionMoveUndoGroups(previousMoves, notebookId);
      moveFeedbackIdRef.current += 1;
      setMoveFeedback({
        id: moveFeedbackIdRef.current,
        kind: "moved",
        count,
        notebookName: targetName,
        undoGroups,
      });
    },
    queryClient,
    refreshSyncQueueItems,
    resolvedLocale,
    restoreSelection,
    selectedMemoId,
    selectedMemoIdList,
    selectedMemoIds,
    selectionMode,
    sessionBaseUrl: session?.baseUrl,
    setMemoView,
    setRevisionMemo,
    setRichEditingSessionNull: () => setRichEditingSession(null),
    setSelectedMemoId,
    syncQueueScope,
  });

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
        imageCompressionEnabled={preferences.imageCompressionEnabled}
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
            detectedClipboardUrl={clipboardClip.foregroundClipboardUrl}
            showDescendantNotes={preferences.showDescendantNotes ?? true}
            initialSyncProgress={initialMirrorSyncProgress}
            isLoading={preferences.startupNotebookPending || notebooksQuery.isLoading || (searchActive ? searchQuery.isLoading : memosQuery.isLoading) || (isInitialMirrorStatusPending && visibleMemos.length === 0)}
            isLoadingMore={searchActive ? searchQuery.isFetchingNextPage : memosQuery.isFetchingNextPage}
            isRefreshing={isRefreshing}
            memoFilterMode={memoFilterMode}
            memoListDensity={preferences.memoListDensity}
            memoSortMode={memoSortMode}
            memoView={memoView}
            memos={visibleMemos}
            notebooks={notebooks}
            onCreate={() => openCreateMemo()}
            onCreateFromTemplate={canCreateMemo ? openCreateFromTemplate : undefined}
            onClearTag={nav.clearTagFilter}
            onClearSelection={clearSelection}
            onClipDetectedClipboardUrl={clipboardClip.handleClipDetectedClipboardUrl}
            onDismissDetectedClipboardUrl={clipboardClip.handleDismissDetectedClipboardUrl}
            onFilterModeChange={nav.handleMemoFilterModeChange}
            onOpenActions={() => setNotesActionsOpen(true)}
            onOpenTagFilter={() => setTagFilterPickerOpen(true)}
            onOpenNotebookPicker={notebookDrawer.openDrawer}
            canSwipeOpenNotebookDrawer={memoView === "notebook" && !selectedTag && !selectionMode && !notebookDrawer.drawerOpen}
            onNotebookDrawerDragStart={notebookDrawer.handleOpenDragStart}
            onNotebookDrawerDragUpdate={notebookDrawer.handleOpenDragUpdate}
            onNotebookDrawerDragEnd={notebookDrawer.handleOpenDragEnd}
            onMemoPress={nav.handleMemoPress}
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
            onSetMemoView={(nextMemoView) => (nextMemoView === "trash" ? nav.showTrash() : nav.showAllNotes())}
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
            clipboardUrlDetectionEnabled={preferences.clipboardUrlDetectionEnabled}
            currentUser={session?.user ?? null}
            onClipboardUrlDetectionChange={preferences.handleClipboardUrlDetectionChange}
            onClose={nav.closeSettings}
            onSubpageChange={setInSettingsSubpage}
            localePreference={localePreference}
            onLocalePreferenceChange={setLocalePreference}
            imageCompressionEnabled={preferences.imageCompressionEnabled}
            onImageCompressionChange={preferences.handleImageCompressionChange}
            showDescendantNotes={preferences.showDescendantNotes ?? true}
            showDescendantNotesSaveFailed={preferences.showDescendantNotesSaveFailed}
            onShowDescendantNotesChange={(enabled) => void preferences.handleShowDescendantNotesChange(enabled)}
            tapBodyToEditEnabled={preferences.tapBodyToEditEnabled}
            onTapBodyToEditChange={preferences.handleTapBodyToEditChange}
            startupNotebook={{
              preference: preferences.startupNotebookPreference,
              notebooks: notebooksQuery.data?.notebooks,
              onChange: (preference) => void preferences.updateStartupNotebookPreference(preference),
              saveFailed: preferences.startupNotebookSaveFailed,
              saving: preferences.startupNotebookSaving,
            }}
            onSignOut={signOut}
          />
        ) : null}

        <MemoDetailModal
          editingSession={richEditingSession}
          imageCompressionEnabled={preferences.imageCompressionEnabled}
          imageShareFromList={imageShareFromList}
          initialSearchQuery={selectedMemoId ? searchText.trim() : ""}
          isDeleting={mutations.deleteMemoMutation.isPending}
          isLoading={memoDetailQuery.isLoading}
          isRestoring={mutations.restoreMemoMutation.isPending}
          isSaving={mutations.updateMemoMutation.isPending || localUpdateMemoMutation.isPending}
          isSharing={mutations.shareMemoMutation.isPending}
          memo={selectedMemo}
          notebookName={notebooks.find((notebook) => notebook.id === selectedMemo?.notebookId)?.name ?? localizeMissingNotebookName(resolvedLocale)}
          notebooks={notebooks}
          onClose={nav.closeDetail}
          onCloseEditor={nav.closeRichEditor}
          onDelete={mutations.handleDeleteMemo}
          onDeleteResource={nav.handleDeleteResource}
          onRichEdit={nav.openRichEditor}
          onOpenRevisions={setRevisionMemo}
          onRenameResource={nav.handleRenameResource}
          onAdoptCloudVersion={(memo) => void mutations.handleAdoptCloudVersion(memo)}
          onApplyAiDraft={nav.applyAiDraftToMemo}
          onCopyLocalDraft={(memo) => void mutations.handleCopyConflictDraft(memo)}
          onResolveSyncConflict={mutations.handleMemoSyncConflict}
          onRetrySync={() => {
            void runForcedSync();
          }}
          onRestore={(memo) => mutations.restoreMemoMutation.mutate(memo)}
          onShare={(memo) => mutations.shareMemoMutation.mutate(memo)}
          syncError={selectedMemoSyncError}
          syncStatus={selectedMemoSyncStatus}
          tapBodyToEditEnabled={preferences.tapBodyToEditEnabled}
          updateMutation={localUpdateMemoMutation}
          visible={Boolean(selectedMemoId)}
        />

        <WorkspaceModalsAndSheets
          activeNotebook={activeNotebook}
          activeNotebookId={activeNotebookId}
          activeView={activeView}
          allVisibleMemosSelected={allVisibleMemosSelected}
          canCreateMemo={canCreateMemo}
          canToggleVisibleSelection={canToggleVisibleSelection}
          clearSelection={clearSelection}
          client={client}
          createChoiceOpen={createChoiceOpen}
          dataScope={dataScope}
          enterSelectionMode={enterSelectionMode}
          handleDeleteSelection={mutations.handleDeleteSelection}
          handleMemoListDensityChange={preferences.handleMemoListDensityChange}
          handleRenderedClipCaptured={handleRenderedClipCaptured}
          handleRenderedClipFailed={handleRenderedClipFailed}
          handleRestoreRevision={mutations.handleRestoreRevision}
          incomingClipCaptureUrl={incomingClipCaptureUrl}
          isMergingMemos={mutations.mergeMemosMutation.isPending}
          isMovingMemos={mutations.moveMemosMutation.isPending}
          isPinningMemos={mutations.pinMemosMutation.isPending}
          isSelectionActionBusy={mutations.deleteMemosMutation.isPending || mutations.moveMemosMutation.isPending || mutations.pinMemosMutation.isPending || mutations.mergeMemosMutation.isPending}
          isSharingMemo={mutations.shareMemoMutation.isPending}
          listDescription={`${searchActive ? searchQuery.data?.pages[0]?.totalCount ?? searchResults.length : memosQuery.data?.pages[0]?.totalCount ?? memos.length} 条笔记`}
          memoListDensity={preferences.memoListDensity}
          memoSortMode={memoSortMode}
          memoView={memoView}
          moveSelectionError={moveSelectionError}
          nextSelectionPinValue={nextSelectionPinValue}
          notebooks={notebooks}
          notesActionsOpen={notesActionsOpen}
          onCloseCreateChoice={() => setCreateChoiceOpen(false)}
          onCloseNotesActions={() => setNotesActionsOpen(false)}
          onCloseRevision={() => setRevisionMemo(null)}
          onCloseSelectionMore={() => setSelectionMoreOpen(false)}
          onCloseSelectionMove={() => {
            setMoveSelectionError(null);
            setSelectionMoveOpen(false);
          }}
          onCloseTagFilter={() => setTagFilterPickerOpen(false)}
          onCloseTemplatePicker={() => setTemplatePickerOpen(false)}
          onClipFromClipboard={() => void clipboardClip.handleClipFromClipboard()}
          onCreateBlank={() => openCreateMemo()}
          onCreateFromTemplate={openCreateFromTemplate}
          onCreateWithSeed={(seed) => openCreateMemo(seed)}
          onMergeSelection={() => mutations.mergeMemosMutation.mutate({
            memoIds: selectedMemoIdList,
            notebookId: activeNotebookId !== ALL_NOTES_ID ? activeNotebookId : undefined,
            title: selectedMemos.length === selectedMemoIdList.length && hasOnlyUntitledMemos(selectedMemos)
              ? formatMobileCopy(getMobileCatalog(resolvedLocale).memoList.mergedTitle, {
                date: new Date().toLocaleDateString(resolvedLocale),
              })
              : undefined,
          })}
          onMoveSelection={(notebookId) => {
            setMoveSelectionError(null);
            mutations.moveMemosMutation.mutate({
              memoIds: selectedMemoIdList,
              notebookId,
              previousMoves: selectedMemos.map((memo) => ({ memoId: memo.id, notebookId: memo.notebookId })),
            });
          }}
          onOpenSelectionMore={() => setSelectionMoreOpen(true)}
          onOpenSelectionMove={() => {
            setMoveSelectionError(null);
            setSelectionMoveOpen(true);
          }}
          onOpenTagFilter={() => setTagFilterPickerOpen(true)}
          onPinSelection={() => mutations.pinMemosMutation.mutate({ memoIds: selectedMemoIdList, isPinned: nextSelectionPinValue })}
          onSelectTagFilter={(tag) => {
            setSelectedTag(tag);
            setMemoFilterMode("all");
            setMemoView("notebook");
            setActiveNotebookId(ALL_NOTES_ID);
            setSearchText("");
            clearSelection();
            setTagFilterPickerOpen(false);
          }}
          onShareMemo={(memo) => mutations.shareMemoMutation.mutate(memo)}
          onShareMemoImage={(memo) => {
            clearSelection();
            setImageShareFromList(true);
            setSelectedMemoId(memo.id);
          }}
          onSortModeChange={setMemoSortMode}
          revisionMemo={revisionMemo}
          safeAreaBottom={safeAreaInsets.bottom}
          selectedMemoIds={selectedMemoIds}
          selectedMemos={selectedMemos}
          selectedTag={selectedTag}
          selectionMode={selectionMode}
          selectionMoreOpen={selectionMoreOpen}
          selectionMoveOpen={selectionMoveOpen}
          shareImportKind={shareImportKind}
          tagFilterPickerOpen={tagFilterPickerOpen}
          templatePickerOpen={templatePickerOpen}
          toggleVisibleSelection={toggleVisibleSelection}
          visibleMemos={visibleMemos}
        />

        {!selectionMode && moveFeedback && !(activeView === "settings" && inSettingsSubpage) ? (
          <View
            accessibilityLiveRegion="polite"
            style={[
              styles.moveFeedbackBanner,
              { bottom: MOBILE_UI_METRICS.bottomNavigationHeight + safeAreaInsets.bottom + 10 },
            ]}
          >
            <Text numberOfLines={2} style={styles.moveFeedbackText}>
              {moveFeedback.kind === "undone"
                ? "已撤销移动"
                : `已将 ${moveFeedback.count} 条笔记移动到「${moveFeedback.notebookName}」`}
            </Text>
            {moveFeedback.kind === "moved" && moveFeedback.undoGroups.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                disabled={mutations.undoMoveMemosMutation.isPending}
                onPress={() => {
                  const groups = moveFeedback.undoGroups;
                  void mutations.undoMoveMemosMutation.mutateAsync(groups).then(() => {
                    moveFeedbackIdRef.current += 1;
                    setMoveFeedback({
                      id: moveFeedbackIdRef.current,
                      kind: "undone",
                      count: moveFeedback.count,
                      notebookName: moveFeedback.notebookName,
                      undoGroups: [],
                    });
                  }).catch(() => undefined);
                }}
                style={[styles.moveFeedbackUndoButton, mutations.undoMoveMemosMutation.isPending && styles.buttonDisabled]}
              >
                {mutations.undoMoveMemosMutation.isPending
                  ? <ActivityIndicator color="#2a3037" size="small" />
                  : <Text style={styles.moveFeedbackUndoText}>撤销</Text>}
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {!selectionMode && !(activeView === "settings" && inSettingsSubpage) ? (
          <WorkspaceBottomNav
            activeView={activeView}
            canCreateMemo={canCreateMemo}
            hasUpdate={hasUpdate}
            onOpenCreateChoice={() => setCreateChoiceOpen(true)}
            onOpenCreateMemo={() => openCreateMemo()}
            onOpenSettings={nav.openSettings}
            onShowAllNotes={nav.showAllNotes}
            safeAreaBottom={safeAreaInsets.bottom}
          />
        ) : null}
      </SafeAreaView>

      <NotebookDirectoryDrawer
        activeNotebookId={activeNotebookId}
        drawerWidth={notebookDrawer.drawerWidth}
        isOpen={notebookDrawer.drawerOpen}
        notebooks={notebooks}
        onCancelDrag={notebookDrawer.cancelCloseDrag}
        onClose={notebookDrawer.closeDrawer}
        onCreate={mutations.handleCreateNotebook}
        onRegisterBackHandler={notebookDrawer.registerBackHandler}
        onSelect={(notebookId) => {
          preferences.setStartupNotebookPending(false);
          if (notebookId === ALL_NOTES_ID && memoView === "notebook") {
            void rememberMobileNotebook(dataScope, null);
          }
          setSelectedTag(null);
          setActiveNotebookId(notebookId);
          notebookDrawer.closeDrawer();
        }}
        onUpdateAppearance={mutations.handleUpdateNotebookAppearance}
        translateX={notebookDrawer.translateX}
        visible={notebookDrawer.drawerVisible}
      />
    </View>
  );
};
