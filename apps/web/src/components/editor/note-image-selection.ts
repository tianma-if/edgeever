import { docToMarkdown, markdownToDoc, type TiptapDoc } from "@edgeever/shared";
import type { Fragment } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import type { Editor } from "@tiptap/react";
import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";
import type { MobilePlainTextElement } from "./editor-pane-helpers";

export type NoteImageSelection = Fragment | string;

const bodySelection = (root: HTMLElement | null) => {
  const selection = root?.ownerDocument.getSelection();
  if (!root || !selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0);
  return root.contains(range.commonAncestorContainer) ? selection : null;
};

export const captureMarkdownImageSelection = (source: MarkdownSourceEditorRef | null) => {
  if (!source) return null;
  const selection = bodySelection(source.getScrollContainer());
  if (!selection) return null;
  const { from, to } = source.getSelection();
  return from === to ? selection.toString() : source.sliceText(from, to);
};

export const captureRichImageSelection = ({ view, state }: Editor) => {
  const { selection, doc } = state;
  if (view.hasFocus() && (selection instanceof NodeSelection || selection instanceof CellSelection)) {
    return selection.content().content;
  }

  // Read-only selection belongs to the browser. The editor can still hold an older range.
  const range = bodySelection(view.dom)?.getRangeAt(0);
  if (!range) return null;
  const from = view.posAtDOM(range.startContainer, range.startOffset);
  const to = view.posAtDOM(range.endContainer, range.endOffset);
  if (from >= to) return null;
  return selection.from === from && selection.to === to
    ? selection.content().content
    : doc.slice(from, to, true).content;
};

export const captureMobilePlainTextSelection = (element: MobilePlainTextElement | null): string | null => {
  if (!element) return null;
  if (element instanceof HTMLTextAreaElement) {
    const start = element.selectionStart ?? 0;
    const end = element.selectionEnd ?? 0;
    return end > start ? element.value.slice(start, end) : null;
  }
  const selection = bodySelection(element);
  return selection ? selection.toString() : null;
};

export const imageSelectionDocument = (selection: NoteImageSelection): TiptapDoc | null => {
  if (typeof selection === "string") return selection.trim() ? markdownToDoc(selection) : null;
  const text = selection.textBetween(0, selection.size, "", node => node.type.name === "hardBreak" ? "" : "\uFFFC");
  if (!text.trim()) return null;
  const content = selection.toJSON();
  // Partial CellSelections contain clipped rows without their table.
  if (selection.firstChild?.type.spec.tableRole === "row") {
    return { type: "doc", content: [{ type: "table", content }] };
  }
  if (selection.firstChild?.isInline) {
    return { type: "doc", content: [{ type: "paragraph", content }] };
  }
  return { type: "doc", content };
};

export const selectionToMarkdown = (selection: NoteImageSelection | null): string | null => {
  if (!selection) return null;
  if (typeof selection === "string") return selection.trim() ? selection : null;
  const doc = imageSelectionDocument(selection);
  if (!doc) return null;
  const markdown = docToMarkdown(doc);
  return markdown.trim() ? markdown : null;
};
