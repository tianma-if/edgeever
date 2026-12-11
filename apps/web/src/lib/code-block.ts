import { CODE_BLOCK_LANGUAGE_ALIASES, createCodeBlockLowlight } from "./code-block-highlighting";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import type { Editor } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { MermaidCodeBlock } from "@/components/MermaidCodeBlock";
import { NoteProperties } from "@/components/editor/NoteProperties";
import { FRONT_MATTER_LANGUAGE } from "@edgeever/shared";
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

export const EdgeEverCodeBlock = CodeBlockLowlight.extend({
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
  { value: "bash", label: "Bash" },
  { value: "c", label: "C" },
  { value: "csharp", label: "C#" },
  { value: "cpp", label: "C++" },
  { value: "css", label: "CSS" },
  { value: "go", label: "Go" },
  { value: "html", label: "HTML" },
  { value: "java", label: "Java" },
  { value: "javascript", label: "JavaScript" },
  { value: "json", label: "JSON" },
  { value: "kotlin", label: "Kotlin" },
  { value: "markdown", label: "Markdown" },
  { value: "mermaid", label: "Mermaid" },
  { value: "php", label: "PHP" },
  { value: "python", label: "Python" },
  { value: "ruby", label: "Ruby" },
  { value: "rust", label: "Rust" },
  { value: "sql", label: "SQL" },
  { value: "swift", label: "Swift" },
  { value: "typescript", label: "TypeScript" },
  { value: "yaml", label: "YAML" },
] as const;

export { CODE_BLOCK_LANGUAGE_ALIASES };

const CODE_BLOCK_LANGUAGE_VALUES = new Set<string>(
  CODE_BLOCK_LANGUAGES.map((option) => option.value),
);

export const getCodeBlockLanguageValue = (language: unknown): string => {
  if (typeof language !== "string") {
    return "plaintext";
  }

  const normalized = language.trim().toLowerCase();
  if (!normalized) {
    return "plaintext";
  }

  const resolved = Object.hasOwn(CODE_BLOCK_LANGUAGE_ALIASES, normalized)
    ? CODE_BLOCK_LANGUAGE_ALIASES[normalized]
    : normalized;
  return CODE_BLOCK_LANGUAGE_VALUES.has(resolved) ? resolved : "plaintext";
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
