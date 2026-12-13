import { Compartment, EditorState, type Extension, type Text } from "@codemirror/state";
import { StreamLanguage } from "@codemirror/language";
import { basicSetup, EditorView } from "@uiw/react-codemirror";

export type AssetTextMode = "preview" | "read" | "source" | "edit";

/** Rendered Markdown builds a full document DOM, so large files stay in source mode. */
export const MAX_MARKDOWN_PREVIEW_BYTES = 1024 * 1024;

const modeCompartment = new Compartment();
const MARKDOWN_LANGUAGES = new Set(["md", "markdown", "mdx"]);
const languageExtensionCache = new Map<string, Promise<Extension>>();

const legacyLanguage = (parser: unknown) => StreamLanguage.define(
  // Legacy modes and the language core expose matching parsers through separate type copies.
  parser as Parameters<typeof StreamLanguage.define>[0],
);

/** Each parser stays in its own lazy chunk so opening a text file stays cheap. */
const LANGUAGE_LOADERS: Readonly<Record<string, () => Promise<Extension>>> = {
  markdown: async () => (await import("@codemirror/lang-markdown")).markdown(),
  html: async () => (await import("@codemirror/lang-html")).html(),
  javascript: async () => (await import("@codemirror/lang-javascript")).javascript(),
  jsx: async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  typescript: async () => (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  tsx: async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true, typescript: true }),
  php: async () => (await import("@codemirror/lang-php")).php(),
  css: async () => (await import("@codemirror/lang-css")).css(),
  less: async () => (await import("@codemirror/lang-css")).css(),
  json: async () => (await import("@codemirror/lang-json")).json(),
  python: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/python")).python),
  sql: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/sql")).standardSQL),
  yaml: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/yaml")).yaml),
  xml: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/xml")).xml),
  toml: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/toml")).toml),
  c: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/clike")).c),
  cpp: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/clike")).cpp),
  csharp: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/clike")).csharp),
  java: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/clike")).java),
  kotlin: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/clike")).kotlin),
  "objective-c": async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/clike")).objectiveC),
  go: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/go")).go),
  rust: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/rust")).rust),
  swift: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/swift")).swift),
  ruby: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/ruby")).ruby),
  lua: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/lua")).lua),
  shell: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/shell")).shell),
  powershell: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/powershell")).powerShell),
  diff: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/diff")).diff),
  scss: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/sass")).sass),
  sass: async () => legacyLanguage((await import("@codemirror/legacy-modes/mode/sass")).sass),
};

const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  md: "markdown",
  mdx: "markdown",
  jsonc: "json",
  json5: "json",
  bash: "shell",
  zsh: "shell",
  fish: "shell",
  yml: "yaml",
  htm: "html",
  "c++": "cpp",
  "c#": "csharp",
  patch: "diff",
};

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

export const loadAssetTextLanguageExtension = (language: string): Promise<Extension> => {
  const normalized = language.trim().toLowerCase();
  const resolved = LANGUAGE_ALIASES[normalized] ?? normalized;
  const loader = LANGUAGE_LOADERS[resolved];
  if (!loader) return Promise.resolve([]);

  const cached = languageExtensionCache.get(resolved);
  if (cached) return cached;
  const extension = loader();
  languageExtensionCache.set(resolved, extension);
  extension.catch(() => languageExtensionCache.delete(resolved));
  return extension;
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
