import { describe, expect, test } from "bun:test";
import {
  DESKTOP_WORKSPACE_RESTORE_STORAGE_KEY,
  readDesktopWorkspaceRestoreState,
  shouldRestoreDesktopWorkspace,
  writeDesktopWorkspaceRestoreState,
} from "./desktop-workspace-restore.ts";

const createStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
};

describe("desktop workspace restore", () => {
  test("round-trips the last notebook and memo", () => {
    const storage = createStorage();

    expect(writeDesktopWorkspaceRestoreState({
      selectedMemoId: "memo_1",
      selectedNotebookId: "nb_1",
      memoView: "notebook",
    }, storage)).toBe(true);
    expect(readDesktopWorkspaceRestoreState(storage)).toEqual({
      selectedMemoId: "memo_1",
      selectedNotebookId: "nb_1",
      memoView: "notebook",
    });
    expect(storage.data[DESKTOP_WORKSPACE_RESTORE_STORAGE_KEY]).toContain("memo_1");
  });

  test("keeps renderer refresh snapshots in their account and instance scope", () => {
    const storage = createStorage();
    const snapshot = { selectedMemoId: "memo_1", selectedNotebookId: "nb_1", memoView: "notebook" };
    writeDesktopWorkspaceRestoreState(snapshot, storage, "https://test.example|one");

    expect(readDesktopWorkspaceRestoreState(storage, "https://test.example|one")).toEqual(snapshot);
    expect(readDesktopWorkspaceRestoreState(storage, "https://test.example|two")).toBeNull();
    expect(readDesktopWorkspaceRestoreState(storage, "https://other.example|one")).toBeNull();
  });

  test("ignores malformed session snapshots", () => {
    expect(readDesktopWorkspaceRestoreState(createStorage({
      [DESKTOP_WORKSPACE_RESTORE_STORAGE_KEY]: "{",
    }))).toBeNull();
  });

  test("is only used in the desktop renderer", () => {
    const previous = globalThis.window;
    globalThis.window = { edgeeverDesktop: { isAvailable: true } };
    try {
      expect(shouldRestoreDesktopWorkspace()).toBe(true);
    } finally {
      if (previous !== undefined) globalThis.window = previous;
      else delete globalThis.window.edgeeverDesktop;
    }
  });
});
