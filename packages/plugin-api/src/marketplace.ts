import {
  ID_PATTERN,
  VERSION_PATTERN,
  isRecord,
  normalizeExtensionLocales,
  type ExtensionLocales,
} from "./extension-common";
import { PLUGIN_API_VERSION, PLUGIN_PERMISSIONS } from "./manifest";
import { THEME_API_VERSION } from "./theme";

export const MARKETPLACE_REGISTRY_VERSION = "1" as const;

export interface MarketplaceEntry {
  id: string;
  name: string;
  description: string;
  locales?: ExtensionLocales;
  author: string;
  publisher?: "edgeever";
  category: string;
  repositoryUrl: string;
  distribution:
    | { type: "github"; repositoryUrl: string }
    | { type: "manifest"; manifestUrl: string };
  verification: {
    version: string;
    checksums?: {
      manifestJson?: string;
      mainJs?: string;
      stylesCss?: string;
    };
  };
  /** SPDX license identifier recorded when a community plugin was admitted. */
  licenseSpdx?: string;
  /** 40-character commit recorded for a community plugin release. */
  sourceRevision?: string;
  /** Plugin API version this community entry was admitted against. */
  apiVersion?: string;
  /** Theme API version this community entry was admitted against. */
  themeApiVersion?: string;
  /** Capability snapshot used to detect a later permission expansion. */
  admitted?: {
    permissions: string[];
    networkHosts: string[];
  };
  /**
   * Set only by the client after a signed community registry is merged.
   * Remote files cannot claim this field.
   */
  listing?: "community";
}

export interface MarketplaceRevocation {
  id: string;
  reason: string;
  revokedAt: string;
}

export interface MarketplaceRegistry {
  registryVersion: typeof MARKETPLACE_REGISTRY_VERSION;
  updatedAt: string;
  entries: MarketplaceEntry[];
  revocations?: MarketplaceRevocation[];
}

const normalizeChecksum = (value: unknown, label: string) => {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/i.test(value)) throw new Error(`${label} must be a SHA-256 hex digest.`);
  return value.toLocaleLowerCase();
};
const GITHUB_REPOSITORY_PATTERN = /^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/i;
const SPDX_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.+-]{0,63}$/;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/;
const API_VERSION_PATTERN = /^\d+(?:\.\d+){0,3}$/;
const NETWORK_HOST_PATTERN = /^(?:\*\.)?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

export const isReservedMarketplacePluginId = (id: string) =>
  id === "org.edgeever" || id.startsWith("org.edgeever.");

const readOptionalToken = (
  value: unknown,
  pattern: RegExp,
  label: string,
  normalize?: (value: string) => string,
) => {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !pattern.test(value)) throw new Error(label);
  return normalize ? normalize(value) : value;
};

const readAdmittedSnapshot = (value: unknown, id: string): MarketplaceEntry["admitted"] => {
  if (value === undefined) return undefined;
  if (!isRecord(value) || !Array.isArray(value.permissions) || !Array.isArray(value.networkHosts)) {
    throw new Error(`Marketplace entry ${id} has an invalid admission snapshot.`);
  }
  const allowedPermissions = new Set<string>(PLUGIN_PERMISSIONS);
  const permissions = [...new Set(value.permissions.map(String))];
  const unsupported = permissions.find((permission) => !allowedPermissions.has(permission));
  if (unsupported) throw new Error(`Marketplace entry ${id} has an unsupported admitted permission.`);
  const networkHosts = [...new Set(value.networkHosts.map(String))];
  if (networkHosts.some((host) => !NETWORK_HOST_PATTERN.test(host))) {
    throw new Error(`Marketplace entry ${id} has an invalid admitted network host.`);
  }
  return { permissions, networkHosts };
};

