import { describe, expect, test } from "bun:test";
import { normalizeB23ShortUrl, resolveDesktopBilibiliShortUrl } from "./video-short-url.mjs";

describe("desktop b23.tv short-link resolver", () => {
  test("accepts only b23.tv short links", () => {
    expect(normalizeB23ShortUrl("http://b23.tv/abc123")).toBe("https://b23.tv/abc123");
    expect(normalizeB23ShortUrl("https://evil.example.com/abc123")).toBeNull();
    expect(normalizeB23ShortUrl("https://user:pass@b23.tv/abc123")).toBeNull();
  });

  test("resolves b23.tv redirect location to a Bilibili BV URL", async () => {
    const seen = [];
    const result = await resolveDesktopBilibiliShortUrl("https://b23.tv/abc123", async (url, init) => {
      seen.push({ url, method: init.method, redirect: init.redirect });
      return new Response(null, {
        status: 302,
        headers: { location: "https://www.bilibili.com/video/BV1xx411c7xx?p=1" },
      });
    });

    expect(result).toEqual({ resolvedUrl: "https://www.bilibili.com/video/BV1xx411c7xx?p=1" });
    expect(seen).toEqual([{ url: "https://b23.tv/abc123", method: "HEAD", redirect: "manual" }]);
  });

  test("rejects redirects that do not land on a Bilibili video URL", async () => {
    const result = await resolveDesktopBilibiliShortUrl("https://b23.tv/abc123", async () => new Response(null, {
      status: 302,
      headers: { location: "https://evil.example.com/phishing" },
    }));
    expect(result).toBeNull();
  });
});
