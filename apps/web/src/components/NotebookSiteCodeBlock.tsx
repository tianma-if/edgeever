import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { FRONT_MATTER_LANGUAGE } from "@edgeever/shared";
import { ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AllCodeBlocksCollapseContext } from "@/lib/all-code-blocks-collapse";
import { CodeCollapseMinLinesContext } from "@/lib/code-collapse-min-lines";
import { copyTextToClipboard } from "@/lib/clipboard";
import { ButtonTooltip } from "./ui/button-tooltip";
import { AttachmentActionPolicyContext } from "@/components/attachments/AttachmentActionPolicyContext";
import { MermaidCodeBlock } from "./MermaidCodeBlock";
import { NoteProperties } from "./editor/NoteProperties";

export const NotebookSiteCodeBlock = (props: NodeViewProps) => {
  const { t } = useTranslation();
  const attachmentPolicy = useContext(AttachmentActionPolicyContext);
  const allCodeBlocksCollapse = useContext(AllCodeBlocksCollapseContext);
  const collapseMinLines = useContext(CodeCollapseMinLinesContext);
  const [collapsed, setCollapsed] = useState(allCodeBlocksCollapse ? allCodeBlocksCollapse.collapsed : false);
  const [copied, setCopied] = useState<"idle" | "ok" | "error">("idle");
  const language = String(props.node.attrs.language || "plaintext");
  // The same threshold the editor uses, so a reader sees the control on the same blocks.
  const collapsible = props.node.textContent.split("\n").length > collapseMinLines;
  const isCollapsed = collapsible && collapsed;

  // A batch action applies to blocks that are already mounted too. A fresh object
  // per press is what makes a repeat press reach them.
  useEffect(() => {
    if (!allCodeBlocksCollapse) return;
    setCollapsed(allCodeBlocksCollapse.collapsed);
  }, [allCodeBlocksCollapse]);

  if (language === FRONT_MATTER_LANGUAGE) return <NoteProperties {...props} />;
  if (language === "mermaid") return <MermaidCodeBlock {...props} />;
  const copyLabel = t(copied === "ok" ? "editorToolbar.codeCopied" : copied === "error" ? "editorToolbar.codeCopyFailed" : "editorToolbar.copyCode");
  const collapseLabel = t(isCollapsed ? "notebookSite.expand" : "notebookSite.collapse");
  return <NodeViewWrapper className={`edgeever-notebook-code not-prose my-5${isCollapsed ? " is-collapsed" : ""}`}>
    {/* The editor's header markup, so both surfaces read as one code block. Readers get
        the same actions minus the language menu, which only edits the note. */}
    <div className="edgeever-code-header" contentEditable={false}>
      <span aria-label={t("notebookSite.language")}>{language}</span>
      <div className="edgeever-code-actions">
        {collapsible && <ButtonTooltip title={collapseLabel}><button type="button" className="edgeever-code-menu-button" aria-label={collapseLabel} aria-expanded={!isCollapsed} onClick={() => setCollapsed((value) => !value)}>{isCollapsed ? <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />}</button></ButtonTooltip>}
        {attachmentPolicy.allowCopy ? (
          <ButtonTooltip title={copyLabel}><button type="button" className="edgeever-code-copy-button" aria-label={copyLabel} onClick={() => { void copyTextToClipboard(props.node.textContent).then((ok) => setCopied(ok ? "ok" : "error")); }}>{copyLabel}</button></ButtonTooltip>
        ) : null}
      </div>
    </div>
    <pre><code><NodeViewContent /></code></pre>
  </NodeViewWrapper>;
};
