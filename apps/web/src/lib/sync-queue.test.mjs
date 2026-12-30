import { afterEach, describe, expect, test } from "bun:test";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import { TemplateCreateSchema, markdownToDoc, serializeTableDocument } from "@edgeever/shared";

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;

const { localDb } = await import("./local-db.ts");
const { api, ApiRequestError } = await import("./api.ts");
const { createLocalDataScope, createLocalMemo, getLocalMemo, putLocalMemo, createLocalResource, listLocalResources } = await import("./local-mirror.ts");
const { discardWebConflicts, getMemoUpdateQueueId, queueLocalAction, queueMemoCreate, queueMemoDelete, queueMemoUpdate, syncQueuedChanges } = await import("./sync-queue.ts");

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

test("syncs a notebook trash as one request and keeps it queued when the server rejects it", async () => {
  const previousOnline = globalThis.navigator?.onLine;
  if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
  const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
  const original = api.trashNotebook;
  const calls = [];
  await queueLocalAction(scope, "notebook.trash", "nb-root", { notebookId: "nb-root", notebookIds: ["nb-child", "nb-root"] });
  api.trashNotebook = async (id) => {
    calls.push(id);
    throw new ApiRequestError("Not found", 404, "not_found");
  };
  try {
    expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 0, failed: 1 });
    const [item] = await localDb.syncQueue.toArray();
    expect(item).toMatchObject({ kind: "notebook.trash", status: "error", lastErrorCode: "not_found" });

    api.trashNotebook = async (id) => { calls.push(id); return { ok: true }; };
    await localDb.syncQueue.update(item.id, { nextAttemptAt: null });
    expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 1, failed: 0 });
    expect(await localDb.syncQueue.toArray()).toEqual([]);
    expect(calls).toEqual(["nb-root", "nb-root"]);
  } finally {
    api.trashNotebook = original;
    if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: previousOnline });
  }
});

