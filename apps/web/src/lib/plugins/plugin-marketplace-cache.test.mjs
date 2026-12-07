import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import {
  createPluginMarketplaceCacheController,
  PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS,
  PLUGIN_MARKETPLACE_RETRY_INTERVAL_MS,
  pluginMarketplaceQueryKey,
  pluginMarketplaceStatsQueryKey,
} from "./plugin-marketplace-cache.ts";

const makeMarketplace = (community, entries, revocations = []) => ({
  registryVersion: "1",
  updatedAt: "2026-12-04T00:00:00.000Z",
  entries,
  resolutionErrors: {},
  revocations,
  community,
});

describe("plugin marketplace cache controller", () => {
  test("warms local marketplace and stats caches with persistent gcTime and enforces revocations", async () => {
    const queryClient = new QueryClient();
    const instanceKey = "https://official.example";
    const enforced = [];
    const localMarketplace = makeMarketplace(
      "cached",
      [{ id: "org.edgeever.tasks" }, { id: "com.example.graph" }],
      [{ id: "com.example.bad", reason: "revoked", revokedAt: "2026-12-01T00:00:00.000Z" }],
    );
    const calls = [];
    const controller = createPluginMarketplaceCacheController({
      loadDisplayMarketplace: async (options) => {
        calls.push(options);
        return localMarketplace;
      },
      readCachedStats: () => ({ "com.example.graph": { downloads: 8 } }),
      loadStats: async () => {
        throw new Error("should not fetch remote stats during local warmup");
      },
    });

    const warmed = await controller.warmLocalCache(queryClient, {
      instanceKey,
      host: { enforceRevocations: async (list) => { enforced.push(...list); } },
    });

    expect(warmed).toEqual(localMarketplace);
    expect(calls).toEqual([{ refreshCommunity: false, instanceKey }]);
    expect(queryClient.getQueryData(pluginMarketplaceQueryKey(instanceKey))).toEqual(localMarketplace);
    expect(queryClient.getQueryData(pluginMarketplaceStatsQueryKey(instanceKey))).toEqual({ "com.example.graph": { downloads: 8 } });
    expect(queryClient.getQueryDefaults(pluginMarketplaceQueryKey(instanceKey)).gcTime).toBe(Number.POSITIVE_INFINITY);
    expect(enforced.map((item) => item.id)).toEqual(["com.example.bad"]);
  });

  test("throttles automatic refreshes to the periodic interval and bypasses throttle on force refresh", async () => {
    const queryClient = new QueryClient();
    const instanceKey = "https://official.example";
    let nowMs = 1_000_000;
    let refreshCount = 0;
    const seenOptions = [];
    const controller = createPluginMarketplaceCacheController({
      now: () => nowMs,
      loadDisplayMarketplace: async (options) => {
        refreshCount += 1;
        seenOptions.push(options);
        return makeMarketplace("refreshed", [{ id: `plugin-${refreshCount}` }]);
      },
      loadStats: async () => ({ [`plugin-${refreshCount}`]: { downloads: refreshCount * 10 } }),
      readCachedStats: () => undefined,
    });

    const first = await controller.refresh(queryClient, { instanceKey });
    expect(refreshCount).toBe(1);
    expect(first.entries[0].id).toBe("plugin-1");

    // Re-entering before the 30-minute interval reuses cached data without hitting network.
    nowMs += PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS - 1_000;
    const throttled = await controller.refresh(queryClient, { instanceKey });
    expect(refreshCount).toBe(1);
    expect(throttled.entries[0].id).toBe("plugin-1");

    // Once the periodic interval elapses, automatic refresh runs again.
    nowMs += 1_000;
    const periodic = await controller.refresh(queryClient, { instanceKey });
    expect(refreshCount).toBe(2);
    expect(periodic.entries[0].id).toBe("plugin-2");

    // Manual refresh forces an immediate update including official entries.
    const forced = await controller.refresh(queryClient, {
      force: true,
      refreshOfficial: true,
      instanceKey,
    });
    expect(refreshCount).toBe(3);
    expect(forced.entries[0].id).toBe("plugin-3");
    expect(seenOptions.at(-1)).toEqual({
      refreshCommunity: true,
      refreshOfficial: true,
      instanceKey,
    });
  });

  test("uses a shorter retry interval after retained failures and deduplicates concurrent refreshes", async () => {
    const queryClient = new QueryClient();
    const instanceKey = "https://official.example";
    let nowMs = 10_000;
    let calls = 0;
    let release;
    const controller = createPluginMarketplaceCacheController({
      now: () => nowMs,
      loadDisplayMarketplace: async () => {
        calls += 1;
        if (calls === 1) {
          await new Promise((resolve) => { release = resolve; });
          return makeMarketplace("retained", [{ id: "cached-plugin" }]);
        }
        return makeMarketplace("refreshed", [{ id: "fresh-plugin" }]);
      },
      loadStats: async () => ({}),
      readCachedStats: () => undefined,
    });

    const p1 = controller.refresh(queryClient, { instanceKey });
    const p2 = controller.refresh(queryClient, { instanceKey });
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(calls).toBe(1);
    expect(r1).toBe(r2);

    nowMs += PLUGIN_MARKETPLACE_RETRY_INTERVAL_MS - 1;
    expect(controller.isRefreshDue(instanceKey, nowMs)).toBe(false);

    nowMs += 1;
    expect(controller.isRefreshDue(instanceKey, nowMs)).toBe(true);
    const recovered = await controller.refresh(queryClient, { instanceKey });
    expect(calls).toBe(2);
    expect(recovered.entries[0].id).toBe("fresh-plugin");
  });
});
