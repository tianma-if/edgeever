import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { markdownToDoc } from "../../packages/shared/src/content.ts";
import {
  embedPageImages,
  MAX_PAGE_IMAGE_TOTAL_BYTES,
  MAX_PAGE_IMAGES,
  PAGE_IMAGE_CONCURRENCY,
  pageImageRefs,
  readBodyWithLimit,
  replacePageImageUrls,
} from "./src/page-images.ts";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const created = { revision: 1, contentHash: "hash" };
const pngFile = { bytes: png, mimeType: "image/png" };

const createClient = ({ failUploadFor = [], failSave = false, session = created, upload } = {}) => {
  const calls = { uploads: [], saves: [], sessions: 0 };
  let next = 0;
  return {
    calls,
    client: {
      uploadImage: async (memoId, file, signal) => {
        if (upload) return upload(memoId, file, signal);
        if (failUploadFor.includes(file.filename)) throw new Error("upload failed");
        calls.uploads.push({ memoId, file });
        next += 1;
        return { id: `res_${next}` };
      },
      createEditSession: async () => {
        calls.sessions += 1;
        return { editSession: { id: "es_1", baseRevision: session.revision, baseContentHash: session.contentHash } };
      },
      saveMemo: async (memoId, body) => {
        if (failSave) throw new Error("conflict");
        calls.saves.push({ memoId, body });
        return {};
      },
    },
  };
};

const onlyFrom = (urls) => async (image) => (urls.includes(image.url) ? pngFile : null);

