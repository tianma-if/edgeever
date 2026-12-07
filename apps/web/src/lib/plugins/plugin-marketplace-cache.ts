import type { QueryClient } from "@tanstack/react-query";
import type { MarketplaceRevocation } from "@edgeever/plugin-api";
import {
  communityRegistryInstanceKey,
  loadDisplayPluginMarketplace,
  type DisplayPluginMarketplace,
} from "@/lib/plugins/community-registry";
import {
  loadPluginMarketplaceStats,
  readCachedPluginMarketplaceStats,
  type PluginStatsEntry,
} from "@/lib/plugins/plugin-stats";

export const PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS = 30 * 60_000;
export const PLUGIN_MARKETPLACE_RETRY_INTERVAL_MS = 5 * 60_000;
export const PLUGIN_MARKETPLACE_INITIAL_REFRESH_DELAY_MS = 1_500;

const PLUGIN_MARKETPLACE_QUERY_PREFIX = ["plugin-marketplace", "v2"] as const;
const PLUGIN_MARKETPLACE_STATS_QUERY_PREFIX = ["plugin-marketplace-stats", "v1"] as const;

export const pluginMarketplaceQueryKey = (instanceKey = communityRegistryInstanceKey()) =>
  [...PLUGIN_MARKETPLACE_QUERY_PREFIX, instanceKey] as const;

export const pluginMarketplaceStatsQueryKey = (instanceKey = communityRegistryInstanceKey()) =>
  [...PLUGIN_MARKETPLACE_STATS_QUERY_PREFIX, instanceKey] as const;

const ensurePersistentMarketplaceQueryDefaults = (
  queryClient: QueryClient,
  staleTime: number,
) => {
  queryClient.setQueryDefaults(PLUGIN_MARKETPLACE_QUERY_PREFIX, {
    staleTime,
    gcTime: Number.POSITIVE_INFINITY,
  });
  queryClient.setQueryDefaults(PLUGIN_MARKETPLACE_STATS_QUERY_PREFIX, {
    staleTime,
    gcTime: Number.POSITIVE_INFINITY,
  });
};

export interface PluginRevocationEnforcer {
  enforceRevocations(revocations: readonly MarketplaceRevocation[]): Promise<unknown>;
}

interface InstanceRefreshState {
  lastRefreshedAt: number | null;
  lastOutcome: "ok" | "retained" | null;
  inFlight: Promise<DisplayPluginMarketplace> | null;
  inFlightForce: boolean;
  warming: Promise<DisplayPluginMarketplace> | null;
}

export interface PluginMarketplaceCacheController {
  isRefreshDue(instanceKey?: string, currentTime?: number): boolean;
  warmLocalCache(
    queryClient: QueryClient,
    options?: {
      instanceKey?: string;
      host?: PluginRevocationEnforcer;
    },
  ): Promise<DisplayPluginMarketplace>;
  refresh(
    queryClient: QueryClient,
    options?: {
      force?: boolean;
      refreshOfficial?: boolean;
      instanceKey?: string;
      host?: PluginRevocationEnforcer;
    },
  ): Promise<DisplayPluginMarketplace>;
}

