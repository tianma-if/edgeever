import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { syntaxTree } from "@codemirror/language";
import {
  canRenderAssetMarkdown,
  createAssetTextEditorState,
  isAssetTextDocumentDirty,
  isMarkdownAssetLanguage,
  isSafeAssetMarkdownHref,
  loadAssetTextLanguageExtension,
  MAX_MARKDOWN_PREVIEW_BYTES,
  resolveAssetTextMode,
  setAssetTextEditorMode,
} from "./asset-text-document.ts";

const editorSource = readFileSync(new URL("./AssetTextEditor.tsx", import.meta.url), "utf8");
const markdownPreviewSource = readFileSync(new URL("./AssetMarkdownPreview.tsx", import.meta.url), "utf8");
const readOnlyNoteSource = readFileSync(new URL("./ReadOnlyNoteBody.tsx", import.meta.url), "utf8");
const textPreviewSource = readFileSync(new URL("./AssetTextPreview.tsx", import.meta.url), "utf8");
const assetsPaneSource = readFileSync(new URL("./AssetsPane.tsx", import.meta.url), "utf8");
const wideContentToggleSource = readFileSync(new URL("./WideContentToggle.tsx", import.meta.url), "utf8");

describe("asset text document", () => {
  test("keeps the complete document when Enter is inserted", () => {
    let state = createAssetTextEditorState({
      text: "first line\nsecond line",
      mode: "edit",
    });
    const savedDocument = state.doc;

    state = state.update({ changes: { from: 10, insert: "\n" } }).state;

    expect(state.doc.toString()).toBe("first line\n\nsecond line");
    expect(isAssetTextDocumentDirty(state, savedDocument)).toBe(true);
  });

  test("preview is read only and switching to edit keeps the document", () => {
    let state = createAssetTextEditorState({ text: "unchanged", mode: "preview" });
    expect(state.readOnly).toBe(true);

    state = setAssetTextEditorMode(state, "edit");

    expect(state.readOnly).toBe(false);
    expect(state.doc.toString()).toBe("unchanged");
  });

  test("only edit mode allows document changes", () => {
    for (const mode of ["preview", "read", "source", "edit"]) {
      const state = createAssetTextEditorState({ text: "unchanged", mode });
      expect(state.readOnly).toBe(mode !== "edit");
      expect(state.doc.toString()).toBe("unchanged");
    }
  });

  test("Markdown preview resolves to rendered reading while explicit edit stays edit", () => {
    expect(isMarkdownAssetLanguage("markdown")).toBe(true);
    expect(isMarkdownAssetLanguage("MDX")).toBe(true);
    expect(isMarkdownAssetLanguage("typescript")).toBe(false);
    expect(resolveAssetTextMode({ mode: "preview", language: "markdown", byteSize: 1024 })).toBe("read");
    expect(resolveAssetTextMode({ mode: "read", language: "md", byteSize: 1024 })).toBe("read");
    expect(resolveAssetTextMode({ mode: "source", language: "md", byteSize: 1024 })).toBe("source");
    expect(resolveAssetTextMode({ mode: "edit", language: "md", byteSize: 1024 })).toBe("edit");
  });

  test("large Markdown falls back to source and other text keeps preview", () => {
    expect(canRenderAssetMarkdown("markdown", MAX_MARKDOWN_PREVIEW_BYTES)).toBe(true);
    expect(canRenderAssetMarkdown("markdown", MAX_MARKDOWN_PREVIEW_BYTES + 1)).toBe(false);
    expect(resolveAssetTextMode({
      mode: "preview",
      language: "markdown",
      byteSize: MAX_MARKDOWN_PREVIEW_BYTES + 1,
    })).toBe("source");
    expect(resolveAssetTextMode({ mode: "preview", language: "typescript", byteSize: 1024 })).toBe("preview");
    expect(resolveAssetTextMode({ mode: "read", language: "typescript", byteSize: 1024 })).toBe("preview");
  });

  test("only explicit external link schemes may leave the preview", () => {
    expect(isSafeAssetMarkdownHref("https://example.com")).toBe(true);
    expect(isSafeAssetMarkdownHref("HTTP://example.com")).toBe(true);
    expect(isSafeAssetMarkdownHref("mailto:test@example.com")).toBe(true);
    expect(isSafeAssetMarkdownHref("javascript:alert(1)")).toBe(false);
    expect(isSafeAssetMarkdownHref("data:text/html,test")).toBe(false);
    expect(isSafeAssetMarkdownHref("/relative/path")).toBe(false);
    expect(isSafeAssetMarkdownHref("//example.com/path")).toBe(false);
    expect(isSafeAssetMarkdownHref(null)).toBe(false);
  });

  test("normal attachment clicks open preview while the explicit action opens edit", () => {
    expect(assetsPaneSource).toContain('mode: "preview"');
    expect(assetsPaneSource).toContain('mode: "edit"');
  });

  test("the editor does not layer a transparent textarea over highlighted HTML", () => {
    expect(editorSource).not.toContain("dangerouslySetInnerHTML");
    expect(editorSource).not.toContain("defaultValue=\"\"");
    expect(editorSource).toContain("createAssetTextEditorState");
  });

  test("loads syntax parsers for code documents", async () => {
    for (const [language, source] of [
      ["json", "{\"enabled\": true}"],
      ["typescript", "const enabled: boolean = true;"],
      ["python", "def enabled():\n    return True"],
    ]) {
      const extension = await loadAssetTextLanguageExtension(language);
      const state = createAssetTextEditorState({
        text: source,
        mode: "preview",
        extensions: [extension],
      });

      expect(syntaxTree(state).resolveInner(1).name).not.toBe("");
    }
  });

  test("rendered Markdown stays read-only and reuses the shared note renderer", () => {
    expect(markdownPreviewSource).toContain("resolveReadOnlyNoteBody");
    expect(markdownPreviewSource).toContain("<ReadOnlyNoteBody");
    expect(readOnlyNoteSource).toContain("createEdgeEverDocumentExtensions");
    expect(readOnlyNoteSource).toContain("editable: false");
    expect(readOnlyNoteSource).toContain("isSafeAssetMarkdownHref");
    expect(markdownPreviewSource).not.toContain("docToMarkdown");
    expect(editorSource).toContain('modeRef.current !== "edit"');
    expect(editorSource).toContain('mode !== "edit"');
    expect(editorSource).toContain('mode === "read" && "hidden"');
    expect(editorSource).toContain("<AssetMarkdownPreview");
  });
  test("read-only text preview reuses the attachment CodeMirror setup", () => {
    expect(textPreviewSource).toContain("assetTextEditorTheme");
    expect(textPreviewSource).toContain("createAssetTextEditorState");
    expect(textPreviewSource).toContain("loadAssetTextLanguageExtension");
    expect(textPreviewSource).toContain("<AssetMarkdownPreview");
    expect(textPreviewSource).toContain("allowCopy");
    expect(textPreviewSource).not.toContain("contentEditable");
  });

  test("attachment Markdown reading mode can widen the rendered body", () => {
    expect(wideContentToggleSource).toContain('t("sharing.wideContent")');
    expect(wideContentToggleSource).toContain("<ButtonTooltip title={label}>");
    expect(wideContentToggleSource).toContain('<span className="truncate">{label}</span>');
    expect(wideContentToggleSource).toContain("aria-pressed={wideContent}");
    expect(wideContentToggleSource).toContain('variant?: "icon" | "segment"');
    expect(editorSource).toContain("const [wideContent, setWideContent] = useState(false)");
    expect(editorSource).toContain('const showWideContentToggle = mode === "read" && markdownAsset && markdownPreviewAvailable && wideContentAvailable;');
    expect(editorSource).toContain("setWideContentAvailable(node.clientWidth > readContentMaxWidthPx() + 1)");
    expect(editorSource).toContain("<WideContentToggle");
    expect(editorSource).toContain("wideContent={wideContent}");
    expect(editorSource).toContain('variant="segment"');
    expect(editorSource).toContain('className={modeButtonClassName}');
    expect(editorSource).not.toContain('disabled={controlsDisabled || mode !== "read"}');
    expect(editorSource.indexOf('variant="segment"')).toBeLessThan(editorSource.indexOf('{t("assets.editor.read")}'));
    expect(editorSource).not.toContain('className="h-8 w-8"');
    expect(markdownPreviewSource).toContain("wideContent?: boolean");
    expect(markdownPreviewSource).toContain('wideContent ? "max-w-none"');
    expect(textPreviewSource).toContain("wideContent={wideContent}");
  });
});
