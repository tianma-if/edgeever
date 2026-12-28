import { resolveResourceUploadMimeType } from "@edgeever/shared/mobile-native";

export type MobileResourceUploadAsset = {
  uri: string;
  name: string;
  type: string;
};

export type MobileSingleUploadFileLike = {
  name?: string | null;
  type?: string | null;
  size: number;
  bytes: () => Promise<Uint8Array>;
};

export type ResolvedMobileUploadMetadata = {
  filename: string;
  mimeType: string;
};

export const resolveMobileResourceUploadMetadata = (
  asset: Pick<MobileResourceUploadAsset, "name" | "type">,
  file: Pick<MobileSingleUploadFileLike, "name" | "type">,
): ResolvedMobileUploadMetadata => {
  const filename = asset.name.trim() || file.name?.trim() || "attachment";
  const rawMimeType = asset.type && asset.type !== "application/octet-stream"
    ? asset.type
    : file.type || asset.type;
  return {
    filename,
    mimeType: resolveResourceUploadMimeType(filename, rawMimeType),
  };
};

/**
 * Build a multipart FormData payload that preserves UTF-8 filenames and explicit
 * MIME types on Android: `ExpoFile.type` returns null for non-ASCII file paths,
 * and `expo/fetch` percent-encodes `filename="..."` in multipart headers.
 */
export const buildMobileResourceUploadFormData = (
  file: MobileSingleUploadFileLike,
  metadata: ResolvedMobileUploadMetadata,
  createFormData: () => FormData = () => new FormData(),
): FormData => {
  const form = createFormData();
  if (file instanceof Blob) {
    const uploadBlob = file.type === metadata.mimeType
      ? file
      : new Blob([file], { type: metadata.mimeType });
    form.append("file", uploadBlob, metadata.filename);
  } else {
    // expo/fetch's convertFormDataAsync reads `.name`, `.type`, and `await entry.bytes()`.
    const part = {
      name: metadata.filename,
      type: metadata.mimeType,
      size: file.size,
      bytes: () => file.bytes(),
    };
    form.append("file", part as unknown as Blob);
  }
  form.append("filename", metadata.filename);
  form.append("mimeType", metadata.mimeType);
  return form;
};
