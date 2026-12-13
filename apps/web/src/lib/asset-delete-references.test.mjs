import { describe, expect, test } from "bun:test";
import { isResourceInUseError, parseResourceInUseError } from "./asset-delete-references.ts";

describe("attachment deletion references", () => {
  test("reads and deduplicates referenced notes from a resource-in-use error", () => {
    expect(parseResourceInUseError({
      code: "resource_in_use",
      details: {
        resourceId: "res-1",
        memoReferences: [
          { id: "memo-1", title: "First note", notebookId: "notebook-1" },
          { id: "memo-1", title: "Duplicate", notebookId: "notebook-1" },
          { id: "memo-2", title: null, notebookId: "notebook-2" },
          { id: "invalid", title: "Missing notebook" },
        ],
      },
    })).toEqual({
      resourceId: "res-1",
      memoReferences: [
        { id: "memo-1", title: "First note", notebookId: "notebook-1" },
        { id: "memo-2", title: null, notebookId: "notebook-2" },
      ],
    });
  });

  test("ignores unrelated and malformed errors", () => {
    expect(parseResourceInUseError(new Error("Not found"))).toBeNull();
    expect(parseResourceInUseError({ code: "not_found", details: {} })).toBeNull();
    expect(parseResourceInUseError({
      code: "resource_in_use",
      details: { resourceId: "res-1", memoReferences: [] },
    })).toBeNull();
  });

  test("recognizes resource-in-use errors even when reference details are unavailable", () => {
    expect(isResourceInUseError({ code: "resource_in_use" })).toBe(true);
    expect(isResourceInUseError({ code: "not_found" })).toBe(false);
    expect(isResourceInUseError(new Error("resource_in_use"))).toBe(false);
  });
});