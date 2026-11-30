import { expect, test, type Page } from "@playwright/test";

const openNote = async (page: Page, title: string, memoId: string) => {
  await page.goto("/");
  const item = page.locator(`[data-memo-id="${memoId}"]`).locator("button").first();
  await expect(async () => {
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    await item.click({ timeout: 3_000 });
    await expect(page.getByRole("textbox", { name: "无标题笔记" })).toHaveValue(title, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
};

const buildLongOutlineMarkdown = () => [
  "# Overview",
  "",
  "Introductory paragraph explaining the workspace outline behavior.",
  "",
  "## Architecture",
  "",
  ...Array.from({ length: 8 }, (_, index) => `Architecture detail paragraph ${index + 1}.\n`),
  "### State Machine",
  "",
  ...Array.from({ length: 8 }, (_, index) => `State machine paragraph ${index + 1}.\n`),
  "## Interaction Flow",
  "",
  ...Array.from({ length: 8 }, (_, index) => `Interaction flow paragraph ${index + 1}.\n`),
  "### Hover Preview",
  "",
  ...Array.from({ length: 8 }, (_, index) => `Hover preview paragraph ${index + 1}.\n`),
  "# Summary",
  "",
  "Final summary paragraph at the end of the note.",
].join("\n");

test.describe("editor outline mini-rail and hover preview", () => {
  test("opens a non-shifting hover popover from the collapsed mini-rail and supports jumping, auto-close, and pinning", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem("edgeever.editorOutlineCollapsed", "true");
    });

    const notebooks = await (await page.request.get("/api/v1/notebooks")).json() as {
      notebooks: Array<{ id: string }>;
    };
    const title = `Outline hover preview ${Date.now()}`;
    const response = await page.request.post("/api/v1/memos", {
      data: {
        notebookId: notebooks.notebooks[0]?.id,
        title,
        contentMarkdown: buildLongOutlineMarkdown(),
      },
    });
    expect(response.status()).toBe(201);
    const { memo } = await response.json() as { memo: { id: string } };
    const screenshotDir = process.env.CAPTURE_OUTLINE_SCREENSHOTS;

    try {
      await openNote(page, title, memo.id);

      const editor = page.locator(".ProseMirror[contenteditable='true']");
      await expect(editor).toContainText("Final summary paragraph");

      const collapsedAside = page.locator('[data-editor-outline="collapsed"]');
      const rail = page.locator("[data-editor-outline-rail]");
      const popover = page.locator("[data-editor-outline-popover]");

      await expect(collapsedAside).toBeVisible();
      await expect(rail).toBeVisible();
      await expect(popover).toHaveCount(0);
      await expect(rail.locator("span")).toHaveCount(6);
      await expect(rail.locator('span[data-active="true"]')).toHaveCount(1);

      const widthBeforeHover = (await editor.boundingBox())?.width ?? 0;
      expect(widthBeforeHover).toBeGreaterThan(0);

      if (screenshotDir) {
        await page.screenshot({ path: `${screenshotDir}/light-rail.png` });
      }

      // Hover near the right edge of the mini-rail trigger zone: popover opens without shifting editor width.
      const railBox = await rail.boundingBox();
      expect(railBox).not.toBeNull();
      expect(railBox!.width).toBeGreaterThanOrEqual(48);
      expect(railBox!.height).toBeGreaterThanOrEqual(160);
      await page.mouse.move(railBox!.x + railBox!.width - 4, railBox!.y + railBox!.height / 2);
      await expect(popover).toBeVisible();

      const widthDuringHover = (await editor.boundingBox())?.width ?? 0;
      expect(Math.abs(widthDuringHover - widthBeforeHover)).toBeLessThanOrEqual(1);

      if (screenshotDir) {
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${screenshotDir}/light-popover.png` });
      }

      // Click a heading inside the hover popover: jumps to heading and stays open while hovered.
      const summaryButton = popover.getByRole("button", { name: "Summary" });
      await summaryButton.click();
      await expect(summaryButton).toHaveAttribute("aria-current", "location");
      await expect(popover).toBeVisible();

      // Move mouse away onto the editor body: popover closes automatically and mini-rail updates active bar.
      const editorBox = await editor.boundingBox();
      expect(editorBox).not.toBeNull();
      await page.mouse.move(editorBox!.x + 120, editorBox!.y + 120);
      await expect(popover).toHaveCount(0);
      await expect(rail.locator("span").last()).toHaveAttribute("data-active", "true");

      // Hover again and dismiss with Escape.
      await page.mouse.move(railBox!.x + railBox!.width / 2, railBox!.y + railBox!.height / 2);
      await expect(popover).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(popover).toHaveCount(0);

      // Hover again and pin from the popover header, then collapse without bouncing preview back open.
      await page.mouse.move(editorBox!.x + 120, editorBox!.y + 120);
      await page.mouse.move(railBox!.x + railBox!.width / 2, railBox!.y + railBox!.height / 2);
      await expect(popover).toBeVisible();
      await popover.locator("button").first().click();

      const expandedAside = page.locator('[data-editor-outline="expanded"]');
      await expect(expandedAside).toBeVisible();
      await expect(popover).toHaveCount(0);

      await expandedAside.locator("button").first().click();
      await expect(collapsedAside).toBeVisible();
      await page.waitForTimeout(250);
      await expect(popover).toHaveCount(0);

      if (screenshotDir) {
        await page.evaluate(() => {
          localStorage.setItem("edgeever.theme", "dark");
          document.documentElement.classList.add("dark");
        });
        await page.waitForTimeout(150);
        await page.screenshot({ path: `${screenshotDir}/dark-rail.png` });
        await page.waitForTimeout(350);
        const darkRailBox = await rail.boundingBox();
        await page.mouse.move(darkRailBox!.x + darkRailBox!.width / 2, darkRailBox!.y + darkRailBox!.height / 2);
        await expect(popover).toBeVisible();
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${screenshotDir}/dark-popover.png` });
      }
    } finally {
      await page.request.delete(`/api/v1/memos/${memo.id}`);
    }
  });
});
