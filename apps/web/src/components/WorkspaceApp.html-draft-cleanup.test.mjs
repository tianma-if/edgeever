import { expect, test } from "bun:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { getNotebookDescendantIds } from "@edgeever/shared";
import { useHtmlDrafts } from "../hooks/useHtmlDrafts";
import { withRepositoryMutationEvents } from "../lib/repository-events";
import { NOTEBOOK_ID_REMAPPED_EVENT } from "../lib/sync-events";

const draft = notebookId => ({
  base: { notebookId, isDeleted: false, contentMarkdown: "", title: "", tags: [] },
  htmlSource: "unsaved", height: 720, title: "", tagsText: "",
});

test("workspace removes only committed drafts in its own scope, including moved descendants", async () => {
  const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
  const globals = { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const originals = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  Object.assign(globalThis, globals);
  const root = createRoot(window.document.getElementById("root"));
  let drafts;
  function Workspace() {
    drafts = useHtmlDrafts("workspace");
    return null;
  }
  const warnings = () => {
    const event = new window.Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  let fail = true;
  const commit = async () => {
    if (fail) throw new Error("failed");
    return { ok: true, moved: 1, movedMemoIds: ["move"], memo: { id: "restored" } };
  };
  const base = { deleteMemo: commit, restoreMemo: commit, moveMemos: commit, trashNotebook: commit };
  const repository = withRepositoryMutationEvents(base, "workspace");
  const subtree = new Set(getNotebookDescendantIds([
    { id: "parent", parentId: null }, { id: "child", parentId: "parent" },
  ], "parent"));
  try {
    await act(async () => root.render(createElement(Workspace)));
    for (const id of ["move", "child-note", "restored", "single"]) drafts.set(id, draft("child"));
    drafts.set("parent-note", draft("parent"));
    expect(warnings()).toBe(true);
    const move = () => repository.moveMemos({ memoIds: ["move", "child-note"], notebookId: "temporary" });
    const trash = () => drafts.trashNotebook(repository, "parent", subtree);
    await expect(move()).rejects.toThrow("failed");
    await expect(trash()).rejects.toThrow("failed");
    await expect(repository.deleteMemo("single")).rejects.toThrow("failed");
    await expect(repository.restoreMemo("restored")).rejects.toThrow("failed");
    expect(drafts.size).toBe(5);
    expect(drafts.get("move").base.notebookId).toBe("child");

    fail = false;
    await withRepositoryMutationEvents(base, "other").deleteMemo("single");
    expect(drafts.has("single")).toBe(true);
    await repository.deleteMemo("single");
    await repository.restoreMemo("restored");
    expect([...drafts.keys()]).toEqual(["move", "child-note", "parent-note"]);
    await move();
    window.dispatchEvent(new window.CustomEvent(NOTEBOOK_ID_REMAPPED_EVENT, {
      detail: { temporaryId: "temporary", remoteId: "durable" },
    }));
    await trash();
    expect([...drafts.keys()]).toEqual(["move"]);
    expect(drafts.get("move").base.notebookId).toBe("durable");
    expect(warnings()).toBe(true);
    await drafts.trashNotebook(repository, "durable", new Set(["durable"]));
    expect(warnings()).toBe(false);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
