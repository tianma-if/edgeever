import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

describe("note editor failure containment", () => {
  test("isolates editor failures below the workspace shell", () => {
    const surfaceSource = readFileSync(new URL("./workspace/WorkspaceEditorSurface.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

    expect(surfaceSource).toContain("<EditorPaneErrorBoundary");
    expect(surfaceSource).toContain("<EditorPane\n");
    expect(surfaceSource.indexOf("<EditorPaneErrorBoundary")).toBeLessThan(surfaceSource.indexOf("<EditorPane\n"));
  });

  test("does not auto-open a note while renderer recovery is active", () => {
    const workspaceSource = [
      readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("../hooks/useWorkspaceQueries.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./workspace/WorkspaceRightPane.tsx", import.meta.url), "utf8"),
    ].join("\n");
    const rootBoundarySource = readFileSync(new URL("./DesktopRendererErrorBoundary.tsx", import.meta.url), "utf8");

    expect(rootBoundarySource).toContain("markRendererRecoveryRequired()");
    expect(workspaceSource).toContain("rendererRecoveryMode ? null : selectedMemoId ?? memos[0]?.id ?? null");
    expect(workspaceSource).toContain("useMemoSelectionReconciliation({");
    expect(workspaceSource).toContain("<EditorRecoveryPane");
  });

  test("keeps the safe-mode card out of the way once the user leaves the editor", () => {
    const workspaceAppSource = readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8");
    const rightPaneSource = readFileSync(new URL("./workspace/WorkspaceRightPane.tsx", import.meta.url), "utf8");

    expect(rightPaneSource).toContain("rendererRecoveryMode && !recoveryNoticeDismissed");
    expect(workspaceAppSource).toContain('if (rightView !== "editor") setRecoveryNoticeDismissed(true);');
    expect(rightPaneSource).toContain("setRecoveryNoticeDismissed(false);");
  });

  test("surfaces error details, refresh/copy recovery actions, and retryable lazy panes", () => {
    const boundarySource = readFileSync(new URL("./EditorPaneErrorBoundary.tsx", import.meta.url), "utf8");
    const surfaceSource = readFileSync(new URL("./workspace/WorkspaceEditorSurface.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

    expect(boundarySource).toContain("isChunkLoadError");
    expect(boundarySource).toContain("formatErrorSummary");
    expect(boundarySource).toContain("reloadPage");
    expect(boundarySource).toContain("copyErrorDetails");
    expect(boundarySource).toContain("retryNonce");
    expect(surfaceSource).toContain("const TableEditorPane = lazyWithRetry(");
    expect(readFileSync(new URL("../lib/workspace-panes.ts", import.meta.url), "utf8")).toContain("const EditorPane = lazyWithRetry(");
  });
});
