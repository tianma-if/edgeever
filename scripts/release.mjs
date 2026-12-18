import { parseChangeIssues, validateResolvedIssues, finishResolvedIssues } from "./release-issues.mjs";
import {
  createHash,
} from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import {
  resolveAppStoreReleaseNotes,
  validateAppStoreReleaseNotes,
} from "./app-store-release-notes.mjs";
import { nativeReleaseAssetsReady } from "./check-native-release-assets.mjs";
import { planNativeRelease } from "./plan-native-release.mjs";
import {
  assertWindowsUpdateSigningKey,
  signWindowsUpdateManifest,
} from "./sign-windows-update-manifest.mjs";
import { syncReadmeContributors } from "./sync-readme-contributors.mjs";

const DEFAULT_REPOSITORY = "tianma-if/edgeever";
const VERSION_BUMPS = new Set(["patch", "minor", "major"]);
const POLL_INTERVAL_MS = 10_000;
const RUN_DISCOVERY_TIMEOUT_MS = 60_000;
const DEFAULT_CAPTURE_MAX_BUFFER = 64 * 1024 * 1024;
const MAX_ERROR_DETAIL_CHARS = 4_000;
const DRAFT_RELEASES_JQ = ".[] | select(.draft == true and .prerelease == false) | {id, draft, prerelease, tag_name, target_commitish, body} | tojson";
export const RELEASE_WORKFLOWS = {
  desktop: "desktop-build.yml",
  mobile: "mobile-build.yml",
  androidPlaySignature: "android-play-signature-audit.yml",
  storeDelivery: "store-delivery.yml",
  extension: "extension-store.yml",
  docker: "docker-image.yml",
  demo: "deploy-demo.yml",
  timings: "release-timings.yml",
};

export const RELEASE_VALIDATIONS = [
  { label: "Project regression tests", args: ["run", "test"] },
  { label: "Web typecheck", args: ["run", "typecheck"] },
  { label: "Mobile typecheck", args: ["run", "typecheck:mobile"] },
  { label: "Web build", args: ["run", "build:web"] },
];

const usage = `Usage:
  bun run release -- \\
    --bump patch \\
    --issue-title "Release issue title" \\
    --label bug \\
    --change-en "English user-facing change" \\
    --change-zh "中文用户更新说明" \\
    --change-locale "ja:日本語のユーザー向け説明" \\
    --change-commit "abcdef1" \\
    --change-issue "123:en"

Repeat --change-en, --change-zh, --change-locale ja:, --change-commit, and --change-issue for multiple paired release bullets.
Use comma-separated SHAs when one bullet covers multiple commits. Every other
commit requires --ignore-commit "abcdef1:reason".

Options:
  --bump <level>            Required version bump: patch, minor, or major
  --repository <owner/name>  GitHub repository (default: ${DEFAULT_REPOSITORY})
  --issue-title <title>      Required umbrella Issue title
  --label <label>            Required Issue label; may be repeated
  --change-en <text>         Required English release bullet; may be repeated
  --change-zh <text>         Required Chinese release bullet; may be repeated
  --change-locale <tag:text> Required Japanese bullet as ja: or ja-JP:; other locales optional
  --ios-change-* <text>      Optional App Store-only What's New (--ios-change-en/zh/locale ja:)
  --change-issue <ids>      Required per change: resolved Issue numbers with en/zh language (123:en,456:zh), or none
  --finish-issues <tag>     Retry Issue follow-up for an already published, audited Release
  --change-commit <sha,...>  Commits covered by the corresponding bilingual bullet
  --ignore-commit <sha:why>  Explicitly exclude a non-user-facing commit; may be repeated
  --contributor <username>   Credit a contributor to this release; optional, may be repeated
  --install-desktop          Install and launch the final DMG after publication
  --dry-run                  Print the plan and generated notes without mutations
  --help                     Show this help
`;

export const parseReleaseArgs = (argv) => {
  const options = {
    repository: DEFAULT_REPOSITORY,
    bump: "",
    issueTitle: "",
    labels: [],
    changesEn: [],
    changesZh: [],
    localizedChanges: [],
    iosChangesEn: [],
    iosChangesZh: [],
    iosLocalizedChanges: [],
    changeCommits: [],
    changeIssues: [],
    finishIssues: "",
    ignoredCommits: [],
    contributors: [],
    installDesktop: false,
    dryRun: false,
    help: false,
  };

  const valueOptions = new Map([
    ["--repository", "repository"],
    ["--bump", "bump"],
    ["--issue-title", "issueTitle"],
    ["--label", "labels"],
    ["--change-en", "changesEn"],
    ["--change-zh", "changesZh"],
    ["--change-locale", "localizedChanges"],
    ["--ios-change-en", "iosChangesEn"],
    ["--ios-change-zh", "iosChangesZh"],
    ["--ios-change-locale", "iosLocalizedChanges"],
    ["--change-commit", "changeCommits"],
    ["--change-issue", "changeIssues"],
    ["--finish-issues", "finishIssues"],
    ["--ignore-commit", "ignoredCommits"],
    ["--contributor", "contributors"],
  ]);

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--install-desktop") {
      options.installDesktop = true;
      continue;
    }
    if (argument === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (argument === "--help") {
      options.help = true;
      continue;
    }

    const key = valueOptions.get(argument);
    if (!key) {
      throw new Error(`Unknown option: ${argument}`);
    }
    const value = argv[index + 1]?.trim();
    if (!value || value.startsWith("--")) {
      throw new Error(`${argument} requires a value.`);
    }
    index += 1;
    if (Array.isArray(options[key])) {
      options[key].push(value);
    } else {
      options[key] = value;
    }
  }

  if (options.help) {
    return options;
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repository)) {
    throw new Error("--repository must use owner/name format.");
  }
  if (options.finishIssues) {
    buildReleaseTitle(options.finishIssues);
    if (argv.some((arg) => arg.startsWith("--") && !["--finish-issues", "--repository", "--dry-run"].includes(arg))) {
      throw new Error("--finish-issues only accepts --repository and --dry-run.");
    }
    return options;
  }
  if (!VERSION_BUMPS.has(options.bump)) {
    throw new Error("--bump must be patch, minor, or major.");
  }
  if (!options.issueTitle) {
    throw new Error("--issue-title is required.");
  }
  if (options.labels.length === 0) {
    throw new Error("At least one --label is required.");
  }
  if (options.changesEn.length === 0 || options.changesZh.length === 0) {
    throw new Error("At least one --change-en and --change-zh are required.");
  }
  if (options.changesEn.length !== options.changesZh.length) {
    throw new Error("--change-en and --change-zh must have the same count.");
  }
  if (options.changesEn.length !== options.changeCommits.length) {
    throw new Error("Each bilingual change requires one corresponding --change-commit value.");
  }
  const parseLocalizedChanges = (rawEntries, expectedCount, flagPrefix) => {
    const map = {};
    for (const value of rawEntries) {
      const separator = value.indexOf(":");
      const locale = separator === -1 ? "" : value.slice(0, separator).trim();
      const change = separator === -1 ? "" : value.slice(separator + 1).trim();
      if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(locale) || !change) {
        throw new Error(`${flagPrefix}-locale must use "<locale>:<user-facing change>".`);
      }
      if (["en-us", "zh-cn", "zh-hans"].includes(locale.toLowerCase())) {
        throw new Error(`Use ${flagPrefix}-en and ${flagPrefix}-zh for en-US and zh-CN changes.`);
      }
      (map[locale] ??= []).push(change);
    }
    for (const [locale, changes] of Object.entries(map)) {
      if (changes.length !== expectedCount) {
        throw new Error(`${flagPrefix}-locale ${locale} must provide one translation for every release change.`);
      }
    }
    if (!map.ja && !map["ja-JP"]) {
      throw new Error(
        `${flagPrefix}-locale ja is required because the App Store listing includes Japanese What's New.`,
      );
    }
    return map;
  };
  const localizedChanges = parseLocalizedChanges(
    options.localizedChanges,
    options.changesEn.length,
    "--change",
  );
  const hasIosOverrides =
    options.iosChangesEn.length > 0 ||
    options.iosChangesZh.length > 0 ||
    options.iosLocalizedChanges.length > 0;
  let iosLocalizedChanges = {};
  if (hasIosOverrides) {
    if (options.iosChangesEn.length === 0 || options.iosChangesEn.length !== options.iosChangesZh.length) {
      throw new Error("--ios-change-en and --ios-change-zh must be non-empty and have the same count.");
    }
    iosLocalizedChanges = parseLocalizedChanges(
      options.iosLocalizedChanges,
      options.iosChangesEn.length,
      "--ios-change",
    );
    validateAppStoreReleaseNotes({
      "en-US": options.iosChangesEn.join("\n"),
      "zh-Hans": options.iosChangesZh.join("\n"),
      ja: (iosLocalizedChanges.ja ?? iosLocalizedChanges["ja-JP"]).join("\n"),
    });
  }
  options.resolvedIssues = parseChangeIssues(options.changeIssues, options.changesEn.length);
  options.localizedChanges = localizedChanges;
  options.iosLocalizedChanges = iosLocalizedChanges;
  options.contributors = normalizeContributors(options.contributors);
  return options;
};

const normalizeContributors = (contributors) => {
  const unique = new Map();
  for (const value of contributors) {
    const username = value.trim().replace(/^@/, "");
    if (!/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(username)) {
      throw new Error(`Invalid --contributor GitHub username: ${value}`);
    }
    const key = username.toLowerCase();
    if (!unique.has(key)) unique.set(key, username);
  }
  return [...unique.values()];
};

const RELEASE_COMMIT_PATTERN = /^chore: release v\d+\.\d+\.\d+ \[skip ci\]$/;
const COMMIT_REF_PATTERN = /^[0-9a-f]{7,40}$/i;

const parseCommitRefs = (value, option) => {
  const refs = value.split(",").map((item) => item.trim()).filter(Boolean);
  if (refs.length === 0 || refs.some((ref) => !COMMIT_REF_PATTERN.test(ref))) {
    throw new Error(`${option} must contain comma-separated commit SHAs with 7 to 40 hexadecimal characters.`);
  }
  return refs;
};

