import {
  buildMobileResourceDownloadRequest,
  findCachedMobileResource,
  MobileResourceDownloadError,
  resolveResourceMimeType,
  type AttachmentClient,
  type MobileAttachmentCacheStorage,
  type MobileResourceDownloadOptions,
  type MobileResourceTarget,
} from "./mobile-attachments";

export type MobileVideoPlaybackSource =
  | { uri: string; headers?: undefined; fromCache: true }
  | { uri: string; headers?: Record<string, string>; fromCache: false };

const MOBILE_VIDEO_METADATA_TIMEOUT_MS = 1500;

export const isVideoMobileResourceTarget = (
  target: Pick<MobileResourceTarget, "filename" | "kind" | "mimeType"> | null | undefined,
) => Boolean(
  target
  && target.kind === "attachment"
  && resolveResourceMimeType(target.filename, target.mimeType).startsWith("video/")
);

export const resolveMobileVideoPlaybackSource = async (
  client: AttachmentClient | null | undefined,
  target: MobileResourceTarget,
  options: MobileResourceDownloadOptions,
  deps?: {
    storage?: MobileAttachmentCacheStorage;
    now?: () => number;
    maxBytes?: number;
    metadataTimeoutMs?: number;
  },
): Promise<MobileVideoPlaybackSource> => {
  const cacheLookupClient: AttachmentClient = client ?? {
    getResourceBlob: async () => {
      throw new MobileResourceDownloadError("当前无法读取资源。");
    },
  };
  const cached = await findCachedMobileResource(cacheLookupClient, target, {
    storage: deps?.storage,
    now: deps?.now,
    maxBytes: deps?.maxBytes,
    metadataTimeoutMs: deps?.metadataTimeoutMs ?? MOBILE_VIDEO_METADATA_TIMEOUT_MS,
  });
  if (cached.kind === "hit") {
    return { uri: cached.fileUri, fromCache: true };
  }

  if (!options.baseUrl.trim()) {
    throw new MobileResourceDownloadError("当前无法读取资源。");
  }
  const request = buildMobileResourceDownloadRequest(target.resourceId, options);
  return {
    uri: request.url,
    headers: request.headers,
    fromCache: false,
  };
};
