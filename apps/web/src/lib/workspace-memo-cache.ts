import type { QueryClient } from "@tanstack/react-query";
import {
  createExcerpt,
  docToText,
  getDiagramSummary,
  getInfographicSummary,
  getPosterSummary,
  getWhiteboardSummary,
  getTableSummary,
  resolveMemoContentDoc,
  type MemoDetail,
  type MemoSummary,
  type Notebook,
} from "@edgeever/shared";
import type { MemoView } from "@/lib/app-helpers";
import { updateMemoSummaryInLists, type MemoListQueryData } from "@/lib/memo-list-cache";

export type ListNotebooksQueryData = {
  notebooks: Notebook[];
};

export type MemoRemovalCacheSnapshot = {
  previousMemoLists: Array<[readonly unknown[], MemoListQueryData | undefined]>;
  previousMemoDetails: Array<[readonly unknown[], { memo: MemoDetail } | undefined]>;
  previousNotebooks: ListNotebooksQueryData | undefined;
};

export type TrashClearCacheSnapshot = Pick<MemoRemovalCacheSnapshot, "previousMemoLists" | "previousMemoDetails">;

export const memoDetailQueryKey = (memoId: string, view: MemoView) => ["memo", memoId, view] as const;

export const memoToSummary = (memo: MemoDetail): MemoSummary => ({
  id: memo.id,
  ...(memo.rowPage ? { rowPage: memo.rowPage } : {}),
  notebookId: memo.notebookId,
  title: memo.title,
  excerpt: memo.excerpt || createExcerpt(memo.contentText || docToText(resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown))),
  ...getDiagramSummary(memo.contentMarkdown),
  ...getInfographicSummary(memo.contentMarkdown),
  ...getPosterSummary(memo.contentMarkdown),
  ...getWhiteboardSummary(memo.contentMarkdown),
  ...getTableSummary(memo.contentMarkdown),
  tags: memo.tags,
  isPinned: memo.isPinned,
  isArchived: memo.isArchived,
  isDeleted: memo.isDeleted,
  revision: memo.revision,
  createdAt: memo.createdAt,
  updatedAt: memo.updatedAt,
  deletedAt: memo.deletedAt,
});

export const cacheMemoDetail = (queryClient: QueryClient, memo: MemoDetail, view: MemoView = memo.isDeleted ? "trash" : "notebook") => {
  queryClient.setQueryData(memoDetailQueryKey(memo.id, view), { memo });
};

export const evictIdleMemoDetails = (queryClient: QueryClient, keepMemoId: string | null) => {
  queryClient.removeQueries({
    predicate: (query) => {
      const [kind, memoId] = query.queryKey;
      return kind === "memo" && typeof memoId === "string" && memoId !== keepMemoId;
    },
  });
};

export const collectMemoSummariesFromCache = (queryClient: QueryClient, memoIds: Set<string>) => {
  const summaries = new Map<string, MemoSummary>();

  for (const [, current] of queryClient.getQueriesData<MemoListQueryData>({ queryKey: ["memos"] })) {
    for (const page of current?.pages ?? []) {
      for (const memo of page.memos) {
        if (memoIds.has(memo.id) && !summaries.has(memo.id)) {
          summaries.set(memo.id, memo);
        }
      }
    }
  }

  for (const [, current] of queryClient.getQueriesData<{ memo: MemoDetail }>({ queryKey: ["memo"] })) {
    if (current?.memo && memoIds.has(current.memo.id) && !summaries.has(current.memo.id)) {
      summaries.set(current.memo.id, memoToSummary(current.memo));
    }
  }

  return Array.from(summaries.values());
};

export const removeMemoSummariesFromLists = (queryClient: QueryClient, memoIds: Set<string>) => {
  queryClient.setQueriesData<MemoListQueryData>({ queryKey: ["memos"] }, (current) => {
    if (!current) {
      return current;
    }

    let changed = false;
    const pages = current.pages.map((page) => {
      const memos = page.memos.filter((memo) => !memoIds.has(memo.id));

      if (memos.length === page.memos.length) {
        return page;
      }

      changed = true;
      return {
        ...page,
        memos,
        totalCount: Math.max(0, page.totalCount - (page.memos.length - memos.length)),
      };
    });

    return changed ? { ...current, pages } : current;
  });
};

export const clearTrashMemoLists = (queryClient: QueryClient) => {
  for (const [queryKey, current] of queryClient.getQueriesData<MemoListQueryData>({ queryKey: ["memos", "trash"] })) {
    if (!current) {
      continue;
    }

    queryClient.setQueryData(queryKey, {
      ...current,
      pages: current.pages.map((page) => ({ ...page, memos: [], totalCount: 0, nextCursor: null })),
    });
  }
};

export const snapshotTrashClearCache = (queryClient: QueryClient): TrashClearCacheSnapshot => ({
  previousMemoLists: queryClient.getQueriesData<MemoListQueryData>({ queryKey: ["memos"] }),
  previousMemoDetails: queryClient.getQueriesData<{ memo: MemoDetail }>({ queryKey: ["memo"] }),
});

export const restoreTrashClearCache = (queryClient: QueryClient, snapshot: TrashClearCacheSnapshot) => {
  for (const [queryKey, data] of snapshot.previousMemoLists) {
    queryClient.setQueryData(queryKey, data);
  }
  for (const [queryKey, data] of snapshot.previousMemoDetails) {
    queryClient.setQueryData(queryKey, data);
  }
};

