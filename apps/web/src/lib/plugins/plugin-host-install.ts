import {
  PLUGIN_API_VERSION,
  parseExtensionManifest,
  type EdgeEverPlugin,
  type ExtensionManifest,
  type MarketplaceEntry,
  type PluginManifest,
} from "@edgeever/plugin-api";
import type { WorkspaceExtension } from "@edgeever/shared";
import type { CachedPluginPackage, PluginPackageStorage } from "@/lib/plugins/plugin-package-store";
import {
  downloadGithubExtension,
  downloadPinnedGithubExtension,
  sha256Hex,
} from "@/lib/plugins/github-plugin-distribution";
import { catalogInstallSource } from "@/lib/plugins/plugin-catalog-sync";
import { assertConfirmedManifest, resolveManifestEntry } from "./plugin-host-helpers";
import type { ExtensionInstallSource } from "./plugin-host-types";

export interface DownloadedExtensionPayload {
  manifest: ExtensionManifest;
  manifestUrl: string;
  source: ExtensionInstallSource;
  pluginPackage: CachedPluginPackage | null;
}

export const assertMarketplaceDownload = (
  entry: MarketplaceEntry,
  manifest: ExtensionManifest,
  actualChecksums: Partial<CachedPluginPackage["checksums"]>,
) => {
  if (manifest.id !== entry.id) throw new Error("Marketplace plugin id does not match the downloaded manifest.");
  if (manifest.version !== entry.verification.version) throw new Error("Downloaded version does not match the marketplace verified version.");
  if (manifest.type === "plugin" && manifest.apiVersion !== PLUGIN_API_VERSION) {
    throw new Error(`Marketplace plugins must use plugin API v${PLUGIN_API_VERSION}.`);
  }
  if (entry.publisher === "edgeever") {
    if (!entry.verification.checksums?.manifestJson) throw new Error("Official extensions must pin the manifest checksum.");
    if (manifest.type === "plugin" && !entry.verification.checksums.mainJs) {
      throw new Error("Official plugins must pin the main.js checksum.");
    }
    if (actualChecksums.stylesCss && !entry.verification.checksums.stylesCss) {
      throw new Error("Official plugins must pin the styles.css checksum when styles are distributed.");
    }
  }
  for (const [name, expected] of Object.entries(entry.verification.checksums ?? {})) {
    const actual = actualChecksums[name as keyof CachedPluginPackage["checksums"]];
    if (!actual || actual.toLocaleLowerCase() !== expected) throw new Error(`${name} does not match the marketplace verified checksum.`);
  }
};

export const downloadGithubExtensionForHost = async (
  input: string,
  marketplaceEntry?: MarketplaceEntry,
  confirmedManifest?: ExtensionManifest,
): Promise<DownloadedExtensionPayload> => {
  // Official marketplace entries carry the live GitHub version after marketplace resolution.
  const downloaded = marketplaceEntry
    ? await downloadPinnedGithubExtension(input, marketplaceEntry.verification.version, {
      requireStyles: Boolean(marketplaceEntry.verification.checksums?.stylesCss),
    })
    : await downloadGithubExtension(input);
  assertConfirmedManifest(confirmedManifest, downloaded.manifest);
  if (marketplaceEntry) assertMarketplaceDownload(marketplaceEntry, downloaded.manifest, downloaded.checksums);
  return {
    manifest: downloaded.manifest,
    manifestUrl: downloaded.manifestUrl,
    source: {
      kind: marketplaceEntry ? "marketplace" : "github",
      verified: Boolean(marketplaceEntry),
      repositoryUrl: downloaded.repositoryUrl,
      ...(downloaded.releaseTag ? { releaseTag: downloaded.releaseTag } : {}),
      ...(marketplaceEntry?.publisher === "edgeever" ? { publisher: "edgeever" } : {}),
    },
    pluginPackage: downloaded.pluginPackage,
  };
};