const readRevocations = (value: unknown): MarketplaceRevocation[] | undefined => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error("Marketplace revocations must be an array.");
  const ids = new Set<string>();
  return value.map((item) => {
    if (!isRecord(item) || typeof item.id !== "string" || !ID_PATTERN.test(item.id)) {
      throw new Error("Marketplace revocation id is invalid.");
    }
    if (ids.has(item.id)) throw new Error(`Duplicate marketplace revocation id: ${item.id}`);
    ids.add(item.id);
    if (typeof item.reason !== "string" || !item.reason.trim() || item.reason.trim().length > 500) {
      throw new Error(`Marketplace revocation ${item.id} is missing a reason.`);
    }
    if (typeof item.revokedAt !== "string" || Number.isNaN(Date.parse(item.revokedAt))) {
      throw new Error(`Marketplace revocation ${item.id} has an invalid revokedAt.`);
    }
    return { id: item.id, reason: item.reason.trim(), revokedAt: item.revokedAt };
  });
};

const isInstallableCommunityEntry = (entry: MarketplaceEntry) => {
  if (entry.apiVersion && entry.themeApiVersion) return false;
  if (entry.apiVersion) return entry.apiVersion === PLUGIN_API_VERSION;
  if (entry.themeApiVersion) return entry.themeApiVersion === THEME_API_VERSION;
  return false;
};

