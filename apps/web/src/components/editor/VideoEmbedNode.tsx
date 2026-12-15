import {
  VideoEmbed as BaseVideoEmbed,
  isAllowedVideoEmbedIframeSrc,
  isBilibiliShortVideoUrl,
  normalizeVideoEmbedAttributes,
  parseExternalVideoUrl,
  type VideoEmbedProvider,
} from "@edgeever/shared";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { ChevronDown, ChevronUp, Clapperboard, ExternalLink, Loader2, RotateCw, Unlink } from "lucide-react";
import { useEffect, useState, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { pauseOtherMediaPlayers } from "@/components/attachments/pause-other-media";
import { ButtonTooltip } from "@/components/ui/button-tooltip";

export type ResolveVideoShortUrl = (url: string) => Promise<{ resolvedUrl: string } | null>;

const providerLabelKey = (provider: VideoEmbedProvider) => {
  switch (provider) {
    case "bilibili": return "videoEmbed.bilibili";
    case "youtube": return "videoEmbed.youtube";
    case "direct": return "videoEmbed.direct";
  }
};

export const VideoEmbedCard = ({
  node,
  editor,
  getPos,
  updateAttributes,
  resolveShortUrl,
}: NodeViewProps & {
  resolveShortUrl?: ResolveVideoShortUrl;
}) => {
  const { t } = useTranslation();
  const attributes = normalizeVideoEmbedAttributes(node.attrs);
  const [localResolvedUrl, setLocalResolvedUrl] = useState("");
  const [shortLinkStatus, setShortLinkStatus] = useState<"idle" | "resolving" | "failed">("idle");
  const [resolveAttempt, setResolveAttempt] = useState(0);
  const [directFailed, setDirectFailed] = useState(false);
  const [localCollapsed, setLocalCollapsed] = useState<boolean | null>(null);

  const rawUrl = attributes?.url ?? "";
  const storedResolvedUrl = attributes?.resolvedUrl ?? "";
  const effectiveSourceUrl = storedResolvedUrl || localResolvedUrl || rawUrl;
  const effectiveParsed = effectiveSourceUrl ? parseExternalVideoUrl(effectiveSourceUrl) : null;
  const effectiveProvider: VideoEmbedProvider = effectiveParsed?.provider ?? attributes?.provider ?? "youtube";
  const effectiveEmbedUrl = effectiveParsed?.embedUrl ?? attributes?.embedUrl ?? "";
  const isUnresolvedShortLink = Boolean(
    rawUrl
    && !effectiveEmbedUrl
    && isBilibiliShortVideoUrl(rawUrl),
  );
  const isEditable = editor.isEditable;
  const collapsed = isEditable
    ? Boolean(attributes?.collapsed)
    : (localCollapsed ?? Boolean(attributes?.collapsed));

  useEffect(() => {
    setDirectFailed(false);
  }, [effectiveEmbedUrl]);

  useEffect(() => {
    if (!isUnresolvedShortLink || !resolveShortUrl) return;
    let cancelled = false;
    setShortLinkStatus("resolving");
    void resolveShortUrl(rawUrl).then(
      (result) => {
        if (cancelled) return;
        const candidate = result?.resolvedUrl ? parseExternalVideoUrl(result.resolvedUrl) : null;
        if (!candidate || candidate.isShortLink || candidate.provider !== "bilibili" || !candidate.embedUrl) {
          setShortLinkStatus("failed");
          return;
        }
        setShortLinkStatus("idle");
        setLocalResolvedUrl(candidate.sourceUrl);
        if (editor.isEditable) {
          updateAttributes({
            resolvedUrl: candidate.sourceUrl,
            provider: candidate.provider,
            embedUrl: candidate.embedUrl,
          });
        }
      },
      () => {
        if (!cancelled) setShortLinkStatus("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [editor.isEditable, isUnresolvedShortLink, rawUrl, resolveAttempt, resolveShortUrl, updateAttributes]);

  if (!attributes) return null;

  const displayLabel = attributes.title || effectiveSourceUrl;
  const providerLabel = t(providerLabelKey(effectiveProvider));

  const toggleCollapsed = () => {
    const next = !collapsed;
    if (isEditable) {
      updateAttributes({ collapsed: next });
    } else {
      setLocalCollapsed(next);
    }
  };

  const revertToPlainLink = () => {
    if (!isEditable || typeof getPos !== "function") return;
    const pos = getPos();
    if (typeof pos !== "number") return;
    const href = effectiveSourceUrl;
    const text = attributes.title || href;
    editor
      .chain()
      .insertContentAt(
        { from: pos, to: pos + node.nodeSize },
        {
          type: "paragraph",
          content: [{
            type: "text",
            text,
            marks: [{ type: "link", attrs: { href } }],
          }],
        },
      )
      .run();
    if (typeof requestAnimationFrame === "function") {
      editor.commands.focus();
    }
  };

  const handleVideoPlay = (event: SyntheticEvent<HTMLVideoElement>) => {
    pauseOtherMediaPlayers(event.currentTarget);
  };

  return (
    <NodeViewWrapper
      className="edgeever-video-embed-node my-3"
      data-video-url={rawUrl}
      data-video-provider={effectiveProvider}
      contentEditable={false}
    >
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-card shadow-sm">
        <div className="flex min-h-11 items-center gap-2 border-b border-slate-100 px-3 py-1.5">
          <button
            type="button"
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
            aria-expanded={!collapsed}
            onClick={toggleCollapsed}
          >
            <Clapperboard className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
              {providerLabel}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs text-slate-500">
              {displayLabel}
            </span>
          </button>

          <ButtonTooltip title={t("videoEmbed.openExternal")}>
            <a
              className="pdf-viewer-action"
              href={effectiveSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("videoEmbed.openExternal")}
            >
              <ExternalLink aria-hidden="true" />
            </a>
          </ButtonTooltip>

          {isEditable ? (
            <ButtonTooltip title={t("videoEmbed.revertToLink")}>
              <button
                type="button"
                className="pdf-viewer-action"
                aria-label={t("videoEmbed.revertToLink")}
                onClick={revertToPlainLink}
              >
                <Unlink aria-hidden="true" />
              </button>
            </ButtonTooltip>
          ) : null}

          <ButtonTooltip title={collapsed ? t("videoEmbed.expand") : t("videoEmbed.collapse")}>
            <button
              type="button"
              className="pdf-viewer-action"
              aria-label={collapsed ? t("videoEmbed.expand") : t("videoEmbed.collapse")}
              aria-expanded={!collapsed}
              onClick={toggleCollapsed}
            >
              {collapsed ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
            </button>
          </ButtonTooltip>
        </div>

        {!collapsed ? (
          effectiveProvider === "direct" && effectiveEmbedUrl ? (
            directFailed ? (
              <div className="flex items-center justify-between gap-3 px-3 py-3 text-sm text-slate-500" role="status">
                <span>{t("videoEmbed.directUnavailable")}</span>
                <a
                  className="shrink-0 text-xs font-medium text-slate-700 underline underline-offset-2"
                  href={effectiveSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t("videoEmbed.openExternal")}
                </a>
              </div>
            ) : (
              <video
                className="aspect-video w-full bg-slate-950 object-contain"
                controls
                controlsList="nodownload"
                data-edgeever-video-player
                playsInline
                preload="metadata"
                src={effectiveEmbedUrl}
                aria-label={displayLabel}
                onError={() => setDirectFailed(true)}
                onPlay={handleVideoPlay}
              />
            )
          ) : effectiveEmbedUrl && isAllowedVideoEmbedIframeSrc(effectiveEmbedUrl) ? (
            <iframe
              className="aspect-video w-full border-0 bg-slate-950"
              src={effectiveEmbedUrl}
              title={t("videoEmbed.iframeTitle", { label: displayLabel })}
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            />
          ) : (
            <div className="flex items-center justify-between gap-3 px-3 py-3 text-sm text-slate-500" role="status">
              <span className="flex items-center gap-2">
                {shortLinkStatus === "resolving" ? (
                  <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-hidden="true" />
                ) : null}
                <span>
                  {shortLinkStatus === "resolving"
                    ? t("videoEmbed.resolvingShortLink")
                    : t("videoEmbed.shortLinkFallback")}
                </span>
              </span>
              {shortLinkStatus !== "resolving" && resolveShortUrl ? (
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  onClick={() => setResolveAttempt((count) => count + 1)}
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  <span>{t("videoEmbed.retryResolve")}</span>
                </button>
              ) : null}
            </div>
          )
        ) : null}
      </div>
    </NodeViewWrapper>
  );
};

export const createVideoEmbedExtension = ({
  resolveShortUrl,
}: {
  resolveShortUrl?: ResolveVideoShortUrl;
} = {}) => BaseVideoEmbed.extend({
  addNodeView() {
    return ReactNodeViewRenderer((props) => (
      <VideoEmbedCard {...props} resolveShortUrl={resolveShortUrl} />
    ));
  },
});
