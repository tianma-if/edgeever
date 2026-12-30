import type { createMobileEdgeEverClient } from "@edgeever/client/mobile";
import type { MobileResourceTarget } from "./mobile-attachment-doc";
import {
  resolveEffectiveResourceMimeType,
  resolveExportFilename,
  resolveResourceMimeType,
  safeCacheFilename,
} from "./mobile-attachment-mime";
export type {
  MobileAttachmentTarget,
  MobileImageTarget,
  MobileResourceTarget,
} from "./mobile-attachment-doc";
export {
  deleteMobileAttachmentFromDoc,
  deleteMobileResourceFromDoc,
  getMobileAttachmentTarget,
  getMobileAttachmentUpdatePayload,
  getMobileImageTarget,
  getMobileResourceUpdatePayload,
  getParagraphAttachmentTarget,
  parseMobileAttachmentTargetJson,
  parseMobileResourceTargetJson,
  renameMobileAttachmentInDoc,
  renameMobileResourceInDoc,
} from "./mobile-attachment-doc";
export { resolveEffectiveResourceMimeType, resolveExportFilename, resolveResourceMimeType };

export type AttachmentClient = Pick<ReturnType<typeof createMobileEdgeEverClient>, "getResourceBlob"> & {
  getResourceMetadata?: ReturnType<typeof createMobileEdgeEverClient>["getResourceMetadata"];
};

export type MobileResourceDownloadOptions = {
  baseUrl: string;
  token?: string | null;
};

export const buildMobileResourceDownloadRequest = (
  resourceId: string,
  options: MobileResourceDownloadOptions,
) => ({
  url: `${options.baseUrl.replace(/\/+$/, "")}/api/v1/resources/${encodeURIComponent(resourceId)}/blob`,
  headers: options.token ? { Authorization: `Bearer ${options.token}` } : undefined,
});

/**
 * Convert a Blob to bytes. React Native's Blob polyfill has no arrayBuffer(),
 * so calling blob.arrayBuffer() throws "undefined is not a function".
 */
export const readBlobAsUint8Array = async (blob: Blob): Promise<Uint8Array> => {
  if (typeof blob.arrayBuffer === "function") {
    return new Uint8Array(await blob.arrayBuffer());
  }

  return await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("资源读取失败"));
    reader.onloadend = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
        return;
      }
      reject(new Error("资源读取失败"));
    };
    reader.readAsArrayBuffer(blob);
  });
};

export const MOBILE_ATTACHMENT_CACHE_DIRECTORY = "edgeever-attachments";
export const MOBILE_ATTACHMENT_CACHE_INDEX_FILENAME = "cache-index.json";
export const MOBILE_ATTACHMENT_CACHE_MAX_BYTES = 500 * 1024 * 1024;
export const MOBILE_ATTACHMENT_METADATA_TIMEOUT_MS = 4000;

export type MobileResourceDownloadProgress = {
  bytesWritten: number;
  totalBytes: number | null;
  progress: number | null;
};

export type MobileResourceTransferHooks = {
  onProgress?: (progress: MobileResourceDownloadProgress) => void;
  onRegisterCancel?: (cancel: (() => Promise<void>) | null) => void;
  beforeSystemUi?: () => Promise<void>;
};

export type MobileAttachmentCacheEntry = {
  resourceId: string;
  fileName: string;
  byteSize: number;
  updatedAt: string | null;
  etag: string | null;
  contentType?: string | null;
  lastAccessedAt: number;
};

export type MobileAttachmentCacheDownloadResult = {
  status: number;
  byteSize: number | null;
  etag: string | null;
  contentType?: string | null;
};

export type MobileAttachmentCacheStorage = {
  ensureDirectory: () => Promise<void>;
  listFiles: () => Promise<Array<{ name: string; size: number }>>;
  fileExists: (name: string) => Promise<boolean>;
  getFileSize: (name: string) => Promise<number | null>;
  readIndex: () => Promise<MobileAttachmentCacheEntry[]>;
  writeIndex: (entries: MobileAttachmentCacheEntry[]) => Promise<void>;
  deleteFile: (name: string) => Promise<void>;
  renameFile: (fromName: string, toName: string) => Promise<void>;
  getFileUri: (name: string) => string;
  downloadToFile: (input: {
    url: string;
    headers?: Record<string, string>;
    fileName: string;
    onProgress?: (progress: MobileResourceDownloadProgress) => void;
    onRegisterCancel?: (cancel: (() => Promise<void>) | null) => void;
  }) => Promise<MobileAttachmentCacheDownloadResult | null>;
};