describe("page clip images", () => {
  test("source positions distinguish real images from identical escaped text and repeated quoted code",()=>{
    const url='https://cdn.example.com/a.png';
    const escaped=`\\![A](${url})\n\n![A](${url})`;
    expect(replacePageImageUrls(escaped,[{href:url,resourceId:'real'}])).toBe(`\\![A](${url})\n\n![A](/api/v1/resources/real/blob)`);
    const code=`\`\`\`md\n![A](${url})\n\`\`\``;
    const markdown=`${code.split('\n').map(line=>'> '+line).join('\n')}\n\n![A](${url})\n\n${code}`;
    expect(pageImageRefs(markdown,'https://example.com')).toEqual([{href:url,url}]);
    expect(replacePageImageUrls(markdown,[{href:url,resourceId:'real'}])).toBe(markdown.replace(`\n\n![A](${url})\n\n`,'\n\n![A](/api/v1/resources/real/blob)\n\n'));
  });

  test("source positions preserve quoted multiline labels, table images and shared reference definitions",()=>{
    const markdown='> ![quoted\n> label](https://cdn.example.com/a.png)\n\n| Image |\n| --- |\n| ![table][img] |\n\n![other][img]\n\n[img]: https://cdn.example.com/b.png "Title"';
    expect(pageImageRefs(markdown,'https://example.com')).toEqual([
      {href:'https://cdn.example.com/a.png',url:'https://cdn.example.com/a.png'},
      {href:'https://cdn.example.com/b.png',url:'https://cdn.example.com/b.png'},
    ]);
    expect(replacePageImageUrls(markdown,[{href:'https://cdn.example.com/a.png',resourceId:'a'},{href:'https://cdn.example.com/b.png',resourceId:'b'}])).toBe(
      '> ![quoted\n> label](/api/v1/resources/a/blob)\n\n| Image |\n| --- |\n| ![table](/api/v1/resources/b/blob "Title") |\n\n![other](/api/v1/resources/b/blob "Title")\n\n[img]: https://cdn.example.com/b.png "Title"',
    );
  });

  test("parser label boundaries preserve brackets inside alt code spans and inline HTML",()=>{
    for(const alt of ['a `[` b','a `]` b','a <span title="]">b</span>']) {
      const markdown=`![${alt}](https://example.com/a.png)`;
      expect(pageImageRefs(markdown,'https://example.com')).toEqual([{href:'https://example.com/a.png',url:'https://example.com/a.png'}]);
      expect(replacePageImageUrls(markdown,[{href:'https://example.com/a.png',resourceId:'image'}])).toBe(`![${alt}](/api/v1/resources/image/blob)`);
    }
  });
  test("image archival preserves decoded titles without losing image nodes or table columns",async()=>{
    const url='https://cdn.example.com/title.png';
    const sources=[
      `![caption](${url} "A&#10;&#10;B")`,
      `![caption](${url} "A &amp;copy; B")`,
      `![caption](${url} "A&#13;B")`,
      `![caption][ref]\n\n[ref]: ${url} "A &amp;quot; &#10;&#10; B"`,
      `| Image | Next |\n| --- | --- |\n| ![caption](${url} "A&#124;B") | untouched |`,
    ];
    const images=doc=>{const out=[];const visit=node=>{if(node.type==='image')out.push(node);(node.content||[]).forEach(visit);};visit(doc);return out;};
    for(const markdown of sources) {
      const before=markdownToDoc(markdown),original=images(before);expect(original).toHaveLength(1);
      const {client,calls}=createClient();
      expect(await embedPageImages(client,{memoId:'memo',markdown,created,images:pageImageRefs(markdown,'https://example.com'),download:async()=>pngFile})).toEqual({embedded:1,total:1});
      const saved=markdownToDoc(calls.saves[0].body.contentMarkdown),archived=images(saved);
      expect(archived).toHaveLength(1);
      expect(archived[0].attrs).toEqual({...original[0].attrs,src:'/api/v1/resources/res_1/blob'});
      const table=saved.content.find(node=>node.type==='table');
      if(table){expect(table.content[1].content).toHaveLength(2);expect(JSON.stringify(table.content[1].content[1])).toContain('untouched');}
    }
  });

  test("counts every external image while transferring only the first 30", async () => {
    const markdown = Array.from({ length: 32 }, (_, index) => `![${index}](https://example.com/${index}.png)`).join("\n\n");
    const images = pageImageRefs(markdown, "https://example.com", Infinity);
    const { client, calls } = createClient();
    const result = await embedPageImages(client, { memoId: "memo", markdown, created, images, download: async () => pngFile });
    expect(result).toEqual({ embedded: 30, total: 32 });
    expect(calls.uploads).toHaveLength(30);
    expect(calls.saves[0].body.contentMarkdown).toContain("![31](https://example.com/31.png)");
  });
  test("finds remote image addresses, resolving relative ones against the page", () => {
    const markdown = [
      "![Hero](https://cdn.example.com/hero.png)",
      "![rel](/img/a.jpg \"Caption\")",
      "![dup](https://cdn.example.com/hero.png)",
      "![data](data:image/png;base64,AAAA)",
      "![local](/api/v1/resources/res_1/blob)",
      "[not an image](https://example.com/page)",
      "![](<https://cdn.example.com/with space.png>)",
    ].join("\n\n");

    expect(pageImageRefs(markdown, "https://example.com/post/1")).toEqual([
      { href: "https://cdn.example.com/hero.png", url: "https://cdn.example.com/hero.png" },
      { href: "/img/a.jpg", url: "https://example.com/img/a.jpg" },
      { href: "https://cdn.example.com/with space.png", url: "https://cdn.example.com/with%20space.png" },
    ]);
  });

  test("ignores image syntax inside code blocks and code spans", () => {
    const markdown = [
      "Inline `![span](https://cdn.example.com/span.png)` example.",
      "    ![indented](https://cdn.example.com/indented.png)",
      "```md\n![example](https://cdn.example.com/a.png)\n```",
      "- item\n\n  ```\n  ![in list](https://cdn.example.com/a.png)\n  ```\n- ![real](https://cdn.example.com/a.png)",
    ].join("\n\n");

    expect(pageImageRefs(markdown, "https://example.com")).toEqual([
      { href: "https://cdn.example.com/a.png", url: "https://cdn.example.com/a.png" },
    ]);
    expect(replacePageImageUrls(markdown, [{ href: "https://cdn.example.com/a.png", resourceId: "res_1" }])).toBe(
      markdown.replace("![real](https://cdn.example.com/a.png)", "![real](/api/v1/resources/res_1/blob)"),
    );
  });

  test("reads destinations with escaped and nested parentheses", () => {
    const markdown = [
      "![A](https://example.com/a_\\(b\\).png)",
      "![B [x]](https://example.com/p(1).png \"Say \\\"hi\\\"\")",
      "> quoted ![C](https://example.com/c.png)",
    ].join("\n\n");

    expect(pageImageRefs(markdown, "https://example.com")).toEqual([
      { href: "https://example.com/a_(b).png", url: "https://example.com/a_(b).png" },
      { href: "https://example.com/p(1).png", url: "https://example.com/p(1).png" },
      { href: "https://example.com/c.png", url: "https://example.com/c.png" },
    ]);
    expect(replacePageImageUrls(markdown, [
      { href: "https://example.com/a_(b).png", resourceId: "res_1" },
      { href: "https://example.com/p(1).png", resourceId: "res_2" },
      { href: "https://example.com/c.png", resourceId: "res_3" },
    ])).toBe([
      "![A](/api/v1/resources/res_1/blob)",
      "![B [x]](/api/v1/resources/res_2/blob \"Say \\\"hi\\\"\")",
      "> quoted ![C](/api/v1/resources/res_3/blob)",
    ].join("\n\n"));
  });

  test("caps how many images one clip copies", () => {
    const markdown = Array.from({ length: MAX_PAGE_IMAGES + 5 }, (_, index) => `![](https://cdn.example.com/${index}.png)`).join("\n");
    expect(pageImageRefs(markdown, "https://example.com")).toHaveLength(MAX_PAGE_IMAGES);
  });

  test("rewrites only uploaded images and keeps alt text and titles", () => {
    const markdown = "![Hero](https://cdn.example.com/hero.png \"Title\")\n\n![Other](https://cdn.example.com/other.png)";
    expect(replacePageImageUrls(markdown, [{ href: "https://cdn.example.com/hero.png", resourceId: "res_9" }])).toBe(
      "![Hero](/api/v1/resources/res_9/blob \"Title\")\n\n![Other](https://cdn.example.com/other.png)",
    );
  });

  test("uploads downloaded images and saves the rewritten note once", async () => {
    const markdown = "# Post\n\n![A](https://cdn.example.com/a.png)\n\n![B](https://cdn.example.com/b.png)";
    const { client, calls } = createClient();

    const result = await embedPageImages(client, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: onlyFrom(["https://cdn.example.com/a.png"]),
    });

    expect(result).toEqual({ embedded: 1, total: 2 });
    expect(calls.uploads).toHaveLength(1);
    expect(calls.saves).toEqual([{
      memoId: "memo_1",
      body: {
        editSessionId: "es_1",
        expectedRevision: 1,
        expectedContentHash: "hash",
        contentMarkdown: "# Post\n\n![A](/api/v1/resources/res_1/blob)\n\n![B](https://cdn.example.com/b.png)",
      },
    }]);
  });

  test("does not overwrite note content edited while its images were copied", async () => {
    const markdown = "![A](https://cdn.example.com/a.png)";
    const { client, calls } = createClient({ session: { revision: 1, contentHash: "edited" } });
    const result = await embedPageImages(client, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: onlyFrom(["https://cdn.example.com/a.png"]),
    });
    expect(result).toEqual({ embedded: 0, total: 1 });
    expect(calls.sessions).toBe(1);
    expect(calls.saves).toHaveLength(0);
  });

  test("still archives images after a metadata-only edit preserves the content hash", async () => {
    const markdown = "![A](https://cdn.example.com/a.png)";
    const { client, calls } = createClient({ session: { revision: 2, contentHash: "hash" } });
    const result = await embedPageImages(client, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: onlyFrom(["https://cdn.example.com/a.png"]),
    });
    expect(result).toEqual({ embedded: 1, total: 1 });
    expect(calls.saves[0].body.expectedRevision).toBe(2);
    expect(calls.saves[0].body.contentMarkdown).toContain("/api/v1/resources/res_1/blob");
  });

  test("leaves the saved note untouched when nothing could be copied", async () => {
    const markdown = "![A](https://cdn.example.com/a.png)";
    const { client, calls } = createClient({ failUploadFor: ["a.png"] });

    const result = await embedPageImages(client, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: onlyFrom(["https://cdn.example.com/a.png"]),
    });

    expect(result).toEqual({ embedded: 0, total: 1 });
    expect(calls.sessions).toBe(0);
    expect(calls.saves).toHaveLength(0);
  });

  test("does not throw when the rewrite conflicts", async () => {
    const markdown = "![A](https://cdn.example.com/a.png)";
    const { client } = createClient({ failSave: true });
    const result = await embedPageImages(client, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: onlyFrom(["https://cdn.example.com/a.png"]),
    });
    expect(result).toEqual({ embedded: 0, total: 1 });
  });

  test("transfers images in parallel with bounded concurrency and the total byte budget", async () => {
    const markdown = Array.from({ length: 8 }, (_, index) => `![](https://cdn.example.com/${index}.png)`).join("\n\n");
    const { client } = createClient();
    let active = 0;
    let peak = 0;
    let uploadedBytes = 0;
    const pause = () => new Promise(resolve => setTimeout(resolve, 5));
    const result = await embedPageImages({
      ...client,
      uploadImage: async (memoId, file, signal) => {
        active += 1;
        peak = Math.max(peak, active);
        await pause();
        const resource = await client.uploadImage(memoId, file, signal);
        uploadedBytes += file.bytes.byteLength;
        active -= 1;
        return resource;
      },
    }, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: async (_image, { maxBytes, signal }) => {
        active += 1;
        peak = Math.max(peak, active);
        await pause();
        active -= 1;
        if (signal.aborted) throw new Error("aborted");
        return { bytes: new Uint8Array(Math.min(1024, maxBytes)).fill(1), mimeType: "image/png" };
      },
    });

    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(PAGE_IMAGE_CONCURRENCY);
    expect(result).toEqual({ embedded: 8, total: 8 });
    expect(uploadedBytes).toBe(8 * 1024);
  });

  test("stops starting work once the total byte budget is reserved", async () => {
    const markdown = Array.from({ length: 5 }, (_, index) => `![](https://cdn.example.com/${index}.png)`).join("\n\n");
    const { client } = createClient();
    const limits = [];
    const size = 15 * 1024 * 1024;
    let uploadedBytes = 0;
    const result = await embedPageImages({
      ...client,
      uploadImage: async (memoId, file, signal) => {
        const resource = await client.uploadImage(memoId, file, signal);
        uploadedBytes += file.bytes.byteLength;
        return resource;
      },
    }, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: async (_image, { maxBytes }) => {
        limits.push(maxBytes);
        const bytes = new Uint8Array(Math.min(size, maxBytes));
        bytes.set(png);
        return { bytes, mimeType: "image/png" };
      },
    });

    expect(Math.max(...limits)).toBeLessThanOrEqual(20 * 1024 * 1024);
    expect(result.embedded).toBe(4);
    expect(uploadedBytes).toBe(4 * size);
    expect(uploadedBytes).toBeLessThanOrEqual(MAX_PAGE_IMAGE_TOTAL_BYTES);
  });

  test("stops waiting on stalled downloads and uploads once the budget is spent", async () => {
    const markdown = "![A](https://cdn.example.com/a.png)\n\n![B](https://cdn.example.com/b.png)\n\n![C](https://cdn.example.com/c.png)";
    const never = new Promise(() => {});
    const signals = [];
    const { client, calls } = createClient({
      upload: (_memoId, file, signal) => {
        signals.push(signal);
        return file.filename === "b.png" ? never : Promise.resolve({ id: "res_a" });
      },
    });

    const startedAt = Date.now();
    const result = await embedPageImages(client, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: async (image, { timeoutMs }) => {
        expect(timeoutMs).toBeLessThanOrEqual(100);
        return image.url.endsWith("c.png") ? never : pngFile;
      },
      transferBudgetMs: 100,
      budgetMs: 200,
    });

    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(signals.at(-1)?.aborted).toBe(true);
    expect(result).toEqual({ embedded: 1, total: 3 });
    expect(calls.saves[0].body.contentMarkdown).toBe(
      "![A](/api/v1/resources/res_a/blob)\n\n![B](https://cdn.example.com/b.png)\n\n![C](https://cdn.example.com/c.png)",
    );
  });

  test("gives up on the rewrite when the server does not answer in time", async () => {
    const markdown = "![A](https://cdn.example.com/a.png)";
    const { client } = createClient();
    const startedAt = Date.now();
    const result = await embedPageImages({ ...client, createEditSession: () => new Promise(() => {}) }, {
      memoId: "memo_1",
      markdown,
      created,
      images: pageImageRefs(markdown, "https://example.com"),
      download: onlyFrom(["https://cdn.example.com/a.png"]),
      transferBudgetMs: 50,
      budgetMs: 100,
    });
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(result).toEqual({ embedded: 0, total: 1 });
  });

  test("stops reading a body as soon as it exceeds the limit", async () => {
    let pulled = 0;
    const stream = new ReadableStream({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024));
        if (pulled > 100) controller.close();
      },
    });
    expect(await readBodyWithLimit(new Response(stream), 4096)).toBeNull();
    expect(pulled).toBeLessThan(10);
    expect(await readBodyWithLimit(new Response(new Uint8Array(10)), 4096)).toHaveLength(10);
    expect(await readBodyWithLimit(
      new Response(new Uint8Array(10), { headers: { "content-length": "9999" } }),
      4096,
    )).toBeNull();
  });

  test("page and selection clips archive their images asynchronously after the note is created", () => {
    const background = [
      "./src/background.ts",
      "./src/background/shared.ts",
      "./src/background/image-archive.ts",
      "./src/background/social-clips.ts",
      "./src/background/page-platform-video.ts",
    ].map((file) => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
    expect(background).toContain("archiveClipImages(settings, created.memo, contentMarkdown, page.url, tabId, null");
    expect(background).toContain("archiveClipImages(settings, created.memo, contentMarkdown, sourceUrl, tabId, frameId");
    expect(background).toContain("archiveClipImages(settings, created.memo, contentMarkdown, target.url, tabId, 0");
    expect(background).toContain("func: readPageImageInPage");
  });
});
