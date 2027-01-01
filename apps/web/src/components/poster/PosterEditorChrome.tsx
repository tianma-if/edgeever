import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  Download,
  Grid3X3,
  Hand,
  ImagePlus,
  LoaderCircle,
  MousePointer2,
  PanelLeftClose,
  PanelRightClose,
  Pencil,
  RectangleHorizontal,
  Redo2,
  Save,
  ScanLine,
  Shapes,
  Type,
  Undo2,
} from "lucide-react";
import type { MemoDetail, PosterDocument } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { FontLoadStatus } from "@/lib/font-load-state";
import { PLATFORMS } from "@/lib/poster-design/templates";

type PosterPlatform = (typeof PLATFORMS)[number];
import { canRestorePosterDraft, type PosterDraft } from "@/lib/poster-save";
import { downloadBlob } from "@/lib/infographic-image-export";
import type { EdgeEverRepository } from "@/lib/repository";
import type { NotebookMoveOption } from "@/lib/app-helpers";
import { FontLoadFeedback } from "../FontLoadFeedback";
import { MemoEditorHeaderActions } from "../MemoEditorHeaderActions";
import { MemoEditorMetadataRow } from "../MemoEditorMetadataRow";
import {
  MemoEditorFocusModeButton,
  MemoEditorTopRowLeading,
} from "../MemoEditorTopRowLeading";
import {
  MEMO_EDITOR_METADATA_ROW_CLASS_NAME,
  MEMO_EDITOR_TOP_ROW_CLASS_NAME,
} from "../MemoEditorChromeDensity";
import { MemoTitleInput } from "../MemoTitleInput";
import { IconTooltip } from "../editor/EditorPaneChrome";
import { PosterTool } from "./PosterControls";

function renderToolButton(
  label: string,
  icon: ReactNode,
  onClick: () => void,
  disabled = false,
  active = false,
  text = false,
) {
  return (
    <PosterTool
      label={label}
      onClick={onClick}
      disabled={disabled}
      active={active}
      text={text}
    >
      {icon}
    </PosterTool>
  );
}

export type PosterEditorHeaderProps = {
  memo: MemoDetail;
  currentMemo: MemoDetail;
  initial: PosterDocument | null;
  document: PosterDocument;
  title: string;
  onTitleChange: (value: string) => void;
  tagsText: string;
  onTagsChange: (value: string) => void;
  editable: boolean;
  readOnly: boolean;
  saving: boolean;
  dirty: boolean;
  busy: boolean;
  canvasReady: boolean;
  toast: string;
  error: string | null;
  recovery: PosterDraft | null;
  templateFontsLoading: boolean;
  fontStatus: FontLoadStatus;
  repository: EdgeEverRepository;
  notebookOptions: NotebookMoveOption[];
  mobileNotebookPickerOpen: boolean;
  notebookUpdatePending: boolean;
  desktopFocusMode: boolean;
  onMobileNotebookPickerOpenChange: (open: boolean) => void;
  onNotebookChange: (notebookId: string) => void;
  onToggleDesktopFocusMode?: () => void;
  onOpenExecutionCenter?: () => void;
  onBack: () => void;
  onSave: () => void;
  onCopyImage: () => void;
  onOpenExport: () => void;
  onInsertInSource: () => void;
  onRetryCanvas: () => void;
  onRestoreDraft: (draft: PosterDraft) => void;
  onDismissRecovery: () => void;
  onSetError: (message: string | null) => void;
};

