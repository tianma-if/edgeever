import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  Download,
  Link2,
  ArrowUpRight,
  LoaderCircle,
  RefreshCw,
  Save,
  Upload,
} from "lucide-react";
import type { MemoDetail, WhiteboardDocument } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { NotebookMoveOption } from "@/lib/app-helpers";
import { downloadBlob } from "@/lib/infographic-image-export";
import type { EdgeEverRepository } from "@/lib/repository";
import { IconTooltip } from "../editor/EditorPaneChrome";
import {
  MEMO_EDITOR_METADATA_ROW_CLASS_NAME,
  MEMO_EDITOR_TOP_ROW_CLASS_NAME,
} from "../MemoEditorChromeDensity";
import { MemoEditorHeaderActions } from "../MemoEditorHeaderActions";
import { MemoEditorMetadataRow } from "../MemoEditorMetadataRow";
import {
  MemoEditorFocusModeButton,
  MemoEditorTopRowLeading,
} from "../MemoEditorTopRowLeading";
import { MemoTitleInput } from "../MemoTitleInput";

export type WhiteboardEditorHeaderProps = {
  memo: MemoDetail;
  selectedNotebookId: string;
  initialDoc: WhiteboardDocument | null;
  editable: boolean;
  readOnly: boolean;
  title: string;
  tagsText: string;
  saving: boolean;
  dirty: boolean;
  toast: string;
  error: string | null;
  conflictMemo: MemoDetail | null;
  sceneLoading: boolean;
  exporting: boolean;
  repository: EdgeEverRepository;
  notebookOptions: NotebookMoveOption[];
  mobileNotebookPickerOpen: boolean;
  notebookUpdatePending: boolean;
  desktopFocusMode: boolean;
  onMobileNotebookPickerOpenChange: (open: boolean) => void;
  onTitleChange: (value: string) => void;
  onTagsChange: (value: string) => void;
  onNotebookChange: (notebookId: string) => void;
  onBack: () => void;
  onSave: () => void;
  onCopyImage: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onExportFile: () => void;
  onRequestImportFile: () => void;
  onInsertReference?: () => void;
  onOpenReference?: () => void;
  onReloadFromConflict: () => void;
  onToggleDesktopFocusMode?: () => void;
  onOpenExecutionCenter?: () => void;
};

