import type { Editor } from "@tiptap/core";
import type {} from "@tiptap/extension-details";
import type {} from "@tiptap/extension-table";
import { EditorState, Selection, TextSelection } from "@tiptap/pm/state";
import type { ImageWidthPresetId } from "./image-display";
import { MOBILE_EDITOR_COPY_CORE } from "./mobile-editor-copy-core";
import { MOBILE_EDITOR_COPY_EUROPEAN } from "./mobile-editor-copy-european";

export type MobileEditorLocale = "zh-CN" | "zh-TW" | "en-US" | "ja" | "pl" | "ru" | "es" | "de" | "fr";

export type MobileEditorToolbarActionId =
  | "undo"
  | "redo"
  | "image"
  | "bold"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "increaseListIndent"
  | "decreaseListIndent"
  | "blockquote"
  | "codeBlock"
  | "table"
  | "details"
  | "horizontalRule";

export type MobileSlashCommandId =
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "table"
  | "codeBlock"
  | "blockquote"
  | "details"
  | "horizontalRule"
  | "image";

export const MOBILE_EDITOR_ACTIVE_FLAGS = {
  bold: 1,
  taskList: 2,
  bulletList: 8,
  blockquote: 16,
  heading1: 32,
  heading2: 64,
  heading3: 128,
  orderedList: 256,
  codeBlock: 512,
  table: 1024,
  details: 2048,
} as const;

export const MOBILE_EDITOR_TOOLBAR_ACTIONS = [
  { id: "undo", activeFlag: 0 },
  { id: "redo", activeFlag: 0 },
  { id: "image", activeFlag: 0 },
  { id: "bold", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.bold },
  { id: "heading1", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.heading1 },
  { id: "heading2", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.heading2 },
  { id: "heading3", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.heading3 },
  { id: "bulletList", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.bulletList },
  { id: "orderedList", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.orderedList },
  { id: "taskList", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.taskList },
  { id: "increaseListIndent", activeFlag: 0 },
  { id: "decreaseListIndent", activeFlag: 0 },
  { id: "blockquote", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.blockquote },
  { id: "codeBlock", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.codeBlock },
  { id: "table", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.table },
  { id: "details", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.details },
  { id: "horizontalRule", activeFlag: 0 },
] as const satisfies ReadonlyArray<{
  id: MobileEditorToolbarActionId;
  activeFlag: number;
}>;

export const MOBILE_SLASH_COMMANDS: ReadonlyArray<{
  id: MobileSlashCommandId;
  badge: string;
  aliases: readonly string[];
}> = [
  { id: "heading1", badge: "H1", aliases: ["h1", "heading1", "title", "bt1"] },
  { id: "heading2", badge: "H2", aliases: ["h2", "heading2", "bt2"] },
  { id: "heading3", badge: "H3", aliases: ["h3", "heading3", "bt3"] },
  { id: "bulletList", badge: "•", aliases: ["ul", "bullet", "list", "wxlb"] },
  { id: "orderedList", badge: "1.", aliases: ["ol", "ordered", "number", "yxlb"] },
  { id: "taskList", badge: "☑", aliases: ["todo", "task", "check", "rw", "db"] },
  { id: "table", badge: "⊞", aliases: ["table", "grid", "bg"] },
  { id: "codeBlock", badge: "</>", aliases: ["code", "codeblock", "pre", "dm"] },
  { id: "blockquote", badge: "❝", aliases: ["quote", "blockquote", "yy"] },
  { id: "details", badge: "▸", aliases: ["details", "toggle", "collapse", "zd"] },
  { id: "horizontalRule", badge: "—", aliases: ["hr", "divider", "line", "fgx"] },
  { id: "image", badge: "IMG", aliases: ["image", "img", "photo", "tp"] },
];

const MOBILE_EDITOR_COPY = {
  ...MOBILE_EDITOR_COPY_CORE,
  ...MOBILE_EDITOR_COPY_EUROPEAN,
} as const;

export const getMobileEditorCopy = (locale: MobileEditorLocale) => MOBILE_EDITOR_COPY[locale];

