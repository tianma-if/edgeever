import { afterEach, expect, test } from "bun:test";
import { recordWebVisit, getNotebookPath, readWebWorkspaceState, webWorkspaceStorageKey } from "./useWebWorkspaceLayout.ts";

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
afterEach(() => {
  if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
  else delete globalThis.window;
});

test("only a matching Web workspace restores its layout and note", () => {
  const state = { layout: "tree", visits: [{ id: "note", at: 42 }], expandedNotebookIds: ["root"], selectedMemoId: "note", selectedNotebookId: "root" };
  globalThis.window = { localStorage: { getItem: key => key === webWorkspaceStorageKey("one") ? JSON.stringify(state) : null } };
  expect(readWebWorkspaceState("one")).toMatchObject(state);
  expect(readWebWorkspaceState("one").categories.map(item => item.id)).toEqual(["all", "recent", "pinned", "inbox"]);
  expect(readWebWorkspaceState("two").visits).toEqual([]);
  expect(readWebWorkspaceState("two").layout).toBe("columns");
  window.edgeeverDesktop = { isAvailable: true };
  expect(readWebWorkspaceState("one").layout).toBe("columns");
  expect(readWebWorkspaceState("one").selectedMemoId).toBeNull();
});

test("reveals parents in order and leaves siblings closed", () => {
  const root = { id: "root", parentId: null };
  const child = { id: "child", parentId: "root" };
  const sibling = { id: "other", parentId: "root" };
  expect(getNotebookPath([child, sibling, root], "child")).toEqual([root, child]);
  expect(getNotebookPath([child, sibling, root], null)).toEqual([]);
});

test("reopening a note moves its single visit to the front", () => {
  const visits = recordWebVisit([{ id: "one", at: 1 }], "two", 2);
  expect(recordWebVisit(visits, "one", 3)).toEqual([{ id: "one", at: 3 }, { id: "two", at: 2 }]);
});

test("incompatible categories cannot block startup or erase visits", () => {
  const state = { layout: "tree", categories: false, visits: [{ id: "note", at: 42 }] };
  globalThis.window = { localStorage: { getItem: () => JSON.stringify(state) } };
  const restored = readWebWorkspaceState("one");
  expect(restored).toMatchObject({ layout: "tree", visits: state.visits, previousCategories: false });
  expect(restored.categories.map(item => item.id)).toEqual(["all", "recent", "pinned", "inbox"]);
});
