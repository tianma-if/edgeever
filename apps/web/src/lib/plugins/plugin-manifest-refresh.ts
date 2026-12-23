import { parseExtensionManifest, type ExtensionManifest } from "@edgeever/plugin-api";
import { downloadPinnedGithubManifest, sha256Hex } from "@/lib/plugins/github-plugin-distribution";
import type { CachedPluginPackage, PluginPackageStorage } from "@/lib/plugins/plugin-package-store";
import {
  CURRENT_EXTENSION_MANIFEST_SCHEMA_VERSION,
  needsExtensionManifestRefresh,
} from "./plugin-host-helpers";
import type { InstalledExtension } from "./plugin-host-types";

export interface RefreshManifestDeps {
  packageStorage: PluginPackageStorage;
  downloadGithubManifest?: typeof downloadPinnedGithubManifest;
  fetchImpl?: typeof fetch;
}

const isHttpUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

const assertSameInstalledManifest = (current: ExtensionManifest, candidate: ExtensionManifest) => {
  if (candidate.id !== current.id) throw new Error("Refreshed manifest id does not match the installed extension.");
  if (candidate.type !== current.type) throw new Error("Refreshed manifest type does not match the installed extension.");
  if (candidate.version !== current.version) throw new Error("Refreshed manifest version does not match the installed extension.");
};

const refreshSingleExtensionManifest = async (
  extension: InstalledExtension,
  deps: RefreshManifestDeps,
): Promise<InstalledExtension | null> => {
  if (!needsExtensionManifestRefresh(extension)) return null;

  const cachedPackage: CachedPluginPackage | null = extension.manifest.type === "plugin"
    ? await deps.packageStorage.get(extension.manifest.id, extension.manifest.version).catch(() => null)
    : null;
  const expectedChecksum = cachedPackage?.checksums.manifestJson?.toLocaleLowerCase() ?? null;

  // 1. Prefer offline re-parse when raw manifest.json is already cached.
  if (cachedPackage?.manifestJson) {
    const actualChecksum = (await sha256Hex(cachedPackage.manifestJson)).toLocaleLowerCase();
    if (!expectedChecksum || actualChecksum === expectedChecksum) {
      const reparsed = parseExtensionManifest(JSON.parse(cachedPackage.manifestJson) as unknown);
      assertSameInstalledManifest(extension.manifest, reparsed);
      return {
        ...extension,
        manifest: reparsed,
        manifestSchemaVersion: CURRENT_EXTENSION_MANIFEST_SCHEMA_VERSION,
      };
    }
  }

  // 2. Fallback for extensions installed by older EdgeEver hosts before raw
  // manifestJson caching existed: re-fetch the pinned same-version manifest.json
  // and verify its SHA-256 against the cached package checksum when present.
  let manifestText: string;
  let actualChecksum: string;
  let reparsed: ExtensionManifest;

  const useGithubRelease = (
    (extension.source.kind === "marketplace" || extension.source.kind === "github")
    && Boolean(extension.source.repositoryUrl)
    && (extension.manifest.type === "plugin" || Boolean(extension.source.releaseTag))
  );

  if (useGithubRelease && extension.source.repositoryUrl) {
    const download = deps.downloadGithubManifest ?? downloadPinnedGithubManifest;
    const downloaded = await download(extension.source.repositoryUrl, extension.manifest.version, {
      releaseTag: extension.source.releaseTag,
    });
    manifestText = downloaded.manifestText;
    actualChecksum = downloaded.checksum.toLocaleLowerCase();
    reparsed = downloaded.manifest;
  } else if (isHttpUrl(extension.manifestUrl)) {
    const fetchFn = deps.fetchImpl ?? (typeof window !== "undefined" ? window.fetch.bind(window) : globalThis.fetch);
    const response = await fetchFn(extension.manifestUrl, { cache: "no-store", credentials: "omit" });
    if (!response.ok) throw new Error(`Manifest refresh request failed with HTTP ${response.status}.`);
    manifestText = await response.text();
    actualChecksum = (await sha256Hex(manifestText)).toLocaleLowerCase();
    reparsed = parseExtensionManifest(JSON.parse(manifestText) as unknown);
  } else {
    return null;
  }

  assertSameInstalledManifest(extension.manifest, reparsed);
  if (expectedChecksum && actualChecksum !== expectedChecksum) {
    throw new Error("Refreshed manifest.json checksum does not match the installed package.");
  }

  if (cachedPackage && cachedPackage.manifestJson !== manifestText) {
    await deps.packageStorage.put({ ...cachedPackage, manifestJson: manifestText }).catch(() => undefined);
  }

  return {
    ...extension,
    manifest: reparsed,
    manifestSchemaVersion: CURRENT_EXTENSION_MANIFEST_SCHEMA_VERSION,
  };
};

export const refreshStaleExtensionManifests = async ({
  getExtensions,
  applyRefreshed,
  deps,
}: {
  getExtensions: () => readonly InstalledExtension[];
  applyRefreshed: (updated: InstalledExtension) => void;
  deps: RefreshManifestDeps;
}): Promise<string[]> => {
  const candidates = getExtensions().filter(needsExtensionManifestRefresh);
  if (candidates.length === 0) return [];
  const refreshedIds: string[] = [];
  for (const candidate of candidates) {
    try {
      const updated = await refreshSingleExtensionManifest(candidate, deps);
      if (!updated) continue;
      // Only apply if the extension is still installed at the same version.
      const latest = getExtensions().find((item) => item.manifest.id === candidate.manifest.id);
      if (!latest || latest.manifest.version !== candidate.manifest.version) continue;
      applyRefreshed({
        ...latest,
        manifest: updated.manifest,
        manifestSchemaVersion: updated.manifestSchemaVersion,
      });
      refreshedIds.push(candidate.manifest.id);
    } catch {
      // Keep manifestSchemaVersion stale so offline/transient failures retry later.
    }
  }
  return refreshedIds;
};
