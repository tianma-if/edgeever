import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { isNativeVideoAttachment } from "./native-attachment-content";
import { getResourceIdFromUrl } from "./resource-links";

export type NativeVideoPreviewTarget = {
  filename: string;
  href: string;
  kind: "attachment";
  mimeType?: string;
  resourceId: string;
};

export type NativeVideoAttachmentEntry = {
  from: number;
  to: number;
  target: NativeVideoPreviewTarget;
  occurrenceIndex: number;
};

export type NativeVideoPreviewOptions = {
  loadThumbnail: (targetJson: string) => Promise<string | null>;
  onPlay: (targetJson: string) => void | Promise<void>;
  onContextAction?: (targetJson: string) => void | Promise<void>;
  getPlayLabel?: (filename: string) => string;
};

const VIDEO_PREVIEW_PLUGIN_KEY = new PluginKey("edgeeverNativeVideoPreview");
const LONG_PRESS_DURATION_MS = 480;
const PLAY_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">'
  + '<path d="M8.5 5.75a1 1 0 0 1 1.52-.85l9.25 5.75a1 1 0 0 1 0 1.7l-9.25 5.75A1 1 0 0 1 8.5 17.25V5.75Z"/>'
  + "</svg>";

const normalizeAttachmentFilename = (label: string, resourceId: string) =>
  label.replace(/^\s*(?:附件[：:]|Attachment:)\s*/i, "").trim() || resourceId;

export const getNativeVideoResourceId = (href: string): string | null => {
  const fromBlob = getResourceIdFromUrl(href);
  if (fromBlob) return fromBlob;
  try {
    const parsed = new URL(href, "http://edgeever.local");
    const match = parsed.pathname.match(/^\/api\/v1\/resources\/([^/]+)\/?$/);
    if (match?.[1] && match[1] !== "blob") {
      return decodeURIComponent(match[1]);
    }
  } catch {
    // Ignore malformed hrefs.
  }
  return null;
};

export const normalizeNativeVideoHref = (href: string, resourceId: string): string => {
  if (getResourceIdFromUrl(href)) return href;
  if (href.startsWith("/api/v1/resources/") || href.includes("/api/v1/resources/")) {
    return `/api/v1/resources/${encodeURIComponent(resourceId)}/blob`;
  }
  return href;
};

export const collectNativeVideoAttachments = (
  doc: ProseMirrorNode,
): NativeVideoAttachmentEntry[] => {
  type RawSegment = {
    from: number;
    to: number;
    href: string;
    resourceId: string;
    text: string;
    attachmentFilename?: string;
    mimeType?: string;
    className?: string;
  };

  const segments: RawSegment[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const linkMark = node.marks.find(
      (mark) => mark.type.name === "link" && typeof mark.attrs?.href === "string",
    );
    if (!linkMark) return;
    const href = String(linkMark.attrs.href ?? "");
    const resourceId = getNativeVideoResourceId(href);
    if (!resourceId) return;
    const attachmentFilename = typeof linkMark.attrs.attachmentFilename === "string"
      ? linkMark.attrs.attachmentFilename.trim()
      : "";
    const mimeType = typeof linkMark.attrs.attachmentMimeType === "string"
      ? linkMark.attrs.attachmentMimeType.trim()
      : "";
    const className = typeof linkMark.attrs.class === "string"
      ? linkMark.attrs.class
      : "";
    segments.push({
      from: pos,
      to: pos + node.nodeSize,
      href,
      resourceId,
      text: node.text,
      attachmentFilename: attachmentFilename || undefined,
      mimeType: mimeType || undefined,
      className: className || undefined,
    });
  });

  // Merge adjacent text segments belonging to the same attachment link mark.
  const merged: RawSegment[] = [];
  for (const segment of segments) {
    const previous = merged[merged.length - 1];
    if (
      previous
      && previous.to === segment.from
      && previous.href === segment.href
      && previous.resourceId === segment.resourceId
    ) {
      previous.to = segment.to;
      previous.text += segment.text;
      if (!previous.attachmentFilename && segment.attachmentFilename) {
        previous.attachmentFilename = segment.attachmentFilename;
      }
      if (!previous.mimeType && segment.mimeType) {
        previous.mimeType = segment.mimeType;
      }
      if (!previous.className && segment.className) {
        previous.className = segment.className;
      }
    } else {
      merged.push({ ...segment });
    }
  }

  const occurrenceCounts = new Map<string, number>();
  const entries: NativeVideoAttachmentEntry[] = [];
  for (const segment of merged) {
    const filename = segment.attachmentFilename
      || normalizeAttachmentFilename(segment.text, segment.resourceId);
    if (!isNativeVideoAttachment(filename, segment.mimeType, segment.className)) {
      continue;
    }
    const occurrenceIndex = occurrenceCounts.get(segment.resourceId) ?? 0;
    occurrenceCounts.set(segment.resourceId, occurrenceIndex + 1);
    entries.push({
      from: segment.from,
      to: segment.to,
      occurrenceIndex,
      target: {
        filename,
        href: normalizeNativeVideoHref(segment.href, segment.resourceId),
        kind: "attachment",
        ...(segment.mimeType ? { mimeType: segment.mimeType } : {}),
        resourceId: segment.resourceId,
      },
    });
  }

  return entries;
};

