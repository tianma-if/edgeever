import { isValidMemoShareSlug, RESERVED_MEMO_SHARE_SLUGS } from "./share-slug";

const PUBLIC_NOTE_SHARE_PREFIX = "/share/note/";

/** Pre-unification random tokens stayed 43 base64url characters. */
export const LEGACY_SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** Pre-unification note addresses allowed hyphens and 3-40 characters. */
export const LEGACY_NOTE_SHARE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const isLegacyShareToken = (value: string) => LEGACY_SHARE_TOKEN_PATTERN.test(value);

export const isResolvableMemoShareSegment = (value: string) => {
  if (isLegacyShareToken(value)) return true;
  const slug = value.trim().toLowerCase();
  return slug.length >= 3
    && slug.length <= 40
    && LEGACY_NOTE_SHARE_SLUG_PATTERN.test(slug)
    && !RESERVED_MEMO_SHARE_SLUGS.includes(slug);
};

/** Canonical public address for a standalone note. The random token remains available as an alias. */
export const publicNoteSharePath = (
  segment: string,
  options: { markdown?: boolean } = {},
) => `${PUBLIC_NOTE_SHARE_PREFIX}${encodeURIComponent(segment)}${options.markdown ? ".md" : ""}`;

/** Raw Markdown content for a public note. `.md` remains a readable legacy alias. */
export const publicNoteRawSharePath = (segment: string) => `${publicNoteSharePath(segment)}/raw`;

export const isValidMemoSharePathSegment = (value: string) =>
  isLegacyShareToken(value) || isValidMemoShareSlug(value);
