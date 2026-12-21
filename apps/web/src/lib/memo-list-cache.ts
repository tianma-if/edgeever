import type { MemoFilterMode, MemoSortMode, MemoView } from "./app-helpers";
import type { QueryClient } from "@tanstack/react-query";
import { compareMemoTitleOrder } from "@edgeever/shared/memo-title";
import { type MemoSummary } from "@edgeever/shared";
import { isNativeDesktopRuntime } from "./runtime";

// The cache update routines below also read these positional fields.
export const memoListQueryKey = (input: {
  view: MemoView;
  notebookId: string | null;
  search: string;
  filter: MemoFilterMode;
  sort: MemoSortMode;
  notebookIds: string[];
  tag: string | null;
  scope?: "all-notes";
  hiddenNotebookIds?: string[];
  hideRowPages: boolean;
}) => [
  "memos", input.view, input.notebookId, input.search, input.filter, input.sort,
  input.notebookIds, input.tag, input.scope, input.scope ? input.hiddenNotebookIds : undefined, input.hideRowPages,
];

export type MemoListQueryData = {
  pages: Array<{
    memos: MemoSummary[];
    totalCount: number;
    nextCursor: string | null;
  }>;
  pageParams: unknown[];
};

const memoMatchesFilter = (memo: MemoSummary, filterMode: unknown) => {
  if (filterMode === "tagged") {
    return memo.tags.length > 0;
  }

  if (filterMode === "untagged") {
    return memo.tags.length === 0;
  }

  if (filterMode === "pinned") {
    return memo.isPinned;
  }

  return true;
};

const memoMatchesStaticListConstraints = (memo: MemoSummary, queryKey: readonly unknown[]) => {
  const [, view, notebookId, , filterMode] = queryKey;
  const notebookIds = Array.isArray(queryKey[6]) ? queryKey[6] : [];
  const tag = typeof queryKey[7] === "string" ? queryKey[7].trim().toLocaleLowerCase() : "";
  const excludedIds = queryKey[9];
  if (queryKey[8] === "all-notes" && Array.isArray(excludedIds) && excludedIds.includes(memo.notebookId)) return false;
  if (view === "shared") {
    return false;
  }
  const memoView = view === "trash" ? "trash" : "notebook";

  if ((memoView === "trash") !== memo.isDeleted) {
    return false;
  }

  if (
    memoView === "notebook" &&
    typeof notebookId === "string" &&
    notebookId &&
    !(notebookIds.length > 0 ? notebookIds.includes(memo.notebookId) : memo.notebookId === notebookId)
  ) {
    return false;
  }

  if (tag && !memo.tags.some((memoTag) => memoTag.toLocaleLowerCase() === tag)) {
    return false;
  }

  return memoMatchesFilter(memo, filterMode);
};

const hasSearchConstraint = (queryKey: readonly unknown[]) =>
  typeof queryKey[3] === "string" && queryKey[3].trim().length > 0;

const comparePinned = (left: MemoSummary, right: MemoSummary) => Number(right.isPinned) - Number(left.isPinned);

const compareTitleMemoSummaries = (left: MemoSummary, right: MemoSummary, sortMode: "title-asc" | "title-desc", prioritizePinned: boolean) => {
  if (prioritizePinned && left.isPinned !== right.isPinned) return comparePinned(left, right);
  return compareMemoTitleOrder(left, right, sortMode);
};

export const sortTitleMemoSummaries = (memos: MemoSummary[], sortMode: "title-asc" | "title-desc", prioritizePinned = true) =>
  [...memos].sort((left, right) => compareTitleMemoSummaries(left, right, sortMode, prioritizePinned));

