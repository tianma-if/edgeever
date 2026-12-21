import { resolveAudioMimeType, resolveResourceUploadMimeType, type Resource } from "@edgeever/shared";
import type { AppContext, AuthContext } from "./api-context";
import { AppError } from "./app-error";
import { encodeBase64Data } from "./mcp-json-rpc";
import { resolveObjectStorage } from "./object-storage";
import { getResourceRow, mapResource } from "./resource-service";
import { assertNotebookAccess, type NotebookAccess } from "./token-notebook-access";

export const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_INLINE_AUDIO_BYTES = 4 * 1024 * 1024;
export const DEFAULT_TEXT_READ_BYTES = 64 * 1024;
export const MAX_TEXT_READ_BYTES = 256 * 1024;

const INLINE_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const INLINE_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/ogg",
  "audio/opus",
  "audio/webm",
  "audio/aac",
  "audio/flac",
  "audio/x-flac",
]);

const INLINE_TEXT_MIME_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "application/problem+json",
  "application/xml",
  "application/xhtml+xml",
  "application/javascript",
  "application/ecmascript",
  "application/typescript",
  "application/x-javascript",
  "application/yaml",
  "application/x-yaml",
  "application/toml",
  "application/sql",
  "application/x-sh",
  "application/x-shellscript",
  "application/x-ndjson",
  "application/jsonl",
  "application/graphql",
  "application/x-www-form-urlencoded",
  "image/svg+xml",
]);

const TEXT_FILE_EXTENSIONS = new Set([
  "txt", "md", "markdown", "mdx", "log", "json", "jsonc", "json5", "jsonl", "ndjson",
  "csv", "tsv", "xml", "yaml", "yml", "toml", "ini", "conf", "cfg", "env", "properties",
  "sql", "sh", "bash", "zsh", "fish", "ps1", "bat", "cmd",
  "js", "mjs", "cjs", "ts", "mts", "cts", "jsx", "tsx",
  "py", "rb", "php", "go", "rs", "java", "kt", "kts", "swift", "scala",
  "c", "h", "cc", "cpp", "cxx", "hpp", "cs", "m", "mm", "lua", "r", "dart", "ex", "exs",
  "html", "htm", "css", "scss", "sass", "less", "svg", "graphql", "gql",
  "diff", "patch", "dockerfile", "gitignore", "editorconfig", "makefile", "cmake",
]);

const TEXT_EXACT_FILENAMES = new Set([
  "dockerfile", "makefile", "procfile", "gemfile", "rakefile", "caddyfile",
  ".gitignore", ".gitattributes", ".editorconfig", ".npmrc", ".nvmrc", ".env",
]);

export type ReadResourceResult =
  | {
    available: true;
    mode: "image";
    resource: Resource;
    image: {
      data: string;
      mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
    };
  }
  | {
    available: true;
    mode: "audio";
    resource: Resource;
    audio: {
      data: string;
      mimeType: string;
    };
  }
  | {
    available: true;
    mode: "text";
    resource: Resource;
    mimeType: string;
    encoding: "utf-8";
    text: string;
    offset: number;
    bytesRead: number;
    totalBytes: number;
    truncated: boolean;
    hasMore: boolean;
    nextOffset: number | null;
  }
  | {
    available: false;
    mode: "unavailable";
    reason:
      | "image_too_large"
      | "audio_too_large"
      | "unsupported_media_type"
      | "binary_content"
      | "non_utf8_content"
      | "empty_resource";
    message: string;
    resource: Resource;
    canDownload: boolean;
    maxBytes?: number;
  };

export const isInlineTextResource = (mimeType: string, filename: string | null): boolean => {
  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalizedMime.startsWith("text/")) return true;
  if (INLINE_TEXT_MIME_TYPES.has(normalizedMime)) return true;
  if (normalizedMime.endsWith("+json") || normalizedMime.endsWith("+xml")) return true;

  if (!normalizedMime || normalizedMime === "application/octet-stream") {
    const trimmedName = (filename ?? "").trim().toLowerCase();
    if (!trimmedName) return false;
    if (TEXT_EXACT_FILENAMES.has(trimmedName)) return true;
    const ext = /\.([a-z0-9]+)$/i.exec(trimmedName)?.[1]?.toLowerCase();
    return Boolean(ext && TEXT_FILE_EXTENSIONS.has(ext));
  }

  return false;
};