export const parseMarketplaceRegistry = (value: unknown): MarketplaceRegistry => {
  if (!isRecord(value) || value.registryVersion !== MARKETPLACE_REGISTRY_VERSION || !Array.isArray(value.entries)) {
    throw new Error("Unsupported marketplace registry format.");
  }
  if (typeof value.updatedAt !== "string" || Number.isNaN(Date.parse(value.updatedAt))) {
    throw new Error("Marketplace registry updatedAt must be an ISO date.");
  }
  const ids = new Set<string>();
  const entries = value.entries.map((item): MarketplaceEntry => {
    if (!isRecord(item) || typeof item.id !== "string" || !ID_PATTERN.test(item.id)) throw new Error("Marketplace entry id is invalid.");
    if (ids.has(item.id)) throw new Error(`Duplicate marketplace entry id: ${item.id}`);
    ids.add(item.id);
    for (const field of ["name", "description", "author", "category", "repositoryUrl"] as const) {
      if (typeof item[field] !== "string" || !item[field].trim()) throw new Error(`Marketplace entry ${item.id} is missing ${field}.`);
    }
    const name = item.name as string;
    const description = item.description as string;
    const author = item.author as string;
    const locales = normalizeExtensionLocales(item.locales, `Marketplace entry ${item.id}`);
    if (item.publisher !== undefined && item.publisher !== "edgeever") {
      throw new Error(`Marketplace entry ${item.id} has an invalid publisher.`);
    }
    const category = item.category as string;
    const repositoryUrl = item.repositoryUrl as string;
    if (!GITHUB_REPOSITORY_PATTERN.test(repositoryUrl)) throw new Error(`Marketplace entry ${item.id} repositoryUrl must be a GitHub repository.`);
    if (!isRecord(item.distribution) || (item.distribution.type !== "github" && item.distribution.type !== "manifest")) {
      throw new Error(`Marketplace entry ${item.id} has an invalid distribution.`);
    }
    const distribution = item.distribution.type === "github"
      ? typeof item.distribution.repositoryUrl === "string" && GITHUB_REPOSITORY_PATTERN.test(item.distribution.repositoryUrl)
        ? { type: "github" as const, repositoryUrl: item.distribution.repositoryUrl }
        : (() => { throw new Error(`Marketplace entry ${item.id} has an invalid GitHub repository.`); })()
      : typeof item.distribution.manifestUrl === "string" && (/^https:\/\//i.test(item.distribution.manifestUrl) || item.distribution.manifestUrl.startsWith("/"))
        ? { type: "manifest" as const, manifestUrl: item.distribution.manifestUrl }
        : (() => { throw new Error(`Marketplace entry ${item.id} has an invalid manifest URL.`); })();
    if (!isRecord(item.verification) || typeof item.verification.version !== "string" || !VERSION_PATTERN.test(item.verification.version)) {
      throw new Error(`Marketplace entry ${item.id} has an invalid verified version.`);
    }
    const checksums = item.verification.checksums === undefined
      ? undefined
      : isRecord(item.verification.checksums)
        ? Object.fromEntries(Object.entries(item.verification.checksums).map(([key, checksum]) => {
            if (!["manifestJson", "mainJs", "stylesCss"].includes(key)) throw new Error(`Marketplace entry ${item.id} has an unsupported checksum.`);
            return [key, normalizeChecksum(checksum, `${item.id} ${key}`)];
          })) as MarketplaceEntry["verification"]["checksums"]
        : (() => { throw new Error(`Marketplace entry ${item.id} checksums must be an object.`); })();
    if (!checksums?.manifestJson) throw new Error(`Marketplace entry ${item.id} must pin the manifest.json checksum.`);
    const licenseSpdx = readOptionalToken(item.licenseSpdx, SPDX_PATTERN, `Marketplace entry ${item.id} has an invalid SPDX license.`);
    const sourceRevision = readOptionalToken(
      item.sourceRevision,
      COMMIT_SHA_PATTERN,
      `Marketplace entry ${item.id} has an invalid source revision.`,
      (revision) => revision.toLocaleLowerCase(),
    );
    const apiVersion = readOptionalToken(item.apiVersion, API_VERSION_PATTERN, `Marketplace entry ${item.id} has an invalid apiVersion.`);
    const themeApiVersion = readOptionalToken(item.themeApiVersion, API_VERSION_PATTERN, `Marketplace entry ${item.id} has an invalid themeApiVersion.`);
    const admitted = readAdmittedSnapshot(item.admitted, item.id);
    return {
      id: item.id,
      name: name.trim(),
      description: description.trim(),
      ...(locales ? { locales } : {}),
      author: author.trim(),
      ...(item.publisher === "edgeever" ? { publisher: "edgeever" as const } : {}),
      category: category.trim(),
      repositoryUrl: repositoryUrl.trim(),
      distribution,
      verification: { version: item.verification.version, checksums },
      ...(licenseSpdx ? { licenseSpdx } : {}),
      ...(sourceRevision ? { sourceRevision } : {}),
      ...(apiVersion ? { apiVersion } : {}),
      ...(themeApiVersion ? { themeApiVersion } : {}),
      ...(admitted ? { admitted } : {}),
    };
  });
  const revocations = readRevocations(value.revocations);
  return {
    registryVersion: MARKETPLACE_REGISTRY_VERSION,
    updatedAt: value.updatedAt,
    entries,
    ...(revocations ? { revocations } : {}),
  };
};

/**
 * Overlay a signed community registry onto the bundled official list.
 * Official entries, their repository URLs, and `publisher: "edgeever"` stay
 * on the bundled list. A signature does not make a remote entry official.
 */
export const mergeCommunityMarketplace = (
  bundled: MarketplaceRegistry,
  community: MarketplaceRegistry | null,
  revokedIds: ReadonlySet<string>,
): MarketplaceRegistry => {
  const bundledIds = new Set(bundled.entries.map((entry) => entry.id));
  const entries = bundled.entries.filter((entry) => !revokedIds.has(entry.id));
  for (const entry of community?.entries ?? []) {
    if (entry.publisher) continue;
    if (isReservedMarketplacePluginId(entry.id) || bundledIds.has(entry.id) || revokedIds.has(entry.id)) continue;
    if (entry.distribution.type !== "github" || !isInstallableCommunityEntry(entry)) continue;
    const { publisher, listing, ...rest } = entry;
    void publisher;
    void listing;
    entries.push({ ...rest, listing: "community" });
  }
  return {
    registryVersion: bundled.registryVersion,
    updatedAt: bundled.updatedAt,
    entries,
    ...(bundled.revocations ? { revocations: bundled.revocations } : {}),
  };
};

/** Revocation ids only grow. A later record may replace the reason, never remove the id. */
export const rememberMarketplaceRevocations = (
  existing: readonly MarketplaceRevocation[],
  incoming: readonly MarketplaceRevocation[],
): MarketplaceRevocation[] => {
  const byId = new Map(existing.map((item) => [item.id, item]));
  for (const item of incoming) {
    const current = byId.get(item.id);
    if (!current || Date.parse(item.revokedAt) >= Date.parse(current.revokedAt)) byId.set(item.id, item);
  }
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
};
