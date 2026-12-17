import { validateAiRequestHeaders, type AiRequestHeaderValidationIssue } from "@edgeever/shared";

export type CustomHeadersParseIssue = AiRequestHeaderValidationIssue | "invalid_format";

export type CustomHeadersParseResult =
  | { ok: true; headers: Record<string, string> }
  | { ok: false; issue: CustomHeadersParseIssue; header?: string };

const splitHeaderLines = (text: string) => text.split(/\r\n|\n|\r/);

/**
 * Parse one `Name: Value` header per line and validate the result with the
 * shared request-header rules. Blank lines are ignored; values are never
 * echoed back in error results, which only carry the offending header name.
 */
export const parseCustomHeadersText = (text: string): CustomHeadersParseResult => {
  const headers: Record<string, string> = {};
  const seenNames = new Set<string>();

  for (const line of splitHeaderLines(text)) {
    if (!line.trim()) continue;
    const colonIndex = line.indexOf(":");
    if (colonIndex === -1) return { ok: false, issue: "invalid_format" };
    const name = line.slice(0, colonIndex).trim();
    const value = line.slice(colonIndex + 1).trim();
    if (!name) return { ok: false, issue: "invalid_format" };

    const single = validateAiRequestHeaders({ [name]: value });
    if (!single.ok) return single;
    const entry = Object.entries(single.headers)[0];
    if (!entry) continue;
    const [normalizedName, normalizedValue] = entry;
    if (seenNames.has(normalizedName)) {
      return { ok: false, issue: "duplicate", header: normalizedName };
    }
    seenNames.add(normalizedName);
    Object.defineProperty(headers, normalizedName, {
      value: normalizedValue,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return validateAiRequestHeaders(headers);
};

const CUSTOM_HEADERS_ERROR_KEYS: Record<CustomHeadersParseIssue, string> = {
  invalid_format: "aiModel.customHeadersInvalidFormat",
  invalid_headers: "aiModel.customHeadersInvalidFormat",
  too_many: "aiModel.customHeadersTooMany",
  invalid_name: "aiModel.customHeadersInvalidName",
  name_too_long: "aiModel.customHeadersInvalidName",
  forbidden: "aiModel.customHeadersForbidden",
  invalid_value: "aiModel.customHeadersInvalidFormat",
  value_too_long: "aiModel.customHeadersInvalidFormat",
  duplicate: "aiModel.customHeadersDuplicate",
  total_too_large: "aiModel.customHeadersTooLarge",
};

export const customHeadersErrorMessageKey = (issue: CustomHeadersParseIssue) =>
  CUSTOM_HEADERS_ERROR_KEYS[issue] ?? "aiModel.customHeadersInvalidFormat";

export type CustomHeadersDraft = {
  error: Extract<CustomHeadersParseResult, { ok: false }> | null;
  dirty: boolean;
  /** `undefined` omits the field (keep saved headers on the server). */
  customHeaders: Record<string, string> | undefined;
};

/**
 * Shared form semantics for provider headers:
 * - non-empty input replaces all saved headers with the parsed draft;
 * - `clear` sends `{}` without new input;
 * - blank input without `clear` keeps saved headers by omitting the field.
 */
export const resolveCustomHeadersDraft = ({
  text,
  clear,
  hasSaved = false,
  supported = true,
}: {
  text: string;
  clear: boolean;
  hasSaved?: boolean;
  supported?: boolean;
}): CustomHeadersDraft => {
  if (!supported) return { error: null, dirty: false, customHeaders: undefined };
  if (text.trim()) {
    const parsed = parseCustomHeadersText(text);
    if (!parsed.ok) return { error: parsed, dirty: true, customHeaders: undefined };
    return { error: null, dirty: true, customHeaders: parsed.headers };
  }
  if (clear) return { error: null, dirty: hasSaved, customHeaders: {} };
  return { error: null, dirty: false, customHeaders: undefined };
};
