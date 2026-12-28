import { expect, test } from "bun:test";
import {
  readStartupNotebookState,
  rememberWorkspaceNotebook,
  resolveDemoStartupNotebookId,
  saveStartupNotebookPreference,
} from "./startup-notebook-preference.ts";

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

test("only auto-selects seeded demo notebooks in demo mode", () => {
  const notebooks = [
    { id: "nb_inbox", slug: "inbox" },
    { id: "ws_1_nb_demo_features", slug: "demo-features" },
    { id: "ws_1_nb_demo_features_en", slug: "feature-demos" },
  ];

  expect(resolveDemoStartupNotebookId({ demoMode: false, prefersChinese: true, notebooks })).toBeNull();
  expect(resolveDemoStartupNotebookId({ demoMode: false, prefersChinese: false, notebooks })).toBeNull();
  expect(resolveDemoStartupNotebookId({ demoMode: true, prefersChinese: true, notebooks })).toBe("ws_1_nb_demo_features");
  expect(resolveDemoStartupNotebookId({ demoMode: true, prefersChinese: false, notebooks })).toBe("ws_1_nb_demo_features_en");
  expect(resolveDemoStartupNotebookId({ demoMode: true, prefersChinese: true, notebooks: [{ id: "nb_inbox", slug: "inbox" }] })).toBeNull();
});
