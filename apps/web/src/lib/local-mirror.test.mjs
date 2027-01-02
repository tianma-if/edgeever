import { afterEach, describe, expect, test } from "bun:test";
import {
  createWhiteboardDocument,
  parseTableDocument,
  serializeTableDocument,
  serializeWhiteboardDocument,
} from "@edgeever/shared";
import { NotebookNotEmptyError } from "./notebook-delete.ts";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;

const { localDb } = await import("./local-db.ts");
const {
  createLocalDataScope,
  clearLocalScope,
  createLocalMemo,
  getLocalMemo,
  listLocalTemplates,
  listLocalTags,
  listLocalMemos,
  putLocalTemplate,
  putLocalMemo,
  putSyncedMemoUpdate,
  putLocalMemoUpdate,
  deleteLocalMemo,
  applyLocalTagRename,
  applyLocalMemoMove,
  applyLocalMemoPin,
  applyLocalMemoDeleteBatch,
  applyLocalEmptyTrash,
  updateLocalNotebook,
  getLocalNotebook,
  deleteLocalNotebook,
  deleteLocalNotebookTree,
  putLocalNotebook,
  reconcileLocalNotebooks,
  mergeLocalMemos,
  putLocalMemoRevisions,
  listLocalMemoRevisions,
  getLocalMemoRevision,
  putLocalResource,
  createLocalResource,
  getLocalResource,
  listLocalResources,
  listLocalMemoIdMappings,
  observeLocalMemoIdMappings,
  replaceLocalResources,
  remapLocalDraftMemoId,
  replaceLocalMemoId,
  isLocalMemoId,
  hasLocalSyncCursorRewound,
  syncLocalMirror,
} = await import("./local-mirror.ts");
const { api, ApiRequestError } = await import("./api.ts");
const { getCachedLocalResourceBytes } = await import("./local-resource-cache.ts");

afterEach(async () => {
  await localDb.transaction(
    "rw",
    [localDb.drafts, localDb.syncQueue, localDb.notebooks, localDb.memos, localDb.templates, localDb.revisions, localDb.resources, localDb.syncMeta, localDb.idMappings],
    async () => {
      await Promise.all([
        localDb.drafts.clear(),
        localDb.syncQueue.clear(),
        localDb.notebooks.clear(),
        localDb.memos.clear(),
        localDb.templates.clear(),
        localDb.revisions.clear(),
        localDb.resources.clear(),
        localDb.syncMeta.clear(),
        localDb.idMappings.clear(),
      ]);
    },
  );
});