export class MobileResourceCancelledError extends Error {
  readonly code = "cancelled" as const;

  constructor(message = "已取消下载") {
    super(message);
    this.name = "MobileResourceCancelledError";
  }
}

export class MobileResourceDownloadError extends Error {
  readonly code = "download_failed" as const;

  constructor(message = "下载失败，请重试") {
    super(message);
    this.name = "MobileResourceDownloadError";
  }
}

export class MobileResourceOpenWithUnavailableError extends Error {
  readonly code = "open_with_unavailable" as const;

  constructor(message = "没有找到可打开此文件的应用，请尝试「分享」或「下载」。") {
    super(message);
    this.name = "MobileResourceOpenWithUnavailableError";
  }
}

const SAFE_MOBILE_RESOURCE_ERROR_MESSAGES = new Set([
  "已取消下载",
  "下载失败，请重试",
  "没有找到可打开此文件的应用，请尝试「分享」或「下载」。",
  "资源操作失败，请重试。",
  "当前设备无法打开系统分享面板",
  "当前无法读取资源。",
  "当前无法读取附件。",
  "请等待笔记同步完成。",
  "资源读取失败",
]);

export const formatMobileResourceErrorMessage = (
  error: unknown,
  fallback = "下载失败，请重试",
) => {
  if (
    error instanceof MobileResourceCancelledError
    || error instanceof MobileResourceDownloadError
    || error instanceof MobileResourceOpenWithUnavailableError
  ) {
    return error.message;
  }
  if (error instanceof Error && SAFE_MOBILE_RESOURCE_ERROR_MESSAGES.has(error.message)) {
    return error.message;
  }
  return fallback;
};

export const formatMobileAttachmentCacheSize = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return unitIndex === 0 ? `${Math.round(value)} B` : `${value.toFixed(1)} ${units[unitIndex]}`;
};

const parseAttachmentCacheIndex = (raw: string): MobileAttachmentCacheEntry[] => {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item): MobileAttachmentCacheEntry[] => {
      if (!item || typeof item !== "object") return [];
      const candidate = item as Record<string, unknown>;
      if (
        typeof candidate.resourceId !== "string"
        || !candidate.resourceId
        || typeof candidate.fileName !== "string"
        || !candidate.fileName
        || typeof candidate.byteSize !== "number"
        || !Number.isFinite(candidate.byteSize)
        || candidate.byteSize < 0
        || typeof candidate.lastAccessedAt !== "number"
        || !Number.isFinite(candidate.lastAccessedAt)
      ) {
        return [];
      }
      return [{
        resourceId: candidate.resourceId,
        fileName: candidate.fileName,
        byteSize: candidate.byteSize,
        updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : null,
        etag: typeof candidate.etag === "string" ? candidate.etag : null,
        ...(typeof candidate.contentType === "string" && candidate.contentType.trim()
          ? { contentType: candidate.contentType.trim() }
          : {}),
        lastAccessedAt: candidate.lastAccessedAt,
      }];
    });
  } catch {
    return [];
  }
};

const readResponseHeaderCaseInsensitive = (
  headers: Record<string, string> | undefined,
  headerName: string,
): string | null => {
  if (!headers) return null;
  const target = headerName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return null;
};

