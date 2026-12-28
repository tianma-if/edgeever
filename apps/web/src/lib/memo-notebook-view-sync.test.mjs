import { describe, expect, test } from "bun:test";
import { resolveMemoNotebookViewSync } from "./memo-notebook-view-sync.ts";

describe("resolveMemoNotebookViewSync", () => {
  const base = {
    memoView: "notebook",
    selectedNotebookId: "nb-a",
    selectedNotebookScopeIds: ["nb-a", "nb-a-child"],
    search: "",
    selectedTag: null,
    memoId: "memo-1",
    notebookId: "nb-b",
  };

  test("follows the moved note when it leaves the filtered notebook scope", () => {
    expect(resolveMemoNotebookViewSync(base)).toEqual({ notebookId: "nb-b", memoId: "memo-1" });
  });

  test("does nothing when the destination notebook is still inside the shown scope", () => {
    expect(resolveMemoNotebookViewSync({ ...base, notebookId: "nb-a" })).toBeNull();
    expect(resolveMemoNotebookViewSync({ ...base, notebookId: "nb-a-child" })).toBeNull();
  });

  test("does nothing outside plain notebook view or when search/tag filters are active", () => {
    expect(resolveMemoNotebookViewSync({ ...base, memoView: "trash" })).toBeNull();
    expect(resolveMemoNotebookViewSync({ ...base, memoView: "shared" })).toBeNull();
    expect(resolveMemoNotebookViewSync({ ...base, selectedNotebookId: null })).toBeNull();
    expect(resolveMemoNotebookViewSync({ ...base, search: "notes" })).toBeNull();
    expect(resolveMemoNotebookViewSync({ ...base, selectedTag: "work" })).toBeNull();
  });
});
