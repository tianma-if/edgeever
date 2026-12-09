import { expect, test } from "bun:test";
import { getRecentNotebookUpdate, getStartupNotebookTarget, parseStartupNotebookPreference, resolveStartupNotebook } from "./startup-notebook.ts";

test("uses the selected startup mode and defaults to all notes for older or damaged storage", () => {
  const resolve = (raw) => getStartupNotebookTarget(parseStartupNotebookPreference(raw), "recent");
  expect(resolve(null)).toBeNull();
  expect(resolve("{")).toBeNull();
  expect(resolve(JSON.stringify({ mode: "all", notebookId: "fixed" }))).toBeNull();
  expect(resolve(JSON.stringify({ mode: "last", notebookId: "fixed" }))).toBe("recent");
  expect(resolve(JSON.stringify({ mode: "specific", notebookId: "fixed" }))).toBe("fixed");
  expect(resolve(JSON.stringify({ mode: "specific" }))).toBeNull();
});

test("waits for an available catalog before resolving recent and fixed targets", () => {
  const catalog = [{ id: "other" }, { id: "child", parentId: "other" }];
  expect(resolveStartupNotebook(null, undefined)).toBeNull();
  expect(resolveStartupNotebook("child", undefined)).toBeUndefined();
  expect(resolveStartupNotebook("child", catalog)).toBe("child");
  expect(resolveStartupNotebook("child", [{ id: "other" }])).toBeNull();
  expect(resolveStartupNotebook("deleted", [])).toBeNull();
});

test("records only real notebook selections from the ordinary notebook view", () => {
  const notebook = { id: "child" };
  expect(getRecentNotebookUpdate("notebook", null, notebook)).toBe("child");
  expect(getRecentNotebookUpdate("notebook", "label", notebook)).toBeUndefined();
  expect(getRecentNotebookUpdate("trash", null, notebook)).toBeUndefined();
  expect(getRecentNotebookUpdate("shared", null, notebook)).toBeUndefined();
  expect(getRecentNotebookUpdate("notebook", null, null)).toBeUndefined();
});
