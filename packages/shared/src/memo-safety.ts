export const isSuspiciousMemoOverwrite = (
  currentTitle: string | null,
  currentContentText: string,
  nextTitle: string | null,
  nextContentText: string
) => {
  const currentLength = currentContentText.trim().length;
  const nextLength = nextContentText.trim().length;
  const titleChanged = (currentTitle ?? "").trim() !== (nextTitle ?? "").trim();

  return titleChanged && currentLength >= 200 && nextLength < currentLength * 0.35;
};

export const isMemoEditBindingValid = (
  current: { memoId: string; revision: number; contentHash: string },
  session: { id: string; memoId: string; baseRevision: number; baseContentHash: string },
  request: { editSessionId: string; memoId: string; expectedRevision: number; expectedContentHash: string }
) =>
  request.memoId === current.memoId &&
  session.memoId === current.memoId &&
  request.editSessionId === session.id &&
  request.expectedRevision === current.revision &&
  session.baseRevision === current.revision &&
  request.expectedContentHash === current.contentHash &&
  session.baseContentHash === current.contentHash;

export const SUSPICIOUS_MEMO_OVERWRITE_ERROR = "suspicious_memo_overwrite";
export const SUSPICIOUS_MEMO_OVERWRITE_MESSAGE =
  "Save blocked because the title changed while most of the note content disappeared.";

/**
 * Save rejections a structured base reports when shared storage and the note
 * body disagree. Their server messages name table ids, so the client maps the
 * code to actionable text instead of showing the raw message.
 */
export const TABLE_STORAGE_INCOMPLETE_ERROR = "table_storage_incomplete";
export const TABLE_OWNERSHIP_CONFLICT_ERROR = "table_ownership_conflict";

const MEMO_SAVE_ERROR_REASON_KEYS: Record<string, string> = {
  [SUSPICIOUS_MEMO_OVERWRITE_ERROR]: "editor.saveState.errorReason.suspiciousOverwrite",
  [TABLE_STORAGE_INCOMPLETE_ERROR]: "editor.saveState.errorReason.tableStorageIncomplete",
  [TABLE_OWNERSHIP_CONFLICT_ERROR]: "editor.saveState.errorReason.tableOwnershipConflict",
};

/**
 * i18n key for a save rejection the server reports in English. The mobile sync
 * queue stores only the message, so the message is matched as well as the code.
 */
export const getMemoSaveErrorReasonKey = (code: string | null | undefined, message?: string | null) => {
  const trimmed = message?.trim() ?? "";
  const mapped = code ? MEMO_SAVE_ERROR_REASON_KEYS[code] : undefined;
  if (mapped) {
    // Table rejections only exist as a reaction to a failed save, so a code
    // without a message means "no error to explain".
    const needsMessage =
      code === TABLE_STORAGE_INCOMPLETE_ERROR || code === TABLE_OWNERSHIP_CONFLICT_ERROR;
    return needsMessage && !trimmed ? null : mapped;
  }
  return trimmed === SUSPICIOUS_MEMO_OVERWRITE_MESSAGE
    ? MEMO_SAVE_ERROR_REASON_KEYS[SUSPICIOUS_MEMO_OVERWRITE_ERROR]
    : null;
};
