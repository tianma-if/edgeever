import { describe, expect, test } from "bun:test";
import { unzipSync } from "fflate";
import {
  buildTableAttachmentsZipBlob,
  resolveZipAttachmentMtime,
  uniqueZipAttachmentName,
} from "./table-attachment-zip.ts";
import { resolveAttachmentTimestamp } from "./table-attachment-time.ts";

const readZipCentralMtime = (zipBytes, targetName) => {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();
  for (let i = 0; i <= zipBytes.length - 46; i += 1) {
    if (view.getUint32(i, true) !== 0x02014b50) continue;
    const modTime = view.getUint16(i + 12, true);
    const modDate = view.getUint16(i + 14, true);
    const nameLen = view.getUint16(i + 28, true);
    const extraLen = view.getUint16(i + 30, true);
    const commentLen = view.getUint16(i + 32, true);
    const name = decoder.decode(zipBytes.subarray(i + 46, i + 46 + nameLen));
    if (name === targetName) {
      const year = ((modDate >> 9) & 0x7f) + 1980;
      const month = ((modDate >> 5) & 0x0f) - 1;
      const day = modDate & 0x1f;
      const hours = (modTime >> 11) & 0x1f;
      const minutes = (modTime >> 5) & 0x3f;
      const seconds = (modTime & 0x1f) * 2;
      return new Date(year, month, day, hours, minutes, seconds);
    }
    i += 45 + nameLen + extraLen + commentLen;
  }
  throw new Error(`Entry ${targetName} not found in ZIP central directory`);
};

describe("table attachment zip packaging (#1390)", () => {
  test("deduplicates filenames while keeping extensions and handles out-of-range mtime", () => {
    const used = new Set();
    expect(uniqueZipAttachmentName("photo.png", used)).toBe("photo.png");
    expect(uniqueZipAttachmentName("PHOTO.PNG", used)).toBe("PHOTO (2).PNG");
    expect(uniqueZipAttachmentName("noext", used)).toBe("noext");
    expect(uniqueZipAttachmentName("noext", used)).toBe("noext (2)");

    const pre1980 = resolveZipAttachmentMtime(
      { resourceId: "r0", filename: "old.txt", mimeType: "text/plain", byteSize: 1, sourceModifiedAt: "1970-01-01T00:00:00.000Z" },
    );
    expect(pre1980).toBeUndefined();
  });

  test("packs all attachments into a zip and preserves sourceModifiedAt and fallback uploaded mtime", async () => {
    const cache = new Map([
      ["r2", { sourceModifiedAt: null, createdAt: "2026-05-06T07:08:10.000Z", updatedAt: null }],
    ]);
    const items = [
      {
        resourceId: "r1",
        filename: "spec.pdf",
        mimeType: "application/pdf",
        byteSize: 4,
        sourceModifiedAt: "2024-03-14T15:16:18.000Z",
      },
      {
        resourceId: "r2",
        filename: "spec.pdf",
        mimeType: "application/pdf",
        byteSize: 5,
      },
    ];

    const blob = await buildTableAttachmentsZipBlob({
      items,
      readBlob: async (item) => new Blob([item.resourceId === "r1" ? "data" : "world"]),
      resolveTimestamp: (item) => resolveAttachmentTimestamp(item, cache),
    });

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const entries = unzipSync(bytes);
    expect(Object.keys(entries).sort()).toEqual(["spec (2).pdf", "spec.pdf"]);
    expect(new TextDecoder().decode(entries["spec.pdf"])).toBe("data");
    expect(new TextDecoder().decode(entries["spec (2).pdf"])).toBe("world");

    const mtime1 = readZipCentralMtime(bytes, "spec.pdf");
    const expected1 = new Date("2024-03-14T15:16:18.000Z");
    expect(Math.abs(mtime1.getTime() - expected1.getTime())).toBeLessThanOrEqual(2000);

    const mtime2 = readZipCentralMtime(bytes, "spec (2).pdf");
    const expected2 = new Date("2026-05-06T07:08:10.000Z");
    expect(Math.abs(mtime2.getTime() - expected2.getTime())).toBeLessThanOrEqual(2000);
  });
});
