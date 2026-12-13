import { describe, expect, test } from "bun:test";
import {
  excludedNotebookIds,
  formatNotebookMemoCount,
  getNotebookDescendantIds,
  getNotebookDescendantMemoCount,
  getNotebookScopeIds,
  resolveMemoListScope,
} from "./notebooks.ts";

const notebook = (id, parentId, memoCount = 0) => ({
  id,
  parentId,
  name: id,
  slug: null,
  icon: null,
  color: null,
  sortOrder: 0,
  memoCount,
  lastMemoUpdatedAt: null,
  createdAt: "",
  updatedAt: "",
});

describe("All notes scope", () => {
  test("only applies to an explicit list without another navigation target", () => {
    expect(resolveMemoListScope({})).toBeUndefined();
    expect(resolveMemoListScope({ scope: "all-notes", q: " ", tag: "", notebookIds: [] })).toBe("all-notes");
    for (const target of [{ notebookId: "root" }, { notebookIds: ["child"] }, { q: "daily" }, { tag: "log" }, { trash: true }]) {
      expect(resolveMemoListScope({ scope: "all-notes", ...target })).toBeUndefined();
    }
  });

  test("keeps children and legacy notebooks visible without an explicit exclusion", () => {
    const books = [
      { ...notebook("parent", null), hiddenFromAllNotes: true },
      notebook("child", "parent"),
      { ...notebook("nested", "child"), hiddenFromAllNotes: true },
      { ...notebook("other", null), hiddenFromAllNotes: false },
    ];
    expect(excludedNotebookIds(undefined, books)).toEqual([]);
    expect(excludedNotebookIds("all-notes", books)).toEqual(["nested", "parent"]);
    expect(excludedNotebookIds("all-notes", books.reverse())).toEqual(["nested", "parent"]);
  });
});

describe("getNotebookDescendantIds", () => {
  test("includes the selected notebook and descendants at every depth", () => {
    const notebooks = [
      notebook("root", null),
      notebook("child", "root"),
      notebook("grandchild", "child"),
      notebook("other", null),
    ];

    expect(new Set(getNotebookDescendantIds(notebooks, "root"))).toEqual(
      new Set(["root", "child", "grandchild"])
    );
  });

  test("does not loop forever if imported data contains a cycle", () => {
    const notebooks = [notebook("first", "second"), notebook("second", "first")];

    expect(new Set(getNotebookDescendantIds(notebooks, "first"))).toEqual(new Set(["first", "second"]));
  });
});

describe("getNotebookScopeIds", () => {
  const notebooks = [notebook("root", null), notebook("child", "root"), notebook("grandchild", "child")];

  test("covers the whole subtree when descendant notes are shown", () => {
    expect(new Set(getNotebookScopeIds(notebooks, "root", true))).toEqual(new Set(["root", "child", "grandchild"]));
  });

  test("covers only the notebook itself when descendant notes are hidden", () => {
    expect(getNotebookScopeIds(notebooks, "root", false)).toEqual(["root"]);
  });
});

describe("formatNotebookMemoCount", () => {
  test("keeps the aggregated total when descendant notes are shown", () => {
    expect(formatNotebookMemoCount({ directCount: 2, totalCount: 7, hasChildren: true }, true)).toBe("7");
  });

  test("shows direct/total for a parent when descendant notes are hidden", () => {
    expect(formatNotebookMemoCount({ directCount: 2, totalCount: 7, hasChildren: true }, false)).toBe("2/7");
  });

  test("shows a single number for a leaf when descendant notes are hidden", () => {
    expect(formatNotebookMemoCount({ directCount: 2, totalCount: 2, hasChildren: false }, false)).toBe("2");
  });
});

describe("getNotebookDescendantMemoCount", () => {
  test("sums notes in sub-notebooks at every depth but not the notebook itself", () => {
    const notebooks = [
      notebook("root", null, 2),
      notebook("child", "root", 3),
      notebook("grandchild", "child", 1),
      notebook("other", null, 9),
    ];

    expect(getNotebookDescendantMemoCount(notebooks, "root")).toBe(4);
    expect(getNotebookDescendantMemoCount(notebooks, "grandchild")).toBe(0);
  });
});
