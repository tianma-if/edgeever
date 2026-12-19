import type { Editor } from "@tiptap/react";
import {
  applyImageAlignment,
  getResourceIdFromUrl,
  isAttachmentMoreControlTap,
  isNativeVideoAttachment,
  restoreNativeEditorContent,
} from "@edgeever/shared";
import { NEW_IMAGE_WIDTH_PERCENT, parseImageWidth } from "@edgeever/shared/image-display";
import { createImageInsertTransaction } from "@edgeever/shared/native-image-gallery";
import { stripMobileImageUploadPlaceholders } from "../../lib/mobile-image-upload-placeholder";
import { toProtectedResourceLoadPath } from "../../lib/mobile-protected-resources";
import {
  TRANSIENT_IMAGE_UPLOAD_META,
  type EditorDoc,
  type EditorResourceTarget,
} from "./types";

export const parseMobileResourceTarget = (value: string): EditorResourceTarget | null => {
  try {
    const parsed = JSON.parse(value) as Partial<EditorResourceTarget>;
    if (typeof parsed.href !== "string" || typeof parsed.filename !== "string") return null;
    if (parsed.kind !== "attachment" && parsed.kind !== "image") return null;
    const resourceId = getResourceIdFromUrl(parsed.href);
    if (!resourceId || (parsed.resourceId && parsed.resourceId !== resourceId)) return null;
    return { filename: parsed.filename, href: parsed.href, kind: parsed.kind, resourceId };
  } catch {
    return null;
  }
};

export const normalizeEditorAttachmentFilename = (label: string, resourceId: string) =>
  label.replace(/^\s*(?:附件[：:]|Attachment:)\s*/i, "").trim() || resourceId;

