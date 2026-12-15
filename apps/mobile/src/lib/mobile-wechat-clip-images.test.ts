import { describe, expect, test } from "bun:test";
import { markdownToDoc } from "@edgeever/shared/mobile-native";
import {
  collectClipRehostImageUrls,
  extensionForWeChatImageMimeType,
  rehostWeChatClipImages,
  replaceClipImageUrlsInDoc,
  replaceClipImageUrlsInMarkdown,
  sniffWeChatImageMimeType,
} from "./mobile-wechat-clip-images";

describe("mobile wechat clip images", () => {
  test("sniffs supported raster image formats and rejects HTML payloads", () => {
    expect(sniffWeChatImageMimeType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe("image/png");
    expect(sniffWeChatImageMimeType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffWeChatImageMimeType(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBe("image/gif");
    expect(sniffWeChatImageMimeType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(sniffWeChatImageMimeType(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]))).toBe("image/avif");
    expect(sniffWeChatImageMimeType(new TextEncoder().encode("<!doctype html><html>denied</html>"))).toBeNull();

    expect(extensionForWeChatImageMimeType("image/png")).toBe("png");
    expect(extensionForWeChatImageMimeType("image/jpeg")).toBe("jpg");
    expect(extensionForWeChatImageMimeType("image/webp")).toBe("webp");
  });

  test("collects WeChat CDN image URLs only for WeChat drafts", () => {
    expect(collectClipRehostImageUrls({
      title: "贴图",
      sourceUrl: "https://mp.weixin.qq.com/s/abc",
      tagsText: "web-clip, wechat",
      contentMarkdown: "![图片](https://mmbiz.qpic.cn/a.jpg)\n\n![外链](https://example.com/b.png)",
      remoteImageUrls: ["https://mmbiz.qpic.cn/a.jpg", "https://mmbiz.qpic.cn/c.png"],
    })).toEqual([
      "https://mmbiz.qpic.cn/a.jpg",
      "https://mmbiz.qpic.cn/c.png",
    ]);

    expect(collectClipRehostImageUrls({
      title: "普通网页",
      sourceUrl: "https://example.com/post",
      tagsText: "web-clip",
      contentMarkdown: "![图片](https://mmbiz.qpic.cn/a.jpg)",
    })).toEqual([]);
  });

  test("replaces only rehosted URLs in TipTap doc and markdown while preserving order and fallbacks", () => {
    const url1 = "https://mmbiz.qpic.cn/1.jpg";
    const url2 = "https://mmbiz.qpic.cn/2.jpg";
    const url3 = "https://mmbiz.qpic.cn/3.jpg";
    const markdown = `来源：[https://mp.weixin.qq.com/s/test](https://mp.weixin.qq.com/s/test)\n\n---\n\n![图片](${url1})\n\n![图片](${url2})\n\n![图片](${url3})\n\n配文`;
    const doc = markdownToDoc(markdown);
    const replacements = new Map<string, string>([
      [url1, "/api/v1/resources/res_1/blob"],
      [url3, "/api/v1/resources/res_3/blob"],
    ]);

    const updatedDoc = replaceClipImageUrlsInDoc(doc, replacements);
    expect(updatedDoc.changed).toBe(true);
    const serialized = JSON.stringify(updatedDoc.contentJson);
    expect(serialized).toContain("/api/v1/resources/res_1/blob");
    expect(serialized).toContain(url2);
    expect(serialized).toContain("/api/v1/resources/res_3/blob");
    expect(serialized).not.toContain(url1);
    expect(serialized).not.toContain(url3);

    const updatedMarkdown = replaceClipImageUrlsInMarkdown(markdown, replacements);
    expect(updatedMarkdown).toContain("![图片](/api/v1/resources/res_1/blob)");
    expect(updatedMarkdown).toContain(`![图片](${url2})`);
    expect(updatedMarkdown).toContain("![图片](/api/v1/resources/res_3/blob)");
  });

  test("rehosts all images when downloads succeed and degrades gracefully on single-image failure", async () => {
    const cleanedDownloads: string[] = [];
    const cleanedPrepared: string[] = [];
    const uploadedMemoIds: string[] = [];

    const urls = [
      "https://mmbiz.qpic.cn/ok1.jpg",
      "https://mmbiz.qpic.cn/fail2.jpg",
      "https://mmbiz.qpic.cn/ok3.png",
    ];

    const result = await rehostWeChatClipImages({
      urls,
      memoId: "memo_123",
      imageCompressionEnabled: true,
      deps: {
        downloadImage: async (url, index) => {
          if (url === urls[1]) {
            throw new Error("403 forbidden");
          }
          const rawUri = `file:///cache/raw-${index}.jpg`;
          return {
            uri: rawUri,
            name: `wechat-image-${index + 1}.jpg`,
            mimeType: "image/jpeg",
            cleanup: async () => {
              cleanedDownloads.push(rawUri);
            },
          };
        },
        prepareUpload: async (asset) => ({
          uri: `${asset.uri}.webp`,
          name: `${asset.name}.webp`,
          type: "image/webp",
        }),
        uploadResource: async (memoId, asset) => {
          uploadedMemoIds.push(memoId);
          return {
            resource: {
              id: asset.name.includes("1") ? "res_1" : "res_3",
              kind: "image",
              url: asset.name.includes("1") ? "/api/v1/resources/res_1/blob" : "/api/v1/resources/res_3/blob",
              filename: asset.name,
              mimeType: asset.type,
              byteSize: 1024,
            },
          };
        },
        cleanupFile: async (uri) => {
          cleanedPrepared.push(uri);
        },
      },
    });

    expect(uploadedMemoIds).toEqual(["memo_123", "memo_123"]);
    expect(result.failedUrls).toEqual([urls[1]]);
    expect(Array.from(result.replacements.entries())).toEqual([
      [urls[0], "/api/v1/resources/res_1/blob"],
      [urls[2], "/api/v1/resources/res_3/blob"],
    ]);
    expect(result.uploadedEntries).toHaveLength(2);
    expect(cleanedDownloads).toEqual(["file:///cache/raw-0.jpg", "file:///cache/raw-2.jpg"]);
    expect(cleanedPrepared).toEqual(["file:///cache/raw-0.jpg.webp", "file:///cache/raw-2.jpg.webp"]);
  });
});
