import type { MutableRefObject } from "react";
import * as m from "motion/react-m";
import {
  Check,
  ChevronLeft,
  CircleAlert,
  Copy,
  FileCode2,
  FileImage,
  History as HistoryIcon,
  LoaderCircle,
  Pencil,
  RefreshCw,
  RotateCcw,
  Share2,
  Trash2,
} from "lucide-react";
import type { MemoDetail } from "@edgeever/shared";
import { MemoTitleInput } from "@/components/MemoTitleInput";
import { MemoEditorHeaderActions } from "@/components/MemoEditorHeaderActions";
import { MemoEditorMetadataRow } from "@/components/MemoEditorMetadataRow";
import { MemoEditorFocusModeButton, MemoEditorTopRowLeading } from "@/components/MemoEditorTopRowLeading";
import { MemoEditorToolbarDivider } from "@/components/MemoEditorToolbarChrome";
import {
  MEMO_EDITOR_METADATA_ROW_CLASS_NAME,
  MEMO_EDITOR_TOP_ROW_CLASS_NAME,
} from "@/components/MemoEditorChromeDensity";
import { EditorNoteSearchBar } from "@/components/editor/EditorNoteSearchBar";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { NotebookMoveOption } from "@/lib/app-helpers";
import { isLocalMemoId } from "@/lib/local-mirror";
import { statusSettleMotion } from "@/lib/motion";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";

type DiagramEditorHeaderProps = {
  memo: MemoDetail;
  repository: EdgeEverRepository;
  selectedNotebookId: string;
  notebookOptions: NotebookMoveOption[];
  title: string;
  tagsText: string;
  kindLabel: string;
  readOnly: boolean;
  editorDirty: boolean;
  desktopFocusMode: boolean;
  titleStatusClearancePx: number;
  mobileNotebookSheetOpen: boolean;
  notebookUpdatePending: boolean;
  saving: boolean;
  saveStatus: "error" | "saving" | "unsaved" | "saved";
  saveLabel: string;
  saveStatusClassName: string;
  saveError: string | null;
  saveFailed: boolean;
  editSessionReady: boolean;
  searchOpen: boolean;
  searchInputRef: MutableRefObject<HTMLInputElement | null>;
  searchFocusRequestToken: number;
  searchQuery: string;
  searchMatchesLength: number;
  searchIndex: number;
  setHeaderTitleSlot: (node: HTMLDivElement | null) => void;
  setHeaderStatusCluster: (node: HTMLDivElement | null) => void;
  onTitleChange: (nextTitle: string) => void;
  onTagsChange: (nextTagsText: string) => void;
  onMobileNotebookSheetOpenChange: (open: boolean) => void;
  onNotebookChange: (notebookId: string) => void;
  onBackClick: () => void;
  onToggleDesktopFocusMode: () => void;
  onRetrySave: () => void;
  onOpenExecutionCenter: () => void;
  onOpenSearch: () => void;
  onCopyMemoId: () => void;
  onOpenHistory: () => void;
  onOpenShare: () => void;
  onExportDiagram: (format: "png" | "svg") => void;
  onSaveAsTemplate: () => void;
  onRestored: (memoId: string) => Promise<void>;
  onPermanentDeleted: (memoId: string) => Promise<void>;
  onDeleted: (memoId: string) => Promise<void>;
  onSearchQueryChange: (query: string) => void;
  onMoveSearchMatch: (direction: -1 | 1) => void;
  onCloseSearch: () => void;
  t: (key: string, options?: Record<string, unknown>) => string;
};

