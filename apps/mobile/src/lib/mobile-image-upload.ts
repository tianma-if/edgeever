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

const ANIMATION_HEADER_PROBE_BYTES = 64 * 1024;

export type MobileImageUploadAsset = {
  uri: string;
  name?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  fileSize?: number | null;
  sourceModifiedAt?: string | null;
};

type ImageManipulationAction = { resize: { width?: number; height?: number } };
type ImageManipulationOptions = { compress: number; format: "jpeg" | "webp" };
type ImageManipulationResult = { uri: string; width: number; height: number };
export type ImageManipulator = (
  uri: string,
  actions: ImageManipulationAction[],
  options: ImageManipulationOptions
) => Promise<ImageManipulationResult>;

export type MobileImageCompressionDeps = {
  manipulateImage?: ImageManipulator;
  getImageSize?: (uri: string) => Promise<{ width: number; height: number } | null>;
  getFileSize?: (uri: string) => Promise<number | null>;
  readFileHeader?: (uri: string, maxBytes: number) => Promise<Uint8Array | null>;
  deleteTempFile?: (uri: string) => Promise<void>;
};

export const prepareUploadAsset = async (
  asset: MobileImageUploadAsset,
  imageCompressionEnabled: boolean,
  manipulateImageOrDeps?: ImageManipulator | MobileImageCompressionDeps
): Promise<{ uri: string; name: string; type: string; sourceModifiedAt?: string | null }> => {
  const mimeType = asset.mimeType || "application/octet-stream";
  const filename = asset.name || "upload";
  const unchanged = {
    uri: asset.uri,
    name: filename,
    type: mimeType,
    ...(asset.sourceModifiedAt ? { sourceModifiedAt: asset.sourceModifiedAt } : {}),
  };

  if (!imageCompressionEnabled) {
    return unchanged;
  }

  const deps: MobileImageCompressionDeps = typeof manipulateImageOrDeps === "function"
    ? { manipulateImage: manipulateImageOrDeps }
    : (manipulateImageOrDeps ?? {});

  const getFileSize = deps.getFileSize ?? readExpoFileSize;
  const originalSize = (typeof asset.fileSize === "number" && asset.fileSize > 0)
    ? asset.fileSize
    : await getFileSize(asset.uri).catch(() => null);

  if (shouldSkipImageCompressionBeforeDecode(mimeType, originalSize)) {
    return unchanged;
  }

  try {
    const normalizedMime = normalizeImageMimeType(mimeType);
    if (normalizedMime !== "image/jpeg") {
      const readHeader = deps.readFileHeader ?? readExpoFileHeader;
      const headerBytes = await readHeader(asset.uri, ANIMATION_HEADER_PROBE_BYTES).catch(() => null);
      if (headerBytes && isAnimatedRasterImage(headerBytes)) {
        return unchanged;
      }
    }

    const manipulate = deps.manipulateImage ?? createExpoImageManipulator();
    const dimensions = await resolveAssetDimensions(asset, deps.getImageSize, manipulate);
    if (!dimensions) {
      return unchanged;
    }

    const plan = computeCompressedImageDimensions(dimensions.width, dimensions.height);
    if (!plan || shouldSkipDecodedImageCompression(mimeType, plan.resized)) {
      return unchanged;
    }

    const resizeAction: ImageManipulationAction[] = plan.resized
      ? [{ resize: { width: plan.width, height: plan.height } }]
      : [];

    const compressed = await manipulate(asset.uri, resizeAction, {
      compress: IMAGE_COMPRESSION_QUALITY,
      format: "webp",
    });

    const outputSize = await getFileSize(compressed.uri).catch(() => null);
    if (
      originalSize != null
      && outputSize != null
      && !shouldKeepCompressedImage({ originalSize, outputSize, resized: plan.resized })
    ) {
      if (compressed.uri !== asset.uri) {
        await (deps.deleteTempFile ?? deleteExpoFile)(compressed.uri).catch(() => undefined);
      }
      return unchanged;
    }

    return {
      uri: compressed.uri,
      name: toCompressedImageFilename(filename),
      type: COMPRESSED_IMAGE_MIME_TYPE,
      ...(asset.sourceModifiedAt ? { sourceModifiedAt: asset.sourceModifiedAt } : {}),
    };
  } catch {
    return unchanged;
  }
};

const resolveAssetDimensions = async (
  asset: MobileImageUploadAsset,
  customGetImageSize: MobileImageCompressionDeps["getImageSize"],
  manipulate: ImageManipulator,
): Promise<{ width: number; height: number } | null> => {
  if (
    typeof asset.width === "number" && Number.isFinite(asset.width) && asset.width > 0
    && typeof asset.height === "number" && Number.isFinite(asset.height) && asset.height > 0
  ) {
    return { width: asset.width, height: asset.height };
  }

  const measure = customGetImageSize ?? readReactNativeImageSize;
  const measured = await measure(asset.uri).catch(() => null);
  if (measured && measured.width > 0 && measured.height > 0) {
    return measured;
  }

  // Last-resort fallback for URIs that Image.getSize cannot inspect directly.
  const probed = await manipulate(asset.uri, [], { compress: 1, format: "jpeg" });
  if (probed.uri && probed.uri !== asset.uri) {
    await deleteExpoFile(probed.uri).catch(() => undefined);
  }
  return probed.width > 0 && probed.height > 0
    ? { width: probed.width, height: probed.height }
    : null;
};

const createExpoImageManipulator = (): ImageManipulator => async (uri, actions, options) => {
  const { manipulateAsync, SaveFormat } = await import("expo-image-manipulator");
  return manipulateAsync(uri, actions, {
    compress: options.compress,
    format: options.format === "webp" ? SaveFormat.WEBP : SaveFormat.JPEG,
  });
};

const readReactNativeImageSize = async (uri: string): Promise<{ width: number; height: number } | null> => {
  const { Image } = await import("react-native");
  return new Promise((resolve) => {
    Image.getSize(
      uri,
      (width, height) => resolve(width > 0 && height > 0 ? { width, height } : null),
      () => resolve(null),
    );
  });
};

const readExpoFileSize = async (uri: string): Promise<number | null> => {
  const { File: ExpoFile } = await import("expo-file-system");
  const file = new ExpoFile(uri);
  return typeof file.size === "number" && file.size > 0 ? file.size : null;
};

const readExpoFileHeader = async (uri: string, maxBytes: number): Promise<Uint8Array | null> => {
  const { File: ExpoFile, FileMode } = await import("expo-file-system");
  const file = new ExpoFile(uri);
  const size = typeof file.size === "number" ? file.size : 0;
  const length = Math.min(size, maxBytes);
  if (length <= 0) return null;
  const handle = file.open(FileMode.ReadOnly);
  try {
    handle.offset = 0;
    return handle.readBytes(length);
  } finally {
    handle.close();
  }
};

const deleteExpoFile = async (uri: string) => {
  const { File: ExpoFile } = await import("expo-file-system");
  const file = new ExpoFile(uri);
  if (file.exists) {
    file.delete();
  }
};
