import { CODE_BLOCK_LANGUAGE_ALIASES, createCodeBlockLowlight } from "./code-block-highlighting";
import {
  getRememberedCodeBlockLanguage,
  setRememberedCodeBlockLanguage,
} from "./code-block-language-memory";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import type { Editor } from "@tiptap/core";
import { Fragment, type ResolvedPos } from "@tiptap/pm/model";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { MermaidCodeBlock } from "@/components/MermaidCodeBlock";
import { NoteProperties } from "@/components/editor/NoteProperties";
import {
  CODE_BLOCK_TITLE_ATTRIBUTE,
  FRONT_MATTER_LANGUAGE,
  edgeEverCodeBlockTitleAttribute,
  parseEdgeEverCodeBlockMarkdown,
  renderEdgeEverCodeBlockMarkdown,
} from "@edgeever/shared";
import { createElement } from "react";

export const codeBlockLowlight = createCodeBlockLowlight();

const getCodeLineAtCursor = (cursor: ResolvedPos) => {
  if (cursor.parent.type.name !== "codeBlock") return null;

  const source = cursor.parent.textContent;
  const offset = cursor.parentOffset;
  const start = offset === 0 ? 0 : source.lastIndexOf("\n", offset - 1) + 1;
  const end = source.indexOf("\n", offset);
  return source.slice(start, end === -1 ? source.length : end).replace(/\r$/, "");
};

const getCopyableCodeLine = (view: EditorView) => {
  if (!view.editable || !view.hasFocus() || !(view.state.selection instanceof TextSelection)) return null;

  // Native Copy can run before ProseMirror has observed a click that moved the caret.
  const selection = view.dom.ownerDocument.getSelection();
  const anchor = selection?.anchorNode;
  if (!selection?.isCollapsed || !anchor || !view.dom.contains(anchor)) return null;

  return getCodeLineAtCursor(view.state.doc.resolve(view.posAtDOM(anchor, selection.anchorOffset)));
};

export const selectCurrentCodeBlockContent = (editor: Editor) => {
  const { $from, $to, from, to } = editor.state.selection;
  if ($from.parent !== $to.parent || $from.parent.type.name !== "codeBlock") {
    return false;
  }

  const blockFrom = $from.start();
  const blockTo = $from.end();
  if (from === blockFrom && to === blockTo) {
    return false;
  }

  return editor.commands.setTextSelection({ from: blockFrom, to: blockTo });
};

/**
 * Preserves the current line's leading spaces/tabs up to the cursor when
 * pressing Enter inside a non-frontmatter code block.
 */
export const insertCodeBlockIndentedNewline = (editor: Editor): boolean => {
  if (!editor.isEditable) {
    return false;
  }

  const { state } = editor;
  const { $from, $to, from, to } = state.selection;
  if (
    $from.parent !== $to.parent
    || $from.parent.type.name !== "codeBlock"
    || $from.parent.attrs.language === FRONT_MATTER_LANGUAGE
  ) {
    return false;
  }

  const beforeCursor = $from.parent.textContent.slice(0, $from.parentOffset);
  const lineStart = Math.max(beforeCursor.lastIndexOf("\n"), beforeCursor.lastIndexOf("\r")) + 1;
  const indent = /^[ \t]*/.exec(beforeCursor.slice(lineStart))?.[0] ?? "";
  if (!indent) {
    return false;
  }

  return editor.commands.command(({ tr, dispatch }) => {
    if (dispatch) {
      tr.insertText(`\n${indent}`, from, to).scrollIntoView();
    }
    return true;
  });
};

/**
 * Inserts an empty paragraph directly between two adjacent non-frontmatter
 * code blocks. The code blocks themselves are never modified.
 */
