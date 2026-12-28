const safeCacheFilename = (filename: string) =>
  // oxlint-disable-next-line no-control-regex -- strips control characters from cached filenames
  filename.trim().replace(/[\\/]/g, "-").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 160) || "attachment";

const EXT_BY_MIME: Record<string, string> = {
  "application/gzip": ".gz",
  "application/json": ".json",
  "application/msword": ".doc",
  "application/pdf": ".pdf",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.rar": ".rar",
  "application/x-7z-compressed": ".7z",
  "application/x-tar": ".tar",
  "application/zip": ".zip",
  "audio/aac": ".aac",
  "audio/flac": ".flac",
  "audio/mp4": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/ogg": ".ogg",
  "audio/opus": ".opus",
  "audio/wav": ".wav",
  "image/avif": ".avif",
  "image/bmp": ".bmp",
  "image/gif": ".gif",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/svg+xml": ".svg",
  "image/tiff": ".tiff",
  "image/webp": ".webp",
  "text/csv": ".csv",
  "text/html": ".html",
  "text/markdown": ".md",
  "text/plain": ".txt",
  "video/3gpp": ".3gp",
  "video/mp4": ".mp4",
  "video/ogg": ".ogv",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
  "video/x-m4v": ".m4v",
  "video/x-matroska": ".mkv",
  "video/x-msvideo": ".avi",
};

const MIME_BY_EXT: Record<string, string> = {
  "3gp": "video/3gpp",
  "7z": "application/x-7z-compressed",
  aac: "audio/aac",
  avi: "video/x-msvideo",
  avif: "image/avif",
  bmp: "image/bmp",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  flac: "audio/flac",
  gif: "image/gif",
  gz: "application/gzip",
  heic: "image/heic",
  heif: "image/heif",
  htm: "text/html",
  html: "text/html",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  json: "application/json",
  m4a: "audio/mp4",
  m4v: "video/x-m4v",
  markdown: "text/markdown",
  md: "text/markdown",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  ogg: "audio/ogg",
  ogv: "video/ogg",
  opus: "audio/opus",
  pdf: "application/pdf",
  png: "image/png",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  rar: "application/vnd.rar",
  svg: "image/svg+xml",
  tar: "application/x-tar",
  tif: "image/tiff",
  tiff: "image/tiff",
  txt: "text/plain",
  wav: "audio/wav",
  webm: "video/webm",
  webp: "image/webp",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
};

export const normalizeMimeType = (mimeType?: string | null) =>
  mimeType?.split(";")[0]?.trim().toLowerCase() ?? "";

/** Infer a usable MIME type — empty blob.type is common for RN fetch results. */
export const resolveResourceMimeType = (filename: string, blobType?: string | null) => {
  const normalized = normalizeMimeType(blobType);
  if (normalized && normalized !== "application/octet-stream") {
    return normalized;
  }
  const ext = filename.includes(".") ? filename.split(".").pop()?.toLowerCase() ?? "" : "";
  return MIME_BY_EXT[ext] || "application/octet-stream";
};

/** Resolve MIME from ordered candidates (e.g. HTTP Content-Type, target.mimeType), falling back to filename. */
export const resolveEffectiveResourceMimeType = (
  filename: string,
  ...candidateTypes: Array<string | null | undefined>
) => {
  for (const candidate of candidateTypes) {
    const normalized = normalizeMimeType(candidate);
    if (normalized && normalized !== "application/octet-stream") {
      return normalized;
    }
  }
  return resolveResourceMimeType(filename);
};

/** SAF createFileAsync and Android MediaStore need a valid file extension matching the MIME type. */
export const resolveExportFilename = (filename: string, mimeType: string) => {
  const safe = safeCacheFilename(filename);
  const normalizedMime = normalizeMimeType(mimeType);
  const expectedExt = EXT_BY_MIME[normalizedMime] || "";
  const extMatch = safe.match(/\.([a-z0-9]{1,8})$/i);
  if (extMatch) {
    const existingExt = extMatch[1].toLowerCase();
    // Preserve known extensions and unknown extensions when we have no concrete MIME extension to append.
    if (!expectedExt || existingExt in MIME_BY_EXT) {
      return safe;
    }
  }
  return `${safe}${expectedExt}`;
};

export { safeCacheFilename };
