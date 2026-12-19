import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { MemoDetail, Notebook, TiptapDoc } from "@edgeever/shared";
import type { AppNoticeDialogState, MemoView, MobileBottomNavItem } from "@/lib/app-helpers";
import { importDesktopScreenshot, type DesktopScreenshotPayload } from "@/lib/desktop-screenshot-import";
import { importDesktopShare, type DesktopSharePayload } from "@/lib/desktop-share-import";
import { putLocalMemo } from "@/lib/local-mirror";
import { isMarkdownFile, readMarkdownFile } from "@/lib/markdown-file-import";
import { isHtmlFile, readHtmlFile } from "@/lib/html-file-import";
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
  noteWindowCommandRef: MutableRefObject<(command: string) => boolean>;
  setTemplatesOpen: Dispatch<SetStateAction<boolean>>;
  setMobileBottomNavActive: Dispatch<SetStateAction<MobileBottomNavItem>>;
  setPendingWeChatShareCount: Dispatch<SetStateAction<number>>;
  setSharedFileImportsInProgress: Dispatch<SetStateAction<number>>;
  setWeChatImportsInProgress: Dispatch<SetStateAction<number>>;
  setWeChatImportFailureId: Dispatch<SetStateAction<string | null>>;
  setAppNoticeDialog: Dispatch<SetStateAction<AppNoticeDialogState | null>>;
  revealCreatedMemo: (memo: MemoDetail) => void;
  createMemoMutate: (input: { notebookId: string; title: string; contentJson?: TiptapDoc; contentMarkdown: string; tags: string[] }) => void;
  createMemoMutateAsync: (input: { notebookId: string; title: string; contentJson?: TiptapDoc; contentMarkdown: string; tags: string[] }) => Promise<unknown>;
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
  noteWindowCommandRef,
  setTemplatesOpen,
  setMobileBottomNavActive,
  setPendingWeChatShareCount,
  setSharedFileImportsInProgress,
  setWeChatImportsInProgress,
  setWeChatImportFailureId,
  setAppNoticeDialog,
  revealCreatedMemo,
  createMemoMutate,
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
      await createMemoMutateAsync({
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
      createMemoMutate({ notebookId, title, contentMarkdown: payload.content, tags: [] });
    });
    return () => {
      removeCommandListener();
      removeWeChatListener();
      removeMarkdownListener();
      removeScreenshotListener();
    };
  }, [
    createMemoMutate,
    defaultMemoNotebookId,
    handleCreateMemo,
    handleCreateNotebook,
    handleGlobalSearch,
    handleOpenLinkedMemo,
    noteWindowCommandRef,
    notebooks,
    runQueuedSync,
    selectedNotebookId,
    toggleDesktopFocusMode,
  ]);

  return {
    handleImportMarkdownFiles,
  };
}
