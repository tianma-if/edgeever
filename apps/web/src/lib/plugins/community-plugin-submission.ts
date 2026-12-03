import {
  isReservedMarketplacePluginId,
  parseExtensionManifest,
  type ExtensionLocales,
  type ExtensionManifest,
} from "@edgeever/plugin-api";
import {
  canonicalizeOsiSpdxLicense,
  normalizeCommitSha,
  resolveGithubSubmissionMetadata,
  type GithubSubmissionMetadata,
} from "@edgeever/shared/community-plugin-submission-metadata";
import { api } from "@/lib/api";
import {
  downloadGithubExtension,
  loadGithubRepositoryManifest,
  parseGithubRepositoryUrl,
  type GithubAssetDownloader,
} from "@/lib/plugins/github-plugin-distribution";

export const COMMUNITY_PLUGINS_REPOSITORY_URL = "https://github.com/tianma-if/edgeever-plugins";
export const COMMUNITY_PLUGINS_README_URL = `${COMMUNITY_PLUGINS_REPOSITORY_URL}#readme`;

export const LICENSE_SPDX_PLACEHOLDER = "<OSI-SPDX-ID>";
export const SOURCE_REVISION_PLACEHOLDER = "<40-char-commit-sha>";

export interface CommunityPluginSubmissionPrecheckResult {
  id: string;
  name: string;
  description: string;
  locales?: ExtensionLocales;
  author: string;
  category: string;
  repositoryUrl: string;
  licenseSpdx?: string;
  sourceRevision?: string;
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

export const missingSubmissionDraftFields = (
  precheck: Pick<CommunityPluginSubmissionPrecheckResult, "licenseSpdx" | "sourceRevision">,
): Array<"licenseSpdx" | "sourceRevision"> => {
  const missing: Array<"licenseSpdx" | "sourceRevision"> = [];
  if (!precheck.licenseSpdx) missing.push("licenseSpdx");
  if (!precheck.sourceRevision) missing.push("sourceRevision");
  return missing;
};

export const buildCommunityPluginSubmissionDraft = (precheck: CommunityPluginSubmissionPrecheckResult) => ({
  id: precheck.id,
  name: precheck.name,
  description: precheck.description,
  ...(precheck.locales && Object.keys(precheck.locales).length > 0 ? { locales: precheck.locales } : {}),
  author: precheck.author,
  category: precheck.category,
  repositoryUrl: precheck.repositoryUrl,
  licenseSpdx: precheck.licenseSpdx || LICENSE_SPDX_PLACEHOLDER,
  sourceRevision: precheck.sourceRevision || SOURCE_REVISION_PLACEHOLDER,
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

export interface PrecheckCommunityPluginSubmissionOptions {
  request?: typeof fetch;
  downloadAssetBytes?: GithubAssetDownloader;
  fetchInstanceSubmissionMetadata?: (
    owner: string,
    repository: string,
    releaseTag: string,
  ) => Promise<GithubSubmissionMetadata | null>;
}

const resolveSubmissionMetadataBestEffort = async ({
  owner,
  repository,
  candidateTags,
  request,
  fetchInstanceSubmissionMetadata,
}: {
  owner: string;
  repository: string;
  candidateTags: string[];
  request: typeof fetch;
  fetchInstanceSubmissionMetadata: (
    owner: string,
    repository: string,
    releaseTag: string,
  ) => Promise<GithubSubmissionMetadata | null>;
}): Promise<{ licenseSpdx?: string; sourceRevision?: string; matchedReleaseTag?: string }> => {
  let licenseSpdx: string | undefined;
  let sourceRevision: string | undefined;
  let matchedReleaseTag: string | undefined;

  for (const tag of candidateTags) {
    const direct = await resolveGithubSubmissionMetadata({
      owner,
      repository,
      releaseTag: tag,
      request,
      credentials: "omit",
      allowGitSmartHttpFallback: false,
    }).catch(() => ({ licenseSpdx: null, sourceRevision: null }));

    if (!licenseSpdx && direct.licenseSpdx) licenseSpdx = direct.licenseSpdx;
    if (!sourceRevision && direct.sourceRevision) {
      sourceRevision = direct.sourceRevision;
      matchedReleaseTag = tag;
    }
    if (licenseSpdx && sourceRevision) break;

    const viaInstance = await fetchInstanceSubmissionMetadata(owner, repository, tag).catch(() => null);
    if (viaInstance) {
      const normalizedLicense = canonicalizeOsiSpdxLicense(viaInstance.licenseSpdx);
      const normalizedRevision = normalizeCommitSha(viaInstance.sourceRevision);
      if (!licenseSpdx && normalizedLicense) licenseSpdx = normalizedLicense;
      if (!sourceRevision && normalizedRevision) {
        sourceRevision = normalizedRevision;
        matchedReleaseTag = tag;
      }
    }
    if (licenseSpdx && sourceRevision) break;
  }

  return {
    ...(licenseSpdx ? { licenseSpdx } : {}),
    ...(sourceRevision ? { sourceRevision } : {}),
    ...(matchedReleaseTag ? { matchedReleaseTag } : {}),
  };
};

export const precheckCommunityPluginSubmission = async (
  input: string,
  options: PrecheckCommunityPluginSubmissionOptions = {},
): Promise<CommunityPluginSubmissionPrecheckResult> => {
  const coordinates = parseGithubRepositoryUrl(input);
  if (!coordinates) {
    throw new Error("Enter a public GitHub repository URL such as https://github.com/owner/repository.");
  }
  const request = options.request ?? window.fetch.bind(window);
  const repository = await loadGithubRepositoryManifest(coordinates.repositoryUrl, request);
  // Community submission validates theme tokens strictly so typos are caught before publication.
  parseExtensionManifest(JSON.parse(repository.manifestText) as unknown, { strictThemeTokens: true });
  const downloaded = await downloadGithubExtension(
    coordinates.repositoryUrl,
    request,
    options.downloadAssetBytes,
  );
  if (isReservedMarketplacePluginId(downloaded.manifest.id)) {
    throw new Error("Plugin ids under org.edgeever are reserved for EdgeEver.");
  }
  if (!downloaded.checksums.manifestJson) throw new Error("The GitHub release is missing manifest.json.");
  if (downloaded.manifest.type === "plugin" && !downloaded.checksums.mainJs) {
    throw new Error("The GitHub release is missing main.js.");
  }
  const manifest = downloaded.manifest;
  const candidateTags = downloaded.releaseTag
    ? [downloaded.releaseTag]
    : [`v${manifest.version}`, manifest.version];
  const metadata = await resolveSubmissionMetadataBestEffort({
    owner: coordinates.owner,
    repository: coordinates.repository,
    candidateTags,
    request,
    fetchInstanceSubmissionMetadata:
      options.fetchInstanceSubmissionMetadata
      ?? ((owner, repo, releaseTag) => api.getGithubPluginSubmissionMetadata(owner, repo, releaseTag)),
  });

  return {
    id: manifest.id,
    name: manifest.name,
    description: manifest.description?.trim() || "<Short description>",
    ...(manifest.locales && Object.keys(manifest.locales).length > 0 ? { locales: manifest.locales } : {}),
    author: manifest.author?.trim() || coordinates.owner,
    category: manifest.type === "theme" ? "Themes" : "General",
    repositoryUrl: downloaded.repositoryUrl,
    ...(metadata.licenseSpdx ? { licenseSpdx: metadata.licenseSpdx } : {}),
    ...(metadata.sourceRevision ? { sourceRevision: metadata.sourceRevision } : {}),
    releaseTag: downloaded.releaseTag ?? metadata.matchedReleaseTag ?? `v${manifest.version}`,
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
