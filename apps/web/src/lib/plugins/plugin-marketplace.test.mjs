import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { parseMarketplaceRegistry } from "@edgeever/plugin-api";
import { sha256Hex } from "./github-plugin-distribution.ts";
import { loadPluginMarketplace, resolveOfficialPluginMarketplace } from "./plugin-marketplace.ts";
import { stubUnavailableGithubInstance } from "./github-plugin-test-api.mjs";

let restoreGithubInstance;
beforeAll(() => { restoreGithubInstance = stubUnavailableGithubInstance(); });
afterAll(() => { restoreGithubInstance?.(); });

describe("bundled plugin marketplace", () => {
  test("loads the registry beside the packaged desktop renderer", async () => {
    let requestedUrl = null;
    const request = async (input) => {
      requestedUrl = String(input);
      return Response.json({ registryVersion: "1", updatedAt: "2026-09-08T00:00:00.000Z", entries: [] });
    };

    await loadPluginMarketplace(
      "/extensions/registry.json",
      request,
      "./",
      "file:///Applications/EdgeEver.app/Contents/Resources/web/index.html",
    );

    expect(requestedUrl).toBe("file:///Applications/EdgeEver.app/Contents/Resources/web/extensions/registry.json");
  });

  test("keeps verified checksums aligned with bundled extension files", async () => {
    const registry = parseMarketplaceRegistry(await Bun.file(new URL("../../../public/extensions/registry.json", import.meta.url)).json());
    expect(registry.entries.map((entry) => entry.id)).not.toContain("org.edgeever.examples.recent-notes");
    expect(registry.entries.map((entry) => entry.id)).not.toContain("org.edgeever.themes.nord-emerald");
    for (const entry of registry.entries) {
      if (entry.distribution.type !== "manifest") continue;
      const relativeManifestPath = entry.distribution.manifestUrl.replace(/^\/extensions\//, "");
      const manifestFileUrl = new URL(`../../../public/extensions/${relativeManifestPath}`, import.meta.url);
      const manifestFile = Bun.file(manifestFileUrl);
      expect(await sha256Hex(await manifestFile.text())).toBe(entry.verification.checksums?.manifestJson);
      if (entry.verification.checksums?.mainJs) {
        const mainFile = Bun.file(new URL("./main.js", manifestFileUrl));
        expect(await sha256Hex(await mainFile.text())).toBe(entry.verification.checksums.mainJs);
      }
    }
  });

  test("pins the official Tasks release and all distributed assets", async () => {
    const registry = parseMarketplaceRegistry(await Bun.file(new URL("../../../public/extensions/registry.json", import.meta.url)).json());
    const entry = registry.entries.find((candidate) => candidate.id === "org.edgeever.tasks");

    expect(entry).toMatchObject({
      author: "tianma-if",
      publisher: "edgeever",
      repositoryUrl: "https://github.com/tianma-if/edgeever-tasks",
      distribution: { type: "github", repositoryUrl: "https://github.com/tianma-if/edgeever-tasks" },
      verification: {
        version: "0.7.0",
        checksums: {
          manifestJson: "ec925fc673fee6b9ba4bab99ead25992b347a44c77fe310142f5421b69ca3a40",
          mainJs: "1c7bd210aca07a328773029dd8dda734e0a0785e1b871105f2b0d0e20c8f93f1",
          stylesCss: "61a3327462528e577d0c47b685ac0c237e6d214b7514d24c2f0a65f60cd95199",
        },
      },
    });
  });

  test("pins the official AI RSS release and all distributed assets", async () => {
    const registry = parseMarketplaceRegistry(await Bun.file(new URL("../../../public/extensions/registry.json", import.meta.url)).json());
    const entry = registry.entries.find((candidate) => candidate.id === "org.edgeever.plugins.ai-rss");

    expect(entry).toMatchObject({
      author: "tianma-if",
      publisher: "edgeever",
      repositoryUrl: "https://github.com/tianma-if/edgeever-ai-rss",
      distribution: { type: "github", repositoryUrl: "https://github.com/tianma-if/edgeever-ai-rss" },
      verification: {
        version: "0.5.9",
        checksums: {
          manifestJson: "1cb1f4eb347cf9f566d5f888ecacda349ef112c80d03d4d848d2f19df079d6b2",
          mainJs: "208153aac4648943e94370a664abbd83a284bdeb96c3cefade85d26cfe64a7f8",
          stylesCss: "05cd135a1fe70c3f38d34850a2e9abf6b0c0530b09477960036f567375b2082e",
        },
      },
    });
  });

  test("pins the official AI Memory release and all distributed assets", async () => {
    const registry = parseMarketplaceRegistry(await Bun.file(new URL("../../../public/extensions/registry.json", import.meta.url)).json());
    const entry = registry.entries.find((candidate) => candidate.id === "org.edgeever.plugins.ai-memory");

    expect(entry).toMatchObject({
      author: "tianma-if",
      publisher: "edgeever",
      repositoryUrl: "https://github.com/tianma-if/edgeever-ai-memory",
      distribution: { type: "github", repositoryUrl: "https://github.com/tianma-if/edgeever-ai-memory" },
      verification: {
        version: "0.2.0",
        checksums: {
          manifestJson: "7e322fc524777ba416157700e6a7a7af00899847bb4e8c080781fa2040f7d0ee",
          mainJs: "dd374e2e26f63a177aef7609085fe38595e7ddb27358e0beaa28fbcee02c212c",
          stylesCss: "557d2a35c41b5ffb9dcd92e57efb8609f4c4d0c7b489c98c18e6d3b421af14a2",
        },
      },
    });
  });

  test("resolves a newer official GitHub release with verified asset checksums", async () => {
    const registry = parseMarketplaceRegistry({
      registryVersion: "1",
      updatedAt: "2026-09-08T00:00:00.000Z",
      entries: [{
        id: "org.edgeever.plugins.ai-rss",
        name: "EdgeEver AI RSS",
        description: "RSS",
        author: "EdgeEver",
        publisher: "edgeever",
        category: "News & AI",
        repositoryUrl: "https://github.com/tianma-if/edgeever-ai-rss",
        distribution: { type: "github", repositoryUrl: "https://github.com/tianma-if/edgeever-ai-rss" },
        verification: { version: "0.5.2", checksums: { manifestJson: "a".repeat(64), mainJs: "b".repeat(64) } },
      }],
    });
    const manifest = {
      type: "plugin",
      id: "org.edgeever.plugins.ai-rss",
      name: "EdgeEver AI RSS",
      version: "0.5.3",
      apiVersion: "2",
      settingsUi: "host",
      description: "Live release description",
      author: "tianma-if",
      locales: {
        "zh-CN": { description: "实时发行版中文说明" },
        ja: { description: "ライブリリースの日本語説明" },
      },
      entry: "./main.js",
      permissions: ["ui:notices"],
    };
    const manifestText = JSON.stringify(manifest);
    const assets = {
      "manifest.json": new TextEncoder().encode(manifestText).buffer,
      "main.js": new TextEncoder().encode("export default {};").buffer,
    };
    const request = async (input) => {
      const url = String(input);
      if (url.includes("/releases/latest/download/manifest.json") || url.includes("/contents/manifest.json")) {
        return new Response(manifestText);
      }
      if (url.includes("/releases/tags/")) return Response.json({
        tag_name: "v0.5.3",
        draft: false,
        assets: Object.entries(assets).map(([name, buffer], index) => ({
          id: index + 1,
          name,
          size: buffer.byteLength,
          url: `https://api.github.test/assets/${index + 1}`,
          browser_download_url: `https://github.test/v0.5.3/${name}`,
        })),
      });
      throw new Error(`Unexpected request: ${url}`);
    };
    const download = async (_coordinates, _releaseTag, asset) => assets[asset.name];

    const resolved = await resolveOfficialPluginMarketplace(registry, request, download);

    expect(resolved.resolutionErrors).toEqual({});
    expect(resolved.entries[0].verification).toEqual({
      version: "0.5.3",
      checksums: {
        manifestJson: await sha256Hex(assets["manifest.json"]),
        mainJs: await sha256Hex(assets["main.js"]),
      },
    });
    expect(resolved.entries[0]).toMatchObject({
      description: "Live release description",
      author: "tianma-if",
      locales: {
        "zh-CN": { description: "实时发行版中文说明" },
        ja: { description: "ライブリリースの日本語説明" },
      },
    });
  });

  test("does not download official plugin packages when the live version already matches", async () => {
    const checksums = { manifestJson: "a".repeat(64), mainJs: "b".repeat(64) };
    const registry = parseMarketplaceRegistry({
      registryVersion: "1",
      updatedAt: "2026-09-08T00:00:00.000Z",
      entries: [{
        id: "org.edgeever.plugins.ai-rss",
        name: "EdgeEver AI RSS",
        description: "RSS",
        author: "EdgeEver",
        publisher: "edgeever",
        category: "News & AI",
        repositoryUrl: "https://github.com/tianma-if/edgeever-ai-rss",
        distribution: { type: "github", repositoryUrl: "https://github.com/tianma-if/edgeever-ai-rss" },
        verification: { version: "0.5.5", checksums },
      }],
    });
    const calls = [];
    const request = async (input) => {
      calls.push(String(input));
      if (String(input).includes("/releases/latest/download/manifest.json")) {
        return new Response(JSON.stringify({
          type: "plugin",
          id: "org.edgeever.plugins.ai-rss",
          name: "EdgeEver AI RSS",
          version: "0.5.5",
          apiVersion: "2",
          settingsUi: "host",
          description: "Live release description",
          locales: { ja: { description: "ライブリリースの日本語説明" } },
          entry: "./main.js",
          permissions: ["ui:notices"],
        }));
      }
      throw new Error(`Unexpected request: ${input}`);
    };

    const resolved = await resolveOfficialPluginMarketplace(registry, request, async () => {
      throw new Error("should not download plugin assets");
    });

    expect(resolved.resolutionErrors).toEqual({});
    expect(resolved.entries[0].verification).toEqual({ version: "0.5.5", checksums });
    expect(resolved.entries[0]).toMatchObject({
      description: "Live release description",
      author: "EdgeEver",
      locales: { ja: { description: "ライブリリースの日本語説明" } },
    });
    expect(calls).toHaveLength(1);
  });

  test("keeps the pinned release and reports an error when live resolution fails", async () => {
    const registry = parseMarketplaceRegistry({
      registryVersion: "1",
      updatedAt: "2026-09-08T00:00:00.000Z",
      entries: [{
        id: "org.edgeever.plugins.ai-rss",
        name: "EdgeEver AI RSS",
        description: "RSS",
        author: "EdgeEver",
        publisher: "edgeever",
        category: "News & AI",
        repositoryUrl: "https://github.com/tianma-if/edgeever-ai-rss",
        distribution: { type: "github", repositoryUrl: "https://github.com/tianma-if/edgeever-ai-rss" },
        verification: { version: "0.5.3", checksums: { manifestJson: "a".repeat(64), mainJs: "b".repeat(64) } },
      }],
    });

    const resolved = await resolveOfficialPluginMarketplace(
      registry,
      async () => new Response(null, { status: 503 }),
    );

    expect(resolved.entries[0]).toEqual(registry.entries[0]);
    expect(resolved.resolutionErrors[registry.entries[0].id]).toContain("503");
  });
});

test("shares marketplace resolution for concurrent consumers but bypasses it for explicit refresh", async () => {
  const { loadResolvedPluginMarketplace } = await import("./plugin-marketplace.ts");
  let calls = 0;
  const request = async () => {
    calls++;
    return Response.json({ registryVersion: "1", updatedAt: "2026-11-19T00:00:00.000Z", entries: [] });
  };
  const results = await Promise.all(Array.from({ length: 20 }, () => loadResolvedPluginMarketplace("/registry-a.json", request)));
  expect(calls).toBe(1);
  expect(results.every(result => result === results[0])).toBe(true);
  await loadResolvedPluginMarketplace("/registry-a.json", request, undefined, true);
  expect(calls).toBe(2);
  await loadResolvedPluginMarketplace("/registry-b.json", request);
  expect(calls).toBe(3);
});
