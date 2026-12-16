import {
  isValidShareAddress,
  LEGACY_MEMO_SHARE_SLUG_PATTERN,
  RESERVED_SHARE_ADDRESSES,
  SHARE_ADDRESS_MAX_LENGTH,
} from "./share-address";

/** Legacy read pattern. New addresses use the shared 8-32 lowercase base36 rule. */
export const MEMO_SHARE_SLUG_PATTERN = LEGACY_MEMO_SHARE_SLUG_PATTERN;
export const MEMO_SHARE_SLUG_MAX_LENGTH = SHARE_ADDRESS_MAX_LENGTH;
/** Segments that already mean something under /share/. */
export const RESERVED_MEMO_SHARE_SLUGS = RESERVED_SHARE_ADDRESSES;

export const isValidMemoShareSlug = isValidShareAddress;
