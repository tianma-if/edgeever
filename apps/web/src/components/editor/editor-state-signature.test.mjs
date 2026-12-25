import { describe, expect, test } from "bun:test";
import {
  editorStateSignatureChanged,
  getEditorStateSignature,
} from "./editor-state-signature.ts";

const fakeEditor = (from, to, doc) => ({
  state: { selection: { from, to }, doc },
});

describe("editor state signature", () => {
  test("identical selection and document do not bump the version", () => {
    const doc = { id: "doc-1" };
    const previous = getEditorStateSignature(fakeEditor(3, 3, doc));
    const next = getEditorStateSignature(fakeEditor(3, 3, doc));
    expect(editorStateSignatureChanged(previous, next)).toBe(false);
  });

  test("a selection move bumps the version even when the document is unchanged", () => {
    const doc = { id: "doc-1" };
    const previous = getEditorStateSignature(fakeEditor(3, 3, doc));
    const next = getEditorStateSignature(fakeEditor(5, 5, doc));
    expect(editorStateSignatureChanged(previous, next)).toBe(true);
  });

  test("a document change bumps the version even when the selection is unchanged", () => {
    const previous = getEditorStateSignature(fakeEditor(3, 3, { id: "doc-1" }));
    const next = getEditorStateSignature(fakeEditor(3, 3, { id: "doc-2" }));
    expect(editorStateSignatureChanged(previous, next)).toBe(true);
  });

  test("a selection range change bumps the version", () => {
    const doc = { id: "doc-1" };
    const previous = getEditorStateSignature(fakeEditor(3, 3, doc));
    const next = getEditorStateSignature(fakeEditor(3, 9, doc));
    expect(editorStateSignatureChanged(previous, next)).toBe(true);
  });

  test("the first observation always bumps so consumers render once on mount", () => {
    const next = getEditorStateSignature(fakeEditor(0, 0, { id: "doc-1" }));
    expect(editorStateSignatureChanged(null, next)).toBe(true);
  });
});
