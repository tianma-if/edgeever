export type ReaderKey = { scope: string; memoId: string; contentHash: string };
export type ReaderPosition = {
  progress: number;
  anchor: { pos: number; offset: number } | null;
};
export type ReaderHighlight = { from: number; to: number };
export type ReaderMemory = { position: ReaderPosition | null; highlights: ReaderHighlight[] };

type Entry = Omit<ReaderKey, "scope"> & ReaderMemory;
const storageKey = (scope: string) => `edgeever.reader-memory.${encodeURIComponent(scope)}`;
const maxEntries = 64;
const maxHighlights = 128;
const fallback = new Map<string, string>();

const isIndex = (n: number) => Number.isSafeInteger(n) && n >= 0;
const isFraction = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;

// Rebuild the allowed fields on both read and write. Never persist a quote or note text.
function coordinates(value?: Partial<ReaderMemory>): ReaderMemory {
  const point = value?.position;
  const anchor = point?.anchor;
  const position = point && isFraction(point.progress) ? {
    progress: point.progress,
    anchor: anchor && isIndex(anchor.pos) && isFraction(anchor.offset)
      ? { pos: anchor.pos, offset: anchor.offset }
      : null,
  } : null;
  const highlights = Array.isArray(value?.highlights) ? value.highlights
    .slice(-maxHighlights)
    .filter((range) => range && isIndex(range.from) && isIndex(range.to) && range.from < range.to)
    .map(({ from, to }) => ({ from, to })) : [];
  return { position, highlights };
}

function readEntries(scope: string): Entry[] {
  const key = storageKey(scope);
  try {
    const raw = fallback.get(key) ?? window.localStorage.getItem(key);
    const entries = raw && JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    return entries.slice(0, maxEntries)
      .filter((entry) => typeof entry?.memoId === "string" && typeof entry.contentHash === "string")
      .map((entry) => ({ memoId: entry.memoId, contentHash: entry.contentHash, ...coordinates(entry) }));
  } catch {
    return [];
  }
}

function storeEntries(scope: string, entries: Entry[]) {
  const key = storageKey(scope);
  const raw = JSON.stringify(entries.slice(0, maxEntries));
  fallback.delete(key);
  try {
    if (entries.length) window.localStorage.setItem(key, raw);
    else window.localStorage.removeItem(key);
  } catch {
    // Quota or private browsing. Shadow stale storage until the next successful write.
    fallback.set(key, raw);
    if (fallback.size > 4) fallback.delete(fallback.keys().next().value!);
  }
}

const matches = (entry: Entry, key: ReaderKey) =>
  entry.memoId === key.memoId && entry.contentHash === key.contentHash;

export function readReaderMemory(key: ReaderKey | null): ReaderMemory {
  const entry = key && readEntries(key.scope).find((item) => matches(item, key));
  return entry ? { position: entry.position, highlights: entry.highlights } : { position: null, highlights: [] };
}

export function writeReaderMemory(key: ReaderKey | null, patch: Partial<ReaderMemory>): void {
  if (!key) return;
  // Merge against the latest record so closing a reader does not undo another window's highlights.
  const entries = readEntries(key.scope);
  const index = entries.findIndex((entry) => matches(entry, key));
  const previous = index < 0 ? undefined : entries.splice(index, 1)[0];
  const memory = coordinates({ ...previous, ...patch });
  if (memory.position || memory.highlights.length) {
    entries.unshift({ memoId: key.memoId, contentHash: key.contentHash, ...memory });
  } else if (!previous) {
    return;
  }
  storeEntries(key.scope, entries);
}

export function clearReaderMemory(scope: string): void {
  storeEntries(scope, []);
}
