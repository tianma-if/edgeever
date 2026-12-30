import { Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { Clock3, ListTree } from "lucide-react";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
import { IconTooltip } from "./EditorPaneChrome";
import { createInlineFieldExtension } from "./InlineField";
import "./reader.css";
import { ReaderToolbar } from "./ReaderToolbar";
import { ReaderSettings } from "./ReaderSettings";
import { createReadOnlyExtensions } from "./read-only-extensions";
import { getOutlineItems, scrollToOutlineHeading, useOutlineScrollTracking } from "./useEditorOutlineState";

const ImageViewer = lazyWithRetry(() => import("./ImageViewer").then((module) => ({ default: module.ImageViewer })));

export type ReaderDocumentProps = {
  title: string;
  content: TiptapDoc;
  tagsText: string;
  updatedAt: string;
  noteProse: ResolvedNoteProse;
  noteProseStyle: ReturnType<typeof useNoteProseStylePreference>;
  readingStyle: ReturnType<typeof useMemoReadingStyle>;
  onOpenMemo?: (id: string, options?: { heading?: string | null }) => void;
  onClose: () => void;
};

function ReaderOutline({ editor, scrollContainer, open, setOpen }: {
  editor: Editor;
  scrollContainer: HTMLDivElement | null;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const items = useMemo(() => getOutlineItems(editor).filter((item) => item.text), [editor]);
  const { activePos, setActivePos, pauseScrollTracking } = useOutlineScrollTracking({
    editor, items, scrollContainer, fallbackToFirstOnScroll: true,
  });
  if (!items.length) return null;
  const firstLevel = Math.min(...items.map((item) => item.level));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <IconTooltip label={t("editor.readerOutline")} contentClassName={open ? "hidden" : undefined}>
        <PopoverTrigger asChild>
          <Button size="icon" variant="ghost" aria-label={t("editor.readerOutline")}><ListTree className="size-4" /></Button>
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent portalled={false} align="end" sideOffset={10} aria-label={t("editor.readerOutline")}
        onOpenAutoFocus={(event) => {
          const current = (event.target as HTMLElement).querySelector<HTMLElement>('[aria-current="location"]');
          if (!current) return;
          event.preventDefault();
          current.focus({ preventScroll: true });
          current.scrollIntoView({ block: "nearest" });
        }}
        className="max-h-[min(65dvh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-1.5rem)] rounded-xl p-1.5">
        <nav aria-label={t("editor.readerOutline")}>
          {items.map((item) => (
            <button type="button" key={item.pos} aria-current={item.pos === activePos ? "location" : undefined}
              className="block w-full rounded-md py-2 pr-3 text-left text-sm text-muted-foreground wrap-anywhere hover:bg-muted aria-[current]:bg-muted aria-[current]:font-medium aria-[current]:text-foreground"
              style={{ paddingLeft: 12 + (item.level - firstLevel) * 14 }}
              onClick={() => {
                setOpen(false);
                pauseScrollTracking();
                setActivePos(item.pos);
                scrollToOutlineHeading(editor, item, { focus: false });
              }}>
              {item.text}
            </button>
          ))}
        </nav>
      </PopoverContent>
    </Popover>
  );
}

export default function ReaderDocument({
  content, title, tagsText, updatedAt, noteProse, noteProseStyle, readingStyle, onOpenMemo, onClose,
}: ReaderDocumentProps) {
  const { t, i18n } = useTranslation();
  const [preferences, setPreferences] = useState(readReaderPreferences);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<"outline" | "settings" | null>(null);
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null);
  const previewRoot = useContext(PreviewPortalContext);
  const displayTitle = getMemoDisplayTitle(title, t("common.untitledMemo"));
  const tags = parseTagsText(tagsText);
  const extensions = useMemo(() => [
    ...createReadOnlyExtensions(),
    createInlineFieldExtension(i18n.getFixedT(i18n.language)),
  ], [i18n, i18n.language]);
  const editor = useEditor({ extensions, content, editable: false, shouldRerenderOnTransaction: false });

  const minutes = useMemo(() => editor ? estimateReadingStats(editor.getText()).minutes : null, [editor]);
  const date = new Date(updatedAt);
  const coverTags = formatNoteCoverTags(tags);
  const anchor = useRef<{ pos: number; top: number } | null>(null);

  useEffect(() => { container?.focus({ preventScroll: true }); }, [container]);

  // Follow the same text through reflow, even if a paragraph spans several
  // screens. A percentage would drift as tables, images and code wrap differently.
  const changePreferences = (next: ReaderPreferences) => {
    if (editor && container && container.scrollTop > 0) {
      const rect = container.getBoundingClientRect();
      const point = editor.view.posAtCoords({
        left: rect.left + rect.width / 2,
        top: rect.top + rect.height / 3,
      });
      if (point) anchor.current = { pos: point.pos, top: editor.view.coordsAtPos(point.pos).top };
    }
    setPreferences(next);
    writeReaderPreferences(next);
  };

  useLayoutEffect(() => {
    const previous = anchor.current;
    anchor.current = null;
    if (previous && editor && container) {
      container.scrollTop += editor.view.coordsAtPos(previous.pos).top - previous.top;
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
    <div className="flex h-full min-w-0 flex-col" data-paper={preferences.paper} data-typeface={preferences.font}>
      <ReaderToolbar container={container} title={displayTitle} pinned={Boolean(panel)} onClose={onClose}>
        {editor && (
          <ReaderOutline editor={editor} scrollContainer={container}
            open={panel === "outline"} setOpen={(open) => setPanel(open ? "outline" : null)} />
        )}
        <ReaderSettings
          open={panel === "settings"}
          setOpen={(open) => setPanel(open ? "settings" : null)}
          value={preferences}
          onChange={changePreferences}
        />
      </ReaderToolbar>
      <div ref={setContainer} data-reader-scroll="" tabIndex={0} aria-label={displayTitle} role="region"
        className="edgeever-editor min-h-0 flex-1 scroll-pt-20 overflow-y-auto overscroll-contain px-5 outline-none sm:px-10 lg:[scrollbar-gutter:stable_both-edges]"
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
          "--editor-paragraph-spacing": "0.85em",
        } as CSSProperties}>
        <article className="mx-auto min-w-0 pb-16 pt-24 sm:pt-32" style={{ maxWidth: READER_WIDTHS[preferences.width] }}>
          {!readingStyle.showMagazineCover && (
            <header className="mb-5 border-b border-border/70 pb-6 sm:mb-7 sm:pb-8">
              <h1 className="text-balance text-3xl font-semibold leading-tight tracking-tight wrap-anywhere sm:text-[2.5rem]">
                {displayTitle}
              </h1>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted-foreground">
                {Number.isFinite(date.getTime()) && (
                  <time dateTime={updatedAt}>{date.toLocaleDateString(i18n.language, { dateStyle: "long" })}</time>
                )}
                {minutes && (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock3 className="size-3.5" />{t("editor.readerMinutes", { minutes })}
                  </span>
                )}
                {coverTags && <span className="min-w-0 truncate">{coverTags}</span>}
              </div>
            </header>
          )}
          {(readingStyle.showMagazineCover || readingStyle.showChapterNavigation) && (
            <EditorMagazineHeader editor={editor} {...readingStyle} title={displayTitle} updatedAt={updatedAt} tags={tags} palette={noteProse.palette} />
          )}
          <CodeCollapseMinLinesContext.Provider value={noteProse.codeCollapseMinLines}>
            <DetailsRailTooltip label={t("editor.collapseDetails")}>
              <EditorContent editor={editor} onClickCapture={handleClick} />
            </DetailsRailTooltip>
          </CodeCollapseMinLinesContext.Provider>
        </article>
      </div>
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
