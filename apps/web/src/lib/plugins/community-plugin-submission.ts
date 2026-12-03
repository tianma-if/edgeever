import {
  isReservedMarketplacePluginId,
  parseExtensionManifest,
  type ExtensionLocales,
  type ExtensionManifest,
} from "@edgeever/plugin-api";
import { downloadGithubExtension, loadGithubRepositoryManifest, parseGithubRepositoryUrl } from "@/lib/plugins/github-plugin-distribution";

export const COMMUNITY_PLUGINS_REPOSITORY_URL = "https://github.com/tianma-if/edgeever-plugins";
export const COMMUNITY_PLUGINS_README_URL = `${COMMUNITY_PLUGINS_REPOSITORY_URL}#readme`;

export interface CommunityPluginSubmissionPrecheckResult {
  id: string;
  name: string;
  description: string;
  locales?: ExtensionLocales;
  author: string;
  category: string;
  repositoryUrl: string;
  releaseTag: string;
  version: string;
  type: ExtensionManifest["type"];
  apiVersion?: string;
  themeApiVersion?: string;
  checksums: {
    manifestJson: string;
    mainJs?: string;
    stylesCss?: string;
  };
  admitted: {
    permissions: string[];
    networkHosts: string[];
  };
}

export const buildCommunityPluginSubmissionDraft = (precheck: CommunityPluginSubmissionPrecheckResult) => ({
  id: precheck.id,
  name: precheck.name,
  description: precheck.description,
  ...(precheck.locales && Object.keys(precheck.locales).length > 0 ? { locales: precheck.locales } : {}),
  author: precheck.author,
  category: precheck.category,
  repositoryUrl: precheck.repositoryUrl,
  licenseSpdx: "<OSI-SPDX-ID>",
  sourceRevision: "<40-char-commit-sha>",
  releaseTag: precheck.releaseTag,
  ...(precheck.apiVersion ? { apiVersion: precheck.apiVersion } : {}),
  ...(precheck.themeApiVersion ? { themeApiVersion: precheck.themeApiVersion } : {}),
  verification: {
    version: precheck.version,
    checksums: {
      manifestJson: precheck.checksums.manifestJson,
      ...(precheck.checksums.mainJs ? { mainJs: precheck.checksums.mainJs } : {}),
      ...(precheck.checksums.stylesCss ? { stylesCss: precheck.checksums.stylesCss } : {}),
    },
  },
  admitted: {
    permissions: [...precheck.admitted.permissions],
    networkHosts: [...precheck.admitted.networkHosts],
  },
});

export const communityPluginSubmissionPrUrl = (precheck: CommunityPluginSubmissionPrecheckResult) => {
  const url = new URL(`${COMMUNITY_PLUGINS_REPOSITORY_URL}/new/main`);
  url.searchParams.set("filename", `plugins/${precheck.id}.json`);
  url.searchParams.set("value", `${JSON.stringify(buildCommunityPluginSubmissionDraft(precheck), null, 2)}\n`);
  url.searchParams.set("message", `Add ${precheck.id}`);
  return url.href;
};

export const precheckCommunityPluginSubmission = async (
  input: string,
): Promise<CommunityPluginSubmissionPrecheckResult> => {
  const coordinates = parseGithubRepositoryUrl(input);
  if (!coordinates) {
    throw new Error("Enter a public GitHub repository URL such as https://github.com/owner/repository.");
  }
  const repository = await loadGithubRepositoryManifest(coordinates.repositoryUrl);
  // Community submission validates theme tokens strictly so typos are caught before publication.
  parseExtensionManifest(JSON.parse(repository.manifestText) as unknown, { strictThemeTokens: true });
  const downloaded = await downloadGithubExtension(coordinates.repositoryUrl);
  if (isReservedMarketplacePluginId(downloaded.manifest.id)) {
    throw new Error("Plugin ids under org.edgeever are reserved for EdgeEver.");
  }
  if (!downloaded.checksums.manifestJson) throw new Error("The GitHub release is missing manifest.json.");
  if (downloaded.manifest.type === "plugin" && !downloaded.checksums.mainJs) {
    throw new Error("The GitHub release is missing main.js.");
  }
  const manifest = downloaded.manifest;
  return {
    id: manifest.id,
    name: manifest.name,
    description: manifest.description?.trim() || "<Short description>",
    ...(manifest.locales && Object.keys(manifest.locales).length > 0 ? { locales: manifest.locales } : {}),
    author: manifest.author?.trim() || coordinates.owner,
    category: manifest.type === "theme" ? "Themes" : "General",
    repositoryUrl: downloaded.repositoryUrl,
    releaseTag: downloaded.releaseTag ?? `v${manifest.version}`,
    version: manifest.version,
    type: manifest.type,
    ...(manifest.type === "plugin"
      ? { apiVersion: manifest.apiVersion }
      : { themeApiVersion: manifest.themeApiVersion }),
    checksums: {
      manifestJson: downloaded.checksums.manifestJson,
      ...(downloaded.checksums.mainJs ? { mainJs: downloaded.checksums.mainJs } : {}),
      ...(downloaded.checksums.stylesCss ? { stylesCss: downloaded.checksums.stylesCss } : {}),
    },
    admitted: {
      permissions: manifest.type === "plugin" ? [...manifest.permissions] : [],
      networkHosts: manifest.type === "plugin" ? [...(manifest.networkHosts ?? [])] : [],
    },
  };
};