export const createPluginMarketplaceCacheController = ({
  loadDisplayMarketplace = loadDisplayPluginMarketplace,
  loadStats = (instanceKey: string) => loadPluginMarketplaceStats(undefined, { instanceKey }),
  readCachedStats = (instanceKey: string) => readCachedPluginMarketplaceStats(instanceKey),
  now = Date.now,
  refreshIntervalMs = PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS,
  retryIntervalMs = PLUGIN_MARKETPLACE_RETRY_INTERVAL_MS,
}: {
  loadDisplayMarketplace?: (options: {
    refreshCommunity?: boolean;
    refreshOfficial?: boolean;
    instanceKey?: string;
  }) => Promise<DisplayPluginMarketplace>;
  loadStats?: (instanceKey: string) => Promise<Record<string, PluginStatsEntry>>;
  readCachedStats?: (instanceKey: string) => Record<string, PluginStatsEntry> | undefined;
  now?: () => number;
  refreshIntervalMs?: number;
  retryIntervalMs?: number;
} = {}): PluginMarketplaceCacheController => {
  const states = new Map<string, InstanceRefreshState>();

  const getState = (instanceKey: string): InstanceRefreshState => {
    let state = states.get(instanceKey);
    if (!state) {
      state = {
        lastRefreshedAt: null,
        lastOutcome: null,
        inFlight: null,
        inFlightForce: false,
        warming: null,
      };
      states.set(instanceKey, state);
    }
    return state;
  };

  const isRefreshDue = (instanceKey = communityRegistryInstanceKey(), currentTime = now()) => {
    const state = states.get(instanceKey);
    if (!state || state.lastRefreshedAt === null) return true;
    const interval = state.lastOutcome === "retained" ? retryIntervalMs : refreshIntervalMs;
    return currentTime - state.lastRefreshedAt >= interval;
  };

  const warmLocalCache: PluginMarketplaceCacheController["warmLocalCache"] = async (
    queryClient,
    options,
  ) => {
    ensurePersistentMarketplaceQueryDefaults(queryClient, refreshIntervalMs);
    const instanceKey = options?.instanceKey ?? communityRegistryInstanceKey();
    const marketplaceKey = pluginMarketplaceQueryKey(instanceKey);
    const statsKey = pluginMarketplaceStatsQueryKey(instanceKey);
    const cachedStats = readCachedStats(instanceKey);
    if (cachedStats !== undefined) {
      queryClient.setQueryData<Record<string, PluginStatsEntry>>(statsKey, (current) => current ?? cachedStats);
    }
    const existing = queryClient.getQueryData<DisplayPluginMarketplace>(marketplaceKey);
    if (existing) return existing;

    const state = getState(instanceKey);
    if (state.warming) return state.warming;

    const task = (async () => {
      const local = await loadDisplayMarketplace({
        refreshCommunity: false,
        instanceKey,
      });
      if (local.revocations.length > 0 && options?.host) {
        void options.host.enforceRevocations(local.revocations).catch(() => undefined);
      }
      queryClient.setQueryData<DisplayPluginMarketplace>(marketplaceKey, (current) => current ?? local);
      return queryClient.getQueryData<DisplayPluginMarketplace>(marketplaceKey) ?? local;
    })().finally(() => {
      if (state.warming === task) state.warming = null;
    });

    state.warming = task;
    return task;
  };

  const refresh: PluginMarketplaceCacheController["refresh"] = async (
    queryClient,
    options,
  ) => {
    ensurePersistentMarketplaceQueryDefaults(queryClient, refreshIntervalMs);
    const instanceKey = options?.instanceKey ?? communityRegistryInstanceKey();
    const force = Boolean(options?.force);
    const refreshOfficial = Boolean(options?.refreshOfficial);
    const marketplaceKey = pluginMarketplaceQueryKey(instanceKey);
    const statsKey = pluginMarketplaceStatsQueryKey(instanceKey);
    const state = getState(instanceKey);

    if (!force) {
      if (state.inFlight) return state.inFlight;
      if (!isRefreshDue(instanceKey)) {
        const existing = queryClient.getQueryData<DisplayPluginMarketplace>(marketplaceKey);
        if (existing) return existing;
      }
    } else if (state.inFlight && state.inFlightForce) {
      return state.inFlight;
    }

    const task = (async () => {
      const [next, nextStats] = await Promise.all([
        loadDisplayMarketplace({
          refreshCommunity: true,
          refreshOfficial,
          instanceKey,
        }),
        loadStats(instanceKey).catch(() => readCachedStats(instanceKey) ?? {}),
      ]);
      if (next.revocations.length > 0 && options?.host) {
        await options.host.enforceRevocations(next.revocations).catch(() => undefined);
      }
      queryClient.setQueryData<DisplayPluginMarketplace>(marketplaceKey, next);
      queryClient.setQueryData<Record<string, PluginStatsEntry>>(statsKey, (current) => (
        Object.keys(nextStats).length > 0 || next.community !== "retained"
          ? nextStats
          : (current ?? nextStats)
      ));
      state.lastRefreshedAt = now();
      state.lastOutcome = next.community === "retained" ? "retained" : "ok";
      return next;
    })().finally(() => {
      if (state.inFlight === task) {
        state.inFlight = null;
        state.inFlightForce = false;
      }
    });

    state.inFlight = task;
    state.inFlightForce = force;
    return task;
  };

  return {
    isRefreshDue,
    warmLocalCache,
    refresh,
  };
};

export const pluginMarketplaceCacheController = createPluginMarketplaceCacheController();
