import { describe, expect, test } from "bun:test";
import { MutationObserver, QueryClient, onlineManager } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

const workspaceSource = [
  readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("../hooks/useWorkspaceQueries.ts", import.meta.url), "utf8"),
  readFileSync(new URL("../hooks/useWorkspaceMutations.ts", import.meta.url), "utf8"),
  readFileSync(new URL("../hooks/useWorkspaceRuntimeEffects.ts", import.meta.url), "utf8"),
  readFileSync(new URL("./workspace/WorkspaceSidebarAndList.tsx", import.meta.url), "utf8"),
].join("\n");
const notebookListOptions = workspaceSource.match(/const notebooksQueryOptions = \{([\s\S]*?)\};/)?.[1];
const notebookListNetworkMode = notebookListOptions?.match(/networkMode:\s*"([^"]+)"/)?.[1];
const editorSource = [
  readFileSync(new URL("./EditorPane.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./editor/useEditorTiptapInstance.ts", import.meta.url), "utf8"),
  readFileSync(new URL("./editor/useEditorPersistence.ts", import.meta.url), "utf8"),
  readFileSync(new URL("./editor/useEditorHydration.ts", import.meta.url), "utf8"),
].join("\n");
const searchControllerSource = readFileSync(new URL("./editor/useEditorNoteSearchController.ts", import.meta.url), "utf8");
const queuedSyncSource = readFileSync(new URL("../hooks/useWorkspaceQueuedSync.ts", import.meta.url), "utf8");
const desktopSyncSource = readFileSync(new URL("../lib/desktop-sync.ts", import.meta.url), "utf8");

