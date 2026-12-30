import type { TableAttachment } from "@edgeever/shared";
import type { EdgeEverRepository } from "@/lib/repository";

export type ResolvedAttachmentTimestamp = {
  kind: "original" | "uploaded";
  iso: string;
};

export type ResourceTimestampEntry = {
  sourceModifiedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

const timestampCache = new Map<string, ResourceTimestampEntry>();

export const resolveAttachmentTimestamp = (
  item: TableAttachment,
  cache: ReadonlyMap<string, ResourceTimestampEntry> = timestampCache,
): ResolvedAttachmentTimestamp | null => {
  if (item.sourceModifiedAt) {
    return { kind: "original", iso: item.sourceModifiedAt };
  }
  const meta = cache.get(item.resourceId);
  if (!meta) return null;
  if (meta.sourceModifiedAt) {
    return { kind: "original", iso: meta.sourceModifiedAt };
  }
  const fallback = meta.createdAt ?? meta.updatedAt;
  return fallback ? { kind: "uploaded", iso: fallback } : null;
};

export const formatAttachmentTimestamp = (iso: string, locale: string): string => {
  const epochMs = Date.parse(iso);
  if (!Number.isFinite(epochMs)) return "";
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(epochMs));
  } catch {
    return new Date(epochMs).toISOString();
  }
};

export const loadMissingAttachmentTimestamps = async (
  items: readonly TableAttachment[],
  repository: Pick<EdgeEverRepository, "getResourceMetadata">,
  cache: Map<string, ResourceTimestampEntry> = timestampCache,
): Promise<boolean> => {
  const reader = repository.getResourceMetadata;
  if (!reader) return false;
  const missing = items.filter((item) => !item.sourceModifiedAt && !cache.has(item.resourceId));
  if (missing.length === 0) return false;
  let updated = false;
  await Promise.all(missing.map(async (item) => {
    try {
      const meta = await reader(item.resourceId);
      cache.set(item.resourceId, {
        sourceModifiedAt: meta.sourceModifiedAt ?? null,
        createdAt: meta.createdAt ?? null,
        updatedAt: meta.updatedAt ?? null,
      });
      updated = true;
    } catch {
      // Ignore transient metadata failures; fallback renders cleanly without timestamp.
    }
  }));
  return updated;
};
