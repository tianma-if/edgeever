import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { supportsMemoDocumentAction } from "@/lib/app-helpers";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("HTML note context menu actions", () => {
  test("only keeps actions that work for HTML notes", () => {
    const htmlMemo = { html: true };
    expect(supportsMemoDocumentAction(htmlMemo, "share")).toBe(true);
    expect(supportsMemoDocumentAction(htmlMemo, "export-html")).toBe(true);
    expect(supportsMemoDocumentAction(htmlMemo, "save-as-template")).toBe(true);
    for (const action of ["export-markdown", "export-pdf", "share-image", "copy-wechat"]) {
      expect(supportsMemoDocumentAction(htmlMemo, action)).toBe(false);
    }
  });

  test("does not change ordinary note menus", () => {
    const ordinaryMemo = { html: false };
    for (const action of ["share", "export-markdown", "export-html", "export-pdf", "share-image", "save-as-template", "copy-wechat"]) {
      expect(supportsMemoDocumentAction(ordinaryMemo, action)).toBe(true);
    }
    expect(supportsMemoDocumentAction({}, "export-html")).toBe(true);
  });

  test("gates the list context menu entries and keeps HTML export wired", () => {
    const source = read("./memo-list/MemoListContextMenu.tsx");
    const start = source.indexOf("data-memo-actions-menu");
    const menu = source.slice(start, source.indexOf("</DropdownMenuContent>", start));
    expect(start).toBeGreaterThan(-1);

    for (const action of ["export-markdown", "export-html", "export-pdf", "share-image", "save-as-template"]) {
      expect(menu).toContain(`{supportsMemoDocumentAction(memoContextMenu.memo, "${action}") && (`);
      expect(menu.split(`onRequestDocumentAction("${action}")`).length - 1).toBe(1);
    }
    expect(menu).toContain('onRequestDocumentAction("export-html")');
    expect(menu).toContain('onRequestDocumentAction("save-as-template")');
    expect(menu).toContain("!memoContextMenu.memo.html &&");
    expect(menu).toContain('onRequestDocumentAction("share")');
  });

  test("HTML editor consumes list document action requests and exports the current source", () => {
    const source = read("./HtmlEditorPane.tsx");
    const workspace = read("./workspace/WorkspaceEditorSurface.tsx");
    expect(source).toContain('import { downloadHtmlNoteSource } from "@/lib/html-source-export";');
    expect(source).toContain("documentActionRequest?: MemoDocumentActionRequest | null;");
    expect(source).toContain("onDocumentActionConsumed?: (requestId: number) => void;");
    expect(source).toContain("if (!documentActionRequest || documentActionRequest.memoId !== memo.id) return;");
    expect(source).toContain("if (handledDocumentActionRef.current === documentActionRequest.id) return;");
    expect(source).toContain("handledDocumentActionRef.current = documentActionRequest.id;");
    expect(source).toContain("onDocumentActionConsumed?.(documentActionRequest.id);");
    expect(source).toContain('case "export-html":\n        void handleExportHtmlSource();');
    expect(source).toContain('case "save-as-template":\n        handleSaveAsTemplate();');
    expect(source).toContain('case "share":\n        if (!readOnly) setShareOpen(true);');
    expect(source).toContain("downloadHtmlNoteSource(htmlSource, {");
    expect(source).toContain('title: title.trim() || t("common.untitledMemo"),');
    expect(source).toContain('fallbackTitle: t("common.untitledMemo"),');
    expect(source).toContain('setError(t("html.exportError"));');
    expect(source).not.toContain("downloadNoteHtmlFile(");
    expect(source).not.toContain("buildStandaloneHtmlDocument(");
    expect(source).not.toContain("serializeHtmlDocument(document);\n  return downloadHtmlFile");

    const paneInWorkspace = workspace.slice(workspace.indexOf("<HtmlEditorPane"), workspace.indexOf("selectedMemo && selectedInfographicNote"));
    expect(paneInWorkspace).toContain("documentActionRequest={memoDocumentActionRequest}");
    expect(paneInWorkspace).toContain("onDocumentActionConsumed={(requestId) => {");
    expect(paneInWorkspace).toContain("setMemoDocumentActionRequest((current) => current?.id === requestId ? null : current);");
  });

  test("saving an HTML note as a template forwards its stored content", () => {
    const workspace = read("../hooks/useWorkspaceMutations.ts");
    const start = workspace.indexOf("const handleSaveAsTemplate = async (memo: MemoDetail, name: string) => {");
    const handler = workspace.slice(start, workspace.indexOf("const handleUseSavedTemplate", start));
    expect(start).toBeGreaterThan(-1);
    expect(handler).toContain("await saveTemplateMutation.mutateAsync({");
    expect(handler).toContain("name,");
    expect(handler).toContain("memoId: memo.id,");
    expect(handler).toContain("title: memo.title,");
    expect(handler).toContain("contentMarkdown: memo.contentMarkdown,");
    expect(handler).toContain("tags: memo.tags,");
    expect(read("./HtmlEditorPane.tsx")).toContain("if (dirtyRef.current && !(await save({ switchToPreview: false }))) return;\n      await onSaveAsTemplate(memoRef.current, trimmed);");
  });
});

