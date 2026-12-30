import { lazy, Suspense, type ComponentProps, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Editor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import * as m from "motion/react-m";
import {
  Check,
  ChevronLeft,
  CircleAlert,
  Globe,
  LoaderCircle,
  Lock,
  LockOpen,
  Mic,
  PanelTopOpen,
  Paperclip,
  Pencil,
  Share2,
  Table2,
  Type,
} from "lucide-react";
import { MobileReadingSize } from "./MobileReadingSize";
import type { MemoDetail, ResolvedNoteProse } from "@edgeever/shared";
import { MemoEditorMetadataRow } from "@/components/MemoEditorMetadataRow";
import { MemoEditorFocusModeButton, MemoEditorFocusWidthMenu, MemoEditorTopRowLeading } from "@/components/MemoEditorTopRowLeading";
import { MemoEditorToolbarDivider } from "@/components/MemoEditorToolbarChrome";
import {
  MEMO_EDITOR_METADATA_ROW_CLASS_NAME,
  MEMO_EDITOR_TOP_ROW_CLASS_NAME,
} from "@/components/MemoEditorChromeDensity";
import { MemoTitleInput } from "@/components/MemoTitleInput";
import { EditorOutlineDrawer } from "@/components/EditorOutline";
import { EditorToolbar, type EditorViewMode } from "@/components/EditorToolbar";
import { ConnectorProviderIcon } from "@/components/settings/ConnectorProviderIcon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  formatShortcutBinding,
  type DesktopFocusWidth,
  type NotebookMoveOption,
  type ShortcutSettings,
} from "@/lib/app-helpers";
import type { DesktopFocusWidthLayout } from "@/lib/editor-reading-gutter";
import { isLocalMemoId } from "@/lib/local-mirror";
import { updateMemoReadingStyle } from "@/lib/memo-reading-style";
import { statusSettleMotion } from "@/lib/motion";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";
import { IconTooltip } from "./EditorPaneChrome";
import { EditorPaneMoreMenu } from "./EditorPaneMoreMenu";
import { EditorSaveRecoveryBanner } from "./EditorSaveRecoveryBanner";
import { EditorVoiceRecorderBar } from "./EditorVoiceRecorderBar";
import type { WechatCopyState } from "./useEditorDocumentActions";
import type { EditorSavePhase } from "./useEditorSaveStatus";
import type { VoiceRecorderStatus, VoiceRecordingNoticeCode } from "./useEditorVoiceRecorder";
import type { VoiceRecordingErrorCode } from "./voice-recorder";

const EditorNoteSearchBar = lazy(() =>
  import("./EditorNoteSearchBar").then((module) => ({ default: module.EditorNoteSearchBar })),
);

type PluginTaskActions = ComponentProps<typeof EditorToolbar>["pluginTaskActions"];
type ConnectorProviderId = ComponentProps<typeof ConnectorProviderIcon>["providerId"];

type VoiceRecorderState = {
  status: VoiceRecorderStatus;
  elapsedSeconds: number;
  canPause: boolean;
  autoTranscribe: boolean;
  errorCode: VoiceRecordingErrorCode | null;
  noticeCode: VoiceRecordingNoticeCode | null;
  setAutoTranscribe: (value: boolean) => void;
  pauseRecording: () => void;
  resumeRecording: () => void;
  stopAndSaveRecording: () => void;
  cancelRecording: () => void;
  clearFeedback: () => void;
};

