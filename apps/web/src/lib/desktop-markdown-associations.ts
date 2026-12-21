export type DesktopMarkdownAssociation = {
  memoId: string;
  contentHash: string;
  updatedAt: string;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const WINDOWS_PATH_PATTERN = /^(?:[A-Za-z]:[\\/]|\\\\)/;

const storageKey = (scope: string) =>
  `edgeever.desktop-markdown-associations.${encodeURIComponent(scope)}`;

const defaultStorage = (): StorageLike | null => {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export const normalizeDesktopMarkdownPath = (filePath: string) => {
  const trimmed = filePath.trim();
  if (!trimmed) return "";
  if (WINDOWS_PATH_PATTERN.test(trimmed)) {
    return trimmed.replace(/\//g, "\\").replace(/\\+$/, (match, offset) => (offset <= 2 ? match : "")).toLowerCase();
  }
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, "") : trimmed;
};

/**
 * Computes a deterministic synchronous digest for comparing local Markdown file
 * contents across opens without depending on async WebCrypto availability.
 */
export const computeMarkdownContentDigest = (content: string) => {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let index = 0; index < content.length; index += 1) {
    const code = content.charCodeAt(index);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (code + index) & 0xffff;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${content.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
};

const readAssociationMap = (scope: string, storage: StorageLike | null = defaultStorage()): Record<string, DesktopMarkdownAssociation> => {
  if (!storage) return {};
  try {
    const raw = storage.getItem(storageKey(scope));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const entries: Record<string, DesktopMarkdownAssociation> = {};
    for (const [pathKey, value] of Object.entries(parsed)) {
      if (
        value &&
        typeof value === "object" &&
        typeof (value as DesktopMarkdownAssociation).memoId === "string" &&
        typeof (value as DesktopMarkdownAssociation).contentHash === "string"
      ) {
        entries[pathKey] = {
          memoId: (value as DesktopMarkdownAssociation).memoId,
          contentHash: (value as DesktopMarkdownAssociation).contentHash,
          updatedAt: typeof (value as DesktopMarkdownAssociation).updatedAt === "string"
            ? (value as DesktopMarkdownAssociation).updatedAt
            : "",
        };
      }
    }
    return entries;
  } catch {
    return {};
  }
};

const writeAssociationMap = (
  scope: string,
  map: Record<string, DesktopMarkdownAssociation>,
  storage: StorageLike | null = defaultStorage(),
) => {
  if (!storage) return false;
  try {
    storage.setItem(storageKey(scope), JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
};

export const getDesktopMarkdownAssociation = (
  scope: string,
  filePath: string,
  storage?: StorageLike | null,
): DesktopMarkdownAssociation | null => {
  const pathKey = normalizeDesktopMarkdownPath(filePath);
  if (!pathKey) return null;
  const map = readAssociationMap(scope, storage);
  return map[pathKey] ?? null;
};

export const setDesktopMarkdownAssociation = (
  scope: string,
  filePath: string,
  entry: { memoId: string; contentHash: string },
  storage?: StorageLike | null,
) => {
  const pathKey = normalizeDesktopMarkdownPath(filePath);
  if (!pathKey) return false;
  const map = readAssociationMap(scope, storage);
  map[pathKey] = {
    memoId: entry.memoId,
    contentHash: entry.contentHash,
    updatedAt: new Date().toISOString(),
  };
  return writeAssociationMap(scope, map, storage);
};

export const removeDesktopMarkdownAssociation = (
  scope: string,
  filePath: string,
  storage?: StorageLike | null,
) => {
  const pathKey = normalizeDesktopMarkdownPath(filePath);
  if (!pathKey) return false;
  const map = readAssociationMap(scope, storage);
  if (!(pathKey in map)) return false;
  delete map[pathKey];
  return writeAssociationMap(scope, map, storage);
};

export const remapDesktopMarkdownAssociationMemoId = (
  scope: string,
  temporaryId: string,
  remoteId: string,
  storage?: StorageLike | null,
) => {
  if (!temporaryId || !remoteId || temporaryId === remoteId) return false;
  const map = readAssociationMap(scope, storage);
  let changed = false;
  for (const entry of Object.values(map)) {
    if (entry.memoId === temporaryId) {
      entry.memoId = remoteId;
      changed = true;
    }
  }
  return changed ? writeAssociationMap(scope, map, storage) : false;
};
