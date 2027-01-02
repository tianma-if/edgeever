import { useState, type Dispatch, type SetStateAction } from "react";
import i18n from "i18next";
import { getMemoDisplayTitle, hasOnlyUntitledMemos, type MemoSummary, type Notebook } from "@edgeever/shared";
import { api } from "@/lib/api";
import { useIdCopyFeedback } from "@/components/useIdCopyNotice";
import { selectedMemoIdText } from "@/lib/selected-memo-ids";
import {
  getMemoIdsNeedingMove,
  type AppNoticeDialogState,
  type MemoDeleteConfirmation,
  type MemoView,
} from "@/lib/app-helpers";
import type { MarkdownExportProgress } from "@/lib/markdown-export";
import { MarkdownExportMemoryLimitError } from "@/lib/markdown-export-error";

type UseWorkspaceSelectionActionsOptions = {
  memos: MemoSummary[];
  notebooks: Notebook[];
  memoView: MemoView;
  selectedNotebookId: string | null;
  selectedMemoIds: Set<string>;
  selectedMemosInCurrentList: MemoSummary[];
  selectionMoveTargetNotebookId: string;
  clearMemoSelection: () => void;
  setAppNoticeDialog: Dispatch<SetStateAction<AppNoticeDialogState | null>>;
  setMemoDeleteConfirmation: Dispatch<SetStateAction<MemoDeleteConfirmation | null>>;
  moveMemosMutation: {
    isPending: boolean;
    mutate: (payload: { memoIds: string[]; notebookId: string }) => void;
  };
  pinMemosMutation: {
    isPending: boolean;
    mutate: (
      payload: { memoIds: string[]; isPinned: boolean },
      options?: { onSuccess?: () => void },
    ) => void;
  };
  duplicateMemoMutation: {
    isPending: boolean;
    mutate: (payload: { memoId: string; title: string }) => void;
  };
  mergeMutation: {
    isPending: boolean;
    mutate: (payload: { memoIds: string[]; notebookId?: string; title?: string }) => void;
  };
  deleteMemosMutation: {
    isPending: boolean;
    mutate: (payload: { memoIds: string[]; permanent: boolean }) => void;
  };
  deleteMemoMutation: {
    isPending: boolean;
  };
  t: (key: string, options?: Record<string, unknown>) => string;
};

export const useWorkspaceSelectionActions = ({
  memos,
  notebooks,
  memoView,
  selectedNotebookId,
  selectedMemoIds,
  selectedMemosInCurrentList,
  selectionMoveTargetNotebookId,
  clearMemoSelection,
  setAppNoticeDialog,
  setMemoDeleteConfirmation,
  moveMemosMutation,
  pinMemosMutation,
  duplicateMemoMutation,
  mergeMutation,
  deleteMemosMutation,
  deleteMemoMutation,
  t,
}: UseWorkspaceSelectionActionsOptions) => {
  const [isExportingSelectedMemos, setIsExportingSelectedMemos] = useState(false);
  const [selectedMarkdownExportProgress, setSelectedMarkdownExportProgress] = useState<MarkdownExportProgress>({
    completed: 0,
    total: 0,
  });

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
      },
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
      title: selectedMemosInCurrentList.length === selectedMemoIds.size && hasOnlyUntitledMemos(selectedMemosInCurrentList)
        ? t("memoList.mergedTitle", { date: new Date().toLocaleDateString(i18n.language) })
        : undefined,
    });
  };

  const { notice: idsNotice, copy } = useIdCopyFeedback<{ count: number }>();
  const handleCopySelectedMemoIds = () => {
    const text = selectedMemoIdText(selectedMemosInCurrentList, selectedMemoIds.size, t("common.untitledMemo"));
    void copy(text, { count: text === null ? 0 : selectedMemoIds.size });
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
    selectionMoveTargetNotebookId,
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

  return {
    isExportingSelectedMemos,
    handleMoveSelectedMemos,
    handleMoveDraggedMemos,
    handleMoveMemoFromList,
    handleToggleMemoPinned,
    handlePinSelectedMemos,
    handleDuplicateMemo,
    handleMerge,
    handleExportSelectedMemos,
    handleCopySelectedMemoIds,
    idsNotice,
    handleDeleteSelectedMemos,
    selectedPinTarget,
    selectionPinLabel,
    selectionPinTitle,
    canMoveSelectedMemos,
    selectionMoveTitle,
    selectionMergeTitle,
    selectionExportTitle,
    selectionDeleteTitle,
  };
};
