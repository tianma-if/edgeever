import "katex/dist/katex.min.css";
import { mergeAttributes } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { EditorContent, ReactNodeViewRenderer, useEditor } from "@tiptap/react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  createEdgeEverDocumentExtensions,
  getImageReferrerPolicy,
  parseImageWidth,
  type TiptapDoc,
} from "@edgeever/shared";
import { EdgeEverLink } from "@edgeever/shared/editor-link";
import { resolveSupportedLocale, type SupportedLocale } from "@edgeever/shared/i18n/locales";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { EdgeEverCodeBlock, codeBlockLowlight } from "@/lib/code-block";
import { activateHeadingAnchorClick } from "@/lib/editor-heading-anchor";
import { isSafeAssetMarkdownHref } from "@/lib/safe-markdown-href";
import { cn } from "@/lib/utils";
import type { PublicShareBody } from "@/lib/public-share-body";
import { AttachmentActionPolicyContext } from "./attachments/AttachmentActionPolicyContext";
import { DetailsRailTooltip } from "./editor/DetailsRailTooltip";
import { PdfAttachment } from "./editor/PdfAttachment";
import { FileAttachment } from "./editor/FileAttachment";
import { createVideoEmbedExtension } from "./editor/VideoEmbedNode";
import { createBookmarkCardExtension } from "./editor/BookmarkCardNode";
import { createEmbeddedCanvasExtension } from "./editor/EmbeddedCanvasNode";
import { NotebookSiteCodeBlock } from "./NotebookSiteCodeBlock";
import { ThemeBlock } from "./ThemeBlock";
import { EditableImageGallery } from "./editor/ImageGallery";
import { useAppearanceTheme } from "./ThemeProvider";

const ReadOnlyX6Diagram = lazy(() => import("@/components/ReadOnlyX6Diagram"));
const ReadOnlyInfographic = lazy(() => import("@/components/ReadOnlyInfographic"));
const ReadOnlyPoster = lazy(() => import("@/components/ReadOnlyPoster"));
const ImageViewer = lazy(() => import("@/components/editor/ImageViewer").then((module) => ({ default: module.ImageViewer })));

const SharedImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => parseImageWidth(element.getAttribute("data-width") ?? element.style.width),
        renderHTML: (attributes) => {
          const width = parseImageWidth(attributes.width);
          return width ? { "data-width": String(width), style: `width: ${width}%` } : {};
        },
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const referrerPolicy = getImageReferrerPolicy(HTMLAttributes.src);
    return [
      "img",
      mergeAttributes(
        this.options.HTMLAttributes,
        HTMLAttributes,
        referrerPolicy ? { referrerpolicy: referrerPolicy } : {},
      ),
    ];
  },
});

const SiteCodeBlock = EdgeEverCodeBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(NotebookSiteCodeBlock);
  },
});

export type ReadOnlyNoteLinkPolicy = "share" | "asset";

