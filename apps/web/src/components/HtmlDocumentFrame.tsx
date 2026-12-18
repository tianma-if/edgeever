import { useMemo } from "react";
import { HTML_DOCUMENT_MAX_HEIGHT, HTML_DOCUMENT_MIN_HEIGHT } from "@edgeever/shared";
import { buildHtmlPreviewSrcdoc, HTML_PREVIEW_IFRAME_SANDBOX } from "@/lib/html-preview";
import { cn } from "@/lib/utils";

export type HtmlDocumentFrameProps = {
  html: string;
  height: number;
  title: string;
  className?: string;
};

/** Renders untrusted HTML only in an opaque-origin sandboxed iframe with an embedded network-denying CSP. */
export const HtmlDocumentFrame = ({ html, height, title, className }: HtmlDocumentFrameProps) => {
  const srcDoc = useMemo(() => buildHtmlPreviewSrcdoc(html), [html]);
  const boundedHeight = Math.max(
    HTML_DOCUMENT_MIN_HEIGHT,
    Math.min(HTML_DOCUMENT_MAX_HEIGHT, Math.round(Number.isFinite(height) ? height : 720)),
  );
  return (
    <iframe
      data-html-preview-iframe="true"
      title={title}
      sandbox={HTML_PREVIEW_IFRAME_SANDBOX}
      srcDoc={srcDoc}
      referrerPolicy="no-referrer"
      className={cn("block w-full rounded-lg border border-slate-200 bg-white", className)}
      style={{ height: boundedHeight }}
    />
  );
};
