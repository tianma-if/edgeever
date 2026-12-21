import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { MemoDetail, Notebook } from "@edgeever/shared";
import type { AppNoticeDialogState, MemoView, MobileBottomNavItem } from "@/lib/app-helpers";
import {
  applyDesktopMarkdownConflictAction,
  resolveDesktopMarkdownOpen,
  type DesktopMarkdownConflictAction,
  type DesktopMarkdownOpenConflict,
  type DesktopMarkdownOpenDeps,
  type DesktopMarkdownOpenPayload,
} from "@/lib/desktop-markdown-open";
import { importDesktopScreenshot, type DesktopScreenshotPayload } from "@/lib/desktop-screenshot-import";
import { importDesktopShare, type DesktopSharePayload } from "@/lib/desktop-share-import";
import { localDb } from "@/lib/local-db";
import { putLocalMemo } from "@/lib/local-mirror";
import { isMarkdownFile, readMarkdownFile } from "@/lib/markdown-file-import";
import { updateMemoSummaryInLists } from "@/lib/memo-list-cache";
import { cacheMemoDetail, memoToSummary } from "@/lib/workspace-memo-cache";
import type { EdgeEverRepository } from "@/lib/repository";

const findInboxNotebookId = (notebooks: Notebook[]) =>
  notebooks.find((notebook) => notebook.id === "nb_inbox" || notebook.slug === "inbox" || notebook.name === "等待分类")?.id ?? null;

type UseWorkspaceDesktopImportsParams = {
  repository: EdgeEverRepository;
  queryClient: QueryClient;
  localDataScope: string;
  notebooks: Notebook[];
  notebooksQueryData: { notebooks: Notebook[] } | undefined;
  notebooksQueryOptions: {
    queryKey: string[];
    queryFn: () => Promise<{ notebooks: Notebook[] }>;
    networkMode: "offlineFirst";
  };
  memoView: MemoView;
  selectedNotebookId: string | null;
  defaultMemoNotebookId: string | null;
  createMemoNotebookId: string | null;
  imageCompressionEnabled: boolean;
  creatingMemoSelectionRef: MutableRefObject<boolean>;
  selectedMemoIdRef: MutableRefObject<string | null>;
  pendingEditorSaveRef: MutableRefObject<(() => Promise<boolean>) | null>;
  noteWindowCommandRef: MutableRefObject<(command: string) => boolean>;
  setTemplatesOpen: Dispatch<SetStateAction<boolean>>;
  setMobileBottomNavActive: Dispatch<SetStateAction<MobileBottomNavItem>>;
  setPendingWeChatShareCount: Dispatch<SetStateAction<number>>;
  setSharedFileImportsInProgress: Dispatch<SetStateAction<number>>;
  setWeChatImportsInProgress: Dispatch<SetStateAction<number>>;
  setWeChatImportFailureId: Dispatch<SetStateAction<string | null>>;
  setAppNoticeDialog: Dispatch<SetStateAction<AppNoticeDialogState | null>>;
  desktopMarkdownConflictQueue: DesktopMarkdownOpenConflict[];
  setDesktopMarkdownConflictQueue: Dispatch<SetStateAction<DesktopMarkdownOpenConflict[]>>;
  revealCreatedMemo: (memo: MemoDetail) => void;
  createMemoMutateAsync: (input: { notebookId: string; title: string; contentMarkdown: string; tags: string[] }) => Promise<{ memo: MemoDetail }>;
  handleCreateMemo: () => void;
  handleCreateNotebook: (parentId?: string | null) => void;
  handleGlobalSearch: () => void;
  handleOpenLinkedMemo: (memoId: string, options?: { heading?: string | null }) => void | Promise<void>;
  toggleDesktopFocusMode: () => void;
  runQueuedSync: () => Promise<unknown>;
  t: TFunction;
};

