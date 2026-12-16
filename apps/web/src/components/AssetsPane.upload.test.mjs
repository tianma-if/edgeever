import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const assetsPaneSource = readFileSync(new URL("./AssetsPane.tsx", import.meta.url), "utf8");

describe("attachment batch upload UI", () => {
  test("uses the shared concurrent uploader with retryable per-file state", () => {
    expect(assetsPaneSource).toContain("runAssetUploadBatch({");
    expect(assetsPaneSource).toContain("resetFailedAssetUploadItems(uploadItems)");
    expect(assetsPaneSource).toContain('t("assets.uploadBatchProgress"');
    expect(assetsPaneSource).toContain('t("assets.uploadBatchResult"');
    expect(assetsPaneSource).toContain('t("assets.retryFailedUploads"');
    expect(assetsPaneSource).toContain("assets.uploadStatus.");
    expect(assetsPaneSource).not.toContain("uploadProgress");
    expect(assetsPaneSource).not.toContain("setUploadProgress");
  });
});
