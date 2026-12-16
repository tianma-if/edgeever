import { describe, expect, test } from "bun:test";
import {
  buildErrorDetailsText,
  createRetryableLazyLoader,
  formatErrorSummary,
  isChunkLoadError,
} from "./lazy-with-retry.ts";

describe("lazyWithRetry helpers", () => {
  test("detects Vite, Safari, and Webpack dynamic chunk load failures", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://example.com/assets/TableEditorPane-123.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("error loading dynamically imported module"))).toBe(true);
    const chunkErr = new Error("Loading chunk 42 failed.");
    chunkErr.name = "ChunkLoadError";
    expect(isChunkLoadError(chunkErr)).toBe(true);
    expect(isChunkLoadError(new Error("Cannot read properties of undefined (reading 'id')"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  test("automatically retries transient chunk load errors once and caches resolved module", async () => {
    let calls = 0;
    let resetCount = 0;
    const Dummy = () => null;
    const controller = createRetryableLazyLoader(
      async () => {
        calls += 1;
        if (calls === 1) {
          throw new TypeError("Failed to fetch dynamically imported module");
        }
        return { default: Dummy };
      },
      () => {
        resetCount += 1;
      },
    );

    const first = await controller.load();
    expect(first.default).toBe(Dummy);
    expect(calls).toBe(2);
    expect(resetCount).toBe(0);
    expect(controller.getCached()?.default).toBe(Dummy);

    const second = await controller.load();
    expect(second.default).toBe(Dummy);
    expect(calls).toBe(2);
  });

  test("resets lazy instance on persistent failure so subsequent retry genuinely re-imports", async () => {
    let calls = 0;
    let resetCount = 0;
    const Dummy = () => null;
    const controller = createRetryableLazyLoader(
      async () => {
        calls += 1;
        if (calls <= 2) {
          throw new TypeError("Failed to fetch dynamically imported module");
        }
        return { default: Dummy };
      },
      () => {
        resetCount += 1;
      },
    );

    await expect(controller.load()).rejects.toThrow("Failed to fetch dynamically imported module");
    expect(calls).toBe(2);
    expect(resetCount).toBe(1);
    expect(controller.getCached()).toBeNull();

    const recovered = await controller.load();
    expect(recovered.default).toBe(Dummy);
    expect(calls).toBe(3);
  });

  test("does not automatically retry non-chunk errors, but still resets on failure", async () => {
    let calls = 0;
    let resetCount = 0;
    const controller = createRetryableLazyLoader(
      async () => {
        calls += 1;
        throw new Error("Syntax or evaluation error");
      },
      () => {
        resetCount += 1;
      },
    );

    await expect(controller.load()).rejects.toThrow("Syntax or evaluation error");
    expect(calls).toBe(1);
    expect(resetCount).toBe(1);
  });

  test("formats concise summary and structured clipboard details", () => {
    const err = new TypeError("Failed to fetch dynamically imported module");
    expect(formatErrorSummary(err)).toBe("TypeError: Failed to fetch dynamically imported module");
    expect(formatErrorSummary(new Error("x".repeat(300)), 50).length).toBe(50);

    const details = buildErrorDetailsText(err, {
      componentStack: "\n    at TableEditorPane",
      href: "https://notes.example.com/notes/123",
    });
    expect(details).toContain("Name: TypeError");
    expect(details).toContain("Message: Failed to fetch dynamically imported module");
    expect(details).toContain("URL: https://notes.example.com/notes/123");
    expect(details).toContain("Component Stack:\nat TableEditorPane");
  });
});
