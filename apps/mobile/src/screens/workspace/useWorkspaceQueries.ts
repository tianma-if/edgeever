import { useEffect, useMemo } from "react";
import { useInfiniteQuery, useQuery, type QueryClient } from "@tanstack/react-query";
import type { MemoFilterMode, MemoSortMode } from "@edgeever/client/mobile";
import type { useSession } from "../../lib/session";
import { getNotebookScopeIds, type MemoDetail } from "@edgeever/shared/mobile-native";
import {
  getLocalMemo,
  listLocalMemos,
  listLocalNotebooks,
  syncMobileLocalMirror,
  upsertLocalMemo,
} from "../../lib/local-mirror";
import { markStartup } from "../../lib/startup-performance";
import type { MobileSyncQueueItem } from "../../lib/sync-queue";
import {
  applyOptimisticMemoToCache,
  createOptimisticMemo,
  findCachedMemoDetail,
  memoQueriesShareScope,
} from "../workspace-memo-cache";
import { ALL_NOTES_ID } from "./useWorkspacePreferences";

export function useWorkspaceQueries({
  activeNotebookId,
  client,
  dataScope,
  debouncedSearchText,
  memoFilterMode,
  memoSortMode,
  pinnedFirst,
  memoView,
  queryClient,
  refreshSyncQueueItems,
  runForcedSync,
  selectedMemoId,
  selectedTag,
  showDescendantNotes,
  startupNotebookPending,
}: {
  activeNotebookId: string;
  client: ReturnType<typeof useSession>["client"];
  dataScope: string;
  debouncedSearchText: string;
  memoFilterMode: MemoFilterMode;
  memoSortMode: MemoSortMode;
  pinnedFirst: boolean;
  memoView: "notebook" | "trash";
  queryClient: QueryClient;
  refreshSyncQueueItems: () => Promise<MobileSyncQueueItem[]>;
  runForcedSync: () => Promise<void>;
  selectedMemoId: string | null;
  selectedTag: string | null;
  showDescendantNotes: boolean | null;
  startupNotebookPending: boolean;
}) {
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
  const activeNotebook = notebooks.find((notebook) => notebook.id === activeNotebookId) ?? null;

  const activeNotebookScopeIds = useMemo(
    () => (activeNotebookId === ALL_NOTES_ID || selectedTag ? [] : getNotebookScopeIds(notebooks, activeNotebookId, showDescendantNotes ?? true)),
    [activeNotebookId, notebooks, selectedTag, showDescendantNotes],
  );

  const memosQueryKey = ["mobile", "memos", memoView, activeNotebookId, memoFilterMode, memoSortMode, activeNotebookScopeIds, selectedTag, "paged-v3", pinnedFirst] as const;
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
        pinnedFirst,
        trash: memoView === "trash",
      });
    },
    getNextPageParam: (lastPage) => (lastPage.nextCursor ? Number(lastPage.nextCursor) : undefined),
    enabled: Boolean(client) && showDescendantNotes !== null && !startupNotebookPending,
    placeholderData: (previousData, previousQuery) =>
      (previousQuery && memoQueriesShareScope("memos", previousQuery.queryKey, memosQueryKey) ? previousData : undefined),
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
    getNextPageParam: (lastPage) => (lastPage.nextCursor ? Number(lastPage.nextCursor) : undefined),
    enabled: Boolean(client && debouncedSearchText.length > 0) && showDescendantNotes !== null,
    placeholderData: (previousData, previousQuery) =>
      (previousQuery && memoQueriesShareScope("search", previousQuery.queryKey, searchQueryKey) ? previousData : undefined),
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
    if (notebooksQuery.data && memosQuery.data) {
      markStartup("workspace-data-ready");
    }
  }, [memosQuery.data, notebooksQuery.data]);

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

  const memos = useMemo(() => memosQuery.data?.pages.flatMap((page) => page.memos) ?? [], [memosQuery.data]);
  const searchResults = useMemo(() => searchQuery.data?.pages.flatMap((page) => page.memos) ?? [], [searchQuery.data]);
  const selectedMemo: MemoDetail | null = memoDetailQuery.data?.memo ?? null;
  const isRefreshing = notebooksQuery.isFetching || memosQuery.isFetching || searchQuery.isFetching || memoDetailQuery.isFetching;

  return {
    notebooksQuery,
    notebooks,
    activeNotebook,
    memosQuery,
    searchQuery,
    memoDetailQuery,
    memos,
    searchResults,
    selectedMemo,
    isRefreshing,
    refresh,
  };
}
