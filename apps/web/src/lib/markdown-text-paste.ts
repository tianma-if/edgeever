import {
  BOOKMARK_CARD_NODE_TYPE,
  VIDEO_EMBED_NODE_TYPE,
  docToMarkdown,
  extractClipboardTable,
  normalizeVideoEmbedAttributes,
  parseExternalBookmarkUrl,
  parseExternalVideoUrl,
  promoteFirstRowTableHeader,
} from "@edgeever/shared";
import { Node as ProseMirrorNode, Slice } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { editorMarkdownToDoc } from "./numeric-inline-math";

const HEADING_LINE = /^#{1,6}\s+\S/;
const BLOCK_MARKDOWN_LINES = [
  HEADING_LINE,
  /^\s*(?:```|~~~)/,
  /^\s*(?:[-*+]|\d{1,9}[.)])\s+\S/,
  /^\s*>/,
  /^\s*\|.*\|\s*$/,
  /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/,
];
// GFM table delimiter row, with or without outer pipes: `--- | :---:`.
const TABLE_DELIMITER_LINE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/;

/** A delimiter row directly under a header row that contains a pipe. */
const hasTableWithoutOuterPipes = (lines: string[]) =>
  lines.some((line, index) => index > 0 && TABLE_DELIMITER_LINE.test(line) && lines[index - 1]!.includes("|"));

/**
 * Plain text whose lines carry Markdown block structure. A single line keeps
 * the existing inline paste rules unless it is a heading.
 */
export const isBlockMarkdownText = (text: string) => {
  const allLines = text.replace(/\r\n?/g, "\n").split("\n");
  if (hasTableWithoutOuterPipes(allLines)) return true;
  const lines = allLines.filter((line) => line.trim());
  if (lines.length === 0) return false;
  if (lines.length === 1) return HEADING_LINE.test(lines[0]!);
  return lines.some((line) => BLOCK_MARKDOWN_LINES.some((pattern) => pattern.test(line)));
};

const VSCODE_TEXT_MODES = new Set(["markdown", "plaintext"]);

/**
 * VS Code puts styled HTML next to the source text; that HTML carries no Markdown
 * structure. Copies from other languages stay with the code block paste handler.
 */
const isPlainMarkdownSource = (data: DataTransfer) => {
  const vscode = data.getData("vscode-editor-data");
  if (vscode) {
    try {
      const mode = (JSON.parse(vscode) as { mode?: unknown }).mode;
      return typeof mode !== "string" || VSCODE_TEXT_MODES.has(mode);
    } catch {
      return false;
    }
  }
  return !data.getData("text/html");
};

const BLOCK_HTML_PATTERN = /<(?:table|ul|ol|pre|blockquote|h[1-6]|img|iframe|video)\b/i;

const isPlainCopiedVideoLinkHtml = (html: string, plainText: string) => {
  if (!html) return true;
  if (BLOCK_HTML_PATTERN.test(html)) return false;
  if (typeof DOMParser !== "undefined") {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const text = parsed.body.textContent?.trim() ?? "";
    if (text === plainText) return true;
    const anchors = parsed.body.querySelectorAll("a[href]");
    return anchors.length === 1 && anchors[0]?.getAttribute("href")?.trim() === plainText;
  }
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();
  return stripped === plainText;
};

/**
 * Converts a standalone pasted Bilibili / YouTube / direct video URL into an
 * embedded video block when pasted into an empty or fully selected paragraph.
 */
export const pasteExternalVideoEmbed = (
  view: { state: EditorState; dispatch: (transaction: Transaction) => void },
  data: DataTransfer | null,
) => {
  const input = (view as { input?: { shiftKey?: boolean; lastKeyCode?: number | null } }).input;
  if (input?.shiftKey && input.lastKeyCode !== 45) return false;
  if (!data || data.getData("vscode-editor-data")) return false;

  const { $from, $to } = view.state.selection;
  if ($from.parent.type.spec.code || !$from.sameParent($to)) return false;
  if ($from.parent.type.name !== "paragraph") return false;
  const coversEntireParagraph = $from.parent.content.size === 0
    || ($from.parentOffset === 0 && $to.parentOffset === $from.parent.content.size);
  if (!coversEntireParagraph) return false;

  const plainText = data.getData("text/plain").trim();
  if (!plainText || /[\r\n]/.test(plainText)) return false;
  const parsed = parseExternalVideoUrl(plainText);
  if (!parsed) return false;
  if (!isPlainCopiedVideoLinkHtml(data.getData("text/html"), plainText)) return false;

  const videoType = view.state.schema.nodes[VIDEO_EMBED_NODE_TYPE];
  if (!videoType) return false;
  const parentDepth = $from.depth - 1;
  if (parentDepth < 0) return false;
  const grandParent = $from.node(parentDepth);
  const index = $from.index(parentDepth);
  if (!grandParent.canReplaceWith(index, index + 1, videoType)) return false;

  const attrs = normalizeVideoEmbedAttributes({ url: parsed.sourceUrl });
  if (!attrs) return false;

  view.dispatch(view.state.tr
    .replaceWith($from.before(), $from.after(), videoType.create(attrs))
    .scrollIntoView()
    .setMeta("paste", true));
  return true;
};

/**
 * Detects a standalone pasted HTTP(S) URL eligible to convert to a bookmark card.
 */
export const extractStandaloneBookmarkPasteUrl = (
  view: { state: EditorState },
  data: DataTransfer | null,
): string | null => {
  const input = (view as { input?: { shiftKey?: boolean; lastKeyCode?: number | null } }).input;
  if (input?.shiftKey && input.lastKeyCode !== 45) return null;
  if (!data || data.getData("vscode-editor-data")) return null;

  const { $from, $to } = view.state.selection;
  if ($from.parent.type.spec.code || !$from.sameParent($to)) return null;
  if ($from.parent.type.name !== "paragraph") return null;
  const coversEntireParagraph = $from.parent.content.size === 0
    || ($from.parentOffset === 0 && $to.parentOffset === $from.parent.content.size);
  if (!coversEntireParagraph) return null;

  const plainText = data.getData("text/plain").trim();
  if (!plainText || /[\r\n]/.test(plainText)) return null;
  if (parseExternalVideoUrl(plainText)) return null;
  const parsed = parseExternalBookmarkUrl(plainText);
  if (!parsed) return null;
  if (!isPlainCopiedVideoLinkHtml(data.getData("text/html"), plainText)) return null;

  const bookmarkType = view.state.schema.nodes[BOOKMARK_CARD_NODE_TYPE];
  if (!bookmarkType) return null;
  const parentDepth = $from.depth - 1;
  if (parentDepth < 0) return null;
  const grandParent = $from.node(parentDepth);
  const index = $from.index(parentDepth);
  if (!grandParent.canReplaceWith(index, index + 1, bookmarkType)) return null;

  return parsed.url;
};

/**
 * Pastes Markdown copied from a plain-text source as rich content, matching what
 * pasting the same text in source mode and switching back produces.
 */
export const pasteBlockMarkdown = (
  view: { state: EditorState; dispatch: (transaction: Transaction) => void },
  data: DataTransfer | null,
) => {
  // Match ProseMirror's plain-text paste check: Shift+Insert (45) is a normal
  // paste, while Cmd/Ctrl+Shift+V keeps the literal text.
  const input = (view as { input?: { shiftKey?: boolean; lastKeyCode?: number | null } }).input;
  if (input?.shiftKey && input.lastKeyCode !== 45) return false;
  if (!data || !isPlainMarkdownSource(data)) return false;
  const { $from } = view.state.selection;
  if ($from.parent.type.spec.code) return false;
  const text = data.getData("text/plain");
  if (!isBlockMarkdownText(text)) return false;

  let doc: ProseMirrorNode;
  try {
    doc = ProseMirrorNode.fromJSON(view.state.schema, editorMarkdownToDoc(text));
  } catch {
    return false;
  }
  // Only leading or trailing paragraphs join the surrounding text; headings,
  // lists and other blocks keep their type.
  const isParagraph = (node: ProseMirrorNode | null) => node?.type.name === "paragraph";
  const slice = new Slice(doc.content, isParagraph(doc.firstChild) ? 1 : 0, isParagraph(doc.lastChild) ? 1 : 0);
  // No `uiEvent: "paste"`: Tiptap paste rules would parse the already parsed
  // text again and turn escaped `\*` or `` \` `` back into marks.
  view.dispatch(view.state.tr
    .replaceSelection(slice)
    .scrollIntoView()
    .setMeta("paste", true));
  return true;
};

const areAllImageFiles = (files: readonly Pick<File, "type">[]) =>
  files.every((file) => file.type.startsWith("image/"));

const readClipboardTable = (data: DataTransfer | null, files: readonly Pick<File, "type">[]) => {
  if (!data || data.getData("vscode-editor-data") || !areAllImageFiles(files)) return null;
  const html = data.getData("text/html");
  return html ? extractClipboardTable(html) : null;
};

/**
 * Excel and WPS place an image/png snapshot alongside text/html <table>.
 * Prefer the structured HTML table over uploading the screenshot image.
 */
export const shouldPreferClipboardTableOverFiles = (
  data: DataTransfer | null,
  files: readonly Pick<File, "type">[],
) => files.length > 0 && readClipboardTable(data, files) !== null;

export type MarkdownClipboardTablePaste =
  | { kind: "markdown"; markdown: string }
  | { kind: "plain-text" }
  | null;

/**
 * Convert standalone HTML tables (including Excel/WPS clipboards with image/png
 * snapshots) to GFM Markdown or HTML tables for Markdown source mode.
 */
export const resolveMarkdownClipboardTablePaste = (
  data: DataTransfer | null,
  files: readonly Pick<File, "type">[],
): MarkdownClipboardTablePaste => {
  const extracted = readClipboardTable(data, files);
  if (!extracted) return null;
  if (extracted.cellCount < 2) {
    return files.length > 0 && Boolean(data?.getData("text/plain"))
      ? { kind: "plain-text" }
      : null;
  }
  const normalized = promoteFirstRowTableHeader(extracted.table);
  const markdown = docToMarkdown({ type: "doc", content: [normalized] }).trim();
  return markdown ? { kind: "markdown", markdown } : null;
};
