import type { Editor } from "@tiptap/react";
import { toCanvas } from "html-to-image";
import {
  NOTE_IMAGE_BACKGROUND_COLORS,
  NOTE_IMAGE_CARD_WIDTH_PIXELS,
  NOTE_IMAGE_THEMES,
  buildImageExportBasename,
  buildNoteImageCardMarkup,
  generateCardCss,
  prepareNoteImageContent,
  resolveTheme,
} from "@edgeever/shared/note-image-card";
import { prepareNoteImageAssets } from "@edgeever/shared/note-image-fonts";
import { noteImageAssetUrls } from "../note-image-asset-urls";
import { planMobileNoteImageRender } from "../../lib/mobile-note-image-export";
import { IMAGE_EXPORT_CHUNK_BYTES, type ImageExportRequest } from "./types";

export const runMobileNoteImageExport = (
  editor: Editor,
  requestJsonValue: string,
  onImageExportEvent: (payloadJson: string) => Promise<void>,
) => {
  let request: ImageExportRequest;
  try {
    request = JSON.parse(requestJsonValue) as ImageExportRequest;
    if (!request.requestId || (request.format !== "png" && request.format !== "jpeg")) return;
  } catch {
    return;
  }

  const notify = (payload: Record<string, unknown>) =>
    onImageExportEvent(JSON.stringify({ requestId: request.requestId, ...payload }));
  const exportStartedAt = performance.now();
  const reportProgress = (stage: "prepare" | "render" | "transfer") => {
    void Promise.resolve(notify({ type: "progress", stage, elapsedMs: Math.round(performance.now() - exportStartedAt) })).catch(() => {});
  };
  const missingImagePlaceholder = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";

  void (async () => {
    reportProgress("prepare");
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
      await notify({ type: "font-status", status: "loading" });
      const assets = await prepareNoteImageAssets({
        theme: resolvedTheme,
        fontStyle,
        text: [request.title, request.notebook, ...(request.tags || []), request.updatedAt, bodyHtml].join(" "),
        urls: noteImageAssetUrls,
      });
      await notify({ type: "font-status", status: assets.fontFallback ? "fallback" : "ready" });
      void assets.fontsReady?.then(() => notify({ type: "fonts-ready" }), () => {}).catch(() => {});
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
      const renderPlan = planMobileNoteImageRender(targetWidth, totalHeight);
      let embedFailedImages = 0;
      let captureRoot = documentRoot;
      let captureWrapper: HTMLDivElement | null = null;
      if (renderPlan.sourceScale < 1) {
        const wrapper = document.createElement("div");
        wrapper.style.cssText = `position:relative;width:${renderPlan.sourceWidth}px;height:${renderPlan.sourceHeight}px;overflow:hidden;`;
        documentRoot.replaceWith(wrapper);
        wrapper.appendChild(documentRoot);
        documentRoot.style.transform = `scale(${renderPlan.sourceScale})`;
        documentRoot.style.transformOrigin = "top left";
        captureRoot = wrapper;
        captureWrapper = wrapper;
      }
      const backgroundColor = NOTE_IMAGE_BACKGROUND_COLORS[resolvedTheme] || themeCfg.canvasBg;

      reportProgress("render");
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
        // Android WebView can reject a large SVG image without an Error message.
        // Try a smaller source once while keeping the entire card visible.
        const retryScale = renderPlan.sourceScale * 0.75;
        const retryWidth = Math.max(1, Math.floor(targetWidth * retryScale));
        const retryHeight = Math.max(1, Math.floor(totalHeight * retryScale));
        if (retryScale < 0.5) throw new Error("NOTE_IMAGE_RENDER_FAILED");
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
      const extension = request.format === "jpeg" ? "jpg" : "png";
      const basename = buildImageExportBasename(request.title, request.fallbackTitle);
      const filename = `${basename}.${extension}`;
      const mimeType = request.format === "jpeg" ? "image/jpeg" : "image/png";
      // Android WebView can take many seconds to return canvas.toBlob for a
      // long note. This encodes promptly and gives the bridge base64 directly.
      const dataUrl = canvas.toDataURL(mimeType, request.format === "jpeg" ? 0.92 : 1);
      const dataUrlPrefix = `data:${mimeType};base64,`;
      if (!dataUrl.startsWith(dataUrlPrefix)) throw new Error("Image renderer returned an empty file");
      const base64 = dataUrl.slice(dataUrlPrefix.length);

      reportProgress("transfer");
      const chunkChars = (IMAGE_EXPORT_CHUNK_BYTES / 3) * 4;
      for (let offset = 0; offset < base64.length; offset += chunkChars) {
        await notify({ type: "chunk", chunk: base64.slice(offset, offset + chunkChars) });
      }
      await notify({
        type: "complete",
        fontFallback: assets.fontFallback,
        filename,
        mimeType,
        width: canvas.width,
        height: canvas.height,
        totalImages: exportedImages.length,
        failedImages: Math.min(exportedImages.length, failedImages + embedFailedImages),
      });
    } catch (error) {
      await notify({ type: "error", message: error instanceof Error ? error.message : "Image export failed" });
    } finally {
      host.remove();
    }
  })().catch((error: unknown) => {
    void notify({ type: "error", message: error instanceof Error ? error.message : "Image export failed" });
  });
};
