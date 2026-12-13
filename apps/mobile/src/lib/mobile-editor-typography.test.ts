import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

const androidEditor = readFileSync(
  new URL("../components/LocalTiptapEditor.tsx", import.meta.url),
  "utf8",
);
const iosEditorStyles = readFileSync(
  new URL("../../../ios/EditorSource/src/styles.css", import.meta.url),
  "utf8",
);
const iosBundledEditor = readFileSync(
  new URL("../../../ios/EdgeEver/Resources/EditorBundle/index.html", import.meta.url),
  "utf8",
);

describe("mobile editor blockquote and reading typography parity", () => {
  test("Android uses desktop-aligned borderless blockquote cards and body rhythm", () => {
    const blockquoteRule = androidEditor.match(
      /\.edgeever-editor-content blockquote \{([^}]+)\}/,
    )?.[1];
    expect(blockquoteRule).toBeDefined();
    expect(blockquoteRule).toContain("margin: 0 0 1rem;");
    expect(blockquoteRule).toContain("border: 0;");
    expect(blockquoteRule).toContain("border-radius: 8px;");
    expect(blockquoteRule).toContain("padding: 0.75rem 1rem;");
    expect(blockquoteRule).not.toContain("border-left:");

    expect(androidEditor).toContain(
      ".edgeever-editor-content blockquote > :last-child { margin-bottom: 0; }",
    );
    expect(androidEditor).toContain(
      ".edgeever-editor-content [data-leeef-excerpt-timestamp] { font-size: 0.875em; opacity: 0.75; }",
    );
    expect(androidEditor).toContain(
      "const bodyLineHeight = MEMO_CONTENT_STYLE.body.lineHeight / bodyFontSize;",
    );
    expect(androidEditor).toMatch(
      /\.edgeever-editor-content h1,[\s\S]*?font-weight:\s*600;/,
    );
    expect(androidEditor).toContain(".edgeever-editor-content h1 { margin: 0.75em 0 0.5em; font-size: 1.875rem;");
    expect(androidEditor).toContain(".edgeever-editor-content h2 { margin: 1.15em 0 0.45em; font-size: 1.5rem;");
    expect(androidEditor).toContain(".edgeever-editor-content h3 { margin: 1em 0 0.4em; font-size: 1.25rem;");
    expect(androidEditor).toContain(".edgeever-editor-content h4 { margin: 0.9em 0 0.35em; font-size: 1.125rem;");
    expect(androidEditor).toContain(".edgeever-editor-content h5 { margin: 0.8em 0 0.3em; font-size: 1.0625rem;");
    expect(androidEditor).toContain(".edgeever-editor-content h6 { margin: 0.75em 0 0.28em; font-size: 1rem;");
    expect(androidEditor).toContain("font-size: 1em; font-weight: 600; word-break: keep-all;");
  });

  test("iOS uses desktop-aligned borderless blockquote cards, headings, and body rhythm", () => {
    const blockquoteRule = iosEditorStyles.match(
      /\.edgeever-prose blockquote,\s*\.ProseMirror blockquote \{([^}]+)\}/,
    )?.[1];
    expect(blockquoteRule).toBeDefined();
    expect(blockquoteRule).toContain("margin: 0 0 1rem;");
    expect(blockquoteRule).toContain("border: 0;");
    expect(blockquoteRule).toContain("border-radius: 8px;");
    expect(blockquoteRule).toContain("padding: 0.75rem 1rem;");
    expect(blockquoteRule).not.toContain("border-left:");

    expect(iosEditorStyles).toMatch(
      /\.edgeever-prose blockquote > :last-child,\s*\.ProseMirror blockquote > :last-child \{\s*margin-bottom: 0;\s*\}/,
    );
    expect(iosEditorStyles).toMatch(
      /\.edgeever-prose,\s*\.tiptap,\s*\.ProseMirror \{[\s\S]*?line-height:\s*1\.625;/,
    );
    expect(iosEditorStyles).toMatch(
      /\.edgeever-prose h1,[\s\S]*?\.ProseMirror h6 \{[\s\S]*?font-weight:\s*600;/,
    );
    expect(iosBundledEditor).toContain(
      ".edgeever-prose blockquote,.ProseMirror blockquote{margin:0 0 1rem;border:0;border-radius:8px;padding:.75rem 1rem;background:#f3f5f7;color:#3d4450}",
    );
    for (const [level, size] of [
      [1, "1.875rem"],
      [2, "1.5rem"],
      [3, "1.25rem"],
      [4, "1.125rem"],
      [5, "1.0625rem"],
      [6, "1rem"],
    ]) {
      expect(iosEditorStyles).toMatch(
        new RegExp(`\\.ProseMirror h${level} \\{[\\s\\S]*?font-size:\\s*${size.replace(".", "\\.")};`),
      );
      expect(iosBundledEditor).toContain(`font-size:${size}`);
    }
  });
});
