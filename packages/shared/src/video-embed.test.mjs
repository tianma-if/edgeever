import { describe, expect, test } from "bun:test";
import {
  VIDEO_EMBED_NODE_TYPE,
  docToMarkdown,
  docToText,
  isAllowedVideoEmbedIframeSrc,
  isBilibiliShortVideoUrl,
  markdownToDoc,
  normalizeVideoEmbedAttributes,
  parseExternalVideoUrl,
  resolveMemoContentDoc,
  videoEmbedToMarkdown,
} from "./index.ts";

describe("external video embed parsing and round-trip", () => {
  test("parses YouTube watch, shorts, live, and youtu.be links to youtube-nocookie embeds", () => {
    expect(parseExternalVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s")).toEqual({
      provider: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s",
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90",
      videoId: "dQw4w9WgXcQ",
      isShortLink: false,
    });
    expect(parseExternalVideoUrl("https://youtu.be/dQw4w9WgXcQ?t=42")).toMatchObject({
      provider: "youtube",
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42",
      videoId: "dQw4w9WgXcQ",
    });
    expect(parseExternalVideoUrl("https://m.youtube.com/shorts/dQw4w9WgXcQ")).toMatchObject({
      provider: "youtube",
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    });
    expect(parseExternalVideoUrl("https://www.youtube.com/live/dQw4w9WgXcQ")).toMatchObject({
      provider: "youtube",
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    });
  });

  test("parses Bilibili BV URLs, player URLs, and b23.tv short links", () => {
    expect(parseExternalVideoUrl("https://www.bilibili.com/video/BV1xx411c7xx?p=2&t=15")).toEqual({
      provider: "bilibili",
      sourceUrl: "https://www.bilibili.com/video/BV1xx411c7xx?p=2&t=15",
      embedUrl: "https://player.bilibili.com/player.html?bvid=BV1xx411c7xx&page=2&t=15&autoplay=0",
      videoId: "BV1xx411c7xx",
      isShortLink: false,
    });
    expect(parseExternalVideoUrl("https://b23.tv/abc1234")).toEqual({
      provider: "bilibili",
      sourceUrl: "https://b23.tv/abc1234",
      embedUrl: null,
      videoId: "",
      isShortLink: true,
    });
    expect(isBilibiliShortVideoUrl("https://b23.tv/abc1234")).toBe(true);
    expect(isBilibiliShortVideoUrl("https://www.bilibili.com/video/BV1xx411c7xx")).toBe(false);
  });

  test("parses direct .mp4 and .webm URLs and rejects unsafe or unsupported URLs", () => {
    expect(parseExternalVideoUrl("https://cdn.example.com/demo/video.mp4?token=1")).toEqual({
      provider: "direct",
      sourceUrl: "https://cdn.example.com/demo/video.mp4?token=1",
      embedUrl: "https://cdn.example.com/demo/video.mp4?token=1",
      videoId: "",
      isShortLink: false,
    });
    expect(parseExternalVideoUrl("https://cdn.example.com/demo/clip.WEBM")).toMatchObject({
      provider: "direct",
    });

    for (const rejected of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://evil.example.com/embed/dQw4w9WgXcQ",
      "https://www.bilibili.com/bangumi/play/ep1",
      "https://example.com/article",
      "not a url",
    ]) {
      expect(parseExternalVideoUrl(rejected)).toBeNull();
    }
  });

  test("enforces whitelisted iframe hosts and ignores forged embedUrl attributes", () => {
    expect(isAllowedVideoEmbedIframeSrc("https://player.bilibili.com/player.html?bvid=BV1xx411c7xx")).toBe(true);
    expect(isAllowedVideoEmbedIframeSrc("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe(true);
    expect(isAllowedVideoEmbedIframeSrc("https://evil.example.com/player.html")).toBe(false);

    const normalized = normalizeVideoEmbedAttributes({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      embedUrl: "https://evil.example.com/phishing",
      title: "Demo",
    });
    expect(normalized?.embedUrl).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });

  test("round-trips video embeds via standard-compatible Markdown links without catching plain links", () => {
    const attrs = normalizeVideoEmbedAttributes({
      url: "https://www.bilibili.com/video/BV1xx411c7xx",
    });
    expect(attrs).not.toBeNull();
    const markdown = videoEmbedToMarkdown(attrs);
    expect(markdown).toBe('[https://www.bilibili.com/video/BV1xx411c7xx](https://www.bilibili.com/video/BV1xx411c7xx "edgeever-video-embed")');

    const parsed = markdownToDoc(markdown);
    expect(parsed.content[0]).toMatchObject({
      type: VIDEO_EMBED_NODE_TYPE,
      attrs: {
        url: "https://www.bilibili.com/video/BV1xx411c7xx",
        provider: "bilibili",
        embedUrl: "https://player.bilibili.com/player.html?bvid=BV1xx411c7xx&autoplay=0",
      },
    });
    expect(docToMarkdown(parsed)).toBe(markdown);
    expect(docToText(parsed)).toContain("BV1xx411c7xx");
    expect(resolveMemoContentDoc(parsed, "fallback").content[0]?.type).toBe(VIDEO_EMBED_NODE_TYPE);

    // Plain links to video URLs must stay ordinary paragraphs with link marks.
    const plainLinkDoc = markdownToDoc("[Watch](https://www.youtube.com/watch?v=dQw4w9WgXcQ)");
    expect(plainLinkDoc.content[0]?.type).toBe("paragraph");
  });
});