const resolveCommitRef = (ref, commits, option) => {
  const matches = commits.filter((commit) => commit.sha.toLowerCase().startsWith(ref.toLowerCase()));
  if (matches.length === 0) {
    throw new Error(`${option} references ${ref}, which is not in the release commit range.`);
  }
  if (matches.length > 1) {
    throw new Error(`${option} commit ${ref} is ambiguous; use a longer SHA.`);
  }
  return matches[0];
};

export const auditReleaseCommitCoverage = ({ commits, changeCommits, ignoredCommits }) => {
  const mappings = changeCommits.map((value, index) => ({
    changeIndex: index,
    commits: parseCommitRefs(value, "--change-commit").map((ref) =>
      resolveCommitRef(ref, commits, "--change-commit")
    ),
  }));
  const coveredShas = new Set(mappings.flatMap((mapping) =>
    mapping.commits.map((commit) => commit.sha)
  ));
  const ignored = ignoredCommits.map((value) => {
    const separator = value.indexOf(":");
    const ref = separator === -1 ? "" : value.slice(0, separator).trim();
    const reason = separator === -1 ? "" : value.slice(separator + 1).trim();
    if (!COMMIT_REF_PATTERN.test(ref) || !reason) {
      throw new Error('--ignore-commit must use "<commit-sha>:<reason>".');
    }
    const commit = resolveCommitRef(ref, commits, "--ignore-commit");
    if (coveredShas.has(commit.sha)) {
      throw new Error(`Commit ${ref} cannot be both covered and ignored.`);
    }
    return { commit, reason };
  });
  const ignoredShas = new Set(ignored.map(({ commit }) => commit.sha));
  if (ignoredShas.size !== ignored.length) {
    throw new Error("A commit may only be ignored once.");
  }

  const automatic = commits
    .filter((commit) => RELEASE_COMMIT_PATTERN.test(commit.subject))
    .map((commit) => ({ commit, reason: "release automation commit" }));
  const automaticShas = new Set(automatic.map(({ commit }) => commit.sha));
  const uncovered = commits.filter((commit) =>
    !coveredShas.has(commit.sha) && !ignoredShas.has(commit.sha) && !automaticShas.has(commit.sha)
  );
  if (uncovered.length > 0) {
    throw new Error([
      "Release notes do not account for every commit since the previous Release:",
      ...uncovered.map((commit) => `- ${commit.sha.slice(0, 8)} ${commit.subject}`),
      'Cover each commit with --change-commit, or use --ignore-commit "<sha>:<reason>".',
    ].join("\n"));
  }

  return { mappings, ignored: [...ignored, ...automatic] };
};

export const nextVersion = (version, bump) => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) {
    throw new Error(`Expected a stable X.Y.Z version, received: ${version}`);
  }
  if (!VERSION_BUMPS.has(bump)) {
    throw new Error(`Expected patch, minor, or major bump, received: ${bump}`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
};

export const resolveReleaseVersion = ({
  previousVersion,
  packageVersion,
  bump,
  headSha,
  draftCandidate = null,
  draftTargetIsAncestor = false,
}) => {
  const expectedNextVersion = nextVersion(previousVersion, bump);
  if (packageVersion === previousVersion) {
    return {
      releaseVersion: expectedNextVersion,
      releaseBaseTag: `v${previousVersion}`,
      resumedDraft: null,
      withdrawnDraft: null,
    };
  }

  if (
    !draftCandidate ||
    draftCandidate.tagName !== `v${packageVersion}` ||
    !draftCandidate.isDraft ||
    draftCandidate.isPrerelease
  ) {
    throw new Error(
      `package.json version ${packageVersion} must match ${previousVersion}, or a compatible stable Draft.`,
    );
  }

  if (draftCandidate.targetCommitish === headSha) {
    const expectedParts = expectedNextVersion.split(".").map(Number);
    const packageParts = packageVersion.split(".").map(Number);
    const bumpIndex = { major: 0, minor: 1, patch: 2 }[bump];
    // Replacement Drafts reserve prior failed versions. They remain resumable
    // when repeated bumps at the explicitly requested level reach this version.
    const compatibleVersion = packageParts.length === 3 && packageParts.every((part, index) =>
      Number.isInteger(part) && (index === bumpIndex
        ? part >= expectedParts[index]
        : part === expectedParts[index])
    );
    if (!compatibleVersion) {
      throw new Error(
        `${draftCandidate.tagName} cannot resume because --bump ${bump} expects v${expectedNextVersion}.`,
      );
    }
    return {
      releaseVersion: packageVersion,
      releaseBaseTag: `v${previousVersion}`,
      resumedDraft: draftCandidate,
      withdrawnDraft: null,
    };
  }

  if (!draftTargetIsAncestor) {
    throw new Error(
      `${draftCandidate.tagName} is not compatible with the current HEAD or its history.`,
    );
  }

  return {
    releaseVersion: nextVersion(packageVersion, bump),
    // A withdrawn release does not become the audit baseline. Keep the latest
    // published release as the source for commit coverage, changed-file plans,
    // and reusable native assets so the replacement release stays cumulative.
    releaseBaseTag: `v${previousVersion}`,
    resumedDraft: null,
    withdrawnDraft: draftCandidate,
  };
};

export const buildReleaseTitle = (tag) => {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(`Expected a stable vX.Y.Z tag, received: ${tag}`);
  }
  return tag;
};