/**
 * Reads at most `limit` bytes from a stream and cancels immediately if the
 * stream tries to produce more than `limit` bytes.
 */
const readBoundedStream = async (
  body: ReadableStream<Uint8Array>,
  limit: number,
  failOnOverflow: boolean,
): Promise<{ bytes: Uint8Array; overflowed: boolean }> => {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > limit) {
        if (failOnOverflow) {
          await reader.cancel().catch(() => undefined);
          return { bytes: new Uint8Array(0), overflowed: true };
        }
        const remaining = limit - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          total += remaining;
        }
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Bun 1.3.x throws TypeError when releasing a buffered native stream reader.
    }
  }

  if (chunks.length === 0) return { bytes: new Uint8Array(0), overflowed: false };
  if (chunks.length === 1) return { bytes: chunks[0]!, overflowed: false };
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes: merged, overflowed: false };
};

const utf8LeadSequenceLength = (leadByte: number): number => {
  if (leadByte < 0x80) return 1;
  if (leadByte >= 0xc2 && leadByte <= 0xdf) return 2;
  if (leadByte >= 0xe0 && leadByte <= 0xef) return 3;
  if (leadByte >= 0xf0 && leadByte <= 0xf4) return 4;
  return 0;
};

/**
 * Trims a trailing incomplete UTF-8 sequence when reading a non-final byte
 * slice so paginated reads align cleanly on UTF-8 character boundaries.
 */
const trimIncompleteTrailingUtf8 = (bytes: Uint8Array): Uint8Array => {
  if (bytes.byteLength === 0) return bytes;
  let index = bytes.byteLength - 1;
  const floor = Math.max(0, bytes.byteLength - 4);
  while (index > floor && (bytes[index]! & 0xc0) === 0x80) {
    index -= 1;
  }
  const lead = bytes[index]!;
  if ((lead & 0xc0) === 0x80) {
    // Four trailing continuation bytes without a lead byte is invalid UTF-8;
    // keep the slice intact so the fatal decoder reports non_utf8_content.
    return bytes;
  }
  const expected = utf8LeadSequenceLength(lead);
  const available = bytes.byteLength - index;
  if (expected > 1 && available < expected && index > 0) {
    return bytes.subarray(0, index);
  }
  return bytes;
};

/**
 * When a caller manually passes an unaligned positive byte offset in the middle
 * of a multibyte UTF-8 character, skip up to 3 leading continuation bytes for
 * decoding while preserving the underlying byte count so pagination advances.
 */
const skipLeadingUtf8Continuations = (bytes: Uint8Array): Uint8Array => {
  let skip = 0;
  while (skip < 3 && skip < bytes.byteLength && (bytes[skip]! & 0xc0) === 0x80) {
    skip += 1;
  }
  return skip > 0 ? bytes.subarray(skip) : bytes;
};

const parsePaginationInt = (
  value: unknown,
  name: string,
  defaultValue: number,
  min: number,
  max: number,
) => {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new AppError("invalid_params", `${name} must be an integer between ${min} and ${max}.`, 400);
  }
  return value;
};