export const insertBlankLineBetweenCodeBlocks = (editor: Editor, position: number): boolean => {
  if (!editor.isEditable || !Number.isInteger(position) || position < 0) {
    return false;
  }

  const { doc } = editor.state;
  if (position >= doc.content.size) {
    return false;
  }

  const first = doc.nodeAt(position);
  if (!first || first.type.name !== "codeBlock" || first.attrs.language === FRONT_MATTER_LANGUAGE) {
    return false;
  }

  const boundary = position + first.nodeSize;
  if (boundary >= doc.content.size) {
    return false;
  }

  const $boundary = doc.resolve(boundary);
  const second = $boundary.nodeAfter;
  if (
    $boundary.nodeBefore !== first
    || second?.type.name !== "codeBlock"
    || second.attrs.language === FRONT_MATTER_LANGUAGE
  ) {
    return false;
  }

  const paragraph = editor.schema.nodes.paragraph;
  if (!paragraph) return false;

  const index = $boundary.index();
  if (!$boundary.parent.canReplaceWith(index, index, paragraph)) return false;

  const { tr } = editor.state;
  tr.insert(boundary, paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, boundary + 1)).scrollIntoView();
  editor.view.dispatch(tr);
  return true;
};

/**
 * Removes an empty paragraph that sits between two code blocks without
 * touching either neighboring code block. ProseMirror's default Backspace
 * would otherwise delete an empty code block before the paragraph.
 */
export const deleteBlankLineBetweenCodeBlocks = (editor: Editor): boolean => {
  if (!editor.isEditable) {
    return false;
  }

  const { state } = editor;
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type.name !== "paragraph" || $from.parent.content.size !== 0) {
    return false;
  }

  const parent = $from.node($from.depth - 1);
  const index = $from.index($from.depth - 1);
  const before = parent.maybeChild(index - 1);
  const after = parent.maybeChild(index + 1);
  if (
    before?.type.name !== "codeBlock"
    || after?.type.name !== "codeBlock"
    || before.attrs.language === FRONT_MATTER_LANGUAGE
    || after.attrs.language === FRONT_MATTER_LANGUAGE
  ) {
    return false;
  }

  const paragraphPosition = $from.before();
  const { tr } = state;
  tr.delete(paragraphPosition, paragraphPosition + $from.parent.nodeSize);
  tr.setSelection(TextSelection.create(tr.doc, paragraphPosition - 1)).scrollIntoView();
  editor.view.dispatch(tr);
  return true;
};

export const deleteCodeBlockAt = (editor: Editor, position: number): boolean => {
  if (!editor.isEditable) return false;
  if (!Number.isInteger(position) || position < 0 || position >= editor.state.doc.content.size) {
    return false;
  }
  const node = editor.state.doc.nodeAt(position);
  if (!node || node.type.name !== "codeBlock" || node.attrs.language === FRONT_MATTER_LANGUAGE) {
    return false;
  }

  const $position = editor.state.doc.resolve(position);
  const parent = $position.parent;
  const index = $position.index();
  const to = position + node.nodeSize;
  const { tr } = editor.state;

  if (parent.canReplace(index, index + 1, Fragment.empty)) {
    tr.delete(position, to);
  } else {
    const paragraph = editor.schema.nodes.paragraph;
    if (!paragraph || !parent.canReplaceWith(index, index + 1, paragraph)) return false;
    tr.replaceWith(position, to, paragraph.create());
  }

  tr.scrollIntoView();
  editor.view.dispatch(tr);
  return true;
};

export const EdgeEverCodeBlock = CodeBlockLowlight.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      [CODE_BLOCK_TITLE_ATTRIBUTE]: edgeEverCodeBlockTitleAttribute,
    };
  },

  parseMarkdown: parseEdgeEverCodeBlockMarkdown,
  renderMarkdown: renderEdgeEverCodeBlockMarkdown,

  addKeyboardShortcuts() {
    const parentShortcuts = this.parent?.() ?? {};
    return {
      ...parentShortcuts,
      Enter: (props) => {
        if (parentShortcuts.Enter?.(props)) {
          return true;
        }
        return insertCodeBlockIndentedNewline(props.editor);
      },
      Backspace: (props) => {
        if (deleteBlankLineBetweenCodeBlocks(props.editor)) {
          return true;
        }
        return parentShortcuts.Backspace?.(props) ?? false;
      },
      "Mod-Alt-c": () => this.editor.commands.toggleCodeBlock({
        language: getPreferredCodeBlockLanguage(),
      }),
      "Mod-a": () => selectCurrentCodeBlockContent(this.editor),
    };
  },

  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        props: {
          handleDOMEvents: {
            beforecopy: (view, event) => {
              // Chromium can disable native Copy when there is no selection.
              if (!getCopyableCodeLine(view)) return false;
              event.preventDefault();
              return true;
            },
            copy: (view, event) => {
              const line = getCopyableCodeLine(view);
              if (!line || !event.clipboardData) return false;

              event.clipboardData.setData("text/plain", line);
              event.preventDefault();
              return true;
            },
          },
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer((props) => createElement(
      props.node.attrs.language === FRONT_MATTER_LANGUAGE ? NoteProperties : MermaidCodeBlock, props,
    ));
  },
});

