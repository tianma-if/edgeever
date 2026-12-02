import { expect, test } from "bun:test";
import { createWindow } from "@mixmark-io/domino";
import { isFeishuDocument } from "./src/feishu-document-url";
import { readFeishuDocument } from "./src/feishu-clip";

const url = "https://tenant.feishu.cn/wiki/abc";
const block = (id, type, html) => `<div data-block-id="${id}" data-block-type="${type}">${html}</div>`;

test("recognizes only Feishu and Lark document URLs", () => {
  for (const host of ["a.feishu.cn", "b.larksuite.com"]) {
    for (const path of ["wiki", "docs", "docx"]) expect(isFeishuDocument(`https://${host}/${path}/abc`)).toBe(true);
  }
  for (const address of [url + "/../../base/abc", "https://fakefeishu.cn/wiki/abc", "https://a.larksuite.com/wiki/"]) {
    expect(isFeishuDocument(address)).toBe(false);
  }
});

test("collects overlapping virtual windows in order, keeps late images and restores the inner viewport", async () => {
  const doc = createWindow('<main style="overflow-y:scroll"><div class="page-block-children"></div></main>', url).document;
  const root = doc.querySelector(".page-block-children");
  const scroller = doc.querySelector("main");
  Object.defineProperties(root, { scrollHeight: { value: 200 }, clientHeight: { value: 200 } });
  let position = 35;
  const render = value => {
    position = Math.min(value, 100);
    root.innerHTML = position === 0
      ? block("a", "heading2", "Start") + block("b", "image", '<img>') + block("c", "text", "00:10")
      : block("b", "image", '<img data-origin-src="/photo.png">') + block("c", "text", "00:10") + block("d", "view", block("e", "file", '<video></video><div>Mute 00:10</div>'));
  };
  render(position);
  Object.defineProperties(scroller, {
    scrollHeight: { value: 200 }, clientHeight: { value: 100 },
    scrollTop: { get: () => position, set: render },
  });
  const result = await readFeishuDocument(doc, url, "Media", scroller);
  expect(result).toContain("## Start\n\n![](");
  expect(result).toContain("https://tenant.feishu.cn/photo.png");
  expect(result.match(/00:10/g)).toHaveLength(1);
  expect(result).toContain("[Media](");
  expect(result).not.toContain("Mute");
  expect(position).toBe(35);
  const selected = root.querySelector('[data-block-id="e"] div');
  expect(await readFeishuDocument(doc, url, "Media", selected)).toContain("[Media](");
  expect(position).toBe(35);
});

test("a failed traversal restores the original scroll position", async () => {
  const doc = createWindow('<main style="overflow-y:auto"><div class="page-block-children"></div></main>', url).document;
  const scroller = doc.querySelector("main");
  let position = 25;
  Object.defineProperties(scroller, {
    scrollHeight: { value: 200 }, clientHeight: { value: 100 },
    scrollTop: { get: () => position, set: value => { if (value === 0 || value === 25) position = value; } },
  });
  await expect(readFeishuDocument(doc, url, "Media")).rejects.toThrow();
  expect(position).toBe(25);
});

test("a single image region waits for its rendered source and stays inside that region", async () => {
  const doc = createWindow('<main class="page-block-children">' + block("a", "text", "outside")
    + block("b", "image", '<img alt="photo">') + '</main>', url).document;
  const selected = doc.querySelector('[data-block-type="image"]');
  setTimeout(() => Object.defineProperty(selected.querySelector("img"), "currentSrc", { value: url + "/photo.png" }), 20);
  expect(await readFeishuDocument(doc, url, "Media", selected)).toBe(`![photo](${url}/photo.png)`);
});
