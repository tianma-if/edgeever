import { readFileSync, writeFileSync } from "node:fs";
import { validateAppStoreReleaseNotes } from "../app-store-release-notes.mjs";
import { parseChangeIssues } from "../release-issues.mjs";
import { syncReadmeContributors } from "../sync-readme-contributors.mjs";

export const DEFAULT_REPOSITORY = "tianma-if/edgeever";
const VERSION_BUMPS = new Set(["patch", "minor", "major"]);

export const RELEASE_WORKFLOWS = {
  desktop: "desktop-build.yml",
  mobile: "mobile-build.yml",
  androidPlaySignature: "android-play-signature-audit.yml",
  storeDelivery: "store-delivery.yml",
  extension: "extension-store.yml",
  docker: "docker-image.yml",
  timings: "release-timings.yml",
};

export const RELEASE_VALIDATIONS = [
  { label: "Project regression tests", args: ["run", "test"] },
  { label: "Web typecheck", args: ["run", "typecheck"] },
  { label: "Mobile typecheck", args: ["run", "typecheck:mobile"] },
  { label: "Web build", args: ["run", "build:web"] },
];

export const usage = `Usage:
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

export const buildReleaseTitle = (tag) => {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(`Expected a stable vX.Y.Z tag, received: ${tag}`);
  }
  return tag;
};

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
  tag,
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
  ...(tag ? [`Docker 部署建议使用同版本镜像 \`ghcr.io/tianma-if/edgeever:${tag}\`。各功能的最低服务端版本要求见对应更新说明。`, ""] : []),
  `关联 Issue：${[issueNumber, ...resolvedIssues.map((issue) => issue.number)].map((number) => `#${number}`).join(", ")}`,
  "",
  "## Key Changes",
  "",
  ...changesEn.map((change) => `- ${change}`),
  "",
  ...(tag ? [`Recommended Docker image: \`ghcr.io/tianma-if/edgeever:${tag}\`. See individual changes for any minimum server version requirements.`, ""] : []),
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

export const updateIosMarketingVersion = (contents, nextVersionValue) => {
  const updated = String(contents).replace(
    /^MARKETING_VERSION\s*=\s*.+$/m,
    `MARKETING_VERSION = ${nextVersionValue}`,
  );
  if (!new RegExp(`^MARKETING_VERSION\\s*=\\s*${nextVersionValue}$`, "m").test(updated)) {
    throw new Error("Unable to update apps/ios/Config/Version.xcconfig MARKETING_VERSION.");
  }
  return updated;
};

export const updateIosProjectMarketingVersion = (contents, nextVersionValue) => {
  const updated = String(contents).replace(
    /MARKETING_VERSION = [^;]+;/g,
    `MARKETING_VERSION = ${nextVersionValue};`,
  );
  const matches = updated.match(
    new RegExp(`MARKETING_VERSION = ${nextVersionValue.replaceAll(".", "\\.")};`, "g"),
  );
  if (!matches || matches.length < 2) {
    throw new Error(
      "Unable to update apps/ios/EdgeEver.xcodeproj/project.pbxproj MARKETING_VERSION.",
    );
  }
  return updated;
};

export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
export const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

export const updateReleaseVersions = ({
  repository = DEFAULT_REPOSITORY,
  contributors = [],
  nextVersion: nextVersionValue,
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
  rootPackage.version = nextVersionValue;
  writeJson("package.json", rootPackage);
  writeJson("release-summary.json", buildReleaseSummary({
    version: nextVersionValue,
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
    desktopPackage.version = nextVersionValue;
    writeJson("apps/desktop/package.json", desktopPackage);
    changedPaths.push("apps/desktop/package.json");
  }

  if (mobileRebuild) {
    const mobileConfig = readJson("apps/mobile/app.json");
    mobileConfig.expo.version = nextVersionValue;
    mobileConfig.expo.android.versionCode += 1;
    writeJson("apps/mobile/app.json", mobileConfig);
    changedPaths.push("apps/mobile/app.json");
  }

  if (iosRebuild) {
    const iosVersionPath = "apps/ios/Config/Version.xcconfig";
    const iosProjectPath = "apps/ios/EdgeEver.xcodeproj/project.pbxproj";
    writeFileSync(
      iosVersionPath,
      updateIosMarketingVersion(readFileSync(iosVersionPath, "utf8"), nextVersionValue),
    );
    writeFileSync(
      iosProjectPath,
      updateIosProjectMarketingVersion(
        readFileSync(iosProjectPath, "utf8"),
        nextVersionValue,
      ),
    );
    changedPaths.push(iosVersionPath, iosProjectPath);
  }

  if (extensionRebuild) {
    const extensionPackage = readJson("apps/extension/package.json");
    extensionPackage.version = nextVersionValue;
    writeJson("apps/extension/package.json", extensionPackage);
    changedPaths.push("apps/extension/package.json");
  }
  return changedPaths;
};
