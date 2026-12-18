import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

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
    expect(source).toContain('import { ArrowLeft, Code2, Eye, LoaderCircle, Minimize2, Save } from "lucide-react";');
  });

  test("switches to preview on entering focus without discarding the source draft", () => {
    expect(source).toMatch(/useEffect\(\(\) => \{\n    if \(desktopFocusMode\) setMode\("preview"\);\n  \}, \[desktopFocusMode\]\);/);
    expect(source).not.toContain("if (desktopFocusMode) setHtmlSource");
    expect(source).toContain('const sourceMode = !desktopFocusMode && mode === "source";');
    expect(source).toContain("{sourceMode ? (");
    expect(source).toContain('const [htmlSource, setHtmlSource] = useState(initialDocument?.html ?? "");');
    expect(source).toContain("onChange={(value) => { setHtmlSource(value); markDirty(); }}");
    expect(source).toContain("document = createHtmlDocument(htmlSource, height);");
  });

  test("keeps existing save shortcuts, beforeunload warning, and guarded persistence", () => {
    expect(source).toContain('if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s")');
    expect(source).toContain("window.addEventListener(\"beforeunload\", warn)");
    expect(source).toContain('if (!dirty || readOnly) return undefined;');
    expect(source).toContain("if (readOnly || savingRef.current || !ready || !sessionRef.current) return false;");
    expect(source).toContain("contentMarkdown: serializeHtmlDocument(document),");
    expect(source).toContain("allowDestructiveOverwrite: true,");
    expect(source).toContain('if (options?.switchToPreview !== false) setMode("preview");');
  });

  test("keeps the height field as a validated numeric minimum-height input", () => {
    expect(source).toContain("<span>{t(\"html.height\")}</span>");
    expect(source).toContain("min={HTML_DOCUMENT_MIN_HEIGHT}");
    expect(source).toContain("max={HTML_DOCUMENT_MAX_HEIGHT}");
    expect(source).toContain("aria-label={t(\"html.height\")}");
    expect(source).toContain("if (next !== height) { setHeight(next); markDirty(); }");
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
});