const parseStableReleaseSemver = (tag) => {
  const match = String(tag ?? "").match(/^v(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

const compareStableReleaseTags = (leftTag, rightTag) => {
  const left = parseStableReleaseSemver(leftTag);
  const right = parseStableReleaseSemver(rightTag);
  if (!left || !right) return null;
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
};

export const extractTrackingIssueNumber = (body) => {
  const match = String(body ?? "").match(/Related Issue: #(\d+)/);
  if (!match) return null;
  const issueNumber = Number(match[1]);
  return Number.isInteger(issueNumber) && issueNumber > 0 ? issueNumber : null;
};

export const findSupersededDraftReleases = ({
  releases = [],
  previousTag,
  publishedTag,
  publishedSha,
  trackingIssueNumber,
  isAncestor,
}) => {
  if (!parseStableReleaseSemver(previousTag) || !parseStableReleaseSemver(publishedTag)) {
    return [];
  }
  if (!/^[0-9a-f]{40}$/i.test(String(publishedSha ?? ""))) {
    return [];
  }

  const superseded = [];
  for (const candidate of releases) {
    const isDraft = Boolean(candidate?.draft ?? candidate?.isDraft);
    const isPrerelease = Boolean(candidate?.prerelease ?? candidate?.isPrerelease);
    const tagName = String(candidate?.tag_name ?? candidate?.tagName ?? "");
    const targetCommitish = String(candidate?.target_commitish ?? candidate?.targetCommitish ?? "");
    const id = candidate?.id;
    if (!isDraft || isPrerelease || id == null) continue;
    if (!parseStableReleaseSemver(tagName) || tagName === publishedTag) continue;

    const afterPrevious = compareStableReleaseTags(tagName, previousTag);
    const beforePublished = compareStableReleaseTags(tagName, publishedTag);
    if (afterPrevious == null || beforePublished == null || afterPrevious <= 0 || beforePublished >= 0) {
      continue;
    }

    if (!/^[0-9a-f]{40}$/i.test(targetCommitish) || targetCommitish === publishedSha) continue;
    if (!isAncestor(previousTag, targetCommitish) || !isAncestor(targetCommitish, publishedSha)) {
      continue;
    }

    const draftIssueNumber = extractTrackingIssueNumber(candidate?.body);
    if (!draftIssueNumber || draftIssueNumber === trackingIssueNumber) continue;

    superseded.push({
      id,
      tagName,
      targetCommitish,
      issueNumber: draftIssueNumber,
    });
  }

  return superseded.sort((left, right) => compareStableReleaseTags(left.tagName, right.tagName) ?? 0);
};

export const cleanupSupersededDraftReleases = ({
  previousTag,
  publishedTag,
  publishedUrl,
  publishedSha,
  trackingIssueNumber,
  listReleases,
  deleteRelease,
  isAncestor,
  issueClient: client,
  log = console.log,
  warn = console.warn,
}) => {
  const result = { deletedDrafts: [], closedIssues: [], errors: [] };
  let releases;
  try {
    releases = listReleases();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    result.errors.push(`list releases: ${message}`);
    warn(`[release] failed to list Draft releases for superseded cleanup: ${message}`);
    return result;
  }

  const superseded = findSupersededDraftReleases({
    releases,
    previousTag,
    publishedTag,
    publishedSha,
    trackingIssueNumber,
    isAncestor,
  });

  for (const item of superseded) {
    try {
      deleteRelease(item.id);
      result.deletedDrafts.push(item.tagName);
      log(`[release] deleted superseded Draft ${item.tagName}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`delete Draft ${item.tagName}: ${message}`);
      warn(`[release] failed to delete superseded Draft ${item.tagName}: ${message}`);
    }

    try {
      const issue = client.getIssue(item.issueNumber);
      if (!issue || issue.pull_request || issue.state !== "open") continue;
      const marker = `<!-- edgeever-superseded-draft:${publishedTag}:${item.tagName} -->`;
      const comments = client.listComments(item.issueNumber) ?? [];
      if (!comments.some((comment) => String(comment?.body ?? "").includes(marker))) {
        const body = [
          marker,
          `Superseded by [${publishedTag}](${publishedUrl}) (#${trackingIssueNumber}). The withdrawn ${item.tagName} draft release has been removed.`,
        ].join("\n");
        client.comment(item.issueNumber, body);
      }
      client.close(item.issueNumber, "not_planned");
      result.closedIssues.push(item.issueNumber);
      log(`[release] closed superseded Issue #${item.issueNumber} (${item.tagName})`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`close Issue #${item.issueNumber}: ${message}`);
      warn(`[release] failed to close superseded Issue #${item.issueNumber} (${item.tagName}): ${message}`);
    }
  }

  return result;
};

export const buildIssueBody = ({ changesEn, changesZh, commitCoverageAudit, changeIssues = [] }) => [
  "## Summary",
  "",
  ...changesEn.map((change) => `- ${change}`),
  "",
  "## 中文说明",
  "",
  ...changesZh.map((change) => `- ${change}`),
  "",
  ...(commitCoverageAudit ? [
    "## Commit coverage audit",
    "",
    ...commitCoverageAudit.mappings.map((mapping) =>
      `- Change ${mapping.changeIndex + 1}: ${mapping.commits.map((commit) => `\`${commit.sha.slice(0, 8)}\``).join(", ")}`
    ),
    ...commitCoverageAudit.ignored.map(({ commit, reason }) =>
      `- Excluded \`${commit.sha.slice(0, 8)}\`: ${reason}`
    ),
    "",
  ] : []),
  ...(changeIssues.length ? ["## Resolved Issues per change", "", ...changeIssues.map((issues, index) => `- Change ${index + 1}: ${issues}`), ""] : []),
  "## Acceptance criteria",
  "",
  "- Required type checks, Web build, and native release planning tests pass.",
  "- The Draft Release contains audited macOS arm64/x64 DMGs, an unsigned Windows x64 Preview with an independently signed update manifest, a Linux x64 AppImage Preview with verified updater metadata, checksum, and cross-version installation, and a Play-signed Android arm64 APK.",
  "- Post-publication native asset audits pass.",
].join("\n");

export const buildReleaseNotes = ({
  changesEn,
  changesZh,
  issueNumber,
  contributors = [],
  resolvedIssues = [],
}) => [
  "## 主要更新",
  "",
  ...changesZh.map((change) => `- ${change}`),
  "",
  `关联 Issue：${[issueNumber, ...resolvedIssues.map((issue) => issue.number)].map((number) => `#${number}`).join(", ")}`,
  "",
  "## Key Changes",
  "",
  ...changesEn.map((change) => `- ${change}`),
  "",
  `Related Issue: ${[issueNumber, ...resolvedIssues.map((issue) => issue.number)].map((number) => `#${number}`).join(", ")}`,
  "",
  ...(contributors.length ? [
    `贡献者 / Contributors：${normalizeContributors(contributors).map((username) => `@${username}`).join(" ")}`,
    "",
  ] : []),
].join("\n");

export const buildReleaseSummary = ({
  version,
  changesEn,
  changesZh,
  localizedChanges = {},
  appStoreChangesEn = [],
  appStoreChangesZh = [],
  appStoreLocalizedChanges = {},
}) => ({
  version,
  changes: {
    "en-US": [...changesEn],
    "zh-CN": [...changesZh],
    ...Object.fromEntries(Object.entries(localizedChanges).map(([locale, changes]) => [locale, [...changes]])),
  },
  ...(appStoreChangesEn.length > 0
    ? {
        appStoreChanges: {
          "en-US": [...appStoreChangesEn],
          "zh-CN": [...appStoreChangesZh],
          ...Object.fromEntries(
            Object.entries(appStoreLocalizedChanges).map(([locale, changes]) => [locale, [...changes]]),
          ),
        },
      }
    : {}),
});

export const reusedAssetMatches = (previousAssets, currentAssets, name) => {
  const previous = previousAssets.find((asset) => asset.name === name);
  const current = currentAssets.find((asset) => asset.name === name);
  return Boolean(
    previous &&
    current &&
    previous.digest &&
    previous.digest === current.digest &&
    previous.size === current.size,
  );
};

export const selectPublishedDmg = (assets, arch = process.arch) => {
  if (!["arm64", "x64"].includes(arch)) {
    throw new Error(`Unsupported macOS architecture for installation: ${arch}.`);
  }
  const matches = assets.filter((asset) =>
    new RegExp(`^EdgeEver-(.+)-mac-${arch}\\.dmg$`).test(asset.name)
  );
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one macOS ${arch} DMG, found ${matches.length}.`);
  }
  const version = new RegExp(`^EdgeEver-(.+)-mac-${arch}\\.dmg$`).exec(matches[0].name)?.[1];
  if (!version || !matches[0].digest?.startsWith("sha256:")) {
    throw new Error("Published DMG is missing its version or SHA-256 digest.");
  }
  return { asset: matches[0], version };
};

const truncateErrorOutput = (value) => {
  const text = String(value ?? "").trim();
  if (text.length <= MAX_ERROR_DETAIL_CHARS) return text;
  return `${text.slice(0, MAX_ERROR_DETAIL_CHARS)}\n... [truncated ${text.length - MAX_ERROR_DETAIL_CHARS} chars]`;
};

export const runCommand = (
  executable,
  args,
  { capture = false, allowFailure = false, maxBuffer = DEFAULT_CAPTURE_MAX_BUFFER } = {},
) => {
  const result = spawnSync(executable, args, {
    cwd: resolve("."),
    encoding: "utf8",
    env: process.env,
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    ...(capture ? { maxBuffer } : {}),
  });
  if ((result.error || result.status !== 0) && !allowFailure) {
    const detail = [
      result.error ? result.error.message : "",
      truncateErrorOutput(result.stderr),
      truncateErrorOutput(result.stdout),
    ]
      .filter(Boolean)
      .join("\n")
      .trim();
    throw new Error(
      `${executable} ${args.join(" ")} exited with status ${result.status ?? 1}${detail ? `:\n${detail}` : ""}`,
    );
  }
  return capture ? String(result.stdout ?? "").trim() : result;
};

const run = runCommand;

export const parseJsonLines = (output) =>
  String(output ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));

export const listDraftReleases = ({ repository, runCommand: exec = run }) =>
  parseJsonLines(
    exec(
      "gh",
      [
        "api",
        "--paginate",
        `repos/${repository}/releases?per_page=100`,
        "--jq",
        DRAFT_RELEASES_JQ,
      ],
      { capture: true },
    ),
  );

const ghJson = (args) => JSON.parse(run("gh", args, { capture: true }));
const wait = (milliseconds) => new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));

export const runParallelValidations = async ({
  executable = process.execPath,
  validations = RELEASE_VALIDATIONS,
} = {}) => {
  console.log(`[release] running ${validations.length} validations in parallel`);
  const results = await Promise.all(
    validations.map(({ label, args }) => new Promise((resolveValidation) => {
      console.log(`[release] start: ${label}`);
      const child = spawn(executable, args, {
        cwd: resolve("."),
        env: process.env,
        stdio: "inherit",
      });
      child.on("error", (error) => resolveValidation({ label, error }));
      child.on("exit", (code, signal) => resolveValidation({ label, code, signal }));
    })),
  );
  const failures = results.filter((result) => result.error || result.code !== 0);
  if (failures.length > 0) {
    throw new Error(
      `Release validation failed: ${failures.map(({ label }) => label).join(", ")}`,
    );
  }
  console.log("[release] all parallel validations passed");
};

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

const changedFilesBetween = (baseRef, headRef) => run(
  "git",
  ["diff", "--name-only", `${baseRef}...${headRef}`],
  { capture: true },
).split("\n").filter(Boolean);

const releaseCommitsBetween = (baseRef, headRef) => run(
  "git",
  ["log", "--reverse", "--format=%H%x09%s", `${baseRef}..${headRef}`],
  { capture: true },
).split("\n").filter(Boolean).map((line) => {
  const separator = line.indexOf("\t");
  return {
    sha: line.slice(0, separator),
    subject: line.slice(separator + 1),
  };
});

const printReleaseCoverageAudit = ({ audit, changesEn }) => {
  console.log("[release] commit coverage audit:");
  for (const mapping of audit.mappings) {
    const commits = mapping.commits.map((commit) => commit.sha.slice(0, 8)).join(", ");
    console.log(`[release]   change ${mapping.changeIndex + 1} (${commits}): ${changesEn[mapping.changeIndex]}`);
  }
  for (const { commit, reason } of audit.ignored) {
    console.log(`[release]   ignored ${commit.sha.slice(0, 8)}: ${reason}`);
  }
};

const assertReleasePreconditions = ({ repository, previousTag }) => {
  if (run("git", ["branch", "--show-current"], { capture: true }) !== "main") {
    throw new Error("Releases must run directly from the main branch.");
  }
  if (run("git", ["status", "--porcelain"], { capture: true })) {
    throw new Error("The working tree must be clean before starting a release.");
  }
  run("git", ["fetch", "origin", "main", "--tags"]);
  const [behind, ahead] = run(
    "git",
    ["rev-list", "--left-right", "--count", "origin/main...main"],
    { capture: true },
  ).split(/\s+/).map(Number);
  if (behind !== 0 || ahead !== 0) {
    throw new Error("main must exactly match origin/main before starting a release.");
  }
  if (run("gh", ["auth", "status"], { allowFailure: true }).status !== 0) {
    throw new Error("GitHub CLI authentication is required.");
  }
  run("git", ["rev-parse", "--verify", `${previousTag}^{commit}`], { capture: true });
  const remote = run("gh", ["repo", "view", repository, "--json", "nameWithOwner", "--jq", ".nameWithOwner"], { capture: true });
  if (remote !== repository) {
    throw new Error(`Unable to resolve repository ${repository}.`);
  }
};

export const updateIosMarketingVersion = (contents, nextVersion) => {
  const updated = String(contents).replace(
    /^MARKETING_VERSION\s*=\s*.+$/m,
    `MARKETING_VERSION = ${nextVersion}`,
  );
  if (!new RegExp(`^MARKETING_VERSION\\s*=\\s*${nextVersion}$`, "m").test(updated)) {
    throw new Error("Unable to update apps/ios/Config/Version.xcconfig MARKETING_VERSION.");
  }
  return updated;
};

export const updateIosProjectMarketingVersion = (contents, nextVersion) => {
  const updated = String(contents).replace(
    /MARKETING_VERSION = [^;]+;/g,
    `MARKETING_VERSION = ${nextVersion};`,
  );
  const matches = updated.match(
    new RegExp(`MARKETING_VERSION = ${nextVersion.replaceAll(".", "\\.")};`, "g"),
  );
  if (!matches || matches.length < 2) {
    throw new Error(
      "Unable to update apps/ios/EdgeEver.xcodeproj/project.pbxproj MARKETING_VERSION.",
    );
  }
  return updated;
};

const updateReleaseVersions = ({
  repository = DEFAULT_REPOSITORY,
  contributors = [],
  nextVersion,
  desktopRebuild,
  mobileRebuild,
  iosRebuild,
  extensionRebuild,
  changesEn,
  changesZh,
  localizedChanges,
  appStoreChangesEn = [],
  appStoreChangesZh = [],
  appStoreLocalizedChanges = {},
}) => {
  const changedPaths = ["package.json", "release-summary.json"];
  const rootPackage = readJson("package.json");
  rootPackage.version = nextVersion;
  writeJson("package.json", rootPackage);
  writeJson("release-summary.json", buildReleaseSummary({
    version: nextVersion,
    changesEn,
    changesZh,
    localizedChanges,
    appStoreChangesEn,
    appStoreChangesZh,
    appStoreLocalizedChanges,
  }));

  try {
    const { updatedFiles } = syncReadmeContributors({
      repository,
      extraLogins: contributors,
    });
    if (updatedFiles.length > 0) {
      changedPaths.push(...updatedFiles);
      console.log(`[release] synced README contributors (${updatedFiles.join(", ")})`);
    }
  } catch (error) {
    console.warn(
      `[release] skipping README contributor sync: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (desktopRebuild) {
    const desktopPackage = readJson("apps/desktop/package.json");
    desktopPackage.version = nextVersion;
    writeJson("apps/desktop/package.json", desktopPackage);
    changedPaths.push("apps/desktop/package.json");
  }

  if (mobileRebuild) {
    const mobileConfig = readJson("apps/mobile/app.json");
    mobileConfig.expo.version = nextVersion;
    mobileConfig.expo.android.versionCode += 1;
    writeJson("apps/mobile/app.json", mobileConfig);
    changedPaths.push("apps/mobile/app.json");
  }

  if (iosRebuild) {
    const iosVersionPath = "apps/ios/Config/Version.xcconfig";
    const iosProjectPath = "apps/ios/EdgeEver.xcodeproj/project.pbxproj";
    writeFileSync(
      iosVersionPath,
      updateIosMarketingVersion(readFileSync(iosVersionPath, "utf8"), nextVersion),
    );
    writeFileSync(
      iosProjectPath,
      updateIosProjectMarketingVersion(
        readFileSync(iosProjectPath, "utf8"),
        nextVersion,
      ),
    );
    changedPaths.push(iosVersionPath, iosProjectPath);
  }

  if (extensionRebuild) {
    const extensionPackage = readJson("apps/extension/package.json");
    extensionPackage.version = nextVersion;
    writeJson("apps/extension/package.json", extensionPackage);
    changedPaths.push("apps/extension/package.json");
  }
  return changedPaths;
};

const parseRunId = (output) => {
  const match = output.match(/\/actions\/runs\/(\d+)/);
  return match ? Number(match[1]) : null;
};

export const waitForRun = async ({
  repository,
  runId,
  label,
  viewRun = () => ghJson([
    "run",
    "view",
    String(runId),
    "--repo",
    repository,
    "--json",
    "status,conclusion,url,headSha",
  ]),
  waitForNextPoll = () => wait(POLL_INTERVAL_MS),
  maxConsecutiveFailures = 5,
}) => {
  let lastStatus = "";
  let consecutiveFailures = 0;
  while (true) {
    let runView;
    try {
      runView = viewRun();
      consecutiveFailures = 0;
    } catch (error) {
      consecutiveFailures += 1;
      if (consecutiveFailures >= maxConsecutiveFailures) {
        throw error;
      }
      console.warn(
        `[release] ${label}: GitHub status check failed; retrying (${consecutiveFailures}/${maxConsecutiveFailures - 1})`,
      );
      await waitForNextPoll();
      continue;
    }
    const statusLabel = `${runView.status}${runView.conclusion ? `/${runView.conclusion}` : ""}`;
    if (statusLabel !== lastStatus) {
      console.log(`[release] ${label}: ${statusLabel} (${runView.url})`);
      lastStatus = statusLabel;
    }
    if (runView.status === "completed") {
      if (runView.conclusion !== "success") {
        throw new Error(`${label} failed: ${runView.url}`);
      }
      return runView;
    }
    await waitForNextPoll();
  }
};

const listWorkflowRuns = ({ repository, workflow, event }) => ghJson([
  "run",
  "list",
  "--repo",
  repository,
  "--workflow",
  workflow,
  "--event",
  event,
  "--limit",
  "20",
  "--json",
  "databaseId,displayTitle,headSha,createdAt,url,status,conclusion",
]);

const releaseCheckpointMarker = (tag) =>
  `<!-- edgeever-release-checkpoint:${tag}\n`;

const CHECKPOINT_RUN_FIELDS = [
  "desktopRunId",
  "mobileRunId",
  "dockerRunId",
  "storeRunId",
  "storeRecoveryRunId",
  "iosStoreRunId",
  "androidPlaySignatureRunId",
  "windowsUpdateAuditRunId",
];
const CANCELLABLE_CHECKPOINT_RUN_FIELDS = new Set([
  "desktopRunId",
  "mobileRunId",
  "dockerRunId",
  "iosStoreRunId",
  "androidPlaySignatureRunId",
  "windowsUpdateAuditRunId",
]);

export const recordCheckpointRun = (checkpoint, field, runId) => {
  if (!CHECKPOINT_RUN_FIELDS.includes(field)) {
    throw new Error(`Unsupported checkpoint Run field: ${field}`);
  }
  checkpoint[field] = Number(runId);
  checkpoint.runHistory ??= [];
  if (!checkpoint.runHistory.some((entry) => Number(entry.runId) === Number(runId))) {
    checkpoint.runHistory.push({
      field,
      runId: Number(runId),
      releaseSha: checkpoint.releaseSha,
    });
  }
  return Number(runId);
};

export const checkpointRunIds = (checkpoint) => [...new Set([
  ...(checkpoint.runHistory ?? []).map((entry) => Number(entry.runId)),
  ...CHECKPOINT_RUN_FIELDS.map((field) => Number(checkpoint[field])),
].filter((runId) => Number.isInteger(runId) && runId > 0))];

export const prepareReleaseCheckpoint = ({ storedState, releaseSha, preserveIosStoreRun = false }) => {
  if (storedState.releaseSha === releaseSha) return storedState;
  const legacyHistory = CHECKPOINT_RUN_FIELDS.flatMap((field) => {
    const runId = Number(storedState[field]);
    return Number.isInteger(runId) && runId > 0
      ? [{ field, runId, releaseSha: storedState.releaseSha ?? null }]
      : [];
  });
  const runHistory = [...(storedState.runHistory ?? []), ...legacyHistory]
    .filter((entry, index, entries) =>
      entries.findIndex((candidate) => Number(candidate.runId) === Number(entry.runId)) === index
    );
  return {
    releaseSha,
    ...(runHistory.length > 0 ? { runHistory } : {}),
    ...(storedState.playDelivery ? { playDelivery: storedState.playDelivery } : {}),
    ...(preserveIosStoreRun && storedState.iosStoreRunId
      ? { iosStoreRunId: storedState.iosStoreRunId }
      : {}),
  };
};

export const playDeliveryResumeAction = ({
  playDelivery,
  tag,
  headSha,
  mobileInputsChanged = false,
}) => {
  if (!playDelivery || playDelivery.tag !== tag) return "upload";
  if (playDelivery.releaseSha === headSha) return "verify";
  return mobileInputsChanged ? "block" : "verify";
};

export const shouldCancelSupersededRun = ({ runView, headSha }) =>
  Boolean(
    runView &&
    runView.headSha !== headSha &&
    runView.status !== "completed",
  );

export const parseReleaseCheckpoint = (body, tag) => {
  const marker = releaseCheckpointMarker(tag);
  if (!body?.startsWith(marker)) return null;
  const jsonEnd = body.lastIndexOf("\n-->");
  if (jsonEnd <= marker.length) return null;
  try {
    return JSON.parse(body.slice(marker.length, jsonEnd));
  } catch {
    return null;
  }
};

const loadReleaseCheckpoint = ({ repository, issueNumber, tag }) => {
  const comments = ghJson([
    "api",
    `repos/${repository}/issues/${issueNumber}/comments?per_page=100`,
  ]);
  const comment = comments.find(({ body }) =>
    body?.startsWith(releaseCheckpointMarker(tag)),
  );
  return {
    commentId: comment?.id ?? null,
    state: parseReleaseCheckpoint(comment?.body, tag) ?? {},
  };
};

const saveReleaseCheckpoint = ({
  repository,
  issueNumber,
  tag,
  commentId,
  state,
}) => {
  const body = `${releaseCheckpointMarker(tag)}${JSON.stringify(state)}\n-->`;
  if (commentId) {
    run("gh", [
      "api",
      "--method",
      "PATCH",
      `repos/${repository}/issues/comments/${commentId}`,
      "--raw-field",
      `body=${body}`,
    ], { capture: true });
    return commentId;
  }
  const comment = ghJson([
    "api",
    "--method",
    "POST",
    `repos/${repository}/issues/${issueNumber}/comments`,
    "--raw-field",
    `body=${body}`,
  ]);
  return comment.id;
};

const viewWorkflowRun = ({ repository, runId }) => ghJson([
  "run",
  "view",
  String(runId),
  "--repo",
  repository,
  "--json",
  "status,conclusion,url,headSha,jobs",
]);

const cancelSupersededCheckpointRuns = ({ repository, checkpoint, headSha, preserveIosStoreRun = false }) => {
  const candidates = CHECKPOINT_RUN_FIELDS.flatMap((field) => checkpoint[field]
    ? [{ field, runId: checkpoint[field] }]
    : []).filter(({ field }, index, entries) =>
    CANCELLABLE_CHECKPOINT_RUN_FIELDS.has(field) &&
    !(preserveIosStoreRun && field === "iosStoreRunId") &&
    entries.findIndex((candidate) => Number(candidate.runId) === Number(entries[index].runId)) === index
  );
  for (const { field, runId } of candidates) {
    let runView;
    try {
      runView = viewWorkflowRun({ repository, runId });
    } catch {
      console.warn(`[release] could not inspect superseded ${field} Run ${runId}; continuing`);
      continue;
    }
    if (!shouldCancelSupersededRun({ runView, headSha })) continue;
    const cancellation = run(
      "gh",
      ["run", "cancel", String(runId), "--repo", repository],
      { allowFailure: true },
    );
    if (cancellation.status === 0) {
      console.log(`[release] cancelled superseded ${field}: ${runView.url}`);
    } else {
      console.warn(`[release] superseded ${field} was no longer cancellable: ${runView.url}`);
    }
  }
};

export const signedWindowsUpdateAuditPassed = (runView) =>
  runView.jobs?.some(
    (job) => job.name === "Audit signed Windows update" && job.conclusion === "success",
  ) ?? false;

const waitForRerunStart = async ({ repository, runId }) => {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const current = viewWorkflowRun({ repository, runId });
    if (current.status !== "completed" || current.conclusion === "success") return;
    await wait(2_000);
  }
  throw new Error(`Timed out waiting for rerun ${runId} to start.`);
};

export const draftRunResumeAction = ({ runId, runView, headSha }) => {
  if (!runId || !runView || runView.headSha !== headSha) return "dispatch";
  if (runView.status === "completed" && runView.conclusion !== "success") {
    return "rerun";
  }
  return "reuse";
};

const resumeDraftWorkflowRun = async ({ repository, runId, headSha, label }) => {
  if (!runId) return null;
  const existing = viewWorkflowRun({ repository, runId });
  const action = draftRunResumeAction({ runId, runView: existing, headSha });
  if (action === "dispatch") return null;
  if (action === "rerun") {
    console.log(`[release] rerunning failed ${label}: ${existing.url}`);
    run("gh", [
      "run",
      "rerun",
      String(runId),
      "--repo",
      repository,
      "--failed",
    ]);
    await waitForRerunStart({ repository, runId });
  } else {
    console.log(`[release] reusing ${label}: ${existing.url}`);
  }
  return Number(runId);
};

export const playDeliveryFailureStrategy = (runView) => {
  const androidJob = runView.jobs?.find(
    (job) => job.name === "Deliver Google Play",
  );
  const uploadStep = androidJob?.steps?.find(
    (step) => step.name === "Upload bundle to Google Play",
  );
  if (!uploadStep || ["skipped", null, undefined].includes(uploadStep.conclusion)) {
    return "rerun";
  }
  return "recover";
};

const dispatchReleaseWorkflow = async ({
  repository,
  workflow,
  tag,
  headSha,
  inputs = { release_tag: tag },
}) => {
  const existingRunIds = new Set(
    listWorkflowRuns({
      repository,
      workflow,
      event: "workflow_dispatch",
    }).map((candidate) => candidate.databaseId),
  );
  const dispatchedAt = Date.now();
  const output = run("gh", [
    "workflow",
    "run",
    workflow,
    "--repo",
    repository,
    "--ref",
    "main",
    ...Object.entries(inputs).flatMap(([key, value]) => [
      "-f",
      `${key}=${value}`,
    ]),
  ], { capture: true });
  const returnedRunId = parseRunId(output);
  if (returnedRunId) {
    return returnedRunId;
  }

  const deadline = Date.now() + RUN_DISCOVERY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const match = listWorkflowRuns({
      repository,
      workflow,
      event: "workflow_dispatch",
    }).find((candidate) =>
      !existingRunIds.has(candidate.databaseId) &&
      candidate.headSha === headSha &&
      Date.parse(candidate.createdAt) >= dispatchedAt - 5_000
    );
    if (match) {
      return match.databaseId;
    }
    await wait(2_000);
  }
  throw new Error(`Timed out discovering dispatched ${workflow} run for ${tag}.`);
};

