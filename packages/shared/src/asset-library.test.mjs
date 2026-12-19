import { describe, expect, test } from "bun:test";
import {
  MAX_EDITABLE_TEXT_BYTES,
  MAX_ASSET_NAME_LENGTH,
  classifyAssetCategory,
  decodeEditableText,
  isEditableTextResource,
  nextAvailableAssetName,
  normalizeAssetName,
  resolveCodeLanguage,
  resourceNameKey,
  validateAssetName,
} from "./asset-library.ts";

const encoder = new TextEncoder();

describe("asset library contracts", () => {
  test("normalizes names and derives a case-insensitive key", () => {
    expect(normalizeAssetName("  Reports.TXT  ")).toBe("Reports.TXT");
    expect(resourceNameKey("  Reports.TXT  ")).toBe("reports.txt");
    expect(resourceNameKey("ＡＩ 笔记")).toBe("ai 笔记");
    expect(nextAvailableAssetName("Report.PDF", new Set(["report.pdf"]))).toBe("Report (2).PDF");
    expect(nextAvailableAssetName("README", new Set(["readme"]))).toBe("README (2)");
    expect(validateAssetName("reports/Quarter.txt")).toContain("path separators");
    expect(validateAssetName("reports\u0000.txt")).toContain("control characters");

    const longest = `${"a".repeat(MAX_ASSET_NAME_LENGTH - 4)}.txt`;
    const allocated = nextAvailableAssetName(longest, new Set([resourceNameKey(longest)]));
    expect(allocated).toHaveLength(MAX_ASSET_NAME_LENGTH);
    expect(allocated).toEndWith(".txt");

    const longExtension = `.${"x".repeat(MAX_ASSET_NAME_LENGTH - 1)}`;
    expect(nextAvailableAssetName(`a${longExtension}`, new Set([resourceNameKey(`a${longExtension}`)])))
      .toBe("a (2)");
  });

  test("classifies image, document, and other resources", () => {
    expect(classifyAssetCategory("image/png", "photo.png")).toBe("image");
    expect(classifyAssetCategory("application/pdf", "brief.pdf")).toBe("document");
    expect(classifyAssetCategory("text/markdown", "README.md")).toBe("document");
    expect(classifyAssetCategory("text/plain", "server.log")).toBe("document");
    expect(classifyAssetCategory("application/zip", "bundle.zip")).toBe("other");
    expect(classifyAssetCategory("video/mp4", "clip.mp4")).toBe("other");
    expect(classifyAssetCategory("application/octet-stream", "unknown.bin")).toBe("other");
  });

  test("recognizes editable UTF-8 text and maps common code languages", () => {
    expect(MAX_EDITABLE_TEXT_BYTES).toBe(20 * 1024 * 1024);
    expect(isEditableTextResource("text/plain", "notes.txt")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", "worker.ts")).toBe(true);
    expect(isEditableTextResource("application/json", "config.json")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", "Dockerfile")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", "Dockerfile.production")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", "server.log")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", ".env")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", ".env.local")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", ".dockerignore")).toBe(true);
    expect(isEditableTextResource("image/svg+xml", "diagram.svg")).toBe(false);
    expect(isEditableTextResource("application/octet-stream", ".DS_Store")).toBe(false);
    expect(isEditableTextResource("application/octet-stream", ".localized")).toBe(false);
    expect(resolveCodeLanguage("src/worker.ts", "application/octet-stream")).toBe("typescript");
    expect(resolveCodeLanguage("README.md", "text/markdown")).toBe("markdown");
  });

  test("decodes UTF-8 text, keeps empty files, and rejects binary or oversized bodies", () => {
    expect(decodeEditableText(encoder.encode("hello\nworld"), "a.txt")).toEqual({
      text: "hello\nworld",
      language: "text",
      byteSize: 11,
    });
    expect(decodeEditableText(new Uint8Array(), "empty.txt")).toEqual({
      text: "",
      language: "text",
      byteSize: 0,
    });
    expect(decodeEditableText(encoder.encode("   \n"), "blank.txt")).toEqual({
      text: "   \n",
      language: "text",
      byteSize: 4,
    });
    expect(() => decodeEditableText(new Uint8Array([0x61, 0x00, 0x62]), "binary.txt")).toThrow("Binary");
    expect(() => decodeEditableText(new Uint8Array([0xff]), "invalid.txt")).toThrow("UTF-8");

    const oversized = new Uint8Array(MAX_EDITABLE_TEXT_BYTES + 1);
    oversized.fill(0x61);
    expect(() => decodeEditableText(oversized, "large.txt")).toThrow("20 MiB");
  });
});
