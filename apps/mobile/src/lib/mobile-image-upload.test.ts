import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { IMAGE_COMPRESSION_QUALITY, MIN_COMPRESSIBLE_IMAGE_BYTES } from "@edgeever/shared/image-compression";
import { prepareUploadAsset } from "./mobile-image-upload";

test("uploads the compressed WebP URI using asset dimensions without a JPEG measurement pass", async () => {
  const calls: Array<{ uri: string; actions: unknown[]; options: unknown }> = [];
  const result = await prepareUploadAsset(
    {
      uri: "file:///cache/original.jpg",
      name: "photo.jpg",
      mimeType: "image/jpeg",
      width: 4000,
      height: 2000,
      fileSize: 900_000,
    },
    true,
    {
      manipulateImage: async (uri, actions, options) => {
        calls.push({ uri, actions, options });
        return { uri: "file:///cache/compressed.webp", width: 2560, height: 1280 };
      },
      getFileSize: async (uri) => (uri.endsWith(".webp") ? 220_000 : 900_000),
    }
  );

  expect(calls).toEqual([
    {
      uri: "file:///cache/original.jpg",
      actions: [{ resize: { width: 2560, height: 1280 } }],
      options: { compress: IMAGE_COMPRESSION_QUALITY, format: "webp" },
    },
  ]);
  expect(result).toEqual({
    uri: "file:///cache/compressed.webp",
    name: "photo.webp",
    type: "image/webp",
  });
});

test("preserves long screenshot resolution without resizing down to 2560px height", async () => {
  const calls: Array<{ uri: string; actions: unknown[]; options: unknown }> = [];
  const result = await prepareUploadAsset(
    {
      uri: "file:///cache/long-shot.png",
      name: "long-shot.png",
      mimeType: "image/png",
      fileSize: 1_500_000,
    },
    true,
    {
      getImageSize: async () => ({ width: 1200, height: 8000 }),
      readFileHeader: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      manipulateImage: async (uri, actions, options) => {
        calls.push({ uri, actions, options });
        return { uri: "file:///cache/long-shot.webp", width: 1200, height: 8000 };
      },
      getFileSize: async (uri) => (uri.endsWith(".webp") ? 320_000 : 1_500_000),
    }
  );

  expect(calls).toEqual([
    {
      uri: "file:///cache/long-shot.png",
      actions: [],
      options: { compress: IMAGE_COMPRESSION_QUALITY, format: "webp" },
    },
  ]);
  expect(result).toEqual({
    uri: "file:///cache/long-shot.webp",
    name: "long-shot.webp",
    type: "image/webp",
  });
});

test("skips small images, unscaled WebP/AVIF, and animated rasters without invoking manipulator", async () => {
  const failManipulate = async () => {
    throw new Error("the image manipulator should not run");
  };

  // Small PNG below threshold
  const small = await prepareUploadAsset(
    {
      uri: "file:///cache/small.png",
      name: "small.png",
      mimeType: "image/png",
      fileSize: MIN_COMPRESSIBLE_IMAGE_BYTES - 1,
    },
    true,
    { manipulateImage: failManipulate }
  );
  expect(small.uri).toBe("file:///cache/small.png");

  // Already-WebP image that does not need resizing
  const existingWebp = await prepareUploadAsset(
    {
      uri: "file:///cache/already.webp",
      name: "already.webp",
      mimeType: "image/webp",
      width: 1200,
      height: 800,
      fileSize: 300_000,
    },
    true,
    {
      readFileHeader: async () => null,
      manipulateImage: failManipulate,
    }
  );
  expect(existingWebp.uri).toBe("file:///cache/already.webp");

  // Animated WebP
  const animatedBytes = new Uint8Array(readFileSync("tests/fixtures/publish-animation/two-frames.webp"));
  const animated = await prepareUploadAsset(
    {
      uri: "file:///cache/animated.webp",
      name: "animated.webp",
      mimeType: "image/webp",
      width: 3000,
      height: 3000,
      fileSize: 500_000,
    },
    true,
    {
      readFileHeader: async () => animatedBytes,
      manipulateImage: failManipulate,
    }
  );
  expect(animated.uri).toBe("file:///cache/animated.webp");
});

test("reverts to the original and cleans up temp output when unscaled savings are under 15%", async () => {
  const deleted: string[] = [];
  const result = await prepareUploadAsset(
    {
      uri: "file:///cache/crisp-ui.png",
      name: "crisp-ui.png",
      mimeType: "image/png",
      width: 1200,
      height: 800,
      fileSize: 200_000,
    },
    true,
    {
      readFileHeader: async () => null,
      manipulateImage: async () => ({ uri: "file:///cache/tmp.webp", width: 1200, height: 800 }),
      getFileSize: async (uri) => (uri.endsWith(".webp") ? 185_000 : 200_000),
      deleteTempFile: async (uri) => { deleted.push(uri); },
    }
  );

  expect(result).toEqual({
    uri: "file:///cache/crisp-ui.png",
    name: "crisp-ui.png",
    type: "image/png",
  });
  expect(deleted).toEqual(["file:///cache/tmp.webp"]);
});

test("keeps the original URI when image compression is disabled", async () => {
  const result = await prepareUploadAsset(
    { uri: "file:///cache/original.png", name: "photo.png", mimeType: "image/png" },
    false,
    async () => {
      throw new Error("the image manipulator should not run");
    }
  );

  expect(result).toEqual({
    uri: "file:///cache/original.png",
    name: "photo.png",
    type: "image/png",
  });
});