describe("HTML revision history source display", () => {
  test("formats both sides of the diff while restoring the original stored revision", () => {
    const dialog = read("./dialogs/RevisionHistoryDialog.tsx");
    const editor = read("./HtmlEditorPane.tsx");
    expect(dialog).toContain("formatContent?: (markdown: string) => string;");
    expect(dialog).toContain("formatContent = identityRevisionContent,");
    expect(dialog).toContain("formatContent(selectedRevision?.contentMarkdown ?? \"\")");
    expect(dialog).toContain("formatContent(currentMarkdown)");
    expect(dialog).toContain("mutationFn: (revisionId: string) => repository.restoreMemoRevision(memo.id, revisionId),");
    expect(dialog).toContain("setRestoreRevisionConfirmationId(selectedRevision.id);");
    expect(editor).toContain('import { formatHtmlRevisionSource } from "@/lib/html-revision-source";');
    expect(editor).toContain("formatContent={formatHtmlRevisionSource}");
    expect(editor).toContain("currentMarkdown={memoRef.current.contentMarkdown}");

    const restoreStart = editor.indexOf("onRestored={async (restoredMemo) => {");
    const restore = editor.slice(restoreStart, editor.indexOf("/>", restoreStart));
    expect(restoreStart).toBeGreaterThan(-1);
    expect(restore).toContain("const next = parseHtmlDocument(restoredMemo.contentMarkdown);");
    expect(restore).toContain("setFields({ base: restoredMemo, htmlSource: next.html, height: next.height,");
    expect(restore).toContain("await onSaved(restoredMemo);");
  });
});

describe("HTML import entry points", () => {
  test("adds HTML as a local file import source with an original local icon", () => {
    const sources = read("../components/settings/import-sources.ts");
    const dialog = read("../components/settings/ThirdPartyImportDialog.tsx");
    const manifest = JSON.parse(read("../assets/import-logos/sources.json"));
    const logo = read("../assets/import-logos/html.svg");
    expect(sources).toContain('import htmlLogo from "@/assets/import-logos/html.svg?url";');
    expect(sources).toContain('html: { format: "html", group: "file", label: "HTML", logo: htmlLogo, formatHint: ".html · .htm" },');
    expect(manifest.icons["html.svg"]).toEqual({ source: "custom" });
    expect(manifest.icons["markdown.svg"].source).toContain("markdown-mark");
    expect(logo).toContain("<svg");
    expect(logo).toContain('fill="#D9480F"');
    expect(logo).not.toMatch(/href=|url\(|@import/i);
    expect(dialog).toContain('const html = state.format === "html";');
    expect(dialog).toContain("const filesOnly = spreadsheet || docx || html;");
    expect(dialog).toContain('const sourceHint = html ? "noteImport.htmlHint"');
    expect(dialog).toContain("accept={getImportFileAccept(state.format)}");
    expect(dialog).toContain("multiple={!markdown}");
  });

  test("adds Import HTML beside Import Markdown in both notebook menus and wires the notebook destination", () => {
    const tree = read("./NotebookTreeItem.tsx");
    const pane = read("./NotebookPane.tsx");
    const workspace = read("./workspace/WorkspaceSidebarAndList.tsx");
    expect(tree).toContain("onImportHtml: (notebookId: string) => void;");
    expect(tree.split("onImportHtml={onImportHtml}").length - 1).toBeGreaterThan(0);
    expect(tree.split("onImportHtml(node.id)").length - 1).toBeGreaterThan(0);
    expect(tree.split('t("noteImport.htmlImport")').length - 1).toBe(2);
    expect(tree.split("<FileCode2").length - 1).toBeGreaterThan(0);
    expect(tree).toContain('t("noteImport.markdownImport")');
    expect(pane).toContain("onImportHtml: (notebookId: string) => void;");
    expect(pane).toContain("onImportHtml={onImportHtml}");
    expect(workspace).toContain('onImportHtml={(notebookId) => runtime.noteImport.open("html", notebookId)}');
    expect(workspace).toContain('onImportMarkdown={(notebookId) => runtime.noteImport.open("markdown", notebookId)}');
  });

  test("single-file list drop accepts Markdown and HTML without changing the Markdown path", () => {
    const workspace = read("../hooks/useWorkspaceDesktopImports.ts");
    const handlerStart = workspace.indexOf("const handleImportMarkdownFiles = async");
    const handler = workspace.slice(handlerStart, workspace.indexOf("  useEffect(() => {", handlerStart));
    expect(handlerStart).toBeGreaterThan(-1);
    expect(workspace).toContain('import { isHtmlFile, readHtmlFile } from "@/lib/html-file-import";');
    expect(handler).toContain("const [file] = files;");
    expect(handler).toContain("const htmlFile = isHtmlFile(file);");
    expect(handler).toContain("if (!isMarkdownFile(file) && !htmlFile) {");
    expect(handler).toContain("const htmlPayload = htmlFile ? await readHtmlFile(file) : null;");
    expect(handler).toContain("const payload = htmlPayload ?? await readMarkdownFile(file);");
    expect(handler).toContain("await createMemoMutateAsync({");
    expect(handler).toContain("title: payload.title,");
    expect(handler).toContain("contentJson: htmlPayload?.contentJson,");
    expect(handler).toContain("contentMarkdown: payload.contentMarkdown,");
    expect(handler).toContain("tags: payload.tags ?? [],");
  });
});
