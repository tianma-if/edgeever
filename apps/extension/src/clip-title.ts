export const MEMO_TITLE_MAX_LENGTH = 160;

/** Normalizes whitespace and clamps a memo title to the server limit without splitting UTF-16 surrogate pairs. */
export const clipMemoTitle = (
  title: string,
  fallback = "",
  maxLength = MEMO_TITLE_MAX_LENGTH,
): string => {
  const normalized = title.replace(/\s+/g, " ").trim() || fallback.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  let end = Math.max(0, maxLength);
  if (end > 0) {
    const last = normalized.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  }
  return normalized.slice(0, end).trim();
};
