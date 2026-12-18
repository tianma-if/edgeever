import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  customHeadersErrorMessageKey,
  parseCustomHeadersText,
  resolveCustomHeadersDraft,
} from "./ai-provider-headers.ts";

describe("parseCustomHeadersText", () => {
  test("parses one Name: Value per line, skips blank lines, trims, and lowercases names", () => {
    const result = parseCustomHeadersText(
      "  X-OpenCode-Session : ses_abc  \n\n  cf-aig-authorization: Bearer token:extra\r\n  X-Custom-ID: 42  \n",
    );
    expect(result).toEqual({
      ok: true,
      headers: {
        "x-opencode-session": "ses_abc",
        "cf-aig-authorization": "Bearer token:extra",
        "x-custom-id": "42",
      },
    });
  });

  test("treats blank text as an empty header set", () => {
    expect(parseCustomHeadersText("")).toEqual({ ok: true, headers: {} });
    expect(parseCustomHeadersText(" \n\r\n \t ")).toEqual({ ok: true, headers: {} });
  });

  test("rejects lines without a colon or with an empty name", () => {
    expect(parseCustomHeadersText("x-custom-header")).toEqual({ ok: false, issue: "invalid_format" });
    expect(parseCustomHeadersText(": value")).toEqual({ ok: false, issue: "invalid_format" });
    expect(parseCustomHeadersText("  : value")).toEqual({ ok: false, issue: "invalid_format" });
  });

  test("reports invalid header names", () => {
    const result = parseCustomHeadersText("bad name: value");
    expect(result).toEqual({ ok: false, issue: "invalid_name", header: "bad name" });
    expect(customHeadersErrorMessageKey(result.issue)).toBe("aiModel.customHeadersInvalidName");
  });

  test("keeps shared forbidden-header rules including the cf-aig-authorization exception", () => {
    for (const name of ["authorization", "x-api-key", "x-forwarded-for", "proxy-authorization", "cf-ray"]) {
      const result = parseCustomHeadersText(`${name}: secret-value`);
      expect(result).toEqual({ ok: false, issue: "forbidden", header: name });
    }
    expect(parseCustomHeadersText("cf-aig-authorization: secret-value")).toEqual({
      ok: true,
      headers: { "cf-aig-authorization": "secret-value" },
    });
    expect(customHeadersErrorMessageKey("forbidden")).toBe("aiModel.customHeadersForbidden");
  });

  test("reports case-insensitive duplicate names", () => {
    expect(parseCustomHeadersText("X-Test: one\nx-test: two")).toEqual({
      ok: false,
      issue: "duplicate",
      header: "x-test",
    });
    expect(customHeadersErrorMessageKey("duplicate")).toBe("aiModel.customHeadersDuplicate");
  });

  test("reports invalid values, oversized header sets, and maps issues to localized messages", () => {
    expect(parseCustomHeadersText("x-test:")).toEqual({ ok: false, issue: "invalid_value", header: "x-test" });
    expect(parseCustomHeadersText("x-test: bad\u0000value")).toEqual({
      ok: false,
      issue: "invalid_value",
      header: "x-test",
    });
    const tooMany = Array.from({ length: 21 }, (_, index) => `x-header-${index}: value`).join("\n");
    expect(parseCustomHeadersText(tooMany)).toEqual({ ok: false, issue: "too_many" });
    const totalTooLarge = Array.from({ length: 5 }, (_, index) => `x-header-${index}: ${"v".repeat(4000)}`).join("\n");
    expect(parseCustomHeadersText(totalTooLarge)).toEqual({ ok: false, issue: "total_too_large" });

    expect(customHeadersErrorMessageKey("invalid_format")).toBe("aiModel.customHeadersInvalidFormat");
    expect(customHeadersErrorMessageKey("invalid_value")).toBe("aiModel.customHeadersInvalidFormat");
    expect(customHeadersErrorMessageKey("too_many")).toBe("aiModel.customHeadersTooMany");
    expect(customHeadersErrorMessageKey("total_too_large")).toBe("aiModel.customHeadersTooLarge");
  });

  test("never includes header values in error results", () => {
    const secret = "ses_super_secret_value";
    const result = parseCustomHeadersText(`authorization: ${secret}`);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});

describe("resolveCustomHeadersDraft", () => {
  test("omits headers when unsupported or left blank without clearing", () => {
    expect(resolveCustomHeadersDraft({ text: "x-test: value", clear: false, supported: false }))
      .toEqual({ error: null, dirty: false, customHeaders: undefined });
    expect(resolveCustomHeadersDraft({ text: "  \n", clear: false, hasSaved: true }))
      .toEqual({ error: null, dirty: false, customHeaders: undefined });
  });

  test("parses non-empty input into a full replacement payload", () => {
    expect(resolveCustomHeadersDraft({ text: "X-Test: value", clear: false, hasSaved: true }))
      .toEqual({ error: null, dirty: true, customHeaders: { "x-test": "value" } });
  });

  test("reports invalid input as dirty with no payload", () => {
    expect(resolveCustomHeadersDraft({ text: "not-a-header", clear: false, hasSaved: true })).toEqual({
      error: { ok: false, issue: "invalid_format" },
      dirty: true,
      customHeaders: undefined,
    });
  });

  test("clear sends an empty object and is dirty only when saved headers exist", () => {
    expect(resolveCustomHeadersDraft({ text: "", clear: true, hasSaved: true }))
      .toEqual({ error: null, dirty: true, customHeaders: {} });
    expect(resolveCustomHeadersDraft({ text: "", clear: true, hasSaved: false }))
      .toEqual({ error: null, dirty: false, customHeaders: {} });
  });

  test("typed input takes precedence over the clear flag", () => {
    expect(resolveCustomHeadersDraft({ text: "x-new: value", clear: true, hasSaved: true }))
      .toEqual({ error: null, dirty: true, customHeaders: { "x-new": "value" } });
  });
});

describe("provider settings header behavior", () => {
  test("provider card stateful header scenarios pass in an isolated subprocess", () => {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./AiProviderCard.fixture.mjs", import.meta.url))],
      {
        cwd: fileURLToPath(new URL("../../../../../", import.meta.url)),
        encoding: "utf8",
        timeout: 25_000,
      },
    );
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("AiProviderCard custom header scenarios passed");
  }, 30_000);
});
