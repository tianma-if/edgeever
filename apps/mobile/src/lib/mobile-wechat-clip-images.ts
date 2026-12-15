import type { TiptapDoc } from "@edgeever/shared/mobile-native";
import type { UploadedEditorResource } from "./mobile-editor-controller";
import type { MobileImageUploadAsset } from "./mobile-image-upload";
import type { MobileCreateMemoSeed } from "./mobile-templates";
import {
  extractRehostableWeChatImageUrls,
  isWeChatArticleUrl,
  isWeChatCdnImageUrl,
  preferredWeChatImageUrls,
  type MobileWebClipDraft,
} from "./mobile-web-clip";

const WECHAT_CLIP_CACHE_DIR = "wechat-clip-images";
const WECHAT_IMAGE_DOWNLOAD_TIMEOUT_MS = 15_000;
const WECHAT_IMAGE_REFERER = "https://mp.weixin.qq.com/";
const WECHAT_IMAGE_ACCEPT = "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";
const WECHAT_IMAGE_MAX_BYTES = 20 * 1024 * 1024;

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
};

const startsWith = (bytes: Uint8Array, signature: number[]) =>
  bytes.length >= signature.length && signature.every((value, index) => bytes[index] === value);

/**
 * Sniff supported raster image MIME types from magic header bytes so HTML error
 * pages returned by hotlink protection are rejected before uploading.
 */
export const sniffWeChatImageMimeType = (bytes: Uint8Array): string | null => {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x47, 0x49, 0x46])) return "image/gif";
  if (
    bytes.length >= 12
    && startsWith(bytes, [0x52, 0x49, 0x46, 0x46])
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (
    bytes.length >= 12
    && bytes[4] === 0x66
    && bytes[5] === 0x74
    && bytes[6] === 0x79
    && bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  return null;
};

export const extensionForWeChatImageMimeType = (mimeType: string) =>
  EXTENSION_BY_MIME[mimeType] ?? "jpg";

export const collectClipRehostImageUrls = (
  draft: MobileCreateMemoSeed | MobileWebClipDraft | null | undefined,
): string[] => {
  if (!draft) return [];
  const sourceUrl = "sourceUrl" in draft && typeof draft.sourceUrl === "string" ? draft.sourceUrl : "";
  const explicitUrls = "remoteImageUrls" in draft && Array.isArray(draft.remoteImageUrls)
    ? draft.remoteImageUrls.filter((url): url is string => typeof url === "string" && isWeChatCdnImageUrl(url))
    : [];
  if (!isWeChatArticleUrl(sourceUrl) && explicitUrls.length === 0) {
    return [];
  }
  return extractRehostableWeChatImageUrls(draft.contentMarkdown, explicitUrls);
};

type TiptapNode = NonNullable<TiptapDoc["content"]>[number];

const replaceUrlsInNode = (
  node: TiptapNode,
  replacements: ReadonlyMap<string, string>,
): { changed: boolean; node: TiptapNode } => {
  let changed = false;
  let nextAttrs = node.attrs;

  if (node.type === "image" && node.attrs && typeof node.attrs.src === "string") {
    const replacement = replacements.get(node.attrs.src);
    if (replacement && replacement !== node.attrs.src) {
      nextAttrs = { ...node.attrs, src: replacement };
      changed = true;
    }
  } else if (node.type === "imageGallery" && node.attrs && Array.isArray(node.attrs.items)) {
    let itemsChanged = false;
    const nextItems = node.attrs.items.map((item) => {
      if (item && typeof item === "object" && typeof (item as { src?: unknown }).src === "string") {
        const src = (item as { src: string }).src;
        const replacement = replacements.get(src);
        if (replacement && replacement !== src) {
          itemsChanged = true;
          return { ...item, src: replacement };
        }
      }
      return item;
    });
    if (itemsChanged) {
      nextAttrs = { ...node.attrs, items: nextItems };
      changed = true;
    }
  }

  let nextContent = node.content;
  if (Array.isArray(node.content)) {
    let childrenChanged = false;
    const mapped = node.content.map((child) => {
      const result = replaceUrlsInNode(child, replacements);
      if (result.changed) {
        childrenChanged = true;
      }
      return result.node;
    });
    if (childrenChanged) {
      nextContent = mapped;
      changed = true;
    }
  }

  if (!changed) {
    return { changed: false, node };
  }
  return {
    changed: true,
    node: {
      ...node,
      ...(nextAttrs !== undefined ? { attrs: nextAttrs } : {}),
      ...(nextContent !== undefined ? { content: nextContent } : {}),
    },
  };
};

export const replaceClipImageUrlsInDoc = (
  doc: TiptapDoc,
  replacements: ReadonlyMap<string, string>,
): { changed: boolean; contentJson: TiptapDoc } => {
  if (replacements.size === 0 || !Array.isArray(doc.content)) {
    return { changed: false, contentJson: doc };
  }
  let changed = false;
  const nextContent = doc.content.map((child) => {
    const result = replaceUrlsInNode(child, replacements);
    if (result.changed) {
      changed = true;
    }
    return result.node;
  });
  return changed
    ? { changed: true, contentJson: { ...doc, content: nextContent } }
    : { changed: false, contentJson: doc };
};

export const replaceClipImageUrlsInMarkdown = (
  markdown: string,
  replacements: ReadonlyMap<string, string>,
): string => {
  if (replacements.size === 0 || !markdown) {
    return markdown;
  }
  return markdown.replace(/(!\[[^\]]*\]\()([^)\s]+)(\))/g, (full, prefix: string, url: string, suffix: string) => {
    const replacement = replacements.get(url);
    return replacement ? `${prefix}${replacement}${suffix}` : full;
  });
};

