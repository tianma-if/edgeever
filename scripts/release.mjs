import {
  resolveAppStoreReleaseNotes,
} from "./app-store-release-notes.mjs";
import { planNativeRelease } from "./plan-native-release.mjs";
import {
  findUnlistedAwaitingReleaseIssues,
  finishResolvedIssues,
  validateResolvedIssues,
} from "./release-issues.mjs";
import { assertWindowsUpdateSigningKey } from "./sign-windows-update-manifest.mjs";
import {
  RELEASE_VALIDATIONS,
  RELEASE_WORKFLOWS,
  auditReleaseCommitCoverage,
  buildIssueBody,
  buildReleaseNotes,
  buildReleaseSummary,
  buildReleaseTitle,
  nextVersion,
  parseReleaseArgs,
  readJson,
  resolveReleaseVersion,
  updateIosMarketingVersion,
  updateIosProjectMarketingVersion,
  updateReleaseVersions,
  usage,
} from "./release/args-and-notes.mjs";
import {
  cleanupSupersededDraftReleases,
  extractTrackingIssueNumber,
  findSupersededDraftReleases,
} from "./release/superseded-drafts.mjs";
import {
  assertDraftAssets,
  assertReleasePreconditions,
  changedFilesBetween,
  ghJson,
  installPublishedDmg,
  installReleaseDmg,
  issueClient,
  listDraftReleases,
  parseJsonLines,
  printReleaseCoverageAudit,
  releaseCommitsBetween,
  reusedAssetMatches,
  run,
  runCommand,
  runParallelValidations,
  selectPublishedDmg,
  signDraftWindowsUpdate,
} from "./release/shell-and-assets.mjs";
import {
  cancelSupersededCheckpointRuns,
  checkpointRunIds,
  dispatchReleaseWorkflow,
  draftRunResumeAction,
  ensurePlayDelivery,
  findReleaseRun,
  listWorkflowRuns,
  loadReleaseCheckpoint,
  parseReleaseCheckpoint,
  playDeliveryFailureStrategy,
  playDeliveryResumeAction,
  prepareReleaseCheckpoint,
  recordCheckpointRun,
  requirePlaySignedDraftApk,
  resumeDraftWorkflowRun,
  saveReleaseCheckpoint,
  shouldCancelSupersededRun,
  signedWindowsUpdateAuditPassed,
  startIosStoreDelivery,
  viewWorkflowRun,
  waitForRun,
} from "./release/workflows-and-checkpoints.mjs";

export {
  RELEASE_VALIDATIONS,
  RELEASE_WORKFLOWS,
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
  installPublishedDmg,
  installReleaseDmg,
  listDraftReleases,
  nextVersion,
  parseJsonLines,
  parseReleaseArgs,
  parseReleaseCheckpoint,
  playDeliveryFailureStrategy,
  playDeliveryResumeAction,
  prepareReleaseCheckpoint,
  recordCheckpointRun,
  resolveReleaseVersion,
  reusedAssetMatches,
  runCommand,
  runParallelValidations,
  selectPublishedDmg,
  shouldCancelSupersededRun,
  signedWindowsUpdateAuditPassed,
  updateIosMarketingVersion,
  updateIosProjectMarketingVersion,
  waitForRun,
};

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
  const releaseIssueClient = issueClient(options.repository);
  validateResolvedIssues(options.resolvedIssues, releaseIssueClient.getIssue);
  console.log(`[release] resolved Issues: ${JSON.stringify(options.resolvedIssues)}`);
  try {
    const unlistedAwaitingRelease = findUnlistedAwaitingReleaseIssues(
      options.resolvedIssues,
      releaseIssueClient.listOpenIssuesByLabel,
    );
    if (unlistedAwaitingRelease.length > 0) {
      const summary = unlistedAwaitingRelease
        .map((issue) => `#${issue.number}${issue.title ? ` (${issue.title})` : ""}`)
        .join(", ");
      console.warn(
        `[release] warning: open awaiting-release Issues not listed in --change-issue: ${summary}`,
      );
    }
  } catch (error) {
    console.warn(`[release] warning: unable to check open awaiting-release Issues: ${error.message}`);
  }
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
