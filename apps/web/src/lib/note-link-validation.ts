import { ApiRequestError } from "@edgeever/client";
import type { MemoDetail, MemoSummary } from "@edgeever/shared";
import type { EdgeEverRepository } from "@/lib/repository";

export type NoteLinkInvalidReason = "deleted" | "not_found" | "forbidden";

export type NoteLinkTargetSummary = {
  id: string;
  notebookId: string;
  title: string | null;
  excerpt: string;
  diagramKind?: MemoSummary["diagramKind"];
  structuredTable?: boolean;
  infographic?: boolean;
  poster?: boolean;
  whiteboard?: boolean;
  html?: boolean;
  videoNote?: boolean;
  updatedAt: string;
};

export type NoteLinkResolution =
  | { status: "valid"; memo: NoteLinkTargetSummary }
  | { status: "invalid"; reason: NoteLinkInvalidReason }
  | { status: "offline" };

export type ResolveMemoLinksOptions = {
  /** Bypass local/session cache to perform an authoritative freshness check (e.g. before inserting). */
  fresh?: boolean;
};

const REMOTE_CACHE_TTL_MS = 60_000;
const DEFAULT_CONCURRENCY = 3;

type CacheEntry = {
  resolution: Exclude<NoteLinkResolution, { status: "offline" }>;
  cachedAt: number;
};

const remoteResolutionCache = new Map<string, CacheEntry>();

const cacheKey = (scope: string, memoId: string) => `${scope}\0${memoId}`;

export const toNoteLinkTargetSummary = (memo: Pick<
  MemoSummary | MemoDetail,
  | "id"
  | "notebookId"
  | "title"
  | "excerpt"
  | "diagramKind"
  | "structuredTable"
  | "infographic"
  | "poster"
  | "whiteboard"
  | "html"
  | "videoNote"
  | "updatedAt"
>): NoteLinkTargetSummary => ({
  id: memo.id,
  notebookId: memo.notebookId,
  title: memo.title,
  excerpt: memo.excerpt,
  ...(memo.diagramKind !== undefined ? { diagramKind: memo.diagramKind } : {}),
  ...(memo.structuredTable !== undefined ? { structuredTable: memo.structuredTable } : {}),
  ...(memo.infographic !== undefined ? { infographic: memo.infographic } : {}),
  ...(memo.poster !== undefined ? { poster: memo.poster } : {}),
  ...(memo.whiteboard !== undefined ? { whiteboard: memo.whiteboard } : {}),
  ...(memo.html !== undefined ? { html: memo.html } : {}),
  ...(memo.videoNote !== undefined ? { videoNote: memo.videoNote } : {}),
  updatedAt: memo.updatedAt,
});

export const resolutionFromMemo = (
  memo: (MemoSummary | MemoDetail) & { isDeleted: boolean },
): NoteLinkResolution => (
  memo.isDeleted
    ? { status: "invalid", reason: "deleted" }
    : { status: "valid", memo: toNoteLinkTargetSummary(memo) }
);

export const classifyNoteLinkLookupError = (
  error: unknown,
): { status: "invalid"; reason: NoteLinkInvalidReason } | { status: "offline" } => {
  if (error instanceof ApiRequestError) {
    if (error.status === 404 || error.status === 410 || error.code === "not_found" || error.code === "memo_not_found") {
      return { status: "invalid", reason: "not_found" };
    }
    if (error.status === 403 || error.code === "forbidden") {
      return { status: "invalid", reason: "forbidden" };
    }
    return { status: "offline" };
  }

  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (/\b(?:memo_not_found|not_found)\b/i.test(message) || /memo not found/i.test(message)) {
    return { status: "invalid", reason: "not_found" };
  }
  if (/\bforbidden\b/i.test(message)) {
    return { status: "invalid", reason: "forbidden" };
  }
  return { status: "offline" };
};

export const getCachedNoteLinkResolution = (
  scope: string,
  memoId: string,
  now = Date.now(),
): Exclude<NoteLinkResolution, { status: "offline" }> | null => {
  const key = cacheKey(scope, memoId);
  const entry = remoteResolutionCache.get(key);
  if (!entry) return null;
  if (now - entry.cachedAt > REMOTE_CACHE_TTL_MS) {
    remoteResolutionCache.delete(key);
    return null;
  }
  return entry.resolution;
};

export const setCachedNoteLinkResolution = (
  scope: string,
  memoId: string,
  resolution: NoteLinkResolution,
  now = Date.now(),
) => {
  const key = cacheKey(scope, memoId);
  if (resolution.status === "offline") {
    remoteResolutionCache.delete(key);
    return;
  }
  remoteResolutionCache.set(key, { resolution, cachedAt: now });
};

export const clearNoteLinkValidationCache = (scope?: string, memoId?: string) => {
  if (!scope) {
    remoteResolutionCache.clear();
    return;
  }
  if (memoId) {
    remoteResolutionCache.delete(cacheKey(scope, memoId));
    return;
  }
  const prefix = `${scope}\0`;
  for (const key of remoteResolutionCache.keys()) {
    if (key.startsWith(prefix)) remoteResolutionCache.delete(key);
  }
};

export const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> => {
  if (items.length === 0) return [];
  const results = Array.from({ length: items.length }) as R[];
  let cursor = 0;
  const runWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]!);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, limit), items.length) }, () => runWorker()),
  );
  return results;
};

export const resolveMemoLinksWithRepository = async (
  repository: Pick<EdgeEverRepository, "getMemo" | "resolveMemoLinks">,
  memoIds: readonly string[],
  options?: ResolveMemoLinksOptions,
): Promise<Record<string, NoteLinkResolution>> => {
  const uniqueIds = [...new Set(memoIds.filter((id) => typeof id === "string" && id.length > 0))];
  if (uniqueIds.length === 0) return {};

  if (repository.resolveMemoLinks) {
    return repository.resolveMemoLinks(uniqueIds, options);
  }

  const resolved: Record<string, NoteLinkResolution> = {};
  await mapWithConcurrency(uniqueIds, DEFAULT_CONCURRENCY, async (memoId) => {
    try {
      const { memo } = await repository.getMemo(memoId, true);
      resolved[memoId] = resolutionFromMemo(memo);
    } catch (error) {
      resolved[memoId] = classifyNoteLinkLookupError(error);
    }
  });
  return resolved;
};
