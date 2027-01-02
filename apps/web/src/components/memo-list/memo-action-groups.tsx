import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import {
  CheckSquare,
  ClipboardType,
  Copy,
  CopyPlus,
  FileCode2,
  FileDown,
  FileText as FileIcon,
  Folder,
  Globe,
  Image as ImageIcon,
  Pencil,
  Printer,
  RotateCcw,
  Share2,
  Star,
  Trash2,
} from "lucide-react";
import type { MemoSummary } from "@edgeever/shared";
import type { MemoDocumentAction, NotebookMoveOption } from "@/lib/app-helpers";
import { isLocalMemoId } from "@/lib/local-mirror";
import { cn } from "@/lib/utils";

export type MemoActionSubmenuItem = {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  selected?: boolean;
  depth?: number;
  onSelect: () => void;
};

export type MemoActionItem = {
  id: string;
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  danger?: boolean;
  tooltip?: string;
  onSelect?: () => void;
  submenu?: {
    title: string;
    items: MemoActionSubmenuItem[];
  };
  notebookSitesMemoId?: string | null;
};

export type MemoActionGroup = {
  id: string;
  items: MemoActionItem[];
};

type BuildMemoActionGroupsParams = {
  selection?: { count: number; onCopyIds: () => void };
  memo: MemoSummary;
  view: string;
  isPinning: boolean;
  canCreateMemo: boolean;
  moveNotebookOptions: NotebookMoveOption[];
  isShared: boolean;
  t: TFunction;
  onOpenMemo: (memoId: string) => void;
  onToggleMemo: (memoId: string) => void;
  onTogglePinMemo: (memo: MemoSummary) => void;
  onCopyMemoId: (memo: MemoSummary) => void;
  onRestoreMemo: (memoId: string) => void;
  onDeleteMemo: (memoId: string) => void;
  onMoveMemo: (memoId: string, notebookId: string) => void;
  onDuplicateMemo: (memo: MemoSummary) => void;
  onRequestDocumentAction: (memo: MemoSummary, action: MemoDocumentAction) => void;
  onCopyToWeChat: (memo: MemoSummary) => void;
};

