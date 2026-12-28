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

const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return Object.keys(record).sort().map((key) => [key, stableValue(record[key])]);
  }
  return value;
};

type SignatureMark = { type: { name: string }; attrs?: Record<string, unknown> };

const markKey = (mark: SignatureMark): string =>
  `${mark.type.name}:${JSON.stringify(stableValue(mark.attrs ?? {}))}`;

const marksKey = (marks: readonly SignatureMark[] | null | undefined): string =>
  marks == null ? "null" : `[${marks.map(markKey).join(",")}]`;

/**
 * Cheap signature of the editor state the `editorStateVersion` consumers
 * actually read: the selection range and type, stored mark state (toggling
 * Bold/Italic/Code at a collapsed caret only changes `storedMarks`), and the
 * document identity. A `selectionUpdate` and a `transaction` for the same
 * change both fire, and meta-only transactions (e.g. note-card decoration
 * refreshes) fire `transaction` without changing any of these — bumping the
 * version for those re-renders the whole pane for nothing. Comparing this
 * signature lets the caller skip the bump when nothing the consumers read has
 * changed.
 */
export const getEditorStateSignature = (editor: Editor): string => {
  const { selection, doc, storedMarks } = editor.state;
  const selectionType = selection.constructor?.name ?? "";
  return `${selection.from}:${selection.to}:${selectionType}:${marksKey(storedMarks)}:${docId(doc)}`;
};

export const editorStateSignatureChanged = (
  previous: string | null,
  next: string,
): boolean => previous !== next;
