import { describe, expect, test } from "bun:test";
import {
  classifyClipboardContent,
  enrichFallbackClipboardDraft,
  extractClipboardWebUrl,
  resolveForegroundClipboardCandidate,
} from "./mobile-clipboard-clip";

describe("mobile clipboard clip", () => {
  test("extracts URLs from Chinese share copy and trims trailing punctuation", () => {
    expect(
      extractClipboardWebUrl(
        "59 【周末好去处｜小众咖啡馆】 😆 Ab12Cd34 😆 https://xhslink.com/o/abc123】复制后打开【小红书】查看笔记！",
      ),
    ).toBe("https://xhslink.com/o/abc123");

    expect(extractClipboardWebUrl("看看这篇文章（https://example.com/post?id=1）。")).toBe(
      "https://example.com/post?id=1",
    );

    expect(extractClipboardWebUrl("https://en.wikipedia.org/wiki/Markdown_(syntax)")).toBe(
      "https://en.wikipedia.org/wiki/Markdown_(syntax)",
    );
  });

  test("ignores non-http schemes and malformed urls", () => {
    expect(extractClipboardWebUrl("javascript:alert(1)")).toBeNull();
    expect(extractClipboardWebUrl("file:///tmp/demo.txt")).toBeNull();
    expect(extractClipboardWebUrl("纯文本笔记，没有任何网址")).toBeNull();
  });

  test("classifies empty, url, and plain-text clipboard payloads", () => {
    expect(classifyClipboardContent("   \n\t  ")).toEqual({ kind: "empty" });
    expect(classifyClipboardContent("分享链接 https://example.com/a")).toEqual({
      kind: "url",
      url: "https://example.com/a",
      rawText: "分享链接 https://example.com/a",
    });
    expect(classifyClipboardContent("第一行灵感\r\n第二行补充")).toEqual({
      kind: "text",
      seed: {
        title: "",
        contentMarkdown: "第一行灵感\n第二行补充",
        tagsText: "",
      },
    });
  });

  test("appends copied share copy only when web clip fell back to link-only draft", () => {
    const fallbackDraft = {
      title: "xhslink.com",
      sourceUrl: "https://xhslink.com/o/abc123",
      tagsText: "web-clip",
      contentMarkdown: "来源：[https://xhslink.com/o/abc123](https://xhslink.com/o/abc123)\n\n正文暂时无法抓取，来源链接已保留，可稍后重试。",
    };
    const enriched = enrichFallbackClipboardDraft(
      fallbackDraft,
      "【好物分享】 https://xhslink.com/o/abc123",
      "https://xhslink.com/o/abc123",
    );
    expect(enriched.contentMarkdown).toContain("> 【好物分享】 https://xhslink.com/o/abc123");

    const parsedDraft = {
      ...fallbackDraft,
      contentMarkdown: "来源：[https://xhslink.com/o/abc123](https://xhslink.com/o/abc123)\n\n---\n\n已抓到正文",
    };
    expect(
      enrichFallbackClipboardDraft(parsedDraft, "【好物分享】 https://xhslink.com/o/abc123", "https://xhslink.com/o/abc123"),
    ).toEqual(parsedDraft);
  });

  test("skips clipboard reads when foreground detection is disabled or clipboard has no string", async () => {
    let hasCalls = 0;
    let getCalls = 0;

    expect(
      await resolveForegroundClipboardCandidate({
        enabled: false,
        hasString: async () => {
          hasCalls += 1;
          return true;
        },
        getString: async () => {
          getCalls += 1;
          return "https://example.com";
        },
        lastHandledUrl: null,
      }),
    ).toBeNull();
    expect(hasCalls).toBe(0);
    expect(getCalls).toBe(0);

    expect(
      await resolveForegroundClipboardCandidate({
        enabled: true,
        hasString: async () => {
          hasCalls += 1;
          return false;
        },
        getString: async () => {
          getCalls += 1;
          return "https://example.com";
        },
        lastHandledUrl: null,
      }),
    ).toBeNull();
    expect(hasCalls).toBe(1);
    expect(getCalls).toBe(0);
  });

  test("deduplicates recently handled clipboard URLs", async () => {
    expect(
      await resolveForegroundClipboardCandidate({
        enabled: true,
        hasString: async () => true,
        getString: async () => "分享 https://example.com/item",
        lastHandledUrl: "https://example.com/item",
      }),
    ).toBeNull();

    expect(
      await resolveForegroundClipboardCandidate({
        enabled: true,
        hasString: async () => true,
        getString: async () => "分享 https://example.com/new-item",
        lastHandledUrl: "https://example.com/item",
      }),
    ).toBe("https://example.com/new-item");
  });
});
