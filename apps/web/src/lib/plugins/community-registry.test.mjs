import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { stubUnavailableGithubInstance } from "./github-plugin-test-api.mjs";
import { createMemoryCommunityRegistryStorage } from "./community-registry-store.ts";
import { loadDisplayPluginMarketplace } from "./community-registry.ts";
import {
  communityPluginSubmissionPrUrl,
  missingSubmissionDraftFields,
  precheckCommunityPluginSubmission,
} from "./community-plugin-submission.ts";

const bundledEntry = {
  id: "org.edgeever.tasks",
  name: "Tasks",
  description: "Official tasks",
  author: "EdgeEver",
  publisher: "edgeever",
  category: "Productivity",
  repositoryUrl: "https://github.com/tianma-if/edgeever-tasks",
  distribution: { type: "github", repositoryUrl: "https://github.com/tianma-if/edgeever-tasks" },
  verification: { version: "0.6.4", checksums: { manifestJson: "a".repeat(64), mainJs: "b".repeat(64) } },
};

const communityEntry = {
  id: "com.example.readwise",
  name: "Readwise",
  description: "Imports highlights.",
  author: "Example",
  category: "Import",
  repositoryUrl: "https://github.com/example/readwise",
  distribution: { type: "github", repositoryUrl: "https://github.com/example/readwise" },
  verification: { version: "1.2.0", checksums: { manifestJson: "c".repeat(64), mainJs: "d".repeat(64) } },
  apiVersion: "2",
  licenseSpdx: "MIT",
};

const registryDocument = (entries, extra = {}) => JSON.stringify({
  registryVersion: "1",
  updatedAt: "2026-10-05T00:00:00.000Z",
  entries,
  ...extra,
});

const signingKey = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = new Uint8Array(publicKey.export({ format: "der", type: "spki" })).subarray(-32);
  return { raw, privateKey };
};

const signedRelease = (privateKey, text, updatedAt = "2026-10-05T00:00:00.000Z") => {
  const body = text.includes("\"updatedAt\"")
    ? text
    : text;
  const bytes = new TextEncoder().encode(body);
  const signature = sign(null, bytes, privateKey);
  return {
    bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    signatureBase64: Buffer.from(signature).toString("base64"),
    updatedAt,
  };
};

const bundledRequest = async (input) => {
  const url = String(input);
  if (url.includes("registry.json")) {
    return Response.json({
      registryVersion: "1",
      updatedAt: "2026-10-01T00:00:00.000Z",
      entries: [bundledEntry],
    });
  }
  return new Response("missing", { status: 404 });
};

let restoreGithubInstance;
beforeAll(() => {
  if (!globalThis.window) {
    globalThis.window = {
      location: { href: "https://app.example/index.html" },
      fetch: () => Promise.reject(new Error("unexpected browser fetch")),
    };
  }
  restoreGithubInstance = stubUnavailableGithubInstance();
});
afterAll(() => { restoreGithubInstance?.(); });