export const getMobileEditorPlaceholder = (locale: MobileEditorLocale): string =>
  MOBILE_EDITOR_COPY[locale].placeholder;

export const getMobileEditorToolbarLabel = (locale: MobileEditorLocale): string =>
  MOBILE_EDITOR_COPY[locale].toolbar;

export const getMobileEditorToolbarActionLabel = (
  action: MobileEditorToolbarActionId,
  locale: MobileEditorLocale
): string => MOBILE_EDITOR_COPY[locale].actions[action];

export const getMobileEditorImageScaleLabel = (locale: MobileEditorLocale): string =>
  MOBILE_EDITOR_COPY[locale].imageScale;

export const getMobileEditorImageWidthPresetLabel = (
  preset: ImageWidthPresetId,
  locale: MobileEditorLocale
): string => MOBILE_EDITOR_COPY[locale].imageSizes[preset];

export type MobileSlashTrigger = {
  from: number;
  to: number;
  query: string;
};

export const getMobileSlashTrigger = (state: EditorState): MobileSlashTrigger | null => {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || !selection.empty) {
    return null;
  }
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") {
    return null;
  }
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\ufffc");
  const match = /(?:^|[\s\u00a0])\/([^\s/]*)$/.exec(textBefore);
  if (!match) {
    return null;
  }
  const query = match[1] ?? "";
  return {
    from: $from.pos - (query.length + 1),
    to: $from.pos,
    query,
  };
};

export const getMobileSlashCommandItems = (locale: MobileEditorLocale) =>
  MOBILE_SLASH_COMMANDS.map((item) => ({
    ...item,
    label: getMobileEditorToolbarActionLabel(item.id, locale),
  }));

export const filterMobileSlashCommands = (query: string, locale: MobileEditorLocale) => {
  const normalized = query.trim().toLowerCase();
  const items = getMobileSlashCommandItems(locale);
  if (!normalized) {
    return items;
  }
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(normalized) ||
      item.id.toLowerCase().includes(normalized) ||
      item.aliases.some((alias) => alias.includes(normalized)),
  );
};

export const getMobileEditorToolbarActiveState = (editor: Editor | null | undefined): number => {
  if (!editor) return 0;
  return (
    (editor.isActive("bold") ? MOBILE_EDITOR_ACTIVE_FLAGS.bold : 0) |
    (editor.isActive("bulletList") ? MOBILE_EDITOR_ACTIVE_FLAGS.bulletList : 0) |
    (editor.isActive("taskList") ? MOBILE_EDITOR_ACTIVE_FLAGS.taskList : 0) |
    (editor.isActive("blockquote") ? MOBILE_EDITOR_ACTIVE_FLAGS.blockquote : 0) |
    (editor.isActive("heading", { level: 1 }) ? MOBILE_EDITOR_ACTIVE_FLAGS.heading1 : 0) |
    (editor.isActive("heading", { level: 2 }) ? MOBILE_EDITOR_ACTIVE_FLAGS.heading2 : 0) |
    (editor.isActive("heading", { level: 3 }) ? MOBILE_EDITOR_ACTIVE_FLAGS.heading3 : 0) |
    (editor.isActive("orderedList") ? MOBILE_EDITOR_ACTIVE_FLAGS.orderedList : 0) |
    (editor.isActive("codeBlock") ? MOBILE_EDITOR_ACTIVE_FLAGS.codeBlock : 0) |
    (editor.isActive("table") ? MOBILE_EDITOR_ACTIVE_FLAGS.table : 0) |
    (editor.isActive("details") ? MOBILE_EDITOR_ACTIVE_FLAGS.details : 0)
  );
};

