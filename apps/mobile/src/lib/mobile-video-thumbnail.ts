import {
  parseMobileResourceTargetJson,
  type AttachmentClient,
  type MobileResourceDownloadOptions,
  type MobileResourceTarget,
} from "./mobile-attachments";
import {
  isVideoMobileResourceTarget,
  resolveMobileVideoPlaybackSource,
  type MobileVideoPlaybackSource,
} from "./mobile-video";

const VIDEO_THUMBNAIL_CACHE_DIR = "edgeever-video-thumbs";
const VIDEO_THUMBNAIL_MAX_FILES = 120;
const VIDEO_THUMBNAIL_MAX_WIDTH = 960;
const VIDEO_THUMBNAIL_MAX_HEIGHT = 540;
const VIDEO_THUMBNAIL_TIMEOUT_MS = 12_000;
const VIDEO_THUMBNAIL_CONCURRENCY = 2;

export type VideoThumbnailDiskCache = {
  readBase64: (cacheKey: string) => Promise<string | null>;
  writeBase64: (cacheKey: string, base64: string) => Promise<void>;
};

export type VideoThumbnailExtractor = (
  source: MobileVideoPlaybackSource,
) => Promise<string | null>;

export type LoadMobileVideoThumbnailDeps = {
  diskCache?: VideoThumbnailDiskCache;
  extractBase64?: VideoThumbnailExtractor;
  resolveSource?: (
    client: AttachmentClient | null | undefined,
    target: MobileResourceTarget,
    options: MobileResourceDownloadOptions,
  ) => Promise<MobileVideoPlaybackSource>;
  inFlight?: Map<string, Promise<string | null>>;
  maxConcurrency?: number;
};

const sanitizeThumbnailCacheKey = (resourceId: string) => {
  const cleaned = resourceId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 96);
  return cleaned || "video";
};

const withTimeout = <T>(promise: Promise<T>, timeoutMs: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Video thumbnail extraction timed out."));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

const createConcurrencyQueue = (limit: number) => {
  let active = 0;
  const waiters: Array<() => void> = [];
  const maxActive = Math.max(1, limit);

  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= maxActive) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiters.shift()?.();
    }
  };
};

const defaultQueue = createConcurrencyQueue(VIDEO_THUMBNAIL_CONCURRENCY);
const defaultInFlight = new Map<string, Promise<string | null>>();

