import { useMemo } from "react";
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { html as htmlLanguage } from "@codemirror/lang-html";
import { githubDark, githubLightInit } from "@uiw/codemirror-themes-all";

const lightTheme = githubLightInit();
const htmlEditorTheme = EditorView.theme({
  "&": { height: "100%", fontSize: "13px" },
  ".cm-scroller": {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    lineHeight: "1.5rem",
  },
  ".cm-content, .cm-gutter": { minHeight: "100%" },
  "&.cm-focused": { outline: "none" },
});

/** Reuses the app CodeMirror stack for full HTML source editing. */
export const HtmlSourceEditor = ({
  value,
  onChange,
  readOnly = false,
  dark,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  dark: boolean;
  ariaLabel: string;
}) => {
  const extensions = useMemo(() => [
    htmlLanguage(),
    htmlEditorTheme,
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({
      "aria-label": ariaLabel,
      spellcheck: "false",
    }),
  ], [ariaLabel]);
  return (
    <CodeMirror
      value={value}
      height="100%"
      theme={dark ? githubDark : lightTheme}
      extensions={extensions}
      basicSetup={{
        lineNumbers: true,
        foldGutter: true,
        highlightActiveLine: false,
        autocompletion: false,
      }}
      readOnly={readOnly}
      editable={!readOnly}
      onChange={onChange}
      aria-label={ariaLabel}
      className="h-full min-h-0 overflow-hidden rounded-lg border border-slate-200 [&_.cm-editor]:h-full"
    />
  );
};