export function WhiteboardEditorHeader({
  memo,
  selectedNotebookId,
  initialDoc,
  editable,
  readOnly,
  title,
  tagsText,
  saving,
  dirty,
  toast,
  error,
  conflictMemo,
  sceneLoading,
  exporting,
  repository,
  notebookOptions,
  mobileNotebookPickerOpen,
  notebookUpdatePending,
  desktopFocusMode,
  onMobileNotebookPickerOpenChange,
  onTitleChange,
  onTagsChange,
  onNotebookChange,
  onBack,
  onSave,
  onCopyImage,
  onExportPng,
  onExportSvg,
  onExportFile,
  onRequestImportFile,
  onInsertReference,
  onOpenReference,
  onReloadFromConflict,
  onToggleDesktopFocusMode,
  onOpenExecutionCenter,
}: WhiteboardEditorHeaderProps) {
  const { t } = useTranslation();

  return (
    <header className="shrink-0 border-b border-slate-200 bg-card">
      <div className={MEMO_EDITOR_TOP_ROW_CLASS_NAME}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 px-4 sm:flex-nowrap">
          <MemoEditorTopRowLeading
            mobileBackButton={
              <IconTooltip label={t("whiteboard.back")}>
                <Button
                  className="lg:hidden"
                  variant="ghost"
                  size="icon"
                  aria-label={t("whiteboard.back")}
                  onClick={onBack}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              </IconTooltip>
            }
            titleInput={
              <MemoTitleInput
                value={title}
                onValueChange={onTitleChange}
                readOnly={!editable}
                placeholder={t("whiteboard.name")}
                ariaLabel={t("whiteboard.title")}
              />
            }
          />
          <MemoEditorMetadataRow
            rowClassName={MEMO_EDITOR_METADATA_ROW_CLASS_NAME}
            contentMarkdown={memo.contentMarkdown}
            disabled={!editable}
            mobileNotebookPickerOpen={mobileNotebookPickerOpen}
            notebookOptions={notebookOptions}
            notebookUpdatePending={notebookUpdatePending || saving}
            repository={repository}
            selectedNotebookId={selectedNotebookId}
            tagsText={tagsText}
            title={title}
            onMobileNotebookPickerOpenChange={onMobileNotebookPickerOpenChange}
            onTagsChange={onTagsChange}
            onNotebookChange={onNotebookChange}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1 pr-2">
          {toast ? (
            <span role="status" className="hidden text-xs text-foreground md:inline-flex">
              {toast}
            </span>
          ) : (
            <span role="status" className="hidden text-xs text-slate-500 sm:inline-flex">
              {t(
                readOnly
                  ? "whiteboard.readOnly"
                  : saving
                    ? "whiteboard.saving"
                    : dirty
                      ? "whiteboard.unsaved"
                      : "whiteboard.saved",
              )}
            </span>
          )}
          {onOpenReference && (
            <IconTooltip label={t("memoList.openMemo")}>
              <Button size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs"
                aria-label={t("memoList.openMemo")} onClick={onOpenReference} disabled={saving}>
                <ArrowUpRight className="h-4 w-4" />
                <span className="hidden sm:inline">{t("memoList.openMemo")}</span>
              </Button>
            </IconTooltip>
          )}
          {onInsertReference && (
            <IconTooltip label={t("noteLinkPicker.title")}>
              <Button size="icon" variant="ghost" className="h-8 w-8"
                aria-label={t("noteLinkPicker.title")} onClick={onInsertReference}>
                <Link2 className="h-4 w-4" />
              </Button>
            </IconTooltip>
          )}
          <IconTooltip label={t("whiteboard.save")}>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={t("whiteboard.save")}
              disabled={!editable || saving || !dirty}
              onClick={onSave}
            >
              {saving ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
            </Button>
          </IconTooltip>
          <IconTooltip label={t("whiteboard.copyImage")}>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={t("whiteboard.copyImage")}
              disabled={sceneLoading || exporting || !initialDoc}
              onClick={onCopyImage}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </IconTooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1 px-2.5 text-xs"
                disabled={sceneLoading || exporting || !initialDoc}
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("whiteboard.exportPng")}</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={onExportPng}>
                <Download className="mr-2 h-4 w-4" />
                {t("whiteboard.exportPng")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onExportSvg}>
                <Download className="mr-2 h-4 w-4" />
                {t("whiteboard.exportSvg")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onExportFile}>
                <Download className="mr-2 h-4 w-4" />
                {t("whiteboard.exportFile")}
              </DropdownMenuItem>
              {editable && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={onRequestImportFile}>
                    <Upload className="mr-2 h-4 w-4" />
                    {t("whiteboard.importFile")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {onToggleDesktopFocusMode && (
            <MemoEditorFocusModeButton
              desktopFocusMode={desktopFocusMode}
              onToggleDesktopFocusMode={onToggleDesktopFocusMode}
            />
          )}
          {onOpenExecutionCenter && (
            <MemoEditorHeaderActions
              onOpenExecutionCenter={onOpenExecutionCenter}
              moreMenuItems={
                <>
                  <DropdownMenuItem
                    disabled={sceneLoading || exporting || !initialDoc}
                    onSelect={onExportPng}
                  >
                    {t("whiteboard.exportPng")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={sceneLoading || exporting || !initialDoc}
                    onSelect={onExportSvg}
                  >
                    {t("whiteboard.exportSvg")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={sceneLoading || !initialDoc}
                    onSelect={onExportFile}
                  >
                    {t("whiteboard.exportFile")}
                  </DropdownMenuItem>
                </>
              }
            />
          )}
        </div>
      </div>

      {(error || conflictMemo || !initialDoc) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-amber-50/70 px-4 py-1.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            {error ?? (conflictMemo ? t("whiteboard.conflict") : t("whiteboard.loadError"))}
          </span>
          <div className="flex items-center gap-2">
            {conflictMemo && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1 text-xs"
                onClick={onReloadFromConflict}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t("whiteboard.reload")}
              </Button>
            )}
            {!initialDoc && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() =>
                  downloadBlob(
                    new Blob([memo.contentMarkdown], { type: "text/markdown" }),
                    "whiteboard-source.md",
                  )
                }
              >
                {t("whiteboard.downloadSource")}
              </Button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
