import { sanitizeExportPathSegment, uniqueExportName } from "@edgeever/shared/backup-markdown";
import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js";
import type { ResourceFolder, ResourceListItem } from "@edgeever/shared";
import type { EdgeEverRepository } from "./repository";

const ARCHIVE_MIME_TYPE = "application/zip";
const FOLDER_PAGE_SIZE = 200;

export type AssetDownloadEntry =
  | { type: "folder"; folder: ResourceFolder }
  | { type: "resource"; resource: ResourceListItem };

type AssetArchiveResult = {
  archive: Blob;
  filename: string;
  fileCount: number;
  folderCount: number;
};

const resourceFilename = (resource: ResourceListItem) => (
  sanitizeExportPathSegment(resource.filename?.trim() || resource.id, `attachment-${resource.id}`)
);

export const buildAssetArchiveFilename = (name: string) => {
  const safeName = sanitizeExportPathSegment(name, "attachments");
  return `${safeName}.zip`;
};

export const buildSelectionArchiveFilename = (date = new Date()) => {
  const stamp = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("");
  return `attachments-${stamp}.zip`;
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
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

export const downloadAssetFile = async (
  repository: Pick<EdgeEverRepository, "readResource">,
  resource: ResourceListItem,
) => {
  const bytes = await repository.readResource(resource.id);
  const blob = resource.mimeType && bytes.type !== resource.mimeType
    ? new Blob([bytes], { type: resource.mimeType })
    : bytes;
  const filename = resourceFilename(resource);
  triggerAssetDownload(blob, filename);
  return filename;
};

export const createAssetArchive = async (
  repository: Pick<EdgeEverRepository, "listResourceFolderItems" | "readResource">,
  entries: AssetDownloadEntry[],
  options: { filename: string; date?: Date },
): Promise<AssetArchiveResult> => {
  const writer = new ZipWriter(new BlobWriter(ARCHIVE_MIME_TYPE), { level: 6, useWebWorkers: false });
  const rootNames = new Set<string>();
  let fileCount = 0;
  let folderCount = 0;

  const addDirectory = async (path: string) => {
    await writer.add(`${path.replace(/\/+$/, "")}/`, null, { directory: true, level: 0 });
  };

  const addResource = async (resource: ResourceListItem, parentPath: string, usedNames: Set<string>) => {
    const filename = uniqueExportName(resourceFilename(resource), usedNames);
    const bytes = await repository.readResource(resource.id);
    const blob = resource.mimeType && bytes.type !== resource.mimeType
      ? new Blob([bytes], { type: resource.mimeType })
      : bytes;
    await writer.add(parentPath ? `${parentPath}/${filename}` : filename, new BlobReader(blob), { level: 0 });
    fileCount += 1;
  };

  const addFolder = async (folder: ResourceFolder, parentPath: string, usedNames: Set<string>) => {
    const name = uniqueExportName(sanitizeExportPathSegment(folder.name, "folder"), usedNames);
    const path = parentPath ? `${parentPath}/${name}` : name;
    folderCount += 1;
    await addDirectory(path);
    const childNames = new Set<string>();
    let cursor: string | null = null;
    let firstPage = true;
    do {
      const page = await repository.listResourceFolderItems(folder.id, {
        cursor,
        limit: FOLDER_PAGE_SIZE,
      });
      if (firstPage) {
        for (const child of page.folders) await addFolder(child, path, childNames);
        firstPage = false;
      }
      for (const resource of page.resources) await addResource(resource, path, childNames);
      cursor = page.nextCursor;
    } while (cursor);
  };

  try {
    for (const entry of entries) {
      if (entry.type === "folder") {
        await addFolder(entry.folder, "", rootNames);
      } else {
        await addResource(entry.resource, "", rootNames);
      }
    }
    const archive = await writer.close();
    return {
      archive,
      filename: options.filename,
      fileCount,
      folderCount,
    };
  } catch (error) {
    await writer.close().catch(() => undefined);
    throw error;
  }
};

export const downloadAssetArchive = async (
  repository: Pick<EdgeEverRepository, "listResourceFolderItems" | "readResource">,
  entries: AssetDownloadEntry[],
  filename: string,
) => {
  const result = await createAssetArchive(repository, entries, { filename });
  triggerAssetDownload(result.archive, result.filename);
  return result;
};