export function PosterEditorHeader({
  memo,
  currentMemo,
  initial,
  document,
  title,
  onTitleChange,
  tagsText,
  onTagsChange,
  editable,
  readOnly,
  saving,
  dirty,
  busy,
  canvasReady,
  toast,
  error,
  recovery,
  templateFontsLoading,
  fontStatus,
  repository,
  notebookOptions,
  mobileNotebookPickerOpen,
  notebookUpdatePending,
  desktopFocusMode,
  onMobileNotebookPickerOpenChange,
  onNotebookChange,
  onToggleDesktopFocusMode,
  onOpenExecutionCenter,
  onBack,
  onSave,
  onCopyImage,
  onOpenExport,
  onInsertInSource,
  onRetryCanvas,
  onRestoreDraft,
  onDismissRecovery,
  onSetError,
}: PosterEditorHeaderProps) {
  const { t } = useTranslation();
  return (
    <>
      <header data-mac-window-header="pane" className="shrink-0 border-b border-slate-200 bg-card">
        <div className={MEMO_EDITOR_TOP_ROW_CLASS_NAME}>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 px-4 sm:flex-nowrap">
            <MemoEditorTopRowLeading
              mobileBackButton={
                <IconTooltip label={t("poster.back")}>
                  <Button
                    className="lg:hidden"
                    variant="ghost"
                    size="icon"
                    aria-label={t("poster.back")}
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
                  placeholder={t("poster.name")}
                  ariaLabel={t("poster.title")}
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
              selectedNotebookId={currentMemo.notebookId}
              tagsText={tagsText}
              title={title}
              onMobileNotebookPickerOpenChange={onMobileNotebookPickerOpenChange}
              onTagsChange={onTagsChange}
              onNotebookChange={onNotebookChange}
            />
          </div>
          <div className="flex shrink-0 items-center gap-1 pr-2">
            <span
              role="status"
              className="hidden text-xs text-slate-500 sm:inline-flex"
            >
              {t(
                readOnly
                  ? "poster.readOnly"
                  : saving
                    ? "poster.saving"
                    : dirty
                      ? "poster.unsaved"
                      : "poster.saved",
              )}
            </span>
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
                  <DropdownMenuItem
                    disabled={!canvasReady || busy || !initial}
                    onClick={onOpenExport}
                  >
                    {t("poster.design.export")}
                  </DropdownMenuItem>
                }
              />
            )}
          </div>
        </div>
        <div className="flex min-h-9 items-center justify-end gap-2 overflow-x-auto px-4 py-0.5">
          {!initial && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadBlob(
                  new Blob([memo.contentMarkdown], { type: "text/markdown" }),
                  "poster-source.md",
                )
              }
            >
              {t("poster.design.downloadSource")}
            </Button>
          )}
          {toast && (
            <span role="status" className="text-xs text-foreground">
              {toast}
            </span>
          )}
          {document.sourceMemoId && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!editable || saving}
              onClick={onInsertInSource}
            >
              {t("poster.insertSource")}
            </Button>
          )}
          {renderToolButton(
            t("poster.save"),
            saving ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            ),
            onSave,
            !editable || saving,
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={!canvasReady || busy || !initial}
            onClick={onCopyImage}
          >
            <Copy className="h-3.5 w-3.5" />
            {t("poster.design.copyImage")}
          </Button>
          <Button
            size="sm"
            disabled={!canvasReady || busy || !initial}
            onClick={onOpenExport}
          >
            <Download className="h-3.5 w-3.5" />
            {t("poster.design.export")}
          </Button>
        </div>
      </header>
      <div className="shrink-0 px-4" data-template-font-status="">
        <FontLoadFeedback
          template
          status={templateFontsLoading ? "loading" : fontStatus}
          onRetry={onRetryCanvas}
        />
      </div>
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          <span className="flex-1">{error}</span>
          {renderToolButton(
            t("poster.retry"),
            <Redo2 className="h-3.5 w-3.5" />,
            () => {
              onSetError(null);
              onRetryCanvas();
            },
          )}
        </div>
      )}
      {recovery && (
        <div className="flex items-center gap-3 border-b bg-amber-50 px-4 py-2 text-xs">
          <span className="flex-1">{t("poster.recover")}</span>
          <Button
            size="sm"
            onClick={() => {
              if (!canRestorePosterDraft(recovery, currentMemo)) {
                onSetError(t("poster.remoteChanged"));
                return;
              }
              onRestoreDraft(recovery);
            }}
          >
            {t("poster.restore")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              downloadBlob(
                new Blob([JSON.stringify(recovery)], {
                  type: "application/json",
                }),
                "poster-draft.json",
              );
            }}
          >
            {t("poster.downloadDraft")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismissRecovery}>
            {t("poster.later")}
          </Button>
        </div>
      )}
    </>
  );
}

