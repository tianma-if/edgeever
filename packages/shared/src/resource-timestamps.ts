const MIN_ISO_EPOCH_MS = -62135596800000;
const MAX_ISO_EPOCH_MS = 253402300799999;

/** Normalize an epoch-ms or ISO-8601 timestamp into a canonical ISO-8601 UTC string. */
export const normalizeSourceModifiedAt = (value: unknown): string | null => {
  let epochMs = Number.NaN;
  if (typeof value === "number") {
    epochMs = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    epochMs = /^-?\d+(?:\.\d+)?$/.test(trimmed) ? Number(trimmed) : Date.parse(trimmed);
  }
  if (!Number.isFinite(epochMs) || epochMs < MIN_ISO_EPOCH_MS || epochMs > MAX_ISO_EPOCH_MS) {
    return null;
  }
  return new Date(Math.round(epochMs)).toISOString();
};

/** Extract a normalized file modification timestamp from a browser File or File-like object. */
export const readFileSourceModifiedAt = (file: unknown): string | null => {
  if (!file || typeof file !== "object") return null;
  const candidate = file as { sourceModifiedAt?: unknown; lastModified?: unknown };
  return normalizeSourceModifiedAt(candidate.sourceModifiedAt)
    ?? (typeof candidate.lastModified === "number" ? normalizeSourceModifiedAt(candidate.lastModified) : null);
};
