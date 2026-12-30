import { Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Bookmark } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  getMemoDisplayTitle,
  noteProseCodeFontSize,
  noteProseCssVariables,
  noteProseStyleCssVariables,
  parseMemoLinkTarget,
  type ResolvedNoteProse,
  type TiptapDoc,
} from "@edgeever/shared";
import { estimateReadingStats } from "@edgeever/shared/note-image-card";
import { Button } from "@/components/ui/button";
import { readReaderMemory, type ReaderKey, type ReaderPosition } from "@/lib/reader-memory";
import { useBrowserBackLayer } from "@/lib/app-hooks";
import { CodeCollapseMinLinesContext } from "@/lib/code-collapse-min-lines";
import { activateHeadingAnchorClick } from "@/lib/editor-heading-anchor";
import type { useMemoReadingStyle } from "@/lib/memo-reading-style";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import { formatNoteCoverTags, noteCoverTagCssVariables } from "@/lib/note-cover-tags";
import type { useNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import {
  READER_SPACING,
  READER_WIDTHS,
  type ReaderPreferences,
  readReaderPreferences,
  writeReaderPreferences,
} from "@/lib/reader-preferences";
import { PreviewPortalContext } from "@/lib/preview-portal";
import { parseTagsText } from "@/lib/utils";
import { DetailsRailTooltip } from "./DetailsRailTooltip";
import { EditorMagazineHeader } from "./EditorMagazineHeader";
import { createInlineFieldExtension } from "./InlineField";
import "./reader.css";
import { ReaderNavigation } from "./ReaderNavigation";
import { ReaderSettings } from "./ReaderSettings";
import { ReaderSelection } from "./ReaderSelection";
import { createReaderMarks } from "./reader-marks";
import { captureReaderPosition, restoreReaderPosition, useReaderResume } from "./reader-position";
import { createReadOnlyExtensions } from "./read-only-extensions";

const ImageViewer = lazyWithRetry(() => import("./ImageViewer").then((module) => ({ default: module.ImageViewer })));

export type ReaderDocumentProps = {
  title: string;
  resumeKey: ReaderKey | null;
  companionAvailable: boolean;
  content: TiptapDoc;
  tagsText: string;
  updatedAt: string;
  noteProse: ResolvedNoteProse;
  noteProseStyle: ReturnType<typeof useNoteProseStylePreference>;
  readingStyle: ReturnType<typeof useMemoReadingStyle>;
  onOpenMemo?: (id: string, options?: { heading?: string | null }) => void;
  onClose: () => void;
};

export default function ReaderDocument({
  content, title, resumeKey, companionAvailable, tagsText, updatedAt, noteProse, noteProseStyle, readingStyle, onOpenMemo, onClose,
}: ReaderDocumentProps) {
  const { t, i18n } = useTranslation();
  const [preferences, setPreferences] = useState(readReaderPreferences);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<"outline" | "settings" | null>(null);
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null);
  const previewRoot = useContext(PreviewPortalContext);
  const displayTitle = getMemoDisplayTitle(title, t("common.untitledMemo"));
  const tags = parseTagsText(tagsText);
  // The reader is a read-only snapshot. A background save must not move its
  // highlights or write coordinates into a different version of the note.
  const [snapshot] = useState(() => ({ key: resumeKey, ...readReaderMemory(resumeKey) }));
  const dismissSelection = useRef<(() => void) | null>(null);
  const extensions = useMemo(() => [
    ...createReadOnlyExtensions(),
    createReaderMarks(snapshot.highlights),
    createInlineFieldExtension(i18n.getFixedT(i18n.language)),
  ], [i18n, i18n.language, snapshot]);
  const editor = useEditor({ extensions, content, editable: false, shouldRerenderOnTransaction: false });

  const minutes = useMemo(() => editor ? estimateReadingStats(editor.getText()).minutes : null, [editor]);
  const date = new Date(updatedAt);
  const coverTags = formatNoteCoverTags(tags);
  const anchor = useRef<ReaderPosition | null>(null);
  const { offer, continueReading } = useReaderResume(editor, container, snapshot.key, snapshot.position);
  const measure = Math.round(READER_WIDTHS[preferences.width] * Math.min(1, preferences.fontSize / 18));
  const resumeButton = offer && (
    <Button variant="ghost" size="sm" className="reader-continue" onClick={continueReading}>
      <Bookmark className="size-3.5" />{t("editor.readerContinue")} · {Math.max(1, Math.min(99, Math.round(offer.progress * 100)))}%
    </Button>
  );

  useEffect(() => { container?.focus({ preventScroll: true }); }, [container]);

  useBrowserBackLayer(Boolean(panel), () => setPanel(null));
  useBrowserBackLayer(Boolean(preview), () => setPreview(null));

  // Follow the same text through reflow, even if a paragraph spans several
  // screens. A percentage would drift as tables, images and code wrap differently.
  const changePreferences = (next: ReaderPreferences) => {
    if (editor && container && container.scrollTop > 0) {
      anchor.current = captureReaderPosition(editor, container);
    }
    setPreferences(next);
    writeReaderPreferences(next);
  };

  useLayoutEffect(() => {
    const previous = anchor.current;
    anchor.current = null;
    if (previous && editor && container) {
      restoreReaderPosition(editor, container, previous);
    }
  }, [preferences, editor, container]);

  // A tooltip can mount when focus returns to a popover trigger. Consume one
  // Escape per visible reader layer before a tooltip or the workspace sees it.
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || previewRoot?.hasChildNodes()) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (preview) setPreview(null);
      else if (dismissSelection.current) dismissSelection.current();
      else if (panel) setPanel(null);
      else onClose();
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [onClose, panel, preview, previewRoot]);

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (activateHeadingAnchorClick(event, editor?.view)) return;
    const target = event.target;
    if (!(target instanceof Element) || previewRoot?.contains(target)) return;
    const link = target.closest("a[href]");
    if (link) {
      const memo = parseMemoLinkTarget(link.getAttribute("href"));
      if (memo) {
        event.preventDefault();
        event.stopPropagation();
        if (onOpenMemo) {
          onClose();
          onOpenMemo(memo.memoId, memo.heading ? { heading: memo.heading } : undefined);
        }
      }
    } else if (target instanceof HTMLImageElement && target.currentSrc) {
      event.preventDefault();
      setPreview({ src: target.currentSrc, alt: target.alt });
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-col" data-paper={preferences.paper} data-typeface={preferences.font} data-measure={preferences.width}
      style={{ "--reader-measure": `${measure}px` } as CSSProperties}>
      <ReaderNavigation editor={editor} container={container} title={displayTitle} onClose={onClose}
        open={panel === "outline"} pinned={Boolean(panel)} setOpen={(open) => setPanel(open ? "outline" : null)}>
        <ReaderSettings
          container={container}
          open={panel === "settings"}
          setOpen={(open) => setPanel(open ? "settings" : null)}
          value={preferences}
          onChange={changePreferences}
        />
      </ReaderNavigation>
      <div ref={setContainer} data-reader-scroll="" tabIndex={0} aria-label={displayTitle} role="region"
        className="edgeever-editor min-h-0 flex-1 scroll-pt-20 overflow-y-auto overscroll-contain outline-none sm:[scrollbar-gutter:stable_both-edges]"
        data-editor-theme="default"
        data-note-palette={noteProse.palette}
        data-note-heading-style={noteProseStyle.headingStyle}
        data-note-quote-style={noteProseStyle.quoteStyle}
        data-note-emphasis-style={noteProseStyle.emphasisStyle}
        data-code-collapse-style={noteProse.codeCollapseStyle}
        style={{
          ...noteCoverTagCssVariables(tags),
          ...noteProseCssVariables(noteProse),
          ...noteProseStyleCssVariables(noteProseStyle),
          "--editor-body-font-size": `${preferences.fontSize}px`,
          "--editor-code-font-size": `${noteProseCodeFontSize(preferences.fontSize)}px`,
          "--editor-body-line-height": READER_SPACING[preferences.spacing],
          "--editor-paragraph-spacing": "1em",
        } as CSSProperties}>
        <article className="mx-auto min-w-0 pb-[clamp(5rem,10vh,7rem)] pt-[clamp(5.25rem,11vh,8rem)]" style={{ maxWidth: "var(--reader-measure)" }}>
          {!readingStyle.showMagazineCover && (
            <header className="mb-7 sm:mb-9">
              <h1 className="text-balance font-semibold leading-[1.28] tracking-tight wrap-anywhere">
                {displayTitle}
              </h1>
              <div className="reader-byline mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                {Number.isFinite(date.getTime()) && (
                  <time dateTime={updatedAt}>
                    {date.toLocaleDateString(i18n.language, { dateStyle: "long" })}
                  </time>
                )}
                {minutes && <span>{t("editor.readerMinutes", { minutes })}</span>}
                {coverTags && <span className="min-w-0 truncate">{coverTags}</span>}
                {resumeButton}
              </div>
            </header>
          )}
          {(readingStyle.showMagazineCover || readingStyle.showChapterNavigation) && (
            <EditorMagazineHeader editor={editor} {...readingStyle} title={displayTitle} updatedAt={updatedAt} tags={tags} palette={noteProse.palette} />
          )}
          {readingStyle.showMagazineCover && resumeButton}
          <CodeCollapseMinLinesContext.Provider value={noteProse.codeCollapseMinLines}>
            <DetailsRailTooltip label={t("editor.collapseDetails")}>
              <EditorContent editor={editor} onClickCapture={handleClick} />
            </DetailsRailTooltip>
          </CodeCollapseMinLinesContext.Provider>
        </article>
      </div>
      {editor && container && (
        <ReaderSelection editor={editor} container={container} memoryKey={snapshot.key}
          initialHighlights={snapshot.highlights} companionAvailable={companionAvailable} dismissRef={dismissSelection} />
      )}
      {preview && (
        <Suspense fallback={null}>
          <ImageViewer {...preview} open
            closeLabel={t("editor.closeImagePreview")} viewerLabel={t("editor.imageViewer")}
            zoomInLabel={t("editor.zoomIn")} zoomOutLabel={t("editor.zoomOut")}
            onClose={() => setPreview(null)} />
        </Suspense>
      )}
    </div>
  );
}