export const CODE_BLOCK_LANGUAGES = [
  { value: "plaintext", label: "Plain text" },
  { value: "applescript", label: "AppleScript" },
  { value: "arduino", label: "Arduino" },
  { value: "armasm", label: "ARM Assembly" },
  { value: "awk", label: "AWK" },
  { value: "bash", label: "Bash" },
  { value: "c", label: "C" },
  { value: "clojure", label: "Clojure" },
  { value: "cmake", label: "CMake" },
  { value: "coffeescript", label: "CoffeeScript" },
  { value: "cpp", label: "C++" },
  { value: "crystal", label: "Crystal" },
  { value: "csharp", label: "C#" },
  { value: "css", label: "CSS" },
  { value: "dart", label: "Dart" },
  { value: "diff", label: "Diff" },
  { value: "django", label: "Django / Jinja" },
  { value: "dockerfile", label: "Dockerfile" },
  { value: "dos", label: "Batch" },
  { value: "elixir", label: "Elixir" },
  { value: "elm", label: "Elm" },
  { value: "erlang", label: "Erlang" },
  { value: "fortran", label: "Fortran" },
  { value: "fsharp", label: "F#" },
  { value: "glsl", label: "GLSL" },
  { value: "go", label: "Go" },
  { value: "gradle", label: "Gradle" },
  { value: "graphql", label: "GraphQL" },
  { value: "groovy", label: "Groovy" },
  { value: "handlebars", label: "Handlebars" },
  { value: "haskell", label: "Haskell" },
  { value: "html", label: "HTML" },
  { value: "http", label: "HTTP" },
  { value: "ini", label: "INI / TOML" },
  { value: "java", label: "Java" },
  { value: "javascript", label: "JavaScript" },
  { value: "json", label: "JSON" },
  { value: "julia", label: "Julia" },
  { value: "kotlin", label: "Kotlin" },
  { value: "latex", label: "LaTeX" },
  { value: "less", label: "Less" },
  { value: "lisp", label: "Lisp" },
  { value: "lua", label: "Lua" },
  { value: "makefile", label: "Makefile" },
  { value: "markdown", label: "Markdown" },
  { value: "matlab", label: "MATLAB" },
  { value: "mermaid", label: "Mermaid" },
  { value: "nginx", label: "Nginx" },
  { value: "nim", label: "Nim" },
  { value: "nix", label: "Nix" },
  { value: "objectivec", label: "Objective-C" },
  { value: "ocaml", label: "OCaml" },
  { value: "perl", label: "Perl" },
  { value: "php", label: "PHP" },
  { value: "php-template", label: "PHP Template" },
  { value: "powershell", label: "PowerShell" },
  { value: "prolog", label: "Prolog" },
  { value: "properties", label: "Properties" },
  { value: "protobuf", label: "Protocol Buffers" },
  { value: "python", label: "Python" },
  { value: "python-repl", label: "Python REPL" },
  { value: "r", label: "R" },
  { value: "ruby", label: "Ruby" },
  { value: "rust", label: "Rust" },
  { value: "scala", label: "Scala" },
  { value: "scheme", label: "Scheme" },
  { value: "scss", label: "SCSS" },
  { value: "sql", label: "SQL" },
  { value: "swift", label: "Swift" },
  { value: "tcl", label: "Tcl" },
  { value: "twig", label: "Twig" },
  { value: "typescript", label: "TypeScript" },
  { value: "vbnet", label: "VB.NET" },
  { value: "vbscript", label: "VBScript" },
  { value: "verilog", label: "Verilog" },
  { value: "vhdl", label: "VHDL" },
  { value: "vim", label: "Vim Script" },
  { value: "wasm", label: "WebAssembly" },
  { value: "xml", label: "XML" },
  { value: "x86asm", label: "x86 Assembly" },
  { value: "yaml", label: "YAML" },
] as const;