export function useWorkspaceDesktopImports({
  repository,
  queryClient,
  localDataScope,
  notebooks,
  notebooksQueryData,
  notebooksQueryOptions,
  memoView,
  selectedNotebookId,
  defaultMemoNotebookId,
  createMemoNotebookId,
  imageCompressionEnabled,
  creatingMemoSelectionRef,
  selectedMemoIdRef,
  pendingEditorSaveRef,
  noteWindowCommandRef,
  setTemplatesOpen,
  setMobileBottomNavActive,
  setPendingWeChatShareCount,
  setSharedFileImportsInProgress,
  setWeChatImportsInProgress,
  setWeChatImportFailureId,
  setAppNoticeDialog,
  desktopMarkdownConflictQueue,
  setDesktopMarkdownConflictQueue,
  revealCreatedMemo,
  createMemoMutateAsync,
  handleCreateMemo,
  handleCreateNotebook,
  handleGlobalSearch,
  handleOpenLinkedMemo,
  toggleDesktopFocusMode,
  runQueuedSync,
  t,
}: UseWorkspaceDesktopImportsParams) {
  const handleImportScreenshot = (payload: DesktopScreenshotPayload) => importDesktopScreenshot(payload, {
    resolveNotebookId: async () => {
      const data = notebooksQueryData ?? await queryClient.fetchQuery(notebooksQueryOptions);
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
  }, [desktopShareNotebookId, setPendingWeChatShareCount]);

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
    if (!isMarkdownFile(file)) {
      setAppNoticeDialog({
        title: t("memoList.importMarkdownFailedTitle"),
        description: t("memoList.importMarkdownUnsupported"),
      });
      return;
    }

    try {
      const payload = await readMarkdownFile(file);
      setTemplatesOpen(false);
      setMobileBottomNavActive("home");
      creatingMemoSelectionRef.current = true;
      await createMemoMutateAsync({
        notebookId: targetNotebookId,
        title: payload.title,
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

  const [isResolvingDesktopMarkdownConflict, setIsResolvingDesktopMarkdownConflict] = useState(false);
  const desktopMarkdownQueueRef = useRef<Promise<void>>(Promise.resolve());

  const createDesktopMarkdownOpenDeps = (): DesktopMarkdownOpenDeps => ({
    scope: localDataScope,
    resolveMappedMemoId: async (memoId) => {
      try {
        const mapping = await localDb.idMappings.get([localDataScope, memoId]);
        return mapping?.remoteId ?? memoId;
      } catch {
        return memoId;
      }
    },
    getMemo: async (memoId) => {
      const { memo } = await repository.getMemo(memoId);
      return memo;
    },
    resolveNotebookId: async () => {
      if (selectedNotebookId && memoView !== "trash" && notebooks.some((notebook) => notebook.id === selectedNotebookId)) {
        return selectedNotebookId;
      }
      if (defaultMemoNotebookId) return defaultMemoNotebookId;
      const data = notebooksQueryData ?? await queryClient.fetchQuery(notebooksQueryOptions);
      const availableNotebooks = data?.notebooks ?? [];
      return findInboxNotebookId(availableNotebooks) ?? availableNotebooks[0]?.id ?? null;
    },
    createMemo: async (input) => {
      setTemplatesOpen(false);
      setMobileBottomNavActive("home");
      creatingMemoSelectionRef.current = true;
      try {
        const result = await createMemoMutateAsync(input);
        return result.memo;
      } catch (error) {
        creatingMemoSelectionRef.current = false;
        throw error;
      }
    },
    updateMemo: async (memo, input) => {
      if (memo.id === selectedMemoIdRef.current) {
        await pendingEditorSaveRef.current?.();
      }
      const { memo: latest } = await repository.getMemo(memo.id);
      const { memo: updated } = await repository.updateMemo(latest, {
        ...input,
        expectedRevision: latest.revision,
        expectedContentHash: latest.contentHash,
        editSessionId: `desktop-markdown-open:${latest.id}`,
      });
      await putLocalMemo(localDataScope, updated).catch(() => undefined);
      cacheMemoDetail(queryClient, updated, "notebook");
      updateMemoSummaryInLists(queryClient, memoToSummary(updated));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memo", updated.id] }),
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
      ]);
      return updated;
    },
    openExistingMemo: async (memo) => {
      setTemplatesOpen(false);
      setMobileBottomNavActive("home");
      await handleOpenLinkedMemo(memo.id);
    },
  });

  const handleDesktopMarkdownOpen = async (payload: DesktopMarkdownOpenPayload) => {
    try {
      const outcome = await resolveDesktopMarkdownOpen(payload, createDesktopMarkdownOpenDeps());
      if (outcome.action === "conflict") {
        setDesktopMarkdownConflictQueue((current) => [...current, outcome.conflict]);
      }
    } catch {
      setAppNoticeDialog({
        title: t("memoList.importMarkdownFailedTitle"),
        description: t("memoList.importMarkdownReadFailed"),
      });
    }
  };
  const handleDesktopMarkdownOpenRef = useRef(handleDesktopMarkdownOpen);
  handleDesktopMarkdownOpenRef.current = handleDesktopMarkdownOpen;

  const desktopMarkdownConflict = desktopMarkdownConflictQueue[0] ?? null;

  const resolveDesktopMarkdownConflict = useCallback(async (action: DesktopMarkdownConflictAction) => {
    const current = desktopMarkdownConflictQueue[0];
    if (!current || isResolvingDesktopMarkdownConflict) return;
    setIsResolvingDesktopMarkdownConflict(true);
    try {
      await applyDesktopMarkdownConflictAction(current, action, createDesktopMarkdownOpenDeps());
      setDesktopMarkdownConflictQueue((queue) => queue.slice(1));
    } catch {
      setAppNoticeDialog({
        title: t("memoList.importMarkdownFailedTitle"),
        description: t("memoList.importMarkdownReadFailed"),
      });
    } finally {
      setIsResolvingDesktopMarkdownConflict(false);
    }
  }, [desktopMarkdownConflictQueue, isResolvingDesktopMarkdownConflict]);

  const dismissDesktopMarkdownConflict = useCallback(() => {
    if (isResolvingDesktopMarkdownConflict) return;
    setDesktopMarkdownConflictQueue((queue) => queue.slice(1));
  }, [isResolvingDesktopMarkdownConflict]);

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
      desktopMarkdownQueueRef.current = desktopMarkdownQueueRef.current
        .then(() => handleDesktopMarkdownOpenRef.current(payload))
        .catch(() => undefined);
    });
    return () => {
      removeCommandListener();
      removeWeChatListener();
      removeMarkdownListener();
      removeScreenshotListener();
    };
  }, [
    handleCreateMemo,
    handleCreateNotebook,
    handleGlobalSearch,
    handleOpenLinkedMemo,
    noteWindowCommandRef,
    runQueuedSync,
    toggleDesktopFocusMode,
  ]);

  return {
    handleImportMarkdownFiles,
    desktopMarkdownConflict,
    isResolvingDesktopMarkdownConflict,
    resolveDesktopMarkdownConflict,
    dismissDesktopMarkdownConflict,
  };
}