export type DownloadedWeChatImageAsset = MobileImageUploadAsset & {
  cleanup: () => Promise<void>;
  mimeType: string;
  name: string;
};

export type WeChatClipImageRehostDeps = {
  downloadImage?: (url: string, index: number) => Promise<DownloadedWeChatImageAsset>;
  prepareUpload?: (
    asset: MobileImageUploadAsset,
    imageCompressionEnabled: boolean,
  ) => Promise<{ uri: string; name: string; type: string }>;
  uploadResource?: (
    memoId: string,
    asset: { uri: string; name: string; type: string },
  ) => Promise<{ resource: UploadedEditorResource }>;
  cleanupFile?: (uri: string) => Promise<void>;
};

export type WeChatClipImageRehostResult = {
  failedUrls: string[];
  replacements: Map<string, string>;
  uploadedEntries: Array<{ fallbackFilename: string; resource: UploadedEditorResource }>;
};

const deleteLocalFile = async (uri: string) => {
  const { File } = await import("expo-file-system");
  const file = new File(uri);
  if (file.exists) {
    file.delete();
  }
};

const defaultDownloadWeChatImage = async (
  url: string,
  index: number,
): Promise<DownloadedWeChatImageAsset> => {
  const { Directory, File, FileMode, Paths } = await import("expo-file-system");
  const cacheDir = new Directory(Paths.cache, WECHAT_CLIP_CACHE_DIR);
  if (!cacheDir.exists) {
    cacheDir.create({ idempotent: true, intermediates: true });
  }

  let lastError: unknown = null;
  for (const candidateUrl of preferredWeChatImageUrls(url)) {
    const token = `${Date.now().toString(36)}-${index + 1}-${Math.random().toString(36).slice(2, 8)}`;
    const tempFile = new File(cacheDir, `dl-${token}.tmp`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), WECHAT_IMAGE_DOWNLOAD_TIMEOUT_MS);
    try {
      await File.downloadFileAsync(candidateUrl, tempFile, {
        headers: {
          Referer: WECHAT_IMAGE_REFERER,
          Accept: WECHAT_IMAGE_ACCEPT,
        },
        idempotent: true,
        signal: controller.signal,
      });

      const fileSize = typeof tempFile.size === "number" ? tempFile.size : 0;
      if (!tempFile.exists || fileSize <= 0 || fileSize > WECHAT_IMAGE_MAX_BYTES) {
        throw new Error(`Invalid WeChat image size: ${fileSize}`);
      }

      const handle = tempFile.open(FileMode.ReadOnly);
      let headerBytes: Uint8Array;
      try {
        handle.offset = 0;
        headerBytes = handle.readBytes(Math.min(16, fileSize));
      } finally {
        handle.close();
      }

      const mimeType = sniffWeChatImageMimeType(headerBytes);
      if (!mimeType) {
        throw new Error("Unsupported WeChat image payload");
      }

      const ext = extensionForWeChatImageMimeType(mimeType);
      const filename = `wechat-image-${index + 1}.${ext}`;
      const namedFile = new File(cacheDir, `wechat-${token}.${ext}`);
      tempFile.move(namedFile);

      return {
        uri: namedFile.uri,
        name: filename,
        mimeType,
        fileSize,
        cleanup: async () => {
          if (namedFile.exists) {
            namedFile.delete();
          }
        },
      };
    } catch (error) {
      lastError = error;
      if (tempFile.exists) {
        tempFile.delete();
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Failed to download WeChat image");
};

export const rehostWeChatClipImages = async ({
  urls,
  memoId,
  imageCompressionEnabled,
  deps = {},
}: {
  urls: string[];
  memoId: string;
  imageCompressionEnabled: boolean;
  deps?: WeChatClipImageRehostDeps;
}): Promise<WeChatClipImageRehostResult> => {
  const downloadImage = deps.downloadImage ?? defaultDownloadWeChatImage;
  const prepareUpload = deps.prepareUpload ?? (async (asset, compression) => {
    const { prepareUploadAsset } = await import("./mobile-image-upload");
    return prepareUploadAsset(asset, compression);
  });
  const uploadResource = deps.uploadResource;
  if (!uploadResource) {
    throw new Error("uploadResource dependency is required");
  }
  const cleanupFile = deps.cleanupFile ?? deleteLocalFile;

  const replacements = new Map<string, string>();
  const failedUrls: string[] = [];
  const uploadedEntries: Array<{ fallbackFilename: string; resource: UploadedEditorResource }> = [];

  for (let index = 0; index < urls.length; index += 1) {
    const sourceUrl = urls[index];
    let downloaded: DownloadedWeChatImageAsset | null = null;
    let preparedUri: string | null = null;
    try {
      downloaded = await downloadImage(sourceUrl, index);
      const uploadAsset = await prepareUpload(downloaded, imageCompressionEnabled);
      preparedUri = uploadAsset.uri;
      const { resource } = await uploadResource(memoId, uploadAsset);
      if (!resource.url) {
        throw new Error("Uploaded resource URL is missing");
      }
      replacements.set(sourceUrl, resource.url);
      uploadedEntries.push({
        fallbackFilename: uploadAsset.name || downloaded.name,
        resource,
      });
    } catch {
      failedUrls.push(sourceUrl);
    } finally {
      if (preparedUri && downloaded && preparedUri !== downloaded.uri) {
        await cleanupFile(preparedUri).catch(() => undefined);
      }
      if (downloaded) {
        await downloaded.cleanup().catch(() => undefined);
      }
    }
  }

  return {
    failedUrls,
    replacements,
    uploadedEntries,
  };
};