const createExpoAttachmentCacheStorage = async (): Promise<MobileAttachmentCacheStorage> => {
  const { Directory, File, Paths } = await import("expo-file-system");
  const FileSystem = await import("expo-file-system/legacy");
  const directory = new Directory(Paths.cache, MOBILE_ATTACHMENT_CACHE_DIRECTORY);

  const ensureDirectory = async () => {
    if (!directory.exists) {
      directory.create({ idempotent: true, intermediates: true });
    }
  };

  const indexFile = () => new File(directory, MOBILE_ATTACHMENT_CACHE_INDEX_FILENAME);
  const fileAt = (name: string) => new File(directory, name);

  return {
    ensureDirectory,
    listFiles: async () => {
      if (!directory.exists) return [];
      return directory.list().flatMap((entry) => {
        if (entry instanceof File) {
          return [{ name: entry.name, size: Number.isFinite(entry.size) ? entry.size : 0 }];
        }
        return [];
      });
    },
    fileExists: async (name) => fileAt(name).exists,
    getFileSize: async (name) => {
      const file = fileAt(name);
      if (!file.exists) return null;
      return Number.isFinite(file.size) ? file.size : null;
    },
    readIndex: async () => {
      const file = indexFile();
      if (!file.exists) return [];
      try {
        return parseAttachmentCacheIndex(await file.text());
      } catch {
        return [];
      }
    },
    writeIndex: async (entries) => {
      await ensureDirectory();
      const file = indexFile();
      if (!file.exists) {
        file.create({ intermediates: true, overwrite: true });
      }
      file.write(JSON.stringify(entries));
    },
    deleteFile: async (name) => {
      const file = fileAt(name);
      if (file.exists) {
        file.delete();
      }
    },
    renameFile: async (fromName, toName) => {
      await ensureDirectory();
      await fileAt(fromName).move(fileAt(toName), { overwrite: true });
    },
    getFileUri: (name) => fileAt(name).uri,
    downloadToFile: async ({ url, headers, fileName, onProgress, onRegisterCancel }) => {
      await ensureDirectory();
      const targetUri = fileAt(fileName).uri;
      let cancelled = false;
      const resumable = FileSystem.createDownloadResumable(
        url,
        targetUri,
        headers ? { headers } : undefined,
        (progressEvent) => {
          const bytesWritten = Math.max(0, progressEvent.totalBytesWritten ?? 0);
          const expected = progressEvent.totalBytesExpectedToWrite;
          const totalBytes = typeof expected === "number" && expected > 0 ? expected : null;
          onProgress?.({
            bytesWritten,
            totalBytes,
            progress: totalBytes ? Math.min(1, Math.max(0, bytesWritten / totalBytes)) : null,
          });
        },
      );
      onRegisterCancel?.(async () => {
        cancelled = true;
        await resumable.cancelAsync().catch(() => undefined);
      });
      try {
        const result = await resumable.downloadAsync();
        if (cancelled || !result) {
          return null;
        }
        const contentLengthHeader = readResponseHeaderCaseInsensitive(result.headers, "content-length");
        const parsedContentLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
        const encoding = readResponseHeaderCaseInsensitive(result.headers, "content-encoding");
        // Content-Length describes encoded bytes. Never compare those to decoded
        // file bytes, or use the file's own size as its expected length.
        const expectedSize = (!encoding || encoding.toLowerCase() === "identity")
          && Number.isSafeInteger(parsedContentLength) && parsedContentLength >= 0
          ? parsedContentLength : null;
        return {
          status: result.status,
          byteSize: expectedSize,
          etag: readResponseHeaderCaseInsensitive(result.headers, "etag"),
          contentType: readResponseHeaderCaseInsensitive(result.headers, "content-type"),
        };
      } catch (error) {
        if (cancelled) {
          return null;
        }
        throw error;
      } finally {
        onRegisterCancel?.(null);
      }
    },
  };
};