describe("web sync conflict recovery", () => {
  test("replays a sent table edit before a successor queued while its response was lost", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const createdMemo = await createLocalMemo(scope, { notebookId: "inbox" });
    const markdown = (text) => serializeTableDocument({ schemaVersion: 1, fields: [{ id: "name", name: "Name", type: "text" }], view: { filters: [], sort: null }, records: [{ id: "row", cells: { name: text } }] });
    const base = { ...createdMemo, id: "table-replayed", title: "Table", contentMarkdown: markdown("Original"), revision: 1, contentHash: "hash-1", sharedTableRevision: 1 };
    await putLocalMemo(scope, base);
    const enqueue = (text) => queueMemoUpdate({ memoId: base.id, title: base.title, tags: [], expectedRevision: 1, expectedContentHash: "hash-1", editSessionId: "session", tableBase: base, contentMarkdown: markdown(text), contentJson: markdownToDoc(markdown(text)) }, scope);
    await enqueue("First edit");
    const received = [];
    const receipts = new Map();
    let startResponse;
    let lostResponse;
    const started = new Promise((resolve) => { startResponse = resolve; });
    const dropResponse = new Promise((resolve) => { lostResponse = resolve; });
    let cloudRevision = 1;
    const original = { createMemoEditSession: api.createMemoEditSession, updateTableRecords: api.updateTableRecords };
    api.createMemoEditSession = async () => ({ editSession: { id: "session", baseRevision: cloudRevision, baseContentHash: `hash-${cloudRevision}`, sharedTable: true } });
    api.updateTableRecords = async (_id, mutation) => {
      received.push(mutation);
      const replay = receipts.get(mutation.mutationId);
      if (replay) return { receipt: replay };
      if (mutation.expectedRevision !== cloudRevision) throw new ApiRequestError("stale", 409, "revision_conflict");
      cloudRevision++;
      const receipt = { revision: cloudRevision, tableRevision: cloudRevision, updatedAt: new Date().toISOString(), contentHash: `hash-${cloudRevision}` };
      receipts.set(mutation.mutationId, receipt);
      if (received.length === 1) {
        startResponse();
        await dropResponse;
        throw new TypeError("Response lost after commit");
      }
      return { receipt };
    };
    try {
      const first = syncQueuedChanges({ scope });
      await started;
      await enqueue("Successor edit");
      lostResponse();
      await first;
      // The original page can close before marking the lost response as an error.
      await localDb.syncQueue.update(getMemoUpdateQueueId(base.id), { status: "syncing", claimId: "closed-page", nextAttemptAt: null });
      expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 1, conflicted: 0 });
      expect(received[1].mutationId).toBe(received[0].mutationId);
      expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 1, conflicted: 0 });
      expect(received[2]).toMatchObject({ expectedRevision: 2, puts: [{ id: "row", cells: { name: "Successor edit" } }] });
      expect(cloudRevision).toBe(3);
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId(base.id))).toBeUndefined();
    } finally {
      Object.assign(api, original);
    }
  });

  test("confirmed note deletions clear only their older local conflicts", async () => {
    const previousOnline = globalThis.navigator?.onLine;
    if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const old = "2026-01-01T00:00:00.000Z";
    for (const memoId of ["memo-single", "memo-batch", "memo-trash", "memo-unrelated"]) {
      await localDb.syncQueue.put({
        id: getMemoUpdateQueueId(memoId), kind: "memo.update", scope, memoId,
        status: "conflict", payload: { memoId }, attemptCount: 1,
        lastError: "conflict", nextAttemptAt: null, claimId: null,
        createdAt: old, updatedAt: old,
      });
    }
    await queueMemoDelete(scope, { memoId: "memo-single", permanent: false });
    await queueLocalAction(scope, "memo.deleteBatch", "batch", { memoIds: ["memo-batch"], permanent: true });
    await queueLocalAction(scope, "memo.emptyTrash", "trash", { memoIds: ["memo-trash"] });
    const original = { deleteMemo: api.deleteMemo, deleteMemos: api.deleteMemos, emptyTrash: api.emptyTrash };
    api.deleteMemo = async () => ({ ok: true });
    api.deleteMemos = async () => ({ ok: true, deleted: 1 });
    api.emptyTrash = async () => ({ ok: true, deleted: 1 });
    try {
      expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 3, conflicted: 0 });
      for (const memoId of ["memo-single", "memo-batch", "memo-trash"]) {
        expect(await localDb.syncQueue.get(getMemoUpdateQueueId(memoId))).toBeUndefined();
      }
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId("memo-unrelated"))).toBeDefined();
    } finally {
      Object.assign(api, original);
      if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: previousOnline });
    }
  });

  test("clears older conflicts with content and keeps newer ones after a confirmed deletion", async () => {
    const scope = createLocalDataScope("http://localhost", "user-1");
    const old = "2026-01-01T00:00:00.000Z";
    const newer = "2099-01-01T00:00:00.000Z";
    const olderId = "memo-with-older-conflict";
    const newerId = "memo-with-newer-conflict";
    const newerErrorId = "memo-with-newer-update-error";
    const body = markdownToDoc("Unsynced text");
    for (const [memoId, createdAt] of [[olderId, old], [newerId, newer], [newerErrorId, newer]]) {
      await localDb.syncQueue.put({
        id: getMemoUpdateQueueId(memoId), kind: "memo.update", scope, memoId,
        status: "conflict", payload: { memoId, title: "Unsynced title", contentMarkdown: "Unsynced text", contentJson: body },
        attemptCount: 1, lastError: "conflict", nextAttemptAt: null, claimId: null, createdAt, updatedAt: createdAt,
      });
      await localDb.drafts.put({ memoId, title: "Unsynced title", contentJson: body, tagsText: "", updatedAt: createdAt });
      await queueMemoDelete(scope, { memoId, permanent: false });
    }
    await localDb.syncQueue.update(getMemoUpdateQueueId(newerErrorId), {
      status: "error", lastErrorCode: "not_found", nextAttemptAt: newer,
    });
    const original = api.deleteMemo;
    api.deleteMemo = async () => ({ ok: true });
    try {
      expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 3, failed: 0 });
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId(olderId))).toBeUndefined();
      expect(await localDb.drafts.get(olderId)).toBeUndefined();
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId(newerId))).toMatchObject({
        status: "conflict", lastError: "conflict", payload: { contentMarkdown: "Unsynced text", contentJson: body },
      });
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId(newerErrorId))).toMatchObject({
        status: "error", lastErrorCode: "not_found", payload: { contentMarkdown: "Unsynced text", contentJson: body },
      });
    } finally {
      api.deleteMemo = original;
    }
  });

  test("failed note deletion preserves the local conflict", async () => {
    const previousOnline = globalThis.navigator?.onLine;
    if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    await localDb.syncQueue.put({
      id: getMemoUpdateQueueId("memo-failed"), kind: "memo.update", scope, memoId: "memo-failed",
      status: "conflict", payload: { memoId: "memo-failed" }, attemptCount: 1,
      lastError: "conflict", nextAttemptAt: null, claimId: null,
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await queueMemoDelete(scope, { memoId: "memo-failed", permanent: false });
    const original = api.deleteMemo;
    api.deleteMemo = async () => { throw new Error("offline"); };
    try {
      expect(await syncQueuedChanges({ scope })).toMatchObject({ failed: 1 });
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId("memo-failed"))).toMatchObject({ status: "conflict" });
    } finally {
      api.deleteMemo = original;
      if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: previousOnline });
    }
  });

  test("preserves a newer draft written while a memo update is in flight", async () => {
    const previousOnline = globalThis.navigator?.onLine;
    if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const createdMemo = await createLocalMemo(scope, { notebookId: "inbox" });
    const remoteMemo = {
      ...createdMemo,
      id: "memo-draft-in-flight",
      revision: 1,
      contentHash: "hash-1",
    };
    const syncedContent = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "synced snapshot" }] }] };
    const newerContent = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "still typing" }] }] };
    await putLocalMemo(scope, remoteMemo);
    await queueMemoUpdate({
      memoId: remoteMemo.id,
      expectedRevision: 1,
      expectedContentHash: "hash-1",
      editSessionId: "edit-a",
      title: "Synced snapshot",
      contentJson: syncedContent,
      tags: [],
    }, scope);

    let updateStarted;
    let releaseUpdate;
    const updateStartedPromise = new Promise((resolve) => { updateStarted = resolve; });
    const releaseUpdatePromise = new Promise((resolve) => { releaseUpdate = resolve; });
    const original = {
      createMemoEditSession: api.createMemoEditSession,
      updateMemo: api.updateMemo,
    };
    api.createMemoEditSession = async () => ({ editSession: { id: "fresh-edit", baseRevision: 1, baseContentHash: "hash-1" } });
    api.updateMemo = async (_memoId, payload) => {
      updateStarted();
      await releaseUpdatePromise;
      return { memo: { ...remoteMemo, ...payload, revision: 2, contentHash: "hash-2" } };
    };

    try {
      const callbackOrder = [];
      const syncing = syncQueuedChanges({
        scope,
        onMemoAcknowledged: () => callbackOrder.push("acknowledged"),
        onSynced: () => callbackOrder.push("synced"),
      });
      await updateStartedPromise;
      await localDb.drafts.put({
        memoId: remoteMemo.id,
        title: "Still typing",
        tagsText: "",
        contentJson: newerContent,
        updatedAt: "2099-01-01T00:00:00.000Z",
      });
      releaseUpdate();

      expect(await syncing).toMatchObject({ synced: 1, conflicted: 0 });
      expect(callbackOrder).toEqual(["acknowledged", "synced"]);
      expect(await localDb.drafts.get(remoteMemo.id)).toMatchObject({
        title: "Still typing",
        contentJson: newerContent,
      });
    } finally {
      api.createMemoEditSession = original.createMemoEditSession;
      api.updateMemo = original.updateMemo;
      if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: previousOnline });
    }
  });

  test("sends a delete and clears empty edits written at the temporary ID after create acknowledgement", async () => {
    const { createWebRepository } = await import("./repository.ts");
    const previousWindow = globalThis.window;
    globalThis.window = Object.assign(new EventTarget(), { setTimeout, location: { hostname: "localhost" } });
    const scope = createLocalDataScope("http://localhost", "user-1");
    const repository = createWebRepository(scope);
    const { memo: local } = await repository.createMemo({ notebookId: "inbox" });
    const remote = { ...local, id: "memo-created-then-deleted", revision: 1, contentHash: "cloud" };
    const edit = { title: "", contentJson: local.contentJson, tags: [],
      expectedRevision: 0, expectedContentHash: local.contentHash, editSessionId: "local-edit" };
    const original = { createMemo: api.createMemo, deleteMemo: api.deleteMemo, createMemoEditSession: api.createMemoEditSession,
      getMemo: api.getMemo };
    const calls = [];
    api.createMemo = async () => {
      await repository.updateMemo(local, edit);
      return { memo: remote };
    };
    api.deleteMemo = async id => { calls.push(id); remote.isDeleted = true; return { ok: true }; };
    api.createMemoEditSession = async () => { throw new ApiRequestError("Not found", 404, "not_found"); };
    api.getMemo = async () => ({ memo: remote });
    try {
      await syncQueuedChanges({ scope, onSynced: async (memo, item) => {
        if (item.kind !== "memo.create") return;
        await repository.updateMemo(local, edit);
        await repository.deleteMemo(local.id);
      } });
      expect(calls).toEqual([remote.id]);
      expect(remote.isDeleted).toBe(true);
      expect(await getLocalMemo(scope, remote.id)).toMatchObject({ isDeleted: true });
      expect(await getLocalMemo(scope, local.id)).toBeNull();
      expect(await localDb.syncQueue.toArray()).toEqual([]);
    } finally {
      Object.assign(api, original);
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    }
  });

  test("repairs old alias rows and clears a backed-off empty remote edit after the confirmed delete", async () => {
    const scope = createLocalDataScope("http://localhost", "user-1");
    const local = await createLocalMemo(scope, { notebookId: "inbox" });
    const remote = { ...local, id: "memo-stale-alias", isDeleted: true, deletedAt: "2026-10-01T00:00:00Z" };
    await putLocalMemo(scope, { ...local, isDeleted: true, deletedAt: remote.deletedAt });
    await putLocalMemo(scope, remote);
    await localDb.idMappings.put({ scope, temporaryId: local.id, remoteId: remote.id, createdAt: remote.deletedAt });
    const payload = { memoId: local.id, title: "", contentJson: local.contentJson, tags: [],
      expectedRevision: 0, expectedContentHash: local.contentHash, editSessionId: "previous-session" };
    await queueMemoUpdate(payload, scope);
    await queueMemoDelete(scope, { memoId: local.id, permanent: false });
    await queueMemoUpdate({ ...payload, memoId: remote.id }, scope);
    await localDb.syncQueue.update(getMemoUpdateQueueId(remote.id), {
      status: "error", attemptCount: 21, lastErrorCode: "not_found", nextAttemptAt: "2099-10-01T00:00:00Z",
    });
    const original = { deleteMemo: api.deleteMemo, createMemoEditSession: api.createMemoEditSession };
    const deleted = [];
    api.deleteMemo = async id => { deleted.push(id); return { ok: true }; };
    api.createMemoEditSession = async () => { throw new Error("The backed-off update should not be retried"); };
    try {
      expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 1, failed: 0 });
      expect(deleted).toEqual([remote.id]);
      expect(await getLocalMemo(scope, local.id)).toBeNull();
      expect(await getLocalMemo(scope, remote.id)).toMatchObject({ isDeleted: true });
      expect(await localDb.syncQueue.toArray()).toEqual([]);
    } finally {
      Object.assign(api, original);
    }
  });

  test("keeps a meaningful edit on a server-confirmed deleted note recoverable without retrying it", async () => {
    const scope = createLocalDataScope("http://localhost", "user-1");
    const originalMemo = await createLocalMemo(scope, { notebookId: "inbox" });
    const memo = { ...originalMemo, id: "memo-deleted-remotely" };
    await putLocalMemo(scope, memo);
    const edit = { memoId: memo.id, title: "Keep this edit", contentJson: markdownToDoc("Draft"), tags: ["unsent"],
      expectedRevision: 3, expectedContentHash: "previous", editSessionId: "edit" };
    await queueMemoUpdate(edit, scope);
    const original = { createMemoEditSession: api.createMemoEditSession, getMemo: api.getMemo };
    api.createMemoEditSession = async () => { throw new ApiRequestError("Not found", 404, "not_found"); };
    api.getMemo = async (id, options) => {
      expect([id, options]).toEqual([memo.id, { includeDeleted: true }]);
      return { memo: { ...memo, isDeleted: true, deletedAt: memo.createdAt } };
    };
    try {
      expect(await syncQueuedChanges({ scope })).toMatchObject({ failed: 0, conflicted: 1 });
      expect(await getLocalMemo(scope, memo.id)).toMatchObject({ isDeleted: true });
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId(memo.id))).toMatchObject({
        status: "conflict", lastErrorCode: "memo_deleted", payload: edit,
      });
      expect(await syncQueuedChanges({ scope })).toMatchObject({ attempted: 0 });
    } finally {
      Object.assign(api, original);
    }
  });

  test("preserves a draft written while a new memo create request is in flight", async () => {
    const previousOnline = globalThis.navigator?.onLine;
    if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const localMemo = await createLocalMemo(scope, { notebookId: "inbox" });
    await queueMemoCreate(scope, {
      temporaryId: localMemo.id,
      notebookId: localMemo.notebookId,
      title: "",
      contentMarkdown: "",
      tags: [],
      createdAt: localMemo.createdAt,
      updatedAt: localMemo.updatedAt,
    });

    let createStarted;
    let releaseCreate;
    const createStartedPromise = new Promise((resolve) => { createStarted = resolve; });
    const releaseCreatePromise = new Promise((resolve) => { releaseCreate = resolve; });
    const remoteMemo = {
      ...localMemo,
      id: "memo-remote",
      revision: 1,
      contentHash: "remote-empty-hash",
    };
    const originalCreateMemo = api.createMemo;
    api.createMemo = async () => {
      createStarted();
      await releaseCreatePromise;
      return { memo: remoteMemo };
    };

    try {
      const syncing = syncQueuedChanges({ scope });
      await createStartedPromise;
      await localDb.drafts.put({
        memoId: localMemo.id,
        title: "Pasted while syncing",
        tagsText: "important",
        contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "must survive" }] }] },
        updatedAt: "2099-01-01T00:00:00.000Z",
      });
      releaseCreate();

      expect(await syncing).toMatchObject({ synced: 1, failed: 0 });
      expect(await localDb.drafts.get(localMemo.id)).toBeUndefined();
      expect(await localDb.drafts.get(remoteMemo.id)).toMatchObject({ title: "Pasted while syncing" });
      expect(await getLocalMemo(scope, remoteMemo.id)).toMatchObject({
        title: "Pasted while syncing",
        contentText: "must survive",
        revision: remoteMemo.revision,
        contentHash: remoteMemo.contentHash,
      });
    } finally {
      api.createMemo = originalCreateMemo;
      if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: previousOnline });
    }
  });

  test("rebases an edit queued before a new memo receives its remote id", async () => {
    const previousOnline = globalThis.navigator?.onLine;
    if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const localMemo = await createLocalMemo(scope, { notebookId: "inbox" });
    await queueMemoCreate(scope, {
      temporaryId: localMemo.id,
      notebookId: localMemo.notebookId,
      title: "",
      contentMarkdown: "",
      tags: [],
      createdAt: localMemo.createdAt,
      updatedAt: localMemo.updatedAt,
    });
    await queueMemoUpdate({
      memoId: localMemo.id,
      expectedRevision: 0,
      expectedContentHash: localMemo.contentHash,
      editSessionId: `local-edit:${localMemo.id}`,
      title: "Queued edit",
      contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "queued body" }] }] },
      tags: [],
    }, scope);
    const remoteMemo = { ...localMemo, id: "memo-remote-rebased", revision: 0, contentHash: "remote-base-hash" };
    const original = {
      createMemo: api.createMemo,
      createMemoEditSession: api.createMemoEditSession,
      updateMemo: api.updateMemo,
    };
    let receivedUpdate = null;
    api.createMemo = async () => ({ memo: remoteMemo });
    api.createMemoEditSession = async () => ({
      editSession: {
        id: "fresh-remote-session",
        baseRevision: remoteMemo.revision,
        baseContentHash: remoteMemo.contentHash,
      },
    });
    api.updateMemo = async (_memoId, payload) => {
      receivedUpdate = payload;
      return { memo: { ...remoteMemo, ...payload, revision: remoteMemo.revision + 1, contentHash: "updated-hash" } };
    };

    try {
      await syncQueuedChanges({ scope });
      const update = await localDb.syncQueue.get(getMemoUpdateQueueId(remoteMemo.id));
      expect(update).toMatchObject({
        memoId: remoteMemo.id,
        payload: {
          memoId: remoteMemo.id,
          expectedRevision: remoteMemo.revision,
          expectedContentHash: remoteMemo.contentHash,
          title: "Queued edit",
        },
      });
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId(localMemo.id))).toBeUndefined();

      expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 1, conflicted: 0 });
      expect(receivedUpdate).toMatchObject({
        expectedRevision: remoteMemo.revision,
        expectedContentHash: remoteMemo.contentHash,
        editSessionId: "fresh-remote-session",
        title: "Queued edit",
      });
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId(remoteMemo.id))).toBeUndefined();
    } finally {
      api.createMemo = original.createMemo;
      api.createMemoEditSession = original.createMemoEditSession;
      api.updateMemo = original.updateMemo;
      if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: previousOnline });
    }
  });

  test("restores the authoritative remote memo and removes the conflict", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const memo = await createLocalMemo(scope, { notebookId: "inbox", title: "Local draft" });
    const remote = { ...memo, title: "Remote version", revision: 4 };
    const originalGetMemo = api.getMemo;
    api.getMemo = async () => ({ memo: remote });
    await localDb.syncQueue.put({
      id: "memo.update:conflict",
      kind: "memo.update",
      scope,
      memoId: memo.id,
      status: "conflict",
      payload: { memoId: memo.id, expectedRevision: 0, expectedContentHash: memo.contentHash, editSessionId: "session", title: "Local draft", contentJson: memo.contentJson, tags: [] },
      attemptCount: 1,
      lastError: "conflict",
      nextAttemptAt: null,
      claimId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    expect(await discardWebConflicts(scope)).toBe(1);
    expect((await getLocalMemo(scope, memo.id))?.title).toBe("Remote version");
    expect(await localDb.syncQueue.get("memo.update:conflict")).toBeUndefined();
    api.getMemo = originalGetMemo;
  });

  test("explicitly discards an old conflict when its cloud note is gone", async () => {
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const memo = await createLocalMemo(scope, { notebookId: "inbox", title: "Deleted cloud note" });
    await localDb.syncQueue.put({
      id: getMemoUpdateQueueId(memo.id), kind: "memo.update", scope, memoId: memo.id,
      status: "conflict", payload: { memoId: memo.id }, attemptCount: 1,
      lastError: "conflict", nextAttemptAt: null, claimId: null,
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const original = api.getMemo;
    api.getMemo = async () => { throw new ApiRequestError("Not found", 404, "not_found"); };
    try {
      expect(await discardWebConflicts(scope)).toBe(1);
      expect(await localDb.syncQueue.get(getMemoUpdateQueueId(memo.id))).toBeUndefined();
      expect(await getLocalMemo(scope, memo.id)).toBeNull();
    } finally {
      api.getMemo = original;
    }
  });

  test("uploads an offline resource and rewrites its memo reference", async () => {
    const previousCaches = globalThis.caches;
    const previousOnline = globalThis.navigator?.onLine;
    if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
    const entries = new Map();
    globalThis.caches = {
      open: async () => ({
        put: async (key, response) => entries.set(key, response),
        match: async (key) => entries.get(key) ?? undefined,
        delete: async (key) => entries.delete(key),
      }),
    };
    const scope = createLocalDataScope("https://demo.edgeever.org", "user-1");
    const memo = await createLocalMemo(scope, { notebookId: "inbox", title: "With file" });
    const staged = await createLocalResource(scope, memo.id, new File(["offline"], "offline.txt", { type: "text/plain" }));
    const localMemo = await getLocalMemo(scope, memo.id);
    const placeholderMemo = {
      ...localMemo,
      contentMarkdown: `[offline](${staged.url})`,
      contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: staged.url }] }] },
    };
    await putLocalMemo(scope, placeholderMemo);
    await queueLocalAction(scope, "resource.create", staged.id, {
      resourceId: staged.id,
      memoId: memo.id,
      filename: staged.filename,
      mimeType: staged.mimeType,
      url: staged.url,
    }, memo.id);

    const original = {
      uploadMemoResource: api.uploadMemoResource,
      getMemo: api.getMemo,
      createMemoEditSession: api.createMemoEditSession,
      updateMemo: api.updateMemo,
    };
    const remoteResource = { ...staged, id: "resource-remote", url: "/api/v1/resources/resource-remote/blob" };
    const remoteMemo = { ...placeholderMemo, contentMarkdown: `[offline](${staged.url})` };
    api.uploadMemoResource = async () => ({ resource: remoteResource });
    api.getMemo = async () => ({ memo: remoteMemo });
    api.createMemoEditSession = async () => ({ editSession: { id: "edit-1", baseRevision: 1, baseContentHash: remoteMemo.contentHash } });
    api.updateMemo = async (_memoId, payload) => ({ memo: { ...remoteMemo, ...payload, contentHash: "patched", revision: 2 } });

    try {
      const result = await syncQueuedChanges({ scope });
      expect(result.synced).toBe(1);
      expect((await getLocalMemo(scope, memo.id))?.contentMarkdown).toContain(remoteResource.url);
      expect((await listLocalResources(scope)).resources[0]?.id).toBe(remoteResource.id);
      expect(await localDb.syncQueue.count()).toBe(0);
    } finally {
      api.uploadMemoResource = original.uploadMemoResource;
      api.getMemo = original.getMemo;
      api.createMemoEditSession = original.createMemoEditSession;
      api.updateMemo = original.updateMemo;
      globalThis.caches = previousCaches;
      if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: previousOnline });
    }
  });
});

