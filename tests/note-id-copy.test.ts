import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const readSource = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const webEditorSource = [
  readSource("../apps/web/src/components/EditorPane.tsx"),
  readSource("../apps/web/src/components/editor/EditorPaneHeader.tsx"),
  readSource("../apps/web/src/components/editor/EditorPaneMoreMenu.tsx"),
  readSource("../apps/web/src/components/editor/EditorPaneOverlays.tsx"),
  readSource("../apps/web/src/components/editor/useEditorPersistence.ts"),
].join("\n");
const webMemoListSource = readSource("../apps/web/src/components/MemoListPane.tsx");
const diagramSource = [
  readSource("../apps/web/src/components/diagram/useDiagramPersistence.ts"),
  readSource("../apps/web/src/components/diagram/DiagramEditorDialogs.tsx"),
].join("\n");
const idCopySource = readSource("../apps/web/src/components/useIdCopyNotice.ts");
const webCopyNoticeSource = readSource("../apps/web/src/components/ClipboardCopyNotice.tsx");
const androidDetailSource = [
  readSource("../apps/mobile/src/screens/WorkspaceMemoDetail.tsx"),
  readSource("../apps/mobile/src/screens/workspace/MemoDetailChrome.tsx"),
  readSource("../apps/mobile/src/screens/workspace/MemoDetailHeader.tsx"),
].join("\n");
const iosDetailSource = [
  readSource("../apps/ios/EdgeEver/Features/Workspace/MemoDetailView.swift"),
  readSource("../apps/ios/EdgeEver/Features/Workspace/MemoDetailView+Actions.swift"),
  readSource("../apps/ios/EdgeEver/Features/Workspace/MemoDetailView+Banners.swift"),
].join("\n");

describe("copy current note ID", () => {
  test("copies the raw memo ID from the desktop and web note menu", () => {
    expect(idCopySource).toContain("copyTextToClipboard(text)");
    expect(idCopySource).toContain("copy(id, { id, name:");
    for (const source of [webEditorSource, diagramSource]) {
      expect(source).toContain("copyId(memo.id,");
      expect(source).toContain("memoIdCopyNotice?.id === memo.id");
      expect(source).toContain("name: memoIdCopyNotice.name");
    }
    expect(webEditorSource).toContain('"editor.copyNoteId"');
  });

  test("renders copy feedback at the page root so panes cannot clip it", () => {
    expect(webMemoListSource).toContain("<ClipboardCopyNotice");
    expect(webEditorSource).toContain("<ClipboardCopyNotice");
    expect(webCopyNoticeSource).toContain("createPortal(");
    expect(webCopyNoticeSource).toContain("document.body");
    expect(webCopyNoticeSource).toContain('status === "copied" ? "bg-slate-900 text-slate-50" : "bg-rose-600 text-rose-50"');
    expect(webCopyNoticeSource).not.toContain("bg-emerald-");
    expect(webCopyNoticeSource).not.toContain("text-white");
  });

  test("copies the raw memo ID from both native mobile clients", () => {
    expect(androidDetailSource).toContain("Clipboard.setStringAsync(memo.id)");
    expect(androidDetailSource).toContain("getMobileCatalog(resolvedLocale).editor.copyNoteId");
    expect(androidDetailSource).toContain("disabled={!canCopyMemoId}");
    expect(iosDetailSource).toContain("UIPasteboard.general.string = memo.id");
    expect(iosDetailSource).toContain('env.preferences.t("复制笔记 ID", en: "Copy note ID"');
  });

  test("does not present temporary local IDs as agent-readable IDs", () => {
    expect(webEditorSource).toContain("disabled={isLocalMemoId(memo.id)}");
    expect(androidDetailSource).toContain('!memo.id.startsWith("local:")');
    expect(iosDetailSource).toContain('id.hasPrefix("local:") || id.hasPrefix("local_")');
  });
});
