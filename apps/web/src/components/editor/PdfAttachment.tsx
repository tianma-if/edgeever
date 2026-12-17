import { Suspense } from "react";
import {
  getAttachmentFilenameFromLabel,
  PdfAttachment as BasePdfAttachment,
  resolvePdfDisplayMode,
} from "@edgeever/shared";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { lazyWithRetry } from "@/lib/lazy-with-retry";

const PdfViewer = lazyWithRetry(() =>
  import("@/components/pdf/PdfViewer").then((module) => ({ default: module.PdfViewer })),
);

const PdfAttachmentNodeView = ({ node, updateAttributes }: NodeViewProps) => {
  const url = typeof node.attrs.url === "string" ? node.attrs.url : "";
  const label = typeof node.attrs.label === "string" ? node.attrs.label : "PDF";
  const filename = typeof node.attrs.filename === "string" && node.attrs.filename
    ? node.attrs.filename
    : getAttachmentFilenameFromLabel(label);
  const displayMode = resolvePdfDisplayMode(node.attrs.displayMode);

  return (
    <NodeViewWrapper
      as="span"
      className="edgeever-pdf-attachment-node"
      data-file-name={filename || label}
      data-file-url={url}
      contentEditable={false}
    >
      <Suspense fallback={null}>
        <PdfViewer
          url={url}
          label={label}
          filename={typeof node.attrs.filename === "string" ? node.attrs.filename : undefined}
          byteSize={node.attrs.byteSize}
          expanded={displayMode === "inline"}
          onExpandedChange={(expanded) => updateAttributes({ displayMode: expanded ? "inline" : "compact" })}
        />
      </Suspense>
    </NodeViewWrapper>
  );
};

export const PdfAttachment = BasePdfAttachment.extend({
  addNodeView() {
    return ReactNodeViewRenderer(PdfAttachmentNodeView);
  },
});