export const executeMobileBlockAction = (
  editor: Editor | null | undefined,
  actionId: Exclude<MobileEditorToolbarActionId, "undo" | "redo" | "image">,
): boolean => {
  if (!editor) return false;
  const activeListItemType = editor.isActive("taskItem") ? "taskItem" : "listItem";
  switch (actionId) {
    case "bold":
      return editor.chain().focus().toggleBold().run();
    case "heading1":
      return editor.chain().focus().toggleHeading({ level: 1 }).run();
    case "heading2":
      return editor.chain().focus().toggleHeading({ level: 2 }).run();
    case "heading3":
      return editor.chain().focus().toggleHeading({ level: 3 }).run();
    case "bulletList":
      return editor.chain().focus().toggleBulletList().run();
    case "orderedList":
      return editor.chain().focus().toggleOrderedList().run();
    case "taskList":
      return editor.chain().focus().toggleTaskList().run();
    case "increaseListIndent":
      return editor.chain().focus().sinkListItem(activeListItemType).run();
    case "decreaseListIndent":
      return editor.chain().focus().liftListItem(activeListItemType).run();
    case "blockquote":
      return editor.chain().focus().toggleBlockquote().run();
    case "codeBlock":
      return editor.chain().focus().toggleCodeBlock().run();
    case "table":
      return editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    case "details":
      return editor.chain().focus().setDetails().run();
    case "horizontalRule":
      return editor.chain().focus().setHorizontalRule().run();
  }
};

/**
 * Opening a note, restoring a draft, or applying a template replaces the
 * document. That replacement must not become an undo step, or the first undo
 * would wipe the note back to the previous document.
 */
export const clearMobileEditorUndoHistory = (editor: Editor): void => {
  try {
    const state = editor.state;
    editor.view.updateState(EditorState.create({
      doc: state.doc,
      plugins: state.plugins,
      schema: state.schema,
      selection: state.selection,
    }));
    // updateState does not emit a transaction, so toolbar subscribers would
    // keep the pre-reset undo flag. A no-step transaction refreshes them
    // without recording a new history event or a save.
    editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false).setMeta("preventUpdate", true));
  } catch {
    try {
      const state = editor.state;
      editor.view.updateState(EditorState.create({
        doc: state.doc,
        plugins: state.plugins,
        schema: state.schema,
      }));
    } catch {
      // The view is not mounted yet. The next user edit still starts a new history.
    }
  }
};

export const getMobileEditorInputAttributes = (className: string): Record<string, string> => ({
  autocapitalize: "sentences",
  autocomplete: "on",
  autocorrect: "on",
  class: className,
  inputmode: "text",
  spellcheck: "true",
});

export type MobileViewerBodyFocusTarget = {
  pos: number;
  textOffset: number;
  viewportOffsetY?: number;
  scrollTop?: number;
};

export const VIEWER_INTERACTIVE_TARGET_SELECTOR = [
  "a",
  "button",
  "img",
  "input",
  "textarea",
  "select",
  "label",
  ".edgeever-image-node",
  ".edgeever-image-gallery",
  ".edgeever-video-preview-card",
  ".edgeever-mermaid",
  ".edgeever-x6-diagram",
  ".edgeever-x6-document",
  ".edgeever-ai-panel",
  ".edgeever-ai-selection-trigger",
  ".edgeever-ai-undo",
].join(", ");

export const VIEWER_TAP_MAX_MOVE_PX = 10;
export const VIEWER_TAP_MAX_DURATION_MS = 450;

export const isInteractiveViewerBodyTarget = (target: EventTarget | null): boolean => {
  if (!target || typeof (target as { closest?: unknown }).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest(VIEWER_INTERACTIVE_TARGET_SELECTOR));
};

export const isViewerTapWithinThreshold = ({
  startX,
  startY,
  endX,
  endY,
  durationMs,
}: {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  durationMs: number;
}): boolean =>
  Math.hypot(endX - startX, endY - startY) <= VIEWER_TAP_MAX_MOVE_PX
  && durationMs >= 0
  && durationMs <= VIEWER_TAP_MAX_DURATION_MS;

