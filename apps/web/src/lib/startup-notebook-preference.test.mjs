import { expect, test } from "bun:test";
import { readStartupNotebookState, rememberWorkspaceNotebook, saveStartupNotebookPreference } from "./startup-notebook-preference.ts";

test("stores the fixed target and last selection independently for each Web workspace", () => {
  const prior = globalThis.window;
  const data = new Map();
  globalThis.window = { localStorage: {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  } };
  try {
    const scope = "https://sample.example|test";
    const preference = { mode: "specific", notebookId: "fixed" };
    expect(saveStartupNotebookPreference(scope, preference)).toBe(true);
    rememberWorkspaceNotebook(scope, "recent");
    expect(readStartupNotebookState(scope)).toEqual({ preference, recent: "recent" });
    rememberWorkspaceNotebook(scope, null);
    expect(readStartupNotebookState(scope)).toEqual({ preference, recent: null });
    expect(readStartupNotebookState("https://sample.example|other")).toEqual({
      preference: { mode: "all", notebookId: null }, recent: null,
    });
  } finally {
    if (prior === undefined) delete globalThis.window;
    else globalThis.window = prior;
  }
});
