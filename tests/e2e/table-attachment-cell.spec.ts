import { expect, test } from "@playwright/test";

test("only the fixed count opens all attachments after scrolling", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "选择笔记类型" }).click();
  const previous = page.url();
  await page.getByRole("menuitem", { name: "多维表格", exact: true }).click();
  await page.waitForURL(url => url.href !== previous && url.pathname.startsWith("/notes/memo_"));
  const path = "/api/v1/memos/" + new URL(page.url()).pathname.split("/").pop();
  try {
    const cell = page.locator("tr[data-record-id] .grid-attachments").first();
    const list = cell.locator(".attachment-list");
    const count = cell.getByRole("button", { name: "查看全部 5 个附件" });
    await cell.locator("input[type=file]").setInputFiles(Array.from({ length: 5 }, (_, i) => ({
      name: i + ".txt", mimeType: "text/plain", buffer: Buffer.from(String(i)),
    })));
    await expect(count).toHaveText("+4");
    const row = list.locator(".attachment-row").first();
    await row.hover();
    const link = await row.locator("a").boundingBox();
    const actions = await row.locator(".attachment-actions").boundingBox();
    if (!link || !actions) throw new Error("Attachment link or actions are missing");
    const right = link.x + link.width;
    expect(actions.x - right).toBeGreaterThan(0);
    await page.mouse.click((right + actions.x) / 2, link.y + link.height / 2);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await count.scrollIntoViewIfNeeded();
    const before = await count.boundingBox();
    await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
    expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await count.boundingBox()).toEqual(before);
    await count.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("4.txt", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
