import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtemp, mkdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerResourceDownloadMtime } from "./resource-download-mtime.mjs";

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("desktop resource download mtime writeback (#1319)", () => {
  test("restores original file mtime from cached metadata after download completes", async () => {
    const root = await mkdtemp(join(tmpdir(), "edgeever-dl-mtime-"));
    try {
      const cacheDir = join(root, "cache");
      const stagedDir = join(root, "staged");
      await mkdir(cacheDir, { recursive: true });
      await mkdir(stagedDir, { recursive: true });
      const originalIso = "2023-07-14T10:20:30.000Z";
      await writeFile(join(cacheDir, "res_123.json"), JSON.stringify({
        contentType: "application/pdf",
        byteSize: 5,
        sourceModifiedAt: originalIso,
      }));
      const savedFile = join(root, "report.pdf");
      await writeFile(savedFile, "hello");

      const session = new EventEmitter();
      const dispose = registerResourceDownloadMtime(session, {
        getResourceCacheDirectory: () => cacheDir,
        getStagedResourceDirectory: () => stagedDir,
        utimes,
      });

      const item = new EventEmitter();
      item.getURL = () => "edgeever-resource://resource/res_123?download=report.pdf";
      item.getURLChain = () => [];
      item.getSavePath = () => savedFile;

      session.emit("will-download", {}, item);
      await flush();
      item.emit("done", {}, "completed");
      await flush();

      const info = await stat(savedFile);
      expect(Math.abs(info.mtimeMs - Date.parse(originalIso))).toBeLessThan(1000);
      dispose();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("falls back to API metadata for uncached downloads and ignores cancelled downloads", async () => {
    const root = await mkdtemp(join(tmpdir(), "edgeever-dl-mtime-api-"));
    try {
      const cacheDir = join(root, "cache");
      const stagedDir = join(root, "staged");
      await mkdir(cacheDir, { recursive: true });
      await mkdir(stagedDir, { recursive: true });
      const savedFile = join(root, "photo.png");
      await writeFile(savedFile, "png");
      const beforeStat = await stat(savedFile);

      const originalIso = "2022-11-01T04:05:06.000Z";
      const session = new EventEmitter();
      const dispose = registerResourceDownloadMtime(session, {
        getResourceCacheDirectory: () => cacheDir,
        getStagedResourceDirectory: () => stagedDir,
        getApiBaseUrl: () => "https://notes.example",
        getRequestHeaders: async () => new Headers(),
        fetch: async () => Response.json({ byteSize: 3, sourceModifiedAt: originalIso }),
        utimes,
      });

      const cancelledItem = new EventEmitter();
      cancelledItem.getURL = () => "https://notes.example/api/v1/resources/res_api/blob";
      cancelledItem.getURLChain = () => [];
      cancelledItem.getSavePath = () => savedFile;
      session.emit("will-download", {}, cancelledItem);
      cancelledItem.emit("done", {}, "cancelled");
      await flush();
      expect((await stat(savedFile)).mtimeMs).toBe(beforeStat.mtimeMs);

      const completedItem = new EventEmitter();
      completedItem.getURL = () => "https://notes.example/api/v1/resources/res_api/blob";
      completedItem.getURLChain = () => [];
      completedItem.getSavePath = () => savedFile;
      session.emit("will-download", {}, completedItem);
      await flush();
      completedItem.emit("done", {}, "completed");
      await flush();

      expect(Math.abs((await stat(savedFile)).mtimeMs - Date.parse(originalIso))).toBeLessThan(1000);
      dispose();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
