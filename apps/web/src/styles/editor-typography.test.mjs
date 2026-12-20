import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { MEMO_CONTENT_STYLE, NOTE_PROSE_HEADING_SCALE } from "@edgeever/shared";
import { readGlobalsCss } from "./read-globals-css.mjs";

const PRESET_THEME_FILES = [
  "minimal-emerald.css",
  "outline-emerald.css",
  "wechat-green.css",
  "modern-mint.css",
];

const readStyle = (relativePath) => (
  relativePath === "./globals.css" ? readGlobalsCss() : readFileSync(new URL(relativePath, import.meta.url), "utf8")
);

const declarationsForSelector = (source, selectorSuffix) =>
  [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(",").some((selector) => selector.trim().endsWith(selectorSuffix)))
    .map(([, , declarations]) => declarations)
    .join("\n");

describe("editor typography contract", () => {
  test("keeps the shared body rhythm compact", () => {
    expect(MEMO_CONTENT_STYLE.body.lineHeight / MEMO_CONTENT_STYLE.body.fontSize).toBe(1.625);
    expect(MEMO_CONTENT_STYLE.body.paragraphSpacing).toBe(8);
  });

  test("configures punctuation squeezing and overflow wrapping for body text", () => {
    const globals = readStyle("./globals.css");
    const editorRules = declarationsForSelector(globals, ".ProseMirror");
    const markdownRules = declarationsForSelector(globals, ".markdown-content");

    expect(editorRules).toMatch(/overflow-wrap\s*:\s*break-word/);
    expect(editorRules).toMatch(/font-feature-settings\s*:\s*["']chws["']\s*1/);
    expect(markdownRules).toMatch(/overflow-wrap\s*:\s*break-word/);
    expect(markdownRules).toMatch(/font-feature-settings\s*:\s*["']chws["']\s*1/);
  });

  test("keeps the native editor and applies account prose instead of paper themes", () => {
    const editorPane = [
      readStyle("../components/EditorPane.tsx"),
      readStyle("../components/editor/EditorPaneCanvas.tsx"),
    ].join("\n");
    const publishLayout = readStyle("./publish-layout.css");

    expect(editorPane).toContain('data-editor-theme="default"');
    expect(editorPane).toContain("data-note-palette={noteProse.palette}");
    expect(editorPane).toContain("data-note-heading-style={noteProseStyle.headingStyle}");
    expect(editorPane).toContain("data-note-quote-style={noteProseStyle.quoteStyle}");
    expect(editorPane).toContain("data-note-emphasis-style={noteProseStyle.emphasisStyle}");
    expect(editorPane).toContain("noteProseCssVariables(noteProse)");
    expect(editorPane).not.toContain("isPaperEditorTheme");
    expect(editorPane).toContain("MEMO_CONTENT_STYLE.divider");
    expect(publishLayout).toContain('[data-editor-theme="letter"]');
    expect(publishLayout).toContain("[data-paper-theme]");
    expect(publishLayout).not.toContain("[data-publish-layout]");
  });

  test("styles default-theme external hyperlinks so they are distinct from body text", () => {
    const globals = readStyle("./globals.css");
    const linkRules = declarationsForSelector(globals, ".ProseMirror a");
    const markdownLinkRules = declarationsForSelector(globals, ".markdown-content a");

    expect(linkRules).toMatch(/color\s*:\s*rgb\(var\(--slate-700-rgb\)\)/);
    expect(linkRules).toMatch(/text-decoration\s*:\s*underline/);
    expect(markdownLinkRules).toMatch(/color\s*:\s*var\(--brand-green-text\)/);
    expect(markdownLinkRules).toMatch(/text-decoration\s*:\s*underline/);
  });

  test("keeps the rich-editor placeholder aligned with body typography", () => {
    const globals = readStyle("./globals.css");
    const placeholderRules = declarationsForSelector(
      globals,
      ".ProseMirror.edgeever-note-rich-editor p.is-empty::before",
    );

    expect(placeholderRules).toMatch(/font-size\s*:\s*inherit/);
    expect(placeholderRules).toMatch(/font-weight\s*:\s*inherit/);
    expect(placeholderRules).toMatch(/line-height\s*:\s*inherit/);
    expect(placeholderRules).toMatch(/color\s*:\s*#a8b5c4/);
  });

  test("paints bold text with the palette accent", () => {
    const prose = readStyle("./note-prose.css");
    const boldRules = declarationsForSelector(prose, ".ProseMirror strong");

    expect(boldRules).toMatch(/color:\s*var\(--note-palette-accent\)/);
    expect(prose).toMatch(/--note-palette-accent:\s*var\(--note-palette-dark-accent\)\s*!important/);
    expect(prose).not.toContain('data-note-palette="custom"');
  });

  test("named palettes recolor links, bold, checked task boxes, and table surfaces while inline code stays neutral", () => {
    const prose = readStyle("./note-prose.css");

    expect(prose).toMatch(/color:\s*var\(--note-palette-link\)/);
    expect(prose).toMatch(/color:\s*var\(--note-palette-accent\)/);
    expect(prose).toMatch(/accent-color:\s*var\(--note-palette-accent\)/);
    expect(prose).toMatch(/ul\[data-type="taskList"\] li\[data-checked\] > label input/);
    expect(prose).toMatch(/\.ProseMirror pre code/);
    expect(prose).toMatch(/background:\s*var\(--note-palette-accent\)/);
    expect(prose).toMatch(/background:\s*#f9fafb/);
    const globals = readStyle("./globals.css");
    expect(declarationsForSelector(globals, ".ProseMirror :not(pre) > code")).toContain("color: #1f2937;");
    expect(declarationsForSelector(globals, ".ProseMirror :not(pre) > code")).toContain("background: #f3f4f6;");
    expect(prose).not.toMatch(/--note-palette-code-text/);
    expect(prose).not.toMatch(/--note-palette-code-bg/);
    expect(prose).not.toMatch(/--note-palette-text/);
    expect(prose).not.toMatch(/--note-palette-muted/);
    expect(prose).not.toMatch(/--note-palette-divider/);
    expect(prose).not.toMatch(/blockquote/);
  });

  test("keeps bold and italic text visible across platform font fallbacks", () => {
    const globals = readStyle("./globals.css");
    const mobileEditor = readStyle("./mobile-markdown-editor.css");
    const defaultBoldRules = declarationsForSelector(globals, ".ProseMirror strong");
    const defaultItalicRules = declarationsForSelector(globals, ".ProseMirror em");
    const mobileBoldRules = declarationsForSelector(
      mobileEditor,
      ".edgeever-mobile-tiptap-content strong",
    );
    const mobileItalicRules = declarationsForSelector(
      mobileEditor,
      ".edgeever-mobile-tiptap-content em",
    );

    expect(defaultBoldRules).toMatch(/font-synthesis\s*:\s*weight style/);
    expect(defaultBoldRules).toMatch(/font-weight\s*:\s*800/);
    expect(defaultItalicRules).toMatch(/font-synthesis\s*:\s*weight style/);
    expect(defaultItalicRules).toMatch(/font-style\s*:\s*italic/);
    expect(mobileBoldRules).toMatch(/font-synthesis\s*:\s*weight style/);
    expect(mobileBoldRules).toMatch(/font-weight\s*:\s*800/);
    expect(mobileItalicRules).toMatch(/font-synthesis\s*:\s*weight style/);
    expect(mobileItalicRules).toMatch(/font-style\s*:\s*italic/);

    for (const filename of PRESET_THEME_FILES) {
      const source = readStyle(`./editor-themes/${filename}`);
      const boldRules = declarationsForSelector(source, ".ProseMirror strong");
      const weights = [...boldRules.matchAll(/font-weight\s*:\s*(\d+)/g)].map((match) => Number(match[1]));

      expect(weights.length).toBeGreaterThan(0);
      expect(Math.max(...weights)).toBeGreaterThanOrEqual(700);
    }
  });

  test("does not let preset themes override body rhythm", () => {
    for (const filename of PRESET_THEME_FILES) {
      const source = readStyle(`./editor-themes/${filename}`);
      const editorRules = declarationsForSelector(source, ".ProseMirror");
      const paragraphRules = declarationsForSelector(source, ".ProseMirror p");
      const listRules = [
        declarationsForSelector(source, ".ProseMirror ul"),
        declarationsForSelector(source, ".ProseMirror ol"),
        declarationsForSelector(source, ".ProseMirror li"),
      ].join("\n");

      expect(editorRules).not.toMatch(/(?:font-size|line-height)\s*:/);
      expect(paragraphRules).not.toMatch(/(?:line-height|margin|padding)(?:-[a-z]+)?\s*:/);
      expect(listRules).not.toMatch(/(?:line-height|margin)(?:-[a-z]+)?\s*:/);
    }
  });

  test("lets the system font follow the OS locale for Han glyphs", () => {
    const globals = readStyle("./globals.css");
    const mobileEditor = readStyle("./mobile-markdown-editor.css");
    const systemStack =
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, ui-sans-serif, system-ui, sans-serif';
    const regionFaces = ["PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC"];
    const fontSans = globals.match(/--font-sans:\s*([^;]+);/)?.[1];
    const systemFamily = globals.match(/--edgeever-system-font-family:\s*([^;]+);/)?.[1];

    expect(fontSans).toBe(systemStack);
    expect(systemFamily).toBe(systemStack);
    for (const face of regionFaces) {
      expect(fontSans).not.toContain(face);
    }

    const mobileDiagramText = declarationsForSelector(mobileEditor, ".edgeever-mermaid-svg text");
    expect(mobileDiagramText).toContain("var(--edgeever-system-font-family,");
    for (const face of regionFaces) {
      expect(mobileDiagramText).not.toContain(face);
    }
  });

  test("uses the local semibold face for Japanese system-font editor headings", () => {
    const globals = readStyle("./globals.css");
    const headingRules = declarationsForSelector(globals, ".ProseMirror h1");
    const japaneseHeadingRules = declarationsForSelector(
      globals,
      ':where(html:not([data-editor-body-font]) .edgeever-editor[data-editor-theme="default"] .ProseMirror) h1:lang(ja)',
    );

    expect(headingRules).toMatch(/font-weight\s*:\s*650\s*;/);
    expect(japaneseHeadingRules).toContain('font-family: "EdgeEver Japanese Heading", var(--edgeever-system-font-family);');
    expect(globals).toMatch(/@font-face\s*\{[^}]*font-family:\s*"EdgeEver Japanese Heading";[^}]*src:\s*local\("Yu Gothic UI Semibold"\),\s*local\("YuGothicUI-Semibold"\);[^}]*font-weight:\s*600;/);
  });

  test("does not let preset themes override table geometry", () => {
    const geometryPattern =
      /(?<![\w-])(?:padding|min-width|max-width|min-height|max-height|line-height|table-layout|width|height)(?:-[a-z]+)?\s*:/;

    for (const filename of ["base.css", ...PRESET_THEME_FILES]) {
      const source = readStyle(`./editor-themes/${filename}`);
      const tableRules = [
        declarationsForSelector(source, ".ProseMirror table"),
        declarationsForSelector(source, ".ProseMirror .tableWrapper"),
        declarationsForSelector(source, ".ProseMirror th"),
        declarationsForSelector(source, ".ProseMirror td"),
        declarationsForSelector(source, ".ProseMirror th p"),
        declarationsForSelector(source, ".ProseMirror td p"),
        declarationsForSelector(source, ".ProseMirror col"),
        declarationsForSelector(source, ".ProseMirror tr"),
      ].join("\n");

      expect(tableRules).not.toMatch(geometryPattern);
      expect(tableRules).not.toMatch(/--mobile-table-column-width\s*:/);
      expect(tableRules).not.toMatch(/\bborder\s*:/);
    }
  });

  test("shows borderless H1-H6 level indicators in the left gutter only on the active focused heading", () => {
    const globals = readStyle("./globals.css");
    const editorPane = [
      readStyle("../components/EditorPane.tsx"),
      readStyle("../components/editor/useEditorTiptapInstance.ts"),
    ].join("\n");
    const publicShare = readStyle("../components/PublicSharePage.tsx");
    const phonePreview = readStyle("../components/EditorPhonePreview.tsx");
    const printAppearance = readStyle("../lib/note-print-appearance.ts");

    expect(editorPane).toContain("ActiveHeadingIndicator");

    for (const level of [1, 2, 3, 4, 5, 6]) {
      const selector = level === 2
        ? '.edgeever-editor[data-editor-theme="default"]:not([data-note-heading-style="numbered"]) .ProseMirror.edgeever-note-rich-editor.ProseMirror-focused[contenteditable="true"] h2[data-active-heading="true"]::before'
        : `.edgeever-editor[data-editor-theme="default"] .ProseMirror.edgeever-note-rich-editor.ProseMirror-focused[contenteditable="true"] h${level}[data-active-heading="true"]::before`;
      const declarations = declarationsForSelector(globals, selector);
      expect(declarations).toContain(`content: "H${level}";`);
      expect(declarations).toContain("position: absolute;");
      expect(declarations).toContain("right: calc(100% + 0.5rem);");
      expect(declarations).not.toMatch(/\bborder(?:-color)?\s*:/);
      expect(declarations).not.toMatch(/\bbackground\s*:/);
    }

    expect(globals).toContain(
      '.edgeever-editor[data-editor-theme="default"][data-note-heading-style="numbered"] .ProseMirror.edgeever-note-rich-editor.ProseMirror-focused[contenteditable="true"] h2[data-active-heading="true"]::after',
    );
    expect(globals).toContain('content: "H2 · SECTION " counter(note-prose-h2, decimal-leading-zero);');
    expect(globals).toContain('content: "H2 · SUMMARY";');
    expect(globals).toContain("@media (max-width: 639px)");
    expect(globals).toContain("@media print");
    expect(publicShare).not.toContain("edgeever-note-rich-editor");
    expect(phonePreview).not.toContain("edgeever-note-rich-editor");
    expect(printAppearance).not.toContain("edgeever-note-rich-editor");
  });

  test("keeps H1-H6 heading scale >= body size and synchronized across editor, print, export, and preset themes", () => {
    expect(NOTE_PROSE_HEADING_SCALE).toEqual({
      h1: 1.875,
      h2: 1.5,
      h3: 1.25,
      h4: 1.125,
      h5: 1.0625,
      h6: 1,
    });

    const globals = readStyle("./globals.css");
    const printCss = readStyle("./note-print.css");
    const exportCss = readStyle("./note-html-export.css");
    const proseStyles = readStyle("./note-prose-styles.css");

    for (const [tag, scale] of Object.entries(NOTE_PROSE_HEADING_SCALE)) {
      expect(scale).toBeGreaterThanOrEqual(1);
      expect(declarationsForSelector(globals, `.ProseMirror ${tag}`)).toContain(`font-size: ${scale}em;`);
      expect(declarationsForSelector(printCss, `.edgeever-print-content ${tag}`)).toContain(`font-size: ${scale}em;`);
      expect(declarationsForSelector(exportCss, `.edgeever-html-content ${tag}`)).toContain(`font-size: ${scale}rem;`);

      for (const filename of PRESET_THEME_FILES) {
        const themeCss = readStyle(`./editor-themes/${filename}`);
        expect(declarationsForSelector(themeCss, `.ProseMirror ${tag}`)).toContain(`font-size: ${scale}em;`);
      }
    }

    expect(proseStyles).toContain("calc(var(--editor-body-font-size, 16px) * 1.5)");
    expect(proseStyles).toContain("calc(var(--editor-body-font-size, 16px) * 1.25)");
    expect(proseStyles).toContain("calc(var(--editor-body-font-size, 16px) * 1.125)");
  });

  test("keeps table header font size proportional to body size across web, mobile web, and print", () => {
    const globals = readStyle("./globals.css");
    const mobileEditor = readStyle("./mobile-markdown-editor.css");
    const printCss = readStyle("./note-print.css");

    expect(declarationsForSelector(globals, ".ProseMirror th")).toContain("font-size: 1em;");
    expect(declarationsForSelector(mobileEditor, ".edgeever-mobile-tiptap-content th")).toContain("font-size: 1em;");
    expect(declarationsForSelector(printCss, ".edgeever-print-content th")).toContain("font-size: 1em;");
  });

});
