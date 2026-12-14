import type { Editor } from "@tiptap/react";
import { getActiveBlockValue } from "@/lib/app-helpers";
import { getCodeBlockLanguageValue } from "@/lib/code-block";
import { isAttachmentLinkHref } from "@/lib/editor-external-link";

export type EditorToolbarSelectionState = {
  ready: boolean;
  blockValue: string;
  codeBlockActive: boolean;
  codeBlockLanguage: string;
  externalLinkActive: boolean;
  mathActive: boolean;
  boldActive: boolean;
  italicActive: boolean;
  strikeActive: boolean;
  codeActive: boolean;
  bulletListActive: boolean;
  taskListActive: boolean;
  taskItemActive: boolean;
  orderedListActive: boolean;
  blockquoteActive: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canBold: boolean;
  canItalic: boolean;
  canStrike: boolean;
  canCode: boolean;
  canTaskList: boolean;
};

export const EMPTY_EDITOR_TOOLBAR_STATE: EditorToolbarSelectionState = {
  ready: false,
  blockValue: "paragraph",
  codeBlockActive: false,
  codeBlockLanguage: "plaintext",
  externalLinkActive: false,
  mathActive: false,
  boldActive: false,
  italicActive: false,
  strikeActive: false,
  codeActive: false,
  bulletListActive: false,
  taskListActive: false,
  taskItemActive: false,
  orderedListActive: false,
  blockquoteActive: false,
  canUndo: false,
  canRedo: false,
  canBold: false,
  canItalic: false,
  canStrike: false,
  canCode: false,
  canTaskList: false,
};

export const isToolbarEditorReady = (editor: Editor | null | undefined): editor is Editor =>
  Boolean(editor && !editor.isDestroyed && (editor as { extensionManager?: unknown }).extensionManager);

const safeIsActive = (editor: Editor, name: string): boolean => {
  try {
    return editor.isActive(name);
  } catch {
    return false;
  }
};

const safeCanRun = (editor: Editor, check: (current: Editor) => boolean): boolean => {
  try {
    return check(editor);
  } catch {
    return false;
  }
};

const safeIsExternalLinkActive = (editor: Editor): boolean => {
  try {
    if (!editor.isActive("link")) return false;
    const href = String(editor.getAttributes("link").href ?? "");
    return Boolean(href) && !isAttachmentLinkHref(href);
  } catch {
    return false;
  }
};

export const selectEditorToolbarState = (
  editor: Editor | null | undefined,
  readOnly: boolean,
  markdownMode = false,
): EditorToolbarSelectionState => {
  if (!isToolbarEditorReady(editor)) {
    return EMPTY_EDITOR_TOOLBAR_STATE;
  }

  if (markdownMode) {
    return {
      ...EMPTY_EDITOR_TOOLBAR_STATE,
      ready: true,
    };
  }

  const codeBlockActive = safeIsActive(editor, "codeBlock");
  let codeBlockLanguage = "plaintext";
  if (codeBlockActive) {
    try {
      codeBlockLanguage = getCodeBlockLanguageValue(editor.getAttributes("codeBlock").language);
    } catch {
      codeBlockLanguage = "plaintext";
    }
  }

  const interactive = !readOnly;

  return {
    ready: true,
    blockValue: getActiveBlockValue(editor),
    codeBlockActive,
    codeBlockLanguage,
    externalLinkActive: safeIsExternalLinkActive(editor),
    mathActive: safeIsActive(editor, "inlineMath") || safeIsActive(editor, "blockMath"),
    boldActive: safeIsActive(editor, "bold"),
    italicActive: safeIsActive(editor, "italic"),
    strikeActive: safeIsActive(editor, "strike"),
    codeActive: safeIsActive(editor, "code"),
    bulletListActive: safeIsActive(editor, "bulletList"),
    taskListActive: safeIsActive(editor, "taskList"),
    taskItemActive: safeIsActive(editor, "taskItem"),
    orderedListActive: safeIsActive(editor, "orderedList"),
    blockquoteActive: safeIsActive(editor, "blockquote"),
    canUndo: interactive && safeCanRun(editor, (current) => current.can().chain().focus().undo().run()),
    canRedo: interactive && safeCanRun(editor, (current) => current.can().chain().focus().redo().run()),
    canBold: interactive && safeCanRun(editor, (current) => current.can().chain().focus().toggleBold().run()),
    canItalic: interactive && safeCanRun(editor, (current) => current.can().chain().focus().toggleItalic().run()),
    canStrike: interactive && safeCanRun(editor, (current) => current.can().chain().focus().toggleStrike().run()),
    canCode: interactive && safeCanRun(editor, (current) => current.can().chain().focus().toggleCode().run()),
    canTaskList: interactive && safeCanRun(editor, (current) => current.can().chain().focus().toggleTaskList().run()),
  };
};

export const areEditorToolbarStatesEqual = (
  left: EditorToolbarSelectionState | null | undefined,
  right: EditorToolbarSelectionState | null | undefined,
): boolean => {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.ready === right.ready
    && left.blockValue === right.blockValue
    && left.codeBlockActive === right.codeBlockActive
    && left.codeBlockLanguage === right.codeBlockLanguage
    && left.externalLinkActive === right.externalLinkActive
    && left.mathActive === right.mathActive
    && left.boldActive === right.boldActive
    && left.italicActive === right.italicActive
    && left.strikeActive === right.strikeActive
    && left.codeActive === right.codeActive
    && left.bulletListActive === right.bulletListActive
    && left.taskListActive === right.taskListActive
    && left.taskItemActive === right.taskItemActive
    && left.orderedListActive === right.orderedListActive
    && left.blockquoteActive === right.blockquoteActive
    && left.canUndo === right.canUndo
    && left.canRedo === right.canRedo
    && left.canBold === right.canBold
    && left.canItalic === right.canItalic
    && left.canStrike === right.canStrike
    && left.canCode === right.canCode
    && left.canTaskList === right.canTaskList
  );
};
