import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronsLeftRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  MEMO_CONTENT_STYLE,
  noteProseCssVariables,
  noteProseStyleCssVariables,
  type ResolvedNoteProse,
} from "@edgeever/shared";
import { CodeCollapseMinLinesContext } from "@/lib/code-collapse-min-lines";
import { sanitizeAndScopeCss } from "@/lib/css-sandbox";
import { useNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import { cn } from "@/lib/utils";
import { resolveReadOnlyNoteBody, type PublicShareBody } from "@/lib/public-share-body";
import { ReadOnlyNoteBody, type ReadOnlyNoteLinkPolicy } from "./ReadOnlyNoteBody";
import "./asset-markdown-preview.css";

type AssetMarkdownPreviewProps = {
  markdown: string;
  contentJson?: unknown;
  noteProse: ResolvedNoteProse;
  onRenderError: () => void;
  attachmentDownloads?: boolean;
  allowCopy?: boolean;
  allowImagePreview?: boolean;
  linkPolicy?: ReadOnlyNoteLinkPolicy;
  wideContent?: boolean;
  diagramControls?: boolean;
  tableScrollHint?: boolean;
};

type PreviewErrorBoundaryProps = {
  children: ReactNode;
  onError: () => void;
};

class PreviewErrorBoundary extends Component<PreviewErrorBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch() {
    this.props.onError();
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Tracks whether a horizontally scrollable table is currently on screen inside the preview body.
 * Mutation keeps the wrapper set in sync with re-rendered content, resize re-measures the body,
 * and intersection keeps the hint limited to tables that are actually visible.
 */
const useScrollableTableHint = (
  rootRef: { current: HTMLDivElement | null },
  { enabled, content, wideContent }: { enabled: boolean; content: unknown; wideContent: boolean },
) => {
  const [hasScrollableTable, setHasScrollableTable] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setHasScrollableTable(false);
      return;
    }
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const visibleWrappers = new Set<HTMLElement>();
    const observedWrappers = new Set<HTMLElement>();
    const isScrollable = (wrapper: HTMLElement) => wrapper.scrollWidth > wrapper.clientWidth + 1;
    const measure = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        setHasScrollableTable(Array.from(visibleWrappers).some(isScrollable));
      });
    };
    // The hint only makes sense while a scrollable table is actually on screen. The
    // viewport root also accounts for clipping by any scrolling ancestor.
    const intersectionObserver = typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const wrapper = entry.target as HTMLElement;
          if (entry.isIntersecting) visibleWrappers.add(wrapper);
          else visibleWrappers.delete(wrapper);
        }
        measure();
      }, { threshold: 0.05 });
    const syncWrappers = () => {
      for (const wrapper of root.querySelectorAll<HTMLElement>(".tableWrapper")) {
        if (observedWrappers.has(wrapper)) continue;
        observedWrappers.add(wrapper);
        if (intersectionObserver) intersectionObserver.observe(wrapper);
        else visibleWrappers.add(wrapper);
      }
      measure();
    };
    syncWrappers();
    measure();
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resizeObserver?.observe(root);
    const mutationObserver = typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(syncWrappers);
    mutationObserver?.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      window.cancelAnimationFrame(frame);
      intersectionObserver?.disconnect();
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [content, enabled, rootRef, wideContent]);
  return hasScrollableTable;
};

/** Read-only Markdown/note rendering; CodeMirror remains the fallback for large or invalid Markdown files. */
export const AssetMarkdownPreview = ({
  markdown,
  contentJson,
  noteProse,
  onRenderError,
  attachmentDownloads = true,
  allowCopy = true,
  allowImagePreview = true,
  linkPolicy = "asset",
  wideContent = false,
  diagramControls = false,
  tableScrollHint = false,
}: AssetMarkdownPreviewProps) => {
  const { t } = useTranslation();
  const noteProseStyle = useNoteProseStylePreference();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const reportedErrorRef = useRef<unknown>(null);
  const parsed = useMemo(() => {
    try {
      const body: PublicShareBody = resolveReadOnlyNoteBody(contentJson, markdown);
      return { body, error: null };
    } catch (error) {
      return { body: null, error };
    }
  }, [contentJson, markdown]);

  useEffect(() => {
    if (!parsed.error) {
      reportedErrorRef.current = null;
      return;
    }
    if (reportedErrorRef.current === parsed.error) return;
    reportedErrorRef.current = parsed.error;
    onRenderError();
  }, [onRenderError, parsed.error]);

  const hasScrollableTable = useScrollableTableHint(scrollContainerRef, {
    enabled: tableScrollHint,
    content: parsed.body,
    wideContent,
  });

  if (!parsed.body) return null;

  return (
    <PreviewErrorBoundary key={markdown} onError={onRenderError}>
      <div
        ref={scrollContainerRef}
        className="edgeever-editor asset-markdown-preview h-full overflow-y-auto overscroll-y-contain lg:[scrollbar-gutter:stable_both-edges]"
        data-editor-theme="default"
        data-note-palette={noteProse.palette}
        data-note-heading-style={noteProseStyle.headingStyle}
        data-note-quote-style={noteProseStyle.quoteStyle}
        data-note-emphasis-style={noteProseStyle.emphasisStyle}
        data-code-collapse-style={noteProse.codeCollapseStyle}
        style={{
          ...noteProseCssVariables(noteProse),
          ...noteProseStyleCssVariables(noteProseStyle),
          "--memo-content-divider-spacing": `${MEMO_CONTENT_STYLE.divider.marginVertical}px`,
        } as CSSProperties}
      >
        {tableScrollHint && hasScrollableTable ? (
          <div className="asset-table-scroll-hint" role="note">
            <ChevronsLeftRight className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("sharing.tableScrollHint")}</span>
          </div>
        ) : null}
        {noteProse.customCss.trim() ? (
          <style
            data-theme-custom-css
            data-original-css={noteProse.customCss}
            dangerouslySetInnerHTML={{ __html: sanitizeAndScopeCss(noteProse.customCss) }}
          />
        ) : null}
        <CodeCollapseMinLinesContext.Provider value={noteProse.codeCollapseMinLines}>
          <div className={cn(
            "mx-auto min-h-full w-full px-5 py-6 sm:px-8",
            wideContent ? "max-w-none" : "max-w-[var(--editor-content-max-width,72rem)]",
          )}>
            <ReadOnlyNoteBody
              body={parsed.body}
              site={false}
              attachmentDownloads={attachmentDownloads}
              allowCopy={allowCopy}
              allowImagePreview={allowImagePreview}
              linkPolicy={linkPolicy}
              diagramControls={diagramControls}
              noteRichEditor
              ariaLabel={t("assets.editor.markdownPreviewLabel")}
            />
          </div>
        </CodeCollapseMinLinesContext.Provider>
      </div>
    </PreviewErrorBoundary>
  );
};