const dispatchStoreDeliveryWorkflow = ({
  repository,
  tag,
  headSha,
  recoverPlayApk = false,
  platform = "android",
  androidTrack = "production",
  iosBuildNumber = "",
}) => dispatchReleaseWorkflow({
  repository,
  workflow: RELEASE_WORKFLOWS.storeDelivery,
  tag,
  headSha,
  inputs: {
    release_tag: tag,
    platform,
    android_track: androidTrack,
    recover_play_apk: recoverPlayApk,
    ios_build_number: iosBuildNumber,
  },
});

const dispatchAndWaitForPlayRecovery = async ({
  repository,
  tag,
  headSha,
  checkpoint,
  persistCheckpoint,
}) => {
  const recoveryRunId = await dispatchStoreDeliveryWorkflow({
    repository,
    tag,
    headSha,
    recoverPlayApk: true,
  });
  recordCheckpointRun(checkpoint, "storeRecoveryRunId", recoveryRunId);
  persistCheckpoint();
  await waitForRun({
    repository,
    runId: recoveryRunId,
    label: "Recover Play-signed Draft APK",
  });
  return recoveryRunId;
};

const ensurePlayDelivery = async ({
  repository,
  tag,
  headSha,
  checkpoint,
  persistCheckpoint,
  resumeAction = "upload",
}) => {
  const recordCompletedDelivery = ({ storeRunId = null, recoveryRunId = null }) => {
    checkpoint.playDelivery = {
      tag,
      releaseSha: headSha,
      ...(storeRunId ? { storeRunId: Number(storeRunId) } : {}),
      ...(recoveryRunId ? { recoveryRunId: Number(recoveryRunId) } : {}),
    };
    persistCheckpoint();
  };

  if (resumeAction === "verify") {
    console.log(
      "[release] mobile inputs are unchanged since Play delivery; skipping upload and verifying the existing Play-signed APK",
    );
    return checkpoint.playDelivery?.recoveryRunId ?? checkpoint.playDelivery?.storeRunId ?? null;
  }

  let storeRunId = checkpoint.storeRunId;
  if (!storeRunId) {
    storeRunId = await dispatchStoreDeliveryWorkflow({
      repository,
      tag,
      headSha,
      recoverPlayApk: false,
    });
    recordCheckpointRun(checkpoint, "storeRunId", storeRunId);
    persistCheckpoint();
  } else {
    const existing = viewWorkflowRun({ repository, runId: storeRunId });
    if (existing.headSha !== headSha) {
      throw new Error("Stored Play delivery Run targets a different commit.");
    }
    console.log(`[release] reusing Google Play delivery: ${existing.url}`);
  }

  try {
    await waitForRun({
      repository,
      runId: storeRunId,
      label: "Google Play delivery",
    });
    recordCompletedDelivery({ storeRunId });
    return storeRunId;
  } catch (error) {
    const failedRun = viewWorkflowRun({ repository, runId: storeRunId });
    if (playDeliveryFailureStrategy(failedRun) === "recover") {
      console.log(
        "[release] Play upload may have completed; recovering its signed APK without re-uploading",
      );
      const recoveryRunId = await dispatchAndWaitForPlayRecovery({
        repository,
        tag,
        headSha,
        checkpoint,
        persistCheckpoint,
      });
      recordCompletedDelivery({ storeRunId, recoveryRunId });
      return storeRunId;
    }

    console.log("[release] Play upload did not start; dispatching a clean delivery retry");
    storeRunId = await dispatchStoreDeliveryWorkflow({
      repository,
      tag,
      headSha,
      recoverPlayApk: false,
    });
    recordCheckpointRun(checkpoint, "storeRunId", storeRunId);
    persistCheckpoint();
    await waitForRun({
      repository,
      runId: storeRunId,
      label: "Google Play delivery retry",
    });
    recordCompletedDelivery({ storeRunId });
    return storeRunId;
  }
};

