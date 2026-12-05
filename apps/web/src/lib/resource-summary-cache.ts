import type { ResourceListItem, ResourceStorageSummary } from "@edgeever/shared";

export const RESOURCES_REFRESHED_EVENT = "edgeever:resources-refreshed";

export type ResourceListResult = {
  resources: ResourceListItem[];
  summary: ResourceStorageSummary;
};

export const EMPTY_RESOURCE_SUMMARY: ResourceStorageSummary = {
  totalCount: 0,
  totalBytes: 0,
  imageCount: 0,
  attachmentCount: 0,
};

const RESOURCE_SUMMARY_STORAGE_PREFIX = "edgeever.resourceSummary:";

type SummaryStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const resolveStorage = (storage?: SummaryStorage | null): SummaryStorage | null => {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
};

export const formatResourceSummaryScope = (baseUrl: string, userId?: string | null) =>
  `${baseUrl.trim().toLowerCase()}|${userId ?? "anonymous"}`;

export const summarizeResources = (
  resources: ReadonlyArray<Pick<ResourceListItem, "byteSize" | "kind">>,
): ResourceStorageSummary => {
  let totalBytes = 0;
  let imageCount = 0;
  let attachmentCount = 0;
  for (const resource of resources) {
    totalBytes += resource.byteSize;
    if (resource.kind === "image") imageCount += 1;
    else if (resource.kind === "attachment") attachmentCount += 1;
  }
  return {
    totalCount: resources.length,
    totalBytes,
    imageCount,
    attachmentCount,
  };
};

export const combineResourceSummaries = (
  base: ResourceStorageSummary,
  extra: ResourceStorageSummary,
): ResourceStorageSummary => ({
  totalCount: base.totalCount + extra.totalCount,
  totalBytes: base.totalBytes + extra.totalBytes,
  imageCount: base.imageCount + extra.imageCount,
  attachmentCount: base.attachmentCount + extra.attachmentCount,
});

const isValidResourceSummary = (value: unknown): value is ResourceStorageSummary => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ResourceStorageSummary>;
  return Number.isFinite(candidate.totalCount)
    && Number.isFinite(candidate.totalBytes)
    && Number.isFinite(candidate.imageCount)
    && Number.isFinite(candidate.attachmentCount);
};

export const readCachedResourceSummary = (
  scope: string,
  storage?: SummaryStorage | null,
): ResourceStorageSummary | null => {
  const target = resolveStorage(storage);
  if (!target) return null;
  try {
    const raw = target.getItem(`${RESOURCE_SUMMARY_STORAGE_PREFIX}${scope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isValidResourceSummary(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export const writeCachedResourceSummary = (
  scope: string,
  summary: ResourceStorageSummary,
  storage?: SummaryStorage | null,
): void => {
  const target = resolveStorage(storage);
  if (!target || !isValidResourceSummary(summary)) return;
  try {
    target.setItem(`${RESOURCE_SUMMARY_STORAGE_PREFIX}${scope}`, JSON.stringify(summary));
  } catch {
    // Ignore storage quota or serialization errors; live refreshes still update the UI.
  }
};

export const emitResourcesRefreshed = (result: ResourceListResult): void => {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") {
    return;
  }
  window.dispatchEvent(new CustomEvent(RESOURCES_REFRESHED_EVENT, { detail: result }));
};