const sortMemoSummariesForList = (memos: MemoSummary[], queryKey: readonly unknown[]) => {
  const sortMode = queryKey[5];
  const prioritizePinned = queryKey[1] !== "trash";
  if ((sortMode === "title-asc" || sortMode === "title-desc")) {
    return sortTitleMemoSummaries(memos, sortMode, prioritizePinned);
  }
  const sorted = [...memos];

  if (sortMode === "created-desc") {
    return sorted.sort((left, right) =>
      (prioritizePinned ? comparePinned(left, right) : 0)
      || Date.parse(right.createdAt) - Date.parse(left.createdAt)
      || right.id.localeCompare(left.id)
    );
  }

  if (sortMode === "created-asc") {
    return sorted.sort((left, right) =>
      (prioritizePinned ? comparePinned(left, right) : 0)
      || Date.parse(left.createdAt) - Date.parse(right.createdAt)
      || left.id.localeCompare(right.id)
    );
  }

  if (sortMode === "updated-asc") {
    return sorted.sort((left, right) =>
      (prioritizePinned ? comparePinned(left, right) : 0)
      || Date.parse(left.updatedAt) - Date.parse(right.updatedAt)
      || left.id.localeCompare(right.id)
    );
  }

  return sorted.sort((left, right) =>
    comparePinned(left, right) || Date.parse(right.updatedAt) - Date.parse(left.updatedAt) || right.id.localeCompare(left.id)
  );
};

const deduplicateMemoSummaries = (memos: MemoSummary[]) => {
  const uniqueMemos = new Map<string, MemoSummary>();

  for (const memo of memos) {
    uniqueMemos.set(memo.id, memo);
  }

  return Array.from(uniqueMemos.values());
};

const reflowMemoListPages = (current: MemoListQueryData, memos: MemoSummary[], totalCount: number) => {
  let offset = 0;

  return {
    ...current,
    pages: current.pages.map((page) => {
      const pageSize = page.memos.length;
      const nextPageMemos = memos.slice(offset, offset + pageSize);
      offset += pageSize;

      return {
        ...page,
        memos: nextPageMemos,
        totalCount,
      };
    }),
  };
};

const rewindDesktopTitleCursor = (
  next: MemoListQueryData,
  before: MemoSummary[],
  queryKey: readonly unknown[],
  replacement: (memo: MemoSummary) => MemoSummary | null,
) => {
  const sortMode = queryKey[5];
  if (!isNativeDesktopRuntime() || (sortMode !== "title-asc" && sortMode !== "title-desc")) return next;
  const cursor = next.pages.at(-1)?.nextCursor;
  const offset = Number(cursor);
  if (cursor == null || !Number.isSafeInteger(offset) || offset <= 0) return next;

  // The offset marks a conservative source prefix. Cached tail notes beyond
  // it must not rewind it again on each subsequent title edit.
  const prioritizePinned = queryKey[1] !== "trash";
  const prefix = sortTitleMemoSummaries(deduplicateMemoSummaries(before), sortMode, prioritizePinned).slice(0, offset);
  const boundary = prefix.at(-1);
  if (!boundary) return next;
  const seen = new Set<string>();
  let removed = 0;
  for (const previous of prefix) {
    const memo = replacement(previous);
    if (!memo || seen.has(memo.id)) { removed++; continue; }
    seen.add(memo.id);
    if (compareTitleMemoSummaries(memo, boundary, sortMode, prioritizePinned) > 0) removed++;
  }
  if (!removed) return next;
  return {
    ...next,
    pages: next.pages.map((page, index) => index === next.pages.length - 1
      ? { ...page, nextCursor: String(Math.max(0, offset - removed)) }
      : page),
  };
};

export const remapMemoIdsInLists = (
  queryClient: QueryClient,
  memoIdMappings: ReadonlyMap<string, string>,
) => {
  if (memoIdMappings.size === 0) {
    return;
  }

  for (const [queryKey, current] of queryClient.getQueriesData<MemoListQueryData>({ queryKey: ["memos"] })) {
    if (!current) {
      continue;
    }

    const flatMemos = current.pages.flatMap((page) => page.memos);
    let changed = false;
    const remappedMemos = flatMemos.map((memo) => {
      const nextId = memoIdMappings.get(memo.id);
      if (!nextId || nextId === memo.id) {
        return memo;
      }

      changed = true;
      return { ...memo, id: nextId };
    });

    if (!changed) {
      continue;
    }

    const nextMemos = deduplicateMemoSummaries(remappedMemos);
    const removed = remappedMemos.length - nextMemos.length;
    const currentTotalCount = current.pages[0]?.totalCount ?? flatMemos.length;
    const totalCount = Math.max(nextMemos.length, currentTotalCount - removed);

    queryClient.setQueryData(
      queryKey,
      rewindDesktopTitleCursor(
        reflowMemoListPages(current, sortMemoSummariesForList(nextMemos, queryKey), totalCount),
        flatMemos, queryKey, memo => {
          const id = memoIdMappings.get(memo.id);
          return id && id !== memo.id ? { ...memo, id } : memo;
        },
      ),
    );
  }
};

