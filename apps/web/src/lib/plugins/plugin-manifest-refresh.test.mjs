import { describe, expect, test } from "bun:test";
import { parseExtensionManifest } from "@edgeever/plugin-api";
import { sha256Hex } from "./github-plugin-distribution.ts";
import {
  CURRENT_EXTENSION_MANIFEST_SCHEMA_VERSION,
  needsExtensionManifestRefresh,
} from "./plugin-host-helpers.ts";
import { refreshStaleExtensionManifests } from "./plugin-manifest-refresh.ts";

const createMemoryPackageStore = (initial = []) => {
  const map = new Map(initial.map((pkg) => [`${pkg.pluginId}@${pkg.version}`, pkg]));
  return {
    async get(pluginId, version) {
      return map.get(`${pluginId}@${version}`) ?? null;
    },
    async put(value) {
      map.set(`${value.pluginId}@${value.version}`, value);
    },
    async remove(pluginId, version) {
      if (version) map.delete(`${pluginId}@${version}`);
    },
  };
};

const fullAiMemoryManifestRaw = JSON.stringify({
  type: "plugin",
  id: "org.edgeever.plugins.ai-memory",
  name: "EdgeEver AI Memory",
  version: "0.2.2",
  apiVersion: "2",
  settingsUi: "host",
  entry: "./main.js",
  permissions: ["ai:generate"],
  settings: {
    groups: [
      {
        id: "sources",
        label: "Session sources",
        locales: { "zh-CN": { label: "扫描会话来源" } },
      },
    ],
    fields: [
      {
        key: "sources.claude-code",
        group: "sources",
        icon: "agent:claude-code",
        type: "boolean",
        label: "Claude Code",
        default: true,
      },
      {
        key: "sources.codex",
        group: "sources",
        icon: "agent:codex",
        type: "boolean",
        label: "Codex",
        default: true,
      },
      {
        key: "sources.antigravity",
        group: "sources",
        icon: "agent:antigravity",
        type: "boolean",
        label: "Antigravity",
        default: true,
      },
    ],
  },
});

const strippedV271Manifest = parseExtensionManifest({
  type: "plugin",
  id: "org.edgeever.plugins.ai-memory",
  name: "EdgeEver AI Memory",
  version: "0.2.2",
  apiVersion: "2",
  settingsUi: "host",
  entry: "./main.js",
  permissions: ["ai:generate"],
  settings: {
    fields: [
      { key: "sources.claude-code", type: "boolean", label: "Claude Code", default: true },
      { key: "sources.codex", type: "boolean", label: "Codex", default: true },
      { key: "sources.antigravity", type: "boolean", label: "Antigravity", default: true },
    ],
  },
});

