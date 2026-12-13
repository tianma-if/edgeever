import { describe, expect, test } from "bun:test";
import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";
import {
  buildAssetArchiveFilename,
  buildSelectionArchiveFilename,
  createAssetArchive,
} from "./asset-download.ts";

const folder = (id, name, parentId = "root") => ({
  id,
  workspaceId: "workspace",
  parentId,
  name,
  revision: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const resource = (id, filename, folderId = "root", content = filename) => ({
  id,
  workspaceId: "workspace",
  folderId,
  memoId: null,
  originalMemoId: null,
  kind: "attachment",
  assetCategory: "document",
  mimeType: "text/plain",
  filename,
  byteSize: content.length,
  sha256: null,
  width: null,
  height: null,
  revision: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  url: `/api/v1/resources/${id}/blob`,
  editable: true,
  memoTitle: null,
  memoExcerpt: null,
  memoDeleted: false,
  content,
});

describe("asset downloads", () => {
  test("builds stable, safe archive names", () => {
    expect(buildAssetArchiveFilename("Docs / 2026")).toBe("Docs - 2026.zip");
    expect(buildSelectionArchiveFilename(new Date(2026, 11, 13))).toBe("attachments-20261213.zip");
  });

  test("recursively archives folders, nested folders, and selected files", async () => {
    const rootFolder = folder("folder-root", "Project", null);
    const nestedFolder = folder("folder-nested", "Nested", rootFolder.id);
    const rootFile = resource("res-root", "root.txt");
    const childFile = resource("res-child", "child.txt", rootFolder.id, "child");
    const nestedFile = resource("res-nested", "nested.txt", nestedFolder.id, "nested");
    const byFolder = new Map([
      [rootFolder.id, { folders: [nestedFolder], resources: [childFile] }],
      [nestedFolder.id, { folders: [], resources: [nestedFile] }],
    ]);
    const repository = {
      readResource: async (id) => {
        const found = [rootFile, childFile, nestedFile].find((item) => item.id === id);
        if (!found) throw new Error(`missing ${id}`);
        return new Blob([found.content], { type: "text/plain" });
      },
      listResourceFolderItems: async (folderId) => ({
        folder: folderId === rootFolder.id ? rootFolder : nestedFolder,
        breadcrumb: [],
        folders: byFolder.get(folderId)?.folders ?? [],
        resources: byFolder.get(folderId)?.resources ?? [],
        nextCursor: null,
      }),
    };

    const result = await createAssetArchive(repository, [
      { type: "folder", folder: rootFolder },
      { type: "resource", resource: rootFile },
    ], { filename: "selection.zip" });
    const reader = new ZipReader(new BlobReader(result.archive));
    const entries = await reader.getEntries();
    expect(result.fileCount).toBe(3);
    expect(result.folderCount).toBe(2);
    expect(entries.map((entry) => entry.filename)).toEqual(expect.arrayContaining([
      "Project/",
      "Project/Nested/",
      "Project/child.txt",
      "Project/Nested/nested.txt",
      "root.txt",
    ]));
    const child = entries.find((entry) => entry.filename === "Project/child.txt");
    expect(await (await child.getData(new BlobWriter("text/plain"))).text()).toBe("child");
    await reader.close();
  });
});
