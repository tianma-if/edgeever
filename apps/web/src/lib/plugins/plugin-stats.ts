import { api } from "@/lib/api";
import { communityRegistryInstanceKey } from "@/lib/plugins/community-registry";

export interface PluginStatsEntry {
  downloads?: number;
  updatedAt?: string;
}

export interface PluginMarketplaceStats {
  statsVersion: "1";
  updatedAt: string;
  plugins: Record<string, PluginStatsEntry>;
}

export interface PluginStatsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PLUGIN_STATS_CACHE_PREFIX = "edgeever:plugin-marketplace-stats:v1:";

const defaultStatsStorage = (): PluginStatsStorage | null => {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
};

const statsStorageKey = (instanceKey: string) => `${PLUGIN_STATS_CACHE_PREFIX}${instanceKey}`;

export const readCachedPluginMarketplaceStats = (
  instanceKey = communityRegistryInstanceKey(),
  storage: PluginStatsStorage | null = defaultStatsStorage(),
): Record<string, PluginStatsEntry> | undefined => {
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(statsStorageKey(instanceKey));
    if (!raw) return undefined;
    const parsed = parsePluginMarketplaceStats(JSON.parse(raw) as unknown);
    return parsed?.plugins;
  } catch {
    return undefined;
  }
};

export const writeCachedPluginMarketplaceStats = (
  stats: PluginMarketplaceStats,
  instanceKey = communityRegistryInstanceKey(),
  storage: PluginStatsStorage | null = defaultStatsStorage(),
): void => {
  if (!storage) return;
  try {
    storage.setItem(statsStorageKey(instanceKey), JSON.stringify(stats));
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
};

export const clearCachedPluginMarketplaceStats = (
  instanceKey = communityRegistryInstanceKey(),
  storage: PluginStatsStorage | null = defaultStatsStorage(),
): void => {
  if (!storage) return;
  try {
    storage.removeItem(statsStorageKey(instanceKey));
  } catch {
    // Ignore storage failures.
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const parsePluginMarketplaceStats = (value: unknown): PluginMarketplaceStats | null => {
  if (!isRecord(value) || value.statsVersion !== "1") return null;
  if (typeof value.updatedAt !== "string" || Number.isNaN(Date.parse(value.updatedAt))) return null;
  if (!isRecord(value.plugins)) return null;

  const plugins: Record<string, PluginStatsEntry> = {};
  for (const [id, raw] of Object.entries(value.plugins)) {
    if (!id.trim() || !isRecord(raw)) continue;
    const downloads = typeof raw.downloads === "number" && Number.isFinite(raw.downloads) && raw.downloads >= 0
      ? Math.floor(raw.downloads)
      : undefined;
    const updatedAt = typeof raw.updatedAt === "string" && !Number.isNaN(Date.parse(raw.updatedAt))
      ? new Date(Date.parse(raw.updatedAt)).toISOString()
      : undefined;
    if (downloads === undefined && updatedAt === undefined) continue;
    plugins[id] = {
      ...(downloads !== undefined ? { downloads } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
    };
  }

  return {
    statsVersion: "1",
    updatedAt: value.updatedAt,
    plugins,
  };
};

export const loadPluginMarketplaceStats = async (
  fetchStats: () => Promise<unknown> = () => api.getCommunityPluginStats(),
  options?: {
    instanceKey?: string;
    storage?: PluginStatsStorage | null;
  },
): Promise<Record<string, PluginStatsEntry>> => {
  const instanceKey = options?.instanceKey ?? communityRegistryInstanceKey();
  const storage = options?.storage === undefined ? defaultStatsStorage() : options.storage;
  try {
    const raw = await fetchStats();
    if (raw === null) {
      clearCachedPluginMarketplaceStats(instanceKey, storage);
      return {};
    }
    const parsed = parsePluginMarketplaceStats(raw);
    if (!parsed) return readCachedPluginMarketplaceStats(instanceKey, storage) ?? {};
    writeCachedPluginMarketplaceStats(parsed, instanceKey, storage);
    return parsed.plugins;
  } catch {
    return readCachedPluginMarketplaceStats(instanceKey, storage) ?? {};
  }
};

export const formatPluginDownloads = (
  downloads: number | undefined,
  locale?: string,
): { compact: string; exact: string } | null => {
  if (typeof downloads !== "number" || !Number.isFinite(downloads)) return null;
  const count = Math.floor(downloads);
  if (count <= 0) return null;
  try {
    const exact = new Intl.NumberFormat(locale).format(count);
    const compact = count < 1000
      ? exact
      : new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(count);
    return { compact, exact };
  } catch {
    return { compact: String(count), exact: String(count) };
  }
};

export type PluginRelativeUpdatedAt =
  | { kind: "justNow"; exact: string }
  | { kind: "relative"; text: string; exact: string };

export const formatPluginUpdatedAt = (
  isoDate: string | undefined,
  locale?: string,
  nowMs = Date.now(),
): PluginRelativeUpdatedAt | null => {
  if (typeof isoDate !== "string" || !isoDate.trim()) return null;
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) return null;

  const date = new Date(timestamp);
  let exact: string;
  try {
    exact = date.toLocaleString(locale);
  } catch {
    exact = date.toISOString();
  }

  const diffSeconds = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (diffSeconds < 60) {
    return { kind: "justNow", exact };
  }

  let value: number;
  let unit: Intl.RelativeTimeFormatUnit;
  if (diffSeconds < 3600) {
    value = Math.floor(diffSeconds / 60);
    unit = "minute";
  } else if (diffSeconds < 86_400) {
    value = Math.floor(diffSeconds / 3600);
    unit = "hour";
  } else if (diffSeconds < 30 * 86_400) {
    value = Math.floor(diffSeconds / 86_400);
    unit = "day";
  } else if (diffSeconds < 365 * 86_400) {
    value = Math.min(11, Math.max(1, Math.floor(diffSeconds / (30 * 86_400))));
    unit = "month";
  } else {
    value = Math.max(1, Math.floor(diffSeconds / (365 * 86_400)));
    unit = "year";
  }

  try {
    const text = new Intl.RelativeTimeFormat(locale, { numeric: "always" }).format(-value, unit);
    return { kind: "relative", text, exact };
  } catch {
    return { kind: "relative", text: exact, exact };
  }
};
