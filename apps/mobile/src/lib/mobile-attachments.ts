import type { createMobileEdgeEverClient } from "@edgeever/client/mobile";
import {
  docToMarkdown,
  FILE_ATTACHMENT_NODE_TYPE,
  getResourceIdFromUrl,
  PDF_ATTACHMENT_NODE_TYPE,
  resourceUrlsReferToSameAttachment,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import {
  resolveEffectiveResourceMimeType,
  resolveExportFilename,
  resolveResourceMimeType,
  safeCacheFilename,
} from "./mobile-attachment-mime";
export { resolveEffectiveResourceMimeType, resolveExportFilename, resolveResourceMimeType };

export type MobileResourceTarget = {
  filename: string;
  href: string;
  kind: "attachment" | "image";
  mimeType?: string;
  resourceId: string;
};

export type MobileAttachmentTarget = MobileResourceTarget & { kind: "attachment" };
export type MobileImageTarget = MobileResourceTarget & { kind: "image" };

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

type MarkdownNodeLike = {
  attributes?: Record<string, unknown>;
  children?: MarkdownNodeLike[];
  content?: string;
  type?: string;
};

const normalizeAttachmentFilename = (label: string, resourceId: string) => {
  const withoutPrefix = label.replace(/^\s*(?:附件[：:]|Attachment:)\s*/i, "").trim();
  const colonParts = withoutPrefix.split(/[：:]\s*/).filter(Boolean);
  const candidate = (colonParts.at(-1) || withoutPrefix)
    .replace(/^[\uFE0F\s📎📄📦📊🗃🗂]+/u, "")
    .trim();
  return candidate || resourceId;
};

export const getMobileAttachmentTarget = (href: string, label: string): MobileAttachmentTarget | null => {
  const resourceId = getResourceIdFromUrl(href);
  if (!resourceId) return null;
  return {
    filename: normalizeAttachmentFilename(label, resourceId),
    href,
    kind: "attachment",
    resourceId,
  };
};

export const getMobileImageTarget = (href: string, label: string): MobileImageTarget | null => {
  const resourceId = getResourceIdFromUrl(href);
  if (!resourceId) return null;
  return {
    filename: label.trim() || `image-${resourceId}`,
    href,
    kind: "image",
    resourceId,
  };
};

export const parseMobileResourceTargetJson = (value: string): MobileResourceTarget | null => {
  try {
    const parsed = JSON.parse(value) as Partial<MobileResourceTarget>;
    if (typeof parsed.href !== "string" || typeof parsed.filename !== "string") return null;
    if (parsed.kind !== "attachment" && parsed.kind !== "image") return null;
    const resourceId = getResourceIdFromUrl(parsed.href);
    if (!resourceId || (parsed.resourceId && parsed.resourceId !== resourceId)) return null;
    const mimeType = typeof parsed.mimeType === "string" && parsed.mimeType.trim()
      ? parsed.mimeType.trim()
      : undefined;
    return {
      filename: parsed.filename,
      href: parsed.href,
      kind: parsed.kind,
      ...(mimeType ? { mimeType } : {}),
      resourceId,
    };
  } catch {
    return null;
  }
};

export const parseMobileAttachmentTargetJson = (value: string): MobileAttachmentTarget | null => {
  const target = parseMobileResourceTargetJson(value);
  return target?.kind === "attachment" ? { ...target, kind: "attachment" } : null;
};

const getMarkdownNodeText = (node: MarkdownNodeLike): string =>
  typeof node.content === "string"
    ? node.content
    : (node.children ?? []).map(getMarkdownNodeText).join("");

export const getParagraphAttachmentTarget = (node: MarkdownNodeLike): MobileAttachmentTarget | null => {
  if (node.type !== "paragraph") return null;
  const children = node.children ?? [];
  const links = children.filter((child) => child.type === "link");
  if (links.length !== 1) return null;

  const nonLinkText = children
    .filter((child) => child.type !== "link")
    .map(getMarkdownNodeText)
    .join("")
    .trim();
  if (nonLinkText && !/^(?:附件[：:]?|Attachment:?)$/i.test(nonLinkText)) return null;

  const link = links[0];
  const href = typeof link.attributes?.href === "string" ? link.attributes.href : "";
  return getMobileAttachmentTarget(href, getMarkdownNodeText(link));
};

const hasResourceLinkMark = (value: unknown, resourceId: string) =>
  Array.isArray(value) && value.some((mark) => {
    if (!mark || typeof mark !== "object") return false;
    const candidate = mark as { attrs?: { href?: unknown }; type?: unknown };
    return candidate.type === "link" &&
      typeof candidate.attrs?.href === "string" &&
      getResourceIdFromUrl(candidate.attrs.href) === resourceId;
  });

const updateResourceDoc = (
  doc: TiptapDoc,
  target: MobileResourceTarget,
  action: { type: "delete" } | { type: "rename"; filename: string; labelPrefix: string }
): TiptapDoc => {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(visit).filter((child) => child !== null);
    }
    if (!value || typeof value !== "object") return value;

    const node = value as Record<string, unknown>;
    if (target.kind === "image" && node.type === "image") {
      const attrs = node.attrs && typeof node.attrs === "object" ? node.attrs as Record<string, unknown> : {};
      const source = typeof attrs.src === "string" ? attrs.src : "";
      if (getResourceIdFromUrl(source) === target.resourceId) {
        if (action.type === "delete") return null;
        return { ...node, attrs: { ...attrs, alt: action.filename, title: action.filename } };
      }
    }
    if (target.kind === "attachment" && node.type === "text" && hasResourceLinkMark(node.marks, target.resourceId)) {
      if (action.type === "delete") return null;
      return { ...node, text: `${action.labelPrefix}${action.filename}` };
    }
    if (
      target.kind === "attachment"
      && (node.type === FILE_ATTACHMENT_NODE_TYPE || node.type === PDF_ATTACHMENT_NODE_TYPE)
    ) {
      const attrs = node.attrs && typeof node.attrs === "object" ? node.attrs as Record<string, unknown> : {};
      const url = typeof attrs.url === "string" ? attrs.url : "";
      if (getResourceIdFromUrl(url) === target.resourceId || resourceUrlsReferToSameAttachment(url, target.href)) {
        if (action.type === "delete") return null;
        return { ...node, attrs: { ...attrs, filename: action.filename, label: `${action.labelPrefix}${action.filename}` } };
      }
    }

    const next = Object.fromEntries(Object.entries(node).map(([key, child]) => [key, key === "content" ? visit(child) : child]));
    if (target.kind === "attachment" && action.type === "delete" && next.type === "paragraph" && Array.isArray(next.content)) {
      const remainingText = next.content
        .map((child) => child && typeof child === "object" && "text" in child ? String(child.text ?? "") : "")
        .join("")
        .trim();
      if (next.content.length === 0 || /^(?:附件[：:]?|Attachment:?)$/i.test(remainingText)) return null;
    }
    return next;
  };

  const updated = visit(doc) as TiptapDoc;
  return Array.isArray(updated.content) && updated.content.length > 0
    ? updated
    : { type: "doc", content: [{ type: "paragraph" }] };
};

