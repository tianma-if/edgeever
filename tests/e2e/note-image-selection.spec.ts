import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

const dragExcerpt = async (page: Page, body: Locator, start: string) => {
  const [first, last] = await body.evaluate((root, start) => {
    const point = (text: string, end: boolean) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const index = node.textContent?.indexOf(text) ?? -1;
        if (index < 0) continue;
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + text.length);
        const rect = range.getBoundingClientRect();
        return { x: end ? rect.right - 1 : rect.left + 1, y: rect.top + rect.height / 2 };
      }
      throw new Error(`Missing excerpt marker ${text}`);
    };
    return [point(start, false), point("Omega", true)] as const;
  }, start);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(last.x, last.y, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toMatch(/Alpha[\s\S]*Omega$/);
};

test("exports only the current selection across note views and restores the whole note on demand", async ({ page }) => {
  test.setTimeout(90_000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const excerpt = "**Alpha**\n\n> Quote\n\n- One\n- Two\n\n```js\nconst n = 7;\n```\n\nOmega";
  const ids: string[] = [];
  const dialog = page.getByRole("dialog", { name: "分享为图片" });
  const selection = dialog.getByRole("button", { name: "仅选中内容" });
  const whole = dialog.getByRole("button", { name: "整篇笔记" });
  const open = async () => {
    await page.getByRole("button", { name: "笔记更多操作" }).click();
    await page.getByRole("menuitem", { name: "分享为图片" }).click();
    await expect(dialog).toBeVisible();
  };
  const close = async () => {
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(dialog).toBeHidden();
  };
  const download = async (filename: string) => {
    const preview = dialog.getByRole("img", { name: "笔记分享图片预览" });
    await expect(preview).toBeVisible({ timeout: 25_000 });
    const hash = await preview.evaluate(async (image: HTMLImageElement) => {
      const bytes = await (await fetch(image.src)).arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    });
    const pending = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "下载图片" }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(filename);
    expect(createHash("sha256").update(await readFile(await file.path())).digest("hex")).toBe(hash);
    return hash;
  };

  try {
    for (const [title, contentMarkdown] of [["Reference", excerpt], ["Private", `left ${excerpt} right`]]) {
      const response = await page.request.post("/api/v1/memos", {
        data: { title, contentMarkdown, notebookId: notebooks[0].id },
      });
      expect(response.status()).toBe(201);
      ids.push((await response.json()).memo.id);
    }
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    const rich = page.locator(".ProseMirror");
    await page.locator(`[data-memo-id="${ids[1]}"] button`).first().click();
    await expect(rich).toContainText("right");
    await dragExcerpt(page, rich, "Alpha");
    await open();
    await expect(selection).toHaveAttribute("aria-pressed", "true");
    await dialog.getByRole("combobox", { name: "字体风格" }).click();
    await page.getByRole("option", { name: "现代无衬线" }).click();
    await dialog.getByRole("checkbox", { name: "更新时间" }).click();
    const selected = await download("仅选中内容.png");
    await whole.click();
    await expect(whole).toHaveAttribute("aria-pressed", "true");
    const full = await download("Private.png");
    expect(full).not.toBe(selected);
    await selection.click();
    expect(await download("仅选中内容.png")).toBe(selected);
    await close();

    await rich.locator("strong").click();
    await open();
    await expect(selection).toHaveCount(0);
    expect(await download("Private.png")).toBe(full);
    await close();

    await page.getByRole("button", { name: /开启阅读保护/ }).click();
    await expect(rich).toHaveAttribute("contenteditable", "false");
    await dragExcerpt(page, rich, "Alpha");
    await open();
    expect(await download("仅选中内容.png")).toBe(selected);
    await close();
    await page.getByRole("button", { name: /关闭阅读保护/ }).click();
    await page.getByRole("button", { name: "切换到 Markdown 源码" }).click();
    const source = page.locator(".cm-content");
    await expect(source).toContainText("**Alpha**");
    await dragExcerpt(page, source, "**");
    await open();
    expect(await download("仅选中内容.png")).toBe(selected);
    await close();

    await page.locator(`[data-memo-id="${ids[0]}"] button`).first().click();
    await expect(page.getByPlaceholder("无标题笔记")).toHaveValue("Reference");
    await open();
    await expect(selection).toHaveCount(0);
    expect(await download("Reference.png")).toBe(selected);
    await close();
  } finally {
    for (const id of ids) {
      await page.request.delete(`/api/v1/memos/${id}`);
      await page.request.delete(`/api/v1/memos/${id}?permanent=1`);
    }
  }
});
