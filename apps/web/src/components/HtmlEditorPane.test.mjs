import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("preserves drafts through navigation, id remapping, late saves and retries", () => {
  const fixture = fileURLToPath(new URL("./HtmlEditorPane.fixture.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [fixture], { encoding: "utf8", timeout: 20_000 });
  if (result.status !== 0) throw result.error ?? new Error(result.stderr || result.stdout);
}, 25_000);

test("clears saved drafts after unmount, survives remap and ack races, and retries failed edit sessions", () => {
  const fixture = fileURLToPath(new URL("./HtmlEditorPane.reviewFixes.fixture.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [fixture], { encoding: "utf8", timeout: 30_000 });
  if (result.status !== 0) throw result.error ?? new Error(result.stderr || result.stdout);
}, 35_000);

test("toggles the HTML phone preview, re-measures the frame, and persists its own preference", () => {
  const fixture = fileURLToPath(new URL("./HtmlEditorPane.phonePreview.fixture.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [fixture], { encoding: "utf8", timeout: 30_000 });
  if (result.status !== 0) throw result.error ?? new Error(result.stderr || result.stdout);
}, 35_000);

const source = readFileSync(new URL("./HtmlEditorPane.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const focusStart = source.indexOf("{desktopFocusMode ? (");
const focusEnd = source.indexOf("\n      ) : (\n", focusStart);
const focusBranch = source.slice(focusStart, focusEnd);
const normalBranch = source.slice(focusEnd);

describe("HtmlEditorPane focus-mode full-screen preview", () => {
  test("renders only the full-viewport fill frame in focus mode without note chrome", () => {
    expect(focusStart).toBeGreaterThan(-1);
    expect(focusEnd).toBeGreaterThan(focusStart);
    expect(focusBranch).toContain("data-html-focus-preview");
    expect(focusBranch).toContain("<HtmlDocumentFrame");
    expect(focusBranch).toContain('fit="fill"');
    expect(focusBranch).toContain('className="h-full w-full rounded-none ring-0"');
    expect(focusBranch).toContain('className="relative h-full min-h-0 w-full flex-1 overflow-hidden"');
    expect(focusBranch).not.toContain("<header");
    expect(focusBranch).not.toContain("MemoEditorTopRowLeading");
    expect(focusBranch).not.toContain("MemoEditorMetadataRow");
    expect(focusBranch).not.toContain("MemoEditorHeaderActions");
    expect(focusBranch).not.toContain("HtmlSourceEditor");
    expect(focusBranch).not.toMatch(/(?:^|[\s"])p-3(?=$|[\s"])/);
    expect(focusBranch).not.toContain("sm:p-5");
    expect(focusBranch).not.toContain("bg-slate-100/60");
    expect(focusBranch).not.toContain("rounded-lg");
    expect(normalBranch).toContain("<header");
    expect(normalBranch).toContain('fit="content"');
  });

  test("always exposes a keyboard-focusable exit-focus icon button and unsaved status overlay", () => {
    expect(focusBranch).toContain('label={t("editor.exitFocusMode")}');
    expect(focusBranch).toContain('aria-label={t("editor.exitFocusMode")}');
    expect(focusBranch).toContain("<Minimize2");
    expect(focusBranch).toContain("onClick={onToggleDesktopFocusMode}");
    expect(focusBranch).not.toContain("onToggleDesktopFocusMode()");
    expect(focusBranch).toContain("pointer-events-auto");
    expect(focusBranch).toContain("focus-visible:ring-2");
    expect(focusBranch).toContain("{error && (");
    expect(focusBranch).toContain('role="alert"');
    expect(focusBranch).toContain("{(dirty || saving) && (");
    expect(focusBranch).toContain('role="status"');
    expect(focusBranch).toContain("{status}");
    expect(source).toMatch(/import \{[^}]*\bMinimize2\b[^}]*\} from "lucide-react";/);
  });

  test("switches to preview on entering focus without discarding the source draft", () => {
    expect(source).toMatch(/useEffect\(\(\) => \{\n    if \(desktopFocusMode\) setMode\("preview"\);\n  \}, \[desktopFocusMode\]\);/);
    expect(source).not.toContain("if (desktopFocusMode) setHtmlSource");
    expect(source).toContain('const sourceMode = !desktopFocusMode && mode === "source";');
    expect(source).toContain("{sourceMode ? (");
    expect(source).toContain('onChange={(htmlSource) => edit({ htmlSource })}');
    expect(source).toContain("document = createHtmlDocument(htmlSource, height);");
  });

  test("keeps existing save shortcuts, beforeunload warning, and guarded persistence", () => {
    expect(source).toContain('if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s")');
    const drafts = readFileSync(new URL("../hooks/useHtmlDrafts.ts", import.meta.url), "utf8");
    expect(drafts).toContain('window.addEventListener("beforeunload", warn)');
    expect(drafts).toContain("if (!drafts.size) return;");
    expect(source).toContain("if (readOnly || savingRef.current) return false;");
    expect(source).toContain("session = await requestEditSession();");
    expect(source).toContain("if (!session || savingRef.current) return false;");
    expect(source).toContain("contentMarkdown: serializeHtmlDocument(document),");
    expect(source).toContain("allowDestructiveOverwrite: true,");
    expect(source).toContain('if (options?.switchToPreview !== false) setMode("preview");');
  });

  test("keeps the height field as a validated numeric minimum-height input", () => {
    expect(source).toContain("<span>{t(\"html.height\")}</span>");
    expect(source).toContain("min={HTML_DOCUMENT_MIN_HEIGHT}");
    expect(source).toContain("max={HTML_DOCUMENT_MAX_HEIGHT}");
    expect(source).toContain("aria-label={t(\"html.height\")}");
    expect(source).toContain("if (next !== height) edit({ height: next });");
    expect(source).not.toContain("Preview height");
    expect(source).not.toContain("预览高度");
  });

  test("remains safe when the frame has no renderable HTML or is read-only", () => {
    expect(focusBranch).toContain("rendered.html ? (");
    expect(focusBranch).toContain("{t(\"html.loadError\")}");
    expect(focusBranch).toContain("data-html-focus-preview");
    expect(source).toContain("if (readOnly) {");
    expect(source).toContain("readOnly={!editable}");
    expect(source).toContain("if (options?.switchToPreview !== false) setMode(\"preview\");");
  });

  test("wires a populated header more menu with shared dialogs and read-only/trash guards", () => {
    const workspaceSource = readFileSync(new URL("./workspace/WorkspaceEditorSurface.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const htmlPaneInWorkspace = workspaceSource.slice(
      workspaceSource.indexOf("<HtmlEditorPane"),
      workspaceSource.indexOf("<InfographicEditorPane"),
    );
    expect(normalBranch).toContain("<MemoEditorHeaderActions");
    expect(normalBranch).toContain("moreMenuItems={moreMenuItems}");
    expect(source).not.toContain("moreMenuItems={null}");
    expect(source).toContain('t(isLocalMemo ? "editor.copyNoteIdAfterSync" : "editor.copyNoteId")');
    expect(source).toContain('t("editor.versionHistory")');
    expect(source).toContain('t(isLocalMemo ? "sharing.afterSync" : "sharing.action")');
    expect(source).toContain('t("editor.duplicate")');
    expect(source).toContain('t("templates.saveAsTemplate")');
    expect(source).toContain('t("editor.restoreMemo")');
    expect(source).toContain('t("editor.deleteForever")');
    expect(source).toContain('t("editor.deleteMemo")');
    expect(source).toContain("const isTrash = Boolean(isTrashView || memo.isDeleted);");
    expect(source).toContain("const hasLifecycleMenuItems = isTrash ? Boolean(onRestored || onPermanentDeleted) : Boolean(!readOnly && onDeleted);");
    expect(source).toContain("{hasLifecycleMenuItems && <DropdownMenuSeparator />}");
    expect(source).toContain("disabled={isLocalMemo || dirty || saving}");
    expect(source).toContain("if (dirtyRef.current && !(await save({ switchToPreview: false }))) return;");
    expect(source).toContain("<RevisionHistoryDialog");
    expect(source).toContain("<ShareMemoDialog");
    expect(source).toContain("<ClipboardCopyNotice");
    expect(htmlPaneInWorkspace).toContain('isTrashView={memoView === "trash"}');
    expect(htmlPaneInWorkspace).toContain("onDeleted=");
    expect(htmlPaneInWorkspace).toContain("onPermanentDeleted=");
    expect(htmlPaneInWorkspace).toContain("onRestored=");
    expect(htmlPaneInWorkspace).toContain("onSaveAsTemplate={onSaveAsTemplate}");
    expect(htmlPaneInWorkspace).toContain("onDuplicateMemo={onDuplicateMemo}");
  });
});

describe("HtmlEditorPane phone preview", () => {
  const proseCss = readFileSync(new URL("../styles/globals/editor-prose.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  test("adds an aria-pressed phone preview toggle backed by its own local preference", () => {
    expect(source).toContain('import { getNotebookMoveOptions, readEditorHtmlPhonePreviewPreference, writeEditorHtmlPhonePreviewPreference, type MemoDocumentActionRequest } from "@/lib/app-helpers";');
    expect(source).toContain("const [phonePreview, setPhonePreview] = useState(readEditorHtmlPhonePreviewPreference);");
    expect(source).toContain("const handlePhonePreviewChange = (enabled: boolean) => {");
    expect(source).toContain("setPhonePreview(enabled);");
    expect(source).toContain("writeEditorHtmlPhonePreviewPreference(enabled);");
    expect(source).toContain('aria-label={t("editor.phonePreview")}');
    expect(source).toContain("aria-pressed={phonePreview}");
    expect(source).toContain('data-html-phone-preview-toggle="true"');
    expect(source).toContain("onClick={() => handlePhonePreviewChange(!phonePreview)}");
    expect(source).toContain("<PhonePreviewGlyph");
    expect(focusBranch).not.toContain("phonePreview");
  });

  test("constrains only the content preview to a centered 390px phone viewport and restores the max-w-6xl desktop preview", () => {
    expect(source).toContain('? "edgeever-html-phone-preview"');
    expect(source).toContain(': "mx-auto w-full max-w-6xl rounded-lg bg-white p-1 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"');
    expect(source).toContain('data-html-phone-preview={phonePreview ? "true" : undefined}');
    expect(source).toContain('className={cn(phonePreview ? "rounded-[30px] ring-0" : "rounded-md ring-0")}');
    expect(proseCss).toContain(".edgeever-html-phone-preview {");
    expect(proseCss).toContain("width: calc(390px + 24px);");
    expect(proseCss).toContain("max-width: 100%;");
    expect(proseCss).toContain("margin: 0 auto;");
    expect(proseCss).toContain("padding: 12px;");
  });

  test("re-measures the content height when phone width is toggled", () => {
    expect(source).toContain('measurementKey={phonePreview ? "phone" : "desktop"}');
    const frame = readFileSync(new URL("./HtmlDocumentFrame.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(frame).toContain("if (fit !== \"content\" || measurementKey === undefined) return undefined;");
    expect(frame).toContain("widthResetPendingRef.current = true;");
    expect(frame).toContain("widthResetPendingRef.current = false;");
    expect(frame).toContain("requestMeasuredHeight();");
    expect(frame).toContain("}, [fit, measurementKey, requestMeasuredHeight]);");
    expect(frame).toContain("const shrunkSignificantly = nextWidth < prevWidth - WIDTH_SHRINK_RESET_THRESHOLD_PX;");
    expect(frame).toContain("const widened = nextWidth > prevWidth + 1;");
  });
});
