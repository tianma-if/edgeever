import type { MemoView } from "./app-helpers";

export type MemoNotebookViewSync = {
  notebookId: string;
  memoId: string;
};

/**
 * Decides whether the notebook filter view has to follow a note that just moved
 * to another notebook. Without this the note drops out of the filtered list and
 * the editor jumps to another note (or to the empty state).
 */
export const resolveMemoNotebookViewSync = ({
  memoView,
  selectedNotebookId,
  selectedNotebookScopeIds,
  search,
  selectedTag,
  memoId,
  notebookId,
}: {
  memoView: MemoView;
  selectedNotebookId: string | null;
  selectedNotebookScopeIds: string[] | null;
  search: string;
  selectedTag: string | null;
  memoId: string;
  notebookId: string;
}): MemoNotebookViewSync | null => {
  // Only the plain notebook list is defined by the notebook filter: trash,
  // shared, tag and search lists are not driven by it.
  if (memoView !== "notebook" || !selectedNotebookId) return null;
  if (search.trim() || selectedTag) return null;
  // The note stays listed while its notebook is still inside the shown scope.
  const listed = notebookId === selectedNotebookId || Boolean(selectedNotebookScopeIds?.includes(notebookId));
  if (listed) return null;
  return { notebookId, memoId };
};