test("publishes the selected template ID when standalone mobile Web creates a note directly via API", () => {
  const mutation = workspaceSource.match(/const useTemplateMutation = useMutation\(\{([\s\S]*?)onSuccess:/)?.[1] ?? "";
  expect(mutation).toMatch(/requiresRemoteMemo\s*\? await api\.useTemplate\(input\.templateId,[^\n]+\)\s*:\s*await repository\.useTemplate\(input\.templateId,/);
  expect(mutation).toMatch(/if \(requiresRemoteMemo\) notifyRepositoryMutation\(localDataScope, \{\s*type: "note.created",\s*note: data.memo,\s*origin: \{ kind: "template", templateId: input.templateId \}/);
});

describe("desktop create-note wiring", () => {
  test("creates a notebook offline once and refreshes the local notebook list", async () => {
    const createOptions = workspaceSource.match(/const createNotebookMutation = useMutation\(\{([\s\S]*?)onSuccess:/)?.[1];
    const mutationNetworkMode = createOptions?.match(/networkMode: "([^"]+)"/)?.[1];
    expect(notebookListNetworkMode).toBe("offlineFirst");
    const client = new QueryClient();
    const queryKey = ["notebooks"];
    const notebooks = [{ id: "parent" }];
    const notebook = { id: "child", parentId: "parent" };
    client.setQueryData(queryKey, { notebooks: [...notebooks] });
    let creates = 0;
    const mutation = new MutationObserver(client, {
      networkMode: mutationNetworkMode,
      mutationFn: async () => {
        creates += 1;
        notebooks.push(notebook);
      },
      onSuccess: () => client.fetchQuery({
        queryKey,
        networkMode: notebookListNetworkMode,
        queryFn: () => ({ notebooks: [...notebooks] }),
      }),
    });
    const wasOnline = onlineManager.isOnline();
    client.mount();
    try {
      onlineManager.setOnline(false);
      const result = mutation.mutate();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(creates).toBe(1);
      expect(client.getQueryData(queryKey)?.notebooks).toEqual([{ id: "parent" }, notebook]);
      onlineManager.setOnline(true);
      await result;
      expect(creates).toBe(1);
    } finally {
      onlineManager.setOnline(true);
      await client.resumePausedMutations();
      client.unmount();
      onlineManager.setOnline(wasOnline);
    }
  });

  test("keeps desktop narrow viewports and whiteboards out of the standalone mobile web editor", () => {
    const mutationsSource = readFileSync(new URL("../hooks/useWorkspaceMutations.ts", import.meta.url), "utf8");
    const standaloneHookSource = readFileSync(new URL("../hooks/useStandaloneMobileEditor.ts", import.meta.url), "utf8");
    expect(mutationsSource).toContain("parseWhiteboardDocument(contentMarkdown)");
    expect(mutationsSource).toContain("shouldUseStandaloneMobileEditor({");
    expect(mutationsSource).not.toMatch(/if \(!isDesktopViewport\(\)(?: && !isStructuredNote)?\)\s*(?:\{\s*)?openStandaloneMobileEditor/);
    expect(standaloneHookSource).toContain("shouldUseStandaloneMobileEditor({");
    expect(standaloneHookSource).toContain("requestEdit: desktopRuntime ? undefined : requestEdit");
  });

  test("ignores a second new-note request while the first create is still in flight", () => {
    expect(workspaceSource).toContain("createMemoInFlightRef");
    expect(workspaceSource).toContain("createMemoInFlightRef.current || createMemoMutation.isPending");
    expect(workspaceSource).toContain("createMemoInFlightRef.current = false");
  });

  test("remaps the memo list and active selection immediately when a local create id becomes the durable id", () => {
    expect(queuedSyncSource).toContain("remapMemoIdsInLists(queryClient, memoIdMappings)");
    expect(queuedSyncSource).toContain("MEMO_ID_REMAPPED_EVENT");
    expect(queuedSyncSource).toContain("if (mappings instanceof Map) applyWorkspaceMemoIdMappings(mappings);");
    expect(queuedSyncSource).toContain("if (result.paused) return;");
    expect(editorSource).toContain("updateEditorMemoFieldsForRenderedMemo(");
  });

  test("clears pending created-note selection on delete and ignores deleted remaps", () => {
    const removalSource = readFileSync(new URL("../hooks/useWorkspaceMemoRemoval.ts", import.meta.url), "utf8");
    expect(removalSource).toContain("onDeletingMemoIds?.(deletedMemoIds)");
    expect(workspaceSource).toContain("clearPendingCreatedMemo()");
    expect(workspaceSource).toContain("setCreatedMemoEditId");
    expect(queuedSyncSource).toContain("if (remappedMemo?.isDeleted)");
  });

  test("shows a content-area overlay while a WeChat chat import is pending or running", () => {
    const rightPaneSource = readFileSync(new URL("./workspace/WorkspaceRightPane.tsx", import.meta.url), "utf8");
    const combinedWorkspaceSource = `${workspaceSource}\n${rightPaneSource}`;
    expect(combinedWorkspaceSource).toContain('data-testid="wechat-import-overlay"');
    expect(combinedWorkspaceSource).toContain("wechatImportOverlayActive");
    expect(combinedWorkspaceSource).toContain('t("memoList.importWeChatInProgress")');
    expect(combinedWorkspaceSource).toContain('t("memoList.importWeChatInProgressHint")');
  });

  test("remaps a newly selected notebook before creating notes in it", () => {
    expect(queuedSyncSource).toContain("setSelectedNotebookId((current) => current === temporaryId ? remoteId : current)");
    expect(queuedSyncSource).toContain("notifyNotebookIdRemapped(temporaryId, (result as Notebook).id)");
    expect(desktopSyncSource).toContain("notifyNotebookIdRemapped(item.entityId, result.id)");
    expect(workspaceSource.indexOf("setSelectedNotebookId(data.notebook.id)")).toBeLessThan(
      workspaceSource.indexOf("await queryClient.invalidateQueries({ queryKey: [\"notebooks\"] });")
    );
  });

  test("resets in-note search on editor instance changes, not local-to-remote id remaps", () => {
    expect(searchControllerSource).toContain("editorInstanceKey");
    expect(searchControllerSource).toContain("shouldResetNoteSearchForMemoChange(previousEditorInstanceKeyRef.current, editorInstanceKey)");
    expect(editorSource).toContain("editorInstanceKey: editorInstanceMemoKey");
  });

  test("reuses the TipTap view when switching memos and resets the document instead of remounting", () => {
    expect(editorSource).toContain("resetEditorDocument");
    expect(editorSource).toContain("switching notes now");
    expect(editorSource).toContain("also reuses it and resets undo history via resetEditorDocument");
    expect(editorSource).not.toContain("an actual memo switch still receives a fresh undo history.");
  });

  test("prefetches memo detail when a list card is pressed", () => {
    expect(workspaceSource).toContain("prefetchMemoDetail");
    expect(workspaceSource).toContain("onPrefetchMemo={queries.prefetchMemoDetail}");
    expect(workspaceSource).toContain("queryClient.prefetchQuery");
  });

  test("evicts idle memo bodies when switching notes", () => {
    expect(workspaceSource).toContain("evictIdleMemoDetails(queryClient, detailMemoId)");
  });

  test("restores the last desktop memo after a renderer hibernate reload", () => {
    expect(workspaceSource).toContain("readDesktopWorkspaceRestoreState");
    expect(workspaceSource).toContain("writeDesktopWorkspaceRestoreState");
    expect(workspaceSource).toContain("useWorkspaceSelection(initialSelection)");
    expect(editorSource).toContain("onHibernatePrepare");
  });

  test("keeps retrying create-note autofocus until the editor is editable and focused", () => {
    expect(editorSource).toContain("shouldRetryCreatedMemoFocus");
    expect(editorSource).toContain("isCreatedMemoEditorFocused");
    expect(editorSource).toContain("currentEditor.isEditable");
  });

  test("trashes a notebook tree and saves an open draft offline once without pausing for reconnect", async () => {
    const deleteOptions = workspaceSource.match(/const deleteNotebookMutation = useMutation\(\{([\s\S]*?)onSuccess:/)?.[1];
    const saveOptions = editorSource.match(/const saveMutation = useMutation\(\{([\s\S]*?)onMutate:/)?.[1];
    const memosListOptions = workspaceSource.match(/const memosQuery = useInfiniteQuery\(\{([\s\S]*?)initialPageParam:/)?.[1];
    const deleteNetworkMode = deleteOptions?.match(/networkMode:\s*"([^"]+)"/)?.[1];
    const saveNetworkMode = saveOptions?.match(/networkMode:\s*"([^"]+)"/)?.[1];
    const memosQueryMode =
      memosListOptions?.match(/networkMode:\s*"([^"]+)"/)?.[1]
      ?? memosListOptions?.match(/networkMode:\s*memoView === "shared"\s*\?\s*"online"\s*:\s*"([^"]+)"/)?.[1];

    expect(deleteNetworkMode).toBe("always");
    expect(saveNetworkMode).toBe("always");
    expect(memosQueryMode).toBe("offlineFirst");
    expect(notebookListNetworkMode).toBe("offlineFirst");

    const client = new QueryClient();
    const notebooksKey = ["notebooks"];
    const memosKey = ["memos", "notebook"];
    const trashKey = ["memos", "trash"];
    const notebooks = [{ id: "nb-parent", parentId: null }, { id: "nb-child", parentId: "nb-parent" }];
    const memos = [{ id: "memo-1", notebookId: "nb-child", isDeleted: false, content: "initial" }];
    client.setQueryData(notebooksKey, { notebooks: [...notebooks] });
    client.setQueryData(memosKey, { pages: [{ memos: [...memos] }] });

    let saves = 0;
    let trashes = 0;
    let dialogOpen = true;

    const saveMutation = new MutationObserver(client, {
      networkMode: saveNetworkMode,
      mutationFn: async () => {
        saves += 1;
        memos[0] = { ...memos[0], content: "offline draft" };
      },
    });
    const deleteMutation = new MutationObserver(client, {
      networkMode: deleteNetworkMode,
      mutationFn: async () => {
        await saveMutation.mutate();
        trashes += 1;
        notebooks.length = 0;
        memos[0] = { ...memos[0], isDeleted: true };
      },
      onSuccess: async () => {
        await Promise.all([
          client.fetchQuery({
            queryKey: notebooksKey,
            networkMode: notebookListNetworkMode,
            queryFn: () => ({ notebooks: [...notebooks] }),
          }),
          client.fetchQuery({
            queryKey: memosKey,
            networkMode: memosQueryMode,
            queryFn: () => ({ pages: [{ memos: memos.filter((item) => !item.isDeleted) }] }),
          }),
          client.fetchQuery({
            queryKey: trashKey,
            networkMode: memosQueryMode,
            queryFn: () => ({ pages: [{ memos: memos.filter((item) => item.isDeleted) }] }),
          }),
        ]);
      },
    });

    const wasOnline = onlineManager.isOnline();
    const unsubscribeDelete = deleteMutation.subscribe(() => {});
    const unsubscribeSave = saveMutation.subscribe(() => {});
    client.mount();
    try {
      onlineManager.setOnline(false);
      const pending = deleteMutation.mutate(undefined, {
        onSuccess: () => {
          dialogOpen = false;
        },
      });
      await pending;
      expect(dialogOpen).toBe(false);
      expect(deleteMutation.getCurrentResult().isPending).toBe(false);
      expect(deleteMutation.getCurrentResult().isPaused).toBe(false);
      expect(saves).toBe(1);
      expect(trashes).toBe(1);
      expect(client.getQueryData(notebooksKey)?.notebooks).toEqual([]);
      expect(client.getQueryData(memosKey)?.pages?.[0]?.memos).toEqual([]);
      expect(client.getQueryData(trashKey)?.pages?.[0]?.memos).toEqual([
        { id: "memo-1", notebookId: "nb-child", isDeleted: true, content: "offline draft" },
      ]);

      onlineManager.setOnline(true);
      await client.resumePausedMutations();
      expect(saves).toBe(1);
      expect(trashes).toBe(1);
    } finally {
      unsubscribeDelete();
      unsubscribeSave();
      onlineManager.setOnline(true);
      await client.resumePausedMutations();
      client.unmount();
      onlineManager.setOnline(wasOnline);
    }
  });
});