/** Accept both `/api/v1/resources/:id/blob` and bare `/api/v1/resources/:id` image srcs. */
export const getMobileImageResourceId = (href: string): string | null => {
  const fromBlob = getResourceIdFromUrl(href);
  if (fromBlob) return fromBlob;
  try {
    const parsed = new URL(href, "http://edgeever.local");
    const match = parsed.pathname.match(/^\/api\/v1\/resources\/([^/]+)\/?$/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
};

export const normalizeMobileResourceHref = (href: string, resourceId: string) => {
  if (getResourceIdFromUrl(href)) return href;
  if (href.startsWith("/api/v1/resources/")) {
    return `/api/v1/resources/${encodeURIComponent(resourceId)}/blob`;
  }
  return href;
};

export const buildImageResourceTargetJson = (figure: HTMLElement): string | null => {
  const href = figure.dataset.resourceHref ?? "";
  const resourceId = getMobileImageResourceId(href);
  if (!resourceId) return null;
  return JSON.stringify({
    filename: figure.dataset.resourceFilename || `image-${resourceId}`,
    href: normalizeMobileResourceHref(href, resourceId),
    kind: "image",
    resourceId,
  } satisfies EditorResourceTarget);
};

export const buildMobileImagePreviewPayload = (figure: HTMLElement): string => {
  const source = figure.dataset.resourceHref ?? "";
  const alt = figure.dataset.resourceFilename || "";
  const allFigures = typeof document !== "undefined"
    ? Array.from(document.querySelectorAll<HTMLElement>("figure.edgeever-image-node[data-resource-href]"))
    : [];
  const images = allFigures
    .map((fig) => ({
      alt: fig.dataset.resourceFilename || "",
      source: fig.dataset.resourceHref || "",
    }))
    .filter((img) => Boolean(img.source));

  let index = allFigures.indexOf(figure);
  if (index < 0 && source) {
    index = images.findIndex((img) => img.source === source);
  }

  return JSON.stringify({
    alt,
    source,
    index: Math.max(0, index),
    images: images.length > 0 ? images : [{ alt, source }],
  });
};

export const handleMobileResourceEvent = (
  event: Event,
  onResourcePress?: (targetJson: string) => Promise<void>,
  options?: {
    allowImagePreview?: boolean;
    allowVideoPreview?: boolean;
    onImagePreview?: (payloadJson: string) => Promise<void>;
    onVideoPreview?: (targetJson: string) => Promise<void>;
  },
) => {
  const element = event.target instanceof Element ? event.target : null;
  const link = element?.closest<HTMLAnchorElement>('a.edgeever-attachment-link, a[href*="/api/v1/resources/"]');
  const href = link?.getAttribute("href") ?? "";
  const resourceId = getResourceIdFromUrl(href) ?? getMobileImageResourceId(href);
  if (link && resourceId) {
    const filename = normalizeEditorAttachmentFilename(link.textContent ?? "", resourceId);
    const mimeType = link.getAttribute("data-attachment-mime-type")?.trim() || undefined;
    const targetJson = JSON.stringify({
      filename,
      href: normalizeMobileResourceHref(href, resourceId),
      kind: "attachment",
      ...(mimeType ? { mimeType } : {}),
      resourceId,
    } satisfies EditorResourceTarget);
    const isVideo = isNativeVideoAttachment(filename, mimeType, link.className);
    const moreControlTap = event instanceof MouseEvent
      && isAttachmentMoreControlTap(event, link.getBoundingClientRect());
    if (isVideo && event.type !== "contextmenu" && !moreControlTap && options?.allowVideoPreview && options.onVideoPreview) {
      event.preventDefault();
      event.stopPropagation();
      void options.onVideoPreview(targetJson);
      return true;
    }
    if (onResourcePress) {
      event.preventDefault();
      event.stopPropagation();
      void onResourcePress(targetJson);
      return true;
    }
  }

  const imageFigure = element?.closest<HTMLElement>("figure.edgeever-image-node");
  const imageHref = imageFigure?.dataset.resourceHref ?? "";
  if (!imageFigure || !imageHref) return false;

  const imageActionRequested = event.type === "contextmenu" || Boolean(element?.closest(".edgeever-image-actions"));
  if (imageActionRequested && onResourcePress) {
    const targetJson = buildImageResourceTargetJson(imageFigure);
    if (!targetJson) return false;
    event.preventDefault();
    event.stopPropagation();
    void onResourcePress(targetJson);
    return true;
  }

  // Viewer: plain image tap opens native fullscreen preview.
  if (options?.allowImagePreview && options.onImagePreview && !imageActionRequested) {
    event.preventDefault();
    event.stopPropagation();
    void options.onImagePreview(buildMobileImagePreviewPayload(imageFigure));
    return true;
  }

  return false;
};

export const resolveUrl = (source: string, baseUrl: string) => {
  if (!source.startsWith("/")) {
    return source;
  }
  return `${baseUrl.replace(/\/+$/, "")}${source}`;
};

export const mapImageSources = (doc: EditorDoc, mapSource: (source: string) => string): EditorDoc => {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(visit);
    }
    if (!value || typeof value !== "object") {
      return value;
    }
    const node = value as Record<string, unknown>;
    const next = Object.fromEntries(Object.entries(node).map(([key, child]) => [key, visit(child)]));
    if (node.type === "image" && next.attrs && typeof next.attrs === "object") {
      const attrs = next.attrs as Record<string, unknown>;
      if (typeof attrs.src === "string") {
        next.attrs = { ...attrs, src: mapSource(attrs.src) };
      }
    }
    return next;
  };

  return visit(doc) as EditorDoc;
};

export const resolveImageSources = (doc: EditorDoc, baseUrl: string) =>
  mapImageSources(doc, (source) => resolveUrl(source, baseUrl));

export const normalizeImageSources = (doc: EditorDoc, baseUrl: string) => {
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");
  return mapImageSources(doc, (source) => (source.startsWith(`${normalizedBaseUrl}/`) ? source.slice(normalizedBaseUrl.length) : source));
};

export const getPersistableEditorDoc = (doc: EditorDoc, baseUrl: string) =>
  normalizeImageSources(
    restoreNativeEditorContent(stripMobileImageUploadPlaceholders(doc)),
    baseUrl,
  );

