import { expect, test } from "@playwright/test";

test("dragging a list grip keeps nested content together and undoes in one step", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 960 });
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const title = `Drag test ${Date.now()}`;
  const response = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title, contentMarkdown: "- Alpha\n  - Nested\n- Beta" },
  });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    await page.locator(`[data-memo-id="${memo.id}"]`).locator("button").first().click();
    const items = page.locator(".ProseMirror[contenteditable=true] > ul > li");
    await expect(items).toHaveCount(2);
    await items.first().locator("p").first().hover();
    const grip = page.locator("[data-editor-block-handle]");
    await expect(grip).toBeVisible();
    const box = await items.last().boundingBox();
    await grip.dragTo(items.last(), { targetPosition: { x: 24, y: box!.height - 3 } });
    await expect(items.first()).toHaveText("Beta");
    await expect(items.last().locator("li")).toHaveText("Nested");
    await items.first().click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(items.first().locator("li")).toHaveText("Nested");
    await expect(items.last()).toHaveText("Beta");
  } finally {
    await page.request.delete(`/api/v1/memos/${memo.id}`);
    await page.request.delete(`/api/v1/memos/${memo.id}?permanent=1`);
  }
});