test("replays offline appearance edits and explicit resets without dropping fields", async () => {
  const { createLocalNotebook, updateLocalNotebook, getLocalNotebook } = await import("./local-mirror.ts");
  const scope = createLocalDataScope("https://demo.edgeever.org", "appearance-user");
  const notebook = { ...await createLocalNotebook(scope, { name: "Heimnetz" }), id: "nb_appearance" };
  await localDb.notebooks.put({ ...notebook, scope });
  const original = api.updateNotebook;
  const previousNavigator = globalThis.navigator;
  globalThis.navigator = { onLine: true };
  try {
    for (const appearance of [
      { icon: "network", color: "#2563eb", textColor: "#dc2626", colorTarget: "both", isBold: true, iconInverted: true, rowInverted: true },
      { icon: null, color: null, textColor: null, colorTarget: "icon", isBold: false, iconInverted: false, rowInverted: false },
    ]) {
      await updateLocalNotebook(scope, notebook.id, appearance);
      expect(await getLocalNotebook(scope, notebook.id)).toMatchObject(appearance);
      await queueLocalAction(scope, "notebook.update", notebook.id, { notebookId: notebook.id, ...appearance });
      let uploaded;
      api.updateNotebook = async (id, input) => {
        expect(id).toBe(notebook.id);
        uploaded = input;
        return { notebook: { ...notebook, ...appearance } };
      };
      expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 1, failed: 0 });
      expect(uploaded).toMatchObject(appearance);
      expect(await getLocalNotebook(scope, notebook.id)).toMatchObject(appearance);
    }
  } finally {
    api.updateNotebook = original;
    globalThis.navigator = previousNavigator;
  }
});

