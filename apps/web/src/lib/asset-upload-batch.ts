import type { ResourceUploadProgressOptions } from "@edgeever/client";
import { createClientUuid } from "./client-id";
import { processFileUploadBatch } from "./file-batch";

export type AssetUploadItemStatus = "queued" | "uploading" | "succeeded" | "failed" | "skipped";

export type AssetUploadItem = {
  id: string;
  file: File;
  resourceId: string | null;
  uploadId?: string;
  status: AssetUploadItemStatus;
  percent: number;
  error?: unknown;
};

export type AssetUploadItemPatch = Partial<
  Pick<AssetUploadItem, "status" | "percent" | "uploadId" | "error">
>;

type UploadFolderResource = (
  folderId: string,
  file: File,
  options?: ResourceUploadProgressOptions,
) => Promise<unknown>;

const resourceIdFromUuid = (uuid: string) => `res_${uuid.replaceAll("-", "")}`;

export const createAssetUploadResourceId = (generateUuid: () => string = createClientUuid) =>
  resourceIdFromUuid(generateUuid());

export const createAssetUploadItems = (
  files: File[],
  generateUuid: () => string = createClientUuid,
): AssetUploadItem[] => files.map((file) => {
  const uuid = generateUuid();
  if (file.size === 0) {
    return {
      id: `skipped_${uuid}`,
      file,
      resourceId: null,
      status: "skipped",
      percent: 0,
    };
  }
  const resourceId = resourceIdFromUuid(uuid);
  return {
    id: resourceId,
    file,
    resourceId,
    status: "queued",
    percent: 0,
  };
});

export const resetFailedAssetUploadItems = (items: AssetUploadItem[]) => items.map((item) => (
  item.status === "failed"
    ? { ...item, status: "queued" as const, percent: 0, error: undefined }
    : item
));

export const runAssetUploadBatch = async ({
  items,
  folderId,
  uploadFolderResource,
  onItemChange,
}: {
  items: AssetUploadItem[];
  folderId: string;
  uploadFolderResource: UploadFolderResource;
  onItemChange: (id: string, patch: AssetUploadItemPatch) => void;
}) => {
  const queued = items.filter((item) => item.status === "queued");
  const itemsByFile = new Map<File, AssetUploadItem[]>();
  for (const item of queued) {
    const matching = itemsByFile.get(item.file);
    if (matching) matching.push(item);
    else itemsByFile.set(item.file, [item]);
  }

  let succeeded = 0;
  let failed = 0;
  await processFileUploadBatch(
    queued.map((item) => item.file),
    async (file) => file,
    async (_preparedFile, file) => {
      const item = itemsByFile.get(file)?.shift();
      if (!item?.resourceId) {
        throw new Error("Upload item is missing a stable resource id.");
      }
      onItemChange(item.id, { status: "uploading", percent: 0, error: undefined });
      try {
        await uploadFolderResource(folderId, file, {
          resourceId: item.resourceId,
          uploadId: item.uploadId,
          recoverCompleted: true,
          onUploadCreated: (upload) => {
            onItemChange(item.id, { uploadId: upload.id });
          },
          onPartUploaded: (uploaded, total = file.size) => {
            onItemChange(item.id, {
              percent: Math.min(99, Math.round((uploaded / Math.max(1, total)) * 100)),
            });
          },
          onCompleting: () => {
            onItemChange(item.id, { percent: 99 });
          },
        });
        succeeded += 1;
        onItemChange(item.id, { status: "succeeded", percent: 100, error: undefined });
      } catch (error) {
        failed += 1;
        onItemChange(item.id, { status: "failed", error });
        throw error;
      }
    },
  );

  return { succeeded, failed };
};
