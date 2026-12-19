/** Shared address rules for new public links. Legacy readers below stay permissive. */

export const SHARE_ADDRESS_MIN_LENGTH = 8;
export const SHARE_ADDRESS_MAX_LENGTH = 32;
export const SHARE_ADDRESS_DEFAULT_LENGTH = 16;
export const SHARE_ADDRESS_PATTERN = /^[a-z0-9]{8,32}$/;
export const SHARE_ADDRESS_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Path segments that already have meaning below /share/. */
export const RESERVED_SHARE_ADDRESSES: readonly string[] = ["notebook"];

export const PUBLIC_NOTE_SHARE_PREFIX = "/share/note/";

/** Canonical public note path. Legacy single-segment links stay readable. */
export const publicNoteSharePath = (
  segment: string,
  options: { markdown?: boolean } = {},
) => `${PUBLIC_NOTE_SHARE_PREFIX}${encodeURIComponent(segment)}${options.markdown ? ".md" : ""}`;

/** Raw Markdown content for a public note. `.md` remains a readable legacy alias. */
export const publicNoteRawSharePath = (segment: string) =>
  `${publicNoteSharePath(segment)}/raw`;

/** Pre-unification random tokens stayed 43 base64url characters. */
export const LEGACY_SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** Pre-unification note addresses allowed hyphens and 3-40 characters. */
export const LEGACY_MEMO_SHARE_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

export const normalizeShareAddressLength = (value: unknown) => {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed)) return SHARE_ADDRESS_DEFAULT_LENGTH;
  return Math.min(SHARE_ADDRESS_MAX_LENGTH, Math.max(SHARE_ADDRESS_MIN_LENGTH, parsed));
};

const SHARE_ADDRESS_RANDOM_LIMIT =
  Math.floor(256 / SHARE_ADDRESS_ALPHABET.length) * SHARE_ADDRESS_ALPHABET.length;

/** Cryptographically secure, unbiased lowercase base36 address. */
export const generateShareAddress = (length: unknown = SHARE_ADDRESS_DEFAULT_LENGTH) => {
  const normalizedLength = normalizeShareAddressLength(length);
  const result: string[] = [];
  const bytes = new Uint8Array(Math.max(16, normalizedLength * 2));
  while (result.length < normalizedLength) {
    globalThis.crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte >= SHARE_ADDRESS_RANDOM_LIMIT) continue;
      result.push(SHARE_ADDRESS_ALPHABET[byte % SHARE_ADDRESS_ALPHABET.length]);
      if (result.length === normalizedLength) break;
    }
  }
  return result.join("");
};

export const isValidShareAddress = (value: string) => {
  const normalized = value.trim();
  return SHARE_ADDRESS_PATTERN.test(normalized)
    && !RESERVED_SHARE_ADDRESSES.includes(normalized);
};

export const isLegacyShareToken = (value: string) => LEGACY_SHARE_TOKEN_PATTERN.test(value);

export const isLegacyMemoShareSlug = (value: string) =>
  LEGACY_MEMO_SHARE_SLUG_PATTERN.test(value)
  && !value.includes("--")
  && !RESERVED_SHARE_ADDRESSES.includes(value);

/** Resolves old note tokens/slugs and the unified new address format. */
export const isResolvableMemoShareSegment = (value: string) =>
  isLegacyShareToken(value) || isLegacyMemoShareSlug(value) || isValidShareAddress(value);

/** Notebook public paths accept legacy random tokens and unified new tokens. */
export const isValidNotebookShareToken = (value: string) =>
  isLegacyShareToken(value) || isValidShareAddress(value);
