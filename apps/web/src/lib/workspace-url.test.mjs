import { describe, expect, test } from "bun:test";
import {
  buildWorkspaceEditorUrl,
  consumeIncomingWorkspaceRouteUrl,
  createWorkspaceUrlSyncTracker,
  initialWorkspaceSelection,
  parseNotePathMemoId,
  recordProgrammaticWorkspaceUrl,
  resolveWorkspaceRoute,
} from "./workspace-url.ts";

describe("workspace URL codec", () => {
  test("parses valid and invalid /notes/:memoId paths safely", () => {
    expect(parseNotePathMemoId("/notes/memo-123")).toBe("memo-123");
    expect(parseNotePathMemoId("/notes/memo%20with%20space")).toBe("memo with space");
    expect(parseNotePathMemoId("/notes/memo-123/")).toBe("memo-123");
    expect(parseNotePathMemoId("/notes/")).toBeNull();
    expect(parseNotePathMemoId("/notes/a/b")).toBeNull();
    expect(parseNotePathMemoId("/notes/%E0%A4%A")).toBeNull();
    expect(parseNotePathMemoId("/")).toBeNull();
    expect(parseNotePathMemoId("/settings")).toBeNull();
  });

  test("builds Notion-style canonical workspace URLs", () => {
    expect(buildWorkspaceEditorUrl({})).toBe("/");
    expect(buildWorkspaceEditorUrl({ memoId: "m1" })).toBe("/notes/m1");
    expect(buildWorkspaceEditorUrl({ memoId: "m1", notebookId: "nb1" })).toBe("/notes/m1?notebook=nb1");
    expect(buildWorkspaceEditorUrl({ memoId: "m1", notebookId: "nb1", tableViewId: "view-2" })).toBe(
      "/notes/m1?notebook=nb1&v=view-2",
    );
    expect(buildWorkspaceEditorUrl({ memoId: "m1", tableViewId: "view-2" })).toBe("/notes/m1?v=view-2");
    expect(buildWorkspaceEditorUrl({ memoView: "trash" })).toBe("/?view=trash");
    expect(buildWorkspaceEditorUrl({ memoId: "m2", memoView: "trash", notebookId: "nb1" })).toBe(
      "/notes/m2?view=trash",
    );
    expect(buildWorkspaceEditorUrl({ memoView: "shared" })).toBe("/?view=shared");
    expect(
      buildWorkspaceEditorUrl({ memoId: "m3", memoView: "shared", sharedNotebookId: "snb1" }),
    ).toBe("/notes/m3?view=shared&sharedNotebook=snb1");
    expect(buildWorkspaceEditorUrl({ memoId: "m4", notebookId: "nb1", tag: "work/q4" })).toBe(
      "/notes/m4?tag=work%2Fq4",
    );
    expect(buildWorkspaceEditorUrl({ tableViewId: "view-2" })).toBe("/");
  });

  test("round-trips workspace editor URLs with context and table view", () => {
    const cases = [
      { memoId: null, memoView: "notebook", notebookId: null, sharedNotebookId: null, tag: null, tableViewId: null },
      { memoId: "m1", memoView: "notebook", notebookId: null, sharedNotebookId: null, tag: null, tableViewId: null },
      { memoId: "m1", memoView: "notebook", notebookId: "nb_1", sharedNotebookId: null, tag: null, tableViewId: "v_2" },
      { memoId: "m2", memoView: "trash", notebookId: null, sharedNotebookId: null, tag: null, tableViewId: null },
      { memoId: "m3", memoView: "shared", notebookId: null, sharedNotebookId: "snb_9", tag: null, tableViewId: "v_3" },
      { memoId: "m4", memoView: "notebook", notebookId: null, sharedNotebookId: null, tag: "项目/优先级", tableViewId: null },
      { memoId: null, memoView: "notebook", notebookId: "nb_2", sharedNotebookId: null, tag: null, tableViewId: null },
    ];

    for (const input of cases) {
      const built = buildWorkspaceEditorUrl(input);
      const url = new URL(built, "https://edgeever.local");
      const parsed = resolveWorkspaceRoute(url.pathname, url.search);
      expect({
        memoId: parsed.memoId,
        memoView: parsed.memoView,
        notebookId: parsed.notebookId,
        sharedNotebookId: parsed.sharedNotebookId,
        tag: parsed.tag,
        tableViewId: parsed.tableViewId,
      }).toEqual({ ...input });
      expect(parsed.rawUrl).toBe(built);
    }
  });

  test("marks explicit workspace URL state vs plain root and tool routes", () => {
    expect(resolveWorkspaceRoute("/", "").hasExplicitWorkspaceState).toBe(false);
    expect(resolveWorkspaceRoute("/", "?mobileEditorReturn=m1").hasExplicitWorkspaceState).toBe(false);
    expect(resolveWorkspaceRoute("/notes/m1", "").hasExplicitWorkspaceState).toBe(true);
    expect(resolveWorkspaceRoute("/", "?notebook=nb1").hasExplicitWorkspaceState).toBe(true);
    expect(resolveWorkspaceRoute("/", "?view=trash").hasExplicitWorkspaceState).toBe(true);
    expect(resolveWorkspaceRoute("/", "?view=shared").hasExplicitWorkspaceState).toBe(true);
    expect(resolveWorkspaceRoute("/", "?tag=todo").hasExplicitWorkspaceState).toBe(true);
    expect(resolveWorkspaceRoute("/assets", "")).toMatchObject({
      isAssets: true,
      isToolRoute: true,
      isEditorRoute: false,
      hasExplicitWorkspaceState: false,
    });
    expect(resolveWorkspaceRoute("/tags", "")).toMatchObject({
      isTags: true,
      isToolRoute: true,
      isEditorRoute: false,
      hasExplicitWorkspaceState: false,
    });
  });

  test("ignores workspace query params on non-editor routes", () => {
    expect(resolveWorkspaceRoute("/settings", "?view=trash&notebook=nb1")).toMatchObject({
      isSettings: true,
      isEditorRoute: false,
      isTrash: false,
      memoView: "notebook",
      notebookId: null,
      memoId: null,
    });
    expect(resolveWorkspaceRoute("/other", "?view=trash")).toMatchObject({
      isEditorRoute: false,
      isTrash: false,
      memoView: "notebook",
    });
  });
});