export type EditorPaneHeaderProps = {
  memo: MemoDetail;
  editor: Editor | null;
  repository: EdgeEverRepository;
  localDataScope: string;
  title: string;
  tagsText: string;
  currentMarkdownForAi: string;
  characterCount: number;
  readOnly: boolean;
  effectiveReadOnly: boolean;
  isTrashReadOnly: boolean;
  desktopFocusMode: boolean;
  desktopFocusWidth: DesktopFocusWidth;
  onToggleDesktopFocusMode: () => void;
  onChangeDesktopFocusWidth?: (width: DesktopFocusWidth) => void;
  focusWidthLayout: DesktopFocusWidthLayout;
  focusContentMaxWidth: string;
  isDesktopColumn: boolean;
  editorColumnMatchesArticle: boolean;
  editorScrollbarGutter: number;
  editorColumnWidth: number;
  titleStatusClearancePx: number;
  setHeaderTitleSlot: (node: HTMLDivElement | null) => void;
  setHeaderStatusCluster: (node: HTMLDivElement | null) => void;
  readingSize: ResolvedNoteProse["fontSize"];
  onReadingSizeChange: (value: ResolvedNoteProse["fontSize"]) => void;
  onFocusBody: () => boolean;
  titleInputRef: MutableRefObject<HTMLInputElement | null>;
  fileInputRef: MutableRefObject<HTMLInputElement | null>;
  editingMemoIdRef: MutableRefObject<string | null>;
  noteSearchInputRef: MutableRefObject<HTMLInputElement | null>;
  editorScrollContainer: HTMLDivElement | null;
  hasUnsavedChanges: boolean;
  saveState: EditorSavePhase;
  saveLabel: string;
  saveStateClassName: string;
  savedQuietly: boolean;
  saveStatusLabel: string;
  saveStatusReason: string | null;
  saveConflictReason: string | null;
  storageSaveError: boolean;
  saveMutationPending: boolean;
  conflictActionPending: "adopt" | "copy" | null;
  conflictActionMessage: string | null;
  imageUploadState: "idle" | "compressing" | "uploading" | "error";
  uploadProgressText: string | null;
  uploadConfirmedLabel: string | null;
  mobileStatusLabel: string;
  mobileStatusClassName: string;
  mobileDoneDisabled: boolean;
  mobileEditingActive: boolean;
  mobileToolbarOpen: boolean;
  setMobileToolbarOpen: Dispatch<SetStateAction<boolean>>;
  desktopToolbarVisible: boolean;
  onToggleDesktopToolbarVisible: () => void;
  mobileNotebookSheetOpen: boolean;
  setMobileNotebookSheetOpen: Dispatch<SetStateAction<boolean>>;
  notebookOptions: NotebookMoveOption[];
  notebookUpdatePending: boolean;
  rowTableLink?: { title: string; onOpen: () => void } | null;
  desktopReadingProtection: boolean;
  shortcutSettings: ShortcutSettings;
  showCompactDocumentOutline: boolean;
  editorIsHydratedForCurrentMemo: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  isMobileViewport: boolean;
  editorView: EditorViewMode;
  showMagazineCover: boolean;
  showChapterNavigation: boolean;
  readingStyleSaveError: string | null;
  setReadingStyleSaveError: Dispatch<SetStateAction<string | null>>;
  isMemoShared: boolean;
  canRecordVoice: boolean;
  isVoiceRecordingActive: boolean;
  voiceRecorder: VoiceRecorderState;
  primaryConnectorLink: { providerId: ConnectorProviderId } | null;
  memoConnectorLinksCount: number;
  connectorHasConflict: boolean;
  connectorHasLocalChanges: boolean;
  connectorButtonTooltip: string;
  phonePreviewOpen: boolean;
  wechatCopyState: WechatCopyState;
  sharedOwnerLabel: string | null;
  sharedNotebookName: string | null;
  noteSearchOpen: boolean;
  noteSearchFocusRequestToken: number;
  noteSearchQuery: string;
  noteSearchReplacement: string;
  noteSearchReplaceOpen: boolean;
  noteSearchRegexEnabled: boolean;
  noteSearchRegexInvalid: boolean;
  noteSearchMatchCount: number;
  noteSearchMatchLabel: string;
  setNoteSearchQuery: (query: string) => void;
  setNoteSearchReplacement: (replacement: string) => void;
  toggleNoteSearchRegex: () => void;
  moveNoteSearchMatch: (direction: 1 | -1) => void;
  replaceAllNoteSearchMatches: () => void;
  closeNoteSearch: () => void;
  openNoteSearch: () => void;
  openNoteReplace: () => void;
  externalLinkActive: boolean;
  pluginTaskActions: PluginTaskActions;
  pastedBookmarkPrompt: { memoId: string; url: string } | null;
  setPastedBookmarkPrompt: Dispatch<SetStateAction<{ memoId: string; url: string } | null>>;
  onTitleChange: (nextTitle: string) => void;
  onTagsChange: (nextTagsText: string) => void;
  onNotebookChange: (notebookId: string) => void;
  onOpenRowTableLink: () => void;
  onToggleDesktopReadingProtection: () => void;
  onOpenShare: () => void;
  onOpenConnectorPush: () => void;
  onOpenHistory: () => void;
  onOpenExecutionCenter: () => void;
  onMobileBack: () => void;
  onMobileDone: () => void;
  onInsertResourceFiles: (files: File[]) => void;
  onToggleVoiceRecording: () => void;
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
  onSelectEditorView: (view: EditorViewMode) => void;
  onMarkdownModeChange: () => void;
  onPickExternalLink: () => void;
  onPickNoteLink: () => void;
  onPickMathFormula: () => void;
  onInsertEmbeddedWhiteboard: () => void;
  onConvertPastedUrlToBookmarkCard: () => void;
  onAdoptCloudAndReload: () => void;
  onCopyLocalDraft: () => void;
  onRetrySave: () => void;
};