const ReadOnlyRichTextDocument = ({
  content,
  site = false,
  attachmentDownloads = true,
  allowCopy = true,
  allowImagePreview = true,
  linkPolicy = "share",
  noteRichEditor = false,
  ariaLabel,
  className,
}: {
  content: TiptapDoc;
  site?: boolean;
  attachmentDownloads?: boolean;
  allowCopy?: boolean;
  allowImagePreview?: boolean;
  linkPolicy?: ReadOnlyNoteLinkPolicy;
  noteRichEditor?: boolean;
  ariaLabel?: string;
  className?: string;
}) => {
  const { t } = useTranslation();
  const [imagePreview, setImagePreview] = useState<{ alt: string; url: string } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const attachmentPolicy = useMemo(
    () => ({ allowCopy, allowDownload: attachmentDownloads }),
    [allowCopy, attachmentDownloads],
  );
  const videoEmbedExtension = useMemo(() => createVideoEmbedExtension(), []);
  const bookmarkCardExtension = useMemo(() => createBookmarkCardExtension(), []);
  const embeddedCanvasExtension = useMemo(() => createEmbeddedCanvasExtension(), []);
  const editor = useEditor({
    extensions: [
      ...createEdgeEverDocumentExtensions({
        mathematics: createEdgeEverMathematics(),
        starterKit: {
          codeBlock: false,
          link: linkPolicy === "share" ? { openOnClick: true } : false,
        },
        image: SharedImage.configure({ allowBase64: false, inline: false }),
        gallery: EditableImageGallery,
        pdf: PdfAttachment,
        file: FileAttachment,
        videoEmbed: videoEmbedExtension,
        bookmarkCard: bookmarkCardExtension,
        embeddedCanvas: embeddedCanvasExtension,
        table: { table: { renderWrapper: true } },
      }),
      ...(linkPolicy === "asset" ? [
        EdgeEverLink.configure({
          openOnClick: false,
          isAllowedUri: (href) => isSafeAssetMarkdownHref(href),
        }),
      ] : []),
      (site ? SiteCodeBlock : EdgeEverCodeBlock).configure({
        lowlight: codeBlockLowlight,
        defaultLanguage: "plaintext",
      }),
      ThemeBlock,
    ],
    content,
    editable: false,
    editorProps: {
      attributes: {
        class: `${noteRichEditor ? "edgeever-note-rich-editor " : ""}prose prose-slate max-w-none focus:outline-none`,
        "aria-label": ariaLabel ?? t("sharing.contentLabel"),
      },
    },
  }, [ariaLabel, content, linkPolicy, noteRichEditor, site, t]);

  useEffect(() => {
    if (!site || !editor) return;
    containerRef.current?.querySelectorAll("img").forEach((img) => {
      img.tabIndex = 0;
      img.setAttribute("role", "button");
      img.setAttribute("aria-label", img.alt || t("editor.imageViewer"));
    });
  }, [content, editor, site, t]);

  const previewImage = (event: MouseEvent<HTMLDivElement>) => {
    if (!allowImagePreview) return;
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !target.currentSrc) return;
    event.preventDefault();
    setImagePreview({ alt: target.alt, url: target.currentSrc });
  };

  const handleLinkClick = (event: MouseEvent<HTMLDivElement>) => {
    if (linkPolicy !== "asset") {
      activateHeadingAnchorClick(event, editor && !editor.isDestroyed ? editor.view : null);
      return;
    }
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
      ref={containerRef}
      className={cn(className, !allowCopy && "select-none")}
      onClickCapture={handleLinkClick}
      onClick={site && allowImagePreview ? previewImage : undefined}
      onDoubleClick={!site && allowImagePreview ? previewImage : undefined}
      onKeyDown={site && allowImagePreview ? (event) => {
        if ((event.key === "Enter" || event.key === " ") && event.target instanceof HTMLImageElement) {
          event.preventDefault();
          setImagePreview({ alt: event.target.alt, url: event.target.currentSrc });
        }
      } : undefined}
    >
      <AttachmentActionPolicyContext.Provider value={attachmentPolicy}>
        <DetailsRailTooltip label={t("editor.collapseDetails")}>
          <EditorContent editor={editor} />
        </DetailsRailTooltip>
      </AttachmentActionPolicyContext.Provider>
      {imagePreview ? (
        <Suspense fallback={null}>
          <ImageViewer
            alt={imagePreview.alt}
            closeLabel={t("editor.closeImagePreview")}
            open
            locked={!allowCopy || !attachmentDownloads}
            src={imagePreview.url}
            viewerLabel={t("editor.imageViewer")}
            zoomInLabel={t("editor.imageZoomIn")}
            zoomOutLabel={t("editor.imageZoomOut")}
            onClose={() => setImagePreview(null)}
          />
        </Suspense>
      ) : null}
    </div>
  );
};

export const ReadOnlyNoteBody = ({
  body,
  locale,
  site = false,
  resourceBasePath,
  attachmentDownloads = true,
  allowCopy = true,
  allowImagePreview = true,
  linkPolicy = "share",
  diagramControls = site,
  noteRichEditor = false,
  ariaLabel,
  className,
}: {
  body: PublicShareBody;
  locale?: SupportedLocale;
  site?: boolean;
  resourceBasePath?: string;
  attachmentDownloads?: boolean;
  allowCopy?: boolean;
  allowImagePreview?: boolean;
  linkPolicy?: ReadOnlyNoteLinkPolicy;
  diagramControls?: boolean;
  noteRichEditor?: boolean;
  ariaLabel?: string;
  className?: string;
}) => {
  const { t, i18n } = useTranslation();
  const { resolvedTheme } = useAppearanceTheme();
  const resolvedLocale = locale ?? resolveSupportedLocale(i18n.resolvedLanguage || i18n.language);

  if (body.type === "poster") {
    return (
      <Suspense fallback={<div className="flex min-h-[360px] items-center justify-center text-slate-400"><span className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent" /></div>}>
        <ReadOnlyPoster
          poster={body.poster}
          alt={body.poster.copy?.title?.replace(/\s+/g, " ").trim() || t("poster.name")}
          resourceBasePath={resourceBasePath}
          fallback={
            <ReadOnlyRichTextDocument
              content={body.fallback}
              site={site}
              attachmentDownloads={attachmentDownloads}
              allowCopy={allowCopy}
              allowImagePreview={allowImagePreview}
              linkPolicy={linkPolicy}
              noteRichEditor={noteRichEditor}
              ariaLabel={ariaLabel}
              className={className}
            />
          }
        />
      </Suspense>
    );
  }
  if (body.type === "infographic") {
    return (
      <Suspense fallback={<div className="flex min-h-[360px] items-center justify-center text-slate-400"><span className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent" /></div>}>
        <ReadOnlyInfographic syntax={body.infographic.syntax} />
      </Suspense>
    );
  }
  if (body.type === "diagram") {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-[360px] items-center justify-center text-slate-400">
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent" />
          </div>
        }
      >
        <ReadOnlyX6Diagram
          diagram={body.diagram}
          locale={resolvedLocale}
          theme={resolvedTheme}
          controls={diagramControls}
          resourceBasePath={resourceBasePath}
        />
      </Suspense>
    );
  }
  return (
    <ReadOnlyRichTextDocument
      content={body.content}
      site={site}
      attachmentDownloads={attachmentDownloads}
      allowCopy={allowCopy}
      allowImagePreview={allowImagePreview}
      linkPolicy={linkPolicy}
      noteRichEditor={noteRichEditor}
      ariaLabel={ariaLabel}
      className={className}
    />
  );
};
