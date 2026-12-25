import { requireOptionalNativeModule } from "expo";

export type AndroidDownloadSaveResult = {
  uri: string;
  filename: string;
  displayPath: string;
};

type EdgeEverDownloadsNativeModule = {
  saveToDownloads: (
    sourceUri: string,
    filename: string,
    mimeType: string,
  ) => Promise<AndroidDownloadSaveResult>;
};

const getNativeModule = (): EdgeEverDownloadsNativeModule | null => {
  try {
    return requireOptionalNativeModule<EdgeEverDownloadsNativeModule>("EdgeEverDownloads");
  } catch {
    return null;
  }
};

export const isAndroidDownloadsApiUnsupportedError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  if (code === "ERR_DOWNLOADS_API_UNSUPPORTED") return true;
  const message = error instanceof Error ? error.message : String(error);
  return /ERR_DOWNLOADS_API_UNSUPPORTED/i.test(message);
};

/**
 * Save a cached file directly into Android's public MediaStore folders:
 * - Raster images (`image/*` except SVG) -> `DCIM/EdgeEver/` (`MediaStore.Images`, visible in Google Photos main timeline / Gallery / WeChat; static WebP/AVIF transcoded to JPG/PNG for third-party picker compatibility), falling back to `Pictures/EdgeEver/` and `Download/EdgeEver/`
 * - Videos (`video/*`) -> `DCIM/EdgeEver/` (`MediaStore.Video`, visible in Google Photos main timeline / Gallery / WeChat), falling back to `Movies/EdgeEver/` and `Download/EdgeEver/`
 * - Other files -> `Download/EdgeEver/` (`MediaStore.Downloads`)
 *
 * Returns `null` when the native module is absent (e.g. non-Android or an older APK receiving
 * an OTA JS bundle) or when running on Android 9 and below, so callers can fall back to SAF.
 */
export const saveFileToAndroidDownloads = async (
  sourceUri: string,
  filename: string,
  mimeType: string,
): Promise<AndroidDownloadSaveResult | null> => {
  const nativeModule = getNativeModule();
  if (!nativeModule?.saveToDownloads) {
    return null;
  }
  try {
    return await nativeModule.saveToDownloads(sourceUri, filename, mimeType);
  } catch (error) {
    if (isAndroidDownloadsApiUnsupportedError(error)) {
      return null;
    }
    throw error;
  }
};
