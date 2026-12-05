export const COMPRESSIBLE_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/avif",
]);

export const MODERN_LOSSY_IMAGE_MIME_TYPES = new Set([
  "image/webp",
  "image/avif",
]);

export const COMPRESSED_IMAGE_MIME_TYPE = "image/webp";
export const COMPRESSED_IMAGE_EXTENSION = ".webp";

/** Max longest edge for regular aspect-ratio images (<= LONG_IMAGE_ASPECT_RATIO). */
export const MAX_COMPRESSED_IMAGE_EDGE = 2560;
/** Aspect ratio above which an image is treated as a long screenshot or wide diagram. */
export const LONG_IMAGE_ASPECT_RATIO = 2.5;
/** Max shortest edge for long/wide images so text width remains readable. */
export const MAX_LONG_IMAGE_SHORT_EDGE = 2048;
/** Total pixel budget (16 MP) for long/wide images so extreme screenshots stay bounded. */
export const MAX_LONG_IMAGE_PIXELS = 16_000_000;
/** WebP bitstream hard limit (14-bit dimension). */
export const MAX_WEBP_IMAGE_DIMENSION = 16_383;

export const IMAGE_COMPRESSION_QUALITY = 0.86;

/** Skip compressing already-small images where lossy encoding saves negligible space. */
export const MIN_COMPRESSIBLE_IMAGE_BYTES = 100 * 1024;
/** When dimensions are unchanged, require at least 15% byte savings to replace the original. */
export const MAX_UNSCALED_COMPRESSED_SIZE_RATIO = 0.85;

export type CompressedImageDimensions = {
  width: number;
  height: number;
  resized: boolean;
  scale: number;
};

export const normalizeImageMimeType = (mimeType: string | null | undefined) => {
  const normalized = (mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  return normalized === "image/jpg" ? "image/jpeg" : normalized;
};

export const isCompressibleImageMimeType = (mimeType: string | null | undefined) =>
  COMPRESSIBLE_IMAGE_MIME_TYPES.has(normalizeImageMimeType(mimeType));

export const shouldSkipImageCompressionBeforeDecode = (
  mimeType: string | null | undefined,
  byteSize: number | null | undefined,
) => {
  if (!isCompressibleImageMimeType(mimeType)) return true;
  if (typeof byteSize === "number" && byteSize > 0 && byteSize < MIN_COMPRESSIBLE_IMAGE_BYTES) {
    return true;
  }
  return false;
};

export const shouldSkipDecodedImageCompression = (
  mimeType: string | null | undefined,
  resized: boolean,
) => !resized && MODERN_LOSSY_IMAGE_MIME_TYPES.has(normalizeImageMimeType(mimeType));

export const computeCompressedImageDimensions = (
  width: number,
  height: number,
): CompressedImageDimensions | null => {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }

  const sourceWidth = Math.round(width);
  const sourceHeight = Math.round(height);
  if (sourceWidth <= 0 || sourceHeight <= 0) return null;

  const longest = Math.max(sourceWidth, sourceHeight);
  const shortest = Math.min(sourceWidth, sourceHeight);
  const aspectRatio = longest / shortest;

  let scale = 1;
  if (aspectRatio > LONG_IMAGE_ASPECT_RATIO) {
    if (shortest > MAX_LONG_IMAGE_SHORT_EDGE) {
      scale = Math.min(scale, MAX_LONG_IMAGE_SHORT_EDGE / shortest);
    }
    const pixels = sourceWidth * sourceHeight;
    if (pixels > MAX_LONG_IMAGE_PIXELS) {
      scale = Math.min(scale, Math.sqrt(MAX_LONG_IMAGE_PIXELS / pixels));
    }
  } else if (longest > MAX_COMPRESSED_IMAGE_EDGE) {
    scale = MAX_COMPRESSED_IMAGE_EDGE / longest;
  }

  if (longest * scale > MAX_WEBP_IMAGE_DIMENSION) {
    scale = Math.min(scale, MAX_WEBP_IMAGE_DIMENSION / longest);
  }

  if (scale >= 1) {
    return {
      width: sourceWidth,
      height: sourceHeight,
      resized: false,
      scale: 1,
    };
  }

  const targetWidth = Math.min(MAX_WEBP_IMAGE_DIMENSION, Math.max(1, Math.round(sourceWidth * scale)));
  const targetHeight = Math.min(MAX_WEBP_IMAGE_DIMENSION, Math.max(1, Math.round(sourceHeight * scale)));
  const resized = targetWidth < sourceWidth || targetHeight < sourceHeight;

  return {
    width: targetWidth,
    height: targetHeight,
    resized,
    scale,
  };
};

export const shouldKeepCompressedImage = ({
  originalSize,
  outputSize,
  resized,
}: {
  originalSize: number;
  outputSize: number;
  resized: boolean;
}) => {
  if (!Number.isFinite(outputSize) || outputSize <= 0) return false;
  if (!Number.isFinite(originalSize) || originalSize <= 0) return true;
  if (resized) return outputSize < originalSize;
  return outputSize <= Math.floor(originalSize * MAX_UNSCALED_COMPRESSED_SIZE_RATIO);
};

export const toCompressedImageFilename = (filename: string) => {
  const trimmed = filename.trim();
  if (!trimmed) {
    return `image${COMPRESSED_IMAGE_EXTENSION}`;
  }
  return trimmed.replace(/\.[^.]+$/, "") + COMPRESSED_IMAGE_EXTENSION;
};