const startIosStoreDelivery = async ({
  repository,
  tag,
  headSha,
  checkpoint,
  persistCheckpoint,
  allowPriorIosRun = false,
}) => {
  let iosStoreRunId = checkpoint.iosStoreRunId;
  if (iosStoreRunId) {
    const existing = viewWorkflowRun({ repository, runId: iosStoreRunId });
    if (existing.headSha === headSha || allowPriorIosRun) {
      if (existing.status !== "completed") {
        console.log(`[release] reusing App Store delivery: ${existing.url}`);
        return iosStoreRunId;
      }
      if (existing.conclusion === "success") {
        console.log(`[release] App Store delivery already succeeded: ${existing.url}`);
        return iosStoreRunId;
      }
      console.log(`[release] rerunning failed App Store delivery: ${existing.url}`);
      run("gh", [
        "run",
        "rerun",
        String(iosStoreRunId),
        "--repo",
        repository,
        "--failed",
      ]);
      await waitForRerunStart({ repository, runId: iosStoreRunId });
      return iosStoreRunId;
    }
  }

  iosStoreRunId = await dispatchStoreDeliveryWorkflow({
    repository,
    tag,
    headSha,
    platform: "ios",
  });
  recordCheckpointRun(checkpoint, "iosStoreRunId", iosStoreRunId);
  persistCheckpoint();
  console.log("[release] started App Store delivery");
  return iosStoreRunId;
};

const requirePlaySignedDraftApk = async ({
  repository,
  tag,
  headSha,
  checkpoint,
  persistCheckpoint,
  allowRecovery,
}) => {
  const dispatchGate = async () => {
    const runId = await dispatchReleaseWorkflow({
      repository,
      workflow: RELEASE_WORKFLOWS.androidPlaySignature,
      tag,
      headSha,
    });
    recordCheckpointRun(checkpoint, "androidPlaySignatureRunId", runId);
    persistCheckpoint();
    await waitForRun({
      repository,
      runId,
      label: "Draft Android Play signature gate",
    });
  };

  try {
    await dispatchGate();
  } catch (error) {
    if (!allowRecovery) throw error;
    console.log(
      "[release] restoring the already delivered Play-signed APK before retrying its signature gate",
    );
    await dispatchAndWaitForPlayRecovery({
      repository,
      tag,
      headSha,
      checkpoint,
      persistCheckpoint,
    });
    await dispatchGate();
  }
};

