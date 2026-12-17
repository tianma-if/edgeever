import { describe, expect, test } from "bun:test";
import {
  AI_REQUEST_HEADER_LIMITS,
  mergeAiRequestHeaders,
  normalizeAiRequestHeaders,
  parseAiRequestHeaders,
  validateAiRequestHeaders,
} from "./ai-request-headers.ts";
import {
  AiCustomHeadersSchema,
  AiProviderConfigCreateSchema,
  AiProviderConfigUpdateSchema,
  AiProviderConnectionTestSchema,
} from "./schemas.ts";

const providerFields = {
  provider: "openai-compatible",
  displayName: "Test Provider",
  baseUrl: "https://example.com/v1",
  isEnabled: true,
};

describe("AI request header validation", () => {
  test("enforces header count, name, value, and total size limits", () => {
    expect(AI_REQUEST_HEADER_LIMITS).toEqual({
      maxHeaders: 20,
      maxNameLength: 64,
      maxValueLength: 4096,
      maxTotalBytes: 16 * 1024,
    });

    const twentyHeaders = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`x-header-${index}`, "value"]),
    );
    expect(validateAiRequestHeaders(twentyHeaders).ok).toBe(true);
    expect(validateAiRequestHeaders({ ...twentyHeaders, "x-header-20": "value" })).toEqual({
      ok: false,
      issue: "too_many",
    });

    expect(validateAiRequestHeaders({ ["x".repeat(64)]: "value" }).ok).toBe(true);
    expect(validateAiRequestHeaders({ ["x".repeat(65)]: "value" })).toEqual({
      ok: false,
      issue: "name_too_long",
      header: "x".repeat(65),
    });

    expect(validateAiRequestHeaders({ "x-value": "v".repeat(4096) }).ok).toBe(true);
    expect(validateAiRequestHeaders({ "x-value": "v".repeat(4097) })).toEqual({
      ok: false,
      issue: "value_too_long",
      header: "x-value",
    });

    const exactLimit = {
      "x-a": "v".repeat(4093),
      "x-b": "v".repeat(4093),
      "x-c": "v".repeat(4093),
      "x-d": "v".repeat(4093),
    };
    expect(validateAiRequestHeaders(exactLimit).ok).toBe(true);
    expect(validateAiRequestHeaders({ ...exactLimit, "x-d": "v".repeat(4094) })).toEqual({
      ok: false,
      issue: "total_too_large",
    });
  });

  test("normalizes names to lowercase and trims values", () => {
    expect(validateAiRequestHeaders({
      "X-Opencode-Session": "  ses_example  ",
      "CF-AIG-Authorization": "Bearer gateway",
    })).toEqual({
      ok: true,
      headers: {
        "x-opencode-session": "ses_example",
        "cf-aig-authorization": "Bearer gateway",
      },
    });
  });

  test("rejects forbidden framework, browser, forwarding, Cloudflare, and auth headers", () => {
    const forbiddenHeaders = [
      "host",
      "content-length",
      "connection",
      "keep-alive",
      "transfer-encoding",
      "te",
      "trailer",
      "upgrade",
      "proxy-authorization",
      "proxy-custom",
      "via",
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
      "x-forwarded-for",
      "forwarded",
      "x-real-ip",
      "true-client-ip",
      "sec-fetch-site",
      "x-edgeever-ai-headers",
      "cf-connecting-ip",
      "cf-ray",
      "cf-visitor",
      "cf-ipcountry",
      "cf-warp-tag-id",
      "cf-worker",
      "authorization",
      "x-api-key",
      "x-goog-api-key",
    ];

    for (const header of forbiddenHeaders) {
      expect(validateAiRequestHeaders({ [header]: "value" })).toEqual({
        ok: false,
        issue: "forbidden",
        header,
      });
    }
    expect(validateAiRequestHeaders({ "Sec-Fetch-Mode": "cors" })).toEqual({
      ok: false,
      issue: "forbidden",
      header: "sec-fetch-mode",
    });
  });

  test("allows cf-aig-authorization as the only cf-* exception", () => {
    expect(validateAiRequestHeaders({ "cf-aig-authorization": "Bearer token" }).ok).toBe(true);
    expect(validateAiRequestHeaders({ "CF-AIG-Authorization": "Bearer token" })).toEqual({
      ok: true,
      headers: { "cf-aig-authorization": "Bearer token" },
    });
    expect(validateAiRequestHeaders({ "cf-aig-other": "value" }).ok).toBe(false);
  });

  test("rejects case-insensitive duplicates", () => {
    expect(validateAiRequestHeaders({
      "X-Custom": "one",
      "x-custom": "two",
    })).toEqual({
      ok: false,
      issue: "duplicate",
      header: "x-custom",
    });
  });

  test("rejects CR/LF, NUL, control characters, empty values, and invalid names", () => {
    for (const value of ["a\r\nX-Evil: 1", "a\nb", "a\rb", "a\0b", "a\u0001b", "a\u007fb", "a\tb"]) {
      expect(validateAiRequestHeaders({ "x-custom": value })).toEqual({
        ok: false,
        issue: "invalid_value",
        header: "x-custom",
      });
    }
    expect(validateAiRequestHeaders({ "x-custom": "" }).issue).toBe("invalid_value");
    expect(validateAiRequestHeaders({ "x-custom": "   " }).issue).toBe("invalid_value");
    expect(validateAiRequestHeaders({ "x-custom": 123 }).issue).toBe("invalid_value");

    for (const name of ["", "x custom", "x:custom", "x\tcustom", "x\u00e9"]) {
      expect(validateAiRequestHeaders({ [name]: "value" })).toEqual({
        ok: false,
        issue: "invalid_name",
        header: name,
      });
    }
    for (const value of [null, [], "headers", 1]) {
      expect(validateAiRequestHeaders(value)).toEqual({ ok: false, issue: "invalid_headers" });
    }
  });

  test("normalizes and parses headers safely", () => {
    expect(normalizeAiRequestHeaders({ "X-Test": " value " })).toEqual({ "x-test": "value" });
    expect(normalizeAiRequestHeaders({})).toEqual({});
    expect(normalizeAiRequestHeaders({ authorization: "Bearer nope" })).toBeNull();

    expect(parseAiRequestHeaders({ "X-Test": " value " })).toEqual({ "x-test": "value" });
    expect(parseAiRequestHeaders({})).toBeUndefined();
    expect(parseAiRequestHeaders({ authorization: "Bearer nope" })).toBeUndefined();
    expect(parseAiRequestHeaders({ "x-test": "line\r\nbreak" })).toBeUndefined();
    expect(parseAiRequestHeaders(null)).toBeUndefined();
    expect(parseAiRequestHeaders("headers")).toBeUndefined();
  });

  test("merges normalized headers with extra overriding base", () => {
    expect(mergeAiRequestHeaders({
      "Content-Type": "application/json",
      Authorization: "Bearer base",
      "X-Base": "one",
    }, {
      "X-Base": "two",
      "X-New": "  value  ",
      "CF-AIG-Authorization": "Bearer gateway",
    })).toEqual({
      "content-type": "application/json",
      authorization: "Bearer base",
      "x-base": "two",
      "x-new": "value",
      "cf-aig-authorization": "Bearer gateway",
    });
  });

  test("never merges forbidden or invalid extra headers over base headers", () => {
    expect(mergeAiRequestHeaders({
      Authorization: "Bearer base",
      "content-type": "application/json",
    }, {
      authorization: "Bearer injected",
      "x-api-key": "injected",
      "x-forwarded-for": "203.0.113.1",
      "cf-ray": "ray",
      "x-custom": "line\r\nbreak",
      "x-opencode-session": "  ses_ok  ",
    })).toEqual({
      authorization: "Bearer base",
      "content-type": "application/json",
      "x-opencode-session": "ses_ok",
    });
    expect(mergeAiRequestHeaders(undefined, undefined)).toEqual({});
  });
});

