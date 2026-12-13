import { Compartment, EditorState, type Extension, type Text } from "@codemirror/state";
import { basicSetup, EditorView } from "@uiw/react-codemirror";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";

export type AssetTextMode = "preview" | "read" | "source" | "edit";

/** Rendered Markdown builds a full document DOM, so large files stay in source mode. */
export const MAX_MARKDOWN_PREVIEW_BYTES = 1024 * 1024;

const modeCompartment = new Compartment();
const MARKDOWN_LANGUAGES = new Set(["md", "markdown", "mdx"]);

export const isMarkdownAssetLanguage = (language: string | null | undefined) =>
  MARKDOWN_LANGUAGES.has(language?.trim().toLowerCase() ?? "");

export const canRenderAssetMarkdown = (
  language: string | null | undefined,
  byteSize: number,
) => isMarkdownAssetLanguage(language) && byteSize <= MAX_MARKDOWN_PREVIEW_BYTES;

export const resolveAssetTextMode = ({
  mode,
  language,
  byteSize,
}: {
  mode: AssetTextMode;
  language: string | null | undefined;
  byteSize: number;
}): AssetTextMode => {
  if (!isMarkdownAssetLanguage(language)) {
    return mode === "read" || mode === "source" ? "preview" : mode;
  }
  if (mode !== "preview" && mode !== "read") return mode;
  return canRenderAssetMarkdown(language, byteSize) ? "read" : "source";
};

/** Attachment previews may leave the modal only for explicit external schemes. */
export const isSafeAssetMarkdownHref = (href: string | null | undefined) =>
  /^(?:https?:|mailto:)/i.test(href?.trim() ?? "");

export const assetTextModeExtension = (mode: AssetTextMode): Extension => [
  EditorState.readOnly.of(mode !== "edit"),
  EditorView.editable.of(mode === "edit"),
];

export const getAssetTextModeEffect = (mode: AssetTextMode) =>
  modeCompartment.reconfigure(assetTextModeExtension(mode));

export const setAssetTextEditorMode = (state: EditorState, mode: AssetTextMode) =>
  state.update({ effects: getAssetTextModeEffect(mode) }).state;

export const isAssetTextDocumentDirty = (state: EditorState, savedDocument: Text) =>
  !state.doc.eq(savedDocument);

export const getAssetTextLanguageExtension = (language: string): Extension => {
  const normalized = language.trim().toLowerCase();
  if (MARKDOWN_LANGUAGES.has(normalized)) return markdown();
  if (["css", "scss", "sass", "less"].includes(normalized)) return css();
  return [];
};

export const createAssetTextEditorState = ({
  text,
  mode,
  extensions = [],
}: {
  text: string;
  mode: AssetTextMode;
  extensions?: Extension[];
}) => EditorState.create({
  doc: text,
  extensions: [
    basicSetup({
      lineNumbers: true,
      foldGutter: true,
      highlightActiveLine: true,
      highlightActiveLineGutter: true,
      allowMultipleSelections: false,
      autocompletion: false,
      rectangularSelection: false,
      crosshairCursor: false,
      highlightSelectionMatches: false,
      searchKeymap: true,
    }),
    EditorView.lineWrapping,
    modeCompartment.of(assetTextModeExtension(mode)),
    ...extensions,
  ],
});
