import { markdownToDoc } from "../../packages/shared/src/content.ts";
import { clipDateTimeText } from "./src/clip-time.ts";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { createWindow } from "@mixmark-io/domino";
import { describe, expect, test } from "bun:test";
import { bundleTestScripts } from "./bundle-test-scripts.mjs";
import {
  canonicalStatusUrl,
  cleanTweetText,
  isTweetPhotoUrl,
  saveCapturedTweetNote,
  statusIdFromPageUrl,
  tweetAuthorLine,
  tweetNoteMarkdown,
  tweetNoteTitle,
  visibleTweetAuthor,
} from "./src/tweet-clip.ts";

const labels = {
  capturedAt: "2026-09-26T00:00:00.000Z",
  sourceLabel: "来源",
  capturedAtLabel: "抓取时间",
  timeLabel: "时间",
  altFallback: "图片",
};

const tweet = {
  displayName: "火山哥",
  handle: "huoshan007",
  text: "兄弟们，我今天挖到一个真狠活。\n显示更多",
  quotedDisplayName: "Jianying",
  quotedHandle: "jianying",
  quotedText: "无界面后台版",
  datetime: "2026-09-26T01:00:00.000Z",
  statusUrl: "https://x.com/huoshan007/status/123",
  ...labels,
};

describe("tweet addresses", () => {
  test("reads a status id from a post page and ignores a timeline", () => {
    expect(statusIdFromPageUrl("https://x.com/huoshan007/status/123")).toBe("123");
    expect(statusIdFromPageUrl("https://twitter.com/huoshan007/status/123/photo/1")).toBe("123");
    expect(statusIdFromPageUrl("https://x.com/home")).toBe("");
    expect(canonicalStatusUrl("https://x.com/huoshan007/status/123/photo/1?s=20")).toBe("https://x.com/huoshan007/status/123");
  });
});

describe("tweet note content", () => {
  test("keeps the visible post, quote, photo, and source link", () => {
    expect(cleanTweetText(tweet.text)).toBe("兄弟们，我今天挖到一个真狠活。");
    expect(tweetAuthorLine("火山哥", "@huoshan007")).toBe("火山哥 (@huoshan007)");
    expect(tweetNoteTitle({ ...tweet, fallback: "一条推文" })).toBe("火山哥: 兄弟们，我今天挖到一个真狠活。");
    const markdown = tweetNoteMarkdown({
      ...tweet,
      text: cleanTweetText(tweet.text),
      images: [{ resourceId: "res_1", alt: "卡片]图" }],
    });
    expect(markdown.startsWith("火山哥 (@huoshan007)")).toBe(true);
    expect(markdown).toContain("兄弟们，我今天挖到一个真狠活。");
    expect(markdown).toContain("> Jianying (@jianying)\n> 无界面后台版");
    expect(markdown).toContain("![卡片 图](/api/v1/resources/res_1/blob)");
    expect(markdown).toContain("(https://x.com/huoshan007/status/123)");
    expect(markdown).toContain("时间: " + clipDateTimeText("2026-09-26T01:00:00.000Z"));
    expect(markdown).not.toContain("pbs.twimg.com");
  });

  test("keeps quoted photos inside the quote block after main photos", () => {
    const markdown = tweetNoteMarkdown({
      ...tweet,
      images: [{ resourceId: "main", alt: "Main" }, { resourceId: "quote", alt: "Quote", quoted: true }],
    });
    expect(markdown).toContain("![Main](/api/v1/resources/main/blob)\n\n> Jianying");
    expect(markdown).toContain("> ![Quote](/api/v1/resources/quote/blob)");
  });

  test("reads a quote author from the visible name block when it has no links", () => {
    expect(visibleTweetAuthor("yetone\n@yetone\n·\n9月25日")).toEqual({ displayName: "yetone", handle: "yetone" });
    expect(visibleTweetAuthor("Geek\n@geekbb\n·\n2小时")).toEqual({ displayName: "Geek", handle: "geekbb" });
    expect(visibleTweetAuthor("")).toEqual({ displayName: "", handle: "" });
    const page = readFileSync(new URL("./src/capture-tweet.ts", import.meta.url), "utf8");
    const library = readFileSync(new URL("./src/tweet-clip.ts", import.meta.url), "utf8");
    const parser = library.match(/const visibleTweetAuthor = \(value: string\) => \{[\s\S]*?\n\};/);
    const compact = (source) => source.replace(/^[ \t]+/gm, "");
    expect(parser?.[0]).toBeTruthy();
    expect(compact(page)).toContain(compact(parser[0]));
  });

  test("accepts post photos and skips avatars, emoji, and video posters", () => {
    expect(isTweetPhotoUrl("https://pbs.twimg.com/media/Abc?format=jpg&name=small")).toBe(true);
    expect(isTweetPhotoUrl("https://pbs.twimg.com/card_img/Abc/img")).toBe(true);
    expect(isTweetPhotoUrl("https://pbs.twimg.com/profile_images/Abc/avatar.jpg")).toBe(false);
    expect(isTweetPhotoUrl("https://abs.twimg.com/emoji/v2/svg/1f600.svg")).toBe(false);
    expect(isTweetPhotoUrl("https://pbs.twimg.com/ext_tw_video_thumb/Abc/img.jpg")).toBe(false);
  });
});

