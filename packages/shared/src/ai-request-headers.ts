export const AI_REQUEST_HEADER_LIMITS = {
  maxHeaders: 20,
  maxNameLength: 64,
  maxValueLength: 4096,
  maxTotalBytes: 16 * 1024,
} as const;

export type AiRequestHeaderValidationIssue =
  | "invalid_headers"
  | "too_many"
  | "invalid_name"
  | "name_too_long"
  | "forbidden"
  | "invalid_value"
  | "value_too_long"
  | "duplicate"
  | "total_too_large";

export type AiRequestHeaderValidationResult =
  | { ok: true; headers: Record<string, string> }
  | { ok: false; issue: AiRequestHeaderValidationIssue; header?: string };

const AI_REQUEST_HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const FORBIDDEN_HEADER_NAMES = new Set([
  // Framing and hop-by-hop headers.
  "host",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "proxy-authorization",
  "proxy-connection",
  "via",
  // Browser and request semantics managed by the client.
  "cookie",
  "cookie2",
  "set-cookie",
  "origin",
  "referer",
  "user-agent",
  "accept",
  "accept-encoding",
  "content-type",
  "content-encoding",
  "content-language",
  "expect",
  "date",
  "range",
  // Forwarding and identity headers.
  "forwarded",
  "x-real-ip",
  "true-client-ip",
  // Built-in authentication headers.
  "authorization",
  "x-api-key",
  "x-goog-api-key",
]);

const FORBIDDEN_HEADER_PREFIXES = [
  "proxy-",
  "x-forwarded-",
  "sec-",
  "x-edgeever-",
  // Cloudflare platform headers, with cf-aig-authorization allowed as the AI Gateway auth header.
  "cf-",
] as const;

const isForbiddenAiRequestHeader = (name: string) => {
  const normalizedName = name.toLowerCase();
  if (normalizedName === "cf-aig-authorization") return false;
  if (FORBIDDEN_HEADER_NAMES.has(normalizedName)) return true;
  return FORBIDDEN_HEADER_PREFIXES.some((prefix) => normalizedName.startsWith(prefix));
};

let utf8Encoder: TextEncoder | null = null;

// Create TextEncoder lazily inside validation, with a pure-JS UTF-8 fallback
// for restricted contexts (such as extension background bundles in node:vm).
const utf8ByteLength = (value: string) => {
  if (!utf8Encoder && typeof TextEncoder === "function") utf8Encoder = new TextEncoder();
  if (utf8Encoder) return utf8Encoder.encode(value).byteLength;
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else bytes += 3;
  }
  return bytes;
};

const hasControlCharacter = (value: string) => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
};

const defineHeader = (headers: Record<string, string>, name: string, value: string) => {
  Object.defineProperty(headers, name, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
};

export const validateAiRequestHeaders = (value: unknown): AiRequestHeaderValidationResult => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issue: "invalid_headers" };
  }

  const entries = Object.entries(value);
  if (entries.length > AI_REQUEST_HEADER_LIMITS.maxHeaders) {
    return { ok: false, issue: "too_many" };
  }

  const headers: Record<string, string> = {};
  const seenNames = new Set<string>();
  let totalBytes = 0;

  for (const [rawName, rawValue] of entries) {
    if (rawName.length > AI_REQUEST_HEADER_LIMITS.maxNameLength) {
      return { ok: false, issue: "name_too_long", header: rawName };
    }
    if (!AI_REQUEST_HEADER_NAME_PATTERN.test(rawName)) {
      return { ok: false, issue: "invalid_name", header: rawName };
    }

    const name = rawName.toLowerCase();
    if (isForbiddenAiRequestHeader(name)) {
      return { ok: false, issue: "forbidden", header: name };
    }
    if (typeof rawValue !== "string" || hasControlCharacter(rawValue)) {
      return { ok: false, issue: "invalid_value", header: name };
    }

    const trimmedValue = rawValue.trim();
    if (!trimmedValue) {
      return { ok: false, issue: "invalid_value", header: name };
    }
    if (trimmedValue.length > AI_REQUEST_HEADER_LIMITS.maxValueLength) {
      return { ok: false, issue: "value_too_long", header: name };
    }
    if (seenNames.has(name)) {
      return { ok: false, issue: "duplicate", header: name };
    }

    seenNames.add(name);
    totalBytes += utf8ByteLength(name) + utf8ByteLength(trimmedValue);
    if (totalBytes > AI_REQUEST_HEADER_LIMITS.maxTotalBytes) {
      return { ok: false, issue: "total_too_large" };
    }
    defineHeader(headers, name, trimmedValue);
  }

  return { ok: true, headers };
};

export const normalizeAiRequestHeaders = (value: unknown): Record<string, string> | null => {
  const result = validateAiRequestHeaders(value);
  return result.ok ? result.headers : null;
};

export const parseAiRequestHeaders = (value: unknown): Record<string, string> | undefined => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const headers = normalizeAiRequestHeaders(value);
  if (!headers || Object.keys(headers).length === 0) return undefined;
  return headers;
};

export const mergeAiRequestHeaders = (
  base?: Record<string, string> | null,
  extra?: Record<string, string> | null,
): Record<string, string> => {
  const merged: Record<string, string> = {};

  if (base && typeof base === "object" && !Array.isArray(base)) {
    for (const [name, value] of Object.entries(base)) {
      if (typeof value !== "string") continue;
      defineHeader(merged, name.toLowerCase(), value);
    }
  }

  if (extra && typeof extra === "object" && !Array.isArray(extra)) {
    for (const [name, value] of Object.entries(extra)) {
      const result = validateAiRequestHeaders({ [name]: value });
      if (!result.ok) continue;
      for (const [normalizedName, normalizedValue] of Object.entries(result.headers)) {
        defineHeader(merged, normalizedName, normalizedValue);
      }
    }
  }

  return merged;
};
