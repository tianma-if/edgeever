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
