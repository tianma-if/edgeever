import { describe, expect, test } from "bun:test";
import {
  buildMobileResourceUploadFormData,
  resolveMobileResourceUploadMetadata,
} from "./mobile-resource-upload-form.ts";

describe("mobile resource upload form metadata", () => {
  test("preserves Chinese filename and image MIME type when Android ExpoFile.type is null", () => {
    const metadata = resolveMobileResourceUploadMetadata(
      { name: "微信图片_202612262316_1.jpg", type: "image/jpeg" },
      { name: "%E5%BE%AE%E4%BF%A1%E5%9B%BE%E7%89%87_202612262316_1.jpg", type: null },
    );
    expect(metadata).toEqual({
      filename: "微信图片_202612262316_1.jpg",
      mimeType: "image/jpeg",
    });
  });

  test("infers image MIME from filename when both asset and ExpoFile fall back to octet-stream", () => {
    const metadata = resolveMobileResourceUploadMetadata(
      { name: "微信图片_202612262316_2.webp", type: "application/octet-stream" },
      { name: "微信图片_202612262316_2.webp", type: null },
    );
    expect(metadata).toEqual({
      filename: "微信图片_202612262316_2.webp",
      mimeType: "image/webp",
    });
  });

  test("builds expo/fetch-compatible multipart FormData with explicit UTF-8 filename and mimeType", async () => {
    const rawBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const expoFileLike = {
      name: "%E5%BE%AE%E4%BF%A1_1.jpg",
      type: null,
      size: rawBytes.byteLength,
      bytes: async () => rawBytes,
    };
    const parts = [];
    const fakeFormData = {
      append(key, value) {
        parts.push([key, value]);
      },
    };
    const metadata = resolveMobileResourceUploadMetadata(
      { name: "微信图片_1.jpg", type: "image/jpeg" },
      expoFileLike,
    );

    buildMobileResourceUploadFormData(expoFileLike, metadata, () => fakeFormData);

    expect(parts).toHaveLength(3);
    expect(parts[0][0]).toBe("file");
    expect(parts[0][1]).toMatchObject({
      name: "微信图片_1.jpg",
      type: "image/jpeg",
      size: 4,
    });
    expect(await parts[0][1].bytes()).toEqual(rawBytes);
    expect(parts[1]).toEqual(["filename", "微信图片_1.jpg"]);
    expect(parts[2]).toEqual(["mimeType", "image/jpeg"]);
  });

  test("preserves Blob content and explicit metadata on standard FormData", async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "application/octet-stream" });
    const fileLike = Object.assign(blob, {
      bytes: async () => new Uint8Array(await blob.arrayBuffer()),
    });
    const form = buildMobileResourceUploadFormData(fileLike, {
      filename: "照片.png",
      mimeType: "image/png",
    });

    const uploaded = form.get("file");
    expect(uploaded instanceof File).toBe(true);
    expect(uploaded.type).toBe("image/png");
    expect(form.get("filename")).toBe("照片.png");
    expect(form.get("mimeType")).toBe("image/png");
  });

  test("forwards sourceModifiedAt when provided on asset or ExpoFile (#1319)", () => {
    const lastModified = Date.parse("2024-04-05T06:07:08.000Z");
    const metadata = resolveMobileResourceUploadMetadata(
      { name: "doc.pdf", type: "application/pdf" },
      { name: "doc.pdf", type: "application/pdf", lastModified },
    );
    expect(metadata).toEqual({
      filename: "doc.pdf",
      mimeType: "application/pdf",
      sourceModifiedAt: "2024-04-05T06:07:08.000Z",
    });

    const blob = new Blob([new Uint8Array([1, 2])], { type: "application/pdf" });
    const fileLike = Object.assign(blob, {
      bytes: async () => new Uint8Array(await blob.arrayBuffer()),
    });
    const form = buildMobileResourceUploadFormData(fileLike, metadata);
    expect(form.get("sourceModifiedAt")).toBe("2024-04-05T06:07:08.000Z");
  });
});