const fetchResourceMetadataWithTimeout = async (
  client: AttachmentClient,
  resourceId: string,
  timeoutMs: number,
): Promise<{ byteSize: number; updatedAt: string | null } | null> => {
  if (typeof client.getResourceMetadata !== "function") {
    return null;
  }
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const metadataPromise = client.getResourceMetadata(resourceId, controller?.signal);
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        controller?.abort();
        resolve(null);
      }, timeoutMs);
    });
    const metadata = await Promise.race([metadataPromise, timeoutPromise]);
    if (!metadata || typeof metadata.byteSize !== "number" || !Number.isFinite(metadata.byteSize)) {
      return null;
    }
    return {
      byteSize: metadata.byteSize,
      updatedAt: typeof metadata.updatedAt === "string" ? metadata.updatedAt : null,
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const evictCacheEntries = async (
  storage: MobileAttachmentCacheStorage,
  entries: MobileAttachmentCacheEntry[],
  protectedResourceId: string,
  maxBytes: number,
): Promise<MobileAttachmentCacheEntry[]> => {
  const protectedEntry = entries.find((entry) => entry.resourceId === protectedResourceId) ?? null;
  const others = entries.filter((entry) => entry.resourceId !== protectedResourceId);

  // Oversized (> maxBytes) non-active entries are always evicted first so large files never accumulate.
  const keptOthers: MobileAttachmentCacheEntry[] = [];
  const toDelete: MobileAttachmentCacheEntry[] = [];
  for (const entry of others) {
    if (entry.byteSize > maxBytes) {
      toDelete.push(entry);
    } else {
      keptOthers.push(entry);
    }
  }

  // Sort oldest-accessed first for LRU eviction.
  keptOthers.sort((left, right) => left.lastAccessedAt - right.lastAccessedAt);
  let totalBytes = (protectedEntry?.byteSize ?? 0) + keptOthers.reduce((sum, entry) => sum + entry.byteSize, 0);

  while (keptOthers.length > 0 && totalBytes > maxBytes) {
    const evicted = keptOthers.shift()!;
    totalBytes -= evicted.byteSize;
    toDelete.push(evicted);
  }

  for (const entry of toDelete) {
    await storage.deleteFile(entry.fileName).catch(() => undefined);
  }

  return protectedEntry ? [...keptOthers, protectedEntry] : keptOthers;
};

/** Expo creates a new adapter per request but all adapters share one index.
 * Serialize only disk mutations. Downloads and metadata checks stay concurrent. */
let pendingCacheWrite = Promise.resolve();
const updateAttachmentCache = <T>(update: () => Promise<T>): Promise<T> => {
  const result = pendingCacheWrite.then(update);
  pendingCacheWrite = result.then(() => undefined, () => undefined);
  return result;
};

type CacheDeps = {
  storage?: MobileAttachmentCacheStorage;
  now?: () => number;
  maxBytes?: number;
  metadataTimeoutMs?: number;
};

export const findCachedMobileResource = async (
  client: AttachmentClient,
  target: MobileResourceTarget,
  deps?: CacheDeps,
): Promise<{
  kind: "hit";
  fileUri: string;
  contentType: string | null;
  storage: MobileAttachmentCacheStorage;
  desiredFileName: string;
} | {
  kind: "miss";
  storage: MobileAttachmentCacheStorage;
  desiredFileName: string;
}> => {
  const storage = deps?.storage ?? await createExpoAttachmentCacheStorage();
  const now = deps?.now ?? (() => Date.now());
  const maxBytes = deps?.maxBytes ?? MOBILE_ATTACHMENT_CACHE_MAX_BYTES;
  const metadataTimeoutMs = deps?.metadataTimeoutMs ?? MOBILE_ATTACHMENT_METADATA_TIMEOUT_MS;

  await storage.ensureDirectory();
  const desiredFileName = `${target.resourceId}-${safeCacheFilename(target.filename)}`;
  const miss = { kind: "miss" as const, storage, desiredFileName };
  const snapshot = (await storage.readIndex()).find((entry) => entry.resourceId === target.resourceId);
  if (!snapshot) return miss;
  const metadata = await fetchResourceMetadataWithTimeout(client, target.resourceId, metadataTimeoutMs);

  return updateAttachmentCache(async () => {
    // Other previews/downloads may have changed the index while metadata was in flight.
    const index = await storage.readIndex();
    const entry = index.find((item) => item.resourceId === target.resourceId);
    if (!entry) return miss;
    const diskSize = await storage.getFileSize(entry.fileName);
    const metadataMatches = metadata === null
      || (metadata.byteSize === entry.byteSize && metadata.updatedAt === entry.updatedAt);
    if (diskSize !== entry.byteSize || !metadataMatches) {
      if (entry.updatedAt === snapshot.updatedAt && entry.byteSize === snapshot.byteSize) {
        await storage.deleteFile(entry.fileName).catch(() => undefined);
        await storage.writeIndex(index.filter((item) => item !== entry));
      }
      return miss;
    }

    if (entry.fileName !== desiredFileName) {
      await storage.renameFile(entry.fileName, desiredFileName);
    }
    const refreshed = index.map((item) => item === entry
      ? { ...entry, fileName: desiredFileName, lastAccessedAt: now() }
      : item
    );
    const trimmed = await evictCacheEntries(storage, refreshed, target.resourceId, maxBytes);
    await storage.writeIndex(trimmed);
    return {
      kind: "hit" as const,
      fileUri: storage.getFileUri(desiredFileName),
      contentType: entry.contentType ?? null,
      storage,
      desiredFileName,
    };
  });
};

type CachedResource = { fileUri: string; fromCache: boolean; contentType?: string };

type Transfer = {
  storage?: MobileAttachmentCacheStorage;
  url: string;
  token?: string | null;
  filename: string;
  listeners: Set<MobileResourceTransferHooks>;
  cancel?: (() => Promise<void>) | null;
  progress?: MobileResourceDownloadProgress;
  result: Promise<CachedResource>;
};

/** Production adapters share the Expo cache. Injected stores are independent. */
const transfers = new Set<Transfer>();

export const ensureCachedMobileResource = async (
  client: AttachmentClient,
  target: MobileResourceTarget,
  options: MobileResourceDownloadOptions,
  hooks?: MobileResourceTransferHooks,
  deps?: CacheDeps,
): Promise<CachedResource> => {
  const { url } = buildMobileResourceDownloadRequest(target.resourceId, options);
  let transfer = Array.from(transfers).find((item) =>
    item.storage === deps?.storage && item.url === url
    && item.token === options.token && item.filename === target.filename
  );
  if (!transfer) {
    const listeners = new Set<MobileResourceTransferHooks>();
    const current: Transfer = {
      storage: deps?.storage,
      url,
      token: options.token,
      filename: target.filename,
      listeners,
      result: cacheMobileResource(client, target, options, {
        onProgress: (event) => {
          current.progress = event;
          for (const listener of listeners) listener.onProgress?.(event);
        },
        onRegisterCancel: (cancel) => {
          current.cancel = cancel;
          if (cancel && !transfers.has(current)) {
            void cancel();
            return;
          }
          for (const listener of listeners) listener.onRegisterCancel?.(cancel);
        },
      }, deps, () => transfers.has(current)).finally(() => {
        transfers.delete(current);
      }),
    };
    transfers.add(current);
    transfer = current;
  }

  const shared = transfer;
  return new Promise((resolve, reject) => {
    // Each action owns its cancellation. Only the last one stops the native task.
    const cancel = async () => {
      if (!shared.listeners.delete(listener)) return;
      hooks?.onRegisterCancel?.(null);
      if (shared.listeners.size === 0) {
        transfers.delete(shared);
        await shared.cancel?.();
      } else {
        reject(new MobileResourceCancelledError());
      }
    };
    const listener: MobileResourceTransferHooks = {
      onProgress: hooks?.onProgress,
      onRegisterCancel: (handler) => hooks?.onRegisterCancel?.(handler ? cancel : null),
    };
    shared.listeners.add(listener);
    if (shared.cancel) listener.onRegisterCancel?.(shared.cancel);
    if (shared.progress) listener.onProgress?.(shared.progress);
    shared.result.then(resolve, reject);
  });
};

const cacheMobileResource = async (
  client: AttachmentClient,
  target: MobileResourceTarget,
  options: MobileResourceDownloadOptions,
  hooks: MobileResourceTransferHooks,
  deps: CacheDeps | undefined,
  isActive: () => boolean,
): Promise<CachedResource> => {
  const now = deps?.now ?? (() => Date.now());
  const maxBytes = deps?.maxBytes ?? MOBILE_ATTACHMENT_CACHE_MAX_BYTES;
  const metadataTimeoutMs = deps?.metadataTimeoutMs ?? MOBILE_ATTACHMENT_METADATA_TIMEOUT_MS;
  const existing = await findCachedMobileResource(client, target, deps);
  if (!isActive()) throw new MobileResourceCancelledError();
  if (existing.kind === "hit") {
    return {
      fileUri: existing.fileUri,
      fromCache: true as const,
      ...(existing.contentType ? { contentType: existing.contentType } : {}),
    };
  }
  const { storage, desiredFileName } = existing;

  const partFileName = `${desiredFileName}.${now()}-${Math.random().toString(36).slice(2, 8)}.part`;
  const request = buildMobileResourceDownloadRequest(target.resourceId, options);
  const metadataPromise = fetchResourceMetadataWithTimeout(client, target.resourceId, metadataTimeoutMs);

  try {
    const downloadResult = await storage.downloadToFile({
      url: request.url,
      headers: request.headers,
      fileName: partFileName,
      onProgress: hooks.onProgress,
      onRegisterCancel: hooks.onRegisterCancel,
    });
    if (!downloadResult || !isActive()) throw new MobileResourceCancelledError();

    // Full downloads never request a range. A 206 fragment must not become
    // a reusable offline copy when metadata is unavailable.
    if (downloadResult.status !== 200) throw new MobileResourceDownloadError();

    const diskPartSize = await storage.getFileSize(partFileName);
    const expectedSize = downloadResult.byteSize;
    if (diskPartSize === null || (expectedSize !== null && diskPartSize !== expectedSize)) {
      throw new MobileResourceDownloadError();
    }

    const metadata = await Promise.race([
      metadataPromise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
    ]);
    if (metadata && diskPartSize !== metadata.byteSize) throw new MobileResourceDownloadError();

    const resolvedContentType = typeof downloadResult.contentType === "string" && downloadResult.contentType.trim()
      ? downloadResult.contentType.trim()
      : null;
    const nextEntry: MobileAttachmentCacheEntry = {
      resourceId: target.resourceId,
      fileName: desiredFileName,
      byteSize: diskPartSize,
      updatedAt: metadata?.updatedAt ?? null,
      etag: downloadResult.etag,
      ...(resolvedContentType ? { contentType: resolvedContentType } : {}),
      lastAccessedAt: now(),
    };
    await updateAttachmentCache(async () => {
      const index = await storage.readIndex();
      if (!isActive()) throw new MobileResourceCancelledError();
      await storage.renameFile(partFileName, desiredFileName);
      const nextEntries = [
        ...index.filter((entry) => entry.resourceId !== target.resourceId),
        nextEntry,
      ];
      const trimmed = await evictCacheEntries(storage, nextEntries, target.resourceId, maxBytes);
      await storage.writeIndex(trimmed);
    });
    if (!isActive()) throw new MobileResourceCancelledError();
    return {
      fileUri: storage.getFileUri(desiredFileName),
      fromCache: false as const,
      ...(resolvedContentType ? { contentType: resolvedContentType } : {}),
    };
  } catch (error) {
    await storage.deleteFile(partFileName).catch(() => undefined);
    if (!isActive()) throw new MobileResourceCancelledError();
    if (error instanceof MobileResourceCancelledError || error instanceof MobileResourceDownloadError) {
      throw error;
    }
    throw new MobileResourceDownloadError("下载失败，请重试");
  }
};

export const getMobileAttachmentCacheBytes = async (
  deps?: { storage?: MobileAttachmentCacheStorage },
): Promise<number> => {
  const storage = deps?.storage ?? await createExpoAttachmentCacheStorage();
  const files = await storage.listFiles();
  return files
    .filter((file) => file.name !== MOBILE_ATTACHMENT_CACHE_INDEX_FILENAME)
    .reduce((total, file) => total + file.size, 0);
};

export const clearMobileAttachmentCache = async (
  deps?: { storage?: MobileAttachmentCacheStorage },
): Promise<void> => {
  // Logout and manual clearing invalidate late native completions as well.
  for (const transfer of transfers) {
    if (transfer.storage !== deps?.storage) continue;
    transfers.delete(transfer);
    void transfer.cancel?.();
  }
  const storage = deps?.storage ?? await createExpoAttachmentCacheStorage();
  await updateAttachmentCache(async () => {
    const files = await storage.listFiles();
    for (const file of files) {
      await storage.deleteFile(file.name).catch(() => undefined);
    }
    await storage.writeIndex([]).catch(() => undefined);
  });
};

const shareCachedResource = async (
  fileUri: string,
  options: { dialogTitle: string; mimeType: string }
) => {
  const Sharing = await import("expo-sharing");
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("当前设备无法打开系统分享面板");
  }
  await Sharing.shareAsync(fileUri, {
    dialogTitle: options.dialogTitle,
    mimeType: options.mimeType,
  });
  return fileUri;
};

