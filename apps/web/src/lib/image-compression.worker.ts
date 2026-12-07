// This module runs only in a dedicated worker; do not import editor code here.
import {
  computeCompressedImageDimensions,
  shouldSkipDecodedImageCompression,
} from "@edgeever/shared/image-compression";

self.onmessage = async (event: MessageEvent<{
  file: File;
  type: string;
  quality: number;
}>) => {
  let bitmap: ImageBitmap | undefined;
  let canvas: OffscreenCanvas | undefined;
  try {
    const { file, type, quality } = event.data;
    bitmap = await createImageBitmap(file);
    const plan = computeCompressedImageDimensions(bitmap.width, bitmap.height);
    if (!plan || shouldSkipDecodedImageCompression(file.type, plan.resized)) {
      self.postMessage({ blob: null, resized: false, skipped: true });
      return;
    }

    canvas = new OffscreenCanvas(plan.width, plan.height);
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) throw new Error("Image canvas is unavailable.");
    if (plan.resized) {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type, quality });
    self.postMessage({ blob, resized: plan.resized });
  } catch (error) {
    self.postMessage({ blob: null, resized: false, error: error instanceof Error ? error.message : String(error) });
  } finally {
    bitmap?.close();
    if (canvas) canvas.width = canvas.height = 0;
  }
};
