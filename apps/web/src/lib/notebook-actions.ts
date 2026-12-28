import { Copy, Eye, EyeOff, FileUp, Palette, Pencil, Plus, Share2, Trash2, type LucideIcon } from "lucide-react";
import type { Notebook } from "@edgeever/shared";
import type { NotebookNode } from "@/lib/app-helpers";

export type NotebookActionItem = {
  id: "new-child" | "import-markdown" | "rename" | "copy-id" | "appearance" | "toggle-all-notes" | "share" | "delete";
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
  hint?: string;
  onSelect: () => void;
};

type Translate = (key: string) => string;

export const buildNotebookActions = ({
  node,
  t,
  onCreateNotebook,
  onImportMarkdown,
  onRenameNotebook,
  onCopyNotebookId,
  onEditNotebookAppearance,
  onToggleAllNotes,
  onShare,
  onDeleteNotebook,
}: {
  node: NotebookNode;
  t: Translate;
  onCreateNotebook: (parentId?: string | null) => void;
  onImportMarkdown: (notebookId: string) => void;
  onRenameNotebook: (notebook: Notebook) => void;
  onCopyNotebookId: (notebookId: string) => void;
  onEditNotebookAppearance: (notebook: Notebook) => void;
  onToggleAllNotes: (notebook: Notebook) => void;
  onShare: () => void;
  onDeleteNotebook: (notebook: Notebook) => void;
}): NotebookActionItem[] => {
  const isInbox = node.slug === "inbox";
  const VisibilityIcon = node.hiddenFromAllNotes ? Eye : EyeOff;
  return [
    { id: "new-child", label: t("notebookTree.newChild"), icon: Plus, onSelect: () => onCreateNotebook(node.id) },
    { id: "import-markdown", label: t("noteImport.markdownImport"), icon: FileUp, onSelect: () => onImportMarkdown(node.id) },
    { id: "rename", label: t("notebookTree.rename"), icon: Pencil, onSelect: () => onRenameNotebook(node) },
    {
      id: "copy-id",
      label: t(node.pendingCreation ? "notebookTree.copyIdAfterSync" : "notebookTree.copyId"),
      icon: Copy,
      disabled: Boolean(node.pendingCreation),
      onSelect: () => onCopyNotebookId(node.id),
    },
    { id: "appearance", label: t("notebookAppearance.title"), icon: Palette, onSelect: () => onEditNotebookAppearance(node) },
    {
      id: "toggle-all-notes",
      label: t(node.hiddenFromAllNotes ? "notebookTree.showInAllNotes" : "notebookTree.hideFromAllNotes"),
      icon: VisibilityIcon,
      onSelect: () => onToggleAllNotes(node),
    },
    { id: "share", label: t("sharing.notebookTitle"), icon: Share2, onSelect: onShare },
    {
      id: "delete",
      label: t("notebookTree.deleteNotebook"),
      icon: Trash2,
      separatorBefore: true,
      danger: !isInbox,
      disabled: isInbox,
      hint: isInbox ? t("notebookTree.inboxDeleteHint") : undefined,
      onSelect: () => onDeleteNotebook(node),
    },
  ];
};