const findReleaseRun = async ({
  repository,
  workflow,
  tag,
  headSha,
  publishedAfter,
}) => {
  const deadline = Date.now() + RUN_DISCOVERY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const runs = listWorkflowRuns({ repository, workflow, event: "release" });
    const match = runs.find((candidate) =>
      candidate.displayTitle === tag &&
      candidate.headSha === headSha &&
      Date.parse(candidate.createdAt) >= publishedAfter - 5_000
    );
    if (match) {
      return match;
    }
    await wait(2_000);
  }
  throw new Error(`Timed out discovering ${workflow} for ${tag}.`);
};

const assertDraftAssets = ({
  assets,
  previousAssets,
  tag,
  version,
  desktopRebuild,
  mobileRebuild,
}) => {
  const assetNames = assets.map((asset) => asset.name);
  if (!nativeReleaseAssetsReady({
    platform: "desktop",
    rebuild: desktopRebuild,
    currentTag: tag,
    desktopVersion: version,
    assetNames,
  })) {
    throw new Error("Draft Release desktop assets are incomplete or incompatible.");
  }
  if (!nativeReleaseAssetsReady({
    platform: "mobile",
    rebuild: mobileRebuild,
    currentTag: tag,
    assetNames,
  })) {
    throw new Error("Draft Release Android assets are incomplete or incompatible.");
  }

  if (!mobileRebuild) {
    const previousApk = previousAssets.find((asset) =>
      /^edgeever-android-v.*-arm64-v8a\.apk$/.test(asset.name)
    );
    if (!previousApk || !reusedAssetMatches(previousAssets, assets, previousApk.name)) {
      throw new Error("Reused Android APK filename, size, or checksum changed.");
    }
  }
  if (!desktopRebuild) {
    const previousDesktopNames = previousAssets
      .map((asset) => asset.name)
      .filter((name) =>
        /^EdgeEver-.*-mac-(?:arm64|x64)\.(?:dmg|zip)(?:\.blockmap)?$/.test(name) ||
        /^EdgeEver-.*-windows-x64\.exe$/.test(name) ||
        /^EdgeEver-.*-linux-x64\.AppImage$/.test(name) ||
        [
          "latest-mac.yml",
          "latest.yml",
          "latest-windows.json",
          "latest-windows.json.sig",
          "SHA256SUMS-windows.txt",
          "latest-linux.yml",
          "SHA256SUMS-linux.txt",
        ].includes(name)
      );
    if (
      previousDesktopNames.length !== 17 ||
      !previousDesktopNames.every((name) =>
        reusedAssetMatches(previousAssets, assets, name)
      )
    ) {
      throw new Error("Reused desktop asset filename, size, or checksum changed.");
    }
  }
};

