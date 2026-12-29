import type { MemoSummary } from "@edgeever/shared/mobile-native";

export const MOVE_FEEDBACK_AUTO_DISMISS_MS = 4500;

export type SelectionMovePreviousEntry = {
  memoId: string;
  notebookId: string;
};

export type SelectionMoveUndoGroup = {
  notebookId: string;
  memoIds: string[];
};

export type SelectionMoveFeedback = {
  id: number;
  kind: "moved" | "undone";
  count: number;
  notebookName: string;
  undoGroups: SelectionMoveUndoGroup[];
};

/**
 * Returns the shared notebook ID only when all selected memos belong to the
 * exact same notebook; otherwise returns an empty string so mixed-notebook
 * selections do not misleadingly pre-check an arbitrary notebook.
 */
export const resolveCommonSelectionNotebookId = (
  memos: readonly Pick<MemoSummary, "notebookId">[],
): string => {
  if (memos.length === 0) {
    return "";
  }
  const first = memos[0]?.notebookId;
  if (!first) {
    return "";
  }
  return memos.every((memo) => memo.notebookId === first) ? first : "";
};

export const buildSelectionMoveUndoGroups = (
  previousMoves: readonly SelectionMovePreviousEntry[],
  targetNotebookId: string,
): SelectionMoveUndoGroup[] => {
  const byNotebook = new Map<string, string[]>();
  const seenMemoIds = new Set<string>();

  for (const entry of previousMoves) {
    if (!entry.memoId || !entry.notebookId || entry.notebookId === targetNotebookId) {
      continue;
    }
    if (seenMemoIds.has(entry.memoId)) {
      continue;
    }
    seenMemoIds.add(entry.memoId);
    const list = byNotebook.get(entry.notebookId);
    if (list) {
      list.push(entry.memoId);
    } else {
      byNotebook.set(entry.notebookId, [entry.memoId]);
    }
  }

  return Array.from(byNotebook.entries()).map(([notebookId, memoIds]) => ({
    notebookId,
    memoIds,
  }));
};