describe("signed community registry", () => {
  test("merges a verified catalog and keeps it when a later signature fails", async () => {
    const { raw, privateKey } = signingKey();
    const storage = createMemoryCommunityRegistryStorage();
    const release = signedRelease(privateKey, registryDocument([communityEntry]));
    const first = await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => release,
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });

    expect(first.community).toBe("refreshed");
    expect(first.entries.map((entry) => entry.id)).toEqual(["org.edgeever.tasks", "com.example.readwise"]);
    expect(first.entries[1]).toMatchObject({ listing: "community", licenseSpdx: "MIT" });
    expect(first.entries[0].repositoryUrl).toBe(bundledEntry.repositoryUrl);

    const retained = await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => ({ bytes: release.bytes, signatureBase64: Buffer.from("nope").toString("base64") }),
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });

    expect(retained.community).toBe("retained");
    expect(retained.entries.map((entry) => entry.id)).toEqual(["org.edgeever.tasks", "com.example.readwise"]);
  });

  test("drops the community catalog when the instance has not configured it", async () => {
    const { raw, privateKey } = signingKey();
    const storage = createMemoryCommunityRegistryStorage();
    const release = signedRelease(privateKey, registryDocument([communityEntry]));
    await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => release,
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });

    const disabled = await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => null,
      storage,
      publicKeys: [raw],
      instanceKey: "https://self-hosted.example",
    });

    expect(disabled.community).toBe("disabled");
    expect(disabled.entries.map((entry) => entry.id)).toEqual(["org.edgeever.tasks"]);
  });

  test("does not let an older signed file replace the cached catalog", async () => {
    const { raw, privateKey } = signingKey();
    const storage = createMemoryCommunityRegistryStorage();
    const newer = signedRelease(privateKey, registryDocument([communityEntry], { updatedAt: "2026-10-06T00:00:00.000Z" }));
    const older = signedRelease(
      privateKey,
      registryDocument([{ ...communityEntry, id: "com.example.other", name: "Other" }], { updatedAt: "2026-10-04T00:00:00.000Z" }),
    );
    await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => newer,
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });
    const result = await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => older,
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });

    expect(result.community).toBe("cached");
    expect(result.entries.map((entry) => entry.id)).toEqual(["org.edgeever.tasks", "com.example.readwise"]);
    expect((await storage.readRegistry("https://official.example"))?.updatedAt).toBe("2026-10-06T00:00:00.000Z");
  });

  test("remembers a revocation after a later signed file omits it", async () => {
    const { raw, privateKey } = signingKey();
    const storage = createMemoryCommunityRegistryStorage();
    const revoked = signedRelease(privateKey, registryDocument([], {
      revocations: [{ id: "com.example.readwise", reason: "仓库已转为私有", revokedAt: "2026-10-05T00:00:00.000Z" }],
    }));
    const first = await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => revoked,
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });
    const returned = signedRelease(privateKey, registryDocument([communityEntry], { updatedAt: "2026-10-07T00:00:00.000Z" }));
    const second = await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => returned,
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });

    expect(first.revocations.map((item) => item.id)).toEqual(["com.example.readwise"]);
    expect(second.entries.map((entry) => entry.id)).toEqual(["org.edgeever.tasks"]);
    expect(second.revocations.map((item) => item.id)).toEqual(["com.example.readwise"]);
  });

  test("serves the cached community catalog without remote official GitHub lookups when refreshCommunity is false", async () => {
    const { raw, privateKey } = signingKey();
    const storage = createMemoryCommunityRegistryStorage();
    const release = signedRelease(privateKey, registryDocument([communityEntry]));
    await loadDisplayPluginMarketplace({
      refreshCommunity: true,
      request: bundledRequest,
      fetchCommunityRegistry: async () => release,
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });

    const requestedUrls = [];
    const localOnlyRequest = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("registry.json")) {
        return Response.json({
          registryVersion: "1",
          updatedAt: "2026-10-01T00:00:00.000Z",
          entries: [bundledEntry],
        });
      }
      throw new Error(`Unexpected remote request during local cache read: ${url}`);
    };

    const cached = await loadDisplayPluginMarketplace({
      refreshCommunity: false,
      request: localOnlyRequest,
      fetchCommunityRegistry: async () => {
        throw new Error("Should not fetch remote community registry when refreshCommunity is false");
      },
      storage,
      publicKeys: [raw],
      instanceKey: "https://official.example",
    });

    expect(cached.community).toBe("cached");
    expect(cached.entries.map((entry) => entry.id)).toEqual(["org.edgeever.tasks", "com.example.readwise"]);
    expect(requestedUrls).toHaveLength(1);
    expect(requestedUrls[0]).toContain("registry.json");
  });

  test("keeps startup official sync on the bundled registry", () => {
    const host = [
      readFileSync(new URL("./plugin-host.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./plugin-host-catalog.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./plugin-host-install.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./plugin-host-helpers.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./plugin-context-data.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./plugin-context-runtime.ts", import.meta.url), "utf8"),
    ].join("\n");
    const workspace = [
      readFileSync(new URL("../../components/WorkspaceApp.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("../../hooks/useWorkspacePluginHost.ts", import.meta.url), "utf8"),
    ].join("\n");
    expect(host).toContain("loadPluginMarketplace");
    expect(host).not.toContain("loadResolvedPluginMarketplace");
    expect(host).not.toContain("loadDisplayPluginMarketplace");
    expect(host).not.toContain("getCommunityPluginRegistry");
    expect(workspace).toContain("loadResolvedPluginMarketplace");
    expect(workspace).not.toContain("loadDisplayPluginMarketplace");
    expect(workspace).not.toContain("getCommunityPluginRegistry");
  });
});