const ANDROID_INTENT_ACTION_VIEW = "android.intent.action.VIEW";
const ANDROID_FLAG_GRANT_READ_URI_PERMISSION = 1;

const isNoActivityFoundError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /no activity found|activitynotfound|unable to find explicit activity|no app.*handle/i.test(message);
};

export type MobileOpenWithDeps = {
  platformOs?: string;
  storage?: MobileAttachmentCacheStorage;
  now?: () => number;
  maxBytes?: number;
  metadataTimeoutMs?: number;
  getContentUriAsync?: (fileUri: string) => Promise<string>;
  startActivityAsync?: (
    activityAction: string,
    params: { data: string; flags: number; type: string },
  ) => Promise<unknown>;
  shareFile?: (fileUri: string, options: { dialogTitle: string; mimeType: string }) => Promise<string>;
};

export const openMobileResource = async (
  client: AttachmentClient,
  target: MobileResourceTarget,
  options: MobileResourceDownloadOptions,
  hooks?: MobileResourceTransferHooks,
) => {
  const { fileUri, contentType } = await ensureCachedMobileResource(client, target, options, hooks);
  await hooks?.beforeSystemUi?.();
  const mimeType = resolveEffectiveResourceMimeType(target.filename, contentType, target.mimeType);
  return shareCachedResource(fileUri, {
    dialogTitle: target.filename,
    mimeType,
  });
};

