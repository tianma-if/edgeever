import { expect, test } from "@playwright/test";

test("defers off-screen rich table layout and edits a distant row", async ({ page }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table = (columns: number) => [
    Array.from({ length: columns }, (_, i) => `Column ${i + 1}`),
    Array(columns).fill("---"),
    ...Array.from({ length: 300 }, (_, i) => [String(i + 1), ...Array(columns - 1).fill("example")]),
  ].map(row => `| ${row.join(" | ")} |`).join("\n");
  const response = await page.request.post("/api/v1/memos", {
    data: {
      notebookId: notebooks[0].id,
      title: "Large Markdown tables",
      contentMarkdown: `# First\n\n${table(2)}\n\n# Second\n\n${table(9)}`,
    },
  });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.locator(`[data-memo-id="${memo.id}"] button`).first().click();
    const editor = page.locator(".edgeever-note-rich-editor[contenteditable=true]");
    await editor.locator("h1").first().scrollIntoViewIfNeeded();
    await expect(editor.locator("td").first()).toHaveCSS("min-width", "0px");
    const distant = editor.locator("table").nth(1);
    await expect(distant.locator("tr")).toHaveCount(301);
    // Check that Chromium actually skips layout, independently of runner speed.
    await expect.poll(() => distant.evaluate(el =>
      el.checkVisibility({ contentVisibilityAuto: true })
    )).toBe(false);
    const cell = distant.locator("tr").last().locator("td").last();
    await cell.click();
    expect(await cell.evaluate(el => parseFloat(getComputedStyle(el).minWidth))).toBeGreaterThan(0);
    await page.keyboard.press("End");
    await page.keyboard.insertText(" updated");
    await expect(cell).toHaveText("example updated");
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(async () => {
      const saved = await page.request.get(`/api/v1/memos/${memo.id}`);
      return (await saved.json()).memo.contentMarkdown.includes("example updated");
    }).toBe(true);
    await page.emulateMedia({ media: "print" });
    await expect.poll(() => editor.locator("table").first().evaluate(el =>
      el.checkVisibility({ contentVisibilityAuto: true })
    )).toBe(true);
  } finally {
    await page.request.delete(`/api/v1/memos/${memo.id}`);
    await page.request.delete(`/api/v1/memos/${memo.id}?permanent=1`);
  }
});
