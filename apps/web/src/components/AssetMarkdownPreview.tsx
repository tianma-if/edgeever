import {
  Component,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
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
}: AssetMarkdownPreviewProps) => {
  const { t } = useTranslation();
  const noteProseStyle = useNoteProseStylePreference();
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

  if (!parsed.body) return null;

  return (
    <PreviewErrorBoundary key={markdown} onError={onRenderError}>
      <div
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
              noteRichEditor
              ariaLabel={t("assets.editor.markdownPreviewLabel")}
            />
          </div>
        </CodeCollapseMinLinesContext.Provider>
      </div>
    </PreviewErrorBoundary>
  );
};
