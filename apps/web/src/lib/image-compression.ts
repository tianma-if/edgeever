import { isAnimatedRasterImage } from "@edgeever/shared";
import {
  COMPRESSED_IMAGE_MIME_TYPE,
  IMAGE_COMPRESSION_QUALITY,
  computeCompressedImageDimensions,
  normalizeImageMimeType,
  shouldKeepCompressedImage,
  shouldSkipDecodedImageCompression,
  shouldSkipImageCompressionBeforeDecode,
  toCompressedImageFilename,
} from "@edgeever/shared/image-compression";

export type ImageCompressionResult = {
  file: File;
  compressed: boolean;
  originalSize: number;
  outputSize: number;
};

type EncodedImageOutcome = {
  blob: Blob | null;
  resized: boolean;
  skipped?: boolean;
};

export const compressImageForUpload = async (file: File): Promise<ImageCompressionResult> => {
  if (shouldSkipImageCompressionBeforeDecode(file.type, file.size)) {
    return unchanged(file);
  }

  try {
    if (normalizeImageMimeType(file.type) !== "image/jpeg" && isAnimatedRasterImage(new Uint8Array(await file.arrayBuffer()))) {
      return unchanged(file);
    }
    // Decoding, resizing and WebP encoding must not compete with the editor's
    // painting/input work. Older browsers retain the original canvas fallback.
    const outcome = await compressInWorker(file).catch(() => compressOnCanvas(file));

    if (outcome.skipped || !outcome.blob || outcome.blob.type !== COMPRESSED_IMAGE_MIME_TYPE) {
      return unchanged(file);
    }
    if (!shouldKeepCompressedImage({
      originalSize: file.size,
      outputSize: outcome.blob.size,
      resized: outcome.resized,
    })) {
      return unchanged(file);
    }

    return {
      file: new File([outcome.blob], toCompressedImageFilename(file.name), {
        type: COMPRESSED_IMAGE_MIME_TYPE,
        lastModified: file.lastModified,
      }),
      compressed: true,
      originalSize: file.size,
      outputSize: outcome.blob.size,
    };
  } catch {
    return unchanged(file);
  }
};

const compressInWorker = (file: File): Promise<EncodedImageOutcome> => new Promise((resolve, reject) => {
  const worker = new Worker(new URL("./image-compression.worker.ts", import.meta.url), { type: "module" });
  const finish = (outcome: EncodedImageOutcome, error?: Error) => {
    clearTimeout(timeout);
    worker.terminate();
    if (error) reject(error);
    else resolve(outcome);
  };
  const timeout = setTimeout(() => finish({ blob: null, resized: false }, new Error("Image compression timed out.")), 15_000);
  worker.onmessage = (event: MessageEvent<{ blob: Blob | null; resized?: boolean; skipped?: boolean; error?: string }>) => {
    finish(
      { blob: event.data.blob, resized: Boolean(event.data.resized), skipped: Boolean(event.data.skipped) },
      event.data.error ? new Error(event.data.error) : undefined,
    );
  };
  worker.onerror = () => finish({ blob: null, resized: false }, new Error("Image compression worker failed."));
  worker.onmessageerror = () => finish({ blob: null, resized: false }, new Error("Image compression response could not be read."));
  try {
    worker.postMessage({ file, type: COMPRESSED_IMAGE_MIME_TYPE, quality: IMAGE_COMPRESSION_QUALITY });
  } catch (error) {
    finish({ blob: null, resized: false }, error instanceof Error ? error : new Error(String(error)));
  }
});

const compressOnCanvas = async (file: File): Promise<EncodedImageOutcome> => {
  const image = await loadImage(file);
  const plan = computeCompressedImageDimensions(image.naturalWidth, image.naturalHeight);
  if (!plan || shouldSkipDecodedImageCompression(file.type, plan.resized)) {
    return { blob: null, resized: false, skipped: true };
  }

  const canvas = document.createElement("canvas");
  canvas.width = plan.width;
  canvas.height = plan.height;
  try {
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return { blob: null, resized: false };
    if (plan.resized) {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await canvasToBlob(canvas, COMPRESSED_IMAGE_MIME_TYPE, IMAGE_COMPRESSION_QUALITY);
    return { blob, resized: plan.resized };
  } finally {
    canvas.width = canvas.height = 0;
  }
};

const unchanged = (file: File): ImageCompressionResult => ({
  file,
  compressed: false,
  originalSize: file.size,
  outputSize: file.size,
});

const loadImage = async (file: File) => {
  const url = URL.createObjectURL(file);

  try {
    const image = new Image();
    image.decoding = "async";

    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Image cannot be decoded."));
    });

    image.src = url;
    await loaded;

    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
};

const canvasToBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