describe("plugin manifest self-healing refresh", () => {
  test("heals a manifest stripped by an older EdgeEver host via pinned GitHub manifest and verifies SHA-256", async () => {
    const manifestChecksum = await sha256Hex(fullAiMemoryManifestRaw);
    const packageStorage = createMemoryPackageStore([
      {
        pluginId: "org.edgeever.plugins.ai-memory",
        version: "0.2.2",
        mainJs: "export default {};",
        stylesCss: null,
        checksums: { manifestJson: manifestChecksum, mainJs: "abc" },
        cachedAt: "2026-12-22T08:00:00.000Z",
      },
    ]);

    let extensions = [
      {
        manifestUrl: "https://github.com/tianma-if/edgeever-ai-memory/releases/download/v0.2.2/manifest.json",
        manifest: strippedV271Manifest,
        enabled: true,
        installedAt: "2026-12-21T10:00:00.000Z",
        catalogUpdatedAt: "2026-12-22T08:00:00.000Z",
        error: null,
        source: {
          kind: "marketplace",
          verified: true,
          publisher: "edgeever",
          repositoryUrl: "https://github.com/tianma-if/edgeever-ai-memory",
          releaseTag: "v0.2.2",
        },
      },
    ];

    expect(needsExtensionManifestRefresh(extensions[0])).toBe(true);
    let downloadCalls = 0;

    const refreshed = await refreshStaleExtensionManifests({
      getExtensions: () => extensions,
      applyRefreshed: (updated) => {
        extensions = extensions.map((item) => item.manifest.id === updated.manifest.id ? updated : item);
      },
      deps: {
        packageStorage,
        downloadGithubManifest: async () => {
          downloadCalls += 1;
          return {
            manifest: parseExtensionManifest(JSON.parse(fullAiMemoryManifestRaw)),
            manifestText: fullAiMemoryManifestRaw,
            checksum: manifestChecksum,
            releaseTag: "v0.2.2",
          };
        },
      },
    });

    expect(refreshed).toEqual(["org.edgeever.plugins.ai-memory"]);
    expect(downloadCalls).toBe(1);
    expect(extensions[0].enabled).toBe(true);
    expect(extensions[0].installedAt).toBe("2026-12-21T10:00:00.000Z");
    expect(extensions[0].manifestSchemaVersion).toBe(CURRENT_EXTENSION_MANIFEST_SCHEMA_VERSION);
    expect(extensions[0].manifest.settings?.groups).toHaveLength(1);
    expect(extensions[0].manifest.settings?.groups?.[0]?.id).toBe("sources");
    expect(extensions[0].manifest.settings?.fields.map((f) => f.icon)).toEqual([
      "agent:claude-code",
      "agent:codex",
      "agent:antigravity",
    ]);

    // Raw manifestJson is backfilled in packageStorage for future offline re-parses.
    const cached = await packageStorage.get("org.edgeever.plugins.ai-memory", "0.2.2");
    expect(cached?.manifestJson).toBe(fullAiMemoryManifestRaw);
    expect(needsExtensionManifestRefresh(extensions[0])).toBe(false);
  });

  test("re-parses offline from cached manifestJson without making network requests", async () => {
    const manifestChecksum = await sha256Hex(fullAiMemoryManifestRaw);
    const packageStorage = createMemoryPackageStore([
      {
        pluginId: "org.edgeever.plugins.ai-memory",
        version: "0.2.2",
        manifestJson: fullAiMemoryManifestRaw,
        mainJs: "export default {};",
        stylesCss: null,
        checksums: { manifestJson: manifestChecksum, mainJs: "abc" },
        cachedAt: "2026-12-22T08:00:00.000Z",
      },
    ]);

    let extensions = [
      {
        manifestUrl: "https://github.com/tianma-if/edgeever-ai-memory/releases/download/v0.2.2/manifest.json",
        manifest: strippedV271Manifest,
        manifestSchemaVersion: 1,
        enabled: true,
        installedAt: "2026-12-21T10:00:00.000Z",
        catalogUpdatedAt: "2026-12-22T08:00:00.000Z",
        error: null,
        source: {
          kind: "marketplace",
          verified: true,
          publisher: "edgeever",
          repositoryUrl: "https://github.com/tianma-if/edgeever-ai-memory",
        },
      },
    ];

    let downloadCalled = false;
    const refreshed = await refreshStaleExtensionManifests({
      getExtensions: () => extensions,
      applyRefreshed: (updated) => {
        extensions = extensions.map((item) => item.manifest.id === updated.manifest.id ? updated : item);
      },
      deps: {
        packageStorage,
        downloadGithubManifest: async () => {
          downloadCalled = true;
          throw new Error("should not hit network");
        },
      },
    });

    expect(downloadCalled).toBe(false);
    expect(refreshed).toEqual(["org.edgeever.plugins.ai-memory"]);
    expect(extensions[0].manifest.settings?.groups?.[0]?.id).toBe("sources");
  });

  test("rejects a refreshed manifest whose checksum does not match the installed package", async () => {
    const packageStorage = createMemoryPackageStore([
      {
        pluginId: "org.edgeever.plugins.ai-memory",
        version: "0.2.2",
        mainJs: "export default {};",
        stylesCss: null,
        checksums: { manifestJson: "0000000000000000000000000000000000000000000000000000000000000000", mainJs: "abc" },
        cachedAt: "2026-12-22T08:00:00.000Z",
      },
    ]);

    let extensions = [
      {
        manifestUrl: "https://github.com/tianma-if/edgeever-ai-memory/releases/download/v0.2.2/manifest.json",
        manifest: strippedV271Manifest,
        enabled: true,
        installedAt: "2026-12-21T10:00:00.000Z",
        catalogUpdatedAt: "2026-12-22T08:00:00.000Z",
        error: null,
        source: {
          kind: "marketplace",
          verified: true,
          publisher: "edgeever",
          repositoryUrl: "https://github.com/tianma-if/edgeever-ai-memory",
        },
      },
    ];

    const refreshed = await refreshStaleExtensionManifests({
      getExtensions: () => extensions,
      applyRefreshed: (updated) => {
        extensions = extensions.map((item) => item.manifest.id === updated.manifest.id ? updated : item);
      },
      deps: {
        packageStorage,
        downloadGithubManifest: async () => ({
          manifest: parseExtensionManifest(JSON.parse(fullAiMemoryManifestRaw)),
          manifestText: fullAiMemoryManifestRaw,
          checksum: await sha256Hex(fullAiMemoryManifestRaw),
          releaseTag: "v0.2.2",
        }),
      },
    });

    expect(refreshed).toEqual([]);
    expect(extensions[0].manifestSchemaVersion).toBeUndefined();
    expect(extensions[0].manifest.settings?.groups).toBeUndefined();
  });
});
