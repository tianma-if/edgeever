import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

describe("note editor failure containment", () => {
  test("isolates editor failures below the workspace shell", () => {
    const workspaceSource = readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8");

    expect(workspaceSource).toContain("<EditorPaneErrorBoundary");
    expect(workspaceSource).toContain("<EditorPane\n");
    expect(workspaceSource.indexOf("<EditorPaneErrorBoundary")).toBeLessThan(workspaceSource.indexOf("<EditorPane\n"));
  });

  test("does not auto-open a note while renderer recovery is active", () => {
    const workspaceSource = readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8");
    const rootBoundarySource = readFileSync(new URL("./DesktopRendererErrorBoundary.tsx", import.meta.url), "utf8");

    expect(rootBoundarySource).toContain("markRendererRecoveryRequired()");
    expect(workspaceSource).toContain("rendererRecoveryMode ? null : selectedMemoId ?? memos[0]?.id ?? null");
    expect(workspaceSource).toContain("useMemoSelectionReconciliation({");
    expect(workspaceSource).toContain("<EditorRecoveryPane />");
  });

  test("surfaces error details, refresh/copy recovery actions, and retryable lazy panes", () => {
    const boundarySource = readFileSync(new URL("./EditorPaneErrorBoundary.tsx", import.meta.url), "utf8");
    const workspaceSource = readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8");

    expect(boundarySource).toContain("isChunkLoadError");
    expect(boundarySource).toContain("formatErrorSummary");
    expect(boundarySource).toContain("reloadPage");
    expect(boundarySource).toContain("copyErrorDetails");
    expect(boundarySource).toContain("retryNonce");
    expect(workspaceSource).toContain("const TableEditorPane = lazyWithRetry(");
    expect(readFileSync(new URL("../lib/workspace-panes.ts", import.meta.url), "utf8")).toContain("const EditorPane = lazyWithRetry(");
  });
});
