import { afterEach, describe, expect, test } from "bun:test";
import { ApiRequestError } from "@edgeever/client";
import {
  classifyNoteLinkLookupError,
  clearNoteLinkValidationCache,
  getCachedNoteLinkResolution,
  resolutionFromMemo,
  resolveMemoLinksWithRepository,
  setCachedNoteLinkResolution,
} from "./note-link-validation.ts";

const makeMemo = (overrides = {}) => ({
  id: "memo_1",
  notebookId: "nb_1",
  title: "Project Plan",
  excerpt: "Q2 milestones",
  tags: [],
  isPinned: false,
  isArchived: false,
  isDeleted: false,
  revision: 1,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-10T00:00:00.000Z",
  deletedAt: null,
  contentJson: { type: "doc", content: [] },
  contentMarkdown: "",
  contentText: "",
  contentHash: "hash",
  sourceMemoIds: [],
  mergeSourceCount: 0,
  mergedIntoMemoId: null,
  ...overrides,
});

afterEach(() => {
  clearNoteLinkValidationCache();
});

describe("note link validation helpers", () => {
  test("classifies 404/410/403 and desktop not-found errors without marking transient errors invalid", () => {
    expect(classifyNoteLinkLookupError(new ApiRequestError("Not found", 404, "not_found")))
      .toEqual({ status: "invalid", reason: "not_found" });
    expect(classifyNoteLinkLookupError(new ApiRequestError("Gone", 410)))
      .toEqual({ status: "invalid", reason: "not_found" });
    expect(classifyNoteLinkLookupError(new ApiRequestError("Forbidden", 403, "forbidden")))
      .toEqual({ status: "invalid", reason: "forbidden" });
    expect(classifyNoteLinkLookupError(new Error("memo_not_found: memo_99")))
      .toEqual({ status: "invalid", reason: "not_found" });

    expect(classifyNoteLinkLookupError(new ApiRequestError("Server error", 500)))
      .toEqual({ status: "offline" });
    expect(classifyNoteLinkLookupError(new ApiRequestError("Rate limited", 429)))
      .toEqual({ status: "offline" });
    expect(classifyNoteLinkLookupError(new TypeError("Failed to fetch")))
      .toEqual({ status: "offline" });
  });

  test("marks deleted memos invalid and active memos valid with summary metadata", () => {
    expect(resolutionFromMemo(makeMemo({ isDeleted: true })))
      .toEqual({ status: "invalid", reason: "deleted" });

    const valid = resolutionFromMemo(makeMemo({ poster: true }));
    expect(valid).toEqual({
      status: "valid",
      memo: {
        id: "memo_1",
        notebookId: "nb_1",
        title: "Project Plan",
        excerpt: "Q2 milestones",
        poster: true,
        updatedAt: "2026-12-10T00:00:00.000Z",
      },
    });
  });

  test("caches definitive results with TTL and never caches offline outcomes", () => {
    const valid = resolutionFromMemo(makeMemo());
    setCachedNoteLinkResolution("scope_a", "memo_1", valid, 1_000);
    expect(getCachedNoteLinkResolution("scope_a", "memo_1", 10_000)).toEqual(valid);
    expect(getCachedNoteLinkResolution("scope_a", "memo_1", 70_000)).toBeNull();

    setCachedNoteLinkResolution("scope_a", "memo_2", { status: "offline" }, 1_000);
    expect(getCachedNoteLinkResolution("scope_a", "memo_2", 1_500)).toBeNull();

    setCachedNoteLinkResolution("scope_a", "memo_3", { status: "invalid", reason: "not_found" }, 1_000);
    clearNoteLinkValidationCache("scope_a", "memo_3");
    expect(getCachedNoteLinkResolution("scope_a", "memo_3", 1_500)).toBeNull();
  });

  test("deduplicates memo IDs and falls back to repository.getMemo when resolveMemoLinks is absent", async () => {
    const calls = [];
    const repository = {
      async getMemo(memoId, includeDeleted) {
        calls.push([memoId, includeDeleted]);
        if (memoId === "memo_ok") return { memo: makeMemo({ id: "memo_ok", title: "Alpha" }) };
        if (memoId === "memo_trash") return { memo: makeMemo({ id: "memo_trash", isDeleted: true }) };
        if (memoId === "memo_missing") throw new ApiRequestError("Not found", 404, "not_found");
        throw new TypeError("Network error");
      },
    };

    const result = await resolveMemoLinksWithRepository(repository, [
      "memo_ok",
      "memo_ok",
      "memo_trash",
      "memo_missing",
      "memo_offline",
      "",
    ]);

    expect(calls).toEqual([
      ["memo_ok", true],
      ["memo_trash", true],
      ["memo_missing", true],
      ["memo_offline", true],
    ]);
    expect(result.memo_ok?.status).toBe("valid");
    expect(result.memo_trash).toEqual({ status: "invalid", reason: "deleted" });
    expect(result.memo_missing).toEqual({ status: "invalid", reason: "not_found" });
    expect(result.memo_offline).toEqual({ status: "offline" });
  });
});
