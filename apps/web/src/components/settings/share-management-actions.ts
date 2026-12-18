import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js";
import type {
  ResourceFolder,
  ResourceListItem,
  ShareManagementAssetSelection,
  ShareManagementRecord,
} from "@edgeever/shared";
import {
  replaceExportResourceUrl,
  sanitizeExportPathSegment,
  uniqueExportName,
} from "@edgeever/shared/backup-markdown";
import { api, ApiRequestError } from "@/lib/api";
import {
  buildAssetArchiveFilename,
  buildSelectionArchiveFilename,
  triggerAssetDownload,
} from "@/lib/asset-download";

const ZIP_MIME_TYPE = "application/zip";
const FOLDER_PAGE_SIZE = 200;
const RESOURCE_URL_PATTERN = /\/api\/v1\/resources\/([^/?#)"'\s]+)\/blob/g;

type ArchiveWriter = {
  writer: ZipWriter<Blob>;
  fileCount: number;
};

const createArchiveWriter = () => new ZipWriter(new BlobWriter(ZIP_MIME_TYPE), {
  level: 6,
  useWebWorkers: false,
});

const safeFilename = (value: string | null | undefined, fallback: string) => (
  sanitizeExportPathSegment(value?.trim() || fallback, fallback)
);

const markdownFilename = (title: string) => `${safeFilename(title, "Untitled note")}.md`;

const resourceIdsFromMarkdown = (markdown: string) => {
  const ids = new Set<string>();
  for (const match of markdown.matchAll(RESOURCE_URL_PATTERN)) {
    const id = match[1];
    if (!id) continue;
    try {
      ids.add(decodeURIComponent(id));
    } catch {
      ids.add(id);
    }
  }
  return [...ids];
};

const addDirectory = async (archive: ArchiveWriter, path: string) => {
  await archive.writer.add(`${path.replace(/\/+$/, "")}/`, null, { directory: true, level: 0 });
};

const addBlob = async (archive: ArchiveWriter, path: string, blob: Blob) => {
  await archive.writer.add(path, new BlobReader(blob), { level: 0 });
  archive.fileCount += 1;
};

const ensureDownloadable = (record: ShareManagementRecord) => {
  if (record.status !== "valid" || !record.canDownload) {
    throw new Error("The share is expired or does not allow download.");
  }
};

const readAssetBlob = (
  record: ShareManagementRecord,
  resourceId: string,
) => api.readShareManagementAsset("incoming", record.kind, record.contentId, resourceId, {
  download: true,
  method: record.method,
  shareId: record.shareId,
});

const noteMarkdown = async (record: ShareManagementRecord) => {
  const { preview } = await api.getShareManagementPreview("incoming", "note", record.contentId, {
    method: record.method,
    shareId: record.shareId,
  });
  return preview.kind === "note" ? preview.contentMarkdown : "";
};

const notebookEntries = async (record: ShareManagementRecord) => {
  const entries = [];
  let cursor: string | null = null;
  do {
    const page = await api.listSharedWithMeMemos({
      notebookId: record.contentId,
      limit: 100,
      cursor,
    });
    for (const item of page.memos) {
      const detail = await api.getSharedWithMeMemo(item.id);
      entries.push({
        title: item.title,
        notebookName: item.notebookName,
        markdown: detail.memo.contentMarkdown,
      });
    }
    cursor = page.nextCursor;
  } while (cursor);
  return entries;
};

const writeMarkdownWithAssets = async (
  archive: ArchiveWriter,
  input: {
    record: ShareManagementRecord;
    markdown: string;
    markdownPath: string;
    assetDirectory: string;
    usedResourceNames: Set<string>;
  },
) => {
  let markdown = input.markdown;
  for (const resourceId of resourceIdsFromMarkdown(input.markdown)) {
    try {
      const { resource } = await api.getShareManagementResourceInfo(
        "incoming",
        input.record.kind,
        input.record.contentId,
        resourceId,
        { method: input.record.method, shareId: input.record.shareId },
      );
      const filename = uniqueExportName(
        safeFilename(resource.filename, `attachment-${resource.id}`),
        input.usedResourceNames,
      );
      const relativePath = `${input.assetDirectory}/${filename}`;
      await addBlob(
        archive,
        relativePath,
        await readAssetBlob(input.record, resource.id),
      );
      markdown = replaceExportResourceUrl(markdown, `/api/v1/resources/${encodeURIComponent(resource.id)}/blob`, relativePath);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) continue;
      throw error;
    }
  }
  await addBlob(archive, input.markdownPath, new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
};

const writeNote = async (
  archive: ArchiveWriter,
  record: ShareManagementRecord,
  directory = "",
  usedNames = new Set<string>(),
) => {
  const markdown = await noteMarkdown(record);
  const stem = uniqueExportName(safeFilename(record.title, "Untitled note"), usedNames);
  const markdownName = `${stem}.md`;
  await writeMarkdownWithAssets(archive, {
    record,
    markdown,
    markdownPath: directory ? `${directory}/${markdownName}` : markdownName,
    assetDirectory: `${directory ? `${directory}/` : ""}${stem}.assets`,
    usedResourceNames: new Set<string>(),
  });
};

const writeNotebook = async (
  archive: ArchiveWriter,
  record: ShareManagementRecord,
  rootUsedNames: Set<string>,
) => {
  const rootName = uniqueExportName(safeFilename(record.title, "Notebook"), rootUsedNames);
  await addDirectory(archive, rootName);
  const directoryNames = new Map<string, Set<string>>();
  const entries = await notebookEntries(record);
  for (const entry of entries) {
    const notebookDirectory = [
      rootName,
      ...(entry.notebookName?.split("/").map((segment) => safeFilename(segment, "Untitled notebook")) ?? []),
    ].join("/");
    const used = directoryNames.get(notebookDirectory) ?? new Set<string>();
    directoryNames.set(notebookDirectory, used);
    const stem = uniqueExportName(safeFilename(entry.title, "Untitled note"), used);
    await writeMarkdownWithAssets(archive, {
      record,
      markdown: entry.markdown,
      markdownPath: `${notebookDirectory}/${stem}.md`,
      assetDirectory: `${notebookDirectory}/${stem}.assets`,
      usedResourceNames: new Set<string>(),
    });
  }
};

const writeFolder = async (
  archive: ArchiveWriter,
  record: ShareManagementRecord,
  folder: Pick<ResourceFolder, "id" | "name">,
  parentPath: string,
  usedNames: Set<string>,
) => {
  const folderName = uniqueExportName(safeFilename(folder.name, "Folder"), usedNames);
  const path = parentPath ? `${parentPath}/${folderName}` : folderName;
  await addDirectory(archive, path);
  let cursor: string | null = null;
  let firstPage = true;
  const resourceNames = new Set<string>();
  do {
    const page = await api.listSharedWithMeAssetFolderItems(folder.id, { cursor, limit: FOLDER_PAGE_SIZE });
    if (firstPage) {
      const childNames = new Set<string>();
      for (const child of page.folders) {
        await writeFolder(archive, record, child, path, childNames);
      }
      firstPage = false;
    }
    for (const resource of page.resources) {
      const name = uniqueExportName(
        safeFilename(resource.filename, `attachment-${resource.id}`),
        resourceNames,
      );
      await addBlob(archive, `${path}/${name}`, await readAssetBlob(record, resource.id));
    }
    cursor = page.nextCursor;
  } while (cursor);
};

const selectionState = (
  id: string,
  inherited: "include" | "exclude",
  includeIds: ReadonlySet<string>,
  excludeIds: ReadonlySet<string>,
) => includeIds.has(id) ? "include" : excludeIds.has(id) ? "exclude" : inherited;

const writeSelectedFolder = async (
  archive: ArchiveWriter,
  record: ShareManagementRecord,
  folder: Pick<ResourceFolder, "id" | "name">,
  parentPath: string,
  inheritedState: "include" | "exclude",
  selection: ShareManagementAssetSelection,
  usedNames: Set<string>,
) => {
  const includeIds = new Set(selection.includeNodeIds);
  const excludeIds = new Set(selection.excludeNodeIds);
  const state = selectionState(folder.id, inheritedState, includeIds, excludeIds);
  const folderName = uniqueExportName(safeFilename(folder.name, "Folder"), usedNames);
  const path = parentPath ? `${parentPath}/${folderName}` : folderName;
  const filesBefore = archive.fileCount;
  let directoriesAdded = false;
  if (state === "include") {
    await addDirectory(archive, path);
    directoriesAdded = true;
  }

  let cursor: string | null = null;
  let childFolderNames = new Set<string>();
  let firstPage = true;
  const resourceNames = new Set<string>();
  do {
    const page = await api.listSharedWithMeAssetFolderItems(folder.id, { cursor, limit: FOLDER_PAGE_SIZE });
    if (firstPage) {
      childFolderNames = new Set<string>();
      for (const child of page.folders) {
        await writeSelectedFolder(
          archive,
          record,
          child,
          path,
          state,
          selection,
          childFolderNames,
        );
      }
      firstPage = false;
    }
    for (const resource of page.resources) {
      if (selectionState(resource.id, state, includeIds, excludeIds) !== "include") continue;
      const name = uniqueExportName(
        safeFilename(resource.filename, `attachment-${resource.id}`),
        resourceNames,
      );
      await addBlob(archive, `${path}/${name}`, await readAssetBlob(record, resource.id));
    }
    cursor = page.nextCursor;
  } while (cursor);

  if (!directoriesAdded && archive.fileCount > filesBefore) {
    await addDirectory(archive, path);
  }
};

const writeAsset = async (
  archive: ArchiveWriter,
  record: ShareManagementRecord,
  usedNames: Set<string>,
) => {
  if (record.assetType === "folder" && record.folderId) {
    await writeFolder(archive, record, { id: record.folderId, name: record.title }, "", usedNames);
    return;
  }
  if (!record.resourceId) throw new Error("The shared attachment is missing.");
  const blob = await readAssetBlob(record, record.resourceId);
  const name = uniqueExportName(
    safeFilename(record.title || blob.type, `attachment-${record.resourceId}`),
    usedNames,
  );
  await addBlob(archive, name, blob);
};

const recordFileCount = async (record: ShareManagementRecord) => {
  if (record.kind === "note") {
    const { preview } = await api.getShareManagementPreview("incoming", "note", record.contentId, {
      method: record.method,
      shareId: record.shareId,
    });
    return 1 + (preview.kind === "note" ? resourceIdsFromMarkdown(preview.contentMarkdown).length : 0);
  }
  if (record.kind === "notebook") {
    const entries = await notebookEntries(record);
    let count = entries.length;
    for (const entry of entries) count += resourceIdsFromMarkdown(entry.markdown).length;
    return count;
  }
  if (record.assetType !== "folder") return 1;
  return 0;
};

const downloadSingleMarkdown = (markdown: string, filename: string) => {
  triggerAssetDownload(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), filename);
  return 1;
};

export const downloadShareManagementRecords = async (records: ShareManagementRecord[]) => {
  const downloadable = records.filter((record) => record.status === "valid" && record.canDownload);
  if (downloadable.length === 0) throw new Error("No downloadable share was selected.");
  for (const record of downloadable) ensureDownloadable(record);

  if (downloadable.length === 1) {
    const record = downloadable[0]!;
    if (record.kind === "note") {
      const markdown = await noteMarkdown(record);
      const resourceIds = resourceIdsFromMarkdown(markdown);
      if (resourceIds.length === 0) return downloadSingleMarkdown(markdown, markdownFilename(record.title));
    }
    if (record.kind === "asset" && record.assetType !== "folder" && record.resourceId) {
      const blob = await readAssetBlob(record, record.resourceId);
      triggerAssetDownload(blob, safeFilename(record.title, `attachment-${record.resourceId}`));
      return 1;
    }
    if (record.kind === "asset" && record.assetType === "folder" && record.folderId) {
      const writer = createArchiveWriter();
      const archive: ArchiveWriter = { writer, fileCount: 0 };
      try {
        await writeFolder(archive, record, { id: record.folderId, name: record.title }, "", new Set<string>());
        triggerAssetDownload(await writer.close(), buildAssetArchiveFilename(record.title));
        return archive.fileCount;
      } catch (error) {
        await writer.close().catch(() => undefined);
        throw error;
      }
    }
  }

  const writer = createArchiveWriter();
  const archive: ArchiveWriter = { writer, fileCount: 0 };
  const rootUsedNames = new Set<string>();
  try {
    for (const record of downloadable) {
      if (record.kind === "note") await writeNote(archive, record, "", rootUsedNames);
      else if (record.kind === "notebook") await writeNotebook(archive, record, rootUsedNames);
      else await writeAsset(archive, record, rootUsedNames);
    }
    triggerAssetDownload(await writer.close(), buildSelectionArchiveFilename());
    if (archive.fileCount > 0) return archive.fileCount;
    return (await Promise.all(downloadable.map(recordFileCount))).reduce((sum, count) => sum + count, 0);
  } catch (error) {
    await writer.close().catch(() => undefined);
    throw error;
  }
};

export const downloadShareManagementAssetResource = async (
  record: ShareManagementRecord,
  resource: { resourceId: string; filename: string | null | undefined },
) => {
  ensureDownloadable(record);
  if (record.kind !== "asset") {
    throw new Error("Only shared attachments can use resource download.");
  }
  const blob = await readAssetBlob(record, resource.resourceId);
  triggerAssetDownload(blob, safeFilename(resource.filename, "attachment-" + resource.resourceId));
  return 1;
};

export const downloadShareManagementAssetSelection = async (
  record: ShareManagementRecord,
  selection: ShareManagementAssetSelection,
) => {
  ensureDownloadable(record);
  if (record.kind !== "asset" || record.assetType !== "folder" || !record.folderId) {
    throw new Error("The partial selection is not an attachment folder.");
  }
  const writer = createArchiveWriter();
  const archive: ArchiveWriter = { writer, fileCount: 0 };
  try {
    await writeSelectedFolder(
      archive,
      record,
      { id: record.folderId, name: record.title },
      "",
      "include",
      selection,
      new Set<string>(),
    );
    triggerAssetDownload(await writer.close(), buildAssetArchiveFilename(record.title));
    return archive.fileCount;
  } catch (error) {
    await writer.close().catch(() => undefined);
    throw error;
  }
};

export const transferShareManagementRecords = async (
  records: ShareManagementRecord[],
  target: { targetNotebookId?: string | null; targetFolderId?: string | null } = {},
  selections: Record<string, ShareManagementAssetSelection> = {},
) => api.transferShareManagement({
  records: records.map((record) => ({
    kind: record.kind,
    contentId: record.contentId,
    shareId: record.shareId,
    ...(selections[record.shareId] ? { assetSelection: selections[record.shareId] } : {}),
  })),
  targetNotebookId: target.targetNotebookId,
  targetFolderId: target.targetFolderId,
});
