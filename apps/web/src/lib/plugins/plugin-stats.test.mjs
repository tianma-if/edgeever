import { describe, expect, test } from "bun:test";
import {
  clearCachedPluginMarketplaceStats,
  formatPluginDownloads,
  formatPluginUpdatedAt,
  loadPluginMarketplaceStats,
  parsePluginMarketplaceStats,
  readCachedPluginMarketplaceStats,
} from "./plugin-stats.ts";

describe("plugin marketplace stats", () => {
  test("parses valid stats documents and ignores malformed plugin entries", () => {
    const parsed = parsePluginMarketplaceStats({
      statsVersion: "1",
      updatedAt: "2026-12-02T10:00:00.000Z",
      plugins: {
        "org.edgeever.tasks": { downloads: 4321.8, updatedAt: "2026-11-20T08:00:00Z" },
        "com.example.zero": { downloads: 0, updatedAt: "2026-11-10T00:00:00Z" },
        "com.example.bad": { downloads: -5, updatedAt: "not-a-date" },
        "com.example.only-time": { updatedAt: "2026-10-01T00:00:00Z" },
      },
    });

    expect(parsed).toEqual({
      statsVersion: "1",
      updatedAt: "2026-12-02T10:00:00.000Z",
      plugins: {
        "org.edgeever.tasks": { downloads: 4321, updatedAt: "2026-11-20T08:00:00.000Z" },
        "com.example.zero": { downloads: 0, updatedAt: "2026-11-10T00:00:00.000Z" },
        "com.example.only-time": { updatedAt: "2026-10-01T00:00:00.000Z" },
      },
    });
    expect(parsePluginMarketplaceStats({ statsVersion: "2", updatedAt: "2026-12-02T10:00:00Z", plugins: {} })).toBeNull();
    expect(parsePluginMarketplaceStats(null)).toBeNull();
  });

  test("degrades gracefully when loading stats fails or returns null", async () => {
    expect(await loadPluginMarketplaceStats(async () => null)).toEqual({});
    expect(await loadPluginMarketplaceStats(async () => {
      throw new Error("network down");
    })).toEqual({});
    expect(await loadPluginMarketplaceStats(async () => ({
      statsVersion: "1",
      updatedAt: "2026-12-02T10:00:00.000Z",
      plugins: { "org.edgeever.tasks": { downloads: 12 } },
    }))).toEqual({ "org.edgeever.tasks": { downloads: 12 } });

    const previousWindow = globalThis.window;
    globalThis.window = {};
    try {
      expect(await loadPluginMarketplaceStats(async () => null, { storage: null })).toEqual({});
    } finally {
      if (previousWindow === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = previousWindow;
      }
    }
  });

  test("caches valid stats per instance, retains cache on network failure, and clears on null", async () => {
    const store = new Map();
    const storage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => { store.set(key, value); },
      removeItem: (key) => { store.delete(key); },
    };
    const instanceKey = "https://official.example";

    expect(readCachedPluginMarketplaceStats(instanceKey, storage)).toBeUndefined();

    const loaded = await loadPluginMarketplaceStats(
      async () => ({
        statsVersion: "1",
        updatedAt: "2026-12-02T10:00:00.000Z",
        plugins: { "org.edgeever.tasks": { downloads: 42 } },
      }),
      { instanceKey, storage },
    );
    expect(loaded).toEqual({ "org.edgeever.tasks": { downloads: 42 } });
    expect(readCachedPluginMarketplaceStats(instanceKey, storage)).toEqual({ "org.edgeever.tasks": { downloads: 42 } });

    const retained = await loadPluginMarketplaceStats(
      async () => { throw new Error("offline"); },
      { instanceKey, storage },
    );
    expect(retained).toEqual({ "org.edgeever.tasks": { downloads: 42 } });

    const disabled = await loadPluginMarketplaceStats(async () => null, { instanceKey, storage });
    expect(disabled).toEqual({});
    expect(readCachedPluginMarketplaceStats(instanceKey, storage)).toBeUndefined();

    clearCachedPluginMarketplaceStats(instanceKey, storage);
  });

  test("hides zero or invalid download counts and formats positive counts", () => {
    expect(formatPluginDownloads(undefined, "en-US")).toBeNull();
    expect(formatPluginDownloads(0, "en-US")).toBeNull();
    expect(formatPluginDownloads(-3, "en-US")).toBeNull();
    expect(formatPluginDownloads(8, "en-US")).toEqual({ compact: "8", exact: "8" });
    expect(formatPluginDownloads(1250, "en-US")).toEqual({ compact: "1.3K", exact: "1,250" });
    expect(formatPluginDownloads(2_300_000, "en-US")).toEqual({ compact: "2.3M", exact: "2,300,000" });
  });

  test("formats relative update timestamps across buckets", () => {
    const now = Date.parse("2026-12-02T12:00:00.000Z");
    expect(formatPluginUpdatedAt(undefined, "en-US", now)).toBeNull();
    expect(formatPluginUpdatedAt("invalid", "en-US", now)).toBeNull();
    expect(formatPluginUpdatedAt("2026-12-02T11:59:30.000Z", "en-US", now)?.kind).toBe("justNow");
    expect(formatPluginUpdatedAt("2026-12-02T11:45:00.000Z", "en-US", now)).toMatchObject({
      kind: "relative",
      text: "15 minutes ago",
    });
    expect(formatPluginUpdatedAt("2026-11-29T12:00:00.000Z", "en-US", now)).toMatchObject({
      kind: "relative",
      text: "3 days ago",
    });
    expect(formatPluginUpdatedAt("2026-09-20T12:00:00.000Z", "zh-CN", now)).toMatchObject({
      kind: "relative",
      text: "2个月前",
    });
    expect(formatPluginUpdatedAt("2024-11-01T12:00:00.000Z", "en-US", now)).toMatchObject({
      kind: "relative",
      text: "2 years ago",
    });
  });
});