test("syncs template.create with null description through the server contract", async () => {
  const previousOnline = globalThis.navigator?.onLine;
  if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
  const scope = createLocalDataScope("https://demo.edgeever.org", "template-user");
  const contentMarkdown = "# Template source\n\nBody text";
  const original = api.createTemplate;
  const calls = [];
  api.createTemplate = async (payload) => {
    calls.push(payload);
    const parsed = TemplateCreateSchema.parse(payload);
    return {
      template: {
        id: "tpl-cloud",
        name: parsed.name,
        description: parsed.description ?? null,
        title: parsed.title ?? null,
        contentMarkdown: parsed.contentMarkdown ?? "",
        contentJson: markdownToDoc(""),
        tags: parsed.tags ?? [],
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z",
      },
    };
  };
  try {
    await queueLocalAction(scope, "template.create", "tpl-local", {
      name: "Saved template",
      memoId: "memo_source",
      title: "Saved template",
      contentMarkdown,
      tags: ["template"],
      temporaryId: "tpl-local",
    });
    expect(await syncQueuedChanges({ scope })).toMatchObject({ synced: 1, failed: 0 });
    expect(calls).toEqual([{
      name: "Saved template",
      description: null,
      title: "Saved template",
      contentMarkdown,
      tags: ["template"],
    }]);
    expect(TemplateCreateSchema.parse(calls[0])).toMatchObject({ description: null });
    expect(await localDb.syncQueue.toArray()).toEqual([]);
  } finally {
    api.createTemplate = original;
    if (globalThis.navigator) Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: previousOnline });
  }
});