export const openMobileResourceWithApp = async (
  client: AttachmentClient,
  target: MobileResourceTarget,
  options: MobileResourceDownloadOptions,
  hooks?: MobileResourceTransferHooks,
  deps?: MobileOpenWithDeps,
) => {
  const { fileUri, contentType } = await ensureCachedMobileResource(client, target, options, hooks, {
    storage: deps?.storage,
    now: deps?.now,
    maxBytes: deps?.maxBytes,
    metadataTimeoutMs: deps?.metadataTimeoutMs,
  });
  await hooks?.beforeSystemUi?.();
  const mimeType = resolveEffectiveResourceMimeType(target.filename, contentType, target.mimeType);
  const platformOs = deps?.platformOs ?? (await import("react-native")).Platform.OS;

  if (platformOs === "android") {
    const getContentUriAsync = deps?.getContentUriAsync
      ?? (await import("expo-file-system/legacy")).getContentUriAsync;
    const startActivityAsync = deps?.startActivityAsync
      ?? (await import("expo-intent-launcher")).startActivityAsync;
    const contentUri = await getContentUriAsync(fileUri);
    try {
      await startActivityAsync(ANDROID_INTENT_ACTION_VIEW, {
        data: contentUri,
        type: mimeType,
        flags: ANDROID_FLAG_GRANT_READ_URI_PERMISSION,
      });
      return fileUri;
    } catch (error) {
      if (isNoActivityFoundError(error)) {
        throw new MobileResourceOpenWithUnavailableError();
      }
      throw error;
    }
  }

  const shareFile = deps?.shareFile ?? shareCachedResource;
  return shareFile(fileUri, {
    dialogTitle: target.filename,
    mimeType,
  });
};

