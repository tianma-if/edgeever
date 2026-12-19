import { describe, expect, test } from "bun:test";
import { resolveWorkspaceRoute } from "./useWorkspaceRoute.ts";

describe("workspace route resolution", () => {
  test("recognizes the workspace destinations", () => {
    expect(resolveWorkspaceRoute("/", "")).toMatchObject({
      isEditorRoute: true,
      isTrash: false,
      isShared: false,
      isSettings: false,
      isPlugins: false,
      isTemplates: false,
      isAiPrompts: false,
      isExecutionCenter: false,
      isAssets: false,
      isTags: false,
      isWorkbench: false,
      memoId: null,
      memoView: "notebook",
    });
    expect(resolveWorkspaceRoute("/", "?view=trash")).toMatchObject({
      isEditorRoute: true,
      isTrash: true,
      memoView: "trash",
      memoId: null,
    });
    expect(resolveWorkspaceRoute("/notes/memo-7", "?view=trash")).toMatchObject({
      isEditorRoute: true,
      isTrash: true,
      memoView: "trash",
      memoId: "memo-7",
    });
    expect(resolveWorkspaceRoute("/notes/memo-9", "?notebook=nb-1&v=view-2")).toMatchObject({
      isEditorRoute: true,
      memoId: "memo-9",
      notebookId: "nb-1",
      tableViewId: "view-2",
      memoView: "notebook",
    });
    expect(resolveWorkspaceRoute("/settings", "").isSettings).toBe(true);
    expect(resolveWorkspaceRoute("/plugins", "").isPlugins).toBe(true);
    expect(resolveWorkspaceRoute("/plugins/org.edgeever.example", "").isPlugins).toBe(true);
    expect(resolveWorkspaceRoute("/templates", "").isTemplates).toBe(true);
    expect(resolveWorkspaceRoute("/ai-prompts", "").isAiPrompts).toBe(true);
    expect(resolveWorkspaceRoute("/execution-center", "").isExecutionCenter).toBe(true);
    expect(resolveWorkspaceRoute("/assets", "").isAssets).toBe(true);
    expect(resolveWorkspaceRoute("/tags", "").isTags).toBe(true);
    expect(resolveWorkspaceRoute("/workbench", "")).toMatchObject({
      isWorkbench: true,
      isToolRoute: true,
      isEditorRoute: false,
    });
  });

  test("only treats editor routes as trash or workspace views", () => {
    expect(resolveWorkspaceRoute("/other", "?view=trash").isTrash).toBe(false);
    expect(resolveWorkspaceRoute("/settings", "?view=trash").isTrash).toBe(false);
    expect(resolveWorkspaceRoute("/", "?view=unknown").memoView).toBe("notebook");
  });

  test("extracts a standalone mobile editor return id", () => {
    expect(resolveWorkspaceRoute("/", "?mobileEditorReturn=memo-42").mobileEditorReturnMemoId).toBe("memo-42");
  });
});
