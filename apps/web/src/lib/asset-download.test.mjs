import { describe, expect, test } from "bun:test";
import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";
import {
  buildAssetDownloadFilename,
  buildSelectionArchiveFilename,
  createAssetArchive,
  downloadAssetFile,
  downloadAssetSelection,
} from "./asset-download.ts";

const resource = (id, filename, content = id) => ({
  id,
  filename,
  mimeType: "text/plain",
  byteSize: content.length,
  content,
});

describe("asset downloads", () => {
  test("sanitizes attachment filenames and falls back to the resource id", () => {
    expect(buildAssetDownloadFilename({ id: "res_1", filename: "bad/name?.txt" })).toBe("bad-name-.txt");
    expect(buildAssetDownloadFilename({ id: "res_2", filename: "   " })).toBe("attachment-res_2");
  });

  test("builds stable selection archive filenames", () => {
    expect(buildSelectionArchiveFilename(new Date(2026, 11, 13))).toBe("attachments-20261213.zip");
    expect(buildSelectionArchiveFilename(new Date(2027, 0, 2))).toBe("attachments-20270102.zip");
  });

  test("downloads resource bytes with the declared MIME type and filename", async () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const originalSetTimeout = globalThis.setTimeout;
    const originalDocument = globalThis.document;
    let createdAt = null;
    let revokedUrl = null;
    let scheduledRevoke = null;
    let scheduledDelay = null;
    let appended = false;
    let clicked = false;
    let removed = false;
    let anchor = null;

    URL.createObjectURL = (blob) => {
      createdAt = blob;
      return "blob:download-test";
    };
    URL.revokeObjectURL = (url) => {
      revokedUrl = url;
    };
    globalThis.setTimeout = (callback, delay) => {
      scheduledRevoke = callback;
      scheduledDelay = delay;
      return 0;
    };
    globalThis.document = {
      createElement: () => {
        anchor = {
          href: "",
          download: "",
          rel: "",
          click: () => { clicked = true; },
          remove: () => { removed = true; },
        };
        return anchor;
      },
      body: {
        appendChild: () => { appended = true; },
      },
    };

    try {
      const filename = await downloadAssetFile(
        {
          readResource: async (resourceId) => {
            expect(resourceId).toBe("resource_1");
            return new Blob(["content"], { type: "application/octet-stream" });
          },
        },
        {
          id: "resource_1",
          filename: "notes/todo.txt",
          mimeType: "text/plain",
        },
      );

      expect(filename).toBe("notes-todo.txt");
      expect(createdAt?.type.toLowerCase().split(";", 1)[0]).toBe("text/plain");
      expect(anchor).toMatchObject({
        href: "blob:download-test",
        download: "notes-todo.txt",
        rel: "noopener",
      });
      expect(appended).toBe(true);
      expect(clicked).toBe(true);
      expect(removed).toBe(true);
      expect(scheduledDelay).toBe(1_000);
      expect(revokedUrl).toBe(null);
      scheduledRevoke();
      expect(revokedUrl).toBe("blob:download-test");
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      globalThis.setTimeout = originalSetTimeout;
      globalThis.document = originalDocument;
    }
  });

  test("packages selected attachments with sanitized and unique filenames", async () => {
    const resources = [
      resource("res_1", "notes.txt", "first"),
      resource("res_2", "notes.txt", "second"),
      resource("res_3", "bad/name?.txt", "third"),
    ];
    const result = await createAssetArchive(
      {
        readResource: async (resourceId) => {
          const found = resources.find((item) => item.id === resourceId);
          if (!found) throw new Error(`missing ${resourceId}`);
          return new Blob([found.content], { type: "application/octet-stream" });
        },
      },
      resources,
      { filename: "selection.zip" },
    );

    expect(result.filename).toBe("selection.zip");
    expect(result.fileCount).toBe(3);
    expect(result.archive.type).toBe("application/zip");

    const reader = new ZipReader(new BlobReader(result.archive));
    const entries = await reader.getEntries();
    expect(entries.map((entry) => entry.filename)).toEqual([
      "notes.txt",
      "notes.txt (2)",
      "bad-name-.txt",
    ]);
    const first = entries.find((entry) => entry.filename === "notes.txt");
    const second = entries.find((entry) => entry.filename === "notes.txt (2)");
    expect(await (await first.getData(new BlobWriter("text/plain"))).text()).toBe("first");
    expect(await (await second.getData(new BlobWriter("text/plain"))).text()).toBe("second");
    await reader.close();
  });

  test("rejects an empty selection and propagates read failures without downloading", async () => {
    let reads = 0;
    let createdAnchors = 0;
    const originalDocument = globalThis.document;
    globalThis.document = {
      createElement: () => {
        createdAnchors += 1;
        throw new Error("download should not start");
      },
    };

    try {
      await expect(createAssetArchive({
        readResource: async () => {
          reads += 1;
          return new Blob(["unexpected"]);
        },
      }, [])).rejects.toThrow("No attachments selected.");
      expect(reads).toBe(0);

      await expect(downloadAssetSelection({
        readResource: async () => {
          reads += 1;
          throw new Error("network down");
        },
      }, [resource("res_4", "notes.txt")])).rejects.toThrow("network down");
      expect(reads).toBe(1);
      expect(createdAnchors).toBe(0);
    } finally {
      globalThis.document = originalDocument;
    }
  });
});