export type MobileSaveAsResult =
  | { kind: "downloads"; uri: string; filename: string; displayPath: string }
  | { kind: "saf"; uri: string; filename: string; displayPath?: string }
  | { kind: "share"; uri: string; filename: string };

export type MobileSaveAsDeps = {
  platformOs?: string;
  storage?: MobileAttachmentCacheStorage;
  now?: () => number;
  maxBytes?: number;
  metadataTimeoutMs?: number;
  saveToAndroidDownloads?: (
    sourceUri: string,
    filename: string,
    mimeType: string,
  ) => Promise<{ uri: string; filename: string; displayPath: string } | null>;
  saveWithSaf?: (
    fileUri: string,
    exportName: string,
    mimeType: string,
  ) => Promise<{ uri: string; filename: string }>;
  shareFile?: (fileUri: string, options: { dialogTitle: string; mimeType: string }) => Promise<string>;
};

const defaultSaveWithAndroidSaf = async (
  fileUri: string,
  exportName: string,
  mimeType: string,
): Promise<{ uri: string; filename: string }> => {
  const { File } = await import("expo-file-system");
  const FileSystem = await import("expo-file-system/legacy");
  const permission = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!permission.granted) {
    // Do not return null — callers treated that as success and closed the sheet.
    throw new MobileResourceCancelledError("已取消下载");
  }
  const destination = await FileSystem.StorageAccessFramework.createFileAsync(
    permission.directoryUri,
    exportName,
    mimeType,
  );
  await new File(fileUri).copy(new File(destination), { overwrite: true });
  return { uri: destination, filename: exportName };
};

