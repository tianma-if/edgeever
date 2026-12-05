import { describe, expect, test } from "bun:test";
import {
  combineResourceSummaries,
  formatResourceSummaryScope,
  readCachedResourceSummary,
  summarizeResources,
  writeCachedResourceSummary,
} from "./resource-summary-cache.ts";

const createMemoryStorage = () => {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
};

describe("resource summary cache", () => {
  test("summarizes and combines resource totals", () => {
    const staged = summarizeResources([
      { byteSize: 120, kind: "image" },
      { byteSize: 80, kind: "attachment" },
    ]);
    expect(staged).toEqual({
      totalCount: 2,
      totalBytes: 200,
      imageCount: 1,
      attachmentCount: 1,
    });
    expect(
      combineResourceSummaries(
        { totalCount: 18967, totalBytes: 6028160339, imageCount: 18112, attachmentCount: 855 },
        staged,
      ),
    ).toEqual({
      totalCount: 18969,
      totalBytes: 6028160539,
      imageCount: 18113,
      attachmentCount: 856,
    });
  });

  test("persists and reads scoped server summaries while ignoring malformed values", () => {
    const storage = createMemoryStorage();
    const scope = formatResourceSummaryScope("https://Notes.Example.com", "user-1");
    expect(scope).toBe("https://notes.example.com|user-1");
    expect(readCachedResourceSummary(scope, storage)).toBeNull();

    const summary = { totalCount: 18967, totalBytes: 6028160339, imageCount: 18112, attachmentCount: 855 };
    writeCachedResourceSummary(scope, summary, storage);
    expect(readCachedResourceSummary(scope, storage)).toEqual(summary);
    expect(readCachedResourceSummary(formatResourceSummaryScope("https://notes.example.com", "user-2"), storage)).toBeNull();

    storage.setItem(`edgeever.resourceSummary:${scope}`, "{bad-json");
    expect(readCachedResourceSummary(scope, storage)).toBeNull();
  });
});
