import {
  lazy,
  Suspense,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type RefObject,
} from "react";
import { EditorContent, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useTranslation } from "react-i18next";
import {
  MEMO_CONTENT_STYLE,
  noteProseCssVariables,
  noteProseStyleCssVariables,
  type MemoDetail,
  type ResolvedNoteProse,
} from "@edgeever/shared";
import { DeferredToolLoading } from "@/components/DeferredToolLoading";
import { EditorOutline } from "@/components/EditorOutline";
import { EditorTableContextMenu } from "@/components/EditorTableContextMenu";
import {
  MEMO_EDITOR_READING_GUTTER_CLASS_NAME,
  MEMO_EDITOR_READING_GUTTER_PROPERTIES_CLASS_NAME,
} from "@/components/MemoEditorChromeDensity";
import { formatShortcutBinding, getEditableMemoTitle, type ShortcutSettings } from "@/lib/app-helpers";
import { CodeCollapseMinLinesContext } from "@/lib/code-collapse-min-lines";
import { sanitizeAndScopeCss } from "@/lib/css-sandbox";
import { EDITOR_COMPACT_READING_GUTTER } from "@/lib/editor-reading-gutter";
import { DEFAULT_FOCUS_ZOOM, formatFocusZoomPercent } from "@/lib/focus-mode-zoom";
import { noteCoverTagCssVariables } from "@/lib/note-cover-tags";
import type { useNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import type { useMarkdownTheme } from "@/components/ThemeProvider";
import { cn, parseTagsText } from "@/lib/utils";
import { EDITOR_CONTENT_MAX_WIDTH } from "@/lib/workspace-ui";
import { AttachmentTranscriptContext, type AttachmentTranscriptContextValue } from "./AttachmentTranscriptContext";
import { DetailsRailTooltip } from "./DetailsRailTooltip";
import { EditorMagazineHeader } from "./EditorMagazineHeader";
import { MarkdownLivePreview } from "./MarkdownLivePreview";
import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";
import { SelectionAiActions } from "./SelectionAiActions";
import type { useAiBubbleMenu } from "./useAiBubbleMenu";
import {
  handleResourceFileDrop,
  isEditorReady,
  type MobilePlainTextElement,
} from "./editor-pane-helpers";

const EditorPhonePreview = lazy(() =>
  import("@/components/EditorPhonePreview").then((module) => ({ default: module.EditorPhonePreview })),
);
const MarkdownSourceEditor = lazy(() =>
  import("./MarkdownSourceEditor").then((module) => ({ default: module.MarkdownSourceEditor })),
);

type MarkdownAiMenuPosition = {
  top: number;
  left: number;
  below?: boolean;
} | null;

type EditorPaneCanvasProps = {
  memo: MemoDetail;
  editor: Editor;
  title: string;
  tagsText: string;
  noteProse: ResolvedNoteProse;
  noteProseStyle: ReturnType<typeof useNoteProseStylePreference>;
  showMagazineCover: boolean;
  showChapterNavigation: boolean;
  desktopFocusMode: boolean;
  focusZoom: number;
  focusZoomVisible: boolean;
  focusWidthLayout: { constrainRow: boolean };
  focusContentMaxWidth: string;
  isDesktopColumn: boolean;
  isMobileViewport: boolean;
  effectiveReadOnly: boolean;
  useMobilePlainTextEditor: boolean;
  useMarkdownSourceEditor: boolean;
  editorPaneTight: boolean;
  compactEditorReadingGutter: boolean;
  editorScrollbarGutter: number;
  setEditorScrollContainerRef: (element: HTMLDivElement | null) => void;
  editorScrollContainer: HTMLDivElement | null;
  editorCanvasInteractionVersionRef: MutableRefObject<number>;
  insertResourceFiles: (files: File[], insertPos?: number) => boolean;
  mobileTextAreaRef: MutableRefObject<MobilePlainTextElement | null>;
  mobilePlainText: string;
  spellcheckEnabled: boolean;
  onMobileClipboardInput: () => Promise<void>;
  onMobilePromptInput: () => void;
  markdownMenuAnchorRef: RefObject<HTMLDivElement | null>;
  richTableEditBlocked: boolean;
  markdownSourceEditorRef: MutableRefObject<MarkdownSourceEditorRef | null>;
  editorInstanceKey: string | null;
  noteSearchHighlightQuery: string;
  noteSearchHighlightIndex: number;
  noteSearchHighlightRegex: boolean;
  markdownSource: string;
  markdownPreviewOpen: boolean;
  onMarkdownSourceChange: (value: string) => void;
  onUploadMarkdownPasteFiles: (files: File[]) => Promise<string>;
  markdownTheme: ReturnType<typeof useMarkdownTheme>["markdownTheme"];
  onOpenAiAssistant: () => void;
  onOpenExternalLinkDialog: () => void;
  onSyncMarkdownAiMenu: () => void;
  onMarkdownSourceReady: () => void;
  markdownAiMenu: MarkdownAiMenuPosition;
  onRequestSelectionAi: (mode: "explain" | "translate" | "ask") => void;
  onCopySelectedMarkdown: () => void;
  onEditorClickCapture: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onEditorMouseOver: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onEditorMouseOut: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onEditorFocusCapture: (event: ReactFocusEvent<HTMLDivElement>) => void;
  onEditorBlurCapture: (event: ReactFocusEvent<HTMLDivElement>) => void;
  aiBubbleMenu: ReturnType<typeof useAiBubbleMenu>;
  attachmentTranscriptContext: AttachmentTranscriptContextValue;
  phonePreviewOpen: boolean;
  showDocumentOutline: boolean;
  editorIsHydratedForCurrentMemo: boolean;
  editingMemoIdRef: MutableRefObject<string | null>;
  setOutlineContent: (element: HTMLElement | null) => void;
  collapsedOutlineAnchor: HTMLDivElement | null;
  setCollapsedOutlineAnchor: (element: HTMLDivElement | null) => void;
  editorOutlineCollapsed: boolean;
  shortcutSettings: ShortcutSettings;
  onEditorOutlineCollapsedChange: (collapsed: boolean) => void;
};

export const EditorPaneCanvas = ({
  memo,
  editor,
  title,
  tagsText,
  noteProse,
  noteProseStyle,
  showMagazineCover,
  showChapterNavigation,
  desktopFocusMode,
  focusZoom,
  focusZoomVisible,
  focusWidthLayout,
  focusContentMaxWidth,
  isDesktopColumn,
  isMobileViewport,
  effectiveReadOnly,
  useMobilePlainTextEditor,
  useMarkdownSourceEditor,
  editorPaneTight,
  compactEditorReadingGutter,
  editorScrollbarGutter,
  setEditorScrollContainerRef,
  editorScrollContainer,
  editorCanvasInteractionVersionRef,
  insertResourceFiles,
  mobileTextAreaRef,
  mobilePlainText,
  spellcheckEnabled,
  onMobileClipboardInput,
  onMobilePromptInput,
  markdownMenuAnchorRef,
  richTableEditBlocked,
  markdownSourceEditorRef,
  editorInstanceKey,
  noteSearchHighlightQuery,
  noteSearchHighlightIndex,
  noteSearchHighlightRegex,
  markdownSource,
  markdownPreviewOpen,
  onMarkdownSourceChange,
  onUploadMarkdownPasteFiles,
  markdownTheme,
  onOpenAiAssistant,
  onOpenExternalLinkDialog,
  onSyncMarkdownAiMenu,
  onMarkdownSourceReady,
  markdownAiMenu,
  onRequestSelectionAi,
  onCopySelectedMarkdown,
  onEditorClickCapture,
  onEditorMouseOver,
  onEditorMouseOut,
  onEditorFocusCapture,
  onEditorBlurCapture,
  aiBubbleMenu,
  attachmentTranscriptContext,
  phonePreviewOpen,
  showDocumentOutline,
  editorIsHydratedForCurrentMemo,
  editingMemoIdRef,
  setOutlineContent,
  collapsedOutlineAnchor,
  setCollapsedOutlineAnchor,
  editorOutlineCollapsed,
  shortcutSettings,
  onEditorOutlineCollapsedChange,
}: EditorPaneCanvasProps) => {
  const { t } = useTranslation();

  return (
    <div className="relative min-h-0 min-w-0 flex-1">
      {desktopFocusMode && focusZoomVisible && (
        <div
          className="pointer-events-none absolute right-5 top-3 z-30 rounded-full border border-slate-200/90 bg-card/95 px-3 py-1 text-xs font-semibold tabular-nums text-slate-700 shadow-sm backdrop-blur-sm dark:border-slate-700 dark:text-slate-200"
          role="status"
          aria-live="polite"
          data-focus-zoom-indicator=""
        >
          {formatFocusZoomPercent(focusZoom)}
        </div>
      )}
      <div
        ref={setEditorScrollContainerRef}
        onDragOver={(event) => {
          if (useMobilePlainTextEditor || useMarkdownSourceEditor || effectiveReadOnly ||
            !isEditorReady(editor) || !editor.isEditable || editor.view.dragging ||
            !Array.from(event.dataTransfer.types).includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
          if (useMobilePlainTextEditor || useMarkdownSourceEditor || effectiveReadOnly ||
            !isEditorReady(editor)) return;
          // Bubble phase preserves node handlers; a handled drop is ignored by
          // the shared helper so each file is inserted only once.
          handleResourceFileDrop(editor.view, event.nativeEvent, insertResourceFiles);
        }}
        data-editor-theme="default"
        data-note-palette={noteProse.palette}
        data-note-heading-style={noteProseStyle.headingStyle}
        data-note-quote-style={noteProseStyle.quoteStyle}
        data-note-emphasis-style={noteProseStyle.emphasisStyle}
        data-code-collapse-style={noteProse.codeCollapseStyle}
        data-note-magazine-cover={showMagazineCover ? "true" : "false"}
        data-note-chapter-navigation={showChapterNavigation ? "true" : "false"}
        data-note-tags={JSON.stringify(parseTagsText(tagsText))}
        data-note-title={title || getEditableMemoTitle(memo?.title)}
        style={{
          ...noteCoverTagCssVariables(parseTagsText(tagsText)),
          ...noteProseCssVariables(noteProse),
          ...noteProseStyleCssVariables(noteProseStyle),
          "--memo-content-divider-spacing": `${MEMO_CONTENT_STYLE.divider.marginVertical}px`,
        } as CSSProperties}
        className={cn(
          "edgeever-editor relative h-full min-h-0 bg-transparent",
          MEMO_EDITOR_READING_GUTTER_PROPERTIES_CLASS_NAME,
          useMobilePlainTextEditor
            ? "overflow-visible"
            : useMarkdownSourceEditor
              // Source mode: fill the pane and scroll inside the textarea (not a 300px card).
              ? "flex flex-col overflow-hidden"
              : "overscroll-y-contain overflow-y-auto lg:[scrollbar-gutter:stable_both-edges]",
        )}
      >
        {noteProse.customCss.trim() ? (
          <style
            data-theme-custom-css
            data-original-css={noteProse.customCss}
            dangerouslySetInnerHTML={{ __html: sanitizeAndScopeCss(noteProse.customCss) }}
          />
        ) : null}
        <div
          onPointerDownCapture={() => { editorCanvasInteractionVersionRef.current += 1; }}
          onKeyDownCapture={() => { editorCanvasInteractionVersionRef.current += 1; }}
          onBeforeInputCapture={() => { editorCanvasInteractionVersionRef.current += 1; }}
          onClickCapture={
            !useMobilePlainTextEditor && !useMarkdownSourceEditor
              ? onEditorClickCapture
              : undefined
          }
          className={cn(
            "flex transition-[padding] duration-200",
            !markdownPreviewOpen && "gap-8",
            useMarkdownSourceEditor
              ? "h-full min-h-0 flex-1 items-stretch px-0 py-0"
              : cn("min-h-full items-start py-2", MEMO_EDITOR_READING_GUTTER_CLASS_NAME),
            desktopFocusMode
              ? focusWidthLayout.constrainRow
                ? "mx-auto w-full max-w-[1400px] justify-center"
                : "mx-auto w-full justify-center"
              : isDesktopColumn
                ? "w-full justify-center"
                : "w-full",
          )}
          style={markdownPreviewOpen || ((editorPaneTight || compactEditorReadingGutter) && !useMarkdownSourceEditor)
            ? { "--editor-reading-gutter": EDITOR_COMPACT_READING_GUTTER } as CSSProperties
            : undefined}
        >
          <div
            data-editor-column=""
            className={cn(
              "min-w-0 flex-1 transition-[max-width] duration-200",
              useMarkdownSourceEditor && "flex h-full min-h-0 flex-col",
              isDesktopColumn && "mx-auto",
            )}
            style={{
              ...(isDesktopColumn ? { maxWidth: desktopFocusMode ? focusContentMaxWidth : `var(--editor-content-max-width, ${EDITOR_CONTENT_MAX_WIDTH})` } : {}),
              ...(desktopFocusMode && focusZoom !== DEFAULT_FOCUS_ZOOM ? { zoom: focusZoom } : {}),
            }}
          >
            {useMobilePlainTextEditor ? (
              <>
                <textarea
                  ref={(element) => {
                    mobileTextAreaRef.current = element;
                  }}
                  defaultValue={mobilePlainText}
                  autoCapitalize="sentences"
                  autoComplete="on"
                  autoCorrect="on"
                  enterKeyHint="enter"
                  inputMode="text"
                  name="memo-body"
                  spellCheck={spellcheckEnabled}
                  data-edgeever-mobile-editor="plain-textarea"
                  aria-label={t("editor.noteBodyAria")}
                  className="block min-h-[60dvh] w-full resize-none border border-slate-200 bg-card px-4 py-3 pr-32 text-base leading-7 text-slate-950 outline-none placeholder:text-slate-400 sm:px-7"
                  placeholder={t("editor.placeholder")}
                  style={{
                    WebkitUserSelect: "text",
                    userSelect: "text",
                    caretColor: "auto",
                    fontSize: `${noteProse.fontSize}px`,
                    lineHeight: String(noteProse.lineHeight),
                  }}
                />
                <div className="absolute right-3 top-3 flex gap-2">
                  <button
                    className="rounded-full border border-slate-700 bg-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-50 shadow-sm"
                    type="button"
                    onClick={() => void onMobileClipboardInput()}
                  >
                    {t("editor.paste")}
                  </button>
                  <button
                    className="rounded-full border border-slate-200 bg-card px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm"
                    type="button"
                    onClick={onMobilePromptInput}
                  >
                    {t("editor.typeInput")}
                  </button>
                </div>
              </>
            ) : useMarkdownSourceEditor ? (
              <div ref={markdownMenuAnchorRef} className="relative min-h-0 flex-1">
                {richTableEditBlocked ? (
                  <div role="alert" className="absolute inset-x-3 bottom-3 z-50 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 shadow-sm dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                    {t("editor.richTableSourceProtection")}
                  </div>
                ) : null}
                <Suspense fallback={<div className="h-full w-full" />}>
                  <MarkdownSourceEditor
                    ref={markdownSourceEditorRef}
                    memoId={memo?.id ?? ""}
                    instanceKey={editorInstanceKey ?? memo?.id ?? ""}
                    searchQuery={noteSearchHighlightQuery}
                    searchIndex={noteSearchHighlightIndex}
                    searchRegex={noteSearchHighlightRegex}
                    value={markdownSource}
                    onChange={onMarkdownSourceChange}
                    onPasteFiles={onUploadMarkdownPasteFiles}
                    themeName={markdownTheme}
                    readOnly={effectiveReadOnly}
                    placeholder={`# ${t("editor.placeholder")}`}
                    ariaLabel={t("editor.markdownSourceAria")}
                    onSlashCommandTrigger={() => {
                      onOpenAiAssistant();
                    }}
                    onLinkShortcut={onOpenExternalLinkDialog}
                    onSelectionChange={onSyncMarkdownAiMenu}
                    onReady={onMarkdownSourceReady}
                    className="absolute inset-0 h-full w-full"
                  />
                </Suspense>
                {markdownAiMenu ? (
                  <div
                    className="absolute z-40"
                    style={{
                      top: markdownAiMenu.top,
                      left: markdownAiMenu.left,
                      transform: markdownAiMenu.below ? undefined : "translateY(calc(-100% - 8px))",
                    }}
                  >
                    <SelectionAiActions
                      onExplain={() => onRequestSelectionAi("explain")}
                      onTranslate={() => onRequestSelectionAi("translate")}
                      onAsk={() => onRequestSelectionAi("ask")}
                      onCopyMarkdown={onCopySelectedMarkdown}
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <div
                className="relative"
                onMouseOver={onEditorMouseOver}
                onMouseOut={onEditorMouseOut}
                onFocusCapture={onEditorFocusCapture}
                onBlurCapture={onEditorBlurCapture}
              >
                <BubbleMenu
                  editor={editor}
                  shouldShow={aiBubbleMenu.shouldShow}
                  options={aiBubbleMenu.options}
                >
                  <SelectionAiActions
                    onExplain={() => onRequestSelectionAi("explain")}
                    onTranslate={() => onRequestSelectionAi("translate")}
                    onAsk={() => onRequestSelectionAi("ask")}
                    onCopyMarkdown={onCopySelectedMarkdown}
                  />
                </BubbleMenu>
                {showMagazineCover || showChapterNavigation ? (
                  <EditorMagazineHeader
                    editor={editor}
                    showMagazineCover={showMagazineCover}
                    showChapterNavigation={showChapterNavigation}
                    title={title || getEditableMemoTitle(memo?.title)}
                    tags={parseTagsText(tagsText)}
                    updatedAt={memo?.updatedAt}
                    palette={noteProse.palette}
                  />
                ) : null}
                <EditorTableContextMenu editor={editor} readOnly={effectiveReadOnly}>
                  <AttachmentTranscriptContext.Provider value={attachmentTranscriptContext}>
                    <CodeCollapseMinLinesContext.Provider value={noteProse.codeCollapseMinLines}>
                      <DetailsRailTooltip label={t("editor.collapseDetails")}>
                        <EditorContent editor={editor} />
                      </DetailsRailTooltip>
                    </CodeCollapseMinLinesContext.Provider>
                  </AttachmentTranscriptContext.Provider>
                </EditorTableContextMenu>
              </div>
            )}
          </div>
          {markdownPreviewOpen && (
            <MarkdownLivePreview key={memo?.id} source={markdownSource} />
          )}
          {!isMobileViewport && !useMobilePlainTextEditor && !useMarkdownSourceEditor && phonePreviewOpen && (
            <Suspense fallback={<DeferredToolLoading />}>
              <EditorPhonePreview
                editor={editor}
                title={title || getEditableMemoTitle(memo?.title)}
                tagsKey={tagsText}
                showMagazineCover={showMagazineCover}
                showChapterNavigation={showChapterNavigation}
                scrollContainer={editorScrollContainer}
                noteProse={noteProse}
              />
            </Suspense>
          )}
          {showDocumentOutline && memo && editorIsHydratedForCurrentMemo && (
            <EditorOutline
              key={memo.id}
              memoId={memo.id}
              editingMemoIdRef={editingMemoIdRef}
              editor={editor}
              scrollContainer={editorScrollContainer}
              contentRef={setOutlineContent}
              collapsedAnchor={collapsedOutlineAnchor}
              collapsed={editorOutlineCollapsed}
              shortcutLabel={formatShortcutBinding(shortcutSettings.toggleOutline)}
              onCollapsedChange={onEditorOutlineCollapsedChange}
            />
          )}
        </div>
      </div>
      {showDocumentOutline ? (
        <div
          ref={setCollapsedOutlineAnchor}
          className="pointer-events-none absolute bottom-20 top-6 z-20 flex flex-col items-end"
          style={{ right: editorScrollbarGutter }}
          data-editor-outline-anchor="collapsed"
        />
      ) : null}
    </div>
  );
};