describe("capture-tweet DOM image collection", () => {
  const runCaptureTweet = async (html, statusId = "123") => {
    const [source] = bundleTestScripts(["capture-tweet"]);
    const w = createWindow(html, `https://x.com/alice/status/${statusId}`);
    Object.getPrototypeOf(w.document.querySelectorAll("*"))[Symbol.iterator] ??= Array.prototype[Symbol.iterator];
    Object.getPrototypeOf(w.document.querySelectorAll("article"))[Symbol.iterator] ??= Array.prototype[Symbol.iterator];
    let captured = null;
    const context = createContext({
      setTimeout,
      clearTimeout,
      window: w,
      document: w.document,
      location: w.location,
      URL,
      Node: w.Node,
      getComputedStyle: w.getComputedStyle.bind(w),
      chrome: {
        runtime: {
          sendMessage: (message) => {
            if (message?.type === "pageTweetRead") captured = message.result;
          },
        },
      },
      __edgeeverTweetTarget: true,
      __edgeeverTweetClipPayload: { requestId: "req_1", statusId },
    });
    runInContext(source, context);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return captured;
  };

  const detailId = "1000000000000000001";
  const status = `/user_1/status/${detailId}`;
  const photo = (position, src) => `<a data-engagement-action="media" href="${status}/photo/${position}"><img src="https://pbs.twimg.com/media/${src}"></a>`;
  const detail = (content) => `<article><div class="@container/post">${content}</div></article>`;

  const articlePost = (content) => detail(`
    <a href="/user_1">Alice</a><div class="whitespace-pre-wrap" dir="auto" lang="en">Teaser</div>
    ${content}<a href="${status}">Dec 21</a>`);

  test("clips the selected article with its cover, formatted body and inline media", async () => {
    const result = await runCaptureTweet(articlePost(`
      <div data-article-part="cover"><img src="https://pbs.twimg.com/media/cover"></div>
      <h1 data-article-part="title">An article</h1>
      <div data-article-part="body"><style>ignored</style><h2>First</h2>
        <p>前<b><strong>“重点”</strong></b>后 <a href="/other">link</a></p>
        <figure><a href="/user_1/article/123/media/1"><img src="https://pbs.twimg.com/media/inline"></a><figcaption>Caption</figcaption></figure>
        <blockquote>Quote</blockquote><ol><li>Step</li></ol>
        <table><tr><th>Key</th></tr><tr><td>Value</td></tr></table>
        <div class="x-article-code" data-language="js"><button>Copy</button><pre><code>let x = 1;</code></pre></div>
      </div>`), detailId);
    expect(result).toMatchObject({ ok: true, articleTitle: "An article", datetime: "Dec 21", handle: "user_1" });
    expect(result.text).not.toMatch(/Teaser|ignored|Copy/);
    expect(result.text).not.toContain("/article/123/media/");
    expect(result.text).toContain("[link](https://x.com/other)");
    expect(result.text).toMatch(/media\/cover[\s\S]*First[\s\S]*media\/inline[\s\S]*Caption/);
    const doc = markdownToDoc(result.text);
    const content = node => node.text ?? (node.content ?? []).map(content).join("");
    expect(content(doc)).toContain("前“重点”后");
    expect(doc.content.map(node => node.type)).toEqual(expect.arrayContaining(["heading", "blockquote", "orderedList", "table", "codeBlock"]));
  });

  test("does not save an introduction while an article is loading or empty", async () => {
    for (const partial of [
      '<div aria-hidden="true"><div class="motion-safe:x-skeleton-shimmer aspect-5/2"></div></div>',
      '<h1 data-article-part="title">Title</h1>',
      '<h1 data-article-part="title">Title</h1><div data-article-part="body"><style>css</style></div>',
    ]) {
      expect(await runCaptureTweet(articlePost(partial), detailId)).toEqual({ ok: false, reason: "article-unreadable" });
    }
  });

  test("keeps quoted articles out of ordinary posts and supports articles without covers", async () => {
    const article = '<h1 data-article-part="title">Title</h1><div data-article-part="body"><p>Body only</p></div>';
    expect(await runCaptureTweet(articlePost(article), detailId)).toMatchObject({ articleTitle: "Title", text: "Body only" });
    const ordinary = await runCaptureTweet(articlePost(`<div role="link">${article}</div>`), detailId);
    expect(ordinary.text).toBe("Teaser");
    expect(ordinary.articleTitle).toBeUndefined();
  });

  test("uses the marked post permalink even when the article cites another post first", async () => {
    const html = articlePost(`
      <h1 data-article-part="title">Source</h1>
      <div data-article-part="body"><a href="/other/status/777">Citation</a></div>
    `).replace("<article>", '<article data-edgeever-tweet-target="1">');
    const result = await runCaptureTweet(html, detailId);
    expect(result).toMatchObject({ statusUrl: `https://x.com${status}`, handle: "user_1", datetime: "Dec 21" });
    expect(result.text).toContain("[Citation](https://x.com/other/status/777)");
  });

  test("retains linked images and prose alongside code", async () => {
    const result = await runCaptureTweet(articlePost(`
      <h1 data-article-part="title">Guide</h1>
      <div data-article-part="body">
        <div data-language="en"><p>Before</p><pre>one</pre><pre>two</pre><p>After</p></div>
        <figure><a href="https://example.org/read"><img src="https://pbs.twimg.com/media/photo"></a></figure>
      </div>`), detailId);
    expect(result.text).toMatch(/Before[\s\S]*one[\s\S]*two[\s\S]*After/);
    const image = markdownToDoc(result.text).content.find(node => node.type === "image");
    expect(image.attrs.link.href).toBe("https://example.org/read");
  });

  test("reads the loaded article without expanding the teaser", async () => {
    const html = articlePost('<h1 data-article-part="title">Full</h1><div data-article-part="body"><p>Complete</p></div>')
      .replace("Teaser", 'Teaser<button lang="en" class="text-brand">Show more</button>');
    expect(await runCaptureTweet(html, detailId)).toMatchObject({ articleTitle: "Full", text: "Complete" });
  });

  test("keeps classic article metadata separate from timestamps inside the body", async () => {
    const result = await runCaptureTweet(`<article data-testid="tweet">
      <div data-testid="User-Name"><a href="/alice">Alice</a><a href="/alice">@alice</a></div>
      <h1 data-article-part="title">News</h1>
      <div data-article-part="body"><a href="/other/status/123"><time>Earlier</time></a></div>
      <a href="/alice/status/123"><time datetime="2026-12-21">Dec 21</time></a>
    </article>`);
    expect(result).toMatchObject({
      articleTitle: "News", handle: "alice", datetime: "2026-12-21", statusUrl: "https://x.com/alice/status/123",
    });
  });

  test("reads an X detail without test IDs or time, preserving carousel order and ignoring the composer", async () => {
    const images = Array.from({ length: 7 }, (_, i) => photo(i + 1, `image_${i + 1}?name=large`));
    const result = await runCaptureTweet(detail(`
      <div data-post-avatar="true"><a href="/user_1"><img src="https://pbs.twimg.com/media/avatar"></a></div>
      <a href="/user_1"><div dir="auto">TEXT_1</div></a><a href="/user_1">@user_1</a>
      <div role="link"><a href="/user_1">Quoted</a><div dir="auto" lang="en" class="whitespace-pre-wrap">Quote</div>${photo(8, "quote")}</div>
      <div class="whitespace-pre-wrap" dir="auto" lang="zh"><span>TEXT_3</span></div>
      ${images.join("")}${photo(1, "image_1?name=small")}${photo(9, "image_2?name=large")}
      ${photo("1/analytics", "invalid")}${photo(8, "foreign").replace(status, "/other/status/2")}
      <a href="${status}" aria-current="page">TEXT_4</a>
      <form><div data-composer="v1"><a href="/user_2">@user_2</a>${photo(10, "reply")}</div></form>
    `), detailId);
    expect(result).toMatchObject({
      ok: true, displayName: "TEXT_1", handle: "user_1", text: "TEXT_3",
      quotedText: "", quotedHandle: "", datetime: "", statusUrl: `https://x.com${status}`,
    });
    expect(result.images.map((image) => image.url)).toEqual(images.map((_, i) => `https://pbs.twimg.com/media/image_${i + 1}?name=large`));
  });

  test("rejects status lookalikes, inline links, nested posts and reply links as detail permalinks", async () => {
    const link = `<a href="${status}" aria-current="page">Time</a>`;
    const result = await runCaptureTweet(detail(`
      <a href="/user_1">@user_1</a>
      <a href="${status}0">Other ID</a><a href="${status}/analytics">Analytics</a><a href="${status}/quotes">Quotes</a>
      ${photo(1, "other")}
      <div class="whitespace-pre-wrap" dir="auto" lang="en">${link}</div>
      <div role="link">${link}</div><form>${link}</form><div data-composer="v1">${link}</div>
      ${detail(link)}
    `), detailId);
    expect(result).toEqual({ ok: false, reason: "not-found" });
  });

  const overlayPhoto = (path, name) => `<div class="relative"><div><img src="https://pbs.twimg.com/media/${name}"></div><a class="absolute inset-0" href="${path}/photo/1">View</a></div>`;
  const liveText = (text) => `<div class="whitespace-pre-wrap" dir="auto" lang="en">${text}</div>`;

  test("matches overlay photos to their own post and quote and ignores adjacent images", async () => {
    const result = await runCaptureTweet(detail(`
      <a href="/user_1">Alice</a>${liveText("Main")}
      ${overlayPhoto(status, "main")}
      <div role="link"><a href="/bob/status/456"></a><article>Bob<br>@bob<br>
        ${liveText("Quoted")}${overlayPhoto("/bob/status/456", "quoted")}</article>
      </div>
      <a href="${status}">Date</a>
      <div data-composer="v1">${overlayPhoto(status, "draft")}</div>
      ${overlayPhoto("/bob/status/456", "unrelated")}
    `), detailId);
    expect(result).toMatchObject({ displayName: "Alice", text: "Main", quotedHandle: "bob", quotedText: "Quoted" });
    expect(result.images.map((image) => [image.url, !!image.quoted])).toEqual([
      ["https://pbs.twimg.com/media/main", false], ["https://pbs.twimg.com/media/quoted", true],
    ]);
  });

  test("binds a timeline menu overlay only to its sibling post with the same permalink", () => {
    const [script] = bundleTestScripts(["tweet-target"]);
    const w = createWindow(`<html lang="en"><body>
      <div><a class="absolute inset-0" href="${status}"></a>
        <article><div data-post-avatar></div><a href="${status}">Date</a></article></div>
      <div><a class="absolute inset-0" href="${status}"></a>
        <article><div data-post-avatar></div><a href="${status}0">Other</a>
          <div role="link"><a href="${status}">Quote</a></div>
          <form><a href="${status}">Reply</a></form></article></div>
    </body></html>`);
    const { document, Element, Node } = w;
    Object.getPrototypeOf(document.querySelectorAll("*"))[Symbol.iterator] ??= Array.prototype[Symbol.iterator];
    const overlays = document.querySelectorAll(".absolute");
    document.addEventListener("contextmenu", (event) => {
      if (event.target === overlays[1] && event.target.hasAttribute("data-detach")) event.target.remove();
    }, true);
    runInContext(script, createContext({ document, Element, Node }));
    overlays[0].dispatchEvent(new w.Event("contextmenu", { bubbles: true }));
    expect(document.querySelector("[data-edgeever-tweet-target]")).toBe(document.querySelector("article"));
    overlays[1].dispatchEvent(new w.Event("contextmenu", { bubbles: true }));
    expect(document.querySelectorAll("[data-edgeever-tweet-target]")).toHaveLength(0);
    overlays[0].dispatchEvent(new w.Event("contextmenu", { bubbles: true }));
    overlays[1].setAttribute("data-detach", "");
    overlays[1].dispatchEvent(new w.Event("contextmenu", { bubbles: true }));
    expect(overlays[1].parentElement).toBeFalsy();
    expect(document.querySelectorAll("[data-edgeever-tweet-target]")).toHaveLength(0);
  });

  test("targets the outer timeline post from a nested quote and clears stale targets on replies", async () => {
    const [script] = bundleTestScripts(["tweet-target"]);
    const w = createWindow(`<article data-edgeever-tweet-target="1"><a href="/other/status/123">Other</a></article>
      <article id="main"><div data-post-avatar></div><a href="/user_1">Alice</a>
        <a href="${status}">Date</a>${liveText("Original")}${overlayPhoto(status, "main")}
        <div role="link"><a href="/bob/status/456"></a><article>
          <div data-post-avatar></div>${liveText("Quoted")}${overlayPhoto("/bob/status/456", "quoted")}
        </article></div>
        <form><input></form><div data-composer><span>Reply</span></div>
      </article>`, "https://x.com/home");
    const { document, Element, Node } = w;
    Object.getPrototypeOf(document.querySelectorAll("*"))[Symbol.iterator] ??= Array.prototype[Symbol.iterator];
    runInContext(script, createContext({ document, Element, Node }));
    const menu = (selector) => document.querySelector(selector).dispatchEvent(new w.Event("contextmenu", { bubbles: true }));
    for (const reply of ["input", "[data-composer] span"]) {
      menu("article article [lang]");
      expect(document.querySelector("[data-edgeever-tweet-target]")?.id).toBe("main");
      menu(reply);
      expect(document.querySelectorAll("[data-edgeever-tweet-target]")).toHaveLength(0);
      document.querySelector("article article [data-post-avatar]")?.remove();
    }
    menu("article article [lang]");
    const result = await runCaptureTweet(document.body.innerHTML, "");
    expect(result).toMatchObject({ displayName: "Alice", handle: "user_1", text: "Original",
      statusUrl: `https://x.com${status}`, quotedHandle: "bob", quotedText: "Quoted" });
    expect(result.images.map(({ url, quoted }) => [url, quoted])).toEqual([
      ["https://pbs.twimg.com/media/main", false], ["https://pbs.twimg.com/media/quoted", true],
    ]);
  });

  test("matches an unmarked wrapped detail by its own permalink only", async () => {
    const link = `<a href="${status}">Date</a>`;
    const container = `<div class="@container/post">${link}</div>`;
    const other = `<article><div><div role="link">${container}</div>
      <article>${container}</article><form>${container}</form>
      <a href="${status}0">Other</a>${liveText("Other")}</div></article>`;
    expect(await runCaptureTweet(other, detailId)).toEqual({ ok: false, reason: "not-found" });
    const result = await runCaptureTweet(`${other}<article><div><div>${container}
      ${liveText("Selected")}</div></div></article>`, detailId);
    expect(result).toMatchObject({ ok: true, handle: "user_1", text: "Selected", statusUrl: `https://x.com${status}` });
  });

  test("reads only the marked timeline post without a page status ID", async () => {
    const result = await runCaptureTweet(`
      <article><a href="/other/status/456">Date</a>${liveText("Other")}</article>
      <article data-edgeever-tweet-target="1"><div class="flex gap-2">
        <div data-post-avatar="true"></div><div class="@container/post"><a href="/user_1">Alice</a>
        <a href="${status}">Date</a></div>${liveText("Selected")}
      </div></article>`, "");
    expect(result).toMatchObject({ ok: true, handle: "user_1", text: "Selected", statusUrl: `https://x.com${status}` });
  });

  const quote = `
    <div role="link">
      <div data-testid="User-Name"><a href="/bob">Bob</a><a href="/bob/status/456"><time></time></a></div>
      <div data-testid="tweetText">Quote only</div>
    </div>`;

  test("keeps quote fields separate when the main post only has media", async () => {
    const result = await runCaptureTweet(`
      <article data-testid="tweet">
        <a href="/alice/status/123"><time></time></a>
        <img src="https://pbs.twimg.com/media/example.jpg">
        ${quote}
      </article>`);
    expect(result).toMatchObject({ ok: true, handle: "", text: "", quotedHandle: "bob", quotedText: "Quote only" });
    expect(result.images).toHaveLength(1);
  });

  test("keeps the main text when only its author is missing", async () => {
    const result = await runCaptureTweet(`
      <article data-testid="tweet">
        <a href="/alice/status/123"><time></time></a>
        <div data-testid="tweetText">Main</div>
        ${quote}
      </article>`);
    expect(result).toMatchObject({ ok: true, displayName: "", handle: "", text: "Main", quotedHandle: "bob", quotedText: "Quote only" });
  });

  test("does not select a post by its quote or an unrelated article", async () => {
    const result = await runCaptureTweet(`
      <article>
        <a href="/bob/status/456"><time></time></a>
        <div data-testid="tweetText">Unrelated</div>
      </article>
      <article data-testid="tweet">${quote}<a href="/alice/status/123"><time></time></a></article>`, "456");
    expect(result).toEqual({ ok: false, reason: "not-found" });
  });

  test("collects all 8 images from a 4-image post quoting a 4-image post while excluding unrelated media", async () => {
    const mainPhotos = [1, 2, 3, 4]
      .map((i) => `<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/main_${i}?format=jpg&name=large" alt="main ${i}"></div>`)
      .join("");
    const quotePhotos = [1, 2, 3, 4]
      .map((i) => `<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/quote_${i}?format=jpg&name=large" alt="quote ${i}"></div>`)
      .join("");
    const html = `
      <article data-testid="tweet">
        <div data-testid="Tweet-User-Avatar"><img src="https://pbs.twimg.com/media/fake_avatar?format=jpg" alt="avatar"></div>
        <div data-testid="User-Name"><a href="/alice">Alice</a><a href="/alice">@alice</a></div>
        <a href="/alice/status/123"><time datetime="2026-12-01T00:00:00.000Z"></time></a>
        <div data-testid="tweetText">Main post <img src="https://pbs.twimg.com/media/inline_emoji_spoof?format=png" alt="🔥"></div>
        ${mainPhotos}
        <div data-testid="videoPlayer"><img src="https://pbs.twimg.com/media/video_poster_spoof?format=jpg" alt="poster"></div>
        <div role="link">
          <div data-testid="User-Name"><span>Bob</span><span>@bob</span></div>
          <div data-testid="tweetText">Quoted post</div>
          ${quotePhotos}
        </div>
        <img src="https://pbs.twimg.com/media/main_1?format=jpg&name=large" alt="duplicate">
        <img src="https://pbs.twimg.com/ext_tw_video_thumb/999/pu/img/thumb.jpg" alt="video thumb">
      </article>
      <article data-testid="tweet">
        <a href="/other/status/999"><time datetime="2026-12-01T00:00:00.000Z"></time></a>
        <div data-testid="tweetText">Unrelated reply</div>
        <img src="https://pbs.twimg.com/media/reply_1?format=jpg" alt="reply">
      </article>
    `;
    const result = await runCaptureTweet(html, "123");
    expect(result?.ok).toBe(true);
    expect(result.images).toEqual([
      { url: "https://pbs.twimg.com/media/main_1?format=jpg&name=large", alt: "main 1" },
      { url: "https://pbs.twimg.com/media/main_2?format=jpg&name=large", alt: "main 2" },
      { url: "https://pbs.twimg.com/media/main_3?format=jpg&name=large", alt: "main 3" },
      { url: "https://pbs.twimg.com/media/main_4?format=jpg&name=large", alt: "main 4" },
      { url: "https://pbs.twimg.com/media/quote_1?format=jpg&name=large", alt: "quote 1", quoted: true },
      { url: "https://pbs.twimg.com/media/quote_2?format=jpg&name=large", alt: "quote 2", quoted: true },
      { url: "https://pbs.twimg.com/media/quote_3?format=jpg&name=large", alt: "quote 3", quoted: true },
      { url: "https://pbs.twimg.com/media/quote_4?format=jpg&name=large", alt: "quote 4", quoted: true },
    ]);
  });

  test("collects multi-image X Article / long-form post images up to 30 while capping excessive media", async () => {
    const articlePhotos = Array.from({ length: 35 }, (_, idx) => (
      `<div data-testid="twitterArticleRichTextView"><img src="https://pbs.twimg.com/media/article_${idx + 1}?format=jpg&name=large" alt="fig ${idx + 1}"></div>`
    )).join("");
    const html = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice">Alice</a><a href="/alice">@alice</a></div>
        <a href="/alice/status/123"><time datetime="2026-12-01T00:00:00.000Z"></time></a>
        <div data-testid="tweetText">Long article summary</div>
        <img src="https://pbs.twimg.com/profile_images/1/avatar.jpg" alt="profile">
        ${articlePhotos}
      </article>
    `;
    const result = await runCaptureTweet(html, "123");
    expect(result?.ok).toBe(true);
    expect(result.images).toHaveLength(30);
    expect(result.images[0]).toEqual({ url: "https://pbs.twimg.com/media/article_1?format=jpg&name=large", alt: "fig 1" });
    expect(result.images[29]).toEqual({ url: "https://pbs.twimg.com/media/article_30?format=jpg&name=large", alt: "fig 30" });
  });
});

describe("saveCapturedTweetNote", () => {
  const client = (overrides = {}) => {
    const order = [];
    const calls = { saved: null, created: null };
    return {
      order,
      calls,
      api: {
        listNotebooks: async () => {
          order.push("list");
          return { notebooks: [{ id: "nb_first" }] };
        },
        createMemo: async (body) => {
          order.push("create");
          calls.created = body;
          return { memo: { id: "memo_1" } };
        },
        uploadImage: async () => {
          order.push("upload");
          return { id: "res_1" };
        },
        createEditSession: async () => {
          order.push("session");
          return { editSession: { id: "edit_1", baseRevision: 0, baseContentHash: "a".repeat(64) } };
        },
        saveMemo: async (_memoId, body) => {
          order.push("save");
          calls.saved = body;
        },
        deleteMemo: async () => {
          order.push("delete");
        },
        ...overrides,
      },
    };
  };

  test("creates a text note when the post has no photo", async () => {
    const fixture = client();
    const saved = await saveCapturedTweetNote(fixture.api, {
      notebookId: "nb_inbox",
      title: "火山哥: 兄弟们",
      ...tweet,
      images: [],
    });
    expect(saved).toEqual({ memoId: "memo_1", resourceIds: [] });
    expect(fixture.order).toEqual(["create"]);
    expect(fixture.calls.created.tags).toEqual(["web-clip"]);
    expect(fixture.calls.created.contentMarkdown).toContain("兄弟们，我今天挖到一个真狠活。");
  });

  test("clamps only the saved title when an X post title exceeds the API limit", async () => {
    const fixture = client();
    const longTitle = `Alice: ${"long post title ".repeat(15).trimEnd()}`;
    const saved = await saveCapturedTweetNote(fixture.api, {
      notebookId: "nb_inbox",
      title: longTitle,
      ...tweet,
      text: longTitle,
      images: [],
    });

    expect(saved).toEqual({ memoId: "memo_1", resourceIds: [] });
    expect(fixture.calls.created.title).toHaveLength(160);
    expect(fixture.calls.created.contentMarkdown).toContain(longTitle);
    expect(fixture.calls.created.contentMarkdown).toContain("(https://x.com/huoshan007/status/123)");
  });

  test("keeps the text note when a photo cannot be uploaded", async () => {
    const fixture = client({
      uploadImage: async () => {
        throw new Error("Missing required scope: write:resources");
      },
    });
    const saved = await saveCapturedTweetNote(fixture.api, {
      notebookId: "",
      title: "火山哥: 兄弟们",
      ...tweet,
      images: [{ bytes: Uint8Array.of(1), mimeType: "image/jpeg", filename: "Abc.jpg", alt: "卡片" }],
    });
    expect(saved.memoId).toBe("memo_1");
    expect(saved.resourceIds).toEqual([]);
    expect(fixture.order).toEqual(["list", "create"]);
    expect(fixture.calls.created.notebookId).toBe("nb_first");
  });

  test("attaches an uploaded photo to the same note", async () => {
    const fixture = client();
    const saved = await saveCapturedTweetNote(fixture.api, {
      notebookId: "nb_inbox",
      title: "火山哥: 兄弟们",
      ...tweet,
      images: [{ bytes: Uint8Array.of(1), mimeType: "image/jpeg", filename: "Abc.jpg", alt: "卡片" }],
    });
    expect(saved.resourceIds).toEqual(["res_1"]);
    expect(fixture.order).toEqual(["create", "upload", "session", "save"]);
    expect(fixture.calls.saved.contentMarkdown).toContain("](/api/v1/resources/res_1/blob)");
    expect(fixture.calls.created.contentMarkdown.includes("](/api/v1/resources/")).toBe(false);
  });
});