test("a deep link selects its own note and a plain desktop reload resumes the saved note", () => {
  const saved = { selectedMemoId: "last", selectedNotebookId: "old" };
  expect(initialWorkspaceSelection(resolveWorkspaceRoute("/", ""), false, saved)).toEqual(saved);
  expect(initialWorkspaceSelection(resolveWorkspaceRoute("/notes/new", "?notebook=inbox"), false, saved))
    .toEqual({ selectedMemoId: "new", selectedNotebookId: "inbox" });
});

describe("workspace URL sync tracker", () => {
  test("ignores delayed in-flight programmatic URLs when the user selects another note before hash routing settles", () => {
    const tracker = createWorkspaceUrlSyncTracker("/");

    // Startup auto-selects welcome note, then user immediately clicks memoA before router delivers /notes/welcome.
    expect(recordProgrammaticWorkspaceUrl(tracker, "/", "/notes/welcome")).toBe(true);
    expect(recordProgrammaticWorkspaceUrl(tracker, "/", "/notes/memoA")).toBe(true);
    expect(tracker.pendingUrls).toEqual(["/notes/welcome", "/notes/memoA"]);

    // Router delivers /notes/welcome first: must NOT overwrite memoA selection.
    expect(consumeIncomingWorkspaceRouteUrl(tracker, "/notes/welcome")).toBe(false);
    expect(tracker.pendingUrls).toEqual(["/notes/memoA"]);
    // Effect 2 re-running on route=/notes/welcome must not emit a duplicate navigate for /notes/memoA.
    expect(recordProgrammaticWorkspaceUrl(tracker, "/notes/welcome", "/notes/memoA")).toBe(false);

    // Router then delivers /notes/memoA: settled cleanly.
    expect(consumeIncomingWorkspaceRouteUrl(tracker, "/notes/memoA")).toBe(false);
    expect(tracker.pendingUrls).toEqual([]);
    expect(tracker.lastSyncedUrl).toBe("/notes/memoA");

    // Later browser Back to /notes/welcome IS treated as an external navigation.
    expect(consumeIncomingWorkspaceRouteUrl(tracker, "/notes/welcome")).toBe(true);
    expect(tracker.applyingRouteUrl).toBe("/notes/welcome");
    expect(tracker.lastSyncedUrl).toBe("/notes/welcome");
  });

  test("prunes skipped intermediate pending URLs when router coalesces transitions", () => {
    const tracker = createWorkspaceUrlSyncTracker("/");
    expect(recordProgrammaticWorkspaceUrl(tracker, "/", "/notes/a")).toBe(true);
    expect(recordProgrammaticWorkspaceUrl(tracker, "/", "/notes/b")).toBe(true);

    // Router jumps straight to /notes/b.
    expect(consumeIncomingWorkspaceRouteUrl(tracker, "/notes/b")).toBe(false);
    expect(tracker.pendingUrls).toEqual([]);

    // Pressing browser Back to /notes/a afterwards still applies.
    expect(consumeIncomingWorkspaceRouteUrl(tracker, "/notes/a")).toBe(true);
  });

  test("self-heals if the user returns to the current route while an older navigation is still in flight", () => {
    const tracker = createWorkspaceUrlSyncTracker("/notes/a");
    expect(recordProgrammaticWorkspaceUrl(tracker, "/notes/a", "/notes/b")).toBe(true);

    // User clicks /notes/a again while route.rawUrl is still /notes/a.
    // Pending /notes/b lands and is ignored without reverting state; then /notes/a is dispatched.
    expect(consumeIncomingWorkspaceRouteUrl(tracker, "/notes/b")).toBe(false);
    expect(tracker.pendingUrls).toEqual([]);
    expect(recordProgrammaticWorkspaceUrl(tracker, "/notes/b", "/notes/a")).toBe(true);
    expect(consumeIncomingWorkspaceRouteUrl(tracker, "/notes/a")).toBe(false);
    expect(tracker.pendingUrls).toEqual([]);
  });
});