export const DiagramEditorHeader = ({
  memo,
  repository,
  selectedNotebookId,
  notebookOptions,
  title,
  tagsText,
  kindLabel,
  readOnly,
  desktopFocusMode,
  titleStatusClearancePx,
  mobileNotebookSheetOpen,
  notebookUpdatePending,
  saving,
  saveStatus,
  saveLabel,
  saveStatusClassName,
  saveError,
  saveFailed,
  editSessionReady,
  searchOpen,
  searchInputRef,
  searchFocusRequestToken,
  searchQuery,
  searchMatchesLength,
  searchIndex,
  setHeaderTitleSlot,
  setHeaderStatusCluster,
  onTitleChange,
  onTagsChange,
  onMobileNotebookSheetOpenChange,
  onNotebookChange,
  onBackClick,
  onToggleDesktopFocusMode,
  onRetrySave,
  onOpenExecutionCenter,
  onOpenSearch,
  onCopyMemoId,
  onOpenHistory,
  onOpenShare,
  onExportDiagram,
  onSaveAsTemplate,
  onRestored,
  onPermanentDeleted,
  onDeleted,
  onSearchQueryChange,
  onMoveSearchMatch,
  onCloseSearch,
  t,
}: DiagramEditorHeaderProps) => (
  <header data-mac-window-header="pane" className="shrink-0 border-b border-slate-200 bg-card">
    <div className={cn(MEMO_EDITOR_TOP_ROW_CLASS_NAME, "border-b-0")}>
      <div
        ref={setHeaderTitleSlot}
        className="min-w-0 w-full"
        style={titleStatusClearancePx > 0 ? { paddingRight: titleStatusClearancePx } : undefined}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-4 sm:flex-nowrap">
          <MemoEditorTopRowLeading
            mobileBackButton={(
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button className="lg:hidden" size="icon" variant="ghost" aria-label={t("diagram.back")} onClick={onBackClick}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("diagram.back")}</TooltipContent>
              </Tooltip>
            )}
            titleInput={(
              <MemoTitleInput
                className="w-full min-w-0 px-2"
                value={title}
                readOnly={readOnly}
                placeholder={kindLabel}
                ariaLabel={t("diagram.title")}
                onValueChange={onTitleChange}
              />
            )}
          />
          <MemoEditorMetadataRow
            rowClassName={MEMO_EDITOR_METADATA_ROW_CLASS_NAME}
            contentMarkdown={memo.contentMarkdown}
            disabled={readOnly}
            mobileNotebookPickerOpen={mobileNotebookSheetOpen}
            notebookOptions={notebookOptions}
            notebookUpdatePending={notebookUpdatePending || saving}
            repository={repository}
            selectedNotebookId={selectedNotebookId}
            tagsText={tagsText}
            title={title}
            onMobileNotebookPickerOpenChange={onMobileNotebookSheetOpenChange}
            onNotebookChange={onNotebookChange}
            onTagsChange={onTagsChange}
          />
        </div>
      </div>

      <div ref={setHeaderStatusCluster} data-desktop-header-right="absolute" className="absolute right-1 top-0 flex h-full shrink-0 items-center gap-1 sm:right-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <m.span
            key={`mobile-${saveStatus}`}
            className={cn(
              "inline-flex max-w-[5.5rem] truncate rounded-full px-2 py-1 text-xs font-medium sm:hidden",
              saveStatusClassName,
            )}
            role="status"
            aria-live="polite"
            aria-label={saveError ? `${saveLabel}. ${saveError}` : undefined}
            {...statusSettleMotion}
          >
            {saveLabel}
          </m.span>
          <m.span
            key={saveStatus}
            className={cn(
              "hidden items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium sm:inline-flex",
              saveStatusClassName,
            )}
            role="status"
            aria-live="polite"
            aria-label={saveError ? `${saveLabel}. ${saveError}` : undefined}
            {...statusSettleMotion}
          >
            {saveStatus === "error" ? (
              <CircleAlert className="h-3 w-3" aria-hidden="true" />
            ) : saveStatus === "saving" ? (
              <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : saveStatus === "unsaved" ? (
              <Pencil className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Check className="h-3 w-3" aria-hidden="true" />
            )}
            {saveLabel}
          </m.span>
        </div>
        <MemoEditorToolbarDivider className="mx-0.5 hidden h-4 sm:block" />
        <div className="flex items-center gap-0.5">
          <MemoEditorFocusModeButton
            desktopFocusMode={desktopFocusMode}
            onToggleDesktopFocusMode={onToggleDesktopFocusMode}
          />
          {!readOnly && saveFailed && (
            <Button variant="soft" size="sm" disabled={saving || !editSessionReady} onClick={onRetrySave}>
              <RefreshCw className="h-4 w-4" />
              {t("diagram.retrySave")}
            </Button>
          )}
          <MemoEditorHeaderActions
            moreMenuClassName="w-48"
            onOpenExecutionCenter={onOpenExecutionCenter}
            onSearch={onOpenSearch}
            moreMenuItems={(
              <>
                <DropdownMenuItem disabled={isLocalMemoId(memo.id)} onClick={onCopyMemoId}>
                  <Copy className="h-4 w-4 text-slate-500" />
                  {t(isLocalMemoId(memo.id) ? "editor.copyNoteIdAfterSync" : "editor.copyNoteId")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onOpenHistory}>
                  <HistoryIcon className="h-4 w-4 text-slate-500" />
                  {t("editor.versionHistory")}
                </DropdownMenuItem>
                {!readOnly && (
                  <DropdownMenuItem disabled={isLocalMemoId(memo.id)} onClick={onOpenShare}>
                    <Share2 className="h-4 w-4 text-slate-500" />
                    {t(isLocalMemoId(memo.id) ? "sharing.afterSync" : "sharing.action")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => onExportDiagram("png")}>
                  <FileImage className="h-4 w-4 text-slate-500" />
                  {t("diagram.exportPng")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onExportDiagram("svg")}>
                  <FileCode2 className="h-4 w-4 text-slate-500" />
                  {t("diagram.exportSvg")}
                </DropdownMenuItem>
                {!readOnly && (
                  <DropdownMenuItem onClick={onSaveAsTemplate}>
                    <Pencil className="h-4 w-4 text-slate-500" />
                    {t("templates.saveAsTemplate")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {readOnly ? (
                  <>
                    <DropdownMenuItem onClick={() => void onRestored(memo.id)}>
                      <RotateCcw className="h-4 w-4 text-slate-500" />
                      {t("editor.restoreMemo")}
                    </DropdownMenuItem>
                    <DropdownMenuItem className="text-rose-700 focus:text-rose-700" onClick={() => void onPermanentDeleted(memo.id)}>
                      <Trash2 className="h-4 w-4" />
                      {t("editor.deleteForever")}
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem className="text-rose-700 focus:text-rose-700" onClick={() => void onDeleted(memo.id)}>
                    <Trash2 className="h-4 w-4" />
                    {t("editor.deleteMemo")}
                  </DropdownMenuItem>
                )}
              </>
            )}
          />
        </div>
      </div>
    </div>

    {searchOpen ? (
      <EditorNoteSearchBar
        inputRef={searchInputRef}
        focusRequestToken={searchFocusRequestToken}
        query={searchQuery}
        replacement=""
        replaceOpen={false}
        readOnly
        matchCount={searchMatchesLength}
        matchLabel={searchQuery.trim() ? `${searchMatchesLength > 0 ? searchIndex + 1 : 0}/${searchMatchesLength}` : ""}
        onQueryChange={onSearchQueryChange}
        onReplacementChange={() => undefined}
        onMoveMatch={onMoveSearchMatch}
        onReplaceAll={() => undefined}
        onClose={onCloseSearch}
      />
    ) : null}
  </header>
);
