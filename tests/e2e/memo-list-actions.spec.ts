import { expect, test } from "@playwright/test";

test("copies note IDs without navigating and keeps bulk copy available on narrow screens", async ({ page }) => {
  await page.addInitScript(() => {
    let text = "";
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async (value: string) => { text = value; },
      readText: async () => text,
    } });
  });
  const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await page.goto("/");
  await expect(page.locator('[data-memo-id="memo_demo_overview"]')).toBeVisible();
  const cards = page.locator("article[data-memo-id]");
  const first = cards.nth(0);
  const second = cards.nth(1);
  const firstId = await first.getAttribute("data-memo-id");
  const secondId = await second.getAttribute("data-memo-id");
  await first.locator("button").first().click();
  await second.locator("button").first().click({ button: "right" });
  await expect(second).toHaveAttribute("data-id-copy-target", "true");
  await page.getByRole("menuitem", { name: "复制笔记 ID", exact: true }).click();
  await expect.poll(readClipboard).toBe(secondId);
  await expect(first).toHaveClass(/edgeever-workspace-selection/);
  await expect(second).toHaveAttribute("data-id-copy-target", "true");

  await second.locator("button").first().click({ modifiers: ["ControlOrMeta"] });
  await first.locator('button[aria-pressed="false"]').click();
  const copy = { name: "复制 ID", exact: true };
  await page.locator("[data-memo-selection-action-bar]").getByRole("button", copy).click();
  const batch = await readClipboard();
  const rows = batch.split("\n").map((line) => line.split("\t"));
  expect(rows).toEqual([[expect.stringMatching(/\S/), firstId], [expect.stringMatching(/\S/), secondId]]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.getByRole("navigation", { name: "批量操作" }).getByRole("button", copy).click();
  await expect.poll(readClipboard).toBe(batch);
});

for (const height of [900, 720, 420]) {
  test(`keeps all memo actions reachable in a ${height}px viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height });
    await page.goto("/");
    const card = page.locator('[data-memo-id="memo_demo_overview"]');
    await card.locator("button").first().click({ button: "right" });

    const menu = page.locator("[data-memo-actions-menu]");
    await expect(menu).toBeVisible();
    await expect.poll(async () => {
      const box = await menu.boundingBox();
      return Boolean(box && box.y >= 12 && box.y + box.height <= height - 12 && box.x >= 12 && box.x + box.width <= 1280 - 12);
    }).toBe(true);

    const sizes = await menu.evaluate(node => ({ client: node.clientHeight, scroll: node.scrollHeight }));
    if (height === 420) expect(sizes.scroll).toBeGreaterThan(sizes.client);
    else expect(sizes.scroll).toBeLessThanOrEqual(sizes.client + 1);

    // End must reveal the last action without invoking a destructive action.
    await page.keyboard.press("End");
    await expect(menu.getByRole("menuitem").last()).toBeFocused();
    await expect.poll(() => menu.getByRole("menuitem").last().evaluate(node => {
      const item = node.getBoundingClientRect();
      const parent = node.closest("[data-memo-actions-menu]")!.getBoundingClientRect();
      return item.top >= parent.top && item.bottom <= parent.bottom;
    })).toBe(true);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  });
}

test("anchors a memo's more-actions menu to its visible trigger", async ({ page }) => {
  await page.goto("/");

  const memoCard = page.locator('[data-memo-id="memo_demo_overview"]');
  const trigger = memoCard.locator("[data-memo-actions-trigger]");
  await memoCard.hover();
  await trigger.click();

  const menu = page.locator("[data-memo-actions-menu]");
  await expect(menu).toBeVisible();

  const triggerBox = await trigger.boundingBox();
  const menuBox = await menu.boundingBox();
  expect(triggerBox).not.toBeNull();
  expect(menuBox).not.toBeNull();

  expect(Math.abs(menuBox!.x - (triggerBox!.x + triggerBox!.width))).toBeLessThan(24);
  expect(Math.abs(menuBox!.y - (triggerBox!.y + triggerBox!.height))).toBeLessThan(24);
});