export const NATIVE_VIDEO_PREVIEW_CSS = `
  .edgeever-prose a.edgeever-attachment-link:has(+ .edgeever-video-preview-card),
  .ProseMirror a.edgeever-attachment-link:has(+ .edgeever-video-preview-card),
  .edgeever-prose a[href*="/api/v1/resources/"]:has(+ .edgeever-video-preview-card),
  .ProseMirror a[href*="/api/v1/resources/"]:has(+ .edgeever-video-preview-card),
  .edgeever-editor-content a.edgeever-attachment-link:has(+ .edgeever-video-preview-card),
  .edgeever-editor-content a[href*="/api/v1/resources/"]:has(+ .edgeever-video-preview-card) {
    margin-bottom: 0 !important;
    border-bottom-left-radius: 0 !important;
    border-bottom-right-radius: 0 !important;
    border-bottom-width: 0 !important;
  }

  .edgeever-video-preview-card {
    display: block;
    width: 100%;
    margin: 0 0 8px 0;
    border: 1px solid var(--edgeever-video-border, #cbd5e1);
    border-top: 1px solid var(--edgeever-video-divider, #e2e8f0);
    border-radius: 0 0 10px 10px;
    overflow: hidden;
    background: var(--edgeever-video-stage, #0f172a);
    box-sizing: border-box;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .edgeever-video-preview-trigger {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 16 / 9;
    max-height: 260px;
    padding: 0;
    margin: 0;
    border: 0;
    background: var(--edgeever-video-stage, #0f172a);
    overflow: hidden;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .edgeever-video-preview-card[data-state="loading"] .edgeever-video-preview-trigger::before {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(
      110deg,
      rgba(30, 41, 59, 0.25) 25%,
      rgba(71, 85, 105, 0.35) 50%,
      rgba(30, 41, 59, 0.25) 75%
    );
    background-size: 200% 100%;
    animation: edgeever-video-shimmer 1.6s ease-in-out infinite;
    pointer-events: none;
  }

  @keyframes edgeever-video-shimmer {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }

  .edgeever-video-preview-poster {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    opacity: 0;
    transition: opacity 180ms ease-out;
    pointer-events: none;
    margin: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
  }

  .edgeever-video-preview-card[data-state="ready"] .edgeever-video-preview-poster {
    opacity: 1;
  }

  .edgeever-video-preview-scrim {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      circle at center,
      rgba(15, 23, 42, 0.12) 0%,
      rgba(15, 23, 42, 0.36) 100%
    );
    pointer-events: none;
  }

  .edgeever-video-preview-play {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 48px;
    height: 48px;
    border-radius: 9999px;
    border: 1.5px solid rgba(255, 255, 255, 0.88);
    background: rgba(15, 23, 42, 0.72);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }

  .edgeever-video-preview-play svg {
    transform: translateX(1.5px);
  }

  .edgeever-video-preview-trigger:active .edgeever-video-preview-play {
    transform: translate(-50%, -50%) scale(0.94);
    background: rgba(15, 23, 42, 0.86);
  }

  html[data-theme="dark"] .edgeever-video-preview-card {
    --edgeever-video-border: #334155;
    --edgeever-video-divider: #334155;
    --edgeever-video-stage: #0b1120;
  }
`;

