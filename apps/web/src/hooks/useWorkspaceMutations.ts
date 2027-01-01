import { type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { useMutation, type QueryClient } from "@tanstack/react-query";
import type { i18n as I18nInstance, TFunction } from "i18next";
import {
  createDefaultDiagramDocument,
  createDefaultInfographicDocument,
  createStarterTableDocument,
  createWhiteboardDocument,
  diagramFallbackMarkdown,
  getBrowserTimeZone,
  getNotebookDescendantIds,
  hasPosterDocumentMarker,
  infographicFallbackMarkdown,
  markdownToDoc,
  parseDiagramDocument,
  parseInfographicDocument,
  parseTableDocument,
  parseWhiteboardDocument,
  posterFallbackMarkdown,
  serializeDiagramDocument,
  serializeInfographicDocument,
  serializePosterDocument,
  serializeTableDocument,
  serializeWhiteboardDocument,
  tableFallbackMarkdown,
  whiteboardFallbackMarkdown,
  type MemoDetail,
  type MemoSummary,
  type MemoTemplate as SavedMemoTemplate,
  type Notebook,
  type NotebookUpdateInput,
  type NoteCreateKind,
} from "@edgeever/shared";
import { api, ApiRequestError } from "@/lib/api";
import {
  planNotebookMoveUpdates,
  type AppNoticeDialogState,
  type MemoDeleteConfirmation,
  type MemoFilterMode,
  type MemoView,
  type MobileBottomNavItem,
  type NotebookDropPosition,
  type NotebookMoveUpdate,
  type NotebookNameDialogState,
  type NotebookSortMode,
  type Pane,
} from "@/lib/app-helpers";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import { putLocalMemo, putLocalNotebook } from "@/lib/local-mirror";
import { updateMemoSummaryInLists } from "@/lib/memo-list-cache";
import {
  openStandaloneMobileEditor,
  requiresRemoteMemoForStandaloneMobileEditor,
  shouldUseStandaloneMobileEditor,
} from "@/lib/mobile-editor";
import type { EdgeEverRepository } from "@/lib/repository";
import { notifyRepositoryMutation } from "@/lib/repository-events";
import { cacheMemoDetail, memoToSummary } from "@/lib/workspace-memo-cache";
import { isDesktopViewport } from "@/lib/workspace-shell";
import { useNotebookSelectionReconciliation } from "./useNotebookSelectionReconciliation";
import { useWorkspaceMemoRemoval } from "./useWorkspaceMemoRemoval";
import type { WorkspaceRightView } from "./useWorkspaceRouteSync";

type UseWorkspaceMutationsParams = {
  repository: EdgeEverRepository;
  queryClient: QueryClient;
  localDataScope: string;
  notebooks: Notebook[];
  notebooksQueryReadyData: Notebook[] | undefined;
  memos: MemoSummary[];
  openMemoDetail: MemoDetail | undefined;
  selectedMemo: MemoDetail | null;
  selectedMemoId: string | null;
  selectedNotebookId: string | null;
  createMemoNotebookId: string | null;
  memoView: MemoView;
  activePane: Pane;
  listScope: string | undefined;
  notebookNameDialog: NotebookNameDialogState | null;
  memoDeleteConfirmation: MemoDeleteConfirmation | null;
  pendingEditorSaveRef: MutableRefObject<(() => Promise<boolean>) | null>;
  creatingMemoSelectionRef: MutableRefObject<boolean>;
  createMemoInFlightRef: MutableRefObject<boolean>;
  pendingCreatedMemoIdRef: MutableRefObject<string | null>;
  pendingQuickSwitcherMemoIdRef: MutableRefObject<string | null>;
  clearPendingMemoSelection: () => void;
  clearMemoSelection: () => void;
  clearPendingCreatedMemo: () => void;
  markUserUrlNavigation: () => void;
  setSelectedTag: Dispatch<SetStateAction<string | null>>;
  setSelectedNotebookId: Dispatch<SetStateAction<string | null>>;
  setSelectedMemoId: Dispatch<SetStateAction<string | null>>;
  setActivePane: Dispatch<SetStateAction<Pane>>;
  setRightView: Dispatch<SetStateAction<WorkspaceRightView>>;
  setMemoView: Dispatch<SetStateAction<MemoView>>;
  setSearch: Dispatch<SetStateAction<string>>;
  setMemoFilterMode: Dispatch<SetStateAction<MemoFilterMode>>;
  setCreatedMemoEditId: Dispatch<SetStateAction<string | null>>;
  setTemplatesOpen: Dispatch<SetStateAction<boolean>>;
  setMobileBottomNavActive: Dispatch<SetStateAction<MobileBottomNavItem>>;
  setNotebookNameDialog: Dispatch<SetStateAction<NotebookNameDialogState | null>>;
  setNotebookDeleteConfirmation: Dispatch<SetStateAction<Notebook | null>>;
  setMemoDeleteConfirmation: Dispatch<SetStateAction<MemoDeleteConfirmation | null>>;
  setEmptyTrashConfirmationOpen: Dispatch<SetStateAction<boolean>>;
  setAppNoticeDialog: Dispatch<SetStateAction<AppNoticeDialogState | null>>;
  i18n: I18nInstance;
  t: TFunction;
};

export function useWorkspaceMutations({
  repository,
  queryClient,
  localDataScope,
  notebooks,
  notebooksQueryReadyData,
  memos,
  openMemoDetail,
  selectedMemo,
  selectedMemoId,
  selectedNotebookId,
  createMemoNotebookId,
  memoView,
  activePane,
  listScope,
  notebookNameDialog,
  memoDeleteConfirmation,
  pendingEditorSaveRef,
  creatingMemoSelectionRef,
  createMemoInFlightRef,
  pendingCreatedMemoIdRef,
  pendingQuickSwitcherMemoIdRef,
  clearPendingMemoSelection,
  clearMemoSelection,
  clearPendingCreatedMemo,
  markUserUrlNavigation,
  setSelectedTag,
  setSelectedNotebookId,
  setSelectedMemoId,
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
}: UseWorkspaceMutationsParams) {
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
          notebooks: current.notebooks.map((book) => (book.id === data.notebook.id
            ? { ...book, hiddenFromAllNotes: data.notebook.hiddenFromAllNotes }
            : book)),
        }));
      }
      await queryClient.invalidateQueries({ queryKey: ["notebooks"] });
    },
  });

  const moveNotebooksMutation = useMutation({
    networkMode: "always",
    mutationFn: async (updates: readonly NotebookMoveUpdate[]) => {
      for (const update of updates) {
        await repository.updateNotebook(update.notebookId, update.payload);
      }
    },
    onMutate: async (updates) => {
      await queryClient.cancelQueries({ queryKey: ["notebooks"] });
      const previous = queryClient.getQueryData<{ notebooks: Notebook[] }>(["notebooks"]);
      const updateById = new Map(updates.map((update) => [update.notebookId, update.payload]));
      queryClient.setQueryData<{ notebooks: Notebook[] }>(["notebooks"], (current) => current && ({
        notebooks: current.notebooks.map((book) => {
          const patch = updateById.get(book.id);
          return patch ? { ...book, ...patch } : book;
        }),
      }));
      return { previous };
    },
    onError: (_error, _updates, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["notebooks"], context.previous);
      }
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["notebooks"] });
    },
  });

  const deleteNotebookMutation = useMutation({
    networkMode: "always",
    mutationFn: async (notebookId: string) => {
      const notebookIds = new Set(getNotebookDescendantIds(notebooks, notebookId));
      const openMemo = openMemoDetail;
      if (openMemo && notebookIds.has(openMemo.notebookId) && pendingEditorSaveRef.current
        && !await pendingEditorSaveRef.current()) {
        throw new Error("Could not save the open note before deleting its notebook");
      }
      await repository.trashNotebook(notebookId);
      return notebookIds;
    },
    onSuccess: async (deletedNotebookIds) => {
      const activeMemo = openMemoDetail ?? memos.find((memo) => memo.id === selectedMemoId);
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
    notebooks: !createNotebookMutation.isPending ? notebooksQueryReadyData : undefined,
    selectedNotebookId,
    setSelectedNotebookId,
    setSelectedMemoId,
    clearMemoSelection,
  });

  const isStructuredNoteMarkdown = (contentMarkdown: string) => Boolean(
    parseDiagramDocument(contentMarkdown)
    || parseTableDocument(contentMarkdown)
    || parseInfographicDocument(contentMarkdown)
    || parseWhiteboardDocument(contentMarkdown)
    || hasPosterDocumentMarker(contentMarkdown),
  );

  const revealCreatedMemo = (memo: MemoDetail) => {
    const targetNotebookId = memo.notebookId;
    const isStructuredNote = isStructuredNoteMarkdown(memo.contentMarkdown);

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

    if (
      shouldUseStandaloneMobileEditor({
        mobileViewport: !isDesktopViewport(),
        desktopRuntime: Boolean(window.edgeeverDesktop?.isAvailable),
      }) && !isStructuredNote
    ) {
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
      try {
        await putLocalMemo(localDataScope, data.memo);
      } finally {
        // The note exists on the server even if this device cannot store it.
        if (requiresRemoteMemo) notifyRepositoryMutation(localDataScope, { type: "note.created", note: data.memo });
      }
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
    mutationFn: (input: { name: string; memoId: string }) => repository.createTemplate(input),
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
      try {
        await putLocalMemo(localDataScope, data.memo);
      } finally {
        if (requiresRemoteMemo) notifyRepositoryMutation(localDataScope, {
          type: "note.created",
          note: data.memo,
          origin: { kind: "template", templateId: input.templateId },
        });
      }
      return data;
    },
    onSuccess: (data) => {
      const targetNotebookId = data.memo.notebookId;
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
      const isStructuredNote = isStructuredNoteMarkdown(data.memo.contentMarkdown);
      markUserUrlNavigation();
      setRightView("editor");
      setCreatedMemoEditId(isStructuredNote ? null : data.memo.id);
      setSelectedMemoId(data.memo.id);
      setActivePane("editor");
      if (
        shouldUseStandaloneMobileEditor({
          mobileViewport: !isDesktopViewport(),
          desktopRuntime: Boolean(window.edgeeverDesktop?.isAvailable),
        }) && !isStructuredNote
      ) {
        openStandaloneMobileEditor(data.memo.id);
      }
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
          : current,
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
    memos,
    onDeletingMemoIds: (deletedMemoIds) => {
      if (pendingCreatedMemoIdRef.current && deletedMemoIds.has(pendingCreatedMemoIdRef.current)) {
        clearPendingCreatedMemo();
      }
      setCreatedMemoEditId((current) => (current && deletedMemoIds.has(current) ? null : current));
    },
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
        { onSuccess: () => setNotebookNameDialog(null) },
      );
      return;
    }

    if (trimmedName === notebookNameDialog.notebook.name) {
      setNotebookNameDialog(null);
      return;
    }

    updateNotebookMutation.mutate(
      { notebookId: notebookNameDialog.notebook.id, payload: { name: trimmedName } },
      { onSuccess: () => setNotebookNameDialog(null) },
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

  const handleSaveAsTemplate = async (memo: MemoDetail, name: string) => {
    await saveTemplateMutation.mutateAsync({ name, memoId: memo.id });
  };

  const handleUseSavedTemplate = (template: SavedMemoTemplate) => {
    if (!createMemoNotebookId || memoView === "trash") return;
    useTemplateMutation.mutate({
      templateId: template.id,
      notebookId: createMemoNotebookId,
      locale: i18n.resolvedLanguage,
    });
  };

  const handleMoveNotebook = (
    notebookId: string,
    targetNotebookId: string,
    position: NotebookDropPosition,
    options?: { fromSortMode?: NotebookSortMode },
  ) => {
    const updates = planNotebookMoveUpdates(
      notebooks,
      notebookId,
      targetNotebookId,
      position,
      options?.fromSortMode ?? "custom",
    );
    if (updates.length === 0) {
      return;
    }

    moveNotebooksMutation.mutate(updates);
  };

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

  return {
    createNotebookMutation,
    updateNotebookMutation,
    deleteNotebookMutation,
    revealCreatedMemo,
    createMemoMutation,
    createTemplateMutation,
    deleteTemplateMutation,
    updateTemplateMutation,
    mergeMutation,
    duplicateMemoMutation,
    moveMemosMutation,
    pinMemosMutation,
    deleteMemosMutation,
    deleteMemoMutation,
    emptyTrashMutation,
    restoreMemoMutation,
    handleCreateNotebook,
    handleRenameNotebook,
    handleToggleAllNotes,
    handleSubmitNotebookName,
    handleDeleteNotebook,
    handleCreateMemo,
    handleSaveAsTemplate,
    handleUseSavedTemplate,
    handleMoveNotebook,
    handleDeleteMemoFromList,
    handleConfirmMemoDeletion,
    handleRestoreMemoFromList,
    handleEmptyTrash,
    handleConfirmEmptyTrash,
  };
}