export const downloadManifestExtensionForHost = async (
  input: string,
  marketplaceEntry?: MarketplaceEntry,
  confirmedManifest?: ExtensionManifest,
): Promise<DownloadedExtensionPayload> => {
  const manifestUrl = new URL(input, window.location.href);
  if (!["http:", "https:"].includes(manifestUrl.protocol)) {
    throw new Error("Extension manifests must use an HTTP or HTTPS URL.");
  }
  const response = await window.fetch(manifestUrl.href, { cache: "no-store", credentials: "omit" });
  if (!response.ok) throw new Error(`Manifest request failed with HTTP ${response.status}.`);
  const manifestText = await response.text();
  const manifest = parseExtensionManifest(JSON.parse(manifestText) as unknown);
  assertConfirmedManifest(confirmedManifest, manifest);
  let pluginPackage: CachedPluginPackage | null = null;
  if (manifest.type === "plugin") {
    const entryUrl = resolveManifestEntry(manifestUrl.href, manifest.entry);
    const entryResponse = await window.fetch(entryUrl, { cache: "no-store", credentials: "omit" });
    if (!entryResponse.ok) throw new Error(`Plugin entry request failed with HTTP ${entryResponse.status}.`);
    const mainJs = await entryResponse.text();
    if (new TextEncoder().encode(mainJs).byteLength > 5 * 1024 * 1024) throw new Error("Plugin main.js exceeds the 5 MB limit.");
    const stylesUrl = new URL("./styles.css", manifestUrl.href);
    const stylesResponse = await window.fetch(stylesUrl, { cache: "no-store", credentials: "omit" });
    const stylesCss = stylesResponse.ok && stylesResponse.headers.get("content-type")?.toLocaleLowerCase().includes("text/css")
      ? await stylesResponse.text()
      : null;
    if (stylesCss && new TextEncoder().encode(stylesCss).byteLength > 1024 * 1024) throw new Error("Plugin styles.css exceeds the 1 MB limit.");
    pluginPackage = {
      pluginId: manifest.id,
      version: manifest.version,
      manifestJson: manifestText,
      mainJs,
      stylesCss,
      checksums: {
        manifestJson: await sha256Hex(manifestText),
        mainJs: await sha256Hex(mainJs),
        ...(stylesCss ? { stylesCss: await sha256Hex(stylesCss) } : {}),
      },
      cachedAt: new Date().toISOString(),
    };
  }
  const actualChecksums = pluginPackage?.checksums ?? { manifestJson: await sha256Hex(manifestText) };
  if (marketplaceEntry) assertMarketplaceDownload(marketplaceEntry, manifest, actualChecksums);
  return {
    manifest,
    manifestUrl: manifestUrl.href,
    source: {
      kind: marketplaceEntry ? "marketplace" : "manifest",
      verified: Boolean(marketplaceEntry),
      repositoryUrl: marketplaceEntry?.repositoryUrl,
      ...(marketplaceEntry?.publisher === "edgeever" ? { publisher: "edgeever" } : {}),
    },
    pluginPackage,
  };
};

export const downloadCatalogEntryForHost = async (
  entry: WorkspaceExtension,
): Promise<DownloadedExtensionPayload> => {
  if ((entry.sourceKind === "github" || entry.sourceKind === "marketplace") && entry.repositoryUrl) {
    const downloaded = await downloadPinnedGithubExtension(entry.repositoryUrl, entry.version);
    return {
      manifest: downloaded.manifest,
      manifestUrl: downloaded.manifestUrl,
      source: catalogInstallSource({
        ...entry,
        repositoryUrl: downloaded.repositoryUrl,
        releaseTag: downloaded.releaseTag ?? entry.releaseTag,
      }),
      pluginPackage: downloaded.pluginPackage,
    };
  }
  return downloadManifestExtensionForHost(entry.manifestUrl);
};

export const loadPluginEntryModule = async (
  manifest: PluginManifest,
  manifestUrl: string,
  packageStorage: PluginPackageStorage,
  disposers: Array<() => void>,
): Promise<EdgeEverPlugin> => {
  const cachedPackage = await packageStorage.get(manifest.id, manifest.version).catch(() => null);
  let module: { default?: EdgeEverPlugin | { default?: EdgeEverPlugin } };
  if (cachedPackage) {
    const entryUrl = URL.createObjectURL(new Blob([cachedPackage.mainJs], { type: "text/javascript" }));
    try {
      module = await import(/* @vite-ignore */ entryUrl) as { default?: EdgeEverPlugin | { default?: EdgeEverPlugin } };
    } finally {
      URL.revokeObjectURL(entryUrl);
    }
    if (cachedPackage.stylesCss) {
      const style = document.createElement("style");
      style.dataset.edgeeverPluginStyle = manifest.id;
      style.textContent = cachedPackage.stylesCss;
      document.head.appendChild(style);
      disposers.push(() => style.remove());
    }
  } else {
    const entryUrl = resolveManifestEntry(manifestUrl, manifest.entry);
    module = await import(/* @vite-ignore */ entryUrl) as { default?: EdgeEverPlugin | { default?: EdgeEverPlugin } };
  }
  const candidate = module.default;
  // Some development loaders wrap ESM defaults once more. Accept that
  // interop shape while keeping the public contract a default export.
  const unwrapped: unknown = typeof candidate === "object" && candidate !== null && "default" in candidate ? candidate.default : candidate;
  if (typeof unwrapped !== "object" || unwrapped === null || typeof (unwrapped as { activate?: unknown }).activate !== "function") {
    throw new Error("Plugin entry must default-export an object with activate(context).");
  }
  return unwrapped as EdgeEverPlugin;
};
