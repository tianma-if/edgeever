const GITHUB_API_VERSION = "2022-11-28";
const GITHUB_METADATA_TIMEOUT_MS = 12_000;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/i;
const LICENSE_FILES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING", "COPYING.md"] as const;

const LICENSE_ALIASES: Record<string, string> = {
  "AGPL-3.0": "AGPL-3.0-only",
  "GPL-2.0": "GPL-2.0-only",
  "GPL-3.0": "GPL-3.0-only",
  "LGPL-2.1": "LGPL-2.1-only",
  "LGPL-3.0": "LGPL-3.0-only",
};

const OSI_SPDX_LICENSE_IDS = new Set([
  "0BSD",
  "AFL-3.0",
  "AGPL-3.0-only",
  "AGPL-3.0-or-later",
  "Apache-2.0",
  "Artistic-2.0",
  "BSD-1-Clause",
  "BSD-2-Clause",
  "BSD-2-Clause-Patent",
  "BSD-3-Clause",
  "BSD-3-Clause-Attribution",
  "BSL-1.0",
  "CECILL-2.1",
  "EPL-1.0",
  "EPL-2.0",
  "EUPL-1.2",
  "GPL-2.0-only",
  "GPL-2.0-or-later",
  "GPL-3.0-only",
  "GPL-3.0-or-later",
  "ISC",
  "LGPL-2.1-only",
  "LGPL-2.1-or-later",
  "LGPL-3.0-only",
  "LGPL-3.0-or-later",
  "MIT",
  "MIT-0",
  "MPL-2.0",
  "MS-PL",
  "MulanPSL-2.0",
  "NCSA",
  "OFL-1.1",
  "OSL-3.0",
  "PostgreSQL",
  "UPL-1.0",
  "Unlicense",
  "Zlib",
  "GPL-2.0",
  "GPL-3.0",
  "LGPL-2.1",
  "LGPL-3.0",
  "AGPL-3.0",
]);

const LICENSE_FINGERPRINTS: ReadonlyArray<readonly [string, string]> = [
  ["MIT", "permission is hereby granted, free of charge"],
  ["Apache-2.0", "apache license"],
  ["BSD-3-Clause", "neither the name of the copyright holder"],
  ["BSD-2-Clause", "redistribution and use in source and binary forms"],
  ["ISC", "permission to use, copy, modify, and/or distribute this software"],
  ["MPL-2.0", "mozilla public license, version 2.0"],
  ["GPL-3.0-only", "gnu general public license"],
  ["AGPL-3.0-only", "gnu affero general public license"],
  ["Unlicense", "this is free and unencumbered software released into the public domain"],
  ["0BSD", "permission to use, copy, modify, and/or distribute this software for any purpose"],
];

export interface GithubSubmissionMetadata {
  licenseSpdx: string | null;
  sourceRevision: string | null;
}

export const normalizeCommitSha = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return COMMIT_SHA_PATTERN.test(trimmed) ? trimmed.toLocaleLowerCase() : null;
};

export const canonicalizeOsiSpdxLicense = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "NOASSERTION") return null;
  const canonical = LICENSE_ALIASES[trimmed] ?? trimmed;
  return OSI_SPDX_LICENSE_IDS.has(trimmed) || OSI_SPDX_LICENSE_IDS.has(canonical) ? canonical : null;
};

export const identifyOsiLicenseText = (text: string): string | null => {
  const normalized = text.toLocaleLowerCase().replace(/\s+/g, " ");
  if (normalized.includes("gnu lesser general public license")) {
    return normalized.includes("version 2.1") ? "LGPL-2.1-only" : "LGPL-3.0-only";
  }
  if (normalized.includes("gnu general public license") && normalized.includes("version 2,")) {
    return "GPL-2.0-only";
  }
  for (const [id, marker] of LICENSE_FINGERPRINTS) {
    if (normalized.includes(marker)) return id;
  }
  return null;
};

export const parseGitUploadPackTagCommit = (body: string, releaseTag: string): string | null => {
  const directRef = `refs/tags/${releaseTag}`;
  const peeledRef = `${directRef}^{}`;
  let directSha: string | null = null;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length < 45) continue;
    const withoutPacketPrefix = /^[0-9a-f]{4}[0-9a-f]{40}\s/i.test(line) ? line.slice(4) : line;
    const match = /^([0-9a-f]{40})\s+([^\0\s]+)/i.exec(withoutPacketPrefix);
    if (!match) continue;
    const sha = match[1].toLocaleLowerCase();
    const refName = match[2];
    if (refName === peeledRef) return sha;
    if (refName === directRef) directSha = sha;
  }
  return directSha;
};

