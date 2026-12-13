import { Compartment, EditorState, type Extension, type Text } from "@codemirror/state";
import { basicSetup, EditorView } from "@uiw/react-codemirror";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";

export type AssetTextMode = "preview" | "edit";

const modeCompartment = new Compartment();

export const assetTextModeExtension = (mode: AssetTextMode): Extension => [
  EditorState.readOnly.of(mode === "preview"),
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
  if (["md", "markdown", "mdx"].includes(normalized)) return markdown();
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
