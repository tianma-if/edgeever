import { Suspense, useContext } from "react";
import {
  getAttachmentFilenameFromLabel,
  PdfAttachment as BasePdfAttachment,
  resolvePdfDisplayMode,
} from "@edgeever/shared";
import { NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type NodeViewProps } from "@tiptap/react";
import { AttachmentActionPolicyContext } from "@/components/attachments/AttachmentActionPolicyContext";
import { lazyWithRetry } from "@/lib/lazy-with-retry";

const PdfViewer = lazyWithRetry(() =>
  import("@/components/pdf/PdfViewer").then((module) => ({ default: module.PdfViewer })),
);

const PdfAttachmentNodeView = ({ editor, node, updateAttributes }: NodeViewProps) => {
  const attachmentPolicy = useContext(AttachmentActionPolicyContext);
  const isEditable = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => activeEditor.isEditable,
  });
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
          defaultExpanded={!isEditable && displayMode === "inline"}
          expanded={isEditable ? displayMode === "inline" : undefined}
          onExpandedChange={isEditable ? (expanded) => updateAttributes({ displayMode: expanded ? "inline" : "compact" }) : undefined}
          allowDownload={attachmentPolicy.allowDownload}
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
