import type { Editor } from "@tiptap/core";
import { toCanvas } from "html-to-image";
import { prepareNoteImageAssets } from "@edgeever/shared/note-image-fonts";
import { noteImageAssetUrls } from "@edgeever/shared/note-image-assets";
import {
  NOTE_IMAGE_BACKGROUND_COLORS,
  NOTE_IMAGE_CARD_WIDTH_PIXELS,
  NOTE_IMAGE_THEMES,
  buildImageExportBasename,
  buildNoteImageCardMarkup,
  generateCardCss,
  planNativeNoteImageRender,
  prepareNoteImageContent,
  resolveTheme,
} from "@edgeever/shared/note-image-card";
import type { ImageExportRequest, PostBridgeMessage } from "./bridge-types";

const IMAGE_EXPORT_CHUNK_SIZE = 256 * 1024;

async function blobToBytes(blob: Blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

export async function exportNoteImage(
  editor: Editor,
  request: ImageExportRequest,
  post: PostBridgeMessage,
) {
  if (!request.requestId || (request.format !== "png" && request.format !== "jpeg")) return;
  const resolvedTheme = resolveTheme(request.background, request.theme);
  const fontStyle = request.fontStyle ?? "auto";
  const fontSize = request.fontSize ?? "lg";
  const cardWidth = request.cardWidth ?? "wide";
  const targetWidth = NOTE_IMAGE_CARD_WIDTH_PIXELS[cardWidth] || NOTE_IMAGE_CARD_WIDTH_PIXELS.wide;
  const themeCfg = NOTE_IMAGE_THEMES[resolvedTheme] || NOTE_IMAGE_THEMES.aurora;

  const editorClone = editor.view.dom.cloneNode(true) as HTMLElement;
  editorClone.removeAttribute("contenteditable");
  editorClone.querySelectorAll("button, [contenteditable='true']").forEach((element) => {
    element.removeAttribute("contenteditable");
    if (element instanceof HTMLButtonElement) element.remove();
  });

  prepareNoteImageContent(editorClone);
  const bodyHtml = editorClone.innerHTML;

  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-100000px;top:0;width:${targetWidth}px;pointer-events:none;`;
  const style = document.createElement("style");
  style.textContent = generateCardCss({ theme: resolvedTheme, fontStyle, fontSize, cardWidth });

  const cardMarkup = buildNoteImageCardMarkup({
    title: request.title || request.fallbackTitle,
    notebook: request.notebook,
    tags: request.tags,
    updatedAt: request.updatedAt,
    bodyHtml,
    theme: resolvedTheme,
    fontStyle,
    showTitle: request.showTitle ?? false,
    showNotebook: request.showNotebook ?? false,
    showTags: request.showTags ?? false,
    showUpdatedAt: request.showUpdatedAt ?? true,
    showBranding: request.branding ?? true,
  });

  host.appendChild(style);
  host.insertAdjacentHTML("beforeend", cardMarkup);
  const documentRoot = host.lastElementChild as HTMLElement;
  documentRoot.style.width = `${targetWidth}px`;
  documentRoot.style.maxWidth = "none";
  documentRoot.style.margin = "0";

  document.body.appendChild(host);

  try {
    post({ type: "imageExportFontStatus", requestId: request.requestId, status: "loading" });
    const assets = await prepareNoteImageAssets({
      theme: resolvedTheme,
      fontStyle,
      text: [request.title, request.notebook, ...(request.tags || []), request.updatedAt, bodyHtml].join(" "),
      urls: noteImageAssetUrls,
    });
    post({
      type: "imageExportFontStatus",
      requestId: request.requestId,
      status: assets.fontFallback ? "fallback" : "ready",
    });
    void assets.fontsReady?.then(() => post({ type: "imageExportFontsReady", requestId: request.requestId }), () => {});
    style.textContent = assets.css + generateCardCss({ theme: resolvedTheme, fontStyle, fontSize, cardWidth });
    const images = Array.from(documentRoot.querySelectorAll<HTMLImageElement>("img"));
    await Promise.race([
      Promise.all([
        document.fonts?.ready,
        ...images.map(async (image) => {
          if (image.complete) return;
          try { await image.decode(); } catch { /* Export the readable remainder. */ }
        }),
      ]),
      new Promise<void>((resolve) => window.setTimeout(resolve, 8_000)),
    ]);
    const exportedImages = Array.from(
      documentRoot.querySelectorAll<HTMLImageElement>(".edgeever-card-body img"),
    );
    const failedImages = exportedImages.filter((image) => !image.complete || image.naturalWidth === 0).length;
    const totalHeight = Math.max(1, Math.ceil(documentRoot.getBoundingClientRect().height));
    const renderPlan = planNativeNoteImageRender(targetWidth, totalHeight);
    let embedFailedImages = 0;
    let captureRoot = documentRoot;
    let captureWrapper: HTMLDivElement | null = null;
    if (renderPlan.sourceScale < 1) {
      captureWrapper = document.createElement("div");
      captureWrapper.style.cssText = `position:relative;width:${renderPlan.sourceWidth}px;height:${renderPlan.sourceHeight}px;overflow:hidden;`;
      documentRoot.replaceWith(captureWrapper);
      captureWrapper.appendChild(documentRoot);
      documentRoot.style.transform = `scale(${renderPlan.sourceScale})`;
      documentRoot.style.transformOrigin = "top left";
      captureRoot = captureWrapper;
    }
    const backgroundColor = NOTE_IMAGE_BACKGROUND_COLORS[resolvedTheme] || themeCfg.canvasBg;

    const missingImagePlaceholder = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
    const renderCanvas = (root: HTMLElement, width: number, height: number) => toCanvas(root, {
      backgroundColor,
      cacheBust: false,
      height,
      imagePlaceholder: missingImagePlaceholder,
      onImageErrorHandler: (event) => {
        embedFailedImages += 1;
        if (event instanceof Event && event.target instanceof HTMLImageElement) {
          event.target.src = missingImagePlaceholder;
        }
      },
      pixelRatio: renderPlan.pixelRatio,
      fontEmbedCSS: assets.fontCss,
      width,
    });
    let canvas: HTMLCanvasElement;
    try {
      canvas = await renderCanvas(captureRoot, renderPlan.sourceWidth, renderPlan.sourceHeight);
    } catch {
      const retryScale = renderPlan.sourceScale * 0.75;
      if (retryScale < 0.5) throw new Error("NOTE_IMAGE_RENDER_FAILED");
      const retryWidth = Math.max(1, Math.floor(targetWidth * retryScale));
      const retryHeight = Math.max(1, Math.floor(totalHeight * retryScale));
      if (!captureWrapper) {
        captureWrapper = document.createElement("div");
        documentRoot.replaceWith(captureWrapper);
        captureWrapper.appendChild(documentRoot);
      }
      captureWrapper.style.cssText = `position:relative;width:${retryWidth}px;height:${retryHeight}px;overflow:hidden;`;
      documentRoot.style.transform = `scale(${retryScale})`;
      documentRoot.style.transformOrigin = "top left";
      try {
        canvas = await renderCanvas(captureWrapper, retryWidth, retryHeight);
      } catch {
        throw new Error("NOTE_IMAGE_RENDER_FAILED");
      }
    }
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error("Image renderer returned an empty file"))),
        request.format === "jpeg" ? "image/jpeg" : "image/png",
        request.format === "jpeg" ? 0.92 : 1,
      );
    });

    const extension = request.format === "jpeg" ? "jpg" : "png";
    const basename = buildImageExportBasename(request.title, request.fallbackTitle);
    const bytes = await blobToBytes(blob);
    const filename = `${basename}.${extension}`;
    const mimeType = request.format === "jpeg" ? "image/jpeg" : "image/png";
    const base64 = bytesToBase64(bytes);
    for (let offset = 0; offset < base64.length; offset += IMAGE_EXPORT_CHUNK_SIZE) {
      post({
        type: "imageExportChunk",
        requestId: request.requestId,
        chunk: base64.slice(offset, offset + IMAGE_EXPORT_CHUNK_SIZE),
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    post({
      type: "imageExportComplete",
      fontFallback: assets.fontFallback,
      requestId: request.requestId,
      filename,
      mimeType,
      width: canvas.width,
      height: canvas.height,
      totalImages: exportedImages.length,
      failedImages: Math.min(exportedImages.length, failedImages + embedFailedImages),
    });
  } catch (error) {
    post({
      type: "imageExportError",
      requestId: request.requestId,
      message: error instanceof Error ? error.message : "Image export failed",
    });
  } finally {
    host.remove();
  }
}
