import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import {
  createWhiteboardDocument,
  markdownToDoc,
  parseWhiteboardDocument,
  serializeWhiteboardDocument,
  whiteboardFallbackMarkdown,
} from "@edgeever/shared";
import {
  classifyWhiteboardUpdate,
  clearWhiteboardDraft,
  getPendingWhiteboardSave,
  migrateWhiteboardDraft,
  readWhiteboardDraft,
  registerPendingWhiteboardSave,
  remapPendingWhiteboardSave,
  saveWhiteboardMemo,
  shouldRestoreWhiteboardDraft,
  shouldScheduleWhiteboardAutoSave,
  shouldUploadWhiteboardScene,
  validateWhiteboardSceneBlob,
  writeWhiteboardDraft,
} from "./whiteboard-save";

const makeMemo = (document = createWhiteboardDocument(), overrides = {}) => {
  const contentMarkdown = serializeWhiteboardDocument(document);
  return {
    id: "memo_wb_1",
    notebookId: "nb_1",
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
    contentMarkdown,
    contentJson: markdownToDoc(whiteboardFallbackMarkdown(document)),
    contentText: "",
    contentHash: "hash_1",
    sourceMemoIds: [],
    mergeSourceCount: 0,
    mergedIntoMemoId: null,
    ...overrides,
  };
};