export const buildMemoActionGroups = ({
  selection,
  memo,
  view,
  isPinning,
  canCreateMemo,
  moveNotebookOptions,
  isShared,
  t,
  onOpenMemo,
  onToggleMemo,
  onTogglePinMemo,
  onCopyMemoId,
  onRestoreMemo,
  onDeleteMemo,
  onMoveMemo,
  onDuplicateMemo,
  onRequestDocumentAction,
  onCopyToWeChat,
}: BuildMemoActionGroupsParams): MemoActionGroup[] => {
  if (selection) {
    return [{
      id: "selection",
      items: [{
        id: "copy-ids",
        label: t("memoList.copyIds"),
        icon: <Copy className="h-4 w-4 text-slate-500" />,
        disabled: selection.count === 0,
        onSelect: selection.onCopyIds,
      }],
    }];
  }

  const localMemo = isLocalMemoId(memo.id);
  const primaryItems: MemoActionGroup["items"] = [
    {
      id: "open",
      label: t("memoList.openMemo"),
      icon: <FileIcon className="h-4 w-4" />,
      onSelect: () => onOpenMemo(memo.id),
    },
    {
      id: "select",
      label: t("memoList.selectMemo"),
      icon: <CheckSquare className="h-4 w-4" />,
      onSelect: () => onToggleMemo(memo.id),
    },
    ...(view !== "trash" ? [{
      id: "pin",
      label: memo.isPinned ? t("memoList.unpin") : t("memoList.pinMemo"),
      icon: <Star className={cn("h-4 w-4", memo.isPinned && "fill-amber-400 text-amber-500")} />,
      disabled: isPinning,
      onSelect: () => onTogglePinMemo(memo),
    }] : []),
    {
      id: "copy-id",
      label: t(localMemo ? "editor.copyNoteIdAfterSync" : "editor.copyNoteId"),
      icon: <Copy className="h-4 w-4 text-slate-500" />,
      disabled: localMemo,
      onSelect: () => void onCopyMemoId(memo),
    },
  ];

  if (view === "trash") {
    return [
      { id: "primary", items: primaryItems },
      {
        id: "trash-actions",
        items: [
          {
            id: "restore",
            label: t("memoList.restoreMemo"),
            icon: <RotateCcw className="h-4 w-4" />,
            onSelect: () => onRestoreMemo(memo.id),
          },
          {
            id: "delete",
            label: t("memoList.permanentDelete"),
            icon: <Trash2 className="h-4 w-4" />,
            danger: true,
            onSelect: () => onDeleteMemo(memo.id),
          },
        ],
      },
    ];
  }

  const organizeItems: MemoActionGroup["items"] = [
    {
      id: "move",
      label: t("memoList.moveToNotebook"),
      icon: <Folder className="h-4 w-4" />,
      disabled: moveNotebookOptions.length === 0,
      submenu: {
        title: t("memoList.moveToNotebook"),
        items: moveNotebookOptions.map((option) => ({
          id: option.id,
          label: option.name,
          icon: <Folder className="h-4 w-4 shrink-0" />,
          disabled: option.id === memo.notebookId,
          selected: option.id === memo.notebookId,
          depth: option.depth,
          onSelect: () => onMoveMemo(memo.id, option.id),
        })),
      },
    },
    ...(canCreateMemo ? [{
      id: "duplicate",
      label: t("editor.duplicate"),
      icon: <CopyPlus className="h-4 w-4 text-slate-500" />,
      disabled: localMemo,
      onSelect: () => onDuplicateMemo(memo),
    }] : []),
  ];

  const canCopyToWeChat = !memo.diagramKind && !memo.structuredTable && !memo.infographic && !memo.poster && !memo.whiteboard;
  const shareExportItems: MemoActionGroup["items"] = [
    ...(canCopyToWeChat ? [{
      id: "copy-wechat",
      label: t("editor.copyToWeChat"),
      icon: <ClipboardType className="h-4 w-4 text-slate-500" />,
      tooltip: t("editor.copyToWeChatTooltip"),
      onSelect: () => void onCopyToWeChat(memo),
    }] : []),
    {
      id: "export-markdown",
      label: t("editor.exportMarkdown"),
      icon: <FileDown className="h-4 w-4 text-slate-500" />,
      onSelect: () => onRequestDocumentAction(memo, "export-markdown"),
    },
    {
      id: "export-html",
      label: t("editor.exportHtml"),
      icon: <FileCode2 className="h-4 w-4 text-slate-500" />,
      onSelect: () => onRequestDocumentAction(memo, "export-html"),
    },
    {
      id: "export-pdf",
      label: t("editor.exportPdf"),
      icon: <Printer className="h-4 w-4 text-slate-500" />,
      onSelect: () => onRequestDocumentAction(memo, "export-pdf"),
    },
    {
      id: "share-image",
      label: t("editor.imageShare.action"),
      icon: <ImageIcon className="h-4 w-4 text-slate-500" />,
      onSelect: () => onRequestDocumentAction(memo, "share-image"),
    },
    {
      id: "save-template",
      label: t("templates.saveAsTemplate"),
      icon: <Pencil className="h-4 w-4 text-slate-500" />,
      onSelect: () => onRequestDocumentAction(memo, "save-as-template"),
    },
  ];

  return [
    { id: "primary", items: primaryItems },
    { id: "organize", items: organizeItems },
    { id: "share", items: [{ ...shareMemoAction(memo, isShared, t, onRequestDocumentAction) }] },
    { id: "share-export", items: shareExportItems },
    {
      id: "danger",
      items: [{
        id: "delete",
        label: t("memoList.deleteMemo"),
        icon: <Trash2 className="h-4 w-4" />,
        danger: true,
        onSelect: () => onDeleteMemo(memo.id),
      }],
    },
  ];
};

export const shareMemoAction = (
  memo: MemoSummary,
  isShared: boolean,
  t: TFunction,
  onRequestDocumentAction: BuildMemoActionGroupsParams["onRequestDocumentAction"],
): MemoActionItem => {
  const localMemo = isLocalMemoId(memo.id);
  return {
    id: "share",
    label: t(localMemo ? "sharing.afterSync" : isShared ? "sharing.manage" : "sharing.action"),
    icon: isShared ? <Globe className="h-4 w-4 text-slate-950" /> : <Share2 className="h-4 w-4 text-slate-500" />,
    disabled: localMemo,
    onSelect: () => onRequestDocumentAction(memo, "share"),
    notebookSitesMemoId: localMemo ? null : memo.id,
  };
};