export type PosterEditorToolbarProps = {
  zh: boolean;
  editable: boolean;
  document: PosterDocument;
  platform?: PosterPlatform;
  zoom: number;
  fitZoom: number;
  selectedCount: number;
  leftOpen: boolean;
  rightOpen: boolean;
  tool: "select" | "hand" | "draw";
  brushColor: string;
  brushWidth: number;
  canUndo: boolean;
  canRedo: boolean;
  grid: boolean;
  snap: boolean;
  safeArea: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onOpenCanvasSettings: () => void;
  onChangePlatform: (id: string) => void;
  onSetZoom: (zoom: number, autoFit: boolean) => void;
  onAddHeading: () => void;
  onOpenAssets: () => void;
  onUploadImage: () => void;
  onSetTool: (tool: "select" | "hand" | "draw") => void;
  onSetBrushColor: (color: string) => void;
  onSetBrushWidth: (width: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleGrid: () => void;
  onToggleSnap: () => void;
  onToggleSafeArea: () => void;
};

export function PosterEditorToolbar({
  zh,
  editable,
  document,
  platform,
  zoom,
  fitZoom,
  selectedCount,
  leftOpen,
  rightOpen,
  tool,
  brushColor,
  brushWidth,
  canUndo,
  canRedo,
  grid,
  snap,
  safeArea,
  onToggleLeft,
  onToggleRight,
  onOpenCanvasSettings,
  onChangePlatform,
  onSetZoom,
  onAddHeading,
  onOpenAssets,
  onUploadImage,
  onSetTool,
  onSetBrushColor,
  onSetBrushWidth,
  onUndo,
  onRedo,
  onToggleGrid,
  onToggleSnap,
  onToggleSafeArea,
}: PosterEditorToolbarProps) {
  const { t } = useTranslation();
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 overflow-x-auto border-b px-3">
      {renderToolButton(
        t("poster.design.templates"),
        <PanelLeftClose className="h-4 w-4" />,
        onToggleLeft,
        false,
        leftOpen,
      )}
      <div className="mx-1 h-5 border-l" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="min-w-32 justify-between text-xs"
          >
            {platform
              ? zh
                ? platform.zh
                : platform.en
              : `${document.width} × ${document.height}`}
            <ChevronDown className="h-3 w-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {PLATFORMS.map((entry) => (
            <DropdownMenuItem
              key={entry.id}
              disabled={!editable}
              onSelect={() => onChangePlatform(entry.id)}
            >
              {zh ? entry.zh : entry.en}
              <span className="ml-auto pl-4 text-[10px] text-slate-400">
                {entry.width}×{entry.height}
              </span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onOpenCanvasSettings}>
            {t("poster.design.customSize")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="shrink-0 gap-1 tabular-nums"
            aria-label={t("poster.design.zoom")}
          >
            {Math.round(zoom * 100)}%
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel className="font-normal text-muted-foreground">
            {document.width} × {document.height} px
          </DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => onSetZoom(fitZoom, true)}>
            {t("poster.design.fit")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => onSetZoom(Math.max(0.1, zoom / 1.2), false)}
          >
            {t("poster.design.zoomOut")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => onSetZoom(Math.min(2, zoom * 1.2), false)}
          >
            {t("poster.design.zoomIn")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {[0.25, 0.5, 0.75, 1, 1.5, 2].map((value) => (
            <DropdownMenuItem
              key={value}
              onSelect={() => onSetZoom(value, false)}
            >
              {value * 100}%
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <p className="max-w-60 px-2 py-1.5 text-xs text-muted-foreground">
            {t(
              selectedCount
                ? "poster.design.selectionCount"
                : "poster.design.canvasHint",
              { count: selectedCount },
            )}
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="mx-1 h-5 border-l" />
      {renderToolButton(
        t("poster.text"),
        <Type className="h-4 w-4" />,
        onAddHeading,
        !editable,
        false,
        true,
      )}
      {renderToolButton(
        t("poster.design.shape"),
        <Shapes className="h-4 w-4" />,
        onOpenAssets,
        !editable,
        false,
        true,
      )}
      {renderToolButton(
        t("poster.image"),
        <ImagePlus className="h-4 w-4" />,
        onUploadImage,
        !editable,
        false,
        true,
      )}
      <div className="mx-1 h-5 border-l" />
      {renderToolButton(
        t("poster.design.select"),
        <MousePointer2 className="h-4 w-4" />,
        () => onSetTool("select"),
        !editable,
        tool === "select",
      )}
      {renderToolButton(
        t("poster.design.pan"),
        <Hand className="h-4 w-4" />,
        () => onSetTool("hand"),
        false,
        tool === "hand",
      )}
      {renderToolButton(
        t("poster.design.draw"),
        <Pencil className="h-4 w-4" />,
        () => onSetTool("draw"),
        !editable,
        tool === "draw",
      )}
      {tool === "draw" && (
        <>
          <input
            type="color"
            aria-label={t("poster.color")}
            value={brushColor}
            onChange={(event) => onSetBrushColor(event.target.value)}
            className="h-6 w-7"
          />
          <input
            type="range"
            aria-label={t("poster.design.strokeWidth")}
            min="1"
            max="80"
            value={brushWidth}
            onChange={(event) => onSetBrushWidth(Number(event.target.value))}
            className="w-20"
          />
        </>
      )}
      <div className="mx-1 h-5 border-l" />
      {renderToolButton(
        t("poster.undo"),
        <Undo2 className="h-4 w-4" />,
        onUndo,
        !editable || !canUndo,
      )}
      {renderToolButton(
        t("poster.redo"),
        <Redo2 className="h-4 w-4" />,
        onRedo,
        !editable || !canRedo,
      )}
      <div className="flex-1" />
      {renderToolButton(
        t("poster.design.grid"),
        <Grid3X3 className="h-4 w-4" />,
        onToggleGrid,
        false,
        grid,
      )}
      {renderToolButton(
        t("poster.design.snap"),
        <ScanLine className="h-4 w-4" />,
        onToggleSnap,
        false,
        snap,
      )}
      {renderToolButton(
        t("poster.design.safeArea"),
        <RectangleHorizontal className="h-4 w-4" />,
        onToggleSafeArea,
        false,
        safeArea,
      )}
      {renderToolButton(
        t("poster.properties"),
        <PanelRightClose className="h-4 w-4" />,
        onToggleRight,
        false,
        rightOpen,
      )}
    </div>
  );
}