export { CODE_BLOCK_LANGUAGE_ALIASES };

const CODE_BLOCK_LANGUAGE_VALUES = new Set<string>(
  CODE_BLOCK_LANGUAGES.map((option) => option.value),
);

const resolveKnownCodeBlockLanguage = (language: unknown): string | null => {
  if (typeof language !== "string") return null;
  const normalized = language.trim().toLowerCase();
  if (!normalized) return null;
  const resolved = Object.hasOwn(CODE_BLOCK_LANGUAGE_ALIASES, normalized)
    ? CODE_BLOCK_LANGUAGE_ALIASES[normalized]
    : normalized;
  return CODE_BLOCK_LANGUAGE_VALUES.has(resolved) ? resolved : null;
};

export const getCodeBlockLanguageValue = (language: unknown): string =>
  resolveKnownCodeBlockLanguage(language) ?? "plaintext";

export const DEFAULT_CODE_BLOCK_LANGUAGE = "plaintext";

export const getPreferredCodeBlockLanguage = (): string =>
  getCodeBlockLanguageValue(getRememberedCodeBlockLanguage() ?? DEFAULT_CODE_BLOCK_LANGUAGE);

export const rememberCodeBlockLanguage = (language: unknown): void => {
  setRememberedCodeBlockLanguage(getCodeBlockLanguageValue(language));
};

export const getCodeBlockLanguageLabel = (language: unknown, plainTextLabel = "Plain text"): string => {
  const value = resolveKnownCodeBlockLanguage(language);
  if (value === null) {
    return typeof language === "string" ? language.trim() || plainTextLabel : plainTextLabel;
  }
  if (value === "plaintext") {
    return plainTextLabel;
  }
  return CODE_BLOCK_LANGUAGES.find((option) => option.value === value)?.label ?? value;
};

export type NotebookSiteCodeBlockKind = "frontMatter" | "mermaid" | "code";

export const getNotebookSiteCodeBlockKind = (language: unknown): NotebookSiteCodeBlockKind => {
  if (language === FRONT_MATTER_LANGUAGE) return "frontMatter";
  return getCodeBlockLanguageValue(language) === "mermaid" ? "mermaid" : "code";
};

export const shouldUpdateCodeBlockLanguage = (currentLanguage: unknown, nextLanguage: string): boolean => {
  const normalizedCurrent = getCodeBlockLanguageValue(currentLanguage);
  const normalizedNext = getCodeBlockLanguageValue(nextLanguage);
  if (normalizedNext !== normalizedCurrent) return true;
  if (normalizedNext !== "plaintext") return false;
  const rawCurrent = typeof currentLanguage === "string" ? currentLanguage.trim().toLowerCase() : "";
  return rawCurrent !== "" && rawCurrent !== "plaintext";
};

export type CodeBlockLanguageOption = (typeof CODE_BLOCK_LANGUAGES)[number];

type CodeBlockLanguageSearchEntry = {
  option: CodeBlockLanguageOption;
  index: number;
  label: string;
  value: string;
  aliases: string[];
};

const CODE_BLOCK_LANGUAGE_SEARCH_INDEX: readonly CodeBlockLanguageSearchEntry[] = CODE_BLOCK_LANGUAGES.map((option, index) => {
  const aliases: string[] = [];
  for (const [alias, target] of Object.entries(CODE_BLOCK_LANGUAGE_ALIASES)) {
    if (target === option.value) aliases.push(alias.toLowerCase());
  }
  return {
    option,
    index,
    label: option.label.toLowerCase(),
    value: option.value.toLowerCase(),
    aliases,
  };
});

const EMPTY_CODE_BLOCK_LANGUAGES: readonly CodeBlockLanguageOption[] = [];
const SEARCH_BOUNDARY_PATTERN = /[\s\-_/.]/;

const isSearchBoundary = (value: string, index: number): boolean =>
  index === 0 || SEARCH_BOUNDARY_PATTERN.test(value.charAt(index - 1));

