import type { Editor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import {
  AppWindow,
  Check,
  CircleAlert,
  ClipboardType,
  Copy,
  CopyPlus,
  FileCode2,
  FileDown,
  Globe,
  History,
  Image as ImageIcon,
  LoaderCircle,
  Pencil,
  Plug,
  Printer,
  ReplaceAll,
  RotateCcw,
  Share2,
  Trash2,
} from "lucide-react";
import type { MemoDetail } from "@edgeever/shared";
import { MemoEditorHeaderActions } from "@/components/MemoEditorHeaderActions";
import { PhonePreviewGlyph } from "@/components/PhonePreviewGlyph";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { isLocalMemoId } from "@/lib/local-mirror";
import { cn } from "@/lib/utils";
import { IconTooltip } from "./EditorPaneChrome";
import type { WechatCopyState } from "./useEditorDocumentActions";
import type { EditorSavePhase } from "./useEditorSaveStatus";

export type EditorPaneMoreMenuProps = {
  memo: MemoDetail;
  editor: Editor | null;
  readOnly: boolean;
  effectiveReadOnly: boolean;
  isTrashReadOnly: boolean;
  mobileEditingActive: boolean;
  isMobileViewport: boolean;
  useMobilePlainTextEditor: boolean;
  useMarkdownSourceEditor: boolean;
  hasUnsavedChanges: boolean;
  saveState: EditorSavePhase;
  saveMutationPending: boolean;
  isMemoShared: boolean;
  phonePreviewOpen: boolean;
  wechatCopyState: WechatCopyState;
  onOpenExecutionCenter: () => void;
  onOpenNoteSearch: () => void;
  onOpenNoteReplace: () => void;
  onOpenHistory: () => void;
  onOpenConnectorPush: () => void;
  onOpenShare: () => void;
  onCreatePoster?: () => void;
  onTogglePhonePreview: () => void;
  onCopyToWeChat: () => void;
  onCopyMemoId: () => void;
  onCopyMarkdown: () => void;
  onCopySelectedMarkdown: () => void;
  hasSelectionInMoreMenu: boolean;
  onDuplicateMemo?: () => void;
  onOpenInNewWindow?: () => void;
  onExportMarkdown: () => void;
  onExportHtml: () => void;
  onExportPdf: () => void;
  onOpenImageShare: () => void;
  onMoreMenuOpenChange: (open: boolean) => void;
  onRestoreMemo: () => void;
  onPermanentDeleteMemo: () => void;
  onSaveAsTemplate: () => void;
  onDeleteMemo: () => void;
};

export const EditorPaneMoreMenu = ({
  memo,
  editor,
  readOnly,
  effectiveReadOnly,
  isTrashReadOnly,
  mobileEditingActive,
  isMobileViewport,
  useMobilePlainTextEditor,
  useMarkdownSourceEditor,
  hasUnsavedChanges,
  saveState,
  saveMutationPending,
  isMemoShared,
  phonePreviewOpen,
  wechatCopyState,
  onOpenExecutionCenter,
  onOpenNoteSearch,
  onOpenNoteReplace,
  onOpenHistory,
  onOpenConnectorPush,
  onOpenShare,
  onCreatePoster,
  onTogglePhonePreview,
  onCopyToWeChat,
  onCopyMemoId,
  onCopyMarkdown,
  onCopySelectedMarkdown,
  hasSelectionInMoreMenu,
  onDuplicateMemo,
  onOpenInNewWindow,
  onExportMarkdown,
  onExportHtml,
  onExportPdf,
  onOpenImageShare,
  onMoreMenuOpenChange,
  onRestoreMemo,
  onPermanentDeleteMemo,
  onSaveAsTemplate,
  onDeleteMemo,
}: EditorPaneMoreMenuProps) => {
  const { t } = useTranslation();

  return (
    <MemoEditorHeaderActions
      moreButtonClassName={cn(!mobileEditingActive && !readOnly && "hidden sm:inline-flex")}
      moreMenuClassName="w-56 rounded-md"
      onMoreMenuOpenChange={onMoreMenuOpenChange}
      onOpenExecutionCenter={onOpenExecutionCenter}
      onSearch={onOpenNoteSearch}
      textNoteMenuItems={(
        <>
          {onCreatePoster && !effectiveReadOnly && (
            <DropdownMenuItem disabled={!memo || saveMutationPending} onSelect={onCreatePoster}>
              {t("poster.createFromNote")}
            </DropdownMenuItem>
          )}
          {!isMobileViewport && !useMobilePlainTextEditor && !useMarkdownSourceEditor && (
            <DropdownMenuItem
              className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
              onClick={onTogglePhonePreview}
            >
              <PhonePreviewGlyph className="h-4 w-4 text-slate-500" />
              {phonePreviewOpen ? t("editor.hidePhonePreview") : t("editor.showPhonePreview")}
            </DropdownMenuItem>
          )}
          <IconTooltip
            side="left"
            contentClassName="z-[110] max-w-xs whitespace-normal"
            label={t("editor.copyToWeChatTooltip")}
          >
            <DropdownMenuItem
              className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
              disabled={!editor || useMobilePlainTextEditor || wechatCopyState === "copying"}
              onClick={onCopyToWeChat}
            >
              {wechatCopyState === "copying" ? (
                <LoaderCircle className="h-4 w-4 animate-spin text-slate-500" />
              ) : wechatCopyState === "copied" ? (
                <Check className="h-4 w-4 text-slate-500" />
              ) : wechatCopyState === "error" ? (
                <CircleAlert className="h-4 w-4 text-rose-600" />
              ) : (
                <ClipboardType className="h-4 w-4 text-slate-500" />
              )}
              {t(wechatCopyState === "copying" ? "editor.copyingToWeChat" : wechatCopyState === "copied" ? "editor.copiedToWeChat" : wechatCopyState === "error" ? "editor.copyToWeChatFailed" : "editor.copyToWeChat")}
            </DropdownMenuItem>
          </IconTooltip>
        </>
      )}
      moreMenuItems={(
        <>
          <DropdownMenuItem
            className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
            disabled={isLocalMemoId(memo.id)}
            onClick={onCopyMemoId}
          >
            <Copy className="h-4 w-4 text-slate-500" />
            {t(isLocalMemoId(memo.id) ? "editor.copyNoteIdAfterSync" : "editor.copyNoteId")}
          </DropdownMenuItem>
          {!readOnly && (
            <>
              <DropdownMenuItem
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                onClick={onOpenNoteReplace}
                disabled={effectiveReadOnly}
              >
                <ReplaceAll className="h-4 w-4 text-slate-500" />
                {t("editor.replaceCurrentMemo")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                onClick={onOpenHistory}
              >
                <History className="h-4 w-4 text-slate-500" />
                {t("editor.versionHistory")}
              </DropdownMenuItem>
            </>
          )}
          {!readOnly && (
            <DropdownMenuItem
              className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
              disabled={isLocalMemoId(memo.id)}
              onClick={onOpenConnectorPush}
            >
              <Plug className="h-4 w-4 text-slate-500" />
              {t("connectors.pushMenuAction")}
            </DropdownMenuItem>
          )}
          {!readOnly && (
            <DropdownMenuItem
              className={cn(
                "flex h-9 w-full items-center gap-2 px-3 text-left text-xs hover:bg-slate-50 cursor-pointer outline-none",
                isMemoShared ? "text-slate-950" : "text-slate-700",
              )}
              disabled={isLocalMemoId(memo.id)}
              onClick={onOpenShare}
            >
              {isMemoShared ? <Globe className="h-4 w-4 text-slate-950" /> : <Share2 className="h-4 w-4 text-slate-500" />}
              {t(isLocalMemoId(memo.id) ? "sharing.afterSync" : isMemoShared ? "sharing.manage" : "sharing.action")}
            </DropdownMenuItem>
          )}
          {!readOnly && onDuplicateMemo && (
            <DropdownMenuItem
              className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
              // The server copies the saved note, so wait until every edit is saved.
              disabled={
                isLocalMemoId(memo.id)
                || hasUnsavedChanges
                || saveMutationPending
                || saveState === "conflict"
                || saveState === "error"
              }
              onClick={onDuplicateMemo}
            >
              <CopyPlus className="h-4 w-4 text-slate-500" />
              {t("editor.duplicate")}
            </DropdownMenuItem>
          )}
          {onOpenInNewWindow && (
            <DropdownMenuItem
              className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
              // A note created offline gets its permanent ID on first sync.
              disabled={isLocalMemoId(memo.id)}
              onClick={onOpenInNewWindow}
            >
              <AppWindow className="h-4 w-4 text-slate-500" />
              {t(isLocalMemoId(memo.id) ? "editor.openInNewWindowAfterSync" : "editor.openInNewWindow")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
            onClick={onCopyMarkdown}
          >
            <Copy className="h-4 w-4 text-slate-500" />
            {t("editor.copyMarkdown")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
            disabled={!hasSelectionInMoreMenu}
            onClick={onCopySelectedMarkdown}
          >
            <Copy className="h-4 w-4 text-slate-500" />
            {t("editor.copySelectedMarkdown")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
            onClick={onExportMarkdown}
          >
            <FileDown className="h-4 w-4 text-slate-500" />
            {t("editor.exportMarkdown")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
            onClick={onExportHtml}
          >
            <FileCode2 className="h-4 w-4 text-slate-500" />
            {t("editor.exportHtml")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
            onClick={onExportPdf}
          >
            <Printer className="h-4 w-4 text-slate-500" />
            {t("editor.exportPdf")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
            onClick={onOpenImageShare}
          >
            <ImageIcon className="h-4 w-4 text-slate-500" />
            {t("editor.imageShare.action")}
          </DropdownMenuItem>
          {isTrashReadOnly ? (
            <>
              <DropdownMenuItem
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                onClick={onRestoreMemo}
              >
                <RotateCcw className="h-4 w-4 text-slate-500" />
                {t("editor.restoreMemo")}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="my-1 h-px bg-slate-100" />
              <DropdownMenuItem
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-rose-700 hover:bg-rose-50 cursor-pointer outline-none"
                onClick={onPermanentDeleteMemo}
              >
                <Trash2 className="h-4 w-4" />
                {t("editor.deleteForever")}
              </DropdownMenuItem>
            </>
          ) : !readOnly ? (
            <>
              <DropdownMenuItem
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                onClick={onSaveAsTemplate}
                disabled={effectiveReadOnly}
              >
                <Pencil className="h-4 w-4 text-slate-500" />
                {t("templates.saveAsTemplate")}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="my-1 h-px bg-slate-100" />
              <DropdownMenuItem
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-rose-700 hover:bg-rose-50 cursor-pointer outline-none"
                onClick={onDeleteMemo}
                disabled={effectiveReadOnly}
              >
                <Trash2 className="h-4 w-4" />
                {t("editor.deleteMemo")}
              </DropdownMenuItem>
            </>
          ) : null}
        </>
      )}
    />
  );
};
