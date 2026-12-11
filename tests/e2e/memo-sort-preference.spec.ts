import { expect, test, type Page } from "@playwright/test";
import { serveBuiltWeb } from "./fixtures/built-web";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveBuiltWeb(page));

const storageKey = "edgeever.memoSort";
const modes = [
  ["updated-desc", "最近更新"],
  ["created-desc", "创建时间"],
  ["title-asc", "标题 A-Z"],
  ["title-desc", "标题 Z-A"],
] as const;

const openSort = async (page: Page) => {
  await page.getByRole("button", { name: "列表更多操作", exact: true }).click();
  return page.getByRole("menuitem", { name: /^排序：/ });
};

const chooseSort = async (page: Page, label: string) => {
  await (await openSort(page)).hover();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
};

for (const [mode, label] of modes) {
  test(`remembers ${mode} when the workspace reopens`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await chooseSort(page, label);
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), storageKey)).toBe(mode);

    const requestedSorts: Array<string | null> = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/api/v1/memos" && request.method() === "GET") {
        requestedSorts.push(url.searchParams.get("sort"));
      }
    });
    await page.reload();
    await expect(await openSort(page)).toHaveText(`排序：${label}`);
    // A populated local mirror can satisfy the list without an HTTP query.
    expect(requestedSorts.every(value => value === mode)).toBe(true);
  });
}

for (const stored of [null, "unknown-sort"]) {
  test(`keeps the default when the stored sort is ${stored === null ? "absent" : "invalid"}`, async ({ page }) => {
    await page.addInitScript(({ key, value }) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      localStorage.setItem("edgeever.notebookSort", "custom");
    }, { key: storageKey, value: stored });
    await page.goto("/");
    await expect(await openSort(page)).toHaveText("排序：最近更新");
    expect(await page.evaluate(key => localStorage.getItem(key), storageKey)).toBe(stored);
    expect(await page.evaluate(() => localStorage.getItem("edgeever.notebookSort"))).toBe("custom");
  });
}

test("keeps in-session sorting usable when preference storage is blocked", async ({ page }) => {
  await page.addInitScript(key => {
    const get = Storage.prototype.getItem;
    const set = Storage.prototype.setItem;
    Storage.prototype.getItem = function(name) {
      if (name === key || name.startsWith(key + ".")) throw new DOMException("Blocked", "SecurityError");
      return get.call(this, name);
    };
    Storage.prototype.setItem = function(name, value) {
      if (name === key || name.startsWith(key + ".")) throw new DOMException("Blocked", "SecurityError");
      set.call(this, name, value);
    };
  }, storageKey);
  await page.goto("/");
  await chooseSort(page, "标题 A-Z");
  await expect(await openSort(page)).toHaveText("排序：标题 A-Z");
  await page.reload();
  await expect(await openSort(page)).toHaveText("排序：最近更新");
});

test("switches between independently ordered notebooks and inherits the global default", async ({ page, request }) => {
  const books: Array<{ id: string }> = [];
  try {
    for (const [name, titles] of [
      ["课程提纲", ["10. 总结", "2. 设计", "1.10 练习", "1.2 概念", "1. 导读"]],
      ["阅读计划", ["（一）准备", "（十）回顾", "（二）阅读"]],
    ] as const) {
      const response = await request.post("/api/v1/notebooks", { data: { name } });
      expect(response.ok()).toBeTruthy();
      const { notebook } = await response.json();
      books.push(notebook);
      for (const title of titles) {
        expect((await request.post("/api/v1/memos", { data: { notebookId: notebook.id, title, contentMarkdown: title } })).ok()).toBeTruthy();
      }
    }
    const openBook = async (index: number) => {
      await page.locator(`[data-notebook-id="${books[index].id}"] [data-notebook-tree-button]`).click();
    };
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await chooseSort(page, "创建时间");
    await openBook(0);
    await expect(await openSort(page)).toHaveText("排序：创建时间");
    await page.keyboard.press("Escape");
    await chooseSort(page, "标题 A-Z");
    await openBook(1);
    await chooseSort(page, "标题 Z-A");
    await page.reload();
    for (const [index, label, expected] of [
      [0, "标题 A-Z", ["1. 导读", "1.2 概念", "1.10 练习", "2. 设计", "10. 总结"]],
      [1, "标题 Z-A", ["（十）回顾", "（二）阅读", "（一）准备"]],
    ] as const) {
      await openBook(index);
      const cards = page.locator("[data-memo-id]");
      await expect(cards).toHaveCount(expected.length);
      for (const [i,title] of expected.entries()) await expect(cards.nth(i)).toContainText(title);
      await expect(await openSort(page)).toHaveText(`排序：${label}`);
      await page.keyboard.press("Escape");
    }
  } finally {
    for (const book of books) expect((await request.post(`/api/v1/notebooks/${book.id}/trash`)).ok()).toBeTruthy();
  }
});