/** Scores one query term against one pre-normalized field. Zero means no match. */
const scoreCodeBlockLanguageField = (field: string, term: string): number => {
  if (field === term) return 1_000;
  if (field.startsWith(term)) return 800 - Math.min(field.length - term.length, 100);
  const substringIndex = field.indexOf(term);
  if (substringIndex >= 0) {
    return (isSearchBoundary(field, substringIndex) ? 650 : 500) - Math.min(substringIndex, 100);
  }

  // Lightweight subsequence match: cheaper than command-score and enough for
  // compact labels such as "typescript" while still ranking prefix hits first.
  let cursor = 0;
  let firstIndex = -1;
  let previousIndex = -1;
  let gapPenalty = 0;
  let consecutive = 0;
  let longestConsecutive = 0;
  for (let index = 0; index < term.length; index += 1) {
    const matchIndex = field.indexOf(term.charAt(index), cursor);
    if (matchIndex < 0) return 0;
    if (firstIndex < 0) firstIndex = matchIndex;
    if (previousIndex >= 0) {
      const gap = matchIndex - previousIndex - 1;
      if (gap === 0) {
        consecutive += 1;
        longestConsecutive = Math.max(longestConsecutive, consecutive);
      } else {
        gapPenalty += gap;
        consecutive = 0;
      }
    }
    previousIndex = matchIndex;
    cursor = matchIndex + 1;
  }

  return 200
    + (isSearchBoundary(field, firstIndex) ? 60 : 0)
    + Math.min(longestConsecutive * 10, 60)
    - Math.min(gapPenalty, 80)
    - Math.min(firstIndex, 30);
};

const scoreCodeBlockLanguageEntry = (
  entry: CodeBlockLanguageSearchEntry,
  terms: readonly string[],
  plainTextLabel: string,
): number => {
  let total = 0;
  for (const term of terms) {
    let best = Math.max(
      scoreCodeBlockLanguageField(entry.label, term),
      scoreCodeBlockLanguageField(entry.value, term),
    );
    if (entry.option.value === "plaintext" && plainTextLabel) {
      best = Math.max(best, scoreCodeBlockLanguageField(plainTextLabel, term));
    }
    for (const alias of entry.aliases) {
      if (best >= 1_000) break;
      const aliasScore = scoreCodeBlockLanguageField(alias, term);
      if (aliasScore > best) best = aliasScore;
    }
    if (best === 0) return 0;
    total += best;
  }
  return total;
};

/**
 * Fuzzy-searches the small, fixed language catalog. The index is normalized
 * once at module load; results keep only the latest query (no unbounded cache),
 * and an empty query returns the original catalog without copying it.
 */
export const searchCodeBlockLanguages = (
  query: string,
  plainTextLabel = "Plain text",
): readonly CodeBlockLanguageOption[] => {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return CODE_BLOCK_LANGUAGES;

  const terms = normalizedQuery.split(/\s+/);
  const normalizedPlainTextLabel = plainTextLabel.trim().toLowerCase();
  const matches: Array<{ option: CodeBlockLanguageOption; index: number; score: number }> = [];
  for (const entry of CODE_BLOCK_LANGUAGE_SEARCH_INDEX) {
    const score = scoreCodeBlockLanguageEntry(entry, terms, normalizedPlainTextLabel);
    if (score > 0) matches.push({ option: entry.option, index: entry.index, score });
  }
  if (matches.length === 0) return EMPTY_CODE_BLOCK_LANGUAGES;
  matches.sort((left, right) => right.score - left.score || left.index - right.index);
  return matches.map((match) => match.option);
};

export type SyncCodeBlockLanguageScope = "all" | "plaintext";

export function syncNoteCodeBlockLanguages(
  editor: Editor,
  targetLanguage: unknown,
  scope: SyncCodeBlockLanguageScope = "all",
): number {
  const normalizedTarget = getCodeBlockLanguageValue(targetLanguage);
  const { tr } = editor.state;
  let updatedCount = 0;

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return;

    const currentLanguage = node.attrs.language;
    if (currentLanguage === FRONT_MATTER_LANGUAGE) return;
    if (scope === "plaintext" && getCodeBlockLanguageValue(currentLanguage) !== "plaintext") {
      return;
    }
    if (currentLanguage === normalizedTarget) return;

    tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      language: normalizedTarget,
    });
    updatedCount += 1;
  });

  if (updatedCount > 0) {
    editor.view.dispatch(tr);
  }

  return updatedCount;
}
