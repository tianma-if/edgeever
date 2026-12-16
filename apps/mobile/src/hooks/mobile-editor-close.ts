export type EditorCloseGate = {
  closeInFlight: boolean;
  saving: boolean;
  uploading: boolean;
};

export type EditorCloseAction = "block" | "defer" | "run";

/** Decide whether a back/done tap can close now, wait for an in-flight save, or must stay. */
export const resolveEditorCloseAction = ({
  closeInFlight,
  saving,
  uploading,
}: EditorCloseGate): EditorCloseAction => {
  if (uploading) return "block";
  if (saving || closeInFlight) return "defer";
  return "run";
};

export type MobileEditorDocNodeLike = {
  type?: string;
  text?: string;
  content?: readonly unknown[];
};

/**
 * Check whether a ProseMirror/Tiptap document contains no meaningful text or
 * structured/media blocks (such as images, attachments, lists, tables, or rules).
 */
export const isMobileEditorDocEmpty = (
  node: MobileEditorDocNodeLike | null | undefined,
): boolean => {
  if (!node) return true;
  if (node.type === "text") {
    return typeof node.text !== "string" || node.text.trim().length === 0;
  }
  if (node.type === "doc" || node.type === "paragraph") {
    if (!Array.isArray(node.content) || node.content.length === 0) return true;
    return node.content.every((child) =>
      isMobileEditorDocEmpty(
        child && typeof child === "object" ? (child as MobileEditorDocNodeLike) : null,
      ),
    );
  }
  return false;
};

export type BlankMobileNewMemoInput = {
  title: string;
  defaultTitle: string;
  contentMarkdown: string;
  contentJson?: MobileEditorDocNodeLike | null;
  tags: readonly string[];
  hasMaterializedMemo: boolean;
  importingSharedImages: boolean;
};

/**
 * Return true when exiting a newly opened mobile note should discard it rather
 * than creating a blank memo in SQLite and the sync queue.
 */
export const shouldDiscardBlankMobileNewMemo = ({
  title,
  defaultTitle,
  contentMarkdown,
  contentJson,
  tags,
  hasMaterializedMemo,
  importingSharedImages,
}: BlankMobileNewMemoInput): boolean => {
  if (hasMaterializedMemo || importingSharedImages) return false;
  const trimmedTitle = title.trim();
  if (trimmedTitle.length > 0 && trimmedTitle !== defaultTitle) return false;
  if (tags.length > 0) return false;
  if (contentMarkdown.trim().length > 0) return false;
  return isMobileEditorDocEmpty(contentJson);
};

/**
 * Return true when a newly opened mobile note has meaningful user content
 * (title, tags, text, or media/structured blocks) worth persisting locally.
 */
export const hasPersistableMobileNewMemoContent = ({
  title,
  defaultTitle,
  contentMarkdown,
  contentJson,
  tags,
}: Omit<BlankMobileNewMemoInput, "hasMaterializedMemo" | "importingSharedImages">): boolean =>
  !shouldDiscardBlankMobileNewMemo({
    title,
    defaultTitle,
    contentMarkdown,
    contentJson,
    tags,
    hasMaterializedMemo: false,
    importingSharedImages: false,
  });
