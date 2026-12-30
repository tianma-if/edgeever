import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildMobileResourceDownloadRequest,
  clearMobileAttachmentCache,
  deleteMobileAttachmentFromDoc,
  deleteMobileResourceFromDoc,
  ensureCachedMobileResource,
  formatMobileAttachmentCacheSize,
  formatMobileResourceErrorMessage,
  getMobileAttachmentCacheBytes,
  getMobileAttachmentTarget,
  getMobileImageTarget,
  getParagraphAttachmentTarget,
  MOBILE_ATTACHMENT_CACHE_INDEX_FILENAME,
  MobileResourceCancelledError,
  MobileResourceOpenWithUnavailableError,
  openMobileResourceWithApp,
  parseMobileAttachmentTargetJson,
  parseMobileResourceTargetJson,
  readBlobAsUint8Array,
  renameMobileAttachmentInDoc,
  renameMobileResourceInDoc,
  resolveEffectiveResourceMimeType,
  resolveExportFilename,
  resolveResourceMimeType,
  saveMobileResourceAs,
} from "./mobile-attachments.ts";
import {
  isVideoMobileResourceTarget,
  resolveMobileVideoPlaybackSource,
} from "./mobile-video.ts";

const href = "/api/v1/resources/res_123/blob";
const attachmentTarget = { filename: "report.pdf", href, kind: "attachment", resourceId: "res_123" };
const doc = {
  type: "doc",
  content: [{
    type: "paragraph",
    content: [{
      type: "text",
      text: "附件：report.pdf",
      marks: [{ type: "link", attrs: { href, class: "edgeever-attachment-link" } }],
    }],
  }],
};