describe("community submission precheck", () => {
  test("opens a prefilled pull request file creation URL with auto-filled metadata or placeholder fallbacks", () => {
    const commitSha = "0123456789abcdef0123456789abcdef01234567";
    const resolved = {
      id: "com.example.readwise",
      name: "Readwise",
      description: "Imports highlights.",
      author: "Example",
      category: "General",
      repositoryUrl: "https://github.com/example/readwise",
      licenseSpdx: "MIT",
      sourceRevision: commitSha,
      releaseTag: "v1.2.0",
      version: "1.2.0",
      type: "plugin",
      apiVersion: "2",
      checksums: {
        manifestJson: "c".repeat(64),
        mainJs: "d".repeat(64),
      },
      admitted: {
        permissions: ["notes:write"],
        networkHosts: ["readwise.io"],
      },
    };
    const url = new URL(communityPluginSubmissionPrUrl(resolved));
    expect(url.origin + url.pathname).toBe("https://github.com/tianma-if/edgeever-plugins/new/main");
    expect(url.searchParams.get("filename")).toBe("plugins/com.example.readwise.json");
    expect(url.searchParams.get("message")).toBe("Add com.example.readwise");
    expect(missingSubmissionDraftFields(resolved)).toEqual([]);
    const draft = JSON.parse(url.searchParams.get("value"));
    expect(draft).toMatchObject({
      id: "com.example.readwise",
      repositoryUrl: "https://github.com/example/readwise",
      releaseTag: "v1.2.0",
      apiVersion: "2",
      licenseSpdx: "MIT",
      sourceRevision: commitSha,
      verification: {
        version: "1.2.0",
        checksums: {
          manifestJson: "c".repeat(64),
          mainJs: "d".repeat(64),
        },
      },
      admitted: {
        permissions: ["notes:write"],
        networkHosts: ["readwise.io"],
      },
    });

    const fallback = { ...resolved };
    delete fallback.licenseSpdx;
    delete fallback.sourceRevision;
    expect(missingSubmissionDraftFields(fallback)).toEqual(["licenseSpdx", "sourceRevision"]);
    const fallbackDraft = JSON.parse(new URL(communityPluginSubmissionPrUrl(fallback)).searchParams.get("value"));
    expect(fallbackDraft.licenseSpdx).toBe("<OSI-SPDX-ID>");
    expect(fallbackDraft.sourceRevision).toBe("<40-char-commit-sha>");

    const source = readFileSync(new URL("./community-plugin-submission.ts", import.meta.url), "utf8");
    expect(source).toContain("downloadGithubExtension");
    expect(source).not.toContain("/git/trees/");
  });

  test("auto-fills licenseSpdx and sourceRevision from GitHub API and falls back to the EdgeEver instance", async () => {
    const manifest = {
      id: "com.example.readwise",
      name: "Readwise",
      version: "1.2.0",
      type: "plugin",
      apiVersion: "2",
      settingsUi: "host",
      entry: "./main.js",
      description: "Imports highlights.",
      author: "Example",
      permissions: ["notes:write"],
      networkHosts: ["readwise.io"],
    };
    const manifestText = JSON.stringify(manifest);
    const mainJsText = "export default {};";
    const annotatedTagSha = "a".repeat(40);
    const commitSha = "b".repeat(40);

    const downloadAssetBytes = async (_coordinates, _tag, asset) =>
      new TextEncoder().encode(asset.name === "manifest.json" ? manifestText : mainJsText).buffer;

    const directResult = await precheckCommunityPluginSubmission("https://github.com/example/readwise", {
      downloadAssetBytes,
      fetchInstanceSubmissionMetadata: async () => {
        throw new Error("Should not hit instance fallback when direct GitHub metadata succeeds");
      },
      request: async (input) => {
        const url = String(input);
        if (url.endsWith("/contents/manifest.json")) return new Response(manifestText, { status: 200 });
        if (url.endsWith("/releases/tags/v1.2.0")) {
          return Response.json({
            tag_name: "v1.2.0",
            draft: false,
            assets: [
              { id: 1, name: "manifest.json", size: manifestText.length, url: "https://api.github.com/assets/1", browser_download_url: "https://github.com/example/readwise/releases/download/v1.2.0/manifest.json" },
              { id: 2, name: "main.js", size: mainJsText.length, url: "https://api.github.com/assets/2", browser_download_url: "https://github.com/example/readwise/releases/download/v1.2.0/main.js" },
            ],
          });
        }
        if (url.endsWith("/releases/tags/1.2.0")) return new Response("", { status: 404 });
        if (url.endsWith("/git/ref/tags/v1.2.0")) {
          return Response.json({ object: { type: "tag", sha: annotatedTagSha } });
        }
        if (url.endsWith(`/git/tags/${annotatedTagSha}`)) {
          return Response.json({ object: { type: "commit", sha: commitSha.toUpperCase() } });
        }
        if (url.endsWith("/license")) {
          return Response.json({ license: { spdx_id: "GPL-3.0" } });
        }
        return new Response("", { status: 404 });
      },
    });
    expect(directResult.licenseSpdx).toBe("GPL-3.0-only");
    expect(directResult.sourceRevision).toBe(commitSha);
    expect(missingSubmissionDraftFields(directResult)).toEqual([]);

    const fallbackResult = await precheckCommunityPluginSubmission("https://github.com/example/readwise", {
      downloadAssetBytes,
      fetchInstanceSubmissionMetadata: async () => ({
        licenseSpdx: "MIT",
        sourceRevision: commitSha,
      }),
      request: async (input) => {
        const url = String(input);
        if (url.endsWith("/contents/manifest.json")) return new Response(manifestText, { status: 200 });
        if (url.endsWith("/releases/tags/v1.2.0")) {
          return Response.json({
            tag_name: "v1.2.0",
            draft: false,
            assets: [
              { id: 1, name: "manifest.json", size: manifestText.length, url: "https://api.github.com/assets/1", browser_download_url: "https://github.com/example/readwise/releases/download/v1.2.0/manifest.json" },
              { id: 2, name: "main.js", size: mainJsText.length, url: "https://api.github.com/assets/2", browser_download_url: "https://github.com/example/readwise/releases/download/v1.2.0/main.js" },
            ],
          });
        }
        if (url.endsWith("/releases/tags/1.2.0")) return new Response("", { status: 404 });
        return new Response("", { status: 403 });
      },
    });
    expect(fallbackResult.licenseSpdx).toBe("MIT");
    expect(fallbackResult.sourceRevision).toBe(commitSha);

    const partialFallbackResult = await precheckCommunityPluginSubmission("https://github.com/example/readwise", {
      downloadAssetBytes,
      fetchInstanceSubmissionMetadata: async () => null,
      request: async (input) => {
        const url = String(input);
        if (url.endsWith("/contents/manifest.json")) return new Response(manifestText, { status: 200 });
        if (url.endsWith("/releases/tags/v1.2.0")) {
          return Response.json({
            tag_name: "v1.2.0",
            draft: false,
            assets: [
              { id: 1, name: "manifest.json", size: manifestText.length, url: "https://api.github.com/assets/1", browser_download_url: "https://github.com/example/readwise/releases/download/v1.2.0/manifest.json" },
              { id: 2, name: "main.js", size: mainJsText.length, url: "https://api.github.com/assets/2", browser_download_url: "https://github.com/example/readwise/releases/download/v1.2.0/main.js" },
            ],
          });
        }
        if (url.endsWith("/releases/tags/1.2.0")) return new Response("", { status: 404 });
        if (url.endsWith("/license")) return Response.json({ license: { spdx_id: "NOASSERTION" } });
        return new Response("", { status: 403 });
      },
    });
    expect(partialFallbackResult.licenseSpdx).toBeUndefined();
    expect(partialFallbackResult.sourceRevision).toBeUndefined();
    expect(missingSubmissionDraftFields(partialFallbackResult)).toEqual(["licenseSpdx", "sourceRevision"]);
  });
});
