import { expect, test } from "@playwright/test";

test("wide Markdown preview follows the draft and preserves the cursor across toggles", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 960 });
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const title = `Markdown preview ${Date.now()}`;
  const response = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title, contentMarkdown: "Initial text" },
  });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    await page.locator(`[data-memo-id="${memo.id}"]`).locator("button").first().click();
    await expect(page.getByPlaceholder("无标题笔记")).toHaveValue(title);
    const mode = page.getByRole("button", { name: "切换到 Markdown 源码", exact: true });
    if (await mode.count()) await mode.click();

    const source = page.locator(".cm-content");
    const toggle = page.getByRole("button", { name: "实时预览", exact: true });
    const preview = page.getByRole("complementary", { name: "实时预览" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(preview).toHaveCount(0);
    await source.click();
    await page.keyboard.press("ControlOrMeta+a");
    const draft = [
      "| Name |", "| --- |", "| **Bold** |", "",
      "```js", "let x = 1;", "```", "",
      '<div contenteditable="true" autofocus onclick="bad()">Text</div>', "", "end",
    ].join("\n");
    await page.keyboard.insertText(draft);
    await page.keyboard.press("ArrowLeft");
    await toggle.click();
    await expect(source).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(preview.locator("td strong")).toHaveText("Bold");
    await expect(preview.locator("pre code")).toHaveText("let x = 1;");
    await expect(preview.locator("[contenteditable], [autofocus], [onclick]")).toHaveCount(0);
    await page.keyboard.insertText("X");
    await expect(preview).toContainText("enXd");
    await toggle.click();
    await expect(preview).toHaveCount(0);
    await expect(source).toBeFocused();
    await page.keyboard.insertText("Y");
    await expect.poll(async () => (await source.locator(".cm-line").allTextContents()).join("\n"))
      .toBe(draft.replace(/end$/, "enXYd"));

    await page.setViewportSize({ width: 990, height: 960 });
    await expect(toggle).toHaveCount(0);
    await expect(source).toContainText("enXYd");
  } finally {
    await page.request.delete(`/api/v1/memos/${memo.id}`);
    await page.request.delete(`/api/v1/memos/${memo.id}?permanent=1`);
  }
});
