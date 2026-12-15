import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerStagedResourceIpc } from "./staged-resource-ipc.mjs";

const setupStagedIpc = async (handleResourceProtocolRequest) => {
  const root = await mkdtemp(join(tmpdir(), "edgeever-staged-ipc-"));
  const stagedDir = join(root, "outbox");
  const cacheDir = join(root, "cache");
  const handlers = new Map();
  registerStagedResourceIpc(
    { handle: (channel, fn) => handlers.set(channel, fn) },
    {
      getStagedResourceDirectory: () => stagedDir,
      getResourceCacheDirectory: () => cacheDir,
      handleResourceProtocolRequest: handleResourceProtocolRequest ?? (async () => new Response("fallback", {
        status: 200,
        headers: { "content-type": "text/plain" },
      })),
    },
  );
  return { root, stagedDir, cacheDir, handlers };
};

test("staged resource IPC stages, reads parts, remaps memo ids, aliases, and preserves alias metadata on remove", async () => {
  const ctx = await setupStagedIpc(async () => new Response("cached-remote", {
    status: 200,
    headers: { "content-type": "text/plain" },
  }));
  try {
    const payload = new TextEncoder().encode("hello world");
    const begun = await ctx.handlers.get("desktop:stage-resource-begin")({}, {
      memoId: "local-1",
      name: "note.txt",
      type: "text/plain",
      size: payload.byteLength,
    });
    expect(begun.id).toMatch(/^stage_/);

    await ctx.handlers.get("desktop:stage-resource-append")({}, begun.id, payload.subarray(0, 5));
    await expect(ctx.handlers.get("desktop:stage-resource-complete")({}, begun.id))
      .rejects.toThrow("Staged resource is incomplete");

    await ctx.handlers.get("desktop:stage-resource-append")({}, begun.id, payload.subarray(5));
    await ctx.handlers.get("desktop:stage-resource-complete")({}, begun.id);

    const listed = await ctx.handlers.get("desktop:list-staged-resources")({});
    expect(listed.map((item) => item.id)).toEqual([begun.id]);

    const part = await ctx.handlers.get("desktop:read-staged-resource-part")({}, begun.id, 6, 5);
    expect(new TextDecoder().decode(new Uint8Array(part))).toBe("world");

    const remapped = await ctx.handlers.get("desktop:remap-staged-resource-memo-ids")({}, [
      ["local-1", "remote-9"],
    ]);
    expect(remapped).toEqual({ updated: 1 });

    const alias = await ctx.handlers.get("desktop:record-staged-resource-alias")(
      {},
      begun.id,
      "/api/v1/resources/res_abc123/blob",
    );
    expect(alias).toEqual({ id: begun.id, resourceId: "res_abc123" });

    const aliases = await ctx.handlers.get("desktop:list-staged-resource-aliases")({}, "remote-9");
    expect(aliases).toEqual([{ id: begun.id, memoId: "remote-9", resourceId: "res_abc123" }]);

    // Removing an aliased staged resource deletes the .bin file but keeps alias metadata,
    // so read-staged-resource falls back to the resource protocol handler.
    await ctx.handlers.get("desktop:remove-staged-resource")({}, begun.id);
    const fallbackRead = await ctx.handlers.get("desktop:read-staged-resource")({}, begun.id);
    expect(new TextDecoder().decode(fallbackRead.bytes)).toBe("cached-remote");

    const directRead = await ctx.handlers.get("desktop:read-resource")({}, "res_abc123");
    expect(directRead.type).toBe("text/plain");
    expect(new TextDecoder().decode(directRead.bytes)).toBe("cached-remote");
  } finally {
    await rm(ctx.root, { recursive: true, force: true });
  }
});

test("staged resource IPC rejects invalid ids and out-of-range reads", async () => {
  const ctx = await setupStagedIpc();
  try {
    await expect(ctx.handlers.get("desktop:stage-resource-append")({}, "../escape", new Uint8Array([1])))
      .rejects.toThrow("Invalid staged resource id");
    await expect(ctx.handlers.get("desktop:read-resource")({}, "../escape"))
      .rejects.toThrow("Invalid resource id");
    await expect(ctx.handlers.get("desktop:read-staged-resource-part")({}, "stage_1", -1, 4))
      .rejects.toThrow("Invalid staged resource offset");
    await expect(ctx.handlers.get("desktop:read-staged-resource-part")({}, "stage_1", 0, 0))
      .rejects.toThrow("Invalid staged resource part length");
  } finally {
    await rm(ctx.root, { recursive: true, force: true });
  }
});