export const normalizeProtectedResourceSource = (source: string, baseUrl: string) =>
  // Shared normalizer adds `/blob` so editor loads hit the API blob route even when
  // note content stores the bare `/api/v1/resources/:id` form.
  toProtectedResourceLoadPath(source, baseUrl);

export const applyImageWidth = (
  element: HTMLElement,
  attributes: Record<string, unknown>,
): number => {
  const width = parseImageWidth(attributes.width) ?? NEW_IMAGE_WIDTH_PERCENT;
  element.style.width = `${width}%`;
  element.dataset.width = String(width);
  applyImageAlignment(element, attributes.alignment);
  return width;
};

export type ImageUploadPlaceholderMatch = { nodeSize: number; pos: number };
export type AttachmentRange = { from: number; linkAttrs: Record<string, unknown>; to: number };

export const findMobileAttachmentRange = (editor: Editor, resourceId: string): AttachmentRange | null => {
  let match: AttachmentRange | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const resourceLink = node.marks.find((mark) =>
      mark.type.name === "link" &&
      typeof mark.attrs.href === "string" &&
      getResourceIdFromUrl(mark.attrs.href) === resourceId,
    );
    if (!resourceLink) return;
    match = { from: pos, linkAttrs: resourceLink.attrs, to: pos + node.nodeSize };
    return false;
  });
  return match;
};

export const findMobileImageRange = (editor: Editor, resourceId: string): ImageUploadPlaceholderMatch | null => {
  let match: ImageUploadPlaceholderMatch | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "image" && typeof node.attrs.src === "string" && getResourceIdFromUrl(node.attrs.src) === resourceId) {
      match = { nodeSize: node.nodeSize, pos };
      return false;
    }
  });
  return match;
};

const findImageUploadPlaceholder = (
  editor: Editor,
  source: string,
): ImageUploadPlaceholderMatch | null => {
  let match: ImageUploadPlaceholderMatch | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "image" && node.attrs.src === source) {
      match = { nodeSize: node.nodeSize, pos };
      return false;
    }
  });
  return match as ImageUploadPlaceholderMatch | null;
};

export const insertImageUploadPlaceholder = (
  editor: Editor,
  source: string,
  alt: string,
  previewDataUrl: string,
  selection: { from: number; to: number } | null,
) => {
  const imageType = editor.schema.nodes.image;
  if (!imageType) {
    return;
  }
  const tr = createImageInsertTransaction(editor.state, {
    alt,
    src: source,
    title: previewDataUrl,
    width: NEW_IMAGE_WIDTH_PERCENT,
  }, selection ?? editor.state.selection);
  tr.setMeta(TRANSIENT_IMAGE_UPLOAD_META, true);
  editor.view.dispatch(tr);
};

export const replaceImageUploadPlaceholder = (
  editor: Editor,
  placeholderSource: string,
  imageSource: string,
  alt: string,
) => {
  const match = placeholderSource ? findImageUploadPlaceholder(editor, placeholderSource) : null;
  if (!match) {
    if (!editor.schema.nodes.image) {
      return;
    }
    const tr = createImageInsertTransaction(editor.state, {
      alt,
      src: imageSource,
      title: null,
      width: NEW_IMAGE_WIDTH_PERCENT,
    }, editor.state.selection);
    editor.view.dispatch(tr);
    return;
  }
  editor.chain().command(({ tr, dispatch }) => {
    const node = tr.doc.nodeAt(match.pos);
    if (!node) {
      return false;
    }
    tr.setNodeMarkup(match.pos, node.type, { ...node.attrs, alt, src: imageSource, title: null });
    dispatch?.(tr);
    return true;
  }).run();
};

export const removeImageUploadPlaceholder = (editor: Editor, source: string) => {
  const match = findImageUploadPlaceholder(editor, source);
  if (!match) {
    return;
  }
  editor.chain().command(({ tr, dispatch }) => {
    tr.delete(match.pos, match.pos + match.nodeSize);
    tr.setMeta(TRANSIENT_IMAGE_UPLOAD_META, true);
    dispatch?.(tr);
    return true;
  }).run();
};
