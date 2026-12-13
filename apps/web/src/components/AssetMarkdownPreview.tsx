import "katex/dist/katex.min.css";
import {
  Component,
  useEffect,
  useMemo,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import {
  createEdgeEverDocumentExtensions,
  markdownToDoc,
  MEMO_CONTENT_STYLE,
  noteProseCssVariables,
  noteProseStyleCssVariables,
  type ResolvedNoteProse,
  type TiptapDoc,
} from "@edgeever/shared";
import { EdgeEverLink } from "@edgeever/shared/editor-link";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { CodeCollapseMinLinesContext } from "@/lib/code-collapse-min-lines";
import { EdgeEverCodeBlock, codeBlockLowlight } from "@/lib/code-block";
import { sanitizeAndScopeCss } from "@/lib/css-sandbox";
import { useNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import { EditableImageGallery } from "./editor/ImageGallery";
import { FileAttachment } from "./editor/FileAttachment";
import { PdfAttachment } from "./editor/PdfAttachment";
import { isSafeAssetMarkdownHref } from "./asset-text-document";

type AssetMarkdownPreviewProps = {
  markdown: string;
  noteProse: ResolvedNoteProse;
  onRenderError: () => void;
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

const ReadOnlyMarkdownDocument = ({
  content,
  noteProse,
}: {
  content: TiptapDoc;
  noteProse: ResolvedNoteProse;
}) => {
  const { t } = useTranslation();
  const noteProseStyle = useNoteProseStylePreference();
  const editor = useEditor({
    extensions: [
      ...createEdgeEverDocumentExtensions({
        mathematics: createEdgeEverMathematics(),
        starterKit: { codeBlock: false, link: false },
        gallery: EditableImageGallery,
        pdf: PdfAttachment,
        file: FileAttachment,
        table: { table: { renderWrapper: true } },
      }),
      EdgeEverLink.configure({
        openOnClick: false,
        isAllowedUri: (href) => isSafeAssetMarkdownHref(href),
      }),
      EdgeEverCodeBlock.configure({ lowlight: codeBlockLowlight, defaultLanguage: "plaintext" }),
    ],
    content,
    editable: false,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "edgeever-note-rich-editor prose prose-slate max-w-none focus:outline-none",
        "aria-label": t("assets.editor.markdownPreviewLabel"),
        spellcheck: "false",
      },
    },
  }, [content, t]);

  const handleLinkClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest("a[href]");
    if (!anchor) return;

    if (!isSafeAssetMarkdownHref(anchor.getAttribute("href"))) {
      event.preventDefault();
      return;
    }
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer");
  };

  return (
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
      onClickCapture={handleLinkClick}
    >
      {noteProse.customCss.trim() ? (
        <style
          data-theme-custom-css
          data-original-css={noteProse.customCss}
          dangerouslySetInnerHTML={{ __html: sanitizeAndScopeCss(noteProse.customCss) }}
        />
      ) : null}
      <CodeCollapseMinLinesContext.Provider value={noteProse.codeCollapseMinLines}>
        <div className="mx-auto min-h-full w-full max-w-[var(--editor-content-max-width,72rem)] px-5 py-6 sm:px-8">
          <EditorContent editor={editor} />
        </div>
      </CodeCollapseMinLinesContext.Provider>
    </div>
  );
};

/** Read-only Markdown rendering; CodeMirror remains the authoritative source. */
export const AssetMarkdownPreview = ({
  markdown,
  noteProse,
  onRenderError,
}: AssetMarkdownPreviewProps) => {
  const parsed = useMemo(() => {
    try {
      return { content: markdownToDoc(markdown), error: null };
    } catch (error) {
      return { content: null, error };
    }
  }, [markdown]);

  useEffect(() => {
    if (parsed.error) onRenderError();
  }, [onRenderError, parsed.error]);

  if (!parsed.content) return null;

  return (
    <PreviewErrorBoundary key={markdown} onError={onRenderError}>
      <ReadOnlyMarkdownDocument content={parsed.content} noteProse={noteProse} />
    </PreviewErrorBoundary>
  );
};
