import {
  FRONT_MATTER_LANGUAGE,
  hasDiagramDocumentMarker,
  hasHtmlDocumentMarker,
  hasInfographicDocumentMarker,
  hasTableDocumentMarker,
  markdownToDoc,
  parseDiagramDocument,
  parseHtmlDocument,
  parseInfographicDocument,
  parseTableDocument,
  resolveMemoContentDoc,
  rewriteMemoResourcesForShare,
  stripDiagramDocumentMarker,
  stripHtmlDocumentMarker,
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
  | { type: "html"; html: string; height: number }
  | { type: "rich-text"; content: TiptapDoc };

/** Visual diagram notes share through IR → X6. Ordinary notes, including embedded Mermaid fences, stay on TipTap. */
export const resolvePublicShareBody = (share: PublicMemoShare, token: string, access?: ShareBodyAccess): PublicShareBody => {
  const htmlDocument = parseHtmlDocument(share.contentMarkdown);
  if (htmlDocument) return { type: "html", html: htmlDocument.html, height: htmlDocument.height };
  const diagram = parseDiagramDocument(share.contentMarkdown);
  if (diagram) return { type: "diagram", diagram };
  const infographic = parseInfographicDocument(share.contentMarkdown);
  if (infographic) return { type: "infographic", infographic };
  const table = parseTableDocument(share.contentMarkdown);
  if (table) {
    return { type: "rich-text", content: rewriteMemoResourcesForShare(markdownToDoc(tableFallbackMarkdown(table)), token, share.memoShareTokens, access) };
  }
  const richText = hasInfographicDocumentMarker(share.contentMarkdown)
    ? markdownToDoc(stripInfographicDocumentMarker(share.contentMarkdown))
    : hasHtmlDocumentMarker(share.contentMarkdown)
    ? markdownToDoc(stripHtmlDocumentMarker(share.contentMarkdown))
    : hasDiagramDocumentMarker(share.contentMarkdown) || hasTableDocumentMarker(share.contentMarkdown)
    ? markdownToDoc(hasTableDocumentMarker(share.contentMarkdown) ? stripTableDocumentMarker(share.contentMarkdown) : stripDiagramDocumentMarker(share.contentMarkdown))
    : resolveMemoContentDoc(share.contentJson, share.contentMarkdown);
  return {
    type: "rich-text",
    content: rewriteMemoResourcesForShare(richText, token, share.memoShareTokens, access),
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
