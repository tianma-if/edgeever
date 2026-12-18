import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  auditReleaseCommitCoverage,
  buildIssueBody,
  buildReleaseNotes,
  buildReleaseSummary,
  buildReleaseTitle,
  checkpointRunIds,
  cleanupSupersededDraftReleases,
  draftRunResumeAction,
  extractTrackingIssueNumber,
  findSupersededDraftReleases,
  listDraftReleases,
  nextVersion,
  parseJsonLines,
  parseReleaseCheckpoint,
  updateIosMarketingVersion,
  updateIosProjectMarketingVersion,
  parseReleaseArgs,
  playDeliveryResumeAction,
  playDeliveryFailureStrategy,
  prepareReleaseCheckpoint,
  recordCheckpointRun,
  RELEASE_WORKFLOWS,
  RELEASE_VALIDATIONS,
  resolveReleaseVersion,
  reusedAssetMatches,
  runCommand,
  selectPublishedDmg,
  signedWindowsUpdateAuditPassed,
  shouldCancelSupersededRun,
  waitForRun,
} from "./release.mjs";

describe("release automation", () => {
  test("prepares and audits the official Docker image with every formal release", () => {
    expect(RELEASE_WORKFLOWS.docker).toBe("docker-image.yml");
  });

  test("dispatches a unified post-release endpoint timing report", () => {
    expect(RELEASE_WORKFLOWS.timings).toBe("release-timings.yml");
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    expect(releaseSource).toContain("desktop_run_id=\${desktopRunId}");
    expect(releaseSource).toContain("mobile_run_id=\${mobileRunId}");
    expect(releaseSource).toContain("docker_run_id=\${dockerRunId}");
    expect(releaseSource).toContain("store_run_id=\${timingStoreRunId}");
    expect(releaseSource).toContain("attempt_run_ids=\${timingAttemptRunIds}");
    expect(releaseSource).toContain("endpoint timing report continues in background");
  });

  test("blocks publication until the Draft Android APK passes the Play signature gate", () => {
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    const signatureGate = releaseSource.indexOf('label: "Draft Android Play signature gate"');
    const publication = releaseSource.indexOf('"--draft=false"');

    expect(RELEASE_WORKFLOWS.androidPlaySignature).toBe("android-play-signature-audit.yml");
    expect(signatureGate).toBeGreaterThanOrEqual(0);
    expect(publication).toBeGreaterThan(signatureGate);
  });

  test("blocks publication until the offline-signed Windows update passes an independent audit", () => {
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    const signing = releaseSource.indexOf("signDraftWindowsUpdate({");
    const audit = releaseSource.indexOf('label: "Draft signed Windows update audit"');
    const publication = releaseSource.indexOf('"--draft=false"');
    expect(signing).toBeGreaterThanOrEqual(0);
    expect(audit).toBeGreaterThan(signing);
    expect(publication).toBeGreaterThan(audit);
  });

  test("requires the signed Windows audit job instead of accepting a rebuild-only workflow", () => {
    expect(signedWindowsUpdateAuditPassed({
      jobs: [{ name: "Audit signed Windows update", conclusion: "success" }],
    })).toBe(true);
    expect(signedWindowsUpdateAuditPassed({
      jobs: [
        { name: "Audit signed Windows update", conclusion: "skipped" },
        { name: "Finalize desktop release assets", conclusion: "success" },
      ],
    })).toBe(false);
  });

  test("checks the offline Windows key before creating release state", () => {
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    const releaseMain = releaseSource.indexOf("const releaseMain = async");
    const keyCheck = releaseSource.indexOf("assertWindowsUpdateSigningKey({", releaseMain);
    const issueCreation = releaseSource.indexOf('"issue",\n      "create"', releaseMain);
    expect(keyCheck).toBeGreaterThan(releaseMain);
    expect(issueCreation).toBeGreaterThan(keyCheck);
  });

  test("starts Play delivery as soon as Android preparation finishes", () => {
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    const androidReady = releaseSource.lastIndexOf("const androidReleaseReady");
    const mobileWait = releaseSource.indexOf('label: "Draft Android assets"', androidReady);
    const playDelivery = releaseSource.indexOf("await ensurePlayDelivery", androidReady);
    const allDraftGates = releaseSource.indexOf("await Promise.all", androidReady);

    expect(RELEASE_WORKFLOWS.storeDelivery).toBe("store-delivery.yml");
    expect(mobileWait).toBeGreaterThan(androidReady);
    expect(playDelivery).toBeGreaterThan(mobileWait);
    expect(playDelivery).toBeLessThan(allDraftGates);
  });

  test("starts App Store delivery from the native iOS tree without blocking GitHub publication", () => {
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    const iosPlan = releaseSource.indexOf('planNativeRelease("ios"');
    const iosDispatch = releaseSource.indexOf("startIosStoreDelivery(");
    const publication = releaseSource.indexOf('"--draft=false"');
    const iosWait = releaseSource.indexOf('label: "App Store delivery"');
    const restoreDraft = releaseSource.lastIndexOf('"--draft=true"');
    const issueClose = releaseSource.indexOf("issues: [{ number: issueNumber", publication);

    expect(iosPlan).toBeGreaterThan(0);
    expect(iosDispatch).toBeGreaterThan(iosPlan);
    expect(iosDispatch).toBeLessThan(publication);
    expect(iosWait).toBeGreaterThan(publication);
    expect(iosWait).toBeGreaterThan(restoreDraft);
    expect(issueClose).toBeGreaterThan(restoreDraft);
    expect(issueClose).toBeLessThan(iosWait);
    expect(releaseSource).toContain("is closed; App Store delivery failed");
    expect(releaseSource).toContain('platform: "ios"');
    expect(releaseSource).toContain("iosRebuild: iosPlan.rebuild");
    expect(releaseSource).toContain("updateIosMarketingVersion");
  });

  test("rewrites the iOS marketing version onto the Release tag", () => {
    expect(
      updateIosMarketingVersion(
        "// comment\nMARKETING_VERSION = 1.74.0\nCURRENT_PROJECT_VERSION = 49\n",
        "1.79.0",
      ),
    ).toContain("MARKETING_VERSION = 1.79.0");
  });

  test("keeps the generated iOS project aligned with the Release tag", () => {
    const updated = updateIosProjectMarketingVersion(
      [
        "MARKETING_VERSION = 1.79.0;",
        "MARKETING_VERSION = 1.79.0;",
      ].join("\n"),
      "1.80.0",
    );

    expect(updated.match(/MARKETING_VERSION = 1\.80\.0;/g)).toHaveLength(2);
    expect(updated).not.toContain("MARKETING_VERSION = 1.79.0;");
  });

  test("restores an exact Draft checkpoint without exposing it in Issue text", () => {
    const checkpoint = { releaseSha: "abc", desktopRunId: 123 };
    const body = `<!-- edgeever-release-checkpoint:v1.42.0\n${JSON.stringify(checkpoint)}\n-->`;
    expect(parseReleaseCheckpoint(body, "v1.42.0")).toEqual(checkpoint);
    expect(parseReleaseCheckpoint(body, "v1.42.1")).toBeNull();
    expect(parseReleaseCheckpoint("malformed", "v1.42.0")).toBeNull();
  });

  test("preserves Play delivery and Run history when a Draft target advances", () => {
    const storedState = {
      releaseSha: "old",
      desktopRunId: 11,
      storeRunId: 12,
      playDelivery: { tag: "v1.42.0", releaseSha: "old", storeRunId: 12 },
    };
    const checkpoint = prepareReleaseCheckpoint({ storedState, releaseSha: "new" });
    expect(checkpoint).toMatchObject({
      releaseSha: "new",
      playDelivery: storedState.playDelivery,
      runHistory: [
        { field: "desktopRunId", runId: 11, releaseSha: "old" },
        { field: "storeRunId", runId: 12, releaseSha: "old" },
      ],
    });
    expect(checkpoint.desktopRunId).toBeUndefined();
    recordCheckpointRun(checkpoint, "mobileRunId", 13);
    recordCheckpointRun(checkpoint, "mobileRunId", 13);
    expect(checkpointRunIds(checkpoint)).toEqual([11, 12, 13]);
  });

  test("keeps an active App Store delivery when a Draft advances without iOS changes", () => {
    const storedState = {
      releaseSha: "old",
      desktopRunId: 11,
      iosStoreRunId: 12,
    };
    const checkpoint = prepareReleaseCheckpoint({
      storedState,
      releaseSha: "new",
      preserveIosStoreRun: true,
    });
    expect(checkpoint.iosStoreRunId).toBe(12);
    expect(checkpoint.desktopRunId).toBeUndefined();
    expect(checkpoint.runHistory).toContainEqual({
      field: "iosStoreRunId",
      runId: 12,
      releaseSha: "old",
    });
  });

  test("verifies an immutable Play delivery without uploading across mobile-compatible fixes", () => {
    const playDelivery = { tag: "v1.42.0", releaseSha: "old" };
    expect(playDeliveryResumeAction({
      playDelivery,
      tag: "v1.42.0",
      headSha: "old",
    })).toBe("verify");
    expect(playDeliveryResumeAction({
      playDelivery,
      tag: "v1.42.0",
      headSha: "new",
      mobileInputsChanged: false,
    })).toBe("verify");
    expect(playDeliveryResumeAction({
      playDelivery,
      tag: "v1.42.0",
      headSha: "new",
      mobileInputsChanged: true,
    })).toBe("block");
    expect(playDeliveryResumeAction({
      playDelivery,
      tag: "v1.43.0",
      headSha: "new",
    })).toBe("upload");
  });

  test("cancels only active Runs from superseded release targets", () => {
    expect(shouldCancelSupersededRun({
      runView: { headSha: "old", status: "in_progress" },
      headSha: "new",
    })).toBe(true);
    expect(shouldCancelSupersededRun({
      runView: { headSha: "old", status: "completed" },
      headSha: "new",
    })).toBe(false);
    expect(shouldCancelSupersededRun({
      runView: { headSha: "new", status: "in_progress" },
      headSha: "new",
    })).toBe(false);
  });

  test("reuses successful Draft runs and reruns only failed ones", () => {
    const headSha = "abc";
    expect(draftRunResumeAction({
      runId: 1,
      runView: { headSha, status: "completed", conclusion: "success" },
      headSha,
    })).toBe("reuse");
    expect(draftRunResumeAction({
      runId: 2,
      runView: { headSha, status: "completed", conclusion: "failure" },
      headSha,
    })).toBe("rerun");
    expect(draftRunResumeAction({
      runId: 3,
      runView: { headSha: "different", status: "completed", conclusion: "success" },
      headSha,
    })).toBe("dispatch");
  });

  test("only retries a Play delivery when upload definitely did not start", () => {
    const run = (conclusion) => ({
      jobs: [{
        name: "Deliver Google Play",
        steps: [{ name: "Upload bundle to Google Play", conclusion }],
      }],
    });
    expect(playDeliveryFailureStrategy(run("skipped"))).toBe("rerun");
    expect(playDeliveryFailureStrategy(run("success"))).toBe("recover");
    expect(playDeliveryFailureStrategy(run("failure"))).toBe("recover");
  });

  test("runs the complete project regression suite before release", () => {
    expect(RELEASE_VALIDATIONS).toContainEqual({
      label: "Project regression tests",
      args: ["run", "test"],
    });
  });

  test("retries transient GitHub status failures while waiting for a workflow", async () => {
    let attempts = 0;
    let polls = 0;
    const result = await waitForRun({
      repository: "tianma-if/edgeever",
      runId: 123,
      label: "Draft assets",
      viewRun: () => {
        attempts += 1;
        if (attempts < 3) throw new Error("transient EOF");
        return { status: "completed", conclusion: "success", url: "https://example.test/run" };
      },
      waitForNextPoll: async () => {
        polls += 1;
      },
    });

    expect(result.conclusion).toBe("success");
    expect(attempts).toBe(3);
    expect(polls).toBe(2);
  });

  test("parses paired bilingual changes and labels", () => {
    expect(
      parseReleaseArgs([
        "--issue-title",
        "Improve release flow",
        "--bump",
        "minor",
        "--label",
        "enhancement",
        "--change-en",
        "Run checks in parallel.",
        "--change-zh",
        "并行运行检查。",
        "--change-locale",
        "ja-JP:チェックを並列実行します。",
        "--change-commit",
        "abc1234",
        "--change-issue", "none",
      ]),
    ).toMatchObject({
      issueTitle: "Improve release flow",
      bump: "minor",
      labels: ["enhancement"],
      changesEn: ["Run checks in parallel."],
      changesZh: ["并行运行检查。"],
      localizedChanges: { "ja-JP": ["チェックを並列実行します。"] },
      changeCommits: ["abc1234"],
    });
  });

  test("keeps post-release desktop installation explicitly opt-in", () => {
    expect(parseReleaseArgs([
      "--issue-title", "Release",
      "--bump", "patch",
      "--label", "maintenance",
      "--change-en", "Update the release flow.",
      "--change-zh", "更新发布流程。",
      "--change-locale", "ja:リリースフローを更新します。",
      "--change-commit", "abc1234",
      "--change-issue", "none",
    ])).toMatchObject({ installDesktop: false });
    expect(parseReleaseArgs([
      "--issue-title", "Release",
      "--bump", "patch",
      "--label", "maintenance",
      "--change-en", "Update the release flow.",
      "--change-zh", "更新发布流程。",
      "--change-locale", "ja:リリースフローを更新します。",
      "--change-commit", "abc1234",
      "--change-issue", "none",
      "--install-desktop",
    ])).toMatchObject({ installDesktop: true });
  });

  test("accepts optional contributors and deduplicates GitHub usernames", () => {
    const args = [
      "--issue-title", "Release",
      "--bump", "patch",
      "--label", "maintenance",
      "--change-en", "Update the release flow.",
      "--change-zh", "更新发布流程。",
      "--change-locale", "ja:リリースフローを更新します。",
      "--change-commit", "abc1234",
      "--change-issue", "none",
    ];
    expect(parseReleaseArgs(args).contributors).toEqual([]);
    expect(parseReleaseArgs([
      ...args,
      "--contributor", " @Alice ",
      "--contributor", "alice",
      "--contributor", "bob-smith",
    ]).contributors).toEqual(["Alice", "bob-smith"]);
    for (const username of ["alice,bob", "https://github.com/alice", "@@alice", "-alice", "alice-", "a--b", "a".repeat(40), "alice\n@bob", "bot[bot]"]) {
      expect(() => parseReleaseArgs([...args, "--contributor", username]))
        .toThrow("Invalid --contributor GitHub username");
    }
    expect(() => parseReleaseArgs([...args, "--contributor"]))
      .toThrow("--contributor requires a value");
  });

  test("requires Japanese App Store What's New", () => {
    expect(() =>
      parseReleaseArgs([
        "--issue-title",
        "Missing Japanese notes",
        "--bump",
        "patch",
        "--label",
        "bug",
        "--change-en",
        "Fix a bug.",
        "--change-zh",
        "修复问题。",
        "--change-commit",
        "abc1234",
        "--change-issue", "none",
      ]),
    ).toThrow("--change-locale ja is required");
  });

  test("accepts optional App Store What's New overrides and enforces Guideline 2.3.10", () => {
    const base = [
      "--issue-title", "Cross-platform update",
      "--bump", "minor",
      "--label", "enhancement",
      "--change-en", "Added tap-to-edit on Android and iOS.",
      "--change-zh", "Android 与 iOS 新增点击正文进入编辑开关。",
      "--change-locale", "ja:Android と iOS の設定にタップ編集を追加しました。",
      "--change-commit", "abc1234",
      "--change-issue", "none",
    ];
    expect(
      parseReleaseArgs([
        ...base,
        "--ios-change-en", "Added tap-to-edit in read view.",
        "--ios-change-zh", "阅读视图新增点击正文进入编辑开关。",
        "--ios-change-locale", "ja:閲覧画面にタップ編集を追加しました。",
      ]),
    ).toMatchObject({
      iosChangesEn: ["Added tap-to-edit in read view."],
      iosChangesZh: ["阅读视图新增点击正文进入编辑开关。"],
      iosLocalizedChanges: { ja: ["閲覧画面にタップ編集を追加しました。"] },
    });

    expect(() =>
      parseReleaseArgs([
        ...base,
        "--ios-change-en", "Added tap-to-edit on Android and iOS.",
        "--ios-change-zh", "阅读视图新增点击正文进入编辑开关。",
        "--ios-change-locale", "ja:閲覧画面にタップ編集を追加しました。",
      ]),
    ).toThrow(/Guideline 2\.3\.10/);

    expect(() =>
      parseReleaseArgs([
        ...base,
        "--ios-change-en", "Added tap-to-edit in read view.",
        "--ios-change-zh", "阅读视图新增点击正文进入编辑开关。",
      ]),
    ).toThrow("--ios-change-locale ja is required");
  });

  test("rejects mismatched bilingual changes", () => {
    expect(() =>
      parseReleaseArgs([
        "--issue-title",
        "Broken input",
        "--bump",
        "patch",
        "--label",
        "bug",
        "--change-en",
        "Only English.",
      ])
    ).toThrow("--change-en and --change-zh");
  });

  test("increments stable semantic versions", () => {
    expect(nextVersion("1.6.50", "patch")).toBe("1.6.51");
    expect(nextVersion("1.6.50", "minor")).toBe("1.7.0");
    expect(nextVersion("1.6.50", "major")).toBe("2.0.0");
    expect(() => nextVersion("1.6", "patch")).toThrow("stable X.Y.Z");
    expect(() => nextVersion("1.6.50", "automatic")).toThrow("patch, minor, or major");
  });

  test("resumes a Draft only when it matches the requested version and HEAD", () => {
    const draftCandidate = {
      tagName: "v1.17.1",
      isDraft: true,
      isPrerelease: false,
      targetCommitish: "current-head",
    };
    expect(resolveReleaseVersion({
      previousVersion: "1.17.0",
      packageVersion: "1.17.1",
      bump: "patch",
      headSha: "current-head",
      draftCandidate,
    })).toMatchObject({
      releaseVersion: "1.17.1",
      releaseBaseTag: "v1.17.0",
      resumedDraft: draftCandidate,
      withdrawnDraft: null,
    });
  });

  test("resumes replacement Drafts after earlier version numbers were reserved", () => {
    for (const [bump, packageVersion] of [["patch", "1.17.2"], ["minor", "1.19.0"], ["major", "3.0.0"]]) {
      const draftCandidate = {
        tagName: `v${packageVersion}`, isDraft: true, isPrerelease: false,
        targetCommitish: "current-head",
      };
      expect(resolveReleaseVersion({
        previousVersion: "1.17.0", packageVersion, bump,
        headSha: "current-head", draftCandidate,
      })).toMatchObject({ releaseVersion: packageVersion, resumedDraft: draftCandidate, releaseBaseTag: "v1.17.0" });
    }
    expect(() => resolveReleaseVersion({
      previousVersion: "1.17.0", packageVersion: "1.19.0", bump: "patch",
      headSha: "current-head",
      draftCandidate: { tagName: "v1.19.0", isDraft: true, isPrerelease: false, targetCommitish: "current-head" },
    })).toThrow("cannot resume");
  });

  test("reserves a withdrawn Draft version and keeps the published audit baseline", () => {
    const draftCandidate = {
      tagName: "v1.17.1",
      isDraft: true,
      isPrerelease: false,
      targetCommitish: "withdrawn-release",
    };
    expect(resolveReleaseVersion({
      previousVersion: "1.17.0",
      packageVersion: "1.17.1",
      bump: "patch",
      headSha: "current-head",
      draftCandidate,
      draftTargetIsAncestor: true,
    })).toMatchObject({
      releaseVersion: "1.17.2",
      releaseBaseTag: "v1.17.0",
      resumedDraft: null,
      withdrawnDraft: draftCandidate,
    });
  });

  test("rejects a Draft from unrelated history", () => {
    expect(() => resolveReleaseVersion({
      previousVersion: "1.17.0",
      packageVersion: "1.17.1",
      bump: "patch",
      headSha: "current-head",
      draftCandidate: {
        tagName: "v1.17.1",
        isDraft: true,
        isPrerelease: false,
        targetCommitish: "unrelated-head",
      },
      draftTargetIsAncestor: false,
    })).toThrow("current HEAD or its history");
  });

  test("uses the stable tag as the GitHub Release title", () => {
    expect(buildReleaseTitle("v1.6.55")).toBe("v1.6.55");
    expect(() => buildReleaseTitle("1.6.55")).toThrow("stable vX.Y.Z tag");
  });

  test("requires an explicit version bump", () => {
    expect(() =>
      parseReleaseArgs([
        "--issue-title",
        "Missing bump",
        "--label",
        "bug",
        "--change-en",
        "Fix a bug.",
        "--change-zh",
        "修复问题。",
        "--change-commit",
        "abc1234",
        "--change-issue", "none",
      ])
    ).toThrow("--bump must be patch, minor, or major");
  });

  test("builds concise user-facing bilingual release notes", () => {
    const notes = buildReleaseNotes({
      changesEn: ["Improve the release flow."],
      changesZh: ["优化发布流程。"],
      issueNumber: 126,
    });
    expect(notes).toContain("## 主要更新");
    expect(notes).toContain("## Key Changes");
    expect(notes).toContain("Related Issue: #126");
    expect(notes).toContain("关联 Issue：#126");
    expect(notes).not.toContain("中文说明");
    expect(notes).not.toContain("Chinese Changelog");
    expect(notes.indexOf("## 主要更新"))
      .toBeLessThan(notes.indexOf("## Key Changes"));
    expect(notes.indexOf("优化发布流程。"))
      .toBeLessThan(notes.indexOf("Improve the release flow."));
    expect(notes).not.toContain("## Verification");
    expect(notes).not.toContain("Contributors");
    expect(notes).not.toContain("## 验证");
    expect(notes).not.toContain("bun run");
    expect(notes).not.toContain("Version bump");
    expect(notes).not.toContain("release plan");
    expect(notes).not.toContain("\\n");
  });

  test("appends manually selected contributors after unchanged bilingual notes", () => {
    const options = {
      changesEn: ["Improve the release flow."],
      changesZh: ["优化发布流程。"],
      issueNumber: 126,
    };
    const original = buildReleaseNotes(options);
    expect(buildReleaseNotes({ ...options, contributors: [] })).toBe(original);
    expect(buildReleaseNotes({
      ...options,
      contributors: ["@Alice", "alice", "bob-smith"],
    })).toBe(`${original}\n贡献者 / Contributors：@Alice @bob-smith\n`);
    expect(() => buildReleaseNotes({ ...options, contributors: ["alice\n@bob"] }))
      .toThrow("Invalid --contributor GitHub username");
  });

  test("builds the in-app summary from the same bilingual release changes", () => {
    expect(buildReleaseSummary({
      version: "1.6.55",
      changesEn: ["Improve the release flow."],
      changesZh: ["优化发布流程。"],
      localizedChanges: { "ja-JP": ["リリースフローを改善します。"] },
    })).toEqual({
      version: "1.6.55",
      changes: {
        "en-US": ["Improve the release flow."],
        "zh-CN": ["优化发布流程。"],
        "ja-JP": ["リリースフローを改善します。"],
      },
    });
  });

  test("includes dedicated appStoreChanges in release summary only when provided", () => {
    expect(buildReleaseSummary({
      version: "2.57.0",
      changesEn: ["Added tap-to-edit on Android and iOS."],
      changesZh: ["Android 与 iOS 新增点击正文编辑。"],
      localizedChanges: { ja: ["Android と iOS にタップ編集を追加しました。"] },
      appStoreChangesEn: ["Added tap-to-edit in read view."],
      appStoreChangesZh: ["阅读视图新增点击正文进入编辑。"],
      appStoreLocalizedChanges: { ja: ["閲覧画面にタップ編集を追加しました。"] },
    })).toEqual({
      version: "2.57.0",
      changes: {
        "en-US": ["Added tap-to-edit on Android and iOS."],
        "zh-CN": ["Android 与 iOS 新增点击正文编辑。"],
        ja: ["Android と iOS にタップ編集を追加しました。"],
      },
      appStoreChanges: {
        "en-US": ["Added tap-to-edit in read view."],
        "zh-CN": ["阅读视图新增点击正文进入编辑。"],
        ja: ["閲覧画面にタップ編集を追加しました。"],
      },
    });
  });

  test("validates iOS App Store What's New before dry-run exit or repository mutations", () => {
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    const resolveCall = releaseSource.indexOf("const appStoreReleaseNotes = iosPlan.rebuild");
    const dryRunBranch = releaseSource.indexOf("if (options.dryRun) {", resolveCall);
    expect(resolveCall).toBeGreaterThanOrEqual(0);
    expect(dryRunBranch).toBeGreaterThan(resolveCall);
  });

  test("persists localized in-app release changes when preparing versions", () => {
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    const updateCall = releaseSource.indexOf("const versionPaths = updateReleaseVersions({");
    const localizedChanges = releaseSource.indexOf(
      "localizedChanges: options.localizedChanges",
      updateCall,
    );
    const updateCallEnd = releaseSource.indexOf("});", updateCall);
    expect(updateCall).toBeGreaterThanOrEqual(0);
    expect(localizedChanges).toBeGreaterThan(updateCall);
    expect(localizedChanges).toBeLessThan(updateCallEnd);
  });

  test("builds a bilingual umbrella Issue", () => {
    const body = buildIssueBody({
      changesEn: ["Parallel checks."],
      changesZh: ["并行检查。"],
      commitCoverageAudit: {
        mappings: [{
          changeIndex: 0,
          commits: [{ sha: "aaaaaaaa11111111111111111111111111111111" }],
        }],
        ignored: [{
          commit: { sha: "bbbbbbbb22222222222222222222222222222222" },
          reason: "test-only coverage",
        }],
      },
    });
    expect(body).toContain("## Summary");
    expect(body).toContain("- Parallel checks.");
    expect(body).toContain("## 中文说明");
    expect(body).toContain("- 并行检查。");
    expect(body).toContain("## Commit coverage audit");
    expect(body).toContain("Play-signed Android arm64 APK");
    expect(body).toContain("unsigned Windows x64 Preview");
    expect(body).toContain("Linux x64 AppImage Preview");
    expect(body).toContain("- Change 1: `aaaaaaaa`");
    expect(body).toContain("- Excluded `bbbbbbbb`: test-only coverage");
  });

  test("requires every bilingual change to map to commits", () => {
    expect(() =>
      parseReleaseArgs([
        "--issue-title",
        "Missing commit mapping",
        "--bump",
        "patch",
        "--label",
        "bug",
        "--change-en",
        "Fix a bug.",
        "--change-zh",
        "修复问题。",
      ])
    ).toThrow("--change-commit");
  });

  test("audits complete commit coverage across changes and explicit ignores", () => {
    const commits = [
      { sha: "aaaaaaaa11111111111111111111111111111111", subject: "feat: add resource actions" },
      { sha: "bbbbbbbb22222222222222222222222222222222", subject: "test: cover resource actions" },
      { sha: "cccccccc33333333333333333333333333333333", subject: "fix: stabilize editor" },
    ];
    const audit = auditReleaseCommitCoverage({
      commits,
      changeCommits: ["aaaaaaaa,cccccccc"],
      ignoredCommits: ["bbbbbbbb:test-only coverage"],
    });
    expect(audit.mappings[0].commits.map((commit) => commit.sha)).toEqual([
      commits[0].sha,
      commits[2].sha,
    ]);
    expect(audit.ignored).toEqual([{ commit: commits[1], reason: "test-only coverage" }]);
  });

  test("blocks a release when a commit is missing from the notes audit", () => {
    const commits = [
      { sha: "aaaaaaaa11111111111111111111111111111111", subject: "feat: documented" },
      { sha: "bbbbbbbb22222222222222222222222222222222", subject: "fix: accidentally omitted" },
    ];
    expect(() => auditReleaseCommitCoverage({
      commits,
      changeCommits: ["aaaaaaaa"],
      ignoredCommits: [],
    })).toThrow("bbbbbbbb fix: accidentally omitted");
  });

  test("requires valid ignore reasons and rejects covered commits as ignored", () => {
    const commits = [
      { sha: "aaaaaaaa11111111111111111111111111111111", subject: "feat: documented" },
    ];
    expect(() => auditReleaseCommitCoverage({
      commits,
      changeCommits: ["aaaaaaaa"],
      ignoredCommits: ["aaaaaaaa:no public impact"],
    })).toThrow("both covered and ignored");
    expect(() => auditReleaseCommitCoverage({
      commits,
      changeCommits: [],
      ignoredCommits: ["aaaaaaaa"],
    })).toThrow("<commit-sha>:<reason>");
  });

  test("automatically accounts for a resumable release version commit", () => {
    const releaseCommit = {
      sha: "dddddddd44444444444444444444444444444444",
      subject: "chore: release v1.10.3 [skip ci]",
    };
    const audit = auditReleaseCommitCoverage({
      commits: [releaseCommit],
      changeCommits: [],
      ignoredCommits: [],
    });
    expect(audit.ignored).toEqual([{ commit: releaseCommit, reason: "release automation commit" }]);
  });

  test("requires reused assets to keep name, size, and digest", () => {
    const previous = [{ name: "app.apk", size: 10, digest: "sha256:abc" }];
    expect(reusedAssetMatches(previous, [...previous], "app.apk")).toBe(true);
    expect(
      reusedAssetMatches(previous, [{ ...previous[0], digest: "sha256:def" }], "app.apk"),
    ).toBe(false);
  });

  test("selects the DMG matching the current Mac architecture", () => {
    const assets = [
      {
        name: "EdgeEver-1.6.51-mac-arm64.dmg",
        size: 10,
        digest: "sha256:abc",
      },
      {
        name: "EdgeEver-1.6.51-mac-x64.dmg",
        size: 11,
        digest: "sha256:def",
      },
    ];
    expect(
      selectPublishedDmg(assets, "arm64"),
    ).toMatchObject({
      asset: { name: "EdgeEver-1.6.51-mac-arm64.dmg" },
      version: "1.6.51",
    });
    expect(selectPublishedDmg(assets, "x64")).toMatchObject({
      asset: { name: "EdgeEver-1.6.51-mac-x64.dmg" },
      version: "1.6.51",
    });
  });

  test("syncs Web Clipper version when extension sources change during a release", () => {
    const releaseSource = readFileSync(new URL("./release.mjs", import.meta.url), "utf8");
    expect(RELEASE_WORKFLOWS.extension).toBe("extension-store.yml");
    expect(releaseSource).toContain('planNativeRelease("extension", changedFiles)');
    expect(releaseSource).toContain("extensionRebuild: extensionPlan.rebuild");
    expect(releaseSource).toContain('readJson("apps/extension/package.json")');
    expect(releaseSource).toContain('label: "Web Clipper build"');
    expect(releaseSource).toContain("Web Clipper store submission continues in background");
  });

  test("identifies only withdrawn stable drafts between previous and published releases", () => {
    const sha41 = "1111111111111111111111111111111111111111";
    const sha42 = "2222222222222222222222222222222222222222";
    const sha43 = "3333333333333333333333333333333333333333";
    const shaOther = "4444444444444444444444444444444444444444";

    const ancestry = new Set([
      `v2.40.0->${sha41}`,
      `${sha41}->${sha43}`,
      `v2.40.0->${sha42}`,
      `${sha42}->${sha43}`,
    ]);

    const found = findSupersededDraftReleases({
      previousTag: "v2.40.0",
      publishedTag: "v2.43.0",
      publishedSha: sha43,
      trackingIssueNumber: 984,
      isAncestor: (ancestor, descendant) => ancestry.has(`${ancestor}->${descendant}`),
      releases: [
        { id: 102, tag_name: "v2.42.0", draft: true, prerelease: false, target_commitish: sha42, body: "Related Issue: #983" },
        { id: 101, tag_name: "v2.41.0", draft: true, prerelease: false, target_commitish: sha41, body: "Related Issue: #982, #958" },
        // Ignored cases:
        { id: 103, tag_name: "v2.43.0", draft: false, prerelease: false, target_commitish: sha43, body: "Related Issue: #984" },
        { id: 104, tag_name: "v2.41.1", draft: true, prerelease: true, target_commitish: sha41, body: "Related Issue: #985" },
        { id: 105, tag_name: "v2.39.5", draft: true, prerelease: false, target_commitish: sha41, body: "Related Issue: #986" },
        { id: 106, tag_name: "v2.44.0", draft: true, prerelease: false, target_commitish: sha41, body: "Related Issue: #987" },
        { id: 107, tag_name: "v2.41.2", draft: true, prerelease: false, target_commitish: shaOther, body: "Related Issue: #988" },
        { id: 108, tag_name: "v2.41.3", draft: true, prerelease: false, target_commitish: sha41, body: "Manual draft without tracking issue" },
        { id: 109, tag_name: "v2.41.4", draft: true, prerelease: false, target_commitish: sha41, body: "Related Issue: #984" },
      ],
    });

    expect(extractTrackingIssueNumber("Related Issue: #982, #958")).toBe(982);
    expect(found).toEqual([
      { id: 101, tagName: "v2.41.0", targetCommitish: sha41, issueNumber: 982 },
      { id: 102, tagName: "v2.42.0", targetCommitish: sha42, issueNumber: 983 },
    ]);
  });

  test("deletes superseded drafts and closes open tracking issues as not_planned without blocking on errors", () => {
    const sha41 = "1111111111111111111111111111111111111111";
    const sha42 = "2222222222222222222222222222222222222222";
    const sha425 = "2525252525252525252525252525252525252525";
    const sha43 = "3333333333333333333333333333333333333333";

    const deleted = [];
    const commented = [];
    const closed = [];
    const warnings = [];
    const issues = {
      982: { number: 982, state: "open" },
      983: { number: 983, state: "closed" },
      985: { number: 985, state: "open" },
    };

    const result = cleanupSupersededDraftReleases({
      previousTag: "v2.40.0",
      publishedTag: "v2.43.0",
      publishedUrl: "https://github.com/tianma-if/edgeever/releases/tag/v2.43.0",
      publishedSha: sha43,
      trackingIssueNumber: 984,
      listReleases: () => [
        { id: 101, tag_name: "v2.41.0", draft: true, prerelease: false, target_commitish: sha41, body: "Related Issue: #982" },
        { id: 102, tag_name: "v2.42.0", draft: true, prerelease: false, target_commitish: sha42, body: "Related Issue: #983" },
        { id: 103, tag_name: "v2.42.1", draft: true, prerelease: false, target_commitish: sha425, body: "Related Issue: #985" },
      ],
      deleteRelease: (id) => {
        if (id === 103) throw new Error("transient API error");
        deleted.push(id);
      },
      isAncestor: () => true,
      issueClient: {
        getIssue: (number) => issues[number],
        listComments: () => [],
        comment: (number, body) => commented.push({ number, body }),
        close: (number, reason) => closed.push({ number, reason }),
      },
      log: () => {},
      warn: (message) => warnings.push(message),
    });

    expect(deleted).toEqual([101, 102]);
    expect(commented.map((entry) => entry.number)).toEqual([982, 985]);
    expect(commented[0].body).toContain("<!-- edgeever-superseded-draft:v2.43.0:v2.41.0 -->");
    expect(commented[0].body).toContain("[v2.43.0](https://github.com/tianma-if/edgeever/releases/tag/v2.43.0) (#984)");
    expect(closed).toEqual([
      { number: 982, reason: "not_planned" },
      { number: 985, reason: "not_planned" },
    ]);
    expect(result.deletedDrafts).toEqual(["v2.41.0", "v2.42.0"]);
    expect(result.closedIssues).toEqual([982, 985]);
    expect(result.errors).toEqual(["delete Draft v2.42.1: transient API error"]);
    expect(warnings).toHaveLength(1);
  });

  test("filters draft releases inside gh jq without --slurp and parses NDJSON output", () => {
    const calls = [];
    const drafts = listDraftReleases({
      repository: "tianma-if/edgeever",
      runCommand: (executable, args, options) => {
        calls.push({ executable, args, options });
        return [
          JSON.stringify({ id: 101, draft: true, prerelease: false, tag_name: "v2.58.0", target_commitish: "a".repeat(40), body: "Related Issue: #1127" }),
          JSON.stringify({ id: 102, draft: true, prerelease: false, tag_name: "v2.59.0", target_commitish: "b".repeat(40), body: "Related Issue: #1128" }),
        ].join("\n");
      },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].executable).toBe("gh");
    expect(calls[0].args).toContain("--paginate");
    expect(calls[0].args).not.toContain("--slurp");
    expect(calls[0].args).toContain("--jq");
    expect(calls[0].options).toEqual({ capture: true });
    expect(drafts.map((entry) => entry.tag_name)).toEqual(["v2.58.0", "v2.59.0"]);
    expect(parseJsonLines("")).toEqual([]);
  });

  test("runCommand captures outputs larger than 1 MiB and reports spawnSync buffer errors cleanly", () => {
    const output = runCommand(process.execPath, ["-e", 'process.stdout.write("x".repeat(1_500_000))'], {
      capture: true,
    });
    expect(output.length).toBe(1_500_000);

    let capturedError;
    try {
      runCommand(process.execPath, ["-e", 'process.stdout.write("y".repeat(32_768))'], {
        capture: true,
        maxBuffer: 4_096,
      });
    } catch (error) {
      capturedError = error;
    }
    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toMatch(/ENOBUFS|maxBuffer/i);
    expect(capturedError.message.length).toBeLessThan(5_000);
  });
});