test("a suspension flush during manual sync sends the successor against the acknowledged base", async () => {
  const scope = "https://example.test|user-1";
  const memo = { ...await createLocalMemo(scope, { notebookId: "inbox" }), id: "memo-suspended" };
  const enqueue = title => queueMemoUpdate({
    memoId: memo.id, expectedRevision: 1, expectedContentHash: "hash-1",
    editSessionId: "session", title, contentJson: memo.contentJson, tags: [],
  }, scope);
  const original = { createMemoEditSession: api.createMemoEditSession, updateMemo: api.updateMemo };
  let revision = 1;
  const sent = [];
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  api.createMemoEditSession = async () => ({
    editSession: { id: "session", baseRevision: revision, baseContentHash: `hash-${revision}` },
  });
  api.updateMemo = async (_, payload) => {
    sent.push([payload.title, payload.expectedRevision]);
    started.resolve();
    await resume.promise;
    revision++;
    return { memo: { ...memo, ...payload, revision, contentHash: `hash-${revision}` } };
  };
  try {
    await enqueue("First");
    const manual = syncQueuedChanges({ scope });
    await started.promise;
    await enqueue("Last");
    let active = true;
    const stale = syncQueuedChanges({ scope, isCurrentScope: () => active });
    active = false;
    const flush = syncQueuedChanges({ scope });
    const duplicate = syncQueuedChanges({ scope });
    resume.resolve();
    const [skipped, , firstFlush, secondFlush] = await Promise.all([stale, manual, flush, duplicate]);
    expect(skipped.attempted).toBe(0);
    expect(firstFlush).toBe(secondFlush);
    expect(sent).toEqual([["First", 1], ["Last", 2]]);
    expect(await localDb.syncQueue.count()).toBe(0);
  } finally {
    resume.resolve();
    Object.assign(api, original);
  }
});

