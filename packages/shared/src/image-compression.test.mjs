import { expect, test } from "bun:test";
import {
  MAX_WEBP_IMAGE_DIMENSION,
  MIN_COMPRESSIBLE_IMAGE_BYTES,
  computeCompressedImageDimensions,
  shouldKeepCompressedImage,
  shouldSkipDecodedImageCompression,
  shouldSkipImageCompressionBeforeDecode,
  toCompressedImageFilename,
} from "./image-compression.ts";

test("scales regular high-resolution photos down to max edge 2560", () => {
  expect(computeCompressedImageDimensions(4000, 3000)).toEqual({
    width: 2560,
    height: 1920,
    resized: true,
    scale: 2560 / 4000,
  });
  expect(computeCompressedImageDimensions(1920, 1080)).toEqual({
    width: 1920,
    height: 1080,
    resized: false,
    scale: 1,
  });
});

test("preserves readable width for long screenshots and wide diagrams", () => {
  // Typical phone/desktop long screenshot: 1200 x 8000 (9.6 MP) should NOT be crushed to 384 x 2560.
  expect(computeCompressedImageDimensions(1200, 8000)).toEqual({
    width: 1200,
    height: 8000,
    resized: false,
    scale: 1,
  });

  // Wide architecture diagram: 5000 x 1200 (6 MP) keeps full resolution.
  expect(computeCompressedImageDimensions(5000, 1200)).toEqual({
    width: 5000,
    height: 1200,
    resized: false,
    scale: 1,
  });

  // Large Retina long screenshot: 2400 x 10000 (24 MP) scales by pixel budget (16 MP), keeping ~1960px width.
  const retinaLong = computeCompressedImageDimensions(2400, 10000);
  expect(retinaLong?.resized).toBe(true);
  expect(retinaLong?.width).toBeGreaterThanOrEqual(1950);
  expect(retinaLong?.width).toBeLessThanOrEqual(2048);
  expect((retinaLong?.width ?? 0) * (retinaLong?.height ?? 0)).toBeLessThanOrEqual(16_100_000);

  // Ultra-long screenshot exceeding WebP 16383px limit is clamped to valid WebP bounds.
  const ultraLong = computeCompressedImageDimensions(1170, 20000);
  expect(ultraLong?.resized).toBe(true);
  expect(ultraLong?.height).toBeLessThanOrEqual(MAX_WEBP_IMAGE_DIMENSION);
  expect(ultraLong?.width).toBeGreaterThan(900);
});

test("skips small images, non-raster types, and unscaled modern lossy formats", () => {
  expect(shouldSkipImageCompressionBeforeDecode("image/png", MIN_COMPRESSIBLE_IMAGE_BYTES - 1)).toBe(true);
  expect(shouldSkipImageCompressionBeforeDecode("image/png", MIN_COMPRESSIBLE_IMAGE_BYTES)).toBe(false);
  expect(shouldSkipImageCompressionBeforeDecode("image/gif", 500_000)).toBe(true);
  expect(shouldSkipImageCompressionBeforeDecode("image/svg+xml", 500_000)).toBe(true);

  expect(shouldSkipDecodedImageCompression("image/webp", false)).toBe(true);
  expect(shouldSkipDecodedImageCompression("image/avif", false)).toBe(true);
  expect(shouldSkipDecodedImageCompression("image/webp", true)).toBe(false);
  expect(shouldSkipDecodedImageCompression("image/png", false)).toBe(false);
});

test("requires meaningful savings when unscaled and any savings when resized", () => {
  expect(shouldKeepCompressedImage({ originalSize: 1000, outputSize: 850, resized: false })).toBe(true);
  expect(shouldKeepCompressedImage({ originalSize: 1000, outputSize: 851, resized: false })).toBe(false);
  expect(shouldKeepCompressedImage({ originalSize: 1000, outputSize: 999, resized: true })).toBe(true);
  expect(shouldKeepCompressedImage({ originalSize: 1000, outputSize: 1000, resized: true })).toBe(false);
  expect(shouldKeepCompressedImage({ originalSize: 1000, outputSize: 0, resized: true })).toBe(false);
});

test("normalizes compressed filenames to .webp", () => {
  expect(toCompressedImageFilename("截图.png")).toBe("截图.webp");
  expect(toCompressedImageFilename("photo.jpeg")).toBe("photo.webp");
  expect(toCompressedImageFilename("  ")).toBe("image.webp");
});
