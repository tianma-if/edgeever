import { EditorView } from "@uiw/react-codemirror";

export const assetTextEditorTheme = EditorView.theme({
  "&": {
    height: "100%",
    width: "100%",
    fontSize: "var(--editor-code-font-size, 14px)",
    fontFamily:
      'var(--editor-code-font-family, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace)',
  },
  ".cm-scroller": {
    overflow: "auto",
    height: "100%",
    lineHeight: "1.6",
    fontFamily: "inherit",
  },
  ".cm-content": {
    padding: "16px var(--editor-reading-gutter, 24px) 64px",
    minHeight: "100%",
  },
  "@media (min-width: 1024px)": {
    ".cm-scroller": {
      scrollbarGutter: "stable",
    },
  },
  ".cm-line": {
    padding: "0",
  },
  ".cm-gutters": {
    borderRight: "1px solid rgba(128, 128, 128, 0.15)",
    backgroundColor: "transparent",
  },
  "&.cm-focused": {
    outline: "none",
  },
});