export const readWorkspaceResource = async (
  context: AppContext,
  auth: AuthContext,
  input: {
    resourceId: string;
    offset?: unknown;
    maxBytes?: unknown;
  },
  notebookAccess: NotebookAccess,
  options?: { includeAudio?: boolean },
): Promise<ReadResourceResult> => {
  const offset = parsePaginationInt(input.offset, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
  const maxBytes = parsePaginationInt(input.maxBytes, "maxBytes", DEFAULT_TEXT_READ_BYTES, 1, MAX_TEXT_READ_BYTES);

  const db = context.env.storage.db;
  const row = await getResourceRow(db, auth.workspaceId, input.resourceId);
  if (!row) {
    throw new AppError("not_found", "Resource not found", 404);
  }

  const memo = await db.prepare(
    `SELECT notebook_id FROM memos WHERE id = ? AND workspace_id = ?`,
  ).bind(row.memo_id, auth.workspaceId).first<{ notebook_id: string }>();
  if (!memo) {
    throw new AppError("not_found", "Resource not found", 404);
  }
  assertNotebookAccess(notebookAccess, "read", memo.notebook_id, "read this resource");

  const resource = mapResource(row);
  const mimeType = resolveResourceUploadMimeType(row.filename ?? "", row.mime_type);

  if (INLINE_IMAGE_MIME_TYPES.has(mimeType)) {
    if (row.byte_size <= 0) {
      return {
        available: false,
        mode: "unavailable",
        reason: "empty_resource",
        message: "This image resource is empty.",
        resource,
        canDownload: false,
      };
    }
    if (row.byte_size > MAX_INLINE_IMAGE_BYTES) {
      return {
        available: false,
        mode: "unavailable",
        reason: "image_too_large",
        message: `Image exceeds the 4 MiB inline limit (${row.byte_size} bytes). Call create_resource_download_url to download it locally.`,
        resource,
        canDownload: true,
        maxBytes: MAX_INLINE_IMAGE_BYTES,
      };
    }

    const storage = await resolveObjectStorage(context.env, row.storage_config_id);
    const object = await storage.store.get(row.object_key);
    if (!object) {
      throw new AppError("not_found", "Resource object not found", 404);
    }
    if (object.size > MAX_INLINE_IMAGE_BYTES) {
      await object.body.cancel().catch(() => undefined);
      return {
        available: false,
        mode: "unavailable",
        reason: "image_too_large",
        message: `Image exceeds the 4 MiB inline limit (${object.size} bytes). Call create_resource_download_url to download it locally.`,
        resource,
        canDownload: true,
        maxBytes: MAX_INLINE_IMAGE_BYTES,
      };
    }

    const { bytes, overflowed } = await readBoundedStream(object.body, MAX_INLINE_IMAGE_BYTES, true);
    if (overflowed) {
      return {
        available: false,
        mode: "unavailable",
        reason: "image_too_large",
        message: "Image exceeds the 4 MiB inline limit. Call create_resource_download_url to download it locally.",
        resource,
        canDownload: true,
        maxBytes: MAX_INLINE_IMAGE_BYTES,
      };
    }
    if (bytes.byteLength === 0) {
      return {
        available: false,
        mode: "unavailable",
        reason: "empty_resource",
        message: "This image resource is empty.",
        resource,
        canDownload: false,
      };
    }

    return {
      available: true,
      mode: "image",
      resource,
      image: {
        data: encodeBase64Data(bytes),
        mimeType: mimeType as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
      },
    };
  }

  const audioMimeType = options?.includeAudio === false
    ? null
    : INLINE_AUDIO_MIME_TYPES.has(mimeType)
      ? mimeType
      : mimeType === "application/octet-stream"
        ? resolveAudioMimeType(mimeType, row.filename)
        : null;
  if (audioMimeType && INLINE_AUDIO_MIME_TYPES.has(audioMimeType)) {
    if (row.byte_size <= 0) {
      return {
        available: false,
        mode: "unavailable",
        reason: "empty_resource",
        message: "This audio resource is empty.",
        resource,
        canDownload: false,
      };
    }
    if (row.byte_size > MAX_INLINE_AUDIO_BYTES) {
      return {
        available: false,
        mode: "unavailable",
        reason: "audio_too_large",
        message: `Audio exceeds the 4 MiB inline limit (${row.byte_size} bytes). Call create_resource_download_url to download it locally.`,
        resource,
        canDownload: true,
        maxBytes: MAX_INLINE_AUDIO_BYTES,
      };
    }

    const storage = await resolveObjectStorage(context.env, row.storage_config_id);
    const object = await storage.store.get(row.object_key);
    if (!object) {
      throw new AppError("not_found", "Resource object not found", 404);
    }
    if (object.size > MAX_INLINE_AUDIO_BYTES) {
      await object.body.cancel().catch(() => undefined);
      return {
        available: false,
        mode: "unavailable",
        reason: "audio_too_large",
        message: `Audio exceeds the 4 MiB inline limit (${object.size} bytes). Call create_resource_download_url to download it locally.`,
        resource,
        canDownload: true,
        maxBytes: MAX_INLINE_AUDIO_BYTES,
      };
    }

    const { bytes, overflowed } = await readBoundedStream(object.body, MAX_INLINE_AUDIO_BYTES, true);
    if (overflowed) {
      return {
        available: false,
        mode: "unavailable",
        reason: "audio_too_large",
        message: "Audio exceeds the 4 MiB inline limit. Call create_resource_download_url to download it locally.",
        resource,
        canDownload: true,
        maxBytes: MAX_INLINE_AUDIO_BYTES,
      };
    }
    if (bytes.byteLength === 0) {
      return {
        available: false,
        mode: "unavailable",
        reason: "empty_resource",
        message: "This audio resource is empty.",
        resource,
        canDownload: false,
      };
    }

    return {
      available: true,
      mode: "audio",
      resource,
      audio: {
        data: encodeBase64Data(bytes),
        mimeType: audioMimeType,
      },
    };
  }

  if (isInlineTextResource(mimeType, row.filename)) {
    const declaredTotalBytes = Math.max(0, row.byte_size);
    if (declaredTotalBytes === 0 || offset >= declaredTotalBytes) {
      return {
        available: true,
        mode: "text",
        resource,
        mimeType,
        encoding: "utf-8",
        text: "",
        offset,
        bytesRead: 0,
        totalBytes: declaredTotalBytes,
        truncated: false,
        hasMore: false,
        nextOffset: null,
      };
    }

    const requestLength = Math.min(maxBytes, declaredTotalBytes - offset);
    // Fetch at least 4 bytes when available so a tiny maxBytes (1–3) on a
    // multibyte UTF-8 character can still decode the leading character cleanly.
    const fetchLength = Math.min(Math.max(requestLength, 4), declaredTotalBytes - offset);
    const storage = await resolveObjectStorage(context.env, row.storage_config_id);
    const object = await storage.store.get(row.object_key, {
      range: { offset, length: fetchLength },
    });
    if (!object) {
      throw new AppError("not_found", "Resource object not found", 404);
    }

    const totalBytes = Math.max(0, Number.isFinite(object.size) ? object.size : declaredTotalBytes);
    if (offset >= totalBytes) {
      await object.body.cancel().catch(() => undefined);
      return {
        available: true,
        mode: "text",
        resource,
        mimeType,
        encoding: "utf-8",
        text: "",
        offset,
        bytesRead: 0,
        totalBytes,
        truncated: false,
        hasMore: false,
        nextOffset: null,
      };
    }

    const expectedFetchLength = Math.min(fetchLength, totalBytes - offset);
    const { bytes: fetchedBytes } = await readBoundedStream(object.body, expectedFetchLength, false);
    const firstCharLength = fetchedBytes.byteLength > 0 ? utf8LeadSequenceLength(fetchedBytes[0]!) : 0;
    const effectiveLimit = firstCharLength > requestLength
      ? Math.min(firstCharLength, fetchedBytes.byteLength)
      : Math.min(requestLength, fetchedBytes.byteLength);
    const rawBytes = fetchedBytes.subarray(0, effectiveLimit);

    if (rawBytes.includes(0)) {
      return {
        available: false,
        mode: "unavailable",
        reason: "binary_content",
        message: "This resource contains binary data and cannot be read as UTF-8 text. Call create_resource_download_url to download it locally.",
        resource,
        canDownload: true,
      };
    }

    const hasMoreRaw = offset + rawBytes.byteLength < totalBytes;
    const alignedBytes = hasMoreRaw ? trimIncompleteTrailingUtf8(rawBytes) : rawBytes;
    const decodable = offset > 0 ? skipLeadingUtf8Continuations(alignedBytes) : alignedBytes;

    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(decodable);
    } catch {
      return {
        available: false,
        mode: "unavailable",
        reason: "non_utf8_content",
        message: "This resource is not valid UTF-8 text. Call create_resource_download_url to download it locally.",
        resource,
        canDownload: true,
      };
    }

    const bytesRead = alignedBytes.byteLength;
    const hasMore = offset + bytesRead < totalBytes;
    return {
      available: true,
      mode: "text",
      resource,
      mimeType,
      encoding: "utf-8",
      text,
      offset,
      bytesRead,
      totalBytes,
      truncated: hasMore,
      hasMore,
      nextOffset: hasMore ? offset + bytesRead : null,
    };
  }

  return {
    available: false,
    mode: "unavailable",
    reason: "unsupported_media_type",
    message: `Resources of type ${mimeType || "application/octet-stream"} cannot be read inline. Call create_resource_download_url to download the file locally.`,
    resource,
    canDownload: true,
  };
};
