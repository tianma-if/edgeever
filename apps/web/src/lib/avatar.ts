export const resolveSafeAvatarUrl = (raw?: string | null): string | null => {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
};

const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const ALNUM_SEGMENT_RE = /[\p{L}\p{N}]+/gu;

const firstCodePoint = (value: string): string => Array.from(value)[0] ?? "";

export const resolveAvatarInitials = (
  user?: { displayName?: string | null; username?: string | null } | null,
  maxChars: 1 | 2 = 2,
): string | null => {
  const raw = user?.displayName?.trim() || user?.username?.trim() || "";
  if (!raw) return null;

  const atIndex = raw.indexOf("@");
  const candidate = (atIndex > 0 ? raw.slice(0, atIndex) : raw).replace(/^@+/, "").trim();
  if (!candidate) return null;

  const segments = candidate.match(ALNUM_SEGMENT_RE);
  if (!segments || segments.length === 0) return null;

  const firstSegment = segments[0];
  const leadingChar = firstCodePoint(firstSegment);
  if (!leadingChar) return null;

  if (CJK_CHAR_RE.test(leadingChar)) {
    return leadingChar;
  }

  if (maxChars === 1) {
    return leadingChar.toUpperCase();
  }

  if (segments.length >= 2) {
    const lastChar = firstCodePoint(segments[segments.length - 1]);
    return `${leadingChar}${lastChar}`.toUpperCase();
  }

  if (/^\d+$/.test(firstSegment)) {
    return firstSegment.slice(0, 2);
  }

  return leadingChar.toUpperCase();
};
