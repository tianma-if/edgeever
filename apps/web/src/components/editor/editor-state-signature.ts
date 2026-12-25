import type { Editor } from "@tiptap/react";

// ProseMirror documents are immutable: a new transaction produces a new doc
// object, so object identity is a reliable "document changed" signal.
const docIds = new WeakMap<object, number>();
let nextDocId = 1;
const docId = (doc: object): number => {
  let id = docIds.get(doc);
  if (id === undefined) {
    id = nextDocId++;
    docIds.set(doc, id);
  }
  return id;
};

/**
 * Cheap signature of the editor state the `editorStateVersion` consumers
 * actually read: the selection range and the document identity. A
 * `selectionUpdate` and a `transaction` for the same change both fire, and
 * meta-only transactions (e.g. note-card decoration refreshes) fire
 * `transaction` without changing either — bumping the version for those
 * re-renders the whole pane for nothing. Comparing this signature lets the
 * caller skip the bump when nothing the consumers read has changed.
 */
export const getEditorStateSignature = (editor: Editor): string => {
  const { selection, doc } = editor.state;
  return `${selection.from}:${selection.to}:${docId(doc)}`;
};

export const editorStateSignatureChanged = (
  previous: string | null,
  next: string,
): boolean => previous !== next;
