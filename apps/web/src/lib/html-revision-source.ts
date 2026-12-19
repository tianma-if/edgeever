import { parseHtmlDocument, stripHtmlDocumentMarker } from "@edgeever/shared";

export const formatHtmlRevisionSource = (markdown: string) => {
  const document = parseHtmlDocument(markdown);
  return document ? document.html : stripHtmlDocumentMarker(markdown);
};
