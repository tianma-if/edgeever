import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import type {
  MemoContextMenuState,
  MemoDocumentAction,
  NotebookMoveOption,
} from "@/lib/app-helpers";
import { supportsMemoDocumentAction } from "@/lib/app-helpers";
import { isLocalMemoId } from "@/lib/local-mirror";
import { cn } from "@/lib/utils";
import { IconTooltip } from "../editor/EditorPaneChrome";
import { MemoNotebookSites } from "../MemoNotebookSites";

export type MemoListContextMenuProps = {
  memoContextMenu: MemoContextMenuState | null;
  view: string;
  isPinning: boolean;
  canCreateMemo: boolean;
  moveNotebookOptions: NotebookMoveOption[];
  onClose: () => void;
  onOpenMemo: (memoId: string) => void;
  onToggleMemo: (memoId: string) => void;
  onTogglePinMemo: (memo: MemoSummary) => void;
  onCopyMemoId: () => void;
  onRestoreMemo: (memoId: string) => void;
  onDeleteMemo: (memoId: string) => void;
  onMoveMemo: (memoId: string, notebookId: string) => void;
  onDuplicateMemo: (memo: MemoSummary) => void;
  onRequestDocumentAction: (action: MemoDocumentAction) => void;
  onCopyToWeChat: () => void;
};

