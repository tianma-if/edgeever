import { describe, expect, test } from "bun:test";
import type { Notebook } from "@edgeever/shared/mobile-native";
import {
  buildNotebookDirectoryIndex,
  folderContainsNotebook,
  getDirectoryBreadcrumbs,
  getDirectoryChildren,
  getDirectoryParentIdUp,
  getNotebookAncestorPathLabel,
  getNotebookDirectChildCount,
  resolveInitialDirectoryParentId,
  resolveNotebookDrawerWidth,
  shouldCloseDrawerOnSwipeEnd,
  shouldOpenDrawerOnSwipeEnd,
} from "./mobile-notebook-directory";

const makeNotebook = (
  id: string,
  name: string,
  parentId: string | null = null,
  sortOrder = 0,
): Notebook => ({
  id,
  name,
  slug: id,
  parentId,
  sortOrder,
  icon: null,
  color: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const sampleTree: Notebook[] = [
  makeNotebook("work", "Work", null, 0),
  makeNotebook("personal", "Personal", null, 1),
  makeNotebook("proj-b", "Project B", "work", 1),
  makeNotebook("proj-a", "Project A", "work", 0),
  makeNotebook("specs", "Specs", "proj-a", 0),
];

describe("mobile notebook directory navigation", () => {
  test("computes bounded drawer width and swipe thresholds", () => {
    expect(resolveNotebookDrawerWidth(390)).toBe(328);
    expect(resolveNotebookDrawerWidth(300)).toBe(260);
    expect(resolveNotebookDrawerWidth(800)).toBe(380);

    expect(shouldOpenDrawerOnSwipeEnd(100, 0, 328)).toBe(true);
    expect(shouldOpenDrawerOnSwipeEnd(30, 520, 328)).toBe(true);
    expect(shouldOpenDrawerOnSwipeEnd(40, 100, 328)).toBe(false);

    expect(shouldCloseDrawerOnSwipeEnd(-100, 0, 328)).toBe(true);
    expect(shouldCloseDrawerOnSwipeEnd(-30, -520, 328)).toBe(true);
    expect(shouldCloseDrawerOnSwipeEnd(-40, -100, 328)).toBe(false);
  });

  test("resolves initial drill-down parent for leaf, folder, and all-notes selections", () => {
    expect(resolveInitialDirectoryParentId(sampleTree, "all")).toBeNull();
    expect(resolveInitialDirectoryParentId(sampleTree, "missing")).toBeNull();
    expect(resolveInitialDirectoryParentId(sampleTree, "personal")).toBeNull();
    // Leaf opens inside its parent folder so siblings and Back are immediate
    expect(resolveInitialDirectoryParentId(sampleTree, "specs")).toBe("proj-a");
    expect(resolveInitialDirectoryParentId(sampleTree, "proj-b")).toBe("work");
    // Folder opens inside itself so its notes action and children are immediate
    expect(resolveInitialDirectoryParentId(sampleTree, "work")).toBe("work");
    expect(resolveInitialDirectoryParentId(sampleTree, "proj-a")).toBe("proj-a");
  });

  test("navigates up one level, builds breadcrumbs, and lists sorted direct children", () => {
    const index = buildNotebookDirectoryIndex(sampleTree);
    expect(getDirectoryChildren(index, null).map((n) => n.id)).toEqual(["work", "personal"]);
    expect(getDirectoryChildren(index, "work").map((n) => n.id)).toEqual(["proj-a", "proj-b"]);
    expect(getNotebookDirectChildCount(index, "work")).toBe(2);
    expect(getNotebookDirectChildCount(index, "personal")).toBe(0);

    expect(getDirectoryParentIdUp(sampleTree, "proj-a")).toBe("work");
    expect(getDirectoryParentIdUp(sampleTree, "work")).toBeNull();
    expect(getDirectoryParentIdUp(sampleTree, null)).toBeNull();

    expect(getDirectoryBreadcrumbs(sampleTree, "proj-a").map((n) => n.name)).toEqual(["Work", "Project A"]);
    expect(getNotebookAncestorPathLabel(sampleTree, "specs")).toBe("Work / Project A");
    expect(getNotebookAncestorPathLabel(sampleTree, "work")).toBe("");
  });

  test("detects descendant containment and guards against cyclic parent links", () => {
    expect(folderContainsNotebook(sampleTree, "work", "specs")).toBe(true);
    expect(folderContainsNotebook(sampleTree, "work", "work")).toBe(false);
    expect(folderContainsNotebook(sampleTree, "personal", "specs")).toBe(false);

    const cyclic: Notebook[] = [
      makeNotebook("a", "A", "b"),
      makeNotebook("b", "B", "a"),
    ];
    expect(getDirectoryBreadcrumbs(cyclic, "b").map((n) => n.id)).toEqual(["a", "b"]);
    expect(folderContainsNotebook(cyclic, "c", "a")).toBe(false);
  });
});