describe("whiteboard save helpers", () => {
  test("uploads scene and preview resources, commits fallback markdown, and preserves tags", async () => {
    const uploads = [];
    let payload = null;
    const memo = makeMemo();
    const repository = {
      uploadMemoResource: async (_memoId, file) => {
        uploads.push({ name: file.name, type: file.type });
        const id = uploads.length === 1 ? "res_scene" : "res_preview";
        return { resource: { id } };
      },
      updateMemo: async (current, input) => {
        payload = input;
        return {
          memo: {
            ...current,
            ...input,
            revision: current.revision + 1,
            contentHash: "hash_2",
          },
          queued: true,
        };
      },
      getMemo: async () => ({ memo }),
      deleteResource: async () => ({ ok: true }),
    };

    const result = await saveWhiteboardMemo(
      repository,
      memo,
      createWhiteboardDocument(),
      "System Map",
      "session_1",
      {
        sceneJson: JSON.stringify({ type: "excalidraw", version: 2, elements: [] }),
        previewPng: new Blob(["png"], { type: "image/png" }),
        elementCount: 3,
        texts: ["Gateway", "Worker"],
        tags: ["architecture"],
      },
    );

    expect(uploads).toEqual([
      { name: "whiteboard.excalidraw", type: "application/vnd.excalidraw+json" },
      { name: "whiteboard-preview.png", type: "image/png" },
    ]);
    expect(payload.tags).toEqual(["architecture"]);
    expect(payload.contentMarkdown).toContain("![Whiteboard](/api/v1/resources/res_preview/blob)");
    expect(parseWhiteboardDocument(result.memo.contentMarkdown)).toEqual({
      schemaVersion: 1,
      engine: "excalidraw",
      sceneResourceId: "res_scene",
      previewResourceId: "res_preview",
      elementCount: 3,
      texts: ["Gateway", "Worker"],
    });
  });

  test("cleans up uploaded resources when memo commit fails", async () => {
    const deleted = [];
    const memo = makeMemo();
    let seq = 0;
    const repository = {
      uploadMemoResource: async () => ({ resource: { id: `res_${++seq}` } }),
      updateMemo: async () => {
        throw new Error("conflict");
      },
      getMemo: async () => ({ memo }),
      deleteResource: async (id) => {
        deleted.push(id);
        return { ok: true };
      },
    };

    await expect(
      saveWhiteboardMemo(repository, memo, createWhiteboardDocument(), "Fail", "session_1", {
        sceneJson: "{}",
        previewPng: new Blob(["png"], { type: "image/png" }),
      }),
    ).rejects.toThrow("conflict");

    expect(deleted).toEqual(["res_1", "res_2"]);
  });

  test("classifies incoming memo updates accurately", () => {
    const base = makeMemo();
    const sameContentNewRev = makeMemo(createWhiteboardDocument(), { revision: 2, contentHash: "hash_2" });
    const changed = makeMemo(
      { ...createWhiteboardDocument(), sceneResourceId: "res_2", elementCount: 2 },
      { revision: 2, contentHash: "hash_2" },
    );
    expect(classifyWhiteboardUpdate(base, base, false, false)).toBe("ignore");
    expect(classifyWhiteboardUpdate(sameContentNewRev, base, true, false)).toBe("rebase");
    expect(classifyWhiteboardUpdate(changed, base, true, false)).toBe("conflict");
    expect(classifyWhiteboardUpdate(changed, base, false, false)).toBe("replace");
    expect(classifyWhiteboardUpdate(changed, base, true, true)).toBe("defer");
  });

  test("rebases commit base and edit session when sync acknowledges a newer revision during upload", async () => {
    const initial = makeMemo(createWhiteboardDocument(), { revision: 1, contentHash: "hash_1" });
    let latest = initial;
    let recordedUpdate = null;
    const repository = {
      uploadMemoResource: async () => {
        // Simulate background sync acknowledging an earlier save while this upload was in flight.
        latest = { ...latest, revision: 2, contentHash: "hash_synced" };
        return { resource: { id: "res_scene_b" } };
      },
      updateMemo: async (base, input) => {
        recordedUpdate = { base, input };
        return {
          memo: { ...base, ...input, revision: base.revision + 1, contentHash: "hash_3" },
          queued: true,
        };
      },
      getMemo: async () => ({ memo: latest }),
      deleteResource: async () => ({ ok: true }),
    };

    const result = await saveWhiteboardMemo(
      repository,
      initial,
      createWhiteboardDocument(),
      "Whiteboard",
      "session_1",
      {
        sceneJson: JSON.stringify({ type: "excalidraw", version: 2, elements: [] }),
        getLatestMemo: () => latest,
        getEditSessionId: async (m) => `session_${m.revision}`,
      },
    );

    expect(recordedUpdate.base.revision).toBe(2);
    expect(recordedUpdate.input.expectedRevision).toBe(2);
    expect(recordedUpdate.input.expectedContentHash).toBe("hash_synced");
    expect(recordedUpdate.input.editSessionId).toBe("session_2");
    expect(result.memo.revision).toBe(3);
  });

  test("validates scene blobs and rejects empty, HTML, or non-excalidraw payloads", async () => {
    const valid = new Blob([JSON.stringify({ type: "excalidraw", version: 2, elements: [] })], {
      type: "application/vnd.excalidraw+json",
    });
    expect(await validateWhiteboardSceneBlob(valid, "load failed")).toBe(valid);

    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
    expect(await validateWhiteboardSceneBlob(png, "load failed")).toBe(png);

    await expect(validateWhiteboardSceneBlob(new Blob([]), "load failed")).rejects.toThrow("load failed");
    await expect(
      validateWhiteboardSceneBlob(new Blob(["<!doctype html><html>login</html>"], { type: "text/html" }), "load failed"),
    ).rejects.toThrow("load failed");
    await expect(
      validateWhiteboardSceneBlob(new Blob(['{"error":{"message":"session expired"}}'], { type: "application/json" }), "load failed"),
    ).rejects.toThrow("session expired");
  });

  test("persists, guards, migrates, and matches local recovery drafts", () => {
    const map = new Map();
    const storage = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => { map.set(k, v); },
      removeItem: (k) => { map.delete(k); },
    };
    const draft = {
      memoId: "memo_local_1",
      sceneJson: '{"type":"excalidraw","elements":[{"id":"a"}]}',
      title: "Draft Board",
      tagsText: "design",
      elementCount: 1,
      texts: [],
      fingerprint: "fp_1",
      baseSceneResourceId: "res_1",
      updatedAt: "2026-12-03T05:00:00.000Z",
    };

    expect(writeWhiteboardDraft(storage, draft)).toBe(true);
    expect(readWhiteboardDraft(storage, "memo_local_1")).toEqual(draft);
    expect(shouldRestoreWhiteboardDraft(draft, { ...createWhiteboardDocument(), sceneResourceId: "res_1" })).toBe(true);
    expect(shouldRestoreWhiteboardDraft(draft, { ...createWhiteboardDocument(), sceneResourceId: "res_2" })).toBe(false);

    // Clearing with an older fingerprint must keep the newer draft intact.
    clearWhiteboardDraft(storage, "memo_local_1", { fingerprint: "fp_0" });
    expect(readWhiteboardDraft(storage, "memo_local_1")).toEqual(draft);

    migrateWhiteboardDraft(storage, "memo_local_1", "memo_real_1");
    expect(readWhiteboardDraft(storage, "memo_local_1")).toBeNull();
    expect(readWhiteboardDraft(storage, "memo_real_1")?.memoId).toBe("memo_real_1");

    clearWhiteboardDraft(storage, "memo_real_1", { fingerprint: "fp_1", title: "Draft Board", tagsText: "design" });
    expect(readWhiteboardDraft(storage, "memo_real_1")).toBeNull();
  });

  test("skips uploading empty unpersisted or unchanged scenes and pauses auto-save on error", () => {
    expect(shouldUploadWhiteboardScene({
      hasSceneChange: true,
      existingSceneResourceId: undefined,
      nonDeletedCount: 0,
      fileCount: 0,
      sceneJson: '{"type":"excalidraw","elements":[]}',
      lastSavedSceneJson: null,
    })).toBe(false);

    // Clearing a previously persisted whiteboard must still save the new empty scene.
    expect(shouldUploadWhiteboardScene({
      hasSceneChange: true,
      existingSceneResourceId: "res_prev",
      nonDeletedCount: 0,
      fileCount: 0,
      sceneJson: '{"type":"excalidraw","elements":[]}',
      lastSavedSceneJson: '{"type":"excalidraw","elements":[{"id":"1"}]}',
    })).toBe(true);

    // Identical serialized scene must not re-upload.
    expect(shouldUploadWhiteboardScene({
      hasSceneChange: true,
      existingSceneResourceId: "res_prev",
      nonDeletedCount: 1,
      fileCount: 0,
      sceneJson: '{"type":"excalidraw","elements":[{"id":"1"}]}',
      lastSavedSceneJson: '{"type":"excalidraw","elements":[{"id":"1"}]}',
    })).toBe(false);

    expect(shouldScheduleWhiteboardAutoSave({
      editable: true,
      dirty: true,
      saving: false,
      hasConflict: false,
      hasError: false,
    })).toBe(true);

    expect(shouldScheduleWhiteboardAutoSave({
      editable: true,
      dirty: true,
      saving: false,
      hasConflict: false,
      hasError: true,
    })).toBe(false);
  });

  test("tracks, remaps, and cleans up in-flight whiteboard saves across note switches", async () => {
    let resolveFirst;
    const firstPromise = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    const completed = {
      memo: makeMemo({ ...createWhiteboardDocument(), sceneResourceId: "res_scene_1" }, { id: "memo_remote_1", revision: 2, contentHash: "hash_2" }),
      document: { ...createWhiteboardDocument(), sceneResourceId: "res_scene_1" },
      sceneJson: '{"type":"excalidraw","elements":[{"id":"stroke_1"}]}',
    };

    registerPendingWhiteboardSave("memo_local_1", firstPromise);
    expect(getPendingWhiteboardSave("memo_local_1")).toBe(firstPromise);

    remapPendingWhiteboardSave("memo_local_1", "memo_remote_1");
    expect(getPendingWhiteboardSave("memo_local_1")).toBeNull();
    expect(getPendingWhiteboardSave("memo_remote_1")).toBe(firstPromise);

    resolveFirst(completed);
    expect(await getPendingWhiteboardSave("memo_remote_1")).toEqual(completed);
    await Promise.resolve();
    expect(getPendingWhiteboardSave("memo_remote_1")).toBeNull();

    // A later registered save must not be cleared when an older entry settles.
    let resolveOlder;
    let resolveNewer;
    const olderPromise = new Promise((resolve) => { resolveOlder = resolve; });
    const newerPromise = new Promise((resolve) => { resolveNewer = resolve; });
    registerPendingWhiteboardSave("memo_race", olderPromise);
    registerPendingWhiteboardSave("memo_race", newerPromise);
    resolveOlder(null);
    await olderPromise;
    await Promise.resolve();
    expect(getPendingWhiteboardSave("memo_race")).toBe(newerPromise);
    resolveNewer(null);
    await newerPromise;
    await Promise.resolve();
    expect(getPendingWhiteboardSave("memo_race")).toBeNull();
  });

  test("guards whiteboard unmount snapshot, awaits pending saves on remount, and keeps identity across local ID remaps", () => {
    const paneSource = readFileSync(new URL("../components/WhiteboardEditorPane.tsx", import.meta.url), "utf8");
    const surfaceSource = readFileSync(new URL("../components/workspace/WorkspaceEditorSurface.tsx", import.meta.url), "utf8");
    const queuedSyncSource = readFileSync(new URL("../hooks/useWorkspaceQueuedSync.ts", import.meta.url), "utf8");

    expect(paneSource).toContain("createEditorInstanceMemoIdentity");
    expect(paneSource).toContain("remapEditorInstanceMemoIdentity");
    expect(paneSource).toContain("const instance = mountedRef.current ? excalidrawApiRef.current : null;");
    expect(paneSource).toContain("const pendingSave = getPendingWhiteboardSave(currentMemoRef.current.id);");
    expect(paneSource).toContain("registerPendingWhiteboardSave(currentMemoRef.current.id, saveOperation);");
    expect(surfaceSource).not.toMatch(/<WhiteboardEditorPane\s+key=\{selectedMemo\.id\}/);
    expect(queuedSyncSource).toContain("migrateWhiteboardDraft(");
    expect(queuedSyncSource).toContain("remapPendingWhiteboardSave(");
  });
});
