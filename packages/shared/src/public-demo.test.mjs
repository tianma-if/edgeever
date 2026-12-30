import { describe, expect, test } from "bun:test";
import { SELF_HOSTED_INSTANCE_URL_PLACEHOLDER, normalizeInstanceUrl, resolveInstanceUrlInput } from "./public-demo.ts";

describe("self-hosted instance URL normalization", () => {
  test("provides a non-example.com placeholder for self-hosted instances", () => {
    expect(SELF_HOSTED_INSTANCE_URL_PLACEHOLDER).toBe("https://notes.yourdomain.com");
    expect(SELF_HOSTED_INSTANCE_URL_PLACEHOLDER).not.toContain("example.com");
    expect(SELF_HOSTED_INSTANCE_URL_PLACEHOLDER).not.toContain("demo.edgeever.org");
  });

  test("trims user input without rewriting hosts", () => {
    expect(resolveInstanceUrlInput(" https://notes.yourdomain.com ")).toBe("https://notes.yourdomain.com");
    expect(resolveInstanceUrlInput("notes.yourdomain.com")).toBe("notes.yourdomain.com");
    expect(resolveInstanceUrlInput("")).toBe("");
  });

  test("prefixes https when a host has no protocol", () => {
    expect(normalizeInstanceUrl("example.workers.dev")).toBe("https://example.workers.dev");
    expect(normalizeInstanceUrl(" example.workers.dev/ ")).toBe("https://example.workers.dev");
    expect(normalizeInstanceUrl("https://notes.yourdomain.com/")).toBe("https://notes.yourdomain.com");
    expect(normalizeInstanceUrl("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
    expect(normalizeInstanceUrl("ftp://example.com")).toBe("ftp://example.com");
    expect(normalizeInstanceUrl("")).toBe("");
  });
});