const createExpoVideoThumbnailDiskCache = async (): Promise<VideoThumbnailDiskCache> => {
  const { Directory, File, Paths } = await import("expo-file-system");
  const FileSystem = await import("expo-file-system/legacy");
  const directory = new Directory(Paths.cache, VIDEO_THUMBNAIL_CACHE_DIR);

  const ensureDirectory = () => {
    if (!directory.exists) {
      directory.create({ idempotent: true, intermediates: true });
    }
  };

  const fileFor = (cacheKey: string) =>
    new File(directory, `${sanitizeThumbnailCacheKey(cacheKey)}.jpg`);

  const pruneIfNeeded = () => {
    if (!directory.exists) return;
    const files = directory
      .list()
      .filter((entry): entry is InstanceType<typeof File> => entry instanceof File);
    if (files.length <= VIDEO_THUMBNAIL_MAX_FILES) return;
    files.sort((a, b) => (a.modificationTime ?? 0) - (b.modificationTime ?? 0));
    const overflow = files.length - VIDEO_THUMBNAIL_MAX_FILES;
    for (let i = 0; i < overflow; i += 1) {
      try {
        files[i]?.delete();
      } catch {
        // Ignore best-effort cache cleanup failure.
      }
    }
  };

  return {
    readBase64: async (cacheKey) => {
      const file = fileFor(cacheKey);
      if (!file.exists || !Number.isFinite(file.size) || file.size <= 0) {
        return null;
      }
      try {
        const base64 = await FileSystem.readAsStringAsync(file.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        return base64 || null;
      } catch {
        return null;
      }
    },
    writeBase64: async (cacheKey, base64) => {
      try {
        ensureDirectory();
        const file = fileFor(cacheKey);
        await FileSystem.writeAsStringAsync(file.uri, base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        pruneIfNeeded();
      } catch {
        // Disk caching is best-effort.
      }
    },
  };
};

let cachedExpoDiskCachePromise: Promise<VideoThumbnailDiskCache> | null = null;
const getDefaultDiskCache = () => {
  if (!cachedExpoDiskCachePromise) {
    cachedExpoDiskCachePromise = createExpoVideoThumbnailDiskCache();
  }
  return cachedExpoDiskCachePromise;
};

const extractVideoThumbnailBase64Expo: VideoThumbnailExtractor = async (source) => {
  const { createVideoPlayer } = await import("expo-video");
  const { ImageManipulator, SaveFormat } = await import("expo-image-manipulator");
  const FileSystem = await import("expo-file-system/legacy");

  const player = createVideoPlayer({
    uri: source.uri,
    ...(source.headers ? { headers: source.headers } : {}),
  });

  try {
    const thumbOptions = {
      maxWidth: VIDEO_THUMBNAIL_MAX_WIDTH,
      maxHeight: VIDEO_THUMBNAIL_MAX_HEIGHT,
    };
    let thumbnails = null;
    try {
      thumbnails = await withTimeout(
        player.generateThumbnailsAsync([0.1], thumbOptions),
        VIDEO_THUMBNAIL_TIMEOUT_MS,
      );
    } catch {
      thumbnails = null;
    }
    if (!thumbnails?.length) {
      thumbnails = await withTimeout(
        player.generateThumbnailsAsync([0], thumbOptions),
        VIDEO_THUMBNAIL_TIMEOUT_MS,
      );
    }

    const first = thumbnails?.[0];
    if (!first) return null;

    try {
      const context = ImageManipulator.manipulate(first);
      try {
        const rendered = await context.renderAsync();
        try {
          const saved = await rendered.saveAsync({
            base64: true,
            compress: 0.78,
            format: SaveFormat.JPEG,
          });
          if (saved.uri) {
            void FileSystem.deleteAsync(saved.uri, { idempotent: true }).catch(() => undefined);
          }
          return saved.base64 || null;
        } finally {
          rendered.release();
        }
      } finally {
        context.release();
      }
    } finally {
      first.release();
    }
  } finally {
    try {
      player.release();
    } catch {
      // Ignore cleanup errors if the player was already released.
    }
  }
};

export const loadMobileVideoThumbnailDataUrl = async (
  client: AttachmentClient | null | undefined,
  targetOrJson: MobileResourceTarget | string,
  options: MobileResourceDownloadOptions,
  deps?: LoadMobileVideoThumbnailDeps,
): Promise<string | null> => {
  const target = typeof targetOrJson === "string"
    ? parseMobileResourceTargetJson(targetOrJson)
    : targetOrJson;
  if (!target || !isVideoMobileResourceTarget(target)) {
    return null;
  }

  const cacheKey = target.resourceId;
  const inFlightMap = deps?.inFlight ?? defaultInFlight;
  const inFlightKey = `${options.baseUrl.trim()}|${cacheKey}`;
  const existing = inFlightMap.get(inFlightKey);
  if (existing) {
    return existing;
  }

  const run = async (): Promise<string | null> => {
    const diskCache = deps?.diskCache ?? await getDefaultDiskCache();
    const cachedBase64 = await diskCache.readBase64(cacheKey);
    if (cachedBase64) {
      return `data:image/jpeg;base64,${cachedBase64}`;
    }

    const queue = deps?.maxConcurrency
      ? createConcurrencyQueue(deps.maxConcurrency)
      : defaultQueue;
    const resolveSource = deps?.resolveSource ?? resolveMobileVideoPlaybackSource;
    const extractBase64 = deps?.extractBase64 ?? extractVideoThumbnailBase64Expo;

    return queue(async () => {
      // Re-check disk cache in case another task wrote it while queued.
      const rechecked = await diskCache.readBase64(cacheKey);
      if (rechecked) {
        return `data:image/jpeg;base64,${rechecked}`;
      }
      try {
        const source = await resolveSource(client, target, options);
        // Cards request posters automatically. A remote Expo player would start
        // buffering each sibling video before the user chooses one to play.
        if (!source.fromCache) return null;
        const base64 = await extractBase64(source);
        if (!base64) return null;
        await diskCache.writeBase64(cacheKey, base64);
        return `data:image/jpeg;base64,${base64}`;
      } catch {
        return null;
      }
    });
  };

  const promise = run().finally(() => {
    inFlightMap.delete(inFlightKey);
  });
  inFlightMap.set(inFlightKey, promise);
  return promise;
};
