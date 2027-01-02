import { sanitizeExportPathSegment, uniqueExportName } from "@edgeever/shared/backup-markdown";
import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js";
import type { ResourceListItem } from "@edgeever/shared";
import type { EdgeEverRepository } from "./repository";

export const buildAssetDownloadFilename = (resource: Pick<ResourceListItem, "filename" | "id">) =>
  sanitizeExportPathSegment(
    resource.filename?.trim() || `attachment-${resource.id}`,
    `attachment-${resource.id}`,
  );

const ARCHIVE_MIME_TYPE = "application/zip";

export type AssetSelectionArchive = {
  archive: Blob;
  filename: string;
  fileCount: number;
};

const primaryMimeType = (type: string | null | undefined) =>
  type?.split(";", 1)[0]?.trim().toLowerCase() ?? "";

const withResourceMimeType = (bytes: Blob, mimeType: string | null | undefined) => {
  const desired = mimeType?.trim();
  if (!desired || primaryMimeType(bytes.type) === primaryMimeType(desired)) return bytes;
  return new Blob([bytes], { type: desired });
};

export const triggerAssetDownload = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
};

export const downloadAssetFile = async (
  repository: Pick<EdgeEverRepository, "readResource">,
  resource: ResourceListItem,
) => {
  const bytes = await repository.readResource(resource.id);
  const blob = withResourceMimeType(bytes, resource.mimeType);
  const filename = buildAssetDownloadFilename(resource);
  triggerAssetDownload(blob, filename);
  return filename;
};

export const buildSelectionArchiveFilename = (date = new Date()) => {
  const stamp = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("");
  return `attachments-${stamp}.zip`;
};

export const createAssetArchive = async (
  repository: Pick<EdgeEverRepository, "readResource">,
  resources: ResourceListItem[],
  options: { filename?: string } = {},
): Promise<AssetSelectionArchive> => {
  if (resources.length === 0) throw new Error("No attachments selected.");

  const filename = options.filename ?? buildSelectionArchiveFilename();
  const writer = new ZipWriter(new BlobWriter(ARCHIVE_MIME_TYPE), { level: 6, useWebWorkers: false });
  const usedNames = new Set<string>();
  let fileCount = 0;

  try {
    for (const resource of resources) {
      const entryName = uniqueExportName(buildAssetDownloadFilename(resource), usedNames, true);
      const bytes = await repository.readResource(resource.id);
      const blob = withResourceMimeType(bytes, resource.mimeType);
      await writer.add(entryName, new BlobReader(blob), { level: 0 });
      fileCount += 1;
    }
    const archive = await writer.close();
    return { archive, filename, fileCount };
  } catch (error) {
    await writer.close().catch(() => undefined);
    throw error;
  }
};

export const downloadAssetSelection = async (
  repository: Pick<EdgeEverRepository, "readResource">,
  resources: ResourceListItem[],
  date = new Date(),
) => {
  const result = await createAssetArchive(repository, resources, {
    filename: buildSelectionArchiveFilename(date),
  });
  triggerAssetDownload(result.archive, result.filename);
  return result;
};