export const snapEditorTextPosition = (doc: Editor["state"]["doc"], rawPos: number): number => {
  const startPos = Selection.atStart(doc).from;
  const endPos = Selection.atEnd(doc).to;
  const minPos = Math.min(startPos, endPos);
  const maxPos = Math.max(startPos, endPos);
  const finitePos = Number.isFinite(rawPos) ? rawPos : maxPos;
  const clamped = Math.min(Math.max(Math.round(finitePos), 0), doc.content.size);
  try {
    const near = Selection.near(doc.resolve(clamped));
    if (near instanceof TextSelection) {
      return Math.min(Math.max(near.from, minPos), maxPos);
    }
  } catch {
    // Fall back to bounded cursor range below when resolving near boundaries.
  }
  return Math.min(Math.max(clamped, minPos), maxPos);
};

export const findEditorPosForTextOffset = (
  doc: Editor["state"]["doc"],
  targetTextOffset: number,
): number => {
  const endPos = Selection.atEnd(doc).to;
  const normalizedTarget = Math.max(0, Math.round(targetTextOffset));
  if (normalizedTarget === 0) {
    return Selection.atStart(doc).from;
  }

  let consumed = 0;
  let blockIndex = 0;
  let resolvedPos: number | null = null;

  doc.descendants((node, pos) => {
    if (resolvedPos !== null) {
      return false;
    }
    if (node.isTextblock) {
      if (blockIndex > 0) {
        if (consumed >= normalizedTarget) {
          resolvedPos = snapEditorTextPosition(doc, pos + 1);
          return false;
        }
        consumed += 1;
      }
      blockIndex += 1;
      return true;
    }
    if (node.isText && node.text) {
      const nextConsumed = consumed + node.text.length;
      if (normalizedTarget <= nextConsumed) {
        resolvedPos = snapEditorTextPosition(doc, pos + (normalizedTarget - consumed));
        return false;
      }
      consumed = nextConsumed;
      return false;
    }
    return true;
  });

  return resolvedPos ?? endPos;
};

export const resolveViewerBodyCursorTarget = (
  editor: Editor,
  coords: {
    clientX: number;
    clientY: number;
    scrollContainer?: HTMLElement | null;
  },
): MobileViewerBodyFocusTarget => {
  const doc = editor.state.doc;
  const startPos = Selection.atStart(doc).from;
  const endPos = Selection.atEnd(doc).to;
  let rawPos: number | null = null;
  try {
    const hit = editor.view.posAtCoords({ left: coords.clientX, top: coords.clientY });
    if (hit && typeof hit.pos === "number") {
      rawPos = hit.pos;
    }
  } catch {
    // Fall through to viewport vertical boundary fallback.
  }
  if (rawPos === null) {
    try {
      const rect = editor.view.dom.getBoundingClientRect();
      rawPos = coords.clientY <= rect.top + 16 ? startPos : endPos;
    } catch {
      rawPos = endPos;
    }
  }
  const pos = snapEditorTextPosition(doc, rawPos);
  const textOffset = doc.textBetween(0, pos, "\n", "\n").length;
  let viewportOffsetY: number | undefined;
  let scrollTop: number | undefined;
  if (coords.scrollContainer) {
    const rect = coords.scrollContainer.getBoundingClientRect();
    viewportOffsetY = Math.max(0, Math.round(coords.clientY - rect.top));
    scrollTop = Math.max(0, Math.round(coords.scrollContainer.scrollTop));
  }
  return {
    pos,
    textOffset,
    ...(viewportOffsetY !== undefined ? { viewportOffsetY } : {}),
    ...(scrollTop !== undefined ? { scrollTop } : {}),
  };
};

export const resolveEditorFocusPosition = (
  editor: Editor,
  target: MobileViewerBodyFocusTarget,
): number => {
  const doc = editor.state.doc;
  const snapped = snapEditorTextPosition(doc, target.pos);
  if (typeof target.textOffset === "number" && Number.isFinite(target.textOffset)) {
    const currentOffset = doc.textBetween(0, snapped, "\n", "\n").length;
    if (Math.abs(currentOffset - target.textOffset) > 4) {
      return findEditorPosForTextOffset(doc, target.textOffset);
    }
  }
  return snapped;
};
