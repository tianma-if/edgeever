import { appendFile, mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { restrictDirectory, restrictFile } from "./file-permissions.mjs";
import { isSafeResourceId } from "./resource-url.mjs";
import {
  STAGED_RESOURCE_PART_BYTES,
  normalizeStagedResourceMetadataInput,
  normalizeStagedResourcePart,
  remapStagedResourceMetadata,
} from "./staged-resource.mjs";
import {
  cacheStagedResourceBytes,
  listPendingStagedResources,
  listStagedResourceMetadata,
  readStagedResourceMetadata,
  recordStagedResourceAlias,
  recordStagedResourceUploadSession,
} from "./staged-resource-alias.mjs";

export const registerStagedResourceIpc = (
  ipcMain,
  {
    getStagedResourceDirectory,
    getResourceCacheDirectory,
    handleResourceProtocolRequest,
  },
) => {
  ipcMain.handle("desktop:stage-resource-begin", async (_event, input) => {
    const { memoId, name, type, size, sourceModifiedAt } = normalizeStagedResourceMetadataInput(input);
    const id = `stage_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const directory = getStagedResourceDirectory();
    await mkdir(directory, { recursive: true });
    await restrictDirectory(directory);
    const metadata = { id, memoId, name, type, size, ...(sourceModifiedAt ? { sourceModifiedAt } : {}) };
    const pendingMetadataPath = join(directory, `${id}.pending.json`);
    const pendingBytesPath = join(directory, `${id}.pending.bin`);
    await writeFile(pendingMetadataPath, JSON.stringify(metadata), { mode: 0o600 });
    await writeFile(pendingBytesPath, new Uint8Array(), { mode: 0o600 });
    await restrictFile(pendingMetadataPath);
    await restrictFile(pendingBytesPath);
    return { id, partSize: STAGED_RESOURCE_PART_BYTES };
  });

  ipcMain.handle("desktop:stage-resource-append", async (_event, id, value) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const bytes = normalizeStagedResourcePart(value);
    const directory = getStagedResourceDirectory();
    const pendingMetadataPath = join(directory, `${id}.pending.json`);
    const pendingBytesPath = join(directory, `${id}.pending.bin`);
    const metadata = JSON.parse(await readFile(pendingMetadataPath, "utf8"));
    const current = await stat(pendingBytesPath);
    if (current.size + bytes.byteLength > metadata.size) {
      throw new Error("Staged resource received more bytes than declared");
    }
    await appendFile(pendingBytesPath, bytes);
    return { receivedBytes: current.size + bytes.byteLength };
  });

  ipcMain.handle("desktop:stage-resource-complete", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const directory = getStagedResourceDirectory();
    const pendingMetadataPath = join(directory, `${id}.pending.json`);
    const pendingBytesPath = join(directory, `${id}.pending.bin`);
    const metadata = JSON.parse(await readFile(pendingMetadataPath, "utf8"));
    const current = await stat(pendingBytesPath);
    if (current.size !== metadata.size) throw new Error("Staged resource is incomplete");
    const metadataPath = join(directory, `${id}.json`);
    const bytesPath = join(directory, `${id}.bin`);
    await rename(pendingBytesPath, bytesPath);
    await writeFile(metadataPath, JSON.stringify(metadata), { mode: 0o600 });
    await restrictFile(metadataPath);
    await restrictFile(bytesPath);
    await unlink(pendingMetadataPath).catch(() => {});
    return { id };
  });

  ipcMain.handle("desktop:stage-resource-abort", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const directory = getStagedResourceDirectory();
    await Promise.all([
      unlink(join(directory, `${id}.pending.json`)).catch(() => {}),
      unlink(join(directory, `${id}.pending.bin`)).catch(() => {}),
    ]);
  });

  ipcMain.handle("desktop:list-staged-resources", async () => {
    const directory = getStagedResourceDirectory();
    try { await mkdir(directory, { recursive: true }); await restrictDirectory(directory); } catch {}
    return listPendingStagedResources(directory);
  });

  ipcMain.handle("desktop:list-staged-resource-aliases", async (_event, memoId) => {
    const metadata = await listStagedResourceMetadata(getStagedResourceDirectory());
    return metadata.filter((item) => (!memoId || item.memoId === memoId) && isSafeResourceId(item.resourceId))
      .map((item) => ({ id: item.id, memoId: item.memoId, resourceId: item.resourceId }));
  });

  ipcMain.handle("desktop:record-staged-resource-alias", async (_event, id, uploadedUrl) => {
    const directory = getStagedResourceDirectory();
    const cacheDirectory = getResourceCacheDirectory();
    const resourceId = await cacheStagedResourceBytes(directory, cacheDirectory, id, uploadedUrl);
    await Promise.all([
      restrictDirectory(cacheDirectory),
      restrictFile(join(cacheDirectory, `${resourceId}.bin`)),
      restrictFile(join(cacheDirectory, `${resourceId}.json`)),
    ]);
    const result = await recordStagedResourceAlias(directory, id, uploadedUrl);
    await restrictFile(join(directory, `${id}.json`));
    return { id: result.id, resourceId: result.resourceId };
  });

  ipcMain.handle("desktop:record-staged-resource-upload-session", async (_event, id, uploadSession) => {
    const directory = getStagedResourceDirectory();
    const result = await recordStagedResourceUploadSession(directory, id, uploadSession);
    await restrictFile(join(directory, `${id}.json`));
    return { id: result.id, uploadSession: result.uploadSession ?? null };
  });

  ipcMain.handle("desktop:remap-staged-resource-memo-ids", async (_event, mappings) => {
    if (!Array.isArray(mappings) || mappings.length === 0) return { updated: 0 };
    const directory = getStagedResourceDirectory();
    try { await mkdir(directory, { recursive: true }); await restrictDirectory(directory); } catch {}
    const names = await readdir(directory);
    let updated = 0;
    for (const name of names.filter((value) => value.endsWith(".json"))) {
      const metadataPath = join(directory, name);
      try {
        const metadata = JSON.parse(await readFile(metadataPath, "utf8"));
        const remapped = remapStagedResourceMetadata(metadata, mappings);
        if (remapped === metadata) continue;
        await writeFile(metadataPath, JSON.stringify(remapped), { mode: 0o600 });
        await restrictFile(metadataPath);
        updated += 1;
      } catch {}
    }
    return { updated };
  });

  ipcMain.handle("desktop:read-staged-resource", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const directory = getStagedResourceDirectory();
    const metadata = await readStagedResourceMetadata(directory, id);
    const bytes = await readFile(join(directory, `${id}.bin`)).catch(async (error) => {
      if (!isSafeResourceId(metadata.resourceId)) throw error;
      const response = await handleResourceProtocolRequest(new Request(`edgeever-resource://resource/${encodeURIComponent(metadata.resourceId)}`));
      if (!response.ok) throw new Error(`Resource request failed (${response.status})`);
      return Buffer.from(await response.arrayBuffer());
    });
    return { ...metadata, bytes: new Uint8Array(bytes) };
  });

  ipcMain.handle("desktop:read-staged-resource-part", async (_event, id, start, length) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    if (!Number.isSafeInteger(start) || start < 0) throw new Error("Invalid staged resource offset");
    if (!Number.isSafeInteger(length) || length <= 0 || length > STAGED_RESOURCE_PART_BYTES) {
      throw new Error("Invalid staged resource part length");
    }
    const path = join(getStagedResourceDirectory(), `${id}.bin`);
    const details = await stat(path);
    if (start >= details.size || start + length > details.size) throw new Error("Invalid staged resource range");
    const handle = await open(path, "r");
    try {
      const bytes = Buffer.allocUnsafe(length);
      const { bytesRead } = await handle.read(bytes, 0, length, start);
      if (bytesRead !== length) throw new Error("Staged resource part is incomplete");
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytesRead);
    } finally {
      await handle.close();
    }
  });

  ipcMain.handle("desktop:read-resource", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid resource id");
    const response = await handleResourceProtocolRequest(new Request(
      `edgeever-resource://resource/${encodeURIComponent(id)}`,
    ));
    if (!response.ok) throw new Error(`Resource request failed (${response.status})`);
    return {
      type: response.headers.get("content-type") || "application/octet-stream",
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  });

  ipcMain.handle("desktop:remove-staged-resource", async (_event, id) => {
    if (!isSafeResourceId(id)) throw new Error("Invalid staged resource id");
    const directory = getStagedResourceDirectory();
    const alias = await readStagedResourceMetadata(directory, id).catch(() => null);
    await Promise.all([
      ...(isSafeResourceId(alias?.resourceId) ? [] : [unlink(join(directory, `${id}.json`)).catch(() => {})]),
      unlink(join(directory, `${id}.bin`)).catch(() => {}),
      unlink(join(directory, `${id}.pending.json`)).catch(() => {}),
      unlink(join(directory, `${id}.pending.bin`)).catch(() => {}),
    ]);
  });
};
