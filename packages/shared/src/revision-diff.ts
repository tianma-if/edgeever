export type RevisionDiffRow = {
  lineNumber: number | null;
  text: string;
  state: "same" | "changed" | "empty";
};

// Keep exact LCS alignment for ordinary revisions. For large rewrites compare
// the unmatched lines by position, preserving both sources and line numbers.
const MAX_DIFF_CELLS = 2_000_000;

export const buildRevisionDiffRows = (left: string, right: string) => {
  const leftLines = left.split("\n");
  const rightLines = right.split("\n");
  const leftLength = leftLines.length;
  const rightLength = rightLines.length;
  const leftRows: RevisionDiffRow[] = [];
  const rightRows: RevisionDiffRow[] = [];

  // Backtracking matches an identical trailing run greedily, so removing it
  // preserves the exact row alignment while shrinking large HTML documents.
  let suffix = 0;
  const commonLength = Math.min(leftLength, rightLength);
  while (suffix < commonLength && leftLines[leftLength - 1 - suffix] === rightLines[rightLength - 1 - suffix]) {
    suffix += 1;
  }

  // Only trim prefix lines that occur once in each side: those pairs belong to
  // every LCS, so the remaining matrix produces the same edit script.
  const lastLeft = new Map<string, number>();
  const lastRight = new Map<string, number>();
  for (let index = 0; index < leftLength; index += 1) lastLeft.set(leftLines[index], index);
  for (let index = 0; index < rightLength; index += 1) lastRight.set(rightLines[index], index);
  let prefix = 0;
  const maxPrefix = commonLength - suffix;
  while (
    prefix < maxPrefix
    && leftLines[prefix] === rightLines[prefix]
    && lastLeft.get(leftLines[prefix]) === prefix
    && lastRight.get(rightLines[prefix]) === prefix
  ) {
    prefix += 1;
  }

  for (let index = 0; index < prefix; index += 1) {
    leftRows.push({ lineNumber: index + 1, text: leftLines[index], state: "same" });
    rightRows.push({ lineNumber: index + 1, text: rightLines[index], state: "same" });
  }

  const midLeftLength = leftLength - suffix - prefix;
  const midRightLength = rightLength - suffix - prefix;
  if ((midLeftLength + 1) * (midRightLength + 1) > MAX_DIFF_CELLS) {
    const middle = Math.max(midLeftLength, midRightLength);
    let changed = 0;
    for (let offset = 0; offset < middle + suffix; offset++) {
      const trailing = offset >= middle;
      const l = trailing ? leftLength - suffix + offset - middle : prefix + offset;
      const r = trailing ? rightLength - suffix + offset - middle : prefix + offset;
      const hasLeft = trailing || offset < midLeftLength;
      const hasRight = trailing || offset < midRightLength;
      const same = hasLeft && hasRight && leftLines[l] === rightLines[r];
      if (!same) changed++;
      leftRows.push(hasLeft
        ? { lineNumber: l + 1, text: leftLines[l], state: same ? "same" : "changed" }
        : { lineNumber: null, text: "", state: "empty" });
      rightRows.push(hasRight
        ? { lineNumber: r + 1, text: rightLines[r], state: same ? "same" : "changed" }
        : { lineNumber: null, text: "", state: "empty" });
    }
    return { changed, leftRows, rightRows };
  }
  const stride = midRightLength + 1;
  const matrix = new Uint32Array((midLeftLength + 1) * stride);

  for (let leftIndex = 1; leftIndex <= midLeftLength; leftIndex += 1) {
    for (let rightIndex = 1; rightIndex <= midRightLength; rightIndex += 1) {
      const cell = leftIndex * stride + rightIndex;
      matrix[cell] = leftLines[prefix + leftIndex - 1] === rightLines[prefix + rightIndex - 1]
        ? matrix[cell - stride - 1] + 1
        : Math.max(matrix[cell - stride], matrix[cell - 1]);
    }
  }

  type DiffAction =
    | { type: "same"; left: string; right: string }
    | { type: "removed"; line: string }
    | { type: "added"; line: string };
  const actions: DiffAction[] = [];
  let leftIndex = midLeftLength;
  let rightIndex = midRightLength;

  while (leftIndex > 0 || rightIndex > 0) {
    const cell = leftIndex * stride + rightIndex;
    const leftLine = leftLines[prefix + leftIndex - 1];
    const rightLine = rightLines[prefix + rightIndex - 1];
    if (leftIndex > 0 && rightIndex > 0 && leftLine === rightLine) {
      actions.push({ type: "same", left: leftLine, right: rightLine });
      leftIndex -= 1;
      rightIndex -= 1;
    } else if (rightIndex > 0 && (leftIndex === 0 || matrix[cell - 1] >= matrix[cell - stride])) {
      actions.push({ type: "added", line: rightLine });
      rightIndex -= 1;
    } else {
      actions.push({ type: "removed", line: leftLine });
      leftIndex -= 1;
    }
  }
  actions.reverse();

  let leftLineNumber = prefix + 1;
  let rightLineNumber = prefix + 1;
  let actionIndex = 0;

  while (actionIndex < actions.length) {
    const action = actions[actionIndex];
    if (action.type === "same") {
      leftRows.push({ lineNumber: leftLineNumber++, text: action.left, state: "same" });
      rightRows.push({ lineNumber: rightLineNumber++, text: action.right, state: "same" });
      actionIndex += 1;
      continue;
    }

    const removedLines: string[] = [];
    const addedLines: string[] = [];
    while (actionIndex < actions.length && actions[actionIndex].type !== "same") {
      const changedAction = actions[actionIndex];
      if (changedAction.type === "removed") {
        removedLines.push(changedAction.line);
      } else if (changedAction.type === "added") {
        addedLines.push(changedAction.line);
      }
      actionIndex += 1;
    }

    const changedBlockLength = Math.max(removedLines.length, addedLines.length);
    for (let index = 0; index < changedBlockLength; index += 1) {
      leftRows.push(index < removedLines.length
        ? { lineNumber: leftLineNumber++, text: removedLines[index], state: "changed" }
        : { lineNumber: null, text: "", state: "empty" });
      rightRows.push(index < addedLines.length
        ? { lineNumber: rightLineNumber++, text: addedLines[index], state: "changed" }
        : { lineNumber: null, text: "", state: "empty" });
    }
  }

  for (let offset = suffix; offset > 0; offset -= 1) {
    const leftLineIndex = leftLength - offset;
    const rightLineIndex = rightLength - offset;
    leftRows.push({ lineNumber: leftLineIndex + 1, text: leftLines[leftLineIndex], state: "same" });
    rightRows.push({ lineNumber: rightLineIndex + 1, text: rightLines[rightLineIndex], state: "same" });
  }

  const changed = leftRows.reduce(
    (total, row, index) => total + (row.state !== "same" || rightRows[index]?.state !== "same" ? 1 : 0),
    0
  );

  return { changed, leftRows, rightRows };
};
