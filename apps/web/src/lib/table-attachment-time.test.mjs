import { describe, expect, test } from "bun:test";
import {
  formatAttachmentTimestamp,
  loadMissingAttachmentTimestamps,
  resolveAttachmentTimestamp,
} from "./table-attachment-time.ts";

describe("table attachment timestamp resolution (#1319)", () => {
  test("prefers item sourceModifiedAt and falls back to metadata sourceModifiedAt then createdAt", async () => {
    const cache = new Map();
    const calls = [];
    const repo = {
      getResourceMetadata: async (resourceId) => {
        calls.push(resourceId);
        if (resourceId === "res_legacy") {
          return {
            byteSize: 100,
            createdAt: "2026-12-01T10:00:00.000Z",
            updatedAt: "2026-12-02T10:00:00.000Z",
            sourceModifiedAt: null,
          };
        }
        return {
          byteSize: 200,
          createdAt: "2026-12-01T10:00:00.000Z",
          updatedAt: "2026-12-02T10:00:00.000Z",
          sourceModifiedAt: "2024-06-10T08:00:00.000Z",
        };
      },
    };

    const items = [
      { resourceId: "res_inline", filename: "a.pdf", mimeType: "application/pdf", byteSize: 10, sourceModifiedAt: "2023-01-01T00:00:00.000Z" },
      { resourceId: "res_legacy", filename: "b.pdf", mimeType: "application/pdf", byteSize: 100 },
      { resourceId: "res_server", filename: "c.pdf", mimeType: "application/pdf", byteSize: 200 },
    ];

    const changed = await loadMissingAttachmentTimestamps(items, repo, cache);
    expect(changed).toBe(true);
    expect(calls).toEqual(["res_legacy", "res_server"]);
    expect(resolveAttachmentTimestamp(items[0], cache)).toEqual({ kind: "original", iso: "2023-01-01T00:00:00.000Z" });
    expect(resolveAttachmentTimestamp(items[1], cache)).toEqual({ kind: "uploaded", iso: "2026-12-01T10:00:00.000Z" });
    expect(resolveAttachmentTimestamp(items[2], cache)).toEqual({ kind: "original", iso: "2024-06-10T08:00:00.000Z" });
    expect(formatAttachmentTimestamp("2024-06-10T08:00:00.000Z", "en-US").length).toBeGreaterThan(0);
  });
});