export const updateMemoSummaryInLists = (queryClient: QueryClient, summary: MemoSummary) =>
  mergeMemoSummaryInLists(queryClient, summary, "mutation");

export const refreshMemoSummaryInLists = (queryClient: QueryClient, summary: MemoSummary) =>
  mergeMemoSummaryInLists(queryClient, summary, "detail");

const mergeMemoSummaryInLists = (
  queryClient: QueryClient, summary: MemoSummary, source: "mutation" | "detail",
) => {
  for (const [queryKey, current] of queryClient.getQueriesData<MemoListQueryData>({ queryKey: ["memos"] })) {
    if (!current) {
      continue;
    }

    const flatMemos = current.pages.flatMap((page) => page.memos);
    const existingMemo = flatMemos.find((item) => item.id === summary.id);
    if (!existingMemo && summary.rowPage && queryKey[10] === true) continue;
    const matchesStaticConstraints = memoMatchesStaticListConstraints(summary, queryKey);
    const currentTotalCount = current.pages[0]?.totalCount ?? flatMemos.length;

    if (existingMemo) {
      const nextMemos = matchesStaticConstraints
        ? deduplicateMemoSummaries(flatMemos.map((item) => (item.id === summary.id ? { ...item, ...summary } : item)))
        : deduplicateMemoSummaries(flatMemos.filter((item) => item.id !== summary.id));
      const totalCount = matchesStaticConstraints ? currentTotalCount : Math.max(0, currentTotalCount - 1);

      const next = reflowMemoListPages(current, sortMemoSummariesForList(nextMemos, queryKey), totalCount);
      const titleChanged = existingMemo.title !== summary.title;
      const becameUnpinned = queryKey[1] !== "trash" && existingMemo.isPinned && !summary.isPinned;
      queryClient.setQueryData(queryKey, titleChanged || becameUnpinned || summary.updatedAt < existingMemo.updatedAt || !matchesStaticConstraints
        ? rewindDesktopTitleCursor(next, flatMemos, queryKey, memo => memo.id === summary.id ? (matchesStaticConstraints ? summary : null) : memo)
        : next);
      continue;
    }

    // A detail read may come from an unloaded page already included in the total.
    if (source === "detail" && current.pages.at(-1)?.nextCursor != null) continue;

    // A summary does not contain the complete note body, so it cannot reliably
    // decide whether a newly seen note matches a server-side full-text search.
    if (!matchesStaticConstraints || hasSearchConstraint(queryKey)) {
      continue;
    }

    const [firstPage, ...restPages] = current.pages;
    const sortAcrossLoadedPages = isNativeDesktopRuntime() && restPages.length > 0
      && (queryKey[5] === "title-asc" || queryKey[5] === "title-desc");
    const firstPageMemos = deduplicateMemoSummaries([summary, ...(firstPage?.memos ?? [])]);
    const nextFirstPage = firstPage
      ? {
          ...firstPage,
          memos: sortAcrossLoadedPages ? firstPageMemos : sortMemoSummariesForList(firstPageMemos, queryKey),
          totalCount: firstPage.totalCount + 1,
        }
      : { memos: [summary], totalCount: 1, nextCursor: null };

    const next = { ...current, pages: [nextFirstPage, ...restPages] };
    queryClient.setQueryData(queryKey, sortAcrossLoadedPages
      ? reflowMemoListPages(next, sortMemoSummariesForList(deduplicateMemoSummaries([summary, ...flatMemos]), queryKey), nextFirstPage.totalCount)
      : next);
  }
};