const signDraftWindowsUpdate = ({ repository, tag }) => {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), "edgeever-windows-update-signing-"));
  const manifestPath = join(temporaryDirectory, "latest-windows.json");
  const signaturePath = `${manifestPath}.sig`;
  try {
    run("gh", [
      "release",
      "download",
      tag,
      "--repo",
      repository,
      "--pattern",
      "latest-windows.json",
      "--dir",
      temporaryDirectory,
    ]);
    signWindowsUpdateManifest({
      manifestPath,
      signaturePath,
      privateKeyPath: process.env.EDGE_EVER_WINDOWS_UPDATE_SIGNING_KEY,
    });
    run("gh", [
      "release",
      "upload",
      tag,
      signaturePath,
      "--repo",
      repository,
      "--clobber",
    ]);
    console.log(`[release] signed Windows update manifest for ${tag}`);
  } finally {
    if (temporaryDirectory.startsWith(`${tmpdir()}${sep}edgeever-windows-update-signing-`)) {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
};

const sha256File = (path) => new Promise((resolveHash, rejectHash) => {
  const hash = createHash("sha256");
  const stream = createReadStream(path);
  stream.on("error", rejectHash);
  stream.on("data", (chunk) => hash.update(chunk));
  stream.on("end", () => resolveHash(hash.digest("hex")));
});

export const installPublishedDmg = async ({ repository, tag, assets }) => {
  if (process.platform !== "darwin") {
    throw new Error("Final DMG installation requires macOS.");
  }
  const { asset: dmg, version: nativeVersion } = selectPublishedDmg(assets);

  const temporaryDirectory = mkdtempSync(join(tmpdir(), "edgeever-release-"));
  const mountDirectory = join(temporaryDirectory, "mount");
  const dmgPath = join(temporaryDirectory, dmg.name);
  mkdirSync(mountDirectory);
  let mounted = false;
  let backupPath = "";

  try {
    run("gh", [
      "release",
      "download",
      tag,
      "--repo",
      repository,
      "--pattern",
      dmg.name,
      "--dir",
      temporaryDirectory,
    ]);
    const digest = await sha256File(dmgPath);
    if (`sha256:${digest}` !== dmg.digest) {
      throw new Error(`Downloaded DMG checksum mismatch: ${digest}`);
    }

    run("hdiutil", [
      "attach",
      dmgPath,
      "-nobrowse",
      "-readonly",
      "-mountpoint",
      mountDirectory,
    ]);
    mounted = true;
    const sourceApp = join(mountDirectory, "EdgeEver.app");
    if (!existsSync(sourceApp)) {
      throw new Error("Mounted DMG does not contain EdgeEver.app.");
    }

    run("osascript", ["-e", 'tell application "EdgeEver" to quit'], { allowFailure: true });
    await wait(2_000);
    const installedApp = "/Applications/EdgeEver.app";
    if (existsSync(installedApp)) {
      const trashDirectory = join(process.env.HOME || "", ".Trash");
      if (!trashDirectory.startsWith(`${sep}Users${sep}`)) {
        throw new Error("Could not resolve a safe Trash directory for the previous app.");
      }
      backupPath = join(trashDirectory, `EdgeEver.app.pre-${tag}`);
      if (existsSync(backupPath)) {
        backupPath = `${backupPath}.${Date.now()}`;
      }
      renameSync(installedApp, backupPath);
    }
    try {
      run("ditto", [sourceApp, installedApp]);
      const installedVersion = run(
        "defaults",
        ["read", join(installedApp, "Contents/Info.plist"), "CFBundleShortVersionString"],
        { capture: true },
      );
      if (installedVersion !== nativeVersion) {
        throw new Error(
          `Installed app version is ${installedVersion}, expected reused native version ${nativeVersion}.`,
        );
      }
      run("codesign", ["--verify", "--deep", "--strict", installedApp]);
    } catch (error) {
      if (existsSync(installedApp) && backupPath) {
        renameSync(installedApp, `${backupPath}.failed-${Date.now()}`);
      }
      if (backupPath && existsSync(backupPath)) {
        renameSync(backupPath, installedApp);
      }
      throw error;
    }
    run("open", ["-a", installedApp]);
    console.log(
      `[release] installed and launched EdgeEver ${nativeVersion} from ${tag}`,
    );
    if (backupPath) {
      console.log(`[release] previous app backup: ${backupPath}`);
    }
  } finally {
    if (mounted) {
      run("hdiutil", ["detach", mountDirectory], { allowFailure: true });
    }
    if (temporaryDirectory.startsWith(`${tmpdir()}${sep}edgeever-release-`)) {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
};

export const installReleaseDmg = async ({ repository, tag }) => {
  const published = ghJson([
    "release",
    "view",
    tag,
    "--repo",
    repository,
    "--json",
    "assets",
  ]);
  await installPublishedDmg({ repository, tag, assets: published.assets });
};

const issueClient = (repository) => ({
  getIssue: (number) => ghJson(["api", `repos/${repository}/issues/${number}`]),
  listComments: (number) => ghJson(["api", "--paginate", "--slurp", `repos/${repository}/issues/${number}/comments?per_page=100`]).flat(),
  comment: (number, body) => run("gh", ["api", "--method", "POST", `repos/${repository}/issues/${number}/comments`, "--raw-field", `body=${body}`], { capture: true }),
  close: (number, reason = "completed") => run("gh", ["api", "--method", "PATCH", `repos/${repository}/issues/${number}`, "--raw-field", "state=closed", "--raw-field", `state_reason=${reason}`], { capture: true }),
});

const retryReleaseIssues = (options) => {
  const release = ghJson(["release", "view", options.finishIssues, "--repo", options.repository, "--json", "tagName,isDraft,isPrerelease,targetCommitish,body,url"]);
  const issueNumber = Number(release.body.match(/Related Issue: #(\d+)/)?.[1]);
  if (!issueNumber) throw new Error("Release notes do not identify a tracking Issue.");
  const { state } = loadReleaseCheckpoint({ repository: options.repository, issueNumber, tag: release.tagName });
  if (!Array.isArray(state.resolvedIssues)) throw new Error("No saved resolved-Issue plan exists for this Release.");
  if (options.dryRun) {
    console.log(JSON.stringify({ tag: release.tagName, resolvedIssues: state.resolvedIssues, auditedSha: state.issueAuditedSha ?? null }));
    return;
  }
  const client = issueClient(options.repository);
  finishResolvedIssues({ release, auditedSha: state.issueAuditedSha, issues: state.resolvedIssues, client });
  finishResolvedIssues({ release, auditedSha: state.issueAuditedSha, issues: [{ number: issueNumber, language: "en" }], client });
};

const releaseMain = async (options) => {
  const latestRelease = ghJson([
    "api",
    `repos/${options.repository}/releases/latest`,
    "--jq",
    "{tagName:.tag_name,assets:[.assets[]|{name,size,digest}]}",
  ]);
  const previousTag = latestRelease.tagName;
  assertReleasePreconditions({ repository: options.repository, previousTag });

  const rootPackage = readJson("package.json");
  const previousVersion = previousTag.replace(/^v/, "");
  const headShaBeforeRelease = run("git", ["rev-parse", "HEAD"], { capture: true });
  let draftCandidate = null;
  let draftTargetIsAncestor = false;
  if (rootPackage.version !== previousVersion) {
    draftCandidate = ghJson([
      "release",
      "view",
      `v${rootPackage.version}`,
      "--repo",
      options.repository,
      "--json",
      "tagName,isDraft,isPrerelease,targetCommitish,body,assets,url",
    ]);
    if (draftCandidate.targetCommitish !== headShaBeforeRelease) {
      draftTargetIsAncestor = run(
        "git",
        ["merge-base", "--is-ancestor", draftCandidate.targetCommitish, headShaBeforeRelease],
        { allowFailure: true },
      ).status === 0;
    }
  }
  const {
    releaseVersion,
    releaseBaseTag,
    resumedDraft,
    withdrawnDraft,
  } = resolveReleaseVersion({
    previousVersion,
    packageVersion: rootPackage.version,
    bump: options.bump,
    headSha: headShaBeforeRelease,
    draftCandidate,
    draftTargetIsAncestor,
  });
  const tag = `v${releaseVersion}`;
  if (withdrawnDraft) {
    console.log(
      `[release] ${withdrawnDraft.tagName} is a withdrawn Draft; reserving that version and continuing with ${tag}.`,
    );
  }
  const changedFiles = changedFilesBetween(releaseBaseTag, headShaBeforeRelease);
  if (changedFiles.length === 0) {
    throw new Error(`There are no committed changes after ${releaseBaseTag}.`);
  }
  const releaseCommits = releaseCommitsBetween(releaseBaseTag, headShaBeforeRelease);
  const commitCoverageAudit = auditReleaseCommitCoverage({
    commits: releaseCommits,
    changeCommits: options.changeCommits,
    ignoredCommits: options.ignoredCommits,
  });
  printReleaseCoverageAudit({ audit: commitCoverageAudit, changesEn: options.changesEn });
  validateResolvedIssues(options.resolvedIssues, issueClient(options.repository).getIssue);
  console.log(`[release] resolved Issues: ${JSON.stringify(options.resolvedIssues)}`);
  const desktopPlan = planNativeRelease("desktop", changedFiles);
  const mobilePlan = planNativeRelease("mobile", changedFiles);
  const iosPlan = planNativeRelease("ios", changedFiles);
  const extensionPlan = planNativeRelease("extension", changedFiles);

  console.log(`[release] ${releaseBaseTag} -> ${tag}`);
  console.log(`[release] desktop: ${desktopPlan.rebuild ? "rebuild" : "reuse"}`);
  console.log(`[release] Android: ${mobilePlan.rebuild ? "rebuild" : "reuse"}`);
  console.log(`[release] iOS: ${iosPlan.rebuild ? "rebuild" : "reuse"}`);
  console.log(`[release] Web Clipper: ${extensionPlan.rebuild ? `submit (${releaseVersion})` : "skip"}`);

  const appStoreReleaseNotes = iosPlan.rebuild
    ? resolveAppStoreReleaseNotes(
        buildReleaseSummary({
          version: releaseVersion,
          changesEn: options.changesEn,
          changesZh: options.changesZh,
          localizedChanges: options.localizedChanges,
          appStoreChangesEn: options.iosChangesEn,
          appStoreChangesZh: options.iosChangesZh,
          appStoreLocalizedChanges: options.iosLocalizedChanges,
        }),
      )
    : null;
  if (appStoreReleaseNotes) {
    console.log(
      `[release] App Store What's New validated (${appStoreReleaseNotes.source}; Guideline 2.3.10 clean)`,
    );
  }

  if (options.dryRun) {
    console.log(buildReleaseNotes({
      changesEn: options.changesEn,
      changesZh: options.changesZh,
      localizedChanges: options.localizedChanges,
      issueNumber: 0,
      contributors: options.contributors,
      resolvedIssues: options.resolvedIssues,
    }));
    return;
  }

  if (desktopPlan.rebuild) {
    assertWindowsUpdateSigningKey({
      privateKeyPath: process.env.EDGE_EVER_WINDOWS_UPDATE_SIGNING_KEY,
    });
    console.log("[release] Windows update signing key matches the pinned desktop trust anchor");
  }

  let issueNumber;
  let releaseSha;
  if (resumedDraft) {
    const issueMatch = resumedDraft.body.match(/Related Issue: #(\d+)/);
    if (!issueMatch) {
      throw new Error(`${tag} Draft notes do not contain a Related Issue number.`);
    }
    issueNumber = Number(issueMatch[1]);
    releaseSha = headShaBeforeRelease;
    console.log(`[release] resuming existing Draft: ${resumedDraft.url}`);
  } else {
    await runParallelValidations({
      validations: [
        ...RELEASE_VALIDATIONS,
        ...(extensionPlan.rebuild
          ? [{ label: "Web Clipper build", args: ["run", "build:extension"] }]
          : []),
      ],
    });

    const issueUrl = run("gh", [
      "issue",
      "create",
      "--repo",
      options.repository,
      "--title",
      options.issueTitle,
      ...options.labels.flatMap((label) => ["--label", label]),
      "--body",
      buildIssueBody({ ...options, commitCoverageAudit }),
    ], { capture: true });
    const issueMatch = issueUrl.match(/\/issues\/(\d+)/);
    if (!issueMatch) {
      throw new Error(`Could not parse created Issue URL: ${issueUrl}`);
    }
    issueNumber = Number(issueMatch[1]);
    console.log(`[release] created Issue #${issueNumber}: ${issueUrl}`);

    const versionPaths = updateReleaseVersions({
      repository: options.repository,
      contributors: options.contributors,
      nextVersion: releaseVersion,
      desktopRebuild: desktopPlan.rebuild,
      mobileRebuild: mobilePlan.rebuild,
      iosRebuild: iosPlan.rebuild,
      extensionRebuild: extensionPlan.rebuild,
      changesEn: options.changesEn,
      changesZh: options.changesZh,
      localizedChanges: options.localizedChanges,
      appStoreChangesEn: options.iosChangesEn,
      appStoreChangesZh: options.iosChangesZh,
      appStoreLocalizedChanges: options.iosLocalizedChanges,
    });
    run("git", ["add", ...versionPaths]);
    run("git", ["diff", "--cached", "--check"]);
    run("git", ["commit", "-m", `chore: release ${tag} [skip ci]`]);
    run("git", ["push", "origin", "main"]);
    releaseSha = run("git", ["rev-parse", "HEAD"], { capture: true });

    const notes = buildReleaseNotes({
      changesEn: options.changesEn,
      changesZh: options.changesZh,
      issueNumber,
      contributors: options.contributors,
      resolvedIssues: options.resolvedIssues,
    });
    const draftUrl = run("gh", [
      "release",
      "create",
      tag,
      "--repo",
      options.repository,
      "--target",
      releaseSha,
      "--title",
      buildReleaseTitle(tag),
      "--draft",
      "--notes",
      notes,
    ], { capture: true });
    console.log(`[release] Draft created: ${draftUrl}`);
  }

  const storedCheckpoint = loadReleaseCheckpoint({
    repository: options.repository,
    issueNumber,
    tag,
  });
  if (storedCheckpoint.state.resolvedIssues && JSON.stringify(storedCheckpoint.state.resolvedIssues) !== JSON.stringify(options.resolvedIssues)) {
    throw new Error("Resolved-Issue plan differs from the saved Draft plan. Resume with the original --change-issue values.");
  }
  let checkpointCommentId = storedCheckpoint.commentId;
  const priorReleaseSha = storedCheckpoint.state.releaseSha;
  const preserveIosStoreRun = Boolean(
    storedCheckpoint.state.iosStoreRunId &&
    priorReleaseSha &&
    priorReleaseSha !== releaseSha &&
    run("git", ["merge-base", "--is-ancestor", priorReleaseSha, releaseSha], {
      allowFailure: true,
    }).status === 0 &&
    !planNativeRelease("ios", changedFilesBetween(priorReleaseSha, releaseSha)).rebuild
  );
  if (storedCheckpoint.state.releaseSha && storedCheckpoint.state.releaseSha !== releaseSha) {
    cancelSupersededCheckpointRuns({
      repository: options.repository,
      checkpoint: storedCheckpoint.state,
      headSha: releaseSha,
      preserveIosStoreRun,
    });
  }
  const checkpoint = prepareReleaseCheckpoint({
    storedState: storedCheckpoint.state,
    releaseSha,
    preserveIosStoreRun,
  });
  const persistCheckpoint = () => {
    checkpointCommentId = saveReleaseCheckpoint({
      repository: options.repository,
      issueNumber,
      tag,
      commentId: checkpointCommentId,
      state: checkpoint,
    });
  };
  checkpoint.resolvedIssues = options.resolvedIssues;
  persistCheckpoint();

  let playDeliveryAction = "upload";
  if (mobilePlan.rebuild && checkpoint.playDelivery?.tag === tag) {
    const deliveredSha = checkpoint.playDelivery.releaseSha;
    const deliveredTargetIsAncestor = run(
      "git",
      ["merge-base", "--is-ancestor", deliveredSha, releaseSha],
      { allowFailure: true },
    ).status === 0;
    if (!deliveredTargetIsAncestor) {
      throw new Error("Stored Play delivery is not an ancestor of the current Draft target.");
    }
    const mobileInputsChanged = planNativeRelease(
      "mobile",
      changedFilesBetween(deliveredSha, releaseSha),
    ).rebuild;
    playDeliveryAction = playDeliveryResumeAction({
      playDelivery: checkpoint.playDelivery,
      tag,
      headSha: releaseSha,
      mobileInputsChanged,
    });
    if (playDeliveryAction === "block") {
      throw new Error(
        "Mobile release inputs changed after this versionCode was delivered to Google Play. Withdraw this Draft and prepare a new version/versionCode instead of re-uploading the immutable Play version.",
      );
    }
  }

  const resolveDraftRun = async (field, workflow, label) => {
    const reusableRunId = resumedDraft
      ? await resumeDraftWorkflowRun({
          repository: options.repository,
          runId: checkpoint[field],
          headSha: releaseSha,
          label,
        })
      : null;
    const runId = reusableRunId ?? await dispatchReleaseWorkflow({
      repository: options.repository,
      workflow,
      tag,
      headSha: releaseSha,
    });
    recordCheckpointRun(checkpoint, field, runId);
    persistCheckpoint();
    return runId;
  };

  const [desktopRunId, mobileRunId, dockerRunId] = await Promise.all([
    resolveDraftRun("desktopRunId", RELEASE_WORKFLOWS.desktop, "Draft desktop assets"),
    resolveDraftRun("mobileRunId", RELEASE_WORKFLOWS.mobile, "Draft Android assets"),
    resolveDraftRun("dockerRunId", RELEASE_WORKFLOWS.docker, "Draft Docker image"),
  ]);

  if (iosPlan.rebuild) {
    await startIosStoreDelivery({
      repository: options.repository,
      tag,
      headSha: releaseSha,
      checkpoint,
      persistCheckpoint,
      allowPriorIosRun: preserveIosStoreRun,
    });
  }

  const androidReleaseReady = (async () => {
    await waitForRun({
      repository: options.repository,
      runId: mobileRunId,
      label: "Draft Android assets",
    });
    if (mobilePlan.rebuild) {
      await ensurePlayDelivery({
        repository: options.repository,
        tag,
        headSha: releaseSha,
        checkpoint,
        persistCheckpoint,
        resumeAction: playDeliveryAction,
      });
    }
    await requirePlaySignedDraftApk({
      repository: options.repository,
      tag,
      headSha: releaseSha,
      checkpoint,
      persistCheckpoint,
      allowRecovery: mobilePlan.rebuild,
    });
  })();

  const desktopReleaseReady = (async () => {
    await waitForRun({
      repository: options.repository,
      runId: desktopRunId,
      label: "Draft desktop assets",
    });

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (desktopPlan.rebuild) {
        signDraftWindowsUpdate({ repository: options.repository, tag });
      }
      const windowsUpdateAuditRunId = await dispatchReleaseWorkflow({
        repository: options.repository,
        workflow: RELEASE_WORKFLOWS.desktop,
        tag,
        headSha: releaseSha,
      });
      recordCheckpointRun(checkpoint, "windowsUpdateAuditRunId", windowsUpdateAuditRunId);
      persistCheckpoint();
      await waitForRun({
        repository: options.repository,
        runId: windowsUpdateAuditRunId,
        label: "Draft signed Windows update audit",
      });
      const auditRun = viewWorkflowRun({
        repository: options.repository,
        runId: windowsUpdateAuditRunId,
      });
      if (signedWindowsUpdateAuditPassed(auditRun)) break;
      if (!desktopPlan.rebuild || attempt === 3) {
        throw new Error("Draft signed Windows update workflow completed without running its audit job.");
      }
      console.log(
        "[release] desktop assets changed while preparing the signature; signing the latest manifest and retrying its audit",
      );
    }
  })();

  await Promise.all([
    desktopReleaseReady,
    waitForRun({
      repository: options.repository,
      runId: dockerRunId,
      label: "Draft Docker image",
    }),
    androidReleaseReady,
  ]);

  const draft = ghJson([
    "release",
    "view",
    tag,
    "--repo",
    options.repository,
    "--json",
    "isDraft,isPrerelease,targetCommitish,body,assets",
  ]);
  if (!draft.isDraft || draft.isPrerelease || draft.targetCommitish !== releaseSha) {
    throw new Error("Draft Release metadata does not match the release commit.");
  }
  if (draft.body.includes("\\n")) {
    throw new Error("Release notes contain a literal \\\\n sequence.");
  }
  assertDraftAssets({
    assets: draft.assets,
    previousAssets: latestRelease.assets,
    tag,
    version: releaseVersion,
    desktopRebuild: desktopPlan.rebuild,
    mobileRebuild: mobilePlan.rebuild,
  });

  const publishedAt = Date.now();
  const releaseUrl = run("gh", [
    "release",
    "edit",
    tag,
    "--repo",
    options.repository,
    "--draft=false",
    "--latest",
  ], { capture: true });
  console.log(`[release] published: ${releaseUrl}`);

  const [desktopAudit, mobileAudit, dockerAudit] = await Promise.all([
    findReleaseRun({
      repository: options.repository,
      workflow: RELEASE_WORKFLOWS.desktop,
      tag,
      headSha: releaseSha,
      publishedAfter: publishedAt,
    }),
    findReleaseRun({
      repository: options.repository,
      workflow: RELEASE_WORKFLOWS.mobile,
      tag,
      headSha: releaseSha,
      publishedAfter: publishedAt,
    }),
    findReleaseRun({
      repository: options.repository,
      workflow: RELEASE_WORKFLOWS.docker,
      tag,
      headSha: releaseSha,
      publishedAfter: publishedAt,
    }),
  ]);
  const demoRuns = listWorkflowRuns({
    repository: options.repository,
    workflow: RELEASE_WORKFLOWS.demo,
    event: "release",
  });
  const demoRun = demoRuns.find((candidate) =>
    candidate.displayTitle === tag && candidate.headSha === releaseSha
  );
  console.log(
    demoRun
      ? `[release] Demo deployment continues in background: ${demoRun.url}`
      : `[release] Demo deployment continues in background: https://github.com/${options.repository}/actions/workflows/${RELEASE_WORKFLOWS.demo}`,
  );
  if (extensionPlan.rebuild) {
    const extensionRuns = listWorkflowRuns({
      repository: options.repository,
      workflow: RELEASE_WORKFLOWS.extension,
      event: "release",
    });
    const extensionRun = extensionRuns.find((candidate) =>
      candidate.displayTitle === tag && candidate.headSha === releaseSha
    );
    console.log(
      extensionRun
        ? `[release] Web Clipper store submission continues in background: ${extensionRun.url}`
        : `[release] Web Clipper store submission continues in background: https://github.com/${options.repository}/actions/workflows/${RELEASE_WORKFLOWS.extension}`,
    );
  }

  try {
    await Promise.all([
      waitForRun({
        repository: options.repository,
        runId: desktopAudit.databaseId,
        label: "Published desktop asset audit",
      }),
      waitForRun({
        repository: options.repository,
        runId: mobileAudit.databaseId,
        label: "Published Android asset audit",
      }),
      waitForRun({
        repository: options.repository,
        runId: dockerAudit.databaseId,
        label: "Published Docker image audit",
      }),
    ]);
  } catch (error) {
    run("gh", [
      "release",
      "edit",
      tag,
      "--repo",
      options.repository,
      "--draft=true",
    ], { allowFailure: true });
    throw error;
  }

  checkpoint.issueAuditedSha = releaseSha;
  persistCheckpoint();
  finishResolvedIssues({
    release: ghJson(["release", "view", tag, "--repo", options.repository, "--json", "tagName,url,isDraft,isPrerelease,targetCommitish"]),
    auditedSha: checkpoint.issueAuditedSha,
    issues: checkpoint.resolvedIssues,
    client: issueClient(options.repository),
  });

  const timingStoreRunId =
    checkpoint.storeRecoveryRunId ??
    checkpoint.storeRunId ??
    checkpoint.playDelivery?.recoveryRunId ??
    checkpoint.playDelivery?.storeRunId;
  const timingAttemptRunIds = checkpointRunIds(checkpoint).join(",");
  const timingDispatch = run("gh", [
    "workflow",
    "run",
    RELEASE_WORKFLOWS.timings,
    "--repo",
    options.repository,
    "--ref",
    "main",
    "-f",
    `release_tag=${tag}`,
    "-f",
    `release_sha=${releaseSha}`,
    "-f",
    `issue_number=${issueNumber}`,
    "-f",
    `desktop_run_id=${desktopRunId}`,
    "-f",
    `desktop_mode=${desktopPlan.rebuild ? "rebuild" : "reuse"}`,
    "-f",
    `mobile_run_id=${mobileRunId}`,
    "-f",
    `mobile_mode=${mobilePlan.rebuild ? "rebuild" : "reuse"}`,
    "-f",
    `docker_run_id=${dockerRunId}`,
    ...(timingStoreRunId
      ? [
          "-f",
          `store_run_id=${timingStoreRunId}`,
        ]
      : []),
    ...(timingAttemptRunIds
      ? ["-f", `attempt_run_ids=${timingAttemptRunIds}`]
      : []),
  ], { allowFailure: true });
  if (timingDispatch.status === 0) {
    console.log(
      `[release] endpoint timing report continues in background: https://github.com/${options.repository}/actions/workflows/${RELEASE_WORKFLOWS.timings}`,
    );
  } else {
    console.warn("[release] failed to dispatch the non-blocking endpoint timing report");
  }
  const publishedRelease = ghJson(["release", "view", tag, "--repo", options.repository, "--json", "tagName,url,isDraft,isPrerelease,targetCommitish"]);
  finishResolvedIssues({
    release: publishedRelease,
    auditedSha: checkpoint.issueAuditedSha,
    issues: [{ number: issueNumber, language: "en" }],
    client: issueClient(options.repository),
  });
  console.log(`[release] closed Issue #${issueNumber}`);

  cleanupSupersededDraftReleases({
    previousTag: releaseBaseTag,
    publishedTag: tag,
    publishedUrl: publishedRelease.url || releaseUrl,
    publishedSha: releaseSha,
    trackingIssueNumber: issueNumber,
    listReleases: () => listDraftReleases({ repository: options.repository }),
    deleteRelease: (releaseId) => run("gh", ["api", "--method", "DELETE", `repos/${options.repository}/releases/${releaseId}`], { capture: true }),
    isAncestor: (ancestor, descendant) => run("git", ["merge-base", "--is-ancestor", ancestor, descendant], { allowFailure: true }).status === 0,
    issueClient: issueClient(options.repository),
  });

  if (iosPlan.rebuild) {
    try {
      await waitForRun({
        repository: options.repository,
        runId: checkpoint.iosStoreRunId,
        label: "App Store delivery",
      });
    } catch (error) {
      console.error(
        `[release] GitHub Release is published and Issue #${issueNumber} is closed; App Store delivery failed and must be retried with bun run publish:stores -- --release `
        + `${tag} --platform ios`,
      );
      throw error;
    }
  }

  console.log(`[release] ${tag} is complete; Demo deployment is not blocking completion`);

  if (options.installDesktop) {
    await installReleaseDmg({
      repository: options.repository,
      tag,
    });
  }
};

if (import.meta.main) {
  try {
    const options = parseReleaseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(usage);
    } else if (options.finishIssues) {
      retryReleaseIssues(options);
    } else {
      await releaseMain(options);
    }
  } catch (error) {
    console.error(`[release] failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