export const EditorPaneHeader = ({
  memo,
  editor,
  repository,
  localDataScope,
  title,
  tagsText,
  currentMarkdownForAi,
  characterCount,
  readOnly,
  effectiveReadOnly,
  isTrashReadOnly,
  desktopFocusMode,
  desktopFocusWidth,
  onToggleDesktopFocusMode,
  onChangeDesktopFocusWidth,
  focusWidthLayout,
  focusContentMaxWidth,
  isDesktopColumn,
  editorColumnMatchesArticle,
  editorScrollbarGutter,
  editorColumnWidth,
  titleStatusClearancePx,
  setHeaderTitleSlot,
  setHeaderStatusCluster,
  readingSize,
  onReadingSizeChange,
  onFocusBody,
  titleInputRef,
  fileInputRef,
  editingMemoIdRef,
  noteSearchInputRef,
  editorScrollContainer,
  hasUnsavedChanges,
  saveState,
  saveLabel,
  saveStateClassName,
  savedQuietly,
  saveStatusLabel,
  saveStatusReason,
  saveConflictReason,
  storageSaveError,
  saveMutationPending,
  conflictActionPending,
  conflictActionMessage,
  imageUploadState,
  uploadProgressText,
  uploadConfirmedLabel,
  mobileStatusLabel,
  mobileStatusClassName,
  mobileDoneDisabled,
  mobileEditingActive,
  mobileToolbarOpen,
  setMobileToolbarOpen,
  desktopToolbarVisible,
  onToggleDesktopToolbarVisible,
  mobileNotebookSheetOpen,
  setMobileNotebookSheetOpen,
  notebookOptions,
  notebookUpdatePending,
  rowTableLink,
  desktopReadingProtection,
  shortcutSettings,
  showCompactDocumentOutline,
  editorIsHydratedForCurrentMemo,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  isMobileViewport,
  editorView,
  showMagazineCover,
  showChapterNavigation,
  readingStyleSaveError,
  setReadingStyleSaveError,
  isMemoShared,
  canRecordVoice,
  isVoiceRecordingActive,
  voiceRecorder,
  primaryConnectorLink,
  memoConnectorLinksCount,
  connectorHasConflict,
  connectorHasLocalChanges,
  connectorButtonTooltip,
  phonePreviewOpen,
  wechatCopyState,
  sharedOwnerLabel,
  sharedNotebookName,
  noteSearchOpen,
  noteSearchFocusRequestToken,
  noteSearchQuery,
  noteSearchReplacement,
  noteSearchReplaceOpen,
  noteSearchRegexEnabled,
  noteSearchRegexInvalid,
  noteSearchMatchCount,
  noteSearchMatchLabel,
  setNoteSearchQuery,
  setNoteSearchReplacement,
  toggleNoteSearchRegex,
  moveNoteSearchMatch,
  replaceAllNoteSearchMatches,
  closeNoteSearch,
  openNoteSearch,
  openNoteReplace,
  externalLinkActive,
  pluginTaskActions,
  pastedBookmarkPrompt,
  setPastedBookmarkPrompt,
  onTitleChange,
  onTagsChange,
  onNotebookChange,
  onOpenRowTableLink,
  onToggleDesktopReadingProtection,
  onOpenShare,
  onOpenConnectorPush,
  onOpenHistory,
  onOpenExecutionCenter,
  onMobileBack,
  onMobileDone,
  onInsertResourceFiles,
  onToggleVoiceRecording,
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
  onSelectEditorView,
  onMarkdownModeChange,
  onPickExternalLink,
  onPickNoteLink,
  onPickMathFormula,
  onInsertEmbeddedWhiteboard,
  onConvertPastedUrlToBookmarkCard,
  onAdoptCloudAndReload,
  onCopyLocalDraft,
  onRetrySave,
}: EditorPaneHeaderProps) => {
  const { t } = useTranslation();
  const showReadingSize = isMobileViewport && !mobileEditingActive;

  return (
    <header className="relative shrink-0 border-b border-[var(--workspace-divider)] bg-transparent">
      <div className={MEMO_EDITOR_TOP_ROW_CLASS_NAME}>
        <div
          className={cn(
            "flex min-w-0 flex-1",
            desktopFocusMode && (focusWidthLayout.constrainRow ? "mx-auto w-full max-w-[1400px]" : "mx-auto w-full"),
          )}
          style={editorColumnMatchesArticle && editorScrollbarGutter > 0 ? { paddingRight: editorScrollbarGutter } : undefined}
        >
          <div
            ref={setHeaderTitleSlot}
            className={cn(
              "min-w-0 w-full",
              isDesktopColumn && desktopFocusMode && "mx-auto",
            )}
            style={{
              ...(isDesktopColumn && desktopFocusMode && focusContentMaxWidth !== "none"
                ? { maxWidth: focusContentMaxWidth }
                : {}),
              ...(titleStatusClearancePx > 0 ? { paddingRight: titleStatusClearancePx } : {}),
            }}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-4 sm:flex-nowrap">
              <MemoEditorTopRowLeading
                mobileBackButton={(
                  <Button
                    className="lg:hidden"
                    size="icon"
                    variant="ghost"
                    title={hasUnsavedChanges && !readOnly ? t("editor.saveAndBack") : t("editor.backToList")}
                    aria-label={hasUnsavedChanges && !readOnly ? t("editor.saveAndBack") : t("editor.backToList")}
                    disabled={mobileDoneDisabled}
                    onClick={onMobileBack}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                )}
                titleInput={(
                  <MemoTitleInput
                    ref={titleInputRef}
                    className="w-full min-w-0 px-2"
                    value={title}
                    readOnly={effectiveReadOnly}
                    onValueChange={onTitleChange}
                    onKeyDown={(event) => {
                      if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
                          event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
                      if ((event.key === "Tab" || event.key === "Enter") && onFocusBody()) event.preventDefault();
                    }}
                    placeholder={t("common.untitledMemo")}
                  />
                )}
              />
              <MemoEditorMetadataRow
                rowClassName={MEMO_EDITOR_METADATA_ROW_CLASS_NAME}
                contentMarkdown={currentMarkdownForAi}
                disabled={effectiveReadOnly}
                mobileNotebookPickerOpen={mobileNotebookSheetOpen}
                notebookOptions={notebookOptions}
                notebookUpdatePending={notebookUpdatePending || saveMutationPending}
                repository={repository}
                selectedNotebookId={memo.notebookId}
                tagsText={tagsText}
                title={title}
                onMobileNotebookPickerOpenChange={setMobileNotebookSheetOpen}
                onNotebookChange={onNotebookChange}
                onTagsChange={onTagsChange}
                densityKey={rowTableLink?.title ?? ""}
                trailingActions={(
                  <>
                    {rowTableLink ? (
                      <IconTooltip label={t("structuredTable.linkedTableTooltip", { name: rowTableLink.title })}>
                        <button
                          type="button"
                          data-testid="row-table-link"
                          className="edgeever-editor-row-table-link inline-flex h-7 max-w-[10rem] shrink-0 items-center gap-1 rounded-md border border-transparent bg-transparent px-2 text-xs font-medium text-slate-600 outline-none transition hover:border-slate-200 hover:bg-slate-50 hover:text-slate-900 focus-visible:border-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10"
                          aria-label={t("structuredTable.linkedTableTooltip", { name: rowTableLink.title })}
                          onClick={onOpenRowTableLink}
                        >
                          <Table2 className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                          <span className="edgeever-editor-row-table-label min-w-0 truncate">{rowTableLink.title}</span>
                        </button>
                      </IconTooltip>
                    ) : null}
                    {!readOnly && (
                      <IconTooltip label={`${t(desktopReadingProtection ? "editor.disableReadingProtection" : "editor.enableReadingProtection")} (${formatShortcutBinding(shortcutSettings.toggleReadingProtection)})`}>
                        <Button
                          className={cn(
                            "hidden h-7 w-7 shrink-0 sm:inline-flex",
                            desktopReadingProtection && "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-200 hover:text-slate-900",
                          )}
                          size="icon"
                          variant={desktopReadingProtection ? "soft" : "ghost"}
                          aria-label={`${t(desktopReadingProtection ? "editor.disableReadingProtection" : "editor.enableReadingProtection")} (${formatShortcutBinding(shortcutSettings.toggleReadingProtection)})`}
                          aria-pressed={desktopReadingProtection}
                          onClick={onToggleDesktopReadingProtection}
                        >
                          {desktopReadingProtection ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
                        </Button>
                      </IconTooltip>
                    )}
                  </>
                )}
              />
            </div>
          </div>
        </div>

        <div ref={setHeaderStatusCluster} className="absolute right-1 top-0 flex h-full shrink-0 items-center gap-1 sm:right-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="hidden shrink-0 whitespace-nowrap text-xs tabular-nums text-slate-400 sm:inline">
              {t("editor.characterCount", { count: characterCount })}
            </span>
            {(imageUploadState !== "idle" || Boolean(uploadConfirmedLabel)) && (
              <span
                className={cn(
                  "hidden rounded-md px-2 py-1 text-xs font-medium md:inline-flex",
                  imageUploadState === "error"
                    ? "bg-rose-50 text-rose-700"
                    : imageUploadState === "idle" && uploadConfirmedLabel
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-700",
                )}
              >
                {imageUploadState === "error"
                  ? t("editor.uploadState.fileFailed")
                  : imageUploadState === "compressing"
                    ? t("editor.uploadState.imageCompressing")
                    : imageUploadState === "uploading"
                      ? uploadProgressText ?? t("editor.uploadState.fileUploading")
                      : uploadConfirmedLabel}
              </span>
            )}
            <IconTooltip label={saveStatusReason ? `${saveStatusLabel}. ${saveStatusReason}` : saveStatusLabel}>
              <m.span
                key={`${saveState}-${String(hasUnsavedChanges)}`}
                tabIndex={0}
                className={cn(
                  "hidden items-center gap-1 rounded-md text-xs font-medium sm:inline-flex",
                  savedQuietly ? "px-1 text-slate-400" : cn("px-1.5 py-0.5", saveStateClassName),
                )}
                role="status"
                aria-live="polite"
                aria-label={saveStatusReason ? `${saveStatusLabel}. ${saveStatusReason}` : saveStatusLabel}
                {...statusSettleMotion}
              >
                {saveState === "saving" ? (
                  <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : saveState === "error" || saveState === "conflict" || saveState === "queued" ? (
                  <CircleAlert className="h-3 w-3" aria-hidden="true" />
                ) : hasUnsavedChanges ? (
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Check className="h-3 w-3" aria-hidden="true" />
                )}
                {savedQuietly ? null : saveLabel}
              </m.span>
            </IconTooltip>
            <IconTooltip label={saveStatusReason ? `${mobileStatusLabel}. ${saveStatusReason}` : mobileStatusLabel}>
              <m.span
                key={`${imageUploadState}-${saveState}-${String(hasUnsavedChanges)}`}
                tabIndex={0}
                className={cn("inline-flex max-w-[5.5rem] truncate rounded-full px-2 py-1 text-xs font-medium sm:hidden", mobileStatusClassName)}
                role="status"
                aria-live="polite"
                aria-label={saveStatusReason ? `${mobileStatusLabel}. ${saveStatusReason}` : mobileStatusLabel}
                {...statusSettleMotion}
              >
                {mobileStatusLabel}
              </m.span>
            </IconTooltip>
          </div>
          <MemoEditorToolbarDivider className="mx-0.5 hidden h-4 sm:block" />
          <div className="flex items-center gap-0.5">
            {showCompactDocumentOutline && memo && editorIsHydratedForCurrentMemo && (
              <EditorOutlineDrawer
                key={`drawer-${memo.id}`}
                memoId={memo.id}
                editingMemoIdRef={editingMemoIdRef}
                editor={editor}
                scrollContainer={editorScrollContainer}
              />
            )}
            {(!readOnly || showReadingSize) && !useMarkdownSourceEditor && !useMobilePlainTextEditor && (
              <DropdownMenu>
                <IconTooltip label={t("editor.readingStyle")}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      className={cn(
                        "h-8 w-8 text-slate-500",
                        (showMagazineCover || showChapterNavigation) && "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-200",
                      )}
                      size="icon"
                      variant="ghost"
                      type="button"
                      aria-label={t("editor.readingStyle")}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.85"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-4 w-4"
                        aria-hidden="true"
                      >
                        <rect
                          x="3"
                          y="3"
                          width="18"
                          height="9.5"
                          rx="2"
                          fill={showMagazineCover ? "currentColor" : "none"}
                          fillOpacity={showMagazineCover ? "0.16" : undefined}
                        />
                        <path d="M7 7.75h6" />
                        <rect
                          x="3"
                          y="15.5"
                          width="7.5"
                          height="5.5"
                          rx="1.5"
                          fill={showChapterNavigation ? "currentColor" : "none"}
                          fillOpacity={showChapterNavigation ? "0.16" : undefined}
                        />
                        <rect
                          x="13.5"
                          y="15.5"
                          width="7.5"
                          height="5.5"
                          rx="1.5"
                          fill={showChapterNavigation ? "currentColor" : "none"}
                          fillOpacity={showChapterNavigation ? "0.16" : undefined}
                        />
                      </svg>
                    </Button>
                  </DropdownMenuTrigger>
                </IconTooltip>
                <DropdownMenuContent align="end" className="min-w-36">
                  {showReadingSize && (
                    <MobileReadingSize size={readingSize} onChange={onReadingSizeChange} />
                  )}
                  {!readOnly && (
                    <>
                      <DropdownMenuCheckboxItem
                        checked={showMagazineCover}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={(checked) => {
                          const saved = updateMemoReadingStyle(localDataScope, memo.id, { showMagazineCover: checked });
                          setReadingStyleSaveError(saved ? null : memo.id);
                        }}
                      >
                        {t("editor.magazineCover")}
                      </DropdownMenuCheckboxItem>
                      <DropdownMenuCheckboxItem
                        checked={showChapterNavigation}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={(checked) => {
                          const saved = updateMemoReadingStyle(localDataScope, memo.id, { showChapterNavigation: checked });
                          setReadingStyleSaveError(saved ? null : memo.id);
                        }}
                      >
                        {t("editor.chapterNavigation")}
                      </DropdownMenuCheckboxItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <MemoEditorFocusModeButton
              desktopFocusMode={desktopFocusMode}
              onToggleDesktopFocusMode={onToggleDesktopFocusMode}
            />
            {desktopFocusMode && onChangeDesktopFocusWidth && (
              <MemoEditorFocusWidthMenu
                value={desktopFocusWidth}
                onChange={onChangeDesktopFocusWidth}
              />
            )}
            {!readOnly && editorColumnWidth >= 960 && (!mobileEditingActive || isMemoShared) && (
              <IconTooltip label={t(isLocalMemoId(memo.id) ? "sharing.afterSync" : isMemoShared ? "sharing.manage" : "sharing.action")}>
                <Button
                  className="h-8 w-8 text-slate-500"
                  size="icon"
                  variant="ghost"
                  type="button"
                  aria-pressed={isMemoShared}
                  aria-label={t(isLocalMemoId(memo.id) ? "sharing.afterSync" : isMemoShared ? "sharing.manage" : "sharing.action")}
                  disabled={isLocalMemoId(memo.id)}
                  onClick={onOpenShare}
                >
                  {isMemoShared ? <Globe className="h-4 w-4" aria-hidden="true" /> : <Share2 className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </IconTooltip>
            )}
            {mobileEditingActive && !readOnly && (
              <button
                className="inline-flex h-8 items-center justify-center rounded-full bg-slate-700 px-3 text-xs font-semibold text-slate-50 transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 sm:hidden"
                type="button"
                disabled={mobileDoneDisabled}
                onClick={onMobileDone}
              >
                {saveMutationPending ? t("editor.saveState.saving") : t("editor.done")}
              </button>
            )}
            <input
              ref={fileInputRef}
              className="hidden"
              type="file"
              multiple
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                onInsertResourceFiles(files);
              }}
            />
            {mobileEditingActive && !readOnly && !useMobilePlainTextEditor && (
              <Button
                className="sm:hidden"
                size="icon"
                variant="ghost"
                title={t("editor.uploadAttachment")}
                aria-label={t("editor.uploadAttachment")}
                disabled={mobileDoneDisabled || effectiveReadOnly}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
            )}
            {mobileEditingActive && canRecordVoice && (
              <Button
                className="sm:hidden"
                size="icon"
                variant={isVoiceRecordingActive ? "soft" : "ghost"}
                title={isVoiceRecordingActive ? t("voiceRecorder.stopAndInsert") : t("editorToolbar.voiceRecording")}
                aria-label={isVoiceRecordingActive ? t("voiceRecorder.stopAndInsert") : t("editorToolbar.voiceRecording")}
                aria-pressed={isVoiceRecordingActive}
                disabled={mobileDoneDisabled || effectiveReadOnly || voiceRecorder.status === "saving"}
                onClick={onToggleVoiceRecording}
              >
                <Mic className={cn("h-4 w-4", isVoiceRecordingActive && "text-rose-600")} />
              </Button>
            )}
            {mobileEditingActive && !readOnly && (
              <Button
                className="sm:hidden"
                size="icon"
                variant={mobileToolbarOpen ? "soft" : "ghost"}
                title={mobileToolbarOpen ? t("editor.collapseFormat") : t("editor.format")}
                aria-label={mobileToolbarOpen ? t("editor.collapseFormat") : t("editor.format")}
                aria-pressed={mobileToolbarOpen}
                disabled={effectiveReadOnly}
                onClick={() => setMobileToolbarOpen((open) => !open)}
              >
                <Type className="h-4 w-4" />
              </Button>
            )}
            {!readOnly && primaryConnectorLink ? (
              <IconTooltip
                side="bottom"
                label={connectorButtonTooltip}
              >
                <Button
                  type="button"
                  size={memoConnectorLinksCount > 1 ? "sm" : "icon"}
                  variant="ghost"
                  className={cn(
                    "relative h-8 text-slate-600 hover:text-slate-950",
                    memoConnectorLinksCount > 1 ? "gap-1 px-1.5" : "w-8",
                    connectorHasConflict && "bg-rose-50/80 text-rose-700 hover:bg-rose-100 hover:text-rose-800",
                  )}
                  aria-label={connectorButtonTooltip}
                  onClick={onOpenConnectorPush}
                >
                  <span className="relative inline-flex shrink-0 items-center justify-center">
                    <ConnectorProviderIcon providerId={primaryConnectorLink.providerId} className="size-4" />
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-card",
                        connectorHasConflict
                          ? "bg-rose-500"
                          : connectorHasLocalChanges
                            ? "bg-amber-500"
                            : "bg-emerald-500",
                      )}
                    />
                  </span>
                  {memoConnectorLinksCount > 1 ? (
                    <span className="rounded bg-slate-200/80 px-1 text-[10px] font-semibold text-slate-700">
                      +{memoConnectorLinksCount - 1}
                    </span>
                  ) : null}
                </Button>
              </IconTooltip>
            ) : null}
            <EditorPaneMoreMenu
              memo={memo}
              editor={editor}
              readOnly={readOnly}
              effectiveReadOnly={effectiveReadOnly}
              isTrashReadOnly={isTrashReadOnly}
              mobileEditingActive={mobileEditingActive}
              isMobileViewport={isMobileViewport}
              useMobilePlainTextEditor={useMobilePlainTextEditor}
              useMarkdownSourceEditor={useMarkdownSourceEditor}
              hasUnsavedChanges={hasUnsavedChanges}
              saveState={saveState}
              saveMutationPending={saveMutationPending}
              isMemoShared={isMemoShared}
              phonePreviewOpen={phonePreviewOpen}
              wechatCopyState={wechatCopyState}
              onOpenExecutionCenter={onOpenExecutionCenter}
              onOpenNoteSearch={openNoteSearch}
              onOpenNoteReplace={openNoteReplace}
              onOpenHistory={onOpenHistory}
              onOpenConnectorPush={onOpenConnectorPush}
              onOpenShare={onOpenShare}
              onCreatePoster={onCreatePoster}
              onTogglePhonePreview={onTogglePhonePreview}
              onCopyToWeChat={onCopyToWeChat}
              onCopyMemoId={onCopyMemoId}
              onCopyMarkdown={onCopyMarkdown}
              onCopySelectedMarkdown={onCopySelectedMarkdown}
              hasSelectionInMoreMenu={hasSelectionInMoreMenu}
              onDuplicateMemo={onDuplicateMemo}
              onOpenInNewWindow={onOpenInNewWindow}
              onExportMarkdown={onExportMarkdown}
              onExportHtml={onExportHtml}
              onExportPdf={onExportPdf}
              onOpenImageShare={onOpenImageShare}
              onMoreMenuOpenChange={onMoreMenuOpenChange}
              onRestoreMemo={onRestoreMemo}
              onPermanentDeleteMemo={onPermanentDeleteMemo}
              onSaveAsTemplate={onSaveAsTemplate}
              onDeleteMemo={onDeleteMemo}
            />
          </div>
        </div>
      </div>

      {sharedOwnerLabel && !isTrashReadOnly ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-1.5 text-xs text-slate-600">
          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
            {t("sharing.internalReadOnlyBadge")}
          </span>
          <span className="font-medium text-slate-800">
            {t("sharing.sharedWithMeOwner", { owner: sharedOwnerLabel })}
          </span>
          {sharedNotebookName ? (
            <span className="text-slate-500">· {sharedNotebookName}</span>
          ) : null}
          <span className="text-slate-500">· {t("sharing.sharedWithMeReadOnlyHint")}</span>
        </div>
      ) : null}
      {noteSearchOpen ? (
        <Suspense fallback={null}>
          <EditorNoteSearchBar
            inputRef={noteSearchInputRef}
            focusRequestToken={noteSearchFocusRequestToken}
            query={noteSearchQuery}
            replacement={noteSearchReplacement}
            replaceOpen={noteSearchReplaceOpen}
            readOnly={effectiveReadOnly}
            regexEnabled={noteSearchRegexEnabled}
            regexInvalid={noteSearchRegexInvalid}
            matchCount={noteSearchMatchCount}
            matchLabel={noteSearchMatchLabel}
            onQueryChange={setNoteSearchQuery}
            onReplacementChange={setNoteSearchReplacement}
            onToggleRegex={toggleNoteSearchRegex}
            onMoveMatch={moveNoteSearchMatch}
            onReplaceAll={replaceAllNoteSearchMatches}
            onClose={closeNoteSearch}
          />
        </Suspense>
      ) : null}
      {((!isMobileViewport && desktopToolbarVisible) || (isMobileViewport && mobileToolbarOpen && !useMobilePlainTextEditor)) && (
        <EditorToolbar
          editor={editor}
          readOnly={effectiveReadOnly}
          viewSwitchDisabled={readOnly}
          markdownMode={useMarkdownSourceEditor}
          editorView={editorView}
          onEditorViewChange={isMobileViewport ? undefined : onSelectEditorView}
          onMarkdownModeChange={onMarkdownModeChange}
          markdownModeShortcut={shortcutSettings.toggleEditorMode}
          onPickAttachment={() => fileInputRef.current?.click()}
          onRecordAudio={canRecordVoice ? onToggleVoiceRecording : undefined}
          recordingAudio={isVoiceRecordingActive}
          onPickExternalLink={onPickExternalLink}
          externalLinkActive={externalLinkActive}
          onPickNoteLink={onPickNoteLink}
          onPickMathFormula={onPickMathFormula}
          onInsertEmbeddedWhiteboard={onInsertEmbeddedWhiteboard}
          pluginTaskActions={pluginTaskActions}
          onCollapseToolbar={!isMobileViewport && !readOnly ? onToggleDesktopToolbarVisible : undefined}
        />
      )}
      {readingStyleSaveError === memo.id && (
        <p role="alert" className="px-4 py-2 text-xs text-rose-700 dark:text-rose-300">
          {t("editor.readingStyleSaveFailed")}
        </p>
      )}
      {pastedBookmarkPrompt && pastedBookmarkPrompt.memoId === memo.id && !effectiveReadOnly && !useMarkdownSourceEditor && !useMobilePlainTextEditor ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-4 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
        >
          <span className="truncate">{t("bookmarkCard.pastePrompt")}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              onClick={onConvertPastedUrlToBookmarkCard}
            >
              {t("bookmarkCard.convertAction")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-slate-500"
              onClick={() => setPastedBookmarkPrompt(null)}
            >
              {t("common.close")}
            </Button>
          </div>
        </div>
      ) : null}
      <EditorVoiceRecorderBar
        status={voiceRecorder.status}
        elapsedSeconds={voiceRecorder.elapsedSeconds}
        canPause={voiceRecorder.canPause}
        autoTranscribe={voiceRecorder.autoTranscribe}
        errorCode={voiceRecorder.errorCode}
        noticeCode={voiceRecorder.noticeCode}
        onAutoTranscribeChange={voiceRecorder.setAutoTranscribe}
        onPause={voiceRecorder.pauseRecording}
        onResume={voiceRecorder.resumeRecording}
        onStopAndSave={voiceRecorder.stopAndSaveRecording}
        onCancel={voiceRecorder.cancelRecording}
        onDismissFeedback={voiceRecorder.clearFeedback}
      />
      <EditorSaveRecoveryBanner
        saveState={saveState}
        conflictReason={saveConflictReason}
        storageSaveError={storageSaveError}
        savePending={saveMutationPending}
        actionPending={conflictActionPending}
        actionMessage={conflictActionMessage}
        onAdoptCloud={onAdoptCloudAndReload}
        onCopyDraft={onCopyLocalDraft}
        onRetry={onRetrySave}
      />
      {!isMobileViewport && !readOnly && !desktopToolbarVisible && (
        <div className="pointer-events-none absolute right-2 top-full z-20 mt-0.5 hidden sm:flex">
          <IconTooltip side="left" label={t("editor.expandToolbar")}>
            <button
              type="button"
              data-editor-toolbar-toggle="expand"
              aria-expanded={false}
              aria-label={t("editor.expandToolbar")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onToggleDesktopToolbarVisible}
              className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:bg-slate-100 focus-visible:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <PanelTopOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          </IconTooltip>
        </div>
      )}
    </header>
  );
};