export function MemoListContextMenu({
  memoContextMenu,
  view,
  isPinning,
  canCreateMemo,
  moveNotebookOptions,
  onClose,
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
}: MemoListContextMenuProps) {
  const { t } = useTranslation();
  const contextShareMemoId = memoContextMenu?.memo.id;
  const contextShareQuery = useQuery({
    queryKey: ["memo-share", contextShareMemoId ?? ""],
    queryFn: () => {
      if (!contextShareMemoId) {
        throw new Error("Memo share query requires a memo id");
      }
      return api.getMemoShare(contextShareMemoId);
    },
    enabled: Boolean(
      contextShareMemoId &&
        !isLocalMemoId(contextShareMemoId) &&
        view !== "shared",
    ),
    retry: false,
    staleTime: 30_000,
  });

  if (!memoContextMenu || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      style={{
        position: "fixed",
        left: memoContextMenu.x,
        top: memoContextMenu.y,
        zIndex: 100,
      }}
    >
      <DropdownMenu modal={false} open={true} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DropdownMenuTrigger asChild>
          <span className="block h-0 w-0" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          // A side anchor lets Radix shift the full menu vertically using
          // its measured height, even when neither side of the click fits.
          side="right"
          sideOffset={0}
          align="start"
          sticky="always"
          collisionPadding={12}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="max-h-[min(calc(100dvh-1.5rem),var(--radix-dropdown-menu-content-available-height))] w-56 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-md border border-slate-200 bg-card py-1 shadow-md duration-0 data-[state=closed]:animate-none data-[state=open]:animate-none"
          data-memo-actions-menu
        >
          <DropdownMenuItem
            className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
            onClick={() => {
              const { memo } = memoContextMenu;
              onClose();
              onOpenMemo(memo.id);
            }}
          >
            <FileIcon className="h-4 w-4" />
            {t("memoList.openMemo")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
            onClick={() => {
              const { memo } = memoContextMenu;
              onClose();
              onToggleMemo(memo.id);
            }}
          >
            <CheckSquare className="h-4 w-4" />
            {t("memoList.selectMemo")}
          </DropdownMenuItem>
          {view !== "trash" && (
            <DropdownMenuItem
              className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
              disabled={isPinning}
              onClick={() => {
                const { memo } = memoContextMenu;
                onClose();
                onTogglePinMemo(memo);
              }}
            >
              <Star
                className={cn(
                  "h-4 w-4",
                  memoContextMenu.memo.isPinned &&
                    "fill-amber-400 text-amber-500",
                )}
              />
              {memoContextMenu.memo.isPinned
                ? t("memoList.unpin")
                : t("memoList.pinMemo")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
            disabled={isLocalMemoId(memoContextMenu.memo.id)}
            onClick={onCopyMemoId}
          >
            <Copy className="h-4 w-4 text-slate-500" />
            {t(
              isLocalMemoId(memoContextMenu.memo.id)
                ? "editor.copyNoteIdAfterSync"
                : "editor.copyNoteId",
            )}
          </DropdownMenuItem>
          <DropdownMenuSeparator className="my-1 h-px bg-slate-100" />
          {view === "trash" ? (
            <>
              <DropdownMenuItem
                className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                onClick={() => {
                  const { memo } = memoContextMenu;
                  onClose();
                  onRestoreMemo(memo.id);
                }}
              >
                <RotateCcw className="h-4 w-4" />
                {t("memoList.restoreMemo")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-rose-700 outline-none hover:bg-rose-50"
                onClick={() => {
                  const { memo } = memoContextMenu;
                  onClose();
                  onDeleteMemo(memo.id);
                }}
              >
                <Trash2 className="h-4 w-4" />
                {t("memoList.permanentDelete")}
              </DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger
                  className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                  disabled={moveNotebookOptions.length === 0}
                >
                  <Folder className="h-4 w-4" />
                  <span className="min-w-0 flex-1 truncate">
                    {t("memoList.moveToNotebook")}
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent
                  collisionPadding={12}
                  sticky="always"
                  className="max-h-[min(16rem,var(--radix-dropdown-menu-content-available-height))] w-56 overflow-y-auto"
                >
                  {moveNotebookOptions.map((option) => (
                    <DropdownMenuItem
                      key={option.id}
                      className={cn(
                        "flex h-9 items-center gap-2 px-3 text-xs",
                        option.id === memoContextMenu.memo.notebookId
                          ? "font-semibold text-slate-950"
                          : "text-slate-700",
                      )}
                      style={{ paddingLeft: `${12 + option.depth * 14}px` }}
                      disabled={option.id === memoContextMenu.memo.notebookId}
                      onSelect={() => {
                        const { memo } = memoContextMenu;
                        onClose();
                        onMoveMemo(memo.id, option.id);
                      }}
                    >
                      <NotebookIcon className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">
                        {option.name}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {canCreateMemo && view !== "trash" && (
                <DropdownMenuItem
                  className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                  disabled={isLocalMemoId(memoContextMenu.memo.id)}
                  onClick={() => {
                    const { memo } = memoContextMenu;
                    onClose();
                    onDuplicateMemo(memo);
                  }}
                >
                  <CopyPlus className="h-4 w-4 text-slate-500" />
                  {t("editor.duplicate")}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator className="my-1 h-px bg-slate-100" />
              <DropdownMenuItem
                className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                disabled={isLocalMemoId(memoContextMenu.memo.id)}
                onClick={() => onRequestDocumentAction("share")}
              >
                {contextShareQuery.data?.share ? (
                  <Globe className="h-4 w-4 text-slate-950" />
                ) : (
                  <Share2 className="h-4 w-4 text-slate-500" />
                )}
                {t(isLocalMemoId(memoContextMenu.memo.id) ? "sharing.afterSync" : contextShareQuery.data?.share ? "sharing.manage" : "sharing.action")}
              </DropdownMenuItem>
              {!isLocalMemoId(memoContextMenu.memo.id) && (
                <MemoNotebookSites
                  key={memoContextMenu.memo.id}
                  memoId={memoContextMenu.memo.id}
                  presentation="menu"
                />
              )}
              {!memoContextMenu.memo.diagramKind && !memoContextMenu.memo.structuredTable && !memoContextMenu.memo.infographic && !memoContextMenu.memo.poster && !memoContextMenu.memo.whiteboard && !memoContextMenu.memo.html && (
                  <IconTooltip
                    side="right"
                    contentClassName="z-[110] max-w-xs whitespace-normal"
                    label={t("editor.copyToWeChatTooltip")}
                  >
                    <DropdownMenuItem
                      className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                      onClick={onCopyToWeChat}
                    >
                      <ClipboardType className="h-4 w-4 text-slate-500" />
                      {t("editor.copyToWeChat")}
                    </DropdownMenuItem>
                  </IconTooltip>
                )}
              {supportsMemoDocumentAction(memoContextMenu.memo, "export-markdown") && (
                <DropdownMenuItem
                  className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                  onClick={() => onRequestDocumentAction("export-markdown")}
                >
                  <FileDown className="h-4 w-4 text-slate-500" />
                  {t("editor.exportMarkdown")}
                </DropdownMenuItem>
              )}
              {supportsMemoDocumentAction(memoContextMenu.memo, "export-html") && (
                <DropdownMenuItem
                  className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                  onClick={() => onRequestDocumentAction("export-html")}
                >
                  <FileCode2 className="h-4 w-4 text-slate-500" />
                  {t("editor.exportHtml")}
                </DropdownMenuItem>
              )}
              {supportsMemoDocumentAction(memoContextMenu.memo, "export-pdf") && (
                <DropdownMenuItem
                  className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                  onClick={() => onRequestDocumentAction("export-pdf")}
                >
                  <Printer className="h-4 w-4 text-slate-500" />
                  {t("editor.exportPdf")}
                </DropdownMenuItem>
              )}
              {supportsMemoDocumentAction(memoContextMenu.memo, "share-image") && (
                <DropdownMenuItem
                  className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                  onClick={() => onRequestDocumentAction("share-image")}
                >
                  <ImageIcon className="h-4 w-4 text-slate-500" />
                  {t("editor.imageShare.action")}
                </DropdownMenuItem>
              )}
              {supportsMemoDocumentAction(memoContextMenu.memo, "save-as-template") && (
                <DropdownMenuItem
                  className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                  onClick={() => onRequestDocumentAction("save-as-template")}
                >
                  <Pencil className="h-4 w-4 text-slate-500" />
                  {t("templates.saveAsTemplate")}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator className="my-1 h-px bg-slate-100" />
              <DropdownMenuItem
                className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-rose-700 outline-none hover:bg-rose-50"
                onClick={() => {
                  const { memo } = memoContextMenu;
                  onClose();
                  onDeleteMemo(memo.id);
                }}
              >
                <Trash2 className="h-4 w-4" />
                {t("memoList.deleteMemo")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>,
    document.body,
  );
}

const NotebookIcon = ({ className }: { className?: string }) => (
  <svg
    className={cn("h-4 w-4", className)}
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
    />
  </svg>
);
