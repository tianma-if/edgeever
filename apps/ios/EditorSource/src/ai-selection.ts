import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { docToMarkdown, restoreNativeEditorContent, type TiptapDoc } from "@edgeever/shared";

const LITERAL_DOLLAR_PLACEHOLDER = "\uE000edgeever-dollar\uE001";
const AI_INLINE_SENTINEL = "edgeever-inline-sentinel";

const protectLiteralDollarPairs = (value: unknown): unknown => {
  if (!value || typeof value !== "object") return value;
  const node = value as { type?: unknown; text?: unknown; content?: unknown };
  if (node.type === "text" && typeof node.text === "string") {
    const dollarCount = Array.from(node.text).filter((character) => character === "$").length;
    return dollarCount >= 2
      ? { ...node, text: node.text.replaceAll("$", LITERAL_DOLLAR_PLACEHOLDER) }
      : value;
  }
  return Array.isArray(node.content)
    ? { ...node, content: node.content.map(protectLiteralDollarPairs) }
    : value;
};

export const serializeEditorMarkdown = (ed: Editor) => {
  return docToMarkdown(restoreNativeEditorContent(ed.getJSON() as TiptapDoc));
};

const serializeSelectionMarkdown = (ed: Editor, from: number, to: number) => {
  const manager = (ed.storage as { markdown?: { manager?: { serialize?: (doc: unknown) => string } } })
    .markdown?.manager;
  const content = ed.state.doc.slice(from, to).content.toJSON();
  if (manager?.serialize) {
    return manager
      .serialize(protectLiteralDollarPairs({ type: "doc", content }))
      .replaceAll(LITERAL_DOLLAR_PLACEHOLDER, "\\$");
  }
  return ed.state.doc.textBetween(from, to, "\n\n");
};

export type AiSelectionContext = {
  from: number;
  to: number;
  isInline: boolean;
  markdown: string;
  text: string;
};

type ParsedMarkdownNode = {
  type?: string;
  text?: string;
  content?: ParsedMarkdownNode[];
  [key: string]: unknown;
};

const serializeInlineSelectionMarkdown = (ed: Editor, content: unknown[], fallback: string) => {
  const manager = (ed.storage as { markdown?: { manager?: { serialize?: (doc: unknown) => string } } })
    .markdown?.manager;
  if (!manager?.serialize) return fallback;
  return manager
    .serialize(protectLiteralDollarPairs({ type: "doc", content: [{ type: "paragraph", content }] }))
    .replaceAll(LITERAL_DOLLAR_PLACEHOLDER, "\\$");
};

export const getAiSelectionContext = (ed: Editor): AiSelectionContext | null => {
  const selection = ed.state.selection;
  if (selection.empty || selection.from >= selection.to) return null;

  const selectedTextblocks: Array<{
    node: ProseMirrorNode;
    contentFrom: number;
    contentTo: number;
    from: number;
    to: number;
  }> = [];
  ed.state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (!node.isTextblock) return true;
    const contentFrom = pos + 1;
    const contentTo = contentFrom + node.content.size;
    const from = Math.max(selection.from, contentFrom);
    const to = Math.min(selection.to, contentTo);
    if (to > from) selectedTextblocks.push({ node, contentFrom, contentTo, from, to });
    return false;
  });

  if (selectedTextblocks.length === 1) {
    const block = selectedTextblocks[0];
    const selectedBlock = block.node.cut(
      block.from - block.contentFrom,
      block.to - block.contentFrom,
    ).toJSON() as { content?: unknown[] };
    const text = ed.state.doc.textBetween(block.from, block.to, "\n");
    const markdown = serializeInlineSelectionMarkdown(ed, selectedBlock.content ?? [], text).trim();
    return markdown
      ? { from: block.from, to: block.to, isInline: true, markdown, text }
      : null;
  }

  const markdown = serializeSelectionMarkdown(ed, selection.from, selection.to).trim();
  return markdown
    ? {
        from: selection.from,
        to: selection.to,
        isInline: false,
        markdown,
        text: ed.state.doc.textBetween(selection.from, selection.to, "\n\n"),
      }
    : null;
};

export const parseAiSelectionReplacement = (ed: Editor, draft: string, isInline: boolean): unknown[] => {
  const manager = (ed.storage as { markdown?: { manager?: { parse?: (value: string) => { content?: unknown[] } } } })
    .markdown?.manager;
  const normalizedDraft = draft.trim();
  const blockContent = manager?.parse?.(normalizedDraft).content ?? [{ type: "text", text: normalizedDraft }];
  if (!isInline) return blockContent;

  const inlineDraft = normalizedDraft.replace(/\s*\n+\s*/g, " ");
  const inlineContent = manager?.parse?.(`${AI_INLINE_SENTINEL}${inlineDraft}`).content;
  const paragraph = inlineContent?.length === 1 ? inlineContent[0] as ParsedMarkdownNode : null;
  const paragraphContent = paragraph?.type === "paragraph" ? paragraph.content ?? [] : [];
  const firstNode = paragraphContent[0];
  if (firstNode?.type !== "text" || typeof firstNode.text !== "string" || !firstNode.text.startsWith(AI_INLINE_SENTINEL)) {
    return [{ type: "text", text: inlineDraft }];
  }

  const firstText = firstNode.text.slice(AI_INLINE_SENTINEL.length);
  return [
    ...(firstText ? [{ ...firstNode, text: firstText }] : []),
    ...paragraphContent.slice(1),
  ];
};

export type EditorSearchMatch = { from: number; to: number };

export function getEditorSearchMatches(ed: Editor, query: string): EditorSearchMatch[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length === 0) return [];

  const characters: Array<{ char: string; pos: number }> = [];
  let previousTextEnd: number | null = null;
  ed.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    if (previousTextEnd !== null && pos > previousTextEnd) {
      characters.push({ char: "\u0000", pos: -1 });
    }
    for (let index = 0; index < node.text.length; index += 1) {
      characters.push({ char: node.text[index] ?? "", pos: pos + index });
    }
    previousTextEnd = pos + node.text.length;
  });

  const haystack = characters.map((item) => item.char).join("").toLocaleLowerCase();
  const matches: EditorSearchMatch[] = [];
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    const start = characters[index];
    const end = characters[index + needle.length - 1];
    if (start && end && start.pos >= 0 && end.pos >= 0) {
      matches.push({ from: start.pos, to: end.pos + 1 });
    }
    index = haystack.indexOf(needle, index + needle.length);
  }
  return matches;
}