const createSignal = () => (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
  ? AbortSignal.timeout(GITHUB_METADATA_TIMEOUT_MS)
  : undefined);

const fetchGithubJson = async (
  request: typeof fetch,
  url: string,
  extraHeaders: Record<string, string>,
  credentials?: RequestCredentials,
) => {
  try {
    const response = await request(url, {
      ...(credentials ? { credentials } : {}),
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        ...extraHeaders,
      },
      signal: createSignal(),
    });
    if (!response.ok) return null;
    return await response.json() as Record<string, unknown>;
  } catch {
    return null;
  }
};

const fetchRawText = async (
  request: typeof fetch,
  url: string,
  extraHeaders: Record<string, string>,
  credentials?: RequestCredentials,
) => {
  try {
    const response = await request(url, {
      redirect: "follow",
      ...(credentials ? { credentials } : {}),
      headers: extraHeaders,
      signal: createSignal(),
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
};

export const resolveGithubSubmissionMetadata = async ({
  owner,
  repository,
  releaseTag,
  request = fetch,
  extraHeaders = {},
  credentials,
  allowGitSmartHttpFallback = false,
}: {
  owner: string;
  repository: string;
  releaseTag: string;
  request?: typeof fetch;
  extraHeaders?: Record<string, string>;
  credentials?: RequestCredentials;
  allowGitSmartHttpFallback?: boolean;
}): Promise<GithubSubmissionMetadata> => {
  const resolveSourceRevision = async (): Promise<string | null> => {
    const refBody = await fetchGithubJson(
      request,
      `https://api.github.com/repos/${owner}/${repository}/git/ref/tags/${encodeURIComponent(releaseTag)}`,
      extraHeaders,
      credentials,
    );
    const refObject = refBody?.object && typeof refBody.object === "object"
      ? (refBody.object as Record<string, unknown>)
      : null;
    if (refObject?.type === "commit") {
      const sha = normalizeCommitSha(refObject.sha);
      if (sha) return sha;
    } else if (refObject?.type === "tag") {
      const tagSha = normalizeCommitSha(refObject.sha);
      if (tagSha) {
        const tagBody = await fetchGithubJson(
          request,
          `https://api.github.com/repos/${owner}/${repository}/git/tags/${tagSha}`,
          extraHeaders,
          credentials,
        );
        const tagObject = tagBody?.object && typeof tagBody.object === "object"
          ? (tagBody.object as Record<string, unknown>)
          : null;
        if (tagObject?.type === "commit") {
          const commitSha = normalizeCommitSha(tagObject.sha);
          if (commitSha) return commitSha;
        }
      }
    }

    if (allowGitSmartHttpFallback) {
      const refsText = await fetchRawText(
        request,
        `https://github.com/${owner}/${repository}.git/info/refs?service=git-upload-pack`,
        extraHeaders,
        credentials,
      );
      if (refsText) {
        const sha = parseGitUploadPackTagCommit(refsText, releaseTag);
        if (sha) return sha;
      }
    }

    return null;
  };

  const resolveLicense = async (revisionHint: string | null): Promise<string | null> => {
    const licenseBody = await fetchGithubJson(
      request,
      `https://api.github.com/repos/${owner}/${repository}/license`,
      extraHeaders,
      credentials,
    );
    const licenseRecord = licenseBody?.license && typeof licenseBody.license === "object"
      ? (licenseBody.license as Record<string, unknown>)
      : null;
    const fromApi = canonicalizeOsiSpdxLicense(licenseRecord?.spdx_id);
    if (fromApi) return fromApi;

    const ref = revisionHint ?? "HEAD";
    for (const fileName of LICENSE_FILES) {
      const text = await fetchRawText(
        request,
        `https://raw.githubusercontent.com/${owner}/${repository}/${ref}/${fileName}`,
        extraHeaders,
        credentials,
      );
      if (!text) continue;
      const identified = identifyOsiLicenseText(text);
      if (identified) return identified;
    }

    return null;
  };

  const sourceRevision = await resolveSourceRevision();
  const licenseSpdx = await resolveLicense(sourceRevision);
  return { licenseSpdx, sourceRevision };
};