describe("local mirror", () => {
  test("records a durable mapping when a new memo receives its remote id", async () => {
    const scope = createLocalDataScope("https://notes.example.org", "user-1");
    const localMemo = await createLocalMemo(scope, { notebookId: "inbox", title: "New note" });
    const remoteMemo = {
      ...localMemo,
      id: "memo-remote",
      revision: 1,
      contentHash: "remote-hash",
    };

    await replaceLocalMemoId(scope, localMemo.id, remoteMemo);

    expect(await listLocalMemoIdMappings(scope)).toEqual(new Map([[localMemo.id, remoteMemo.id]]));
  });

  test("observes a new memo id mapping so another live workspace can recover", async () => {
    const scope = createLocalDataScope("https://notes.example.org", "user-1");
    const localMemo = await createLocalMemo(scope, { notebookId: "inbox", title: "New note" });
    const remoteMemo = {
      ...localMemo,
      id: "memo-remote",
      revision: 1,
      contentHash: "remote-hash",
    };
    const observedMapping = new Promise((resolve) => {
      const unsubscribe = observeLocalMemoIdMappings(scope, (mappings) => {
        if (mappings.get(localMemo.id) !== remoteMemo.id) return;
        unsubscribe();
        resolve(mappings);
      });
    });

    await replaceLocalMemoId(scope, localMemo.id, remoteMemo);

    expect(await observedMapping).toEqual(new Map([[localMemo.id, remoteMemo.id]]));
  });

  test("clears cached data, drafts, and pending changes for a reset scope", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const otherScope = createLocalDataScope("https://notes.example.org", "user-2");
    const scopedMemo = await createLocalMemo(scope, { notebookId: "demo-notebook", title: "Changed demo note" });
    const otherMemo = await createLocalMemo(otherScope, { notebookId: "private-notebook", title: "Keep me" });
    await localDb.drafts.bulkPut([
      { memoId: scopedMemo.id, title: "Demo draft", contentJson: { type: "doc", content: [] }, tagsText: "", updatedAt: "2026-01-01T00:00:00.000Z" },
      { memoId: otherMemo.id, title: "Private draft", contentJson: { type: "doc", content: [] }, tagsText: "", updatedAt: "2026-01-01T00:00:00.000Z" },
    ]);
    await localDb.syncQueue.bulkPut([
      {
        id: `memo.update:${scopedMemo.id}`,
        kind: "memo.update",
        scope,
        memoId: scopedMemo.id,
        status: "pending",
        payload: {},
        attemptCount: 0,
        lastError: null,
        nextAttemptAt: null,
        claimId: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: `memo.update:${otherMemo.id}`,
        kind: "memo.update",
        scope: otherScope,
        memoId: otherMemo.id,
        status: "pending",
        payload: {},
        attemptCount: 0,
        lastError: null,
        nextAttemptAt: null,
        claimId: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);

    await clearLocalScope(scope);

    expect(await getLocalMemo(scope, scopedMemo.id)).toBeNull();
    expect(await localDb.drafts.get(scopedMemo.id)).toBeUndefined();
    expect(await localDb.syncQueue.get(`memo.update:${scopedMemo.id}`)).toBeUndefined();
    expect(await getLocalMemo(otherScope, otherMemo.id)).not.toBeNull();
    expect(await localDb.drafts.get(otherMemo.id)).toBeDefined();
    expect(await localDb.syncQueue.get(`memo.update:${otherMemo.id}`)).toBeDefined();
  });

  test("rebuilds the browser mirror when the server change cursor rewinds", () => {
    expect(hasLocalSyncCursorRewound(42, 7)).toBe(true);
    expect(hasLocalSyncCursorRewound(42, 42)).toBe(false);
    expect(hasLocalSyncCursorRewound(42, 64)).toBe(false);
    expect(hasLocalSyncCursorRewound(42)).toBe(false);
  });

  test("replaces stale IndexedDB data after the server change log is reset", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    await createLocalMemo(scope, { notebookId: "old-notebook", title: "Stale cached note" });
    await localDb.syncMeta.bulkPut([
      { scope, key: "cursor", value: "42", updatedAt: "2026-01-01T00:00:00.000Z" },
      { scope, key: "identity", value: "same-workspace", updatedAt: "2026-01-01T00:00:00.000Z" },
    ]);
    const originalSyncChanges = api.syncChanges;
    const originalSyncBootstrap = api.syncBootstrap;
    api.syncChanges = async () => ({
      changes: [],
      cursor: 42,
      hasMore: false,
      serverCursor: 7,
      syncIdentity: "same-workspace",
    });
    api.syncBootstrap = async () => ({
      notebooks: [],
      memos: [],
      snapshotCursor: 7,
      syncIdentity: "same-workspace",
      totalCount: 0,
      nextAfterId: null,
    });

    try {
      expect(await syncLocalMirror(scope)).toEqual({ bootstrapped: true, changed: 0 });
      expect((await listLocalMemos(scope, {})).totalCount).toBe(0);
      expect((await localDb.syncMeta.get([scope, "cursor"]))?.value).toBe("7");
    } finally {
      api.syncChanges = originalSyncChanges;
      api.syncBootstrap = originalSyncBootstrap;
    }
  });

  test("keeps the newest draft when memo ids are remapped more than once", async () => {
    await localDb.drafts.put({
      memoId: "local-memo",
      title: "Older draft",
      tagsText: "",
      contentJson: { type: "doc", content: [] },
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await localDb.drafts.put({
      memoId: "remote-memo",
      title: "Newer draft",
      tagsText: "",
      contentJson: { type: "doc", content: [] },
      updatedAt: "2026-01-02T00:00:00.000Z",
    });

    await remapLocalDraftMemoId("local-memo", "remote-memo");

    expect(await localDb.drafts.get("local-memo")).toBeUndefined();
    expect(await localDb.drafts.get("remote-memo")).toMatchObject({ title: "Newer draft" });
  });

  test("creates and lists a memo without a network request", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const memo = await createLocalMemo(scope, {
      notebookId: "nb-inbox",
      title: "Local note",
      contentMarkdown: "Hello local first",
      tags: ["draft"],
    });

    const result = await listLocalMemos(scope, { notebookId: "nb-inbox" });
    expect(result.totalCount).toBe(1);
    expect(result.memos[0]?.id).toBe(memo.id);
    expect(result.memos[0]?.excerpt).toContain("Hello local first");
  });

  test("filters local memos by an exact tag across notebooks", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const expected = await createLocalMemo(scope, { notebookId: "nb-a", tags: ["Demo"] });
    await createLocalMemo(scope, { notebookId: "nb-b", tags: ["demo-extra"] });
    await createLocalMemo(scope, { notebookId: "nb-b", title: "Demo without tag" });

    const result = await listLocalMemos(scope, { tag: "demo" });

    expect(result.totalCount).toBe(1);
    expect(result.memos.map((memo) => memo.id)).toEqual([expected.id]);
  });

  test("supports Chinese word segmentation, cross-field queries, and coverage-ranked relaxed search", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-cn-search");
    const googlePwd = await createLocalMemo(scope, {
      notebookId: "nb-inbox",
      title: "账号备份",
      contentMarkdown: "我的谷歌账号密码和恢复码保存在这里",
      tags: ["安全"],
    });
    const deploy = await createLocalMemo(scope, {
      notebookId: "nb-inbox",
      title: "深度学习与部署实践",
      contentMarkdown: "使用腾讯云服务器部署模型，完成第二季度验收",
      tags: ["算法"],
    });
    const ops = await createLocalMemo(scope, {
      notebookId: "nb-inbox",
      title: "运维演练",
      contentMarkdown: "完成了一次服务器 deployment 演练并泡了绿茶",
      tags: ["运维"],
    });
    await createLocalMemo(scope, {
      notebookId: "nb-inbox",
      title: "周末听一首歌",
      contentMarkdown: "放松一下",
      tags: ["生活"],
    });

    expect((await listLocalMemos(scope, { q: "谷歌密码" })).memos.map((m) => m.id)).toEqual([googlePwd.id]);
    expect((await listLocalMemos(scope, { q: "腾讯云部署" })).memos.map((m) => m.id)).toEqual([deploy.id]);
    expect((await listLocalMemos(scope, { q: "算法 第二季度" })).memos.map((m) => m.id)).toEqual([deploy.id]);
    expect((await listLocalMemos(scope, { q: "deploy" })).memos.map((m) => m.id)).toEqual([ops.id]);
    expect((await listLocalMemos(scope, { q: "茶" })).memos.map((m) => m.id)).toEqual([ops.id]);

    const relaxed = await listLocalMemos(scope, { q: "深度学习 deployment" });
    expect(relaxed.totalCount).toBe(2);
    expect(relaxed.memos.map((m) => m.id)).toEqual([deploy.id, ops.id]);
  });

  test("puts pinned notes first before paginating each active list sort", async () => {
    const scope = createLocalDataScope("https://notes.example.org", "user-1");
    const pinned = await createLocalMemo(scope, { notebookId: "nb-inbox", title: "Middle" });
    await putLocalMemo(scope, { ...pinned, createdAt: "2020-01-01T00:00:00.000Z" });
    const alpha = await createLocalMemo(scope, { notebookId: "nb-inbox", title: "Alpha" });
    const zulu = await createLocalMemo(scope, { notebookId: "nb-inbox", title: "Zulu" });
    await applyLocalMemoPin(scope, [pinned.id], true);

    for (const sort of ["updated-desc", "created-desc", "title-asc", "title-desc"]) {
      const first = await listLocalMemos(scope, { sort, limit: 1 });
      expect(first.memos.map((memo) => memo.id)).toEqual([pinned.id]);
      expect(first.nextCursor).toBe("1");
      const rest = await listLocalMemos(scope, { sort, offset: Number(first.nextCursor) });
      const restIds = rest.memos.map((memo) => memo.id);
      if (sort === "title-asc") expect(restIds).toEqual([alpha.id, zulu.id]);
      else if (sort === "title-desc") expect(restIds).toEqual([zulu.id, alpha.id]);
      else expect(restIds.sort()).toEqual([alpha.id, zulu.id].sort());
    }
  });

  test("a late update acknowledgement cannot resurrect a soft-deleted or permanently deleted memo", async () => {
    const scope = createLocalDataScope("https://notes.example.org", "user-1");
    const memo = await createLocalMemo(scope, { notebookId: "inbox", title: "Original" });
    const response = { ...memo, title: "Server acknowledgement", revision: 1 };
    expect(await putSyncedMemoUpdate(scope, response)).toBe(true);
    expect(await getLocalMemo(scope, memo.id)).toMatchObject({ title: response.title, revision: 1 });
    await deleteLocalMemo(scope, memo.id);
    expect(await putSyncedMemoUpdate(scope, response)).toBe(false);
    expect(await getLocalMemo(scope, memo.id)).toMatchObject({ isDeleted: true });
    await deleteLocalMemo(scope, memo.id, true);
    expect(await putSyncedMemoUpdate(scope, response)).toBe(false);
    expect(await getLocalMemo(scope, memo.id)).toBeNull();
  });

  test("updates local content and preserves the memo identity", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const memo = await createLocalMemo(scope, { notebookId: "nb-inbox" });
    const updated = await putLocalMemoUpdate(scope, memo, {
      title: "Updated locally",
      contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Changed" }] }] },
      tags: ["updated"],
    });

    expect(updated.id).toBe(memo.id);
    expect((await getLocalMemo(scope, memo.id))?.title).toBe("Updated locally");
    expect((await getLocalMemo(scope, memo.id))?.tags).toEqual(["updated"]);
    expect((await getLocalMemo(scope, memo.id))?.contentMarkdown).toContain("Changed");
  });

  test("caches templates inside the same local data scope", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    await putLocalTemplate(scope, {
      id: "template-1",
      name: "Daily note",
      description: null,
      title: "Daily",
      contentJson: { type: "doc", content: [] },
      contentMarkdown: "# Daily",
      tags: ["journal"],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    expect((await listLocalTemplates(scope)).templates[0]?.id).toBe("template-1");
  });

  test("derives tags from the local memo mirror", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    await createLocalMemo(scope, { notebookId: "nb-inbox", tags: ["offline", "offline"] });
    expect((await listLocalTags(scope)).tags).toEqual([{ name: "offline", memoCount: 1, updatedAt: expect.any(String) }]);
  });

  test("applies batch mutations to the local mirror immediately", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const first = await createLocalMemo(scope, { notebookId: "inbox", tags: ["old"] });
    const second = await createLocalMemo(scope, { notebookId: "inbox" });
    expect(await applyLocalTagRename(scope, "old", "new")).toBe(1);
    expect(await applyLocalMemoMove(scope, [first.id, second.id], "archive")).toBe(2);
    expect(await applyLocalMemoPin(scope, [first.id], true)).toBe(1);
    expect((await getLocalMemo(scope, first.id))?.tags).toEqual(["new"]);
    expect((await getLocalMemo(scope, first.id))?.notebookId).toBe("archive");
    expect((await getLocalMemo(scope, first.id))?.isPinned).toBe(true);
  });

  test("deletes and empties trash locally without waiting for the API", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const activeMemo = await createLocalMemo(scope, { notebookId: "inbox", title: "Keep me" });
    const trashedMemo = await createLocalMemo(scope, { notebookId: "inbox", title: "Delete me" });
    expect(await applyLocalMemoDeleteBatch(scope, [trashedMemo.id])).toBe(1);
    expect((await getLocalMemo(scope, trashedMemo.id))?.isDeleted).toBe(true);
    expect(await applyLocalEmptyTrash(scope)).toBe(1);
    expect(await getLocalMemo(scope, trashedMemo.id)).toBeNull();
    expect(await applyLocalEmptyTrash(scope)).toBe(0);
    expect((await getLocalMemo(scope, activeMemo.id))?.title).toBe("Keep me");
  });

  test("treats empty batch selections as no-ops", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const memo = await createLocalMemo(scope, { notebookId: "inbox", title: "Keep me", tags: ["old"] });

    expect(await applyLocalMemoMove(scope, [], "archive")).toBe(0);
    expect(await applyLocalMemoPin(scope, [], true)).toBe(0);
    expect(await applyLocalMemoDeleteBatch(scope, [])).toBe(0);
    expect(await applyLocalMemoDeleteBatch(scope, [], true)).toBe(0);
    expect(await applyLocalTagRename(scope, "missing", "new")).toBe(0);

    expect(await getLocalMemo(scope, memo.id)).toMatchObject({
      notebookId: "inbox",
      isPinned: false,
      isDeleted: false,
      tags: ["old"],
    });
  });

  test("updates and removes notebooks in the local mirror immediately", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    await putLocalNotebook(scope, {
      id: "notebook-1",
      parentId: null,
      name: "Inbox",
      slug: "inbox",
      icon: null,
      color: null,
      sortOrder: 0,
      memoCount: 0,
      lastMemoUpdatedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect((await updateLocalNotebook(scope, "notebook-1", { name: "Archive" }))?.name).toBe("Archive");
    expect((await getLocalNotebook(scope, "notebook-1"))?.name).toBe("Archive");
    expect(await deleteLocalNotebook(scope, "notebook-1")).toBe(true);
    expect(await getLocalNotebook(scope, "notebook-1")).toBeNull();
  });

  test("deletes an empty notebook subtree and refuses one that still has notes", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const notebook = (id, parentId, name) => putLocalNotebook(scope, {
      id,
      parentId,
      name,
      slug: null,
      icon: null,
      color: null,
      sortOrder: 0,
      memoCount: 0,
      lastMemoUpdatedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await notebook("exam", null, "注册考试");
    await notebook("law", "exam", "法律法规");
    await notebook("history", "exam", "建筑史");
    await notebook("games", null, "游戏");

    const deletedIds = await deleteLocalNotebookTree(scope, "exam");
    expect(new Set(deletedIds)).toEqual(new Set(["law", "history", "exam"]));
    expect(deletedIds.at(-1)).toBe("exam");
    expect(await getLocalNotebook(scope, "exam")).toBeNull();
    expect(await getLocalNotebook(scope, "law")).toBeNull();
    expect(await getLocalNotebook(scope, "history")).toBeNull();
    expect(await getLocalNotebook(scope, "games")).not.toBeNull();

    await notebook("blocked", null, "仍有笔记");
    await notebook("blocked-child", "blocked", "子笔记本");
    await createLocalMemo(scope, { notebookId: "blocked-child", title: "还在", tags: [] });
    await expect(deleteLocalNotebookTree(scope, "blocked")).rejects.toBeInstanceOf(NotebookNotEmptyError);
    expect(await getLocalNotebook(scope, "blocked")).not.toBeNull();
    expect(await getLocalNotebook(scope, "blocked-child")).not.toBeNull();
  });

  test("does not restore a notebook that is waiting to be deleted", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const notebook = (id, parentId, name) => ({
      id,
      parentId,
      name,
      slug: null,
      icon: null,
      color: null,
      sortOrder: 0,
      memoCount: 0,
      lastMemoUpdatedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await putLocalNotebook(scope, notebook("exam", null, "注册考试"));
    await putLocalNotebook(scope, notebook("law", "exam", "法律法规"));
    await putLocalNotebook(scope, notebook("local_new", null, "未同步"));

    await reconcileLocalNotebooks(
      scope,
      [notebook("exam", null, "注册考试"), notebook("law", "exam", "法律法规"), notebook("games", null, "游戏")],
      new Set(["exam", "law"]),
      new Set(["local_new"]),
      new Set(),
    );

    expect(await getLocalNotebook(scope, "exam")).toBeNull();
    expect(await getLocalNotebook(scope, "law")).toBeNull();
    expect(await getLocalNotebook(scope, "local_new")).not.toBeNull();
    expect((await getLocalNotebook(scope, "games"))?.name).toBe("游戏");
  });

  test("merges memos locally and marks source notes as deleted", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const first = await createLocalMemo(scope, { notebookId: "inbox", title: "First", contentMarkdown: "one", tags: ["a"] });
    const second = await createLocalMemo(scope, { notebookId: "inbox", title: "Second", contentMarkdown: "two", tags: ["b"] });
    const merged = await mergeLocalMemos(scope, { memoIds: [first.id, second.id], title: "Merged" });
    expect(merged?.title).toBe("Merged");
    expect(merged?.contentMarkdown).toContain("one");
    expect(merged?.contentMarkdown).toContain("two");
    expect(merged?.contentMarkdown).toContain("edgeever:merge-divider");
    expect(merged?.contentJson?.content?.some((node) => node.type === "edgeeverMergeDivider")).toBe(true);
    expect(merged?.sourceMemoIds).toEqual([first.id, second.id]);
    expect((await getLocalMemo(scope, first.id))?.isDeleted).toBe(true);
    expect((await getLocalMemo(scope, second.id))?.mergedIntoMemoId).toBe(merged?.id);
  });

  test("uses a custom source title when the first merged memo is untitled", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const untitled = await createLocalMemo(scope, { notebookId: "inbox", title: "无标题笔记", contentMarkdown: "one" });
    const titled = await createLocalMemo(scope, { notebookId: "inbox", title: "手动设置的标题", contentMarkdown: "two" });

    const merged = await mergeLocalMemos(scope, { memoIds: [untitled.id, titled.id] });

    expect(merged?.title).toBe("手动设置的标题");
  });

  test("recovers rich content when source Markdown copies are empty", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const first = await createLocalMemo(scope, { notebookId: "inbox", title: "First" });
    const second = await createLocalMemo(scope, { notebookId: "inbox", title: "Second" });
    first.contentJson = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "第一篇真实正文" }] }] };
    first.contentText = "第一篇真实正文";
    second.contentJson = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "第二篇真实正文" }] }] };
    second.contentText = "第二篇真实正文";
    await putLocalMemo(scope, first);
    await putLocalMemo(scope, second);

    const merged = await mergeLocalMemos(scope, { memoIds: [first.id, second.id] });

    expect(merged?.contentMarkdown).toContain("第一篇真实正文");
    expect(merged?.contentMarkdown).toContain("第二篇真实正文");
    expect(merged?.contentText).toContain("第一篇真实正文");
    expect((await getLocalMemo(scope, first.id))?.isDeleted).toBe(true);
  });

  test("cancels a merge before deleting sources when cached content is inconsistent", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const unsafe = await createLocalMemo(scope, { notebookId: "inbox", title: "Unsafe" });
    const second = await createLocalMemo(scope, { notebookId: "inbox", title: "Second", contentMarkdown: "正常正文" });
    unsafe.contentText = "缓存声称这里有正文";
    await putLocalMemo(scope, unsafe);

    await expect(mergeLocalMemos(scope, { memoIds: [unsafe.id, second.id] }))
      .rejects.toThrow("Merge was cancelled");
    expect((await getLocalMemo(scope, unsafe.id))?.isDeleted).toBe(false);
    expect((await getLocalMemo(scope, second.id))?.isDeleted).toBe(false);
  });

  test("caches memo revisions by account scope", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const memo = await createLocalMemo(scope, { notebookId: "inbox" });
    const revision = {
      id: "revision-local-1",
      memoId: memo.id,
      revision: 1,
      title: "Old title",
      tags: ["old"],
      contentMarkdown: "old body",
      contentText: "old body",
      contentHash: "hash",
      createdBy: "user-1",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    await putLocalMemoRevisions(scope, [revision]);
    expect((await listLocalMemoRevisions(scope, memo.id)).revisions[0]?.id).toBe(revision.id);
    expect((await getLocalMemoRevision(scope, memo.id, revision.id))?.contentMarkdown).toBe("old body");
  });

  test("caches resource metadata without storing resource bytes", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    await putLocalResource(scope, {
      id: "resource-1",
      memoId: "memo-1",
      originalMemoId: null,
      kind: "attachment",
      mimeType: "text/plain",
      filename: "readme.txt",
      byteSize: 12,
      sha256: "hash",
      width: null,
      height: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      url: "/api/v1/resources/resource-1/blob",
      memoTitle: "Memo",
      memoExcerpt: "Excerpt",
      memoDeleted: false,
    });
    const result = await listLocalResources(scope);
    expect(result.resources[0]?.filename).toBe("readme.txt");
    expect(result.summary).toEqual({ totalCount: 1, totalBytes: 12, imageCount: 0, attachmentCount: 1 });
  });

  test("stages resource bytes for offline upload", async () => {
    const previousCaches = globalThis.caches;
    const entries = new Map();
    globalThis.caches = {
      open: async () => ({
        put: async (key, response) => entries.set(key, response),
        match: async (key) => entries.get(key) ?? undefined,
        delete: async (key) => entries.delete(key),
      }),
    };
    try {
      const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
      const resource = await createLocalResource(scope, "memo-1", new File(["offline bytes"], "offline.txt", { type: "text/plain" }));
      const cached = await getCachedLocalResourceBytes(resource.url);
      expect(resource.id).toStartWith("local_resource_");
      expect(await cached?.text()).toBe("offline bytes");
      expect((await listLocalResources(scope)).resources[0]?.url).toBe(resource.url);
      await replaceLocalResources(scope, []);
      expect((await listLocalResources(scope)).resources[0]?.id).toBe(resource.id);
    } finally {
      globalThis.caches = previousCaches;
    }
  });

  test("excludes internal whiteboard resources from listLocalResources while keeping getLocalResource lookup", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const wbDoc = { ...createWhiteboardDocument(), sceneResourceId: "res-wb-scene", previewResourceId: "res-wb-preview" };
    await putLocalMemo(scope, {
      id: "memo-wb",
      notebookId: "nb-1",
      title: "Whiteboard",
      excerpt: "",
      whiteboard: true,
      tags: [],
      isPinned: false,
      isArchived: false,
      isDeleted: false,
      revision: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      deletedAt: null,
      contentJson: { type: "doc", content: [] },
      contentMarkdown: serializeWhiteboardDocument(wbDoc),
      contentText: "",
      contentHash: "hash-wb",
      sourceMemoIds: [],
      mergeSourceCount: 0,
      mergedIntoMemoId: null,
    });
    await putLocalMemo(scope, {
      id: "memo-note",
      notebookId: "nb-1",
      title: "Regular Note",
      excerpt: "body",
      tags: [],
      isPinned: false,
      isArchived: false,
      isDeleted: false,
      revision: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      deletedAt: null,
      contentJson: { type: "doc", content: [] },
      contentMarkdown: "body",
      contentText: "body",
      contentHash: "hash-note",
      sourceMemoIds: [],
      mergeSourceCount: 0,
      mergedIntoMemoId: null,
    });
    await putLocalResource(scope, {
      id: "res-wb-scene",
      memoId: "memo-wb",
      originalMemoId: null,
      kind: "attachment",
      mimeType: "application/vnd.excalidraw+json",
      filename: "whiteboard.excalidraw",
      byteSize: 256,
      sha256: "h1",
      width: null,
      height: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      url: "/api/v1/resources/res-wb-scene/blob",
      memoTitle: "Whiteboard",
      memoExcerpt: "",
      memoDeleted: false,
    });
    await putLocalResource(scope, {
      id: "res-wb-preview",
      memoId: "memo-wb",
      originalMemoId: null,
      kind: "image",
      mimeType: "image/png",
      filename: "whiteboard-preview.png",
      byteSize: 1024,
      sha256: "h2",
      width: 100,
      height: 100,
      createdAt: "2026-01-01T00:00:01.000Z",
      updatedAt: "2026-01-01T00:00:01.000Z",
      url: "/api/v1/resources/res-wb-preview/blob",
      memoTitle: "Whiteboard",
      memoExcerpt: "",
      memoDeleted: false,
    });
    await putLocalResource(scope, {
      id: "res-note-attachment",
      memoId: "memo-note",
      originalMemoId: null,
      kind: "attachment",
      mimeType: "application/vnd.excalidraw+json",
      filename: "whiteboard.excalidraw",
      byteSize: 512,
      sha256: "h3",
      width: null,
      height: null,
      createdAt: "2026-01-01T00:00:02.000Z",
      updatedAt: "2026-01-01T00:00:02.000Z",
      url: "/api/v1/resources/res-note-attachment/blob",
      memoTitle: "Regular Note",
      memoExcerpt: "body",
      memoDeleted: false,
    });

    const listed = await listLocalResources(scope);
    expect(listed.resources.map((item) => item.id)).toEqual(["res-note-attachment"]);
    expect(listed.summary).toEqual({ totalCount: 1, totalBytes: 512, imageCount: 0, attachmentCount: 1 });
    expect((await getLocalResource(scope, "res-wb-scene"))?.id).toBe("res-wb-scene");
  });

  test("excludes internal embedded canvas snapshots from listLocalResources while keeping getLocalResource", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-2");
    await putLocalMemo(scope, {
      id: "memo-ec",
      notebookId: "nb-1",
      title: "Rich with canvas",
      excerpt: "",
      tags: [],
      isPinned: false,
      isArchived: false,
      isDeleted: false,
      revision: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      deletedAt: null,
      contentJson: {
        type: "doc",
        content: [
          {
            type: "edgeeverEmbeddedCanvas",
            attrs: { kind: "whiteboard", resourceId: "res-ec-scene", previewResourceId: "res-ec-preview" },
          },
        ],
      },
      contentMarkdown: "![Whiteboard](/api/v1/resources/res-ec-preview/blob)",
      contentText: "",
      contentHash: "hash-ec",
      sourceMemoIds: [],
      mergeSourceCount: 0,
      mergedIntoMemoId: null,
    });
    await putLocalResource(scope, {
      id: "res-ec-scene",
      memoId: "memo-ec",
      originalMemoId: null,
      kind: "attachment",
      mimeType: "application/vnd.excalidraw+json",
      filename: "embedded-canvas.excalidraw",
      byteSize: 128,
      sha256: "ec1",
      width: null,
      height: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      url: "/api/v1/resources/res-ec-scene/blob",
      memoTitle: "Rich with canvas",
      memoExcerpt: "",
      memoDeleted: false,
    });
    await putLocalResource(scope, {
      id: "res-ec-preview",
      memoId: "memo-ec",
      originalMemoId: null,
      kind: "image",
      mimeType: "image/png",
      filename: "embedded-canvas-preview.png",
      byteSize: 256,
      sha256: "ec2",
      width: 200,
      height: 150,
      createdAt: "2026-01-01T00:00:01.000Z",
      updatedAt: "2026-01-01T00:00:01.000Z",
      url: "/api/v1/resources/res-ec-preview/blob",
      memoTitle: "Rich with canvas",
      memoExcerpt: "",
      memoDeleted: false,
    });

    const listed = await listLocalResources(scope);
    expect(listed.resources).toEqual([]);
    expect((await getLocalResource(scope, "res-ec-scene"))?.id).toBe("res-ec-scene");
  });

  test("identifies both Web local_ and Desktop memo_local_ temporary IDs", () => {
    expect(isLocalMemoId("local_123")).toBe(true);
    expect(isLocalMemoId("memo_local_456")).toBe(true);
    expect(isLocalMemoId("memo_durable_789")).toBe(false);
  });

  test("ranks title hits before pinned or newer body matches in local mirror search", async () => {
    const scope = createLocalDataScope("https://notes.example.org", "user-rank");
    const put = (id, title, body, updatedAt, isPinned = false) =>
      putLocalMemo(scope, {
        id,
        notebookId: "nb-1",
        title,
        excerpt: "",
        tags: [],
        isPinned,
        isArchived: false,
        isDeleted: false,
        revision: 1,
        createdAt: updatedAt,
        updatedAt,
        deletedAt: null,
        contentJson: null,
        contentMarkdown: body,
        contentText: body,
        contentHash: `hash-${id}`,
        sourceMemoIds: [],
        mergeSourceCount: 0,
        mergedIntoMemoId: null,
      });

    await put("body-pinned", "周会备忘", "会后整理谷歌密码清单", "2026-05-05T00:00:00.000Z", true);
    await put("untitled-body", "", "谷歌密码在这里", "2026-05-04T00:00:00.000Z", false);
    await put("token-title", "谷歌账号与密码", "内容", "2026-05-01T00:00:00.000Z", false);
    await put("substring-title", "重要谷歌密码", "内容", "2026-05-02T00:00:00.000Z", false);
    await put("prefix-title", "谷歌密码本", "内容", "2026-05-03T00:00:00.000Z", false);
    await put("exact-title", "谷歌密码", "内容", "2026-05-01T00:00:00.000Z", false);

    const res = await listLocalMemos(scope, { q: "谷歌密码", limit: 20 });
    expect(res.memos.map((memo) => memo.id)).toEqual([
      "exact-title",
      "prefix-title",
      "substring-title",
      "token-title",
      "body-pinned",
      "untitled-body",
    ]);
  });

  test("hydrates compact-bootstrapped tables on the next row change instead of blocking sync", async () => {
    const scope = createLocalDataScope("https://notes.example.org", "user-compact-table");
    const header = {
      schemaVersion: 2,
      fields: [{ id: "name", name: "Name", type: "text" }],
      views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
      records: [],
    };
    const makeRecords = (count, prefix = "init") =>
      Array.from({ length: count }, (_, idx) => ({ id: `r_${idx}`, cells: { name: `${prefix}_${idx}` } }));
    const largeInitial = makeRecords(2001);
    const smallInitial = makeRecords(3);
    const makeMemo = (id, rev, doc, extra = {}) => ({
      id,
      notebookId: "nb-1",
      title: `Memo ${id}`,
      excerpt: "",
      tags: [],
      isPinned: false,
      isArchived: false,
      isDeleted: false,
      revision: rev,
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-02T00:00:00.000Z",
      deletedAt: null,
      contentJson: { type: "doc", content: [] },
      contentMarkdown: serializeTableDocument(doc),
      contentText: "",
      contentHash: `hash-${id}-${rev}`,
      sourceMemoIds: [],
      mergeSourceCount: 0,
      mergedIntoMemoId: null,
      ...extra,
    });

    const originals = {
      syncBootstrap: api.syncBootstrap,
      syncChanges: api.syncChanges,
      getMemo: api.getMemo,
      queryTableRecords: api.queryTableRecords,
      tableRecordChanges: api.tableRecordChanges,
    };

    let syncRound = 0;
    let deltaCalls = 0;
    let snapshotReads = 0;
    try {
      api.syncBootstrap = async (params) => {
        if (!params?.tableRecords) {
          throw new ApiRequestError("Upgrade required", 409, "table_upgrade_required");
        }
        return {
          notebooks: [],
          memos: [
            makeMemo("tbl-large", 1, header, { sharedTableRevision: 1, tableRecordCount: 2001, tableTruncated: true }),
            makeMemo("tbl-small", 1, header, { sharedTableRevision: 1, tableRecordCount: 3, tableTruncated: true }),
            { ...makeMemo("note-1", 1, header), contentMarkdown: "Initial note", contentText: "Initial note" },
          ],
          snapshotCursor: 10,
          syncIdentity: "ws-compact",
          totalCount: 3,
          nextAfterId: null,
        };
      };

      api.getMemo = async (memoId, options) => {
        snapshotReads += 1;
        if (memoId === "tbl-large") {
          if (!options?.compactTable) {
            throw new ApiRequestError("Upgrade required", 409, "table_upgrade_required");
          }
          return {
            memo: makeMemo("tbl-large", 2, header, { sharedTableRevision: 2, tableRecordCount: 2001, tableTruncated: true }),
          };
        }
        return {
          memo: makeMemo("tbl-small", 2, { ...header, records: smallInitial }, { sharedTableRevision: 2, tableRecordCount: 3 }),
        };
      };

      api.queryTableRecords = async () => ({
        revision: 2,
        schemaRevision: 1,
        header,
        sourceRowCount: 2001,
        records: largeInitial,
        next: null,
      });

      api.tableRecordChanges = async () => {
        deltaCalls += 1;
        return {
          header,
          recordCount: 2001,
          next: null,
          changes: [{ id: "r_0", cells: { name: "edited_0" }, position: 0, revision: 3, deleted: false }],
        };
      };

      api.syncChanges = async ({ cursor }) => {
        syncRound += 1;
        if (syncRound === 1 && cursor === 10) {
          return {
            changes: [
              {
                entityType: "memo",
                entityId: "tbl-large",
                operation: "upsert",
                cursor: 11,
                changedAt: "2027-01-02T01:00:00.000Z",
                tableRecords: true,
                memo: makeMemo("tbl-large", 2, header, { sharedTableRevision: 2, tableRecordCount: 2001, tableTruncated: true }),
              },
              {
                entityType: "memo",
                entityId: "tbl-small",
                operation: "upsert",
                cursor: 12,
                changedAt: "2027-01-02T01:00:01.000Z",
                tableRecords: true,
                memo: makeMemo("tbl-small", 2, header, { sharedTableRevision: 2, tableRecordCount: 3, tableTruncated: true }),
              },
              {
                entityType: "memo",
                entityId: "note-1",
                operation: "upsert",
                cursor: 13,
                changedAt: "2027-01-02T01:00:02.000Z",
                memo: { ...makeMemo("note-1", 2, header), contentMarkdown: "Updated note", contentText: "Updated note" },
              },
            ],
            cursor: 13,
            hasMore: false,
            serverCursor: 13,
            syncIdentity: "ws-compact",
          };
        }
        return {
          changes: [
            {
              entityType: "memo",
              entityId: "tbl-large",
              operation: "upsert",
              cursor: 14,
              changedAt: "2027-01-02T02:00:00.000Z",
              tableRecords: true,
              memo: makeMemo("tbl-large", 3, header, { sharedTableRevision: 3, tableRecordCount: 2001, tableTruncated: true }),
            },
          ],
          cursor: 14,
          hasMore: false,
          serverCursor: 14,
          syncIdentity: "ws-compact",
        };
      };

      expect(await syncLocalMirror(scope)).toEqual({ bootstrapped: true, changed: 3 });
      expect(await syncLocalMirror(scope)).toEqual({ bootstrapped: false, changed: 3 });
      expect((await localDb.syncMeta.get([scope, "cursor"]))?.value).toBe("13");
      expect((await getLocalMemo(scope, "note-1"))?.contentMarkdown).toBe("Updated note");
      expect(parseTableDocument((await getLocalMemo(scope, "tbl-large"))?.contentMarkdown)?.records).toHaveLength(2001);
      expect(parseTableDocument((await getLocalMemo(scope, "tbl-small"))?.contentMarkdown)?.records).toHaveLength(3);
      expect(deltaCalls).toBe(0);

      const snapshotsBeforeIncremental = snapshotReads;
      expect(await syncLocalMirror(scope)).toEqual({ bootstrapped: false, changed: 1 });
      expect((await localDb.syncMeta.get([scope, "cursor"]))?.value).toBe("14");
      expect(deltaCalls).toBe(1);
      expect(snapshotReads).toBe(snapshotsBeforeIncremental);
      const largeMemo = await getLocalMemo(scope, "tbl-large");
      expect(largeMemo?.tableTruncated).toBe(false);
      expect(parseTableDocument(largeMemo?.contentMarkdown)?.records[0]).toEqual({
        id: "r_0",
        cells: { name: "edited_0" },
      });
    } finally {
      Object.assign(api, originals);
    }
  });
});
