import {
  BookmarkCard as BaseBookmarkCard,
  normalizeBookmarkCardAttributes,
  parseExternalBookmarkUrl,
  type BookmarkLinkPreview,
} from "@edgeever/shared";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Bookmark, ExternalLink, Loader2, RotateCw, Unlink } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonTooltip } from "@/components/ui/button-tooltip";

export type FetchLinkPreview = (url: string) => Promise<BookmarkLinkPreview | null>;

export const BookmarkCardView = ({
  node,
  editor,
  getPos,
  updateAttributes,
  fetchLinkPreview,
}: NodeViewProps & {
  fetchLinkPreview?: FetchLinkPreview;
}) => {
  const { t } = useTranslation();
  const attributes = normalizeBookmarkCardAttributes(node.attrs);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const [fetchAttempt, setFetchAttempt] = useState(0);
  const [faviconFailed, setFaviconFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [fetchedUrl, setFetchedUrl] = useState("");

  const url = attributes?.url ?? "";
  const title = attributes?.title ?? "";
  const description = attributes?.description ?? "";
  const faviconUrl = attributes?.faviconUrl ?? "";
  const imageUrl = attributes?.imageUrl ?? "";
  const parsed = url ? parseExternalBookmarkUrl(url) : null;
  const hostname = parsed?.hostname ?? url;
  const isEditable = editor.isEditable;
  const needsInitialMetadata = Boolean(url && !title && !description && !faviconUrl && !imageUrl && fetchedUrl !== url);

  useEffect(() => {
    setFaviconFailed(false);
  }, [faviconUrl]);

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  useEffect(() => {
    if (!url || !fetchLinkPreview || !isEditable) return;
    if (!needsInitialMetadata && fetchAttempt === 0) return;

    let cancelled = false;
    setStatus("loading");
    setFetchedUrl(url);
    void fetchLinkPreview(url).then(
      (preview) => {
        if (cancelled) return;
        if (!preview) {
          setStatus("failed");
          return;
        }
        setStatus("idle");
        updateAttributes({
          title: preview.title || title || hostname,
          description: preview.description || "",
          faviconUrl: preview.faviconUrl || "",
          imageUrl: preview.imageUrl || "",
        });
      },
      () => {
        if (!cancelled) setStatus("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [fetchAttempt, fetchLinkPreview, hostname, isEditable, needsInitialMetadata, title, updateAttributes, url]);

  if (!attributes) return null;

  const displayTitle = title || hostname;

  const revertToPlainLink = () => {
    if (!isEditable || typeof getPos !== "function") return;
    const pos = getPos();
    if (typeof pos !== "number") return;
    const label = title || url;
    editor
      .chain()
      .insertContentAt(
        { from: pos, to: pos + node.nodeSize },
        {
          type: "paragraph",
          content: [{
            type: "text",
            text: label,
            marks: [{ type: "link", attrs: { href: url, target: "_blank" } }],
          }],
        },
      )
      .run();
    if (typeof requestAnimationFrame === "function") {
      editor.commands.focus();
    }
  };

  return (
    <NodeViewWrapper
      className="edgeever-bookmark-card-node my-3"
      data-bookmark-url={url}
      contentEditable={false}
    >
      <div className="group relative overflow-hidden rounded-xl border border-slate-200 bg-card transition hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-w-0 items-stretch justify-between gap-3 no-underline"
        >
          <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5 px-3.5 py-3">
            <div className="flex min-w-0 items-center gap-1.5">
              {status === "loading" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-slate-400" aria-hidden="true" />
              ) : faviconUrl && !faviconFailed ? (
                <img
                  src={faviconUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-4 w-4 shrink-0 rounded-sm object-contain"
                  onError={() => setFaviconFailed(true)}
                />
              ) : (
                <Bookmark className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              <span className="truncate text-xs text-slate-500 dark:text-slate-400">
                {hostname}
              </span>
            </div>
            <p className="m-0 line-clamp-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
              {displayTitle}
            </p>
            {description ? (
              <p className="m-0 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {description}
              </p>
            ) : status === "loading" ? (
              <p className="m-0 text-xs text-slate-400">{t("bookmarkCard.loading")}</p>
            ) : null}
          </div>
          {imageUrl && !imageFailed ? (
            <div className="hidden w-36 shrink-0 border-l border-slate-100 bg-slate-50 sm:block dark:border-slate-800 dark:bg-slate-900/40">
              <img
                src={imageUrl}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                loading="lazy"
                className="h-full max-h-28 w-full object-cover"
                onError={() => setImageFailed(true)}
              />
            </div>
          ) : null}
        </a>

        <div className="flex items-center justify-end gap-1 border-t border-slate-100 bg-slate-50/60 px-2.5 py-1 dark:border-slate-800 dark:bg-slate-900/30">
          {isEditable && fetchLinkPreview ? (
            <ButtonTooltip title={t("bookmarkCard.refresh")}>
              <button
                type="button"
                className="pdf-viewer-action"
                disabled={status === "loading"}
                aria-label={t("bookmarkCard.refresh")}
                onClick={() => setFetchAttempt((count) => count + 1)}
              >
                <RotateCw className={status === "loading" ? "animate-spin" : undefined} aria-hidden="true" />
              </button>
            </ButtonTooltip>
          ) : null}
          <ButtonTooltip title={t("bookmarkCard.openExternal")}>
            <a
              className="pdf-viewer-action"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("bookmarkCard.openExternal")}
            >
              <ExternalLink aria-hidden="true" />
            </a>
          </ButtonTooltip>
          {isEditable ? (
            <ButtonTooltip title={t("bookmarkCard.revertToLink")}>
              <button
                type="button"
                className="pdf-viewer-action"
                aria-label={t("bookmarkCard.revertToLink")}
                onClick={revertToPlainLink}
              >
                <Unlink aria-hidden="true" />
              </button>
            </ButtonTooltip>
          ) : null}
        </div>
      </div>
    </NodeViewWrapper>
  );
};

export const createBookmarkCardExtension = ({
  fetchLinkPreview,
}: {
  fetchLinkPreview?: FetchLinkPreview;
} = {}) =>
  BaseBookmarkCard.extend({
    addNodeView() {
      return ReactNodeViewRenderer((props) => (
        <BookmarkCardView {...props} fetchLinkPreview={fetchLinkPreview} />
      ));
    },
  });
