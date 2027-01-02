import { useCallback, type Dispatch, type SetStateAction } from "react";
import { useMutation, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { ListMemosResponse } from "@edgeever/client/mobile";
import type { useSession } from "../../lib/session";
import type { MemoDetail, MemoSummary, Notebook } from "@edgeever/shared/mobile-native";
import * as Clipboard from "expo-clipboard";
import { Share as NativeShare } from "react-native";
import { Alert } from "../../components/LocalizedText";
import { syncMobileLocalMirror, upsertLocalMemo, upsertLocalNotebook } from "../../lib/local-mirror";
import { clearMobileMemoDraft } from "../../lib/mobile-drafts";
import { localizeUntitledMemoTitle, type MobileLocale } from "../../lib/mobile-locale";
import { deleteMobileMemos } from "../../lib/mobile-memo-delete";
import { removeMobileMemosFromListCache } from "../../lib/mobile-memo-list-cache";
import {
  deleteMobileSyncQueueItem,
  discardMobileMemoConflict,
  getMobileConflictDraftClipboardText,
  listMobileSyncQueueItems,
} from "../../lib/sync-queue";
import type { MobileMemoUpdatePayload } from "../workspace-memo-cache";
import type { SelectionMovePreviousEntry, SelectionMoveUndoGroup } from "./selection-move-utils";

type MobileMemoListCacheSnapshot = Array<[QueryKey, InfiniteData<ListMemosResponse> | undefined]>;

export function useWorkspaceMutations({
  clearSelection,
  client,
  dataScope,
  memoView,
  onMoveError,
  onMoveSuccess,
  queryClient,
  refreshSyncQueueItems,
  resolvedLocale,
  restoreSelection,
  selectedMemoId,
  selectedMemoIdList,
  selectedMemoIds,
  selectionMode,
  sessionBaseUrl,
  setMemoView,
  setRevisionMemo,
  setRichEditingSessionNull,
  setSelectedMemoId,
  syncQueueScope,
}: {
  clearSelection: () => void;
  client: ReturnType<typeof useSession>["client"];
  dataScope: string;
  memoView: "notebook" | "trash";
  onMoveError?: (message: string) => void;
  onMoveSuccess?: (result: { count: number; notebookId: string; previousMoves: SelectionMovePreviousEntry[] }) => void;
  queryClient: QueryClient;
  refreshSyncQueueItems: () => Promise<unknown>;
  resolvedLocale: MobileLocale;
  restoreSelection: (mode: boolean, ids: Set<string>) => void;
  selectedMemoId: string | null;
  selectedMemoIdList: string[];
  selectedMemoIds: Set<string>;
  selectionMode: boolean;
  sessionBaseUrl: string | undefined;
  setMemoView: Dispatch<SetStateAction<"notebook" | "trash">>;
  setRevisionMemo: Dispatch<SetStateAction<MemoDetail | null>>;
  setRichEditingSessionNull: () => void;
  setSelectedMemoId: Dispatch<SetStateAction<string | null>>;
  syncQueueScope: string;
}) {
  const optimisticallyRemoveMemoIds = async (memoIds: string[]): Promise<MobileMemoListCacheSnapshot> => {
    const queryKeys: QueryKey[] = [
      ["mobile", "memos"],
      ["mobile", "search"],
    ];
    await Promise.all(queryKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
    const snapshot = queryKeys.flatMap((queryKey) =>
      queryClient.getQueriesData<InfiniteData<ListMemosResponse>>({ queryKey }),
    );
    const memoIdSet = new Set(memoIds);
    for (const queryKey of queryKeys) {
      queryClient.setQueriesData<InfiniteData<ListMemosResponse>>({ queryKey }, (current) =>
        removeMobileMemosFromListCache(current, memoIdSet),
      );
    }
    return snapshot;
  };

  const restoreMemoListCache = (snapshot: MobileMemoListCacheSnapshot | undefined) => {
    for (const [queryKey, data] of snapshot ?? []) {
      queryClient.setQueryData(queryKey, data);
    }
  };

  const invalidateWorkspace = async () => {
    if (client) {
      await syncMobileLocalMirror(client, dataScope);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "search"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "memo"] }),
    ]);
  };

  const updateMemoMutation = useMutation({
    mutationFn: async ({ memo, payload }: { memo: MemoDetail; payload: MobileMemoUpdatePayload }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      const editSessionResponse = payload.contentMarkdown !== undefined
        ? await client.createMemoEditSession(memo.id)
        : null;
      const response = await client.updateMemo(memo.id, {
        expectedRevision: memo.revision,
        ...(editSessionResponse
          ? {
              expectedContentHash: memo.contentHash,
              editSessionId: editSessionResponse.editSession.id,
            }
          : {}),
        ...payload,
      });

      return response.memo;
    },
    onSuccess: async (memo) => {
      await invalidateWorkspace();
      queryClient.setQueryData(["mobile", "memo", memoView, memo.id], { memo });
    },
  });

  const deleteMemoMutation = useMutation({
    onMutate: async ({ memo }) => {
      const cacheSnapshot = await optimisticallyRemoveMemoIds([memo.id]);
      const reopenMemoId = selectedMemoId === memo.id ? memo.id : null;
      setSelectedMemoId(null);
      return { cacheSnapshot, reopenMemoId };
    },
    mutationFn: async ({ memo, permanent }: { memo: MemoDetail; permanent: boolean }) => {
      await deleteMobileMemos({
        client,
        dataScope,
        syncQueueScope,
        memoIds: [memo.id],
        permanent,
      });
      await refreshSyncQueueItems();
      return { memo, permanent };
    },
    onSuccess: async () => {
      await invalidateWorkspace();
      setRichEditingSessionNull();
      setSelectedMemoId(null);
    },
    onError: (error, _variables, context) => {
      restoreMemoListCache(context?.cacheSnapshot);
      if (context?.reopenMemoId) {
        setSelectedMemoId(context.reopenMemoId);
      }
      Alert.alert("删除失败", error instanceof Error ? error.message : "请检查网络后重试");
    },
  });

  const restoreMemoMutation = useMutation({
    mutationFn: async (memo: MemoDetail) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      const response = await client.restoreMemo(memo.id);
      return response.memo;
    },
    onSuccess: async (memo) => {
      await invalidateWorkspace();
      setMemoView("notebook");
      setSelectedMemoId(memo.id);
    },
  });

  const shareMemoMutation = useMutation({
    mutationFn: async (memo: Pick<MemoSummary, "id" | "title">) => {
      if (!client || !sessionBaseUrl) {
        throw new Error("Client is not ready");
      }

      const response = await client.createMemoShare(memo.id);
      const shareUrl = `${sessionBaseUrl.replace(/\/+$/, "")}/share/${encodeURIComponent(response.share.token)}`;
      const shareTitle = localizeUntitledMemoTitle(memo.title, resolvedLocale);
      await NativeShare.share({
        message: `${shareTitle}\n${shareUrl}`,
        title: shareTitle,
        url: shareUrl,
      });
    },
    onError: () => {
      Alert.alert("分享失败", "无法创建分享链接，请检查网络后重试。");
    },
  });

  const moveMemosMutation = useMutation({
    mutationFn: async ({
      memoIds,
      notebookId,
    }: {
      memoIds: string[];
      notebookId: string;
      previousMoves: SelectionMovePreviousEntry[];
    }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      return client.moveMemos({ memoIds, notebookId });
    },
    onSuccess: async (_data, variables) => {
      await invalidateWorkspace();
      clearSelection();
      onMoveSuccess?.({
        count: variables.memoIds.length,
        notebookId: variables.notebookId,
        previousMoves: variables.previousMoves,
      });
    },
    onError: () => {
      onMoveError?.("移动失败，请重试");
    },
  });

  const undoMoveMemosMutation = useMutation({
    mutationFn: async (groups: SelectionMoveUndoGroup[]) => {
      if (!client) {
        throw new Error("Client is not ready");
      }
      for (const group of groups) {
        await client.moveMemos({ memoIds: group.memoIds, notebookId: group.notebookId });
      }
      return groups;
    },
    onSuccess: async () => {
      await invalidateWorkspace();
    },
    onError: () => {
      Alert.alert("撤销失败", "请检查网络后重试");
    },
  });

  const pinMemosMutation = useMutation({
    mutationFn: async ({ memoIds, isPinned }: { memoIds: string[]; isPinned: boolean }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }

      await Promise.all(memoIds.map((memoId) => client.updateMemo(memoId, { isPinned })));
      return { ok: true };
    },
    onSuccess: async () => {
      await invalidateWorkspace();
      clearSelection();
    },
  });

  const mergeMemosMutation = useMutation({
    mutationFn: async ({ memoIds, notebookId, title }: { memoIds: string[]; notebookId?: string; title?: string }) => {
      if (!client) {
        throw new Error("Client is not ready");
      }
      if (memoIds.some((memoId) => memoId.startsWith("local:"))) {
        throw new Error("LOCAL_UNSYNCED");
      }

      return client.mergeMemos({ memoIds, notebookId, title });
    },
    onSuccess: async (data) => {
      await upsertLocalMemo(dataScope, data.memo);
      await invalidateWorkspace();
      clearSelection();
      setSelectedMemoId(data.memo.id);
    },
    onError: (error) => {
      if (error instanceof Error && error.message === "LOCAL_UNSYNCED") {
        Alert.alert("合并失败", "请等待笔记同步完成。");
        return;
      }
      Alert.alert("合并失败", error instanceof Error && error.message.trim() ? error.message : "请检查网络后重试");
    },
  });

  const deleteMemosMutation = useMutation({
    onMutate: async ({ memoIds }) => {
      const cacheSnapshot = await optimisticallyRemoveMemoIds(memoIds);
      const previousSelectionMode = selectionMode;
      const previousSelectedMemoIds = new Set(selectedMemoIds);
      clearSelection();
      return { cacheSnapshot, previousSelectionMode, previousSelectedMemoIds };
    },
    mutationFn: async ({ memoIds, permanent }: { memoIds: string[]; permanent: boolean }) => {
      const result = await deleteMobileMemos({
        client,
        dataScope,
        syncQueueScope,
        memoIds,
        permanent,
      });
      await refreshSyncQueueItems();
      return result;
    },
    onSuccess: async () => {
      await invalidateWorkspace();
      clearSelection();
    },
    onError: (error, _variables, context) => {
      restoreMemoListCache(context?.cacheSnapshot);
      restoreSelection(
        context?.previousSelectionMode ?? false,
        context?.previousSelectedMemoIds ?? new Set(),
      );
      Alert.alert("删除失败", error instanceof Error ? error.message : "请检查网络后重试");
    },
  });

  const handleDeleteMemo = (memo: MemoDetail) => {
    const permanent = memoView === "trash" || memo.isDeleted;
    if (!permanent) {
      deleteMemoMutation.mutate({ memo, permanent: false });
      return;
    }
    Alert.alert("永久删除笔记", "这个操作不可恢复。", [
      { text: "取消", style: "cancel" },
      {
        text: "永久删除",
        style: "destructive",
        onPress: () => deleteMemoMutation.mutate({ memo, permanent: true }),
      },
    ]);
  };

  const handleDeleteSelection = () => {
    const permanent = memoView === "trash";
    if (!permanent) {
      deleteMemosMutation.mutate({ memoIds: selectedMemoIdList, permanent: false });
      return;
    }
    Alert.alert(`永久删除 ${selectedMemoIdList.length} 条笔记`, "这个操作不可恢复。", [
      { text: "取消", style: "cancel" },
      {
        text: "永久删除",
        style: "destructive",
        onPress: () => deleteMemosMutation.mutate({ memoIds: selectedMemoIdList, permanent: true }),
      },
    ]);
  };

  const handleCopyConflictDraft = useCallback(async (memo: MemoDetail) => {
    try {
      const text = await getMobileConflictDraftClipboardText(syncQueueScope, memo.id);
      if (!text?.trim()) {
        Alert.alert("复制失败", "没有可复制的本地草稿。");
        return;
      }
      await Clipboard.setStringAsync(text);
      Alert.alert("已复制", "本地草稿已复制到剪贴板。");
    } catch (error) {
      Alert.alert("复制失败", error instanceof Error ? error.message : "请重试");
    }
  }, [syncQueueScope]);

  const handleAdoptCloudVersion = useCallback(async (memo: MemoDetail) => {
    if (!client) {
      return;
    }

    try {
      const remoteMemo = await discardMobileMemoConflict(client, syncQueueScope, memo.id);
      await Promise.all([
        clearMobileMemoDraft(memo.id),
        upsertLocalMemo(dataScope, remoteMemo),
      ]);
      queryClient.setQueryData(["mobile", "memo", "notebook", memo.id], { memo: remoteMemo });
      queryClient.setQueryData(["mobile", "memo", "trash", memo.id], { memo: remoteMemo });
      await Promise.all([
        refreshSyncQueueItems(),
        queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
        queryClient.invalidateQueries({ queryKey: ["mobile", "search"] }),
        queryClient.invalidateQueries({ queryKey: ["mobile", "memo", "notebook", memo.id] }),
        queryClient.invalidateQueries({ queryKey: ["mobile", "memo", "trash", memo.id] }),
      ]);
    } catch (error) {
      Alert.alert("采用云端版本失败", error instanceof Error ? error.message : "请检查网络后重试");
    }
  }, [client, dataScope, queryClient, refreshSyncQueueItems, syncQueueScope]);

  const handleMemoSyncConflict = useCallback((memo: MemoDetail) => {
    Alert.alert(
      "同步冲突",
      "云端笔记已在其他标签页、设备，或离线期间被更新，本地草稿无法直接覆盖。可先复制本地草稿，再采用云端版本后继续编辑。",
      [
        { text: "取消", style: "cancel" },
        {
          text: "复制本地草稿",
          onPress: () => {
            void handleCopyConflictDraft(memo);
          },
        },
        { text: "查看历史", onPress: () => setRevisionMemo(memo) },
        {
          text: "采用云端并重新加载",
          style: "destructive",
          onPress: () => {
            void handleAdoptCloudVersion(memo);
          },
        },
      ],
    );
  }, [handleAdoptCloudVersion, handleCopyConflictDraft, setRevisionMemo]);

  const handleCreateNotebook = async (
    name: string,
    parentId: string | null,
    appearance?: { icon?: string | null; color?: string | null },
  ) => {
    if (!client) {
      throw new Error("连接尚未就绪");
    }
    const created = await client.createNotebook({ name, parentId });
    let notebook = created.notebook;
    if (appearance && (appearance.icon !== undefined || appearance.color !== undefined)) {
      const updated = await client.updateNotebook(notebook.id, {
        icon: appearance.icon ?? null,
        color: appearance.color ?? null,
      });
      notebook = updated.notebook;
    }
    queryClient.setQueryData<{ notebooks: Notebook[] }>(["mobile", "notebooks"], (current) => ({
      notebooks: [...(current?.notebooks ?? []).filter((item) => item.id !== notebook.id), notebook],
    }));
    try {
      await upsertLocalNotebook(dataScope, notebook);
      void queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] });
    } catch {
      Alert.alert("笔记本已创建", "本机缓存更新失败，正在重新同步。", [{ text: "好的" }]);
      void syncMobileLocalMirror(client, dataScope)
        .then(() => queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }))
        .catch(() => undefined);
    }
    return notebook.id;
  };

  const handleUpdateNotebookAppearance = async (
    notebookId: string,
    appearance: { icon?: string | null; color?: string | null },
  ) => {
    if (!client) {
      throw new Error("连接尚未就绪");
    }
    const { notebook } = await client.updateNotebook(notebookId, {
      icon: appearance.icon,
      color: appearance.color,
    });
    queryClient.setQueryData<{ notebooks: Notebook[] }>(["mobile", "notebooks"], (current) => ({
      notebooks: (current?.notebooks ?? []).map((item) => (item.id === notebook.id ? notebook : item)),
    }));
    try {
      await upsertLocalNotebook(dataScope, notebook);
      void queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] });
    } catch {
      Alert.alert("更新外观失败，请重试", "更新笔记本外观失败，本地缓存尚未保存。", [{ text: "好的" }]);
      void syncMobileLocalMirror(client, dataScope)
        .then(() => queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }))
        .catch(() => undefined);
    }
  };

  const handleRestoreRevision = async (memo: MemoDetail) => {
    const queuedItems = (await listMobileSyncQueueItems(syncQueueScope))
      .filter((item) => item.memoId === memo.id);
    await Promise.all([
      ...queuedItems.map((item) => deleteMobileSyncQueueItem(syncQueueScope, item.id)),
      clearMobileMemoDraft(memo.id),
      upsertLocalMemo(dataScope, memo),
    ]);
    queryClient.setQueryData(["mobile", "memo", "notebook", memo.id], { memo });
    queryClient.setQueryData(["mobile", "memo", "trash", memo.id], { memo });
    await refreshSyncQueueItems();
    setRevisionMemo(null);
    setSelectedMemoId(memo.id);
  };

  return {
    updateMemoMutation,
    deleteMemoMutation,
    restoreMemoMutation,
    shareMemoMutation,
    moveMemosMutation,
    undoMoveMemosMutation,
    mergeMemosMutation,
    pinMemosMutation,
    deleteMemosMutation,
    handleDeleteMemo,
    handleDeleteSelection,
    handleCopyConflictDraft,
    handleAdoptCloudVersion,
    handleMemoSyncConflict,
    handleCreateNotebook,
    handleUpdateNotebookAppearance,
    handleRestoreRevision,
  };
}