const adjustNotebookMemoCounts = (queryClient: QueryClient, deltasByNotebook: ReadonlyMap<string, number>) => {
  if (deltasByNotebook.size === 0) {
    return;
  }

  queryClient.setQueryData<ListNotebooksQueryData>(["notebooks"], (current) =>
    current
      ? {
          notebooks: current.notebooks.map((notebook) => {
            const delta = deltasByNotebook.get(notebook.id) ?? 0;
            return delta !== 0 ? { ...notebook, memoCount: Math.max(0, notebook.memoCount + delta) } : notebook;
          }),
        }
      : current
  );
};

export const decrementNotebookMemoCounts = (queryClient: QueryClient, removedMemos: MemoSummary[]) => {
  if (removedMemos.length === 0) {
    return;
  }

  const deltasByNotebook = new Map<string, number>();

  for (const memo of removedMemos) {
    if (memo.isDeleted) {
      continue;
    }

    deltasByNotebook.set(memo.notebookId, (deltasByNotebook.get(memo.notebookId) ?? 0) - 1);
  }

  adjustNotebookMemoCounts(queryClient, deltasByNotebook);
};

/** Optimistically shifts notebook memo counts when an active note moves between notebooks. */
export const moveNotebookMemoCount = (queryClient: QueryClient, fromNotebookId: string, toNotebookId: string) => {
  if (!fromNotebookId || !toNotebookId || fromNotebookId === toNotebookId) {
    return;
  }

  adjustNotebookMemoCounts(
    queryClient,
    new Map([
      [fromNotebookId, -1],
      [toNotebookId, 1],
    ]),
  );
};

/** Updates cached detail, list summaries, and sidebar notebook counts after saving a note in an editor. */
export const applySavedMemoToWorkspaceCache = ({
  queryClient,
  memo,
  previousMemo,
  memoView,
  onNotebookMoved,
  optimisticNotebookCounts = true,
}: {
  queryClient: QueryClient;
  memo: MemoDetail;
  previousMemo: Pick<MemoDetail, "id" | "notebookId"> | null;
  memoView: MemoView;
  optimisticNotebookCounts?: boolean;
  onNotebookMoved?: (moved: { id: string; notebookId: string }) => void;
}) => {
  const movedNotebook = Boolean(
    previousMemo && memo.id === previousMemo.id && memo.notebookId !== previousMemo.notebookId,
  );
  cacheMemoDetail(queryClient, memo, memoView);
  updateMemoSummaryInLists(queryClient, memoToSummary(memo));
  if (movedNotebook && previousMemo) {
    if (optimisticNotebookCounts && !memo.isDeleted) {
      moveNotebookMemoCount(queryClient, previousMemo.notebookId, memo.notebookId);
    }
    onNotebookMoved?.({ id: memo.id, notebookId: memo.notebookId });
  }
  return movedNotebook;
};

/** Invalidates list and notebook queries after a note save, refetching active notebooks when moved. */
export const invalidateSavedMemoWorkspaceQueries = (
  queryClient: QueryClient,
  {
    movedNotebook,
    extraInvalidations = [],
  }: {
    movedNotebook: boolean;
    extraInvalidations?: Array<Promise<unknown>>;
  },
) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
    queryClient.invalidateQueries({
      queryKey: ["notebooks"],
      refetchType: movedNotebook ? "active" : "inactive",
    }),
    ...extraInvalidations,
  ]);

export const snapshotMemoRemovalCache = (
  queryClient: QueryClient,
  detailQueryKey: readonly unknown[] = ["memo"],
): MemoRemovalCacheSnapshot => ({
  previousMemoLists: queryClient.getQueriesData<MemoListQueryData>({ queryKey: ["memos"] }),
  previousMemoDetails: queryClient.getQueriesData<{ memo: MemoDetail }>({ queryKey: detailQueryKey }),
  previousNotebooks: queryClient.getQueryData<ListNotebooksQueryData>(["notebooks"]),
});

export const applyMemoRemovalToCache = (queryClient: QueryClient, memoIds: Set<string>) => {
  const removedMemos = collectMemoSummariesFromCache(queryClient, memoIds);
  removeMemoSummariesFromLists(queryClient, memoIds);
  decrementNotebookMemoCounts(queryClient, removedMemos);
};

export const restoreMemoRemovalCache = (queryClient: QueryClient, snapshot: MemoRemovalCacheSnapshot) => {
  for (const [queryKey, data] of snapshot.previousMemoLists) {
    queryClient.setQueryData(queryKey, data);
  }
  for (const [queryKey, data] of snapshot.previousMemoDetails) {
    queryClient.setQueryData(queryKey, data);
  }
  queryClient.setQueryData(["notebooks"], snapshot.previousNotebooks);
};

export const getAdjacentMemoIdAfterRemoval = (memos: MemoSummary[], removedMemoIds: Set<string>, anchorMemoId: string) => {
  const anchorIndex = memos.findIndex((memo) => memo.id === anchorMemoId);

  if (anchorIndex < 0) {
    return null;
  }

  for (let index = anchorIndex + 1; index < memos.length; index++) {
    const memoId = memos[index]?.id;
    if (memoId && !removedMemoIds.has(memoId)) {
      return memoId;
    }
  }

  for (let index = anchorIndex - 1; index >= 0; index--) {
    const memoId = memos[index]?.id;
    if (memoId && !removedMemoIds.has(memoId)) {
      return memoId;
    }
  }

  return null;
};
