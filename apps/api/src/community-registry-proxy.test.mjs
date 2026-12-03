import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import {
  communityRegistryStatsUrl,
  DEFAULT_COMMUNITY_REGISTRY_URL,
  fetchCommunityPluginStats,
  fetchCommunityRegistryRelease,
  resolveCommunityRegistryUrl,
} from "./community-registry-proxy.ts";
import { registerPluginDistributionRoutes } from "./plugin-distribution-routes.ts";

const registryText = JSON.stringify({ registryVersion: "1", updatedAt: "2026-10-05T00:00:00.000Z", entries: [] });
const signature = Buffer.alloc(64, 7).toString("base64");

describe("community registry proxy", () => {
  test("defaults to the official community registry URL and allows explicit opt-out", () => {
    expect(resolveCommunityRegistryUrl(undefined)?.href).toBe(DEFAULT_COMMUNITY_REGISTRY_URL);
    expect(resolveCommunityRegistryUrl("  ")).toBeNull();
    expect(resolveCommunityRegistryUrl("off")).toBeNull();
    expect(resolveCommunityRegistryUrl("disabled")).toBeNull();
    expect(resolveCommunityRegistryUrl("false")).toBeNull();
    expect(() => resolveCommunityRegistryUrl("http://plugins.example/community-registry.json")).toThrow("HTTPS");
    expect(resolveCommunityRegistryUrl("https://plugins.example/community-registry.json")?.href)
      .toBe("https://plugins.example/community-registry.json");
  });

  test("returns the configured bytes and does not follow redirects or caller URLs", async () => {
    const calls = [];
    const app = new Hono();
    registerPluginDistributionRoutes(app);
    const response = await app.request("/api/v1/plugins/community-registry?url=https://evil.example/community-registry.json", {}, {
      EDGE_EVER_COMMUNITY_REGISTRY_URL: "https://plugins.example/community-registry.json",
      publicNetworkFetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith(".json.sig")) return new Response(signature);
        return new Response(registryText, { headers: { "content-type": "application/json" } });
      },
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(registryText);
    expect(response.headers.get("x-edgeever-community-registry-signature")).toBe(signature);
    expect(response.headers.get("cache-control")).toContain("max-age=60");
    expect(calls).toEqual([
      "https://plugins.example/community-registry.json",
      "https://plugins.example/community-registry.json.sig",
    ]);

    const defaultCalls = [];
    const defaultResponse = await app.request("/api/v1/plugins/community-registry", {}, {
      publicNetworkFetch: async (url) => {
        defaultCalls.push(String(url));
        if (String(url).endsWith(".json.sig")) return new Response(signature);
        return new Response(registryText, { headers: { "content-type": "application/json" } });
      },
    });
    expect(defaultResponse.status).toBe(200);
    expect(defaultCalls).toEqual([
      DEFAULT_COMMUNITY_REGISTRY_URL,
      `${DEFAULT_COMMUNITY_REGISTRY_URL}.sig`,
    ]);

    const disabled = await app.request("/api/v1/plugins/community-registry", {}, {
      EDGE_EVER_COMMUNITY_REGISTRY_URL: "off",
    });
    expect(disabled.status).toBe(404);
  });

  test("rejects a redirect instead of fetching the target", async () => {
    await expect(fetchCommunityRegistryRelease({
      registryUrl: "https://plugins.example/community-registry.json",
      request: async () => new Response(null, { status: 302, headers: { location: "https://evil.example/community-registry.json" } }),
    })).rejects.toThrow("redirects are not followed");
  });

  test("exposes the signature header in API CORS so cross-origin desktop clients can verify it", () => {
    const apiIndex = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    expect(apiIndex).toContain("Access-Control-Expose-Headers");
    expect(apiIndex).toContain("X-EdgeEver-Community-Registry-Signature");
  });

  test("derives and proxies plugin stats next to the configured community registry URL", async () => {
    expect(communityRegistryStatsUrl(new URL("https://plugins.example/v1/community-registry.json")).href)
      .toBe("https://plugins.example/v1/plugin-stats.json");

    const statsText = JSON.stringify({
      statsVersion: "1",
      updatedAt: "2026-12-02T00:00:00.000Z",
      plugins: { "org.edgeever.tasks": { downloads: 120, updatedAt: "2026-11-28T00:00:00.000Z" } },
    });
    const calls = [];
    const app = new Hono();
    registerPluginDistributionRoutes(app);

    const response = await app.request("/api/v1/plugins/community-stats", {}, {
      EDGE_EVER_COMMUNITY_REGISTRY_URL: "https://plugins.example/community-registry.json",
      publicNetworkFetch: async (url) => {
        calls.push(String(url));
        return new Response(statsText, { headers: { "content-type": "application/json" } });
      },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(statsText);
    expect(response.headers.get("cache-control")).toContain("max-age=300");
    expect(calls).toEqual(["https://plugins.example/plugin-stats.json"]);

    const missing = await app.request("/api/v1/plugins/community-stats", {}, {
      EDGE_EVER_COMMUNITY_REGISTRY_URL: "https://plugins.example/community-registry.json",
      publicNetworkFetch: async () => new Response("not found", { status: 404 }),
    });
    expect(missing.status).toBe(404);

    const disabled = await app.request("/api/v1/plugins/community-stats", {}, {
      EDGE_EVER_COMMUNITY_REGISTRY_URL: "off",
    });
    expect(disabled.status).toBe(404);

    await expect(fetchCommunityPluginStats({
      registryUrl: "https://plugins.example/community-registry.json",
      request: async () => new Response(null, { status: 302, headers: { location: "https://evil.example/plugin-stats.json" } }),
    })).rejects.toThrow("redirects are not followed");
  });
});