/**
 * Download resource to Android's public media/download folders via MediaStore on Android 10+
 * (`DCIM/EdgeEver/` for images and videos so Google Photos main timeline and galleries pick them
 * up immediately, with `Pictures/EdgeEver/` / `Movies/EdgeEver/` and `Download/EdgeEver/`
 * fallbacks; static WebP/AVIF images are transcoded to JPG/PNG for WeChat picker compatibility),
 * falling back to SAF / system share sheet when unavailable or on other platforms.
 * Android: the action sheet Modal must be closed before launching system UI (SAF / share sheet /
 * completion Alert) so Android's activity-result channel is free and alerts aren't occluded.
 */
export const saveMobileResourceAs = async (
  client: AttachmentClient,
  target: MobileResourceTarget,
  options: MobileResourceDownloadOptions,
  hooks?: MobileResourceTransferHooks,
  deps?: MobileSaveAsDeps,
): Promise<MobileSaveAsResult> => {
  const { fileUri, contentType } = await ensureCachedMobileResource(client, target, options, hooks, {
    storage: deps?.storage,
    now: deps?.now,
    maxBytes: deps?.maxBytes,
    metadataTimeoutMs: deps?.metadataTimeoutMs,
  });
  const mimeType = resolveEffectiveResourceMimeType(target.filename, contentType, target.mimeType);
  const exportName = resolveExportFilename(target.filename, mimeType);
  const platformOs = deps?.platformOs ?? (await import("react-native")).Platform.OS;
  const shareFile = deps?.shareFile ?? shareCachedResource;

  if (platformOs === "android") {
    const saveToDownloads = deps?.saveToAndroidDownloads
      ?? (await import("../../modules/edgeever-downloads")).saveFileToAndroidDownloads;
    try {
      const saved = await saveToDownloads(fileUri, exportName, mimeType);
      if (saved) {
        await hooks?.beforeSystemUi?.();
        return {
          kind: "downloads",
          uri: saved.uri,
          filename: saved.filename,
          displayPath: saved.displayPath,
        };
      }
    } catch (error) {
      console.warn("[EdgeEverDownloads] MediaStore save failed, falling back to SAF:", error);
    }

    await hooks?.beforeSystemUi?.();
    const saveWithSaf = deps?.saveWithSaf ?? defaultSaveWithAndroidSaf;
    try {
      const safResult = await saveWithSaf(fileUri, exportName, mimeType);
      return { kind: "saf", uri: safResult.uri, filename: safResult.filename };
    } catch (error) {
      if (error instanceof MobileResourceCancelledError) {
        throw error;
      }
      // SAF is flaky on some OEM builds — fall back to the share sheet so download still works.
      await shareFile(fileUri, {
        dialogTitle: `下载 ${exportName}`,
        mimeType,
      });
      return { kind: "share", uri: fileUri, filename: exportName };
    }
  }

  await hooks?.beforeSystemUi?.();
  await shareFile(fileUri, {
    dialogTitle: `下载 ${exportName}`,
    mimeType,
  });
  return { kind: "share", uri: fileUri, filename: exportName };
};

export const openMobileAttachment = openMobileResource;
