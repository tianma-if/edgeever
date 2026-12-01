import { describe, expect, test } from "bun:test";
import {
  createWhiteboardDocument,
  markdownToDoc,
  parseWhiteboardDocument,
  serializeWhiteboardDocument,
  whiteboardFallbackMarkdown,
} from "@edgeever/shared";
import { classifyWhiteboardUpdate, saveWhiteboardMemo } from "./whiteboard-save";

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
});
