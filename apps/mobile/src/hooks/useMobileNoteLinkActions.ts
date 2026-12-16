import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { MobileEdgeEverClient } from "@edgeever/client/mobile";
import type { MemoSummary } from "@edgeever/shared/mobile-native";
import { listLocalMemos, toMemoSummary, upsertLocalMemo } from "../lib/local-mirror";

/**
 * Native-side helpers for the DOM editor's @ note-link menu.
 * Search reads the local mirror so it works without a round trip; creating a
 * new note uses the normal API and immediately mirrors the new note locally.
 */
export const useMobileNoteLinkActions = ({
  client,
  dataScope,
  notebookId,
}: {
  client: MobileEdgeEverClient | null;
  dataScope: string;
  notebookId: string | null | undefined;
}) => {
  const queryClient = useQueryClient();

  const searchMemos = useCallback(async (query: string): Promise<MemoSummary[]> => {
    const response = await listLocalMemos(dataScope, {
      q: query,
      limit: 20,
    });
    return response.memos;
  }, [dataScope]);

  const createMemo = useCallback(async (title: string): Promise<MemoSummary> => {
    if (!client) throw new Error("当前无法连接 EdgeEver 实例");
    if (!notebookId) throw new Error("请先选择一个笔记本");
    const response = await client.createMemo({
      notebookId,
      title,
      contentMarkdown: "",
      tags: [],
    });
    await upsertLocalMemo(dataScope, response.memo);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "search"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
    ]);
    return toMemoSummary(response.memo);
  }, [client, dataScope, notebookId, queryClient]);

  return { searchMemos, createMemo };
};