export const createNativeVideoPreviewExtension = (
  options: NativeVideoPreviewOptions,
) => {
  const resolvedThumbnails = new Map<string, string>();
  const inFlightRequests = new Map<string, Promise<string | null>>();

  const fetchThumbnail = (
    resourceId: string,
    targetJson: string,
  ): Promise<string | null> => {
    const cached = resolvedThumbnails.get(resourceId);
    if (cached) return Promise.resolve(cached);
    const existing = inFlightRequests.get(resourceId);
    if (existing) return existing;

    const promise = Promise.resolve()
      .then(() => options.loadThumbnail(targetJson))
      .then((url) => {
        const normalized = typeof url === "string" ? url.trim() : "";
        if (normalized) {
          resolvedThumbnails.set(resourceId, normalized);
          return normalized;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        inFlightRequests.delete(resourceId);
      });

    inFlightRequests.set(resourceId, promise);
    return promise;
  };

  const buildCardElement = (entry: NativeVideoAttachmentEntry): HTMLElement => {
    const targetJson = JSON.stringify(entry.target);
    const card = document.createElement("span");
    card.className = "edgeever-video-preview-card";
    card.setAttribute("contenteditable", "false");
    card.dataset.videoResourceId = entry.target.resourceId;
    card.dataset.videoHref = entry.target.href;
    card.dataset.videoFilename = entry.target.filename;
    if (entry.target.mimeType) {
      card.dataset.videoMimeType = entry.target.mimeType;
    }

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "edgeever-video-preview-trigger";
    trigger.setAttribute(
      "aria-label",
      options.getPlayLabel
        ? options.getPlayLabel(entry.target.filename)
        : `Play ${entry.target.filename}`,
    );

    const img = document.createElement("img");
    img.className = "edgeever-video-preview-poster";
    img.alt = entry.target.filename;
    img.decoding = "async";

    const scrim = document.createElement("span");
    scrim.className = "edgeever-video-preview-scrim";
    scrim.setAttribute("aria-hidden", "true");

    const playBadge = document.createElement("span");
    playBadge.className = "edgeever-video-preview-play";
    playBadge.setAttribute("aria-hidden", "true");
    playBadge.innerHTML = PLAY_ICON_SVG;

    trigger.appendChild(img);
    trigger.appendChild(scrim);
    trigger.appendChild(playBadge);
    card.appendChild(trigger);

    const applyThumbnailUrl = (url: string | null) => {
      if (!url) {
        card.dataset.state = "error";
        return;
      }
      img.onload = () => {
        card.dataset.state = "ready";
      };
      img.onerror = () => {
        resolvedThumbnails.delete(entry.target.resourceId);
        card.dataset.state = "error";
      };
      img.src = url;
      if (img.complete && img.naturalWidth > 0) {
        card.dataset.state = "ready";
      }
    };

    const cached = resolvedThumbnails.get(entry.target.resourceId);
    if (cached) {
      card.dataset.state = "ready";
      applyThumbnailUrl(cached);
    } else {
      card.dataset.state = "loading";
      let requested = false;
      const startLoad = () => {
        if (requested) return;
        requested = true;
        void fetchThumbnail(entry.target.resourceId, targetJson).then((url) => {
          applyThumbnailUrl(url);
        });
      };

      if (typeof IntersectionObserver !== "undefined") {
        const observer = new IntersectionObserver(
          (entries) => {
            if (entries.some((item) => item.isIntersecting)) {
              observer.disconnect();
              startLoad();
            }
          },
          { rootMargin: "220px 0px" },
        );
        observer.observe(card);
      } else {
        startLoad();
      }
    }

    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let suppressClickUntil = 0;

    const clearLongPress = () => {
      if (longPressTimer !== null) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };

    if (options.onContextAction) {
      trigger.addEventListener(
        "touchstart",
        () => {
          clearLongPress();
          longPressTimer = setTimeout(() => {
            longPressTimer = null;
            suppressClickUntil = Date.now() + 700;
            void options.onContextAction?.(targetJson);
          }, LONG_PRESS_DURATION_MS);
        },
        { passive: true },
      );
      trigger.addEventListener("touchend", clearLongPress, { passive: true });
      trigger.addEventListener("touchmove", clearLongPress, { passive: true });
      trigger.addEventListener("touchcancel", clearLongPress, { passive: true });
      trigger.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        clearLongPress();
        suppressClickUntil = Date.now() + 700;
        void options.onContextAction?.(targetJson);
      });
    }

    trigger.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() < suppressClickUntil) {
        return;
      }
      void options.onPlay(targetJson);
    });

    return card;
  };

  return Extension.create({
    name: "edgeeverNativeVideoPreview",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: VIDEO_PREVIEW_PLUGIN_KEY,
          props: {
            decorations(state) {
              const entries = collectNativeVideoAttachments(state.doc);
              if (entries.length === 0) return DecorationSet.empty;
              const decorations = entries.map((entry) =>
                Decoration.widget(
                  entry.to,
                  () => buildCardElement(entry),
                  {
                    side: 1,
                    key: `video-preview:${entry.target.resourceId}:${entry.occurrenceIndex}`,
                    ignoreEvent: () => true,
                  },
                ),
              );
              return DecorationSet.create(state.doc, decorations);
            },
          },
        }),
      ];
    },
  });
};
