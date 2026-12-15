import {
  FRONT_MATTER_LANGUAGE,
  hasDiagramDocumentMarker,
  hasInfographicDocumentMarker,
  hasTableDocumentMarker,
  markdownToDoc,
  parseDiagramDocument,
  parseInfographicDocument,
  parseTableDocument,
  resolveMemoContentDoc,
  rewriteMemoResourcesForShare,
  stripDiagramDocumentMarker,
  stripInfographicDocumentMarker,
  stripTableDocumentMarker,
  tableFallbackMarkdown,
  type DiagramDocument,
  type InfographicDocument,
  type PublicMemoShare,
  type TiptapDoc,
  type TiptapNode,
  type TiptapTextNode,
  type ShareBodyAccess,
} from "@edgeever/shared";
import { CODE_BLOCK_LANGUAGE_ALIASES } from "./code-block-highlighting";

export type PublicShareBody =
  | { type: "diagram"; diagram: DiagramDocument }
  | { type: "infographic"; infographic: InfographicDocument }
  | { type: "rich-text"; content: TiptapDoc };

const isTiptapDoc = (value: unknown): value is TiptapDoc => {
  if (!value || typeof value !== "object") return false;
  const doc = value as { type?: unknown; content?: unknown };
  return doc.type === "doc" && Array.isArray(doc.content);
};

/** Shared note rendering entry used by public shares and share-management previews. */
export const resolveReadOnlyNoteBody = (
  contentJson: unknown,
  contentMarkdown: string,
): PublicShareBody => {
  const diagram = parseDiagramDocument(contentMarkdown);
  if (diagram) return { type: "diagram", diagram };
  const infographic = parseInfographicDocument(contentMarkdown);
  if (infographic) return { type: "infographic", infographic };
  const table = parseTableDocument(contentMarkdown);
  if (table) {
    return { type: "rich-text", content: markdownToDoc(tableFallbackMarkdown(table)) };
  }
  const richText = hasInfographicDocumentMarker(contentMarkdown)
    ? markdownToDoc(stripInfographicDocumentMarker(contentMarkdown))
    : hasDiagramDocumentMarker(contentMarkdown) || hasTableDocumentMarker(contentMarkdown)
      ? markdownToDoc(hasTableDocumentMarker(contentMarkdown)
        ? stripTableDocumentMarker(contentMarkdown)
        : stripDiagramDocumentMarker(contentMarkdown))
      : resolveMemoContentDoc(isTiptapDoc(contentJson) ? contentJson : null, contentMarkdown);
  return { type: "rich-text", content: richText };
};

/** Visual diagram notes share through IR → X6. Ordinary notes, including embedded Mermaid fences, stay on TipTap. */
export const resolvePublicShareBody = (share: PublicMemoShare, token: string, access?: ShareBodyAccess): PublicShareBody => {
  const body = resolveReadOnlyNoteBody(share.contentJson, share.contentMarkdown);
  if (body.type !== "rich-text") return body;
  return {
    ...body,
    content: rewriteMemoResourcesForShare(body.content, token, share.memoShareTokens, access),
  };
};

const codeBlockText = (nodes: Array<TiptapNode | TiptapTextNode> | undefined): string => {
  if (!Array.isArray(nodes)) return "";
  let text = "";
  for (const child of nodes) {
    if ("text" in child && typeof child.text === "string") {
      text += child.text;
    } else if (child.type === "hardBreak") {
      text += "\n";
    } else if ("content" in child && Array.isArray(child.content)) {
      text += codeBlockText(child.content);
    }
  }
  return text;
};

const hasCollapsibleCodeBlockInNodes = (
  nodes: Array<TiptapNode | TiptapTextNode> | undefined,
  minLines: number,
): boolean => {
  if (!Array.isArray(nodes)) return false;
  for (const node of nodes) {
    if ("text" in node) continue;
    if (node.type === "codeBlock") {
      const rawLanguage = node.attrs?.language;
      if (rawLanguage === FRONT_MATTER_LANGUAGE) continue;
      const normalized = typeof rawLanguage === "string" ? rawLanguage.trim().toLowerCase() : "";
      const resolved = Object.hasOwn(CODE_BLOCK_LANGUAGE_ALIASES, normalized)
        ? CODE_BLOCK_LANGUAGE_ALIASES[normalized]
        : normalized;
      if (resolved === "mermaid") continue;
      if (codeBlockText(node.content).split("\n").length > minLines) return true;
      continue;
    }
    if (hasCollapsibleCodeBlockInNodes(node.content, minLines)) return true;
  }
  return false;
};

export const hasCollapsibleCodeBlock = (doc: TiptapDoc, minLines: number): boolean =>
  hasCollapsibleCodeBlockInNodes(doc.content, minLines);