describe("AI custom headers schemas", () => {
  test("AiCustomHeadersSchema outputs normalized headers and rejects forbidden headers", () => {
    expect(AiCustomHeadersSchema.parse({ "X-Test": "  value  " })).toEqual({ "x-test": "value" });
    expect(AiCustomHeadersSchema.parse({})).toEqual({});
    expect(AiCustomHeadersSchema.safeParse({ authorization: "Bearer nope" }).success).toBe(false);
    expect(AiCustomHeadersSchema.safeParse({ "X-Test": "a\r\nb" }).success).toBe(false);
    expect(AiCustomHeadersSchema.safeParse({ "X-Test": "one", "x-test": "two" }).success).toBe(false);
  });

  test("provider config and connection test schemas accept customHeaders", () => {
    const createInput = AiProviderConfigCreateSchema.parse({
      ...providerFields,
      apiKey: "secret",
      customHeaders: { "X-Test": "  value  " },
    });
    expect(createInput.customHeaders).toEqual({ "x-test": "value" });
    expect(AiProviderConfigCreateSchema.parse({ ...providerFields, apiKey: "secret" }).customHeaders).toBeUndefined();

    expect(AiProviderConfigUpdateSchema.parse(providerFields).customHeaders).toBeUndefined();
    expect(AiProviderConfigUpdateSchema.parse({ ...providerFields, customHeaders: null }).customHeaders).toBeNull();
    expect(AiProviderConfigUpdateSchema.parse({
      ...providerFields,
      customHeaders: { "X-Test": "value" },
    }).customHeaders).toEqual({ "x-test": "value" });
    expect(AiProviderConfigUpdateSchema.safeParse({
      ...providerFields,
      customHeaders: { "x-forwarded-for": "203.0.113.1" },
    }).success).toBe(false);

    expect(AiProviderConnectionTestSchema.parse({
      modelId: "test-model",
      customHeaders: { "X-Test": "  value  " },
    }).customHeaders).toEqual({ "x-test": "value" });
  });
});
