import { describe, expect, test } from "bun:test";
import {
  createAssetUploadItems,
  resetFailedAssetUploadItems,
  runAssetUploadBatch,
} from "./asset-upload-batch.ts";

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const createUuidSequence = () => {
  let index = 0;
  return () => {
    index += 1;
    return `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
  };
};

describe("attachment upload batches", () => {
  test("creates one stable resource id per uploadable file and skips empty files", () => {
    const files = [
      new File(["first"], "first.txt", { type: "text/plain" }),
      new File([], "empty.txt", { type: "text/plain" }),
      new File(["third"], "third.pdf", { type: "application/pdf" }),
    ];

    const items = createAssetUploadItems(files, createUuidSequence());

    expect(items.map(({ file, status }) => [file.name, status])).toEqual([
      ["first.txt", "queued"],
      ["empty.txt", "skipped"],
      ["third.pdf", "queued"],
    ]);
    expect(items[0].resourceId).toBe("res_00000000000040008000000000000001");
    expect(items[2].resourceId).toBe("res_00000000000040008000000000000003");
    expect(items[1].resourceId).toBeNull();
    expect(new Set(items.map(({ id }) => id)).size).toBe(3);
  });

  test("uploads four files concurrently and reports every file independently", async () => {
    const files = Array.from({ length: 6 }, (_, index) => (
      new File([String(index)], `${index}.txt`, { type: "text/plain" })
    ));
    const items = createAssetUploadItems(files, createUuidSequence());
    const gates = new Map(files.map((file) => [file.name, deferred()]));
    const observedResourceIds = new Map();
    const updates = new Map(items.map((item) => [item.id, { ...item }]));
    let active = 0;
    let maxActive = 0;

    const running = runAssetUploadBatch({
      items,
      folderId: "folder_1",
      uploadFolderResource: async (folderId, file, options) => {
        expect(folderId).toBe("folder_1");
        active += 1;
        maxActive = Math.max(maxActive, active);
        observedResourceIds.set(file.name, options?.resourceId);
        try {
          await gates.get(file.name).promise;
          if (file.name === "2.txt") throw new Error("network dropped");
          return { resource: { id: options.resourceId } };
        } finally {
          active -= 1;
        }
      },
      onItemChange: (id, patch) => {
        updates.set(id, { ...updates.get(id), ...patch });
      },
    });

    await tick();
    expect(active).toBe(4);
    expect(maxActive).toBe(4);

    for (const gate of gates.values()) gate.resolve();
    const result = await running;

    expect(result).toEqual({ succeeded: 5, failed: 1 });
    expect(maxActive).toBe(4);
    expect(observedResourceIds.get("0.txt")).toBe(items[0].resourceId);
    expect(observedResourceIds.get("5.txt")).toBe(items[5].resourceId);
    expect([...updates.values()].map(({ file, status }) => [file.name, status])).toEqual([
      ["0.txt", "succeeded"],
      ["1.txt", "succeeded"],
      ["2.txt", "failed"],
      ["3.txt", "succeeded"],
      ["4.txt", "succeeded"],
      ["5.txt", "succeeded"],
    ]);
    expect(updates.get(items[2].id).error).toBeInstanceOf(Error);
  });

  test("retries only failed files with the same resource id and upload session", async () => {
    const file = new File(["retry"], "retry.bin", { type: "application/octet-stream" });
    const items = createAssetUploadItems([file], createUuidSequence());
    const updates = new Map(items.map((item) => [item.id, { ...item }]));
    let attempts = 0;
    const observed = [];

    const run = async () => runAssetUploadBatch({
      items: [...updates.values()],
      folderId: "folder_retry",
      uploadFolderResource: async (_folderId, _file, options) => {
        attempts += 1;
        observed.push({ resourceId: options?.resourceId, uploadId: options?.uploadId });
        await options?.onUploadCreated?.({
          id: "upload_retry",
          resourceId: options.resourceId,
          partSize: 5,
          partCount: 1,
          byteSize: file.size,
          expiresAt: "2026-12-31T00:00:00.000Z",
        });
        if (attempts === 1) throw new Error("temporary failure");
        return { resource: { id: options.resourceId } };
      },
      onItemChange: (id, patch) => {
        updates.set(id, { ...updates.get(id), ...patch });
      },
    });

    expect(await run()).toEqual({ succeeded: 0, failed: 1 });
    const retried = resetFailedAssetUploadItems([...updates.values()]);
    retried.forEach((item) => updates.set(item.id, item));

    expect(await run()).toEqual({ succeeded: 1, failed: 0 });
    expect(observed).toEqual([
      { resourceId: items[0].resourceId, uploadId: undefined },
      { resourceId: items[0].resourceId, uploadId: "upload_retry" },
    ]);
    expect([...updates.values()][0]).toMatchObject({
      status: "succeeded",
      resourceId: items[0].resourceId,
      uploadId: "upload_retry",
      percent: 100,
    });
  });
});