describe("mobile attachments", () => {
  test("builds a native disk download request with protected-resource authentication", () => {
    expect(buildMobileResourceDownloadRequest("res/a", {
      baseUrl: "https://notes.example///",
      token: "secret",
    })).toEqual({
      url: "https://notes.example/api/v1/resources/res%2Fa/blob",
      headers: { Authorization: "Bearer secret" },
    });
  });

  test("recognizes resource links and attachment paragraphs", () => {
    expect(getMobileAttachmentTarget(href, "📄 报告：report.pdf")).toEqual(attachmentTarget);
    expect(getParagraphAttachmentTarget({
      type: "paragraph",
      children: [{ type: "text", content: "附件：" }, { type: "link", attributes: { href }, children: [{ type: "text", content: "report.pdf" }] }],
    })).toEqual(attachmentTarget);
  });

  test("validates attachment targets received from the DOM editor", () => {
    expect(parseMobileAttachmentTargetJson(JSON.stringify(attachmentTarget))).toEqual(attachmentTarget);
    expect(parseMobileAttachmentTargetJson(JSON.stringify({ ...attachmentTarget, resourceId: "different" }))).toBeNull();
    expect(parseMobileAttachmentTargetJson(JSON.stringify({ ...attachmentTarget, kind: "image" }))).toBeNull();
  });

  test("renames the linked label", () => {
    const updated = renameMobileAttachmentInDoc(doc, attachmentTarget, "final.pdf", "附件：");
    expect(updated.content[0].content[0].text).toBe("附件：final.pdf");
  });

  test("removes a standalone attachment paragraph", () => {
    expect(deleteMobileAttachmentFromDoc(doc, attachmentTarget)).toEqual({
      type: "doc",
      content: [{ type: "paragraph" }],
    });
  });

  test("removes and renames file and PDF attachment nodes", () => {
    const videoTarget = {
      filename: "clip.mp4",
      href: "/api/v1/resources/res_video/blob",
      kind: "attachment",
      resourceId: "res_video",
    };
    const nodeDoc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{
            type: "edgeeverFileAttachment",
            attrs: {
              url: "edgeever-resource://resource/res_video",
              label: "附件：clip.mp4",
              filename: "clip.mp4",
              mimeType: "video/mp4",
            },
          }],
        },
        {
          type: "paragraph",
          content: [{
            type: "edgeeverPdfAttachment",
            attrs: {
              url: href,
              label: "附件：report.pdf",
              filename: "report.pdf",
            },
          }],
        },
      ],
    };

    const renamed = renameMobileAttachmentInDoc(nodeDoc, videoTarget, "final.mp4", "附件：");
    expect(renamed.content[0].content[0]).toEqual({
      type: "edgeeverFileAttachment",
      attrs: {
        url: "edgeever-resource://resource/res_video",
        label: "附件：final.mp4",
        filename: "final.mp4",
        mimeType: "video/mp4",
      },
    });
    expect(renamed.content[1].content[0].type).toBe("edgeeverPdfAttachment");
    expect(deleteMobileAttachmentFromDoc(nodeDoc, videoTarget).content).toEqual([{
      type: "paragraph",
      content: [{
        type: "edgeeverPdfAttachment",
        attrs: {
          url: href,
          label: "附件：report.pdf",
          filename: "report.pdf",
        },
      }],
    }]);
  });

  test("recognizes and validates image resources", () => {
    const target = { filename: "photo.jpg", href, kind: "image", resourceId: "res_123" };
    expect(getMobileImageTarget(href, "photo.jpg")).toEqual(target);
    expect(parseMobileResourceTargetJson(JSON.stringify(target))).toEqual(target);
    expect(getMobileImageTarget("https://example.com/photo.jpg", "photo.jpg")).toBeNull();
  });

  test("renames and removes image nodes", () => {
    const target = { filename: "photo.jpg", href, kind: "image", resourceId: "res_123" };
    const imageDoc = {
      type: "doc",
      content: [{ type: "image", attrs: { alt: "photo.jpg", src: href, title: null } }],
    };
    expect(renameMobileResourceInDoc(imageDoc, target, "passport.jpg", "附件：")).toEqual({
      type: "doc",
      content: [{ type: "image", attrs: { alt: "passport.jpg", src: href, title: "passport.jpg" } }],
    });
    expect(deleteMobileResourceFromDoc(imageDoc, target)).toEqual({
      type: "doc",
      content: [{ type: "paragraph" }],
    });
  });

  test("resolves export mime types and filenames for SAF", () => {
    expect(resolveResourceMimeType("photo.webp", "")).toBe("image/webp");
    expect(resolveResourceMimeType("EdgeEver 极客猫猫", "image/svg+xml")).toBe("image/svg+xml");
    expect(resolveExportFilename("EdgeEver 极客猫猫", "image/svg+xml")).toBe("EdgeEver 极客猫猫.svg");
    expect(resolveExportFilename("report.pdf", "application/pdf")).toBe("report.pdf");
    expect(resolveResourceMimeType("clip.mp4", "application/octet-stream")).toBe("video/mp4");
    expect(resolveResourceMimeType("clip.mov", "")).toBe("video/quicktime");
    expect(resolveResourceMimeType("clip.mkv", "")).toBe("video/x-matroska");
    expect(resolveResourceMimeType("clip.webm", "")).toBe("video/webm");
    expect(resolveResourceMimeType("voice.mp3", "")).toBe("audio/mpeg");
    expect(resolveResourceMimeType("voice.m4a", "")).toBe("audio/mp4");
    expect(resolveResourceMimeType("voice.wav", "")).toBe("audio/wav");
    expect(resolveResourceMimeType("notes.docx", "")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(resolveResourceMimeType("sheet.xlsx", "")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(resolveResourceMimeType("deck.pptx", "")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(resolveExportFilename("recording", "video/mp4")).toBe("recording.mp4");
    expect(resolveExportFilename("deck", "application/vnd.openxmlformats-officedocument.presentationml.presentation")).toBe("deck.pptx");
    expect(resolveResourceMimeType("photo.heic", "")).toBe("image/heic");
    expect(resolveResourceMimeType("photo.avif", "")).toBe("image/avif");
    expect(resolveResourceMimeType("image-abc", "image/jpeg; charset=utf-8")).toBe("image/jpeg");
    expect(resolveEffectiveResourceMimeType("image-abc", "application/octet-stream", "image/webp; charset=binary")).toBe("image/webp");
    expect(resolveExportFilename("image-abc", "image/jpeg; charset=utf-8")).toBe("image-abc.jpg");
    expect(resolveExportFilename("Screenshot 2026.04.01", "image/png")).toBe("Screenshot 2026.04.01.png");
  });

  test("redacts native FileSystem and Java socket exceptions into user-friendly copy", () => {
    expect(formatMobileResourceErrorMessage(
      new Error("Call to function 'FileSystem.downloadFileAsync' has been rejected.\n→ Caused by: java.net.SocketException: Software caused connection abort"),
    )).toBe("下载失败，请重试");
    expect(formatMobileResourceErrorMessage(
      new Error("java.net.SocketTimeoutException: timeout"),
    )).toBe("下载失败，请重试");
    expect(formatMobileResourceErrorMessage(new MobileResourceCancelledError())).toBe("已取消下载");
    expect(formatMobileResourceErrorMessage(new Error("当前设备无法打开系统分享面板"))).toBe("当前设备无法打开系统分享面板");
    expect(formatMobileAttachmentCacheSize(0)).toBe("0 B");
    expect(formatMobileAttachmentCacheSize(1536)).toBe("1.5 KB");
    expect(formatMobileAttachmentCacheSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });

  test("reads blob bytes via FileReader when Blob.arrayBuffer is missing (React Native)", async () => {
    const payload = new Uint8Array([1, 2, 3, 250]);
    const standard = new Blob([payload], { type: "image/webp" });
    expect([...await readBlobAsUint8Array(standard)]).toEqual([1, 2, 3, 250]);

    // RN Blob has no arrayBuffer(); previously openMobileResource threw
    // "undefined is not a function" at blob.arrayBuffer().
    const rnLike = { type: "image/webp", size: payload.byteLength };
    expect(rnLike.arrayBuffer).toBeUndefined();

    const OriginalFileReader = globalThis.FileReader;
    class FakeFileReader {
      result = null;
      error = null;
      onerror = null;
      onloadend = null;
      readAsArrayBuffer(blob) {
        expect(blob).toBe(rnLike);
        void Promise.resolve().then(() => {
          this.result = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength);
          this.onloadend?.();
        });
      }
    }
    globalThis.FileReader = FakeFileReader;
    try {
      expect([...await readBlobAsUint8Array(/** @type {any} */ (rnLike))]).toEqual([1, 2, 3, 250]);
    } finally {
      globalThis.FileReader = OriginalFileReader;
    }
  });

  const createMemoryCacheStorage = (downloadImpl) => {
    const files = new Map();
    let index = [];
    return {
      files,
      getIndex: () => index,
      storage: {
        ensureDirectory: async () => undefined,
        listFiles: async () => [
          ...Array.from(files.entries()).map(([name, entry]) => ({ name, size: entry.size })),
          { name: MOBILE_ATTACHMENT_CACHE_INDEX_FILENAME, size: 128 },
        ],
        fileExists: async (name) => files.has(name),
        getFileSize: async (name) => files.get(name)?.size ?? null,
        readIndex: async () => [...index],
        writeIndex: async (next) => { index = [...next]; },
        deleteFile: async (name) => { files.delete(name); },
        renameFile: async (fromName, toName) => {
          const existing = files.get(fromName);
          if (!existing) throw new Error("missing part");
          files.set(toName, existing);
          files.delete(fromName);
        },
        getFileUri: (name) => `file:///cache/edgeever-attachments/${name}`,
        downloadToFile: (input) => downloadImpl(files, input),
      },
    };
  };

  test("never publishes a partial Range response as an offline attachment", async () => {
    const mem = createMemoryCacheStorage(async (files, input) => {
      files.set(input.fileName, { size: 10 });
      return { status: 206, byteSize: 10, etag: null };
    });
    await expect(ensureCachedMobileResource(
      {}, attachmentTarget, { baseUrl: "https://notes.example" }, undefined, { storage: mem.storage },
    )).rejects.toMatchObject({ name: "MobileResourceDownloadError" });
    expect(mem.getIndex()).toEqual([]);
    expect(mem.files.size).toBe(0);
  });

  test("joins simultaneous transfers and lets one caller cancel without interrupting the other", async () => {
    let downloads = 0;
    let cancellations = 0;
    const ready = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const mem = createMemoryCacheStorage(async (files, input) => {
      downloads++;
      input.onRegisterCancel?.(async () => { cancellations++; });
      input.onProgress?.({ bytesWritten: 5, totalBytes: 10, progress: 0.5 });
      ready.resolve();
      await finish.promise;
      files.set(input.fileName, { size: 10 });
      return { status: 200, byteSize: 10, etag: null };
    });
    const options = { baseUrl: "https://notes.example" };
    const deps = { storage: mem.storage };
    const events = [];
    let cancel;
    const first = ensureCachedMobileResource({}, attachmentTarget, options, {
      onRegisterCancel: (fn) => { cancel = fn; },
    }, deps);
    await ready.promise;
    const second = ensureCachedMobileResource({}, attachmentTarget, options, {
      onProgress: (event) => events.push(event.progress),
    }, deps);
    const cancelled = first.catch((error) => error);
    await cancel();
    finish.resolve();
    await second;
    expect(downloads).toBe(1);
    expect(cancellations).toBe(0);
    expect(await cancelled).toBeInstanceOf(MobileResourceCancelledError);
    expect(events).toEqual([0.5]);
    expect(mem.getIndex()).toHaveLength(1);
  });

  test("shares failed transfers, discards truncated files, and retries on the next request", async () => {
    let downloads = 0;
    const mem = createMemoryCacheStorage(async (files, input) => {
      downloads++;
      files.set(input.fileName, { size: downloads === 1 ? 9 : 10 });
      return { status: 200, byteSize: 10, etag: null };
    });
    const download = () => ensureCachedMobileResource(
      {}, attachmentTarget, { baseUrl: "https://notes.example" }, undefined, { storage: mem.storage },
    );
    const failed = await Promise.allSettled([download(), download()]);
    expect(failed.map((item) => item.status)).toEqual(["rejected", "rejected"]);
    expect(downloads).toBe(1);
    expect(mem.files.size).toBe(0);
    expect((await download()).fromCache).toBe(false);
    expect(downloads).toBe(2);
  });

  test("clearing the cache prevents an in-flight download from restoring it", async () => {
    const ready = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const mem = createMemoryCacheStorage(async (files, input) => {
      ready.resolve();
      await finish.promise;
      files.set(input.fileName, { size: 10 });
      return { status: 200, byteSize: 10, etag: null };
    });
    const deps = { storage: mem.storage };
    const pending = ensureCachedMobileResource({}, attachmentTarget, { baseUrl: "https://notes.example" }, undefined, deps);
    await ready.promise;
    await clearMobileAttachmentCache(deps);
    finish.resolve();
    await expect(pending).rejects.toBeInstanceOf(MobileResourceCancelledError);
    expect(mem.getIndex()).toEqual([]);
    expect(mem.files.size).toBe(0);
  });

  test("caches downloads atomically, reuses validated cache, and handles cancel/errors/LRU/oversize", async () => {
    let clock = 1000;
    const now = () => {
      clock += 100;
      return clock;
    };
    const options = { baseUrl: "https://notes.example", token: "tok" };

    // 1. Download with progress and reuse when metadata matches.
    let downloadCalls = 0;
    const mem = createMemoryCacheStorage(async (files, input) => {
      downloadCalls += 1;
      input.onRegisterCancel?.(async () => undefined);
      input.onProgress?.({ bytesWritten: 50, totalBytes: 100, progress: 0.5 });
      input.onProgress?.({ bytesWritten: 100, totalBytes: 100, progress: 1 });
      files.set(input.fileName, { size: 100 });
      return { status: 200, byteSize: 100, etag: "\"v1\"" };
    });
    const client = {
      getResourceBlob: async () => new Blob([]),
      getResourceMetadata: async (id) => ({ byteSize: id === "res_1" ? 100 : 120, updatedAt: "2026-12-03T10:00:00Z" }),
    };
    const progressEvents = [];
    const target1 = { filename: "video.mp4", href: "/api/v1/resources/res_1/blob", kind: "attachment", resourceId: "res_1" };

    const first = await ensureCachedMobileResource(client, target1, options, {
      onProgress: (p) => progressEvents.push(p),
    }, { storage: mem.storage, now, maxBytes: 250 });
    expect(first).toEqual({ fileUri: "file:///cache/edgeever-attachments/res_1-video.mp4", fromCache: false });
    expect(downloadCalls).toBe(1);
    expect(progressEvents).toHaveLength(2);
    expect(Array.from(mem.files.keys())).toEqual(["res_1-video.mp4"]);

    // Second access hits cache without downloading.
    const second = await ensureCachedMobileResource(client, target1, options, undefined, { storage: mem.storage, now, maxBytes: 250 });
    expect(second.fromCache).toBe(true);
    expect(downloadCalls).toBe(1);

    // Offline / metadata failure falls back to reusing complete local cache.
    const offlineClient = {
      getResourceBlob: async () => new Blob([]),
      getResourceMetadata: async () => { throw new Error("network down"); },
    };
    const offlineHit = await ensureCachedMobileResource(offlineClient, target1, options, undefined, { storage: mem.storage, now, maxBytes: 250 });
    expect(offlineHit.fromCache).toBe(true);
    expect(downloadCalls).toBe(1);

    // Metadata mismatch invalidates stale cache and re-downloads.
    const updatedClient = {
      getResourceBlob: async () => new Blob([]),
      getResourceMetadata: async () => ({ byteSize: 100, updatedAt: "2026-12-03T11:00:00Z" }),
    };
    const refreshed = await ensureCachedMobileResource(updatedClient, target1, options, undefined, { storage: mem.storage, now, maxBytes: 250 });
    expect(refreshed.fromCache).toBe(false);
    expect(downloadCalls).toBe(2);

    // Different downloads can finish together. Neither may overwrite the other's index entry.
    const concurrent = createMemoryCacheStorage(async (files, input) => {
      files.set(input.fileName, { size: 100 });
      return { status: 200, byteSize: 100, etag: null };
    });
    const targets = [target1, attachmentTarget];
    const cacheBoth = () => Promise.all(targets.map((target) => ensureCachedMobileResource(
      updatedClient, target, options, undefined, { storage: concurrent.storage, now },
    )));
    await cacheBoth();
    expect(concurrent.getIndex().map((entry) => entry.resourceId).sort()).toEqual(["res_1", "res_123"]);
    expect((await cacheBoth()).every((result) => result.fromCache)).toBe(true);

    // 2. LRU eviction when total exceeds maxBytes (250).
    const target2 = { filename: "doc2.pdf", href: "/api/v1/resources/res_2/blob", kind: "attachment", resourceId: "res_2" };
    const target3 = { filename: "doc3.pdf", href: "/api/v1/resources/res_3/blob", kind: "attachment", resourceId: "res_3" };
    const sizeClient = {
      getResourceBlob: async () => new Blob([]),
      getResourceMetadata: async (id) => ({ byteSize: id === "res_1" ? 100 : id === "res_2" ? 120 : 120, updatedAt: "2026-12-03T11:00:00Z" }),
    };
    const memLru = createMemoryCacheStorage(async (files, input) => {
      const size = input.fileName.startsWith("res_1") ? 100 : 120;
      files.set(input.fileName, { size });
      return { status: 200, byteSize: size, etag: null };
    });
    await ensureCachedMobileResource(sizeClient, target1, options, undefined, { storage: memLru.storage, now, maxBytes: 250 });
    await ensureCachedMobileResource(sizeClient, target2, options, undefined, { storage: memLru.storage, now, maxBytes: 250 });
    // Refresh target1 so target2 becomes LRU.
    await ensureCachedMobileResource(sizeClient, target1, options, undefined, { storage: memLru.storage, now, maxBytes: 250 });
    await ensureCachedMobileResource(sizeClient, target3, options, undefined, { storage: memLru.storage, now, maxBytes: 250 });
    expect(memLru.files.has("res_2-doc2.pdf")).toBe(false);
    expect(memLru.files.has("res_1-video.mp4")).toBe(true);
    expect(memLru.files.has("res_3-doc3.pdf")).toBe(true);
    expect(await getMobileAttachmentCacheBytes({ storage: memLru.storage })).toBe(220);

    // 3. Single file exceeding maxBytes evicts others and is itself evicted on next cache write.
    const hugeTarget = { filename: "huge.mkv", href: "/api/v1/resources/res_huge/blob", kind: "attachment", resourceId: "res_huge" };
    const memHuge = createMemoryCacheStorage(async (files, input) => {
      const size = input.fileName.startsWith("res_huge") ? 400 : 80;
      files.set(input.fileName, { size });
      return { status: 200, byteSize: size, etag: null };
    });
    const hugeClient = {
      getResourceBlob: async () => new Blob([]),
      getResourceMetadata: async (id) => ({ byteSize: id === "res_huge" ? 400 : 80, updatedAt: null }),
    };
    await ensureCachedMobileResource(hugeClient, target1, options, undefined, { storage: memHuge.storage, now, maxBytes: 250 });
    await ensureCachedMobileResource(hugeClient, hugeTarget, options, undefined, { storage: memHuge.storage, now, maxBytes: 250 });
    expect(Array.from(memHuge.files.keys())).toEqual(["res_huge-huge.mkv"]);
    await ensureCachedMobileResource(hugeClient, target2, options, undefined, { storage: memHuge.storage, now, maxBytes: 250 });
    expect(memHuge.files.has("res_huge-huge.mkv")).toBe(false);
    expect(Array.from(memHuge.files.keys())).toEqual(["res_2-doc2.pdf"]);

    await clearMobileAttachmentCache({ storage: memHuge.storage });
    expect(await getMobileAttachmentCacheBytes({ storage: memHuge.storage })).toBe(0);

    // 4. Cancellation and non-2xx/socket errors clean up .part files and mask raw errors.
    let rejectDownload = null;
    const memFail = createMemoryCacheStorage(async (files, input) => {
      files.set(input.fileName, { size: 12 });
      let cancelled = false;
      input.onRegisterCancel?.(async () => {
        cancelled = true;
        rejectDownload?.();
      });
      await new Promise((resolve) => {
        rejectDownload = resolve;
      });
      return cancelled ? null : { status: 200, byteSize: 12, etag: null };
    });
    let registeredCancel = null;
    let resolveCancelReady = null;
    const cancelReady = new Promise((resolve) => {
      resolveCancelReady = resolve;
    });
    const pendingCancel = ensureCachedMobileResource(client, target1, options, {
      onRegisterCancel: (fn) => {
        if (fn) {
          registeredCancel = fn;
          resolveCancelReady?.();
        }
      },
    }, { storage: memFail.storage, now });
    await cancelReady;
    await registeredCancel?.();
    await expect(pendingCancel).rejects.toBeInstanceOf(MobileResourceCancelledError);
    expect(Array.from(memFail.files.keys())).toEqual([]);

    const memSocketError = createMemoryCacheStorage(async (files, input) => {
      files.set(input.fileName, { size: 10 });
      throw new Error("Call to function 'FileSystem.downloadFileAsync' has been rejected: java.net.SocketException");
    });
    await expect(
      ensureCachedMobileResource(client, target1, options, undefined, { storage: memSocketError.storage, now }),
    ).rejects.toMatchObject({
      name: "MobileResourceDownloadError",
      message: "下载失败，请重试",
    });
    expect(Array.from(memSocketError.files.keys())).toEqual([]);
  });

  test("opens cached attachments with Android ACTION_VIEW and handles missing handler / iOS share fallback", async () => {
    const createMemoryCacheStorage = (downloadImpl) => {
      const files = new Map();
      let index = [];
      return {
        files,
        storage: {
          ensureDirectory: async () => undefined,
          listFiles: async () => Array.from(files.entries()).map(([name, entry]) => ({ name, size: entry.size })),
          fileExists: async (name) => files.has(name),
          getFileSize: async (name) => files.get(name)?.size ?? null,
          readIndex: async () => [...index],
          writeIndex: async (next) => { index = [...next]; },
          deleteFile: async (name) => { files.delete(name); },
          renameFile: async (fromName, toName) => {
            const existing = files.get(fromName);
            if (!existing) throw new Error("missing part");
            files.set(toName, existing);
            files.delete(fromName);
          },
          getFileUri: (name) => `file:///cache/edgeever-attachments/${name}`,
          downloadToFile: (input) => downloadImpl(files, input),
        },
      };
    };

    const pdfTarget = { filename: "large-drawing.pdf", href: "/api/v1/resources/res_pdf/blob", kind: "attachment", resourceId: "res_pdf" };
    const options = { baseUrl: "https://notes.example", token: "tok" };
    let downloadCalls = 0;
    const mem = createMemoryCacheStorage(async (files, input) => {
      downloadCalls += 1;
      files.set(input.fileName, { size: 12_000_000 });
      return { status: 200, byteSize: 12_000_000, etag: "\"v1\"" };
    });
    const client = {
      getResourceBlob: async () => new Blob([]),
      getResourceMetadata: async () => ({ byteSize: 12_000_000, updatedAt: "2026-12-08T04:00:00Z" }),
    };

    const events = [];
    const resultUri = await openMobileResourceWithApp(
      client,
      pdfTarget,
      options,
      {
        beforeSystemUi: async () => {
          events.push("beforeSystemUi");
        },
      },
      {
        platformOs: "android",
        storage: mem.storage,
        now: () => 2000,
        getContentUriAsync: async (fileUri) => {
          events.push(`getContentUri:${fileUri}`);
          return "content://org.edgeever.mobile.FileProvider/cache/res_pdf-large-drawing.pdf";
        },
        startActivityAsync: async (action, params) => {
          events.push({ action, params });
          return { resultCode: -1 };
        },
      },
    );

    expect(resultUri).toBe("file:///cache/edgeever-attachments/res_pdf-large-drawing.pdf");
    expect(downloadCalls).toBe(1);
    expect(events).toEqual([
      "beforeSystemUi",
      "getContentUri:file:///cache/edgeever-attachments/res_pdf-large-drawing.pdf",
      {
        action: "android.intent.action.VIEW",
        params: {
          data: "content://org.edgeever.mobile.FileProvider/cache/res_pdf-large-drawing.pdf",
          type: "application/pdf",
          flags: 1,
        },
      },
    ]);

    // Second open reuses cache (no duplicate download) and maps ActivityNotFoundException cleanly.
    await expect(
      openMobileResourceWithApp(
        client,
        pdfTarget,
        options,
        undefined,
        {
          platformOs: "android",
          storage: mem.storage,
          now: () => 3000,
          getContentUriAsync: async () => "content://org.edgeever.mobile.FileProvider/cache/res_pdf-large-drawing.pdf",
          startActivityAsync: async () => {
            throw new Error("android.content.ActivityNotFoundException: No Activity found to handle Intent { act=android.intent.action.VIEW }");
          },
        },
      ),
    ).rejects.toBeInstanceOf(MobileResourceOpenWithUnavailableError);
    expect(downloadCalls).toBe(1);
    expect(formatMobileResourceErrorMessage(new MobileResourceOpenWithUnavailableError())).toBe(
      "没有找到可打开此文件的应用，请尝试「分享」或「下载」。",
    );

    // Non-Android (e.g. iOS) reuses share fallback.
    const shareCalls = [];
    await openMobileResourceWithApp(
      client,
      pdfTarget,
      options,
      undefined,
      {
        platformOs: "ios",
        storage: mem.storage,
        now: () => 4000,
        shareFile: async (fileUri, shareOptions) => {
          shareCalls.push({ fileUri, shareOptions });
          return fileUri;
        },
      },
    );
    expect(shareCalls).toEqual([
      {
        fileUri: "file:///cache/edgeever-attachments/res_pdf-large-drawing.pdf",
        shareOptions: {
          dialogTitle: "large-drawing.pdf",
          mimeType: "application/pdf",
        },
      },
    ]);
  });

  test("identifies video targets and resolves cached vs authenticated streaming playback sources", async () => {
    expect(isVideoMobileResourceTarget({
      kind: "attachment",
      filename: "clip.mp4",
      href: "/api/v1/resources/res_v1/blob",
      resourceId: "res_v1",
    })).toBe(true);
    expect(isVideoMobileResourceTarget({
      kind: "attachment",
      filename: "video-no-ext",
      mimeType: "video/mp4",
      href: "/api/v1/resources/res_v2/blob",
      resourceId: "res_v2",
    })).toBe(true);
    expect(isVideoMobileResourceTarget({
      kind: "image",
      filename: "poster.mp4",
      href: "/api/v1/resources/res_img/blob",
      resourceId: "res_img",
    })).toBe(false);
    expect(isVideoMobileResourceTarget({
      kind: "attachment",
      filename: "report.pdf",
      href: "/api/v1/resources/res_pdf/blob",
      resourceId: "res_pdf",
    })).toBe(false);

    const parsed = parseMobileResourceTargetJson(JSON.stringify({
      kind: "attachment",
      filename: "stream-clip",
      mimeType: "video/mp4",
      href: "/api/v1/resources/res_v2/blob",
      resourceId: "res_v2",
    }));
    expect(parsed?.mimeType).toBe("video/mp4");

    const files = new Map();
    let index = [];
    const storage = {
      ensureDirectory: async () => undefined,
      listFiles: async () => [],
      fileExists: async (name) => files.has(name),
      getFileSize: async (name) => files.get(name)?.size ?? null,
      readIndex: async () => [...index],
      writeIndex: async (next) => { index = [...next]; },
      deleteFile: async (name) => { files.delete(name); },
      renameFile: async (fromName, toName) => {
        const existing = files.get(fromName);
        if (!existing) throw new Error("missing");
        files.set(toName, existing);
        files.delete(fromName);
      },
      getFileUri: (name) => `file:///cache/edgeever-attachments/${name}`,
      downloadToFile: async () => {
        throw new Error("video playback must not force full download");
      },
    };

    const videoTarget = {
      kind: "attachment",
      filename: "clip.mp4",
      href: "/api/v1/resources/res_vid/blob",
      resourceId: "res_vid",
    };

    // Uncached: stream directly from protected blob endpoint with Bearer auth (Range 206 supported).
    const streamSource = await resolveMobileVideoPlaybackSource(
      { getResourceBlob: async () => new Blob(), getResourceMetadata: async () => ({ byteSize: 5_300_000, updatedAt: "t1" }) },
      videoTarget,
      { baseUrl: "https://notes.example.com/", token: "tok_stream" },
      { storage },
    );
    expect(streamSource).toEqual({
      uri: "https://notes.example.com/api/v1/resources/res_vid/blob",
      headers: { Authorization: "Bearer tok_stream" },
      fromCache: false,
    });

    // Cached and matching metadata: play directly from local file URI (supports offline).
    files.set("res_vid-clip.mp4", { size: 5_300_000 });
    index = [{
      resourceId: "res_vid",
      fileName: "res_vid-clip.mp4",
      byteSize: 5_300_000,
      updatedAt: "t1",
      etag: "etag-1",
      lastAccessedAt: 100,
    }];
    const cachedSource = await resolveMobileVideoPlaybackSource(
      { getResourceBlob: async () => new Blob(), getResourceMetadata: async () => ({ byteSize: 5_300_000, updatedAt: "t1" }) },
      videoTarget,
      { baseUrl: "https://notes.example.com", token: "tok_stream" },
      { storage, now: () => 200 },
    );
    expect(cachedSource).toEqual({
      uri: "file:///cache/edgeever-attachments/res_vid-clip.mp4",
      fromCache: true,
    });
    expect(index[0]?.lastAccessedAt).toBe(200);

    // Offline / metadata failure: valid local cache is still used without blocking.
    const offlineCachedSource = await resolveMobileVideoPlaybackSource(
      {
        getResourceBlob: async () => new Blob(),
        getResourceMetadata: async () => { throw new Error("offline"); },
      },
      videoTarget,
      { baseUrl: "", token: null },
      { storage, now: () => 300 },
    );
    expect(offlineCachedSource).toEqual({
      uri: "file:///cache/edgeever-attachments/res_vid-clip.mp4",
      fromCache: true,
    });

    // Stale cache (size changed): evicts stale file and falls back to authenticated stream.
    const invalidatedSource = await resolveMobileVideoPlaybackSource(
      { getResourceBlob: async () => new Blob(), getResourceMetadata: async () => ({ byteSize: 6_000_000, updatedAt: "t2" }) },
      videoTarget,
      { baseUrl: "https://notes.example.com", token: "tok_stream" },
      { storage },
    );
    expect(invalidatedSource).toEqual({
      uri: "https://notes.example.com/api/v1/resources/res_vid/blob",
      headers: { Authorization: "Bearer tok_stream" },
      fromCache: false,
    });
    expect(files.has("res_vid-clip.mp4")).toBe(false);
  });

  test("saves directly to Android Download/EdgeEver via MediaStore and falls back cleanly", async () => {
    const files = new Map([["res_img-photo.png", { size: 2048 }]]);
    let index = [{
      resourceId: "res_img",
      fileName: "res_img-photo.png",
      byteSize: 2048,
      updatedAt: "t1",
      etag: "e1",
      lastAccessedAt: 100,
    }];
    const storage = {
      ensureDirectory: async () => undefined,
      listFiles: async () => [...files.entries()].map(([name, info]) => ({ name, size: info.size })),
      fileExists: async (name) => files.has(name),
      getFileSize: async (name) => files.get(name)?.size ?? null,
      readIndex: async () => [...index],
      writeIndex: async (next) => { index = [...next]; },
      deleteFile: async (name) => { files.delete(name); },
      renameFile: async (fromName, toName) => {
        const existing = files.get(fromName);
        if (!existing) throw new Error("missing");
        files.set(toName, existing);
        files.delete(fromName);
      },
      getFileUri: (name) => `file:///cache/edgeever-attachments/${name}`,
      downloadToFile: async () => {
        throw new Error("cached image should not re-download");
      },
    };
    const client = {
      getResourceBlob: async () => new Blob(),
      getResourceMetadata: async () => ({ byteSize: 2048, updatedAt: "t1" }),
    };
    const imageTarget = {
      kind: "image",
      filename: "photo.png",
      href: "/api/v1/resources/res_img/blob",
      resourceId: "res_img",
    };
    const options = { baseUrl: "https://notes.example.com", token: "tok_img" };

    // 1. Android 10+ native MediaStore save succeeds directly without invoking SAF or share.
    const events = [];
    const directResult = await saveMobileResourceAs(
      client,
      imageTarget,
      options,
      { beforeSystemUi: async () => { events.push("beforeSystemUi"); } },
      {
        platformOs: "android",
        storage,
        now: () => 200,
        saveToAndroidDownloads: async (sourceUri, filename, mimeType) => {
          events.push({ kind: "downloads", sourceUri, filename, mimeType });
          return {
            uri: "content://media/external/downloads/42",
            filename: "photo (1).png",
            displayPath: "Download/EdgeEver/photo (1).png",
          };
        },
        saveWithSaf: async () => {
          throw new Error("SAF should not run when MediaStore succeeds");
        },
        shareFile: async () => {
          throw new Error("Share should not run when MediaStore succeeds");
        },
      },
    );
    expect(directResult).toEqual({
      kind: "downloads",
      uri: "content://media/external/downloads/42",
      filename: "photo (1).png",
      displayPath: "Download/EdgeEver/photo (1).png",
    });
    expect(events).toEqual([
      {
        kind: "downloads",
        sourceUri: "file:///cache/edgeever-attachments/res_img-photo.png",
        filename: "photo.png",
        mimeType: "image/png",
      },
      "beforeSystemUi",
    ]);

    // 2. Older APK (OTA without native module) or Android < 10 returns null -> falls back to SAF.
    const safCalls = [];
    const safFallbackResult = await saveMobileResourceAs(
      client,
      imageTarget,
      options,
      undefined,
      {
        platformOs: "android",
        storage,
        now: () => 300,
        saveToAndroidDownloads: async () => null,
        saveWithSaf: async (fileUri, exportName, mimeType) => {
          safCalls.push({ fileUri, exportName, mimeType });
          return { uri: "content://saf/photo.png", filename: exportName };
        },
      },
    );
    expect(safFallbackResult).toEqual({
      kind: "saf",
      uri: "content://saf/photo.png",
      filename: "photo.png",
    });
    expect(safCalls).toEqual([{
      fileUri: "file:///cache/edgeever-attachments/res_img-photo.png",
      exportName: "photo.png",
      mimeType: "image/png",
    }]);

    // 3. Cancelled SAF still propagates MobileResourceCancelledError without opening share sheet.
    await expect(
      saveMobileResourceAs(
        client,
        imageTarget,
        options,
        undefined,
        {
          platformOs: "android",
          storage,
          now: () => 400,
          saveToAndroidDownloads: async () => null,
          saveWithSaf: async () => { throw new MobileResourceCancelledError("已取消下载"); },
          shareFile: async () => { throw new Error("Share should not open on cancel"); },
        },
      ),
    ).rejects.toBeInstanceOf(MobileResourceCancelledError);

    // 4. MediaStore failure + SAF failure falls back to share sheet so download still works.
    const shareCalls = [];
    const originalWarn = console.warn;
    console.warn = () => undefined;
    try {
      const shareFallbackResult = await saveMobileResourceAs(
        client,
        imageTarget,
        options,
        undefined,
        {
          platformOs: "android",
          storage,
          now: () => 500,
          saveToAndroidDownloads: async () => { throw new Error("MediaStore unavailable"); },
          saveWithSaf: async () => { throw new Error("SAF unavailable"); },
          shareFile: async (fileUri, shareOptions) => {
            shareCalls.push({ fileUri, shareOptions });
            return fileUri;
          },
        },
      );
      expect(shareFallbackResult).toEqual({
        kind: "share",
        uri: "file:///cache/edgeever-attachments/res_img-photo.png",
        filename: "photo.png",
      });
      expect(shareCalls).toEqual([{
        fileUri: "file:///cache/edgeever-attachments/res_img-photo.png",
        shareOptions: { dialogTitle: "下载 photo.png", mimeType: "image/png" },
      }]);
    } finally {
      console.warn = originalWarn;
    }

    // 5. Non-Android platform still uses share sheet directly.
    const iosShareCalls = [];
    const iosResult = await saveMobileResourceAs(
      client,
      imageTarget,
      options,
      undefined,
      {
        platformOs: "ios",
        storage,
        now: () => 600,
        saveToAndroidDownloads: async () => { throw new Error("Must not run on iOS"); },
        shareFile: async (fileUri, shareOptions) => {
          iosShareCalls.push({ fileUri, shareOptions });
          return fileUri;
        },
      },
    );
    expect(iosResult.kind).toBe("share");
    expect(iosShareCalls).toHaveLength(1);
  });

  test("preserves HTTP Content-Type across cache hits so extensionless images and videos export with gallery MIME and extension", async () => {
    const files = new Map();
    let index = [];
    const storage = {
      ensureDirectory: async () => undefined,
      listFiles: async () => [...files.entries()].map(([name, size]) => ({ name, size })),
      fileExists: async (name) => files.has(name),
      getFileSize: async (name) => files.get(name) ?? null,
      readIndex: async () => structuredClone(index),
      writeIndex: async (entries) => { index = structuredClone(entries); },
      deleteFile: async (name) => { files.delete(name); },
      renameFile: async (fromName, toName) => {
        const size = files.get(fromName);
        files.delete(fromName);
        if (size !== undefined) files.set(toName, size);
      },
      getFileUri: (name) => `file:///cache/edgeever-attachments/${name}`,
      downloadToFile: async ({ fileName, url }) => {
        files.set(fileName, 4096);
        const contentType = url.includes("res_vid") ? "video/mp4" : "image/jpeg; charset=utf-8";
        return { status: 200, byteSize: 4096, etag: "\"v1\"", contentType };
      },
    };
    const client = {
      getResourceBlob: async () => new Blob(),
      getResourceMetadata: async () => ({ byteSize: 4096, updatedAt: "t1" }),
    };
    const options = { baseUrl: "https://notes.example.com", token: "tok" };

    // Extensionless image (e.g. pasted screenshot with no alt)
    const imageTarget = {
      kind: "image",
      filename: "image-res_noext",
      href: "/api/v1/resources/res_noext/blob",
      resourceId: "res_noext",
    };
    const received = [];
    const firstSave = await saveMobileResourceAs(client, imageTarget, options, undefined, {
      platformOs: "android",
      storage,
      now: () => 100,
      saveToAndroidDownloads: async (sourceUri, filename, mimeType) => {
        received.push({ sourceUri, filename, mimeType });
        return {
          uri: "content://media/external/images/media/99",
          filename,
          displayPath: `Pictures/EdgeEver/${filename}`,
        };
      },
    });
    expect(firstSave.displayPath).toBe("Pictures/EdgeEver/image-res_noext.jpg");

    // Second save hits cache and must still remember Content-Type -> image/jpeg + .jpg
    const secondSave = await saveMobileResourceAs(client, imageTarget, options, undefined, {
      platformOs: "android",
      storage,
      now: () => 200,
      saveToAndroidDownloads: async (sourceUri, filename, mimeType) => {
        received.push({ sourceUri, filename, mimeType });
        return {
          uri: "content://media/external/images/media/100",
          filename,
          displayPath: `Pictures/EdgeEver/${filename}`,
        };
      },
    });
    expect(secondSave.displayPath).toBe("Pictures/EdgeEver/image-res_noext.jpg");
    expect(received).toEqual([
      {
        sourceUri: "file:///cache/edgeever-attachments/res_noext-image-res_noext",
        filename: "image-res_noext.jpg",
        mimeType: "image/jpeg",
      },
      {
        sourceUri: "file:///cache/edgeever-attachments/res_noext-image-res_noext",
        filename: "image-res_noext.jpg",
        mimeType: "image/jpeg",
      },
    ]);

    // Extensionless video resolves video/mp4 + .mp4
    const videoTarget = {
      kind: "attachment",
      filename: "recording",
      href: "/api/v1/resources/res_vid/blob",
      resourceId: "res_vid",
    };
    const videoSaved = await saveMobileResourceAs(client, videoTarget, options, undefined, {
      platformOs: "android",
      storage,
      now: () => 300,
      saveToAndroidDownloads: async (_sourceUri, filename, mimeType) => {
        expect(mimeType).toBe("video/mp4");
        expect(filename).toBe("recording.mp4");
        return {
          uri: "content://media/external/video/media/7",
          filename,
          displayPath: `Movies/EdgeEver/${filename}`,
        };
      },
    });
    expect(videoSaved.displayPath).toBe("Movies/EdgeEver/recording.mp4");
  });

  test("Android native MediaStore module routes images and videos to DCIM, transcodes static WebP/AVIF for picker compatibility, sniffs magic bytes, and falls back cleanly", () => {
    const kotlinSource = readFileSync(
      resolve(import.meta.dir, "../../modules/edgeever-downloads/android/src/main/java/org/edgeever/downloads/EdgeEverDownloadsModule.kt"),
      "utf8",
    );
    expect(kotlinSource).toContain("MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)");
    expect(kotlinSource).toContain("Environment.DIRECTORY_DCIM");
    expect(kotlinSource).toContain("Environment.DIRECTORY_PICTURES");
    expect(kotlinSource).toContain("MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)");
    expect(kotlinSource).toContain("Environment.DIRECTORY_MOVIES");
    expect(kotlinSource).toContain("MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)");
    expect(kotlinSource).toContain("MediaStore.MediaColumns.DATE_TAKEN");
    expect(kotlinSource).toContain('mimeType != "image/svg+xml"');
    expect(kotlinSource).toContain("sniffMediaMimeType");
    expect(kotlinSource).toContain("prepareGalleryCompatibleUpload");
    expect(kotlinSource).toContain("isAnimatedWebp");
    expect(kotlinSource).toContain("isAnimatedAvif");
    expect(kotlinSource).toContain("replaceOrAppendImageExtension");
    expect(kotlinSource).toContain("ensureMediaFilenameExtension");
    // DCIM must precede Pictures/Movies fallback in destination order
    expect(kotlinSource.indexOf("Environment.DIRECTORY_DCIM")).toBeLessThan(
      kotlinSource.indexOf("Environment.DIRECTORY_PICTURES"),
    );
  });
});