export const renameMobileAttachmentInDoc = (
  doc: TiptapDoc,
  target: MobileAttachmentTarget,
  filename: string,
  labelPrefix: string
) => updateResourceDoc(doc, target, { type: "rename", filename, labelPrefix });

export const deleteMobileAttachmentFromDoc = (doc: TiptapDoc, target: MobileAttachmentTarget) =>
  updateResourceDoc(doc, target, { type: "delete" });

export const renameMobileResourceInDoc = (
  doc: TiptapDoc,
  target: MobileResourceTarget,
  filename: string,
  labelPrefix: string
) => updateResourceDoc(doc, target, { type: "rename", filename, labelPrefix });

export const deleteMobileResourceFromDoc = (doc: TiptapDoc, target: MobileResourceTarget) =>
  updateResourceDoc(doc, target, { type: "delete" });

export const getMobileAttachmentUpdatePayload = (contentJson: TiptapDoc) => ({
  contentJson,
  contentMarkdown: docToMarkdown(contentJson),
});

export const getMobileResourceUpdatePayload = getMobileAttachmentUpdatePayload;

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
        const sizeFromDisk = await (async () => {
          const file = fileAt(fileName);
          return file.exists && Number.isFinite(file.size) ? file.size : null;
        })();
        return {
          status: result.status,
          byteSize: sizeFromDisk ?? (Number.isFinite(parsedContentLength) && parsedContentLength >= 0 ? parsedContentLength : null),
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

export const findCachedMobileResource = async (
  client: AttachmentClient,
  target: MobileResourceTarget,
  deps?: {
    storage?: MobileAttachmentCacheStorage;
    now?: () => number;
    maxBytes?: number;
    metadataTimeoutMs?: number;
  },
): Promise<{
  kind: "hit";
  fileUri: string;
  contentType: string | null;
  storage: MobileAttachmentCacheStorage;
  desiredFileName: string;
} | {
  kind: "miss";
  prunedIndex: MobileAttachmentCacheEntry[];
  storage: MobileAttachmentCacheStorage;
  desiredFileName: string;
}> => {
  const storage = deps?.storage ?? await createExpoAttachmentCacheStorage();
  const now = deps?.now ?? (() => Date.now());
  const maxBytes = deps?.maxBytes ?? MOBILE_ATTACHMENT_CACHE_MAX_BYTES;
  const metadataTimeoutMs = deps?.metadataTimeoutMs ?? MOBILE_ATTACHMENT_METADATA_TIMEOUT_MS;

  await storage.ensureDirectory();
  const desiredFileName = `${target.resourceId}-${safeCacheFilename(target.filename)}`;
  const index = await storage.readIndex();
  const existingEntry = index.find((entry) => entry.resourceId === target.resourceId) ?? null;
  if (!existingEntry) {
    return { kind: "miss", prunedIndex: index, storage, desiredFileName };
  }

  const diskSize = await storage.getFileSize(existingEntry.fileName);
  const hasCompleteLocalFile = diskSize !== null
    && diskSize === existingEntry.byteSize
    && (diskSize > 0 || existingEntry.byteSize === 0);

  if (hasCompleteLocalFile) {
    const metadata = await fetchResourceMetadataWithTimeout(client, target.resourceId, metadataTimeoutMs);
    const metadataMatches = metadata === null
      || (
        metadata.byteSize === existingEntry.byteSize
        && (metadata.updatedAt ?? null) === (existingEntry.updatedAt ?? null)
      );

    if (metadataMatches) {
      let activeFileName = existingEntry.fileName;
      if (activeFileName !== desiredFileName) {
        await storage.renameFile(activeFileName, desiredFileName);
        activeFileName = desiredFileName;
      }
      const refreshed = index.map((entry) =>
        entry.resourceId === target.resourceId
          ? { ...entry, fileName: activeFileName, lastAccessedAt: now() }
          : entry
      );
      const trimmed = await evictCacheEntries(storage, refreshed, target.resourceId, maxBytes);
      await storage.writeIndex(trimmed);
      return {
        kind: "hit",
        fileUri: storage.getFileUri(activeFileName),
        contentType: existingEntry.contentType ?? null,
        storage,
        desiredFileName,
      };
    }
  }

  await storage.deleteFile(existingEntry.fileName).catch(() => undefined);
  return {
    kind: "miss",
    prunedIndex: index.filter((entry) => entry.resourceId !== target.resourceId),
    storage,
    desiredFileName,
  };
};

export const ensureCachedMobileResource = async (
  client: AttachmentClient,
  target: MobileResourceTarget,
  options: MobileResourceDownloadOptions,
  hooks?: MobileResourceTransferHooks,
  deps?: {
    storage?: MobileAttachmentCacheStorage;
    now?: () => number;
    maxBytes?: number;
    metadataTimeoutMs?: number;
  },
) => {
  const now = deps?.now ?? (() => Date.now());
  const maxBytes = deps?.maxBytes ?? MOBILE_ATTACHMENT_CACHE_MAX_BYTES;
  const metadataTimeoutMs = deps?.metadataTimeoutMs ?? MOBILE_ATTACHMENT_METADATA_TIMEOUT_MS;
  const existing = await findCachedMobileResource(client, target, deps);
  if (existing.kind === "hit") {
    return {
      fileUri: existing.fileUri,
      fromCache: true as const,
      ...(existing.contentType ? { contentType: existing.contentType } : {}),
    };
  }
  const { storage, desiredFileName, prunedIndex: index } = existing;

  const partFileName = `${desiredFileName}.${now()}-${Math.random().toString(36).slice(2, 8)}.part`;
  const request = buildMobileResourceDownloadRequest(target.resourceId, options);
  const metadataPromise = fetchResourceMetadataWithTimeout(client, target.resourceId, metadataTimeoutMs);

  let downloadResult: MobileAttachmentCacheDownloadResult | null = null;
  try {
    downloadResult = await storage.downloadToFile({
      url: request.url,
      headers: request.headers,
      fileName: partFileName,
      onProgress: hooks?.onProgress,
      onRegisterCancel: hooks?.onRegisterCancel,
    });
  } catch (error) {
    await storage.deleteFile(partFileName).catch(() => undefined);
    if (error instanceof MobileResourceCancelledError) {
      throw error;
    }
    throw new MobileResourceDownloadError("下载失败，请重试");
  }

  if (!downloadResult) {
    await storage.deleteFile(partFileName).catch(() => undefined);
    throw new MobileResourceCancelledError("已取消下载");
  }

  if (downloadResult.status < 200 || downloadResult.status >= 300) {
    await storage.deleteFile(partFileName).catch(() => undefined);
    throw new MobileResourceDownloadError("下载失败，请重试");
  }

  const diskPartSize = await storage.getFileSize(partFileName);
  const expectedSize = downloadResult.byteSize;
  if (
    diskPartSize === null
    || (expectedSize !== null && diskPartSize !== expectedSize)
  ) {
    await storage.deleteFile(partFileName).catch(() => undefined);
    throw new MobileResourceDownloadError("下载失败，请重试");
  }

  const metadata = await Promise.race([
    metadataPromise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
  ]);
  if (metadata && diskPartSize !== metadata.byteSize) {
    await storage.deleteFile(partFileName).catch(() => undefined);
    throw new MobileResourceDownloadError("下载失败，请重试");
  }

  try {
    await storage.renameFile(partFileName, desiredFileName);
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
    const nextEntries = [
      ...index.filter((entry) => entry.resourceId !== target.resourceId),
      nextEntry,
    ];
    const trimmed = await evictCacheEntries(storage, nextEntries, target.resourceId, maxBytes);
    await storage.writeIndex(trimmed);
    return {
      fileUri: storage.getFileUri(desiredFileName),
      fromCache: false as const,
      ...(resolvedContentType ? { contentType: resolvedContentType } : {}),
    };
  } catch (error) {
    await storage.deleteFile(partFileName).catch(() => undefined);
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
  const storage = deps?.storage ?? await createExpoAttachmentCacheStorage();
  const files = await storage.listFiles();
  for (const file of files) {
    await storage.deleteFile(file.name).catch(() => undefined);
  }
  await storage.writeIndex([]).catch(() => undefined);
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
 * (`Pictures/EdgeEver/` for images, `Movies/EdgeEver/` for videos, `Download/EdgeEver/` for
 * other files), falling back to SAF / system share sheet when unavailable or on other platforms.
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
