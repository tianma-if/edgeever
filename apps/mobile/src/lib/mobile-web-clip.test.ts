import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "bun:test";
import {
  buildMobileWebClipDraft,
  buildMobileWebClipDraftFromRenderedPage,
  extractPageTitle,
  getSharedImages,
  getSharedWebUrl,
  htmlToMarkdown,
  isWeChatArticleUrl,
  preferredWeChatImageUrls,
} from "./mobile-web-clip";

const readWechatPictureFixture = (name: string) =>
  readFileSync(resolve(import.meta.dir, `../../../extension/fixtures/platforms/${name}.html`), "utf8");

describe("mobile web clip", () => {
  test("normalizes resolved images shared by another Android app", () => {
    expect(getSharedImages([
      {
        contentMimeType: "image/webp",
        contentType: "image",
        contentUri: "file:///cache/zhihu-image.webp",
        mimeType: "image/*",
        originalName: "zhihu-image.webp",
        shareType: "image",
        value: "content://com.zhihu.android/image/42",
      },
    ])).toEqual([{
      mimeType: "image/webp",
      name: "zhihu-image.webp",
      uri: "file:///cache/zhihu-image.webp",
    }]);
  });

  test("extracts a WeChat URL embedded in shared text", () => {
    expect(getSharedWebUrl([
      { shareType: "text", value: "一篇文章\nhttps://mp.weixin.qq.com/s/abc123" },
    ])).toBe("https://mp.weixin.qq.com/s/abc123");
    expect(isWeChatArticleUrl("https://mp.weixin.qq.com/s/abc123")).toBe(true);
    expect(isWeChatArticleUrl("http://mp.weixin.qq.com/s/abc123")).toBe(false);
  });

  test("extracts title regardless of meta attribute order", () => {
    expect(extractPageTitle('<meta content="公众号文章标题 &amp; 更多" property="og:title">'))
      .toBe("公众号文章标题 & 更多");
  });

  test("turns common article HTML into readable markdown", () => {
    const markdown = htmlToMarkdown(`
      <section>
        <h2>第一节</h2>
        <p>正文<strong>重点</strong><br>下一行</p>
        <img data-src="https://mmbiz.qpic.cn/example.jpg" alt="示例图">
        <p><a href="https://example.com">阅读更多</a></p>
      </section>
    `);
    expect(markdown).toContain("## 第一节");
    expect(markdown).toContain("正文**重点**\n下一行");
    expect(markdown).toContain("![示例图](https://mmbiz.qpic.cn/example.jpg)");
    expect(markdown).toContain("[阅读更多](https://example.com)");
  });

  test("builds a complete WeChat clip from nested js_content", async () => {
    const html = `
      <html><head><meta property="og:title" content="测试文章"></head>
      <body><div id="js_content"><section><p>开头</p><div><p>嵌套正文</p></div></section></div></body></html>
    `;
    const draft = await buildMobileWebClipDraft("https://mp.weixin.qq.com/s/test", {
      capturedAt: new Date("2026-07-31T00:00:00.000Z"),
      fetcher: async () => new Response(html, { status: 200 }),
    });
    expect(draft.title).toBe("测试文章");
    expect(draft.tagsText).toBe("web-clip, wechat");
    expect(draft.contentMarkdown).toContain("开头");
    expect(draft.contentMarkdown).toContain("嵌套正文");
    expect(draft.contentMarkdown).toContain("2026-07-31T00:00:00.000Z");
  });

  test("builds a WeChat clip from a rendered WebView page", () => {
    const draft = buildMobileWebClipDraftFromRenderedPage(
      "https://mp.weixin.qq.com/s/rendered",
      {
        title: "渲染后的公众号标题 &amp; 更多",
        finalUrl: "https://mp.weixin.qq.com/s/rendered",
        contentHtml: `
          <section>
            <p>这是浏览器渲染后提取的正文。</p>
            <img data-src="//mmbiz.qpic.cn/example.jpg" alt="文章配图">
            <a href="/s/related">相关文章</a>
          </section>
        `,
      },
      { capturedAt: new Date("2026-07-31T00:00:00.000Z") },
    );

    expect(draft.title).toBe("渲染后的公众号标题 & 更多");
    expect(draft.contentMarkdown).toContain("这是浏览器渲染后提取的正文。");
    expect(draft.contentMarkdown).toContain(
      "![文章配图](https://mmbiz.qpic.cn/example.jpg)",
    );
    expect(draft.contentMarkdown).toContain(
      "[相关文章](https://mp.weixin.qq.com/s/related)",
    );
  });

  test("keeps the source URL when fetching fails", async () => {
    const draft = await buildMobileWebClipDraft("https://mp.weixin.qq.com/s/offline", {
      fetcher: async () => {
        throw new Error("offline");
      },
    });
    expect(draft.contentMarkdown).toContain("https://mp.weixin.qq.com/s/offline");
    expect(draft.contentMarkdown).toContain("来源：");
    expect(draft.contentMarkdown).toContain("剪藏时间：");
    expect(draft.contentMarkdown).toContain("正文暂时无法抓取");
  });

  test("writes English source labels into a new clip", () => {
    const draft = buildMobileWebClipDraftFromRenderedPage(
      "https://example.com/story",
      {
        title: "Story",
        finalUrl: "https://example.com/story",
        contentHtml: "<p>Body</p><img src=\"https://example.com/a.png\">",
      },
      { capturedAt: new Date("2026-07-31T00:00:00.000Z"), locale: "en-US" },
    );

    expect(draft.contentMarkdown).toContain("Source: [https://example.com/story](https://example.com/story)");
    expect(draft.contentMarkdown).toContain("Captured at: 2026-07-31T00:00:00.000Z");
    expect(draft.contentMarkdown).toContain("![Image](https://example.com/a.png)");
    expect(draft.contentMarkdown).not.toContain("来源");
  });

  test("writes Japanese labels when the page cannot be fetched", async () => {
    const draft = await buildMobileWebClipDraft("notaurl", {
      capturedAt: new Date("2026-07-31T00:00:00.000Z"),
      fetcher: async () => {
        throw new Error("offline");
      },
      locale: "ja",
    });

    expect(draft.title).toBe("ウェブクリップ");
    expect(draft.contentMarkdown).toContain("出典: [notaurl](notaurl)");
    expect(draft.contentMarkdown).toContain("取り込み日時: 2026-07-31T00:00:00.000Z");
    expect(draft.contentMarkdown).toContain("本文を取り込めませんでした。出典リンクは残してあるので、あとからやり直せます。");
  });

  test("writes Polish labels when the page cannot be fetched", async () => {
    const draft = await buildMobileWebClipDraft("notaurl", {
      capturedAt: new Date("2026-07-31T00:00:00.000Z"),
      fetcher: async () => {
        throw new Error("offline");
      },
      locale: "pl",
    });

    expect(draft.title).toBe("Wycinek strony");
    expect(draft.contentMarkdown).toContain("Źródło: [notaurl](notaurl)");
    expect(draft.contentMarkdown).toContain("Zapisano: 2026-07-31T00:00:00.000Z");
  });

  test.each([
    ["wechat-pictures", "https://mp.weixin.qq.com/s/FXFDv4PbDrq3ueGLVWU0-A", "豆包信源大洗牌后，我用这套方法做GEO", 5, "#GEO优化"],
    ["wechat-pictures-ten", "https://mp.weixin.qq.com/s/yStZ8wCpJtRxBCYmPON-Og", "做GEO，怎么找到客户真正会问的问题？", 10, "#生成式引擎优化"],
    ["wechat-pictures-no-heading", "https://mp.weixin.qq.com/s/-hnDxCmiAXBPcXEe5tg84A", "Codex做GEO，真的夯爆了", 6, "#howto入门codex"],
  ])("extracts WeChat picture gallery and caption from %s fixture", async (fixtureName, url, expectedTitle, expectedCount, expectedHashtag) => {
    const html = readWechatPictureFixture(fixtureName);
    const stateMatch = html.match(/<script type="application\/json" id="wechat-picture-state">([\s\S]*?)<\/script>/);
    const parsedState = JSON.parse(stateMatch![1]) as { picture_page_info_list: Array<{ cdn_url: string }> };
    const expectedUrls = parsedState.picture_page_info_list.map((item) => item.cdn_url);

    const draft = await buildMobileWebClipDraft(url, {
      capturedAt: new Date("2026-12-15T00:00:00.000Z"),
      fetcher: async () => new Response(html, { status: 200 }),
    });

    expect(draft.title).toBe(expectedTitle);
    expect(draft.tagsText).toBe("web-clip, wechat");
    expect(draft.remoteImageUrls).toEqual(expectedUrls);
    expect(draft.remoteImageUrls).toHaveLength(expectedCount);
    let lastIndex = -1;
    for (const cdnUrl of expectedUrls) {
      const nextIndex = draft.contentMarkdown.indexOf(`![图片](${cdnUrl})`);
      expect(nextIndex).toBeGreaterThan(lastIndex);
      lastIndex = nextIndex;
    }
    expect(draft.contentMarkdown).toContain(expectedHashtag);
    expect(draft.contentMarkdown).not.toContain("收录于推荐合集");
    expect(draft.contentMarkdown).not.toContain("喜欢作者");
    expect(draft.contentMarkdown).not.toContain("外围互动提示");
  });

  test("extracts WeChat picture list from inline cgiDataNew script syntax", async () => {
    const html = `
      <!doctype html>
      <html>
        <head><meta property="og:title" content="贴图测试"></head>
        <body>
          <div id="js_content">
            <div id="js_image_content">
              <p id="js_image_desc">配文第一行<br>配文第二行</p>
            </div>
          </div>
          <script>
            window.cgiDataNew = {
              link: 'https://mp.weixin.qq.com/s/inline',
              picture_page_info_list: [
                { cdn_url: JsDecode('https://mmbiz.qpic.cn/mmbiz_jpg/one/0?wx_fmt=jpeg\\x26from=appmsg') },
                { cdn_url: 'https://mmbiz.qpic.cn/mmbiz_png/two/0?wx_fmt=png' }
              ]
            };
          </script>
        </body>
      </html>
    `;
    const draft = await buildMobileWebClipDraft("https://mp.weixin.qq.com/s/inline", {
      fetcher: async () => new Response(html, { status: 200 }),
    });
    expect(draft.remoteImageUrls).toEqual([
      "https://mmbiz.qpic.cn/mmbiz_jpg/one/0?wx_fmt=jpeg&from=appmsg",
      "https://mmbiz.qpic.cn/mmbiz_png/two/0?wx_fmt=png",
    ]);
    expect(draft.contentMarkdown).toContain("![图片](https://mmbiz.qpic.cn/mmbiz_jpg/one/0?wx_fmt=jpeg&from=appmsg)");
    expect(draft.contentMarkdown).toContain("![图片](https://mmbiz.qpic.cn/mmbiz_png/two/0?wx_fmt=png)");
    expect(draft.contentMarkdown).toContain("配文第一行\n配文第二行");
  });

  test("supports caption-free WeChat picture posts from rendered WebView capture", () => {
    const draft = buildMobileWebClipDraftFromRenderedPage(
      "https://mp.weixin.qq.com/s/images-only",
      {
        title: "纯图片贴图",
        finalUrl: "https://mp.weixin.qq.com/s/images-only",
        contentHtml: "",
        wechatPictures: [
          "https://mmbiz.qpic.cn/mmbiz_jpg/a/0?wx_fmt=jpeg",
          "https://mmbiz.qpic.cn/mmbiz_jpg/b/0?wx_fmt=jpeg",
        ],
      },
      { capturedAt: new Date("2026-12-15T00:00:00.000Z") },
    );

    expect(draft.title).toBe("纯图片贴图");
    expect(draft.tagsText).toBe("web-clip, wechat");
    expect(draft.remoteImageUrls).toEqual([
      "https://mmbiz.qpic.cn/mmbiz_jpg/a/0?wx_fmt=jpeg",
      "https://mmbiz.qpic.cn/mmbiz_jpg/b/0?wx_fmt=jpeg",
    ]);
    expect(draft.contentMarkdown).toContain("![图片](https://mmbiz.qpic.cn/mmbiz_jpg/a/0?wx_fmt=jpeg)");
    expect(draft.contentMarkdown).toContain("![图片](https://mmbiz.qpic.cn/mmbiz_jpg/b/0?wx_fmt=jpeg)");
    expect(draft.contentMarkdown).not.toContain("正文暂时无法抓取");
  });

  test("prefers HTTPS before HTTP when fetching WeChat CDN images", () => {
    expect(preferredWeChatImageUrls("http://mmbiz.qpic.cn/mmbiz_jpg/sample/0?wx_fmt=jpeg")).toEqual([
      "https://mmbiz.qpic.cn/mmbiz_jpg/sample/0?wx_fmt=jpeg",
      "http://mmbiz.qpic.cn/mmbiz_jpg/sample/0?wx_fmt=jpeg",
    ]);
  });
});
