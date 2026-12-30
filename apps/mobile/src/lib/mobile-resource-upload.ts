import { MAX_SINGLE_REQUEST_UPLOAD_BYTES, type createMobileEdgeEverClient } from "@edgeever/client/mobile";
import { File as ExpoFile, FileMode } from "expo-file-system";
import { readMobileResourcePart } from "./mobile-resource-part";
import {
  buildMobileResourceUploadFormData,
  resolveMobileResourceUploadMetadata,
  type MobileResourceUploadAsset,
} from "./mobile-resource-upload-form";

type ResourceUploadClient = Pick<ReturnType<typeof createMobileEdgeEverClient>, "uploadMemoResource" | "uploadMemoResourceParts">;

export const uploadMobileResource = (
  client: ResourceUploadClient,
  memoId: string,
  asset: MobileResourceUploadAsset,
) => {
  const file = new ExpoFile(asset.uri);
  const metadata = resolveMobileResourceUploadMetadata(asset, file);
  if (file.size <= MAX_SINGLE_REQUEST_UPLOAD_BYTES) {
    return client.uploadMemoResource(memoId, buildMobileResourceUploadFormData(file, metadata), metadata.sourceModifiedAt ? { sourceModifiedAt: metadata.sourceModifiedAt } : undefined);
  }
  return client.uploadMemoResourceParts(memoId, {
    filename: metadata.filename,
    mimeType: metadata.mimeType,
    byteSize: file.size,
    sourceModifiedAt: metadata.sourceModifiedAt ?? null,
    // Expo File.slice() constructs Blob([Uint8Array]), unsupported by React Native.
    readPart: async (start, end) => readMobileResourcePart(() => file.open(FileMode.ReadOnly), start, end),
  });
};
