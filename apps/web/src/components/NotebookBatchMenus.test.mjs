import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const treeItemSource = readFileSync(new URL("./NotebookTreeItem.tsx", import.meta.url), "utf8");
const notebookPaneSource = readFileSync(new URL("./NotebookPane.tsx", import.meta.url), "utf8");
const workspaceSource = readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8");
const dialogSource = readFileSync(new URL("./NotebookBatchActionDialog.tsx", import.meta.url), "utf8");
const zhCN = readFileSync(new URL("../../../../packages/shared/src/i18n/zh-CN.ts", import.meta.url), "utf8");

describe("notebook context and dropdown batch actions", () => {
  test("shows the horizontal dots actions button on each notebook row only on hover or focus", () => {
    expect(treeItemSource).toContain("MoreHorizontal");
    expect(treeItemSource).not.toContain("MoreVertical");
    expect(treeItemSource).toContain("hidden group-focus-within:flex group-hover:flex");
    expect(treeItemSource).toContain("aria-expanded={actionsOpen}");
  });

  test("adds cleanup, smart classify and smart tags to each notebook row menus", () => {
    for (const label of ["cleanupDuplicates", "smartClassify", "smartTags"]) {
      expect(treeItemSource.split(`t("notebookBatch.${label}")`).length - 1).toBe(2);
    }
    expect(treeItemSource).toContain("onCleanupDuplicates(node)");
    expect(treeItemSource).toContain("onSmartClassify(node)");
    expect(treeItemSource).toContain("onSmartTags(node)");
    expect(treeItemSource).toContain("onCleanupDuplicates={onCleanupDuplicates}");
    expect(treeItemSource).toContain("onSmartClassify={onSmartClassify}");
    expect(treeItemSource).toContain("onSmartTags={onSmartTags}");
  });

  test("adds the same actions to a dedicated notebooks section header ... menu and context menu", () => {
    for (const label of ["cleanupDuplicates", "smartClassify", "smartTags"]) {
      expect(notebookPaneSource).toContain(`t("notebookBatch.${label}")`);
      expect(notebookPaneSource.split(`t("notebookBatch.${label}")`).length - 1).toBe(2);
    }
    expect(notebookPaneSource).toContain("MoreHorizontal");
    expect(notebookPaneSource).toContain('aria-label={t("notebookTree.actionsAria", { name: t("notebookPane.notebooks") })}');
    expect(notebookPaneSource).toContain("<ContextMenu>");
    expect(notebookPaneSource).toContain("<DropdownMenuContent align=\"end\" className=\"w-36\">");
    expect(notebookPaneSource).toContain("onCleanupDuplicates(null)");
    expect(notebookPaneSource).toContain("onSmartClassify(null)");
    expect(notebookPaneSource).toContain("onSmartTags(null)");
    expect(notebookPaneSource).toContain("onCleanupDuplicates={(notebook) => onCleanupDuplicates(notebook)}");
    expect(notebookPaneSource).toContain("onSmartClassify={(notebook) => onSmartClassify(notebook)}");
    expect(notebookPaneSource).toContain("onSmartTags={(notebook) => onSmartTags(notebook)}");
  });

  test("matches menu item spacing and uses a distinct smart classify icon everywhere", () => {
    expect(notebookPaneSource.split('className="gap-2"').length - 1).toBeGreaterThanOrEqual(6);
    expect(treeItemSource).not.toContain("Sparkles");
    expect(treeItemSource).toContain("<FolderInput");
    expect(dialogSource).not.toContain("Sparkles");
    expect(dialogSource).toContain("<FolderInput");
    const classifierSource = readFileSync(new URL("./EditorNotebookClassifier.tsx", import.meta.url), "utf8");
    const jevCardSource = readFileSync(new URL("./settings/JevModelCard.tsx", import.meta.url), "utf8");
    expect(classifierSource).not.toContain("Sparkles");
    expect(classifierSource).toContain("<FolderInput");
    expect(jevCardSource).not.toContain("Sparkles");
    expect(jevCardSource).toContain("<FolderInput");
    expect(notebookPaneSource).not.toMatch(/<Sparkles[^>]*\/>\s*\{t\("notebookBatch\.smartClassify"\)\}/);
  });

  test("keeps long classification note titles clipped inside the dialog", () => {
    expect(dialogSource).toContain('className="grid-cols-1 min-w-0 sm:max-w-xl"');
    expect(dialogSource).toContain('className="min-w-0 space-y-4 text-xs text-slate-600"');
    expect(dialogSource).toContain('min-w-0 space-y-2.5 overflow-hidden rounded-lg');
    expect(dialogSource).toContain('max-w-full min-w-0 truncate font-mono text-muted-foreground');
    expect(dialogSource).toContain('shrink-0 font-mono tabular-nums');
  });

  test("wires the notebook actions to the batch dialog and translated copy", () => {
    expect(workspaceSource).toContain("useNotebookBatchActions");
    expect(workspaceSource).toContain("onCleanupDuplicates={(notebook) => void notebookBatch.openDuplicates(notebook)}");
    expect(workspaceSource).toContain("onSmartClassify={(notebook) => void notebookBatch.openClassify(notebook)}");
    expect(workspaceSource).toContain("onSmartTags={(notebook) => void notebookBatch.openTags(notebook)}");
    expect(workspaceSource).toContain("<NotebookBatchActionDialog");
    expect(dialogSource).toContain("noteImport.duplicateSummary");
    expect(dialogSource).toContain("notebookBatch.classifyDone");
    expect(dialogSource).toContain("notebookBatch.tagsDone");
    expect(zhCN).toContain("notebookBatch:");
    expect(zhCN).toContain("cleanupDuplicates:");
    expect(zhCN).toContain("smartClassify:");
    expect(zhCN).toContain("smartTags:");
  });
});