test("offline suspension keeps the edit queued for a single reconnect upload", async () => {
  const scope = "https://example.test|offline";
  const previousWindow = globalThis.window;
  const previousOnline = Object.getOwnPropertyDescriptor(navigator, "onLine");
  const original = { createMemoEditSession: api.createMemoEditSession, updateMemo: api.updateMemo };
  const calls = [];
  globalThis.window = Object.assign(new EventTarget(), { location: { hostname: "example.test" } });
  Object.defineProperty(navigator, "onLine", { configurable: true, writable: true, value: false });
  api.createMemoEditSession = async () => ({
    editSession: { id: "session", baseRevision: 1, baseContentHash: "hash-1" },
  });
  api.updateMemo = async (id, payload) => {
    calls.push(payload.title);
    return { memo: { id, ...payload, revision: 2, contentHash: "hash-2" } };
  };
  try {
    await queueMemoUpdate({
      memoId: "offline", expectedRevision: 1, expectedContentHash: "hash-1",
      editSessionId: "session", title: "Offline edit", contentJson: markdownToDoc("Offline"), tags: [],
    }, scope);
    expect((await syncQueuedChanges({ scope })).attempted).toBe(0);
    expect(await localDb.syncQueue.get(getMemoUpdateQueueId("offline"))).toMatchObject({ status: "pending" });
    navigator.onLine = true;
    await Promise.all([syncQueuedChanges({ scope }), syncQueuedChanges({ scope })]);
    expect(calls).toEqual(["Offline edit"]);
    expect(await localDb.syncQueue.count()).toBe(0);
  } finally {
    Object.assign(api, original);
    globalThis.window = previousWindow;
    if (previousOnline) Object.defineProperty(navigator, "onLine", previousOnline);
    else delete navigator.onLine;
  }
});
