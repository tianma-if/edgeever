import { RELEASE_WORKFLOWS } from "./args-and-notes.mjs";
import { ghJson, run, wait } from "./shell-and-assets.mjs";

const POLL_INTERVAL_MS = 10_000;
const RUN_DISCOVERY_TIMEOUT_MS = 60_000;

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

export const listWorkflowRuns = ({ repository, workflow, event }) => ghJson([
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

export const loadReleaseCheckpoint = ({ repository, issueNumber, tag }) => {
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

export const saveReleaseCheckpoint = ({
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

export const viewWorkflowRun = ({ repository, runId }) => ghJson([
  "run",
  "view",
  String(runId),
  "--repo",
  repository,
  "--json",
  "status,conclusion,url,headSha,jobs",
]);

export const cancelSupersededCheckpointRuns = ({ repository, checkpoint, headSha, preserveIosStoreRun = false }) => {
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

export const resumeDraftWorkflowRun = async ({ repository, runId, headSha, label }) => {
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

export const dispatchReleaseWorkflow = async ({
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

export const ensurePlayDelivery = async ({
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
  } catch {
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

export const startIosStoreDelivery = async ({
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

export const requirePlaySignedDraftApk = async ({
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

export const findReleaseRun = async ({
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
