import { describe, expect, test } from "bun:test";
import {
  buildSelectionMoveUndoGroups,
  resolveCommonSelectionNotebookId,
} from "./selection-move-utils";

describe("selection move utils", () => {
  test("returns common notebook id only when all selected memos share it", () => {
    expect(resolveCommonSelectionNotebookId([])).toBe("");
    expect(resolveCommonSelectionNotebookId([{ notebookId: "nb-1" }])).toBe("nb-1");
    expect(resolveCommonSelectionNotebookId([{ notebookId: "nb-1" }, { notebookId: "nb-1" }])).toBe("nb-1");
    expect(resolveCommonSelectionNotebookId([{ notebookId: "nb-1" }, { notebookId: "nb-2" }])).toBe("");
    expect(resolveCommonSelectionNotebookId([{ notebookId: "" }, { notebookId: "" }])).toBe("");
  });

  test("groups previous memo locations by source notebook and skips unchanged target", () => {
    expect(
      buildSelectionMoveUndoGroups(
        [
          { memoId: "m1", notebookId: "nb-1" },
          { memoId: "m2", notebookId: "nb-2" },
          { memoId: "m3", notebookId: "nb-1" },
          { memoId: "m4", notebookId: "nb-target" },
          { memoId: "m1", notebookId: "nb-1" },
        ],
        "nb-target",
      ),
    ).toEqual([
      { notebookId: "nb-1", memoIds: ["m1", "m3"] },
      { notebookId: "nb-2", memoIds: ["m2"] },
    ]);
  });
});
