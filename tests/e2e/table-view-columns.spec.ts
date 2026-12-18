import { expect, test } from "@playwright/test";
import { getTableViews, markdownToDoc, parseTableDocument, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

test("drag, resize and reorder properties independently in two table views", async ({ page }) => {
  test.setTimeout(100_000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "title", name: "Task", type: "text" }, { id: "owner", name: "Owner", type: "text" }],
    records: [{ id: "row", cells: { title: "Ship it", owner: "Alex" } }],
    views: ["Planning", "Delivery"].map(name => ({ id: name, name, match: "all", filters: [], sorts: [] })),
  };
  const response = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "View columns", contentMarkdown: serializeTableDocument(table), contentJson: markdownToDoc(tableFallbackMarkdown(table)),
  } });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  const path = '/api/v1/memos/' + memo.id;
  try {
    await page.goto('/notes/' + memo.id);
    const headers = page.locator(".edgeever-workspace-editor thead th[data-field-id]");
    const task = headers.filter({ hasText: "Task" });
    const owner = headers.filter({ hasText: "Owner" });
    await owner.getByRole("button").dragTo(task, { targetPosition: { x: 12, y: 12 } });
    await expect(headers.first()).toHaveText("Owner");
    await expect(page.locator('tr[data-record-id="row"] td.grid-data-cell').first()).toHaveText("Alex");
    const edge = owner.getByRole("separator");
    const box = (await edge.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const lineOpacity = () => edge.evaluate(el => getComputedStyle(el, "::after").opacity);
    await owner.getByRole("button").hover();
    await expect.poll(lineOpacity).toBe("0");
    await owner.getByRole("button").focus();
    await page.keyboard.press("Tab");
    await expect(edge).toBeFocused();
    await expect.poll(lineOpacity).toBe("1");
    await page.keyboard.press("Tab");
    expect(box.width).toBe(16);
    for (const offset of [-7, 7]) {
      const start = x + offset;
      await page.mouse.move(start, y);
      await expect.poll(lineOpacity).toBe("1");
      await page.mouse.down();
      await page.mouse.move(start + 4, y);
      await expect(edge).toHaveAttribute("aria-valuenow", "164");
      await page.mouse.move(start, y);
      await page.mouse.up();
    }
    await page.mouse.move(x, y);
    await expect.poll(lineOpacity).toBe("1");
    await page.mouse.down();
    await page.mouse.move(x + 80, y, { steps: 8 });
    await page.mouse.move(x + 80, y + 60);
    await expect.poll(lineOpacity).toBe("1");
    await page.mouse.up();
    await expect.poll(lineOpacity).toBe("0");
    await expect(edge).toHaveAttribute("aria-valuenow", "240");
    await page.getByRole("button", { name: "Delivery", exact: true }).click();
    await expect(headers.first()).toHaveText("Task");
    await expect(edge).toHaveAttribute("aria-valuenow", "160");
    await page.getByRole("button", { name: "字段配置", exact: true }).click();
    await page.getByRole("button", { name: "上移「Owner」" }).click();
    await page.keyboard.press("Escape");
    await expect(headers.first()).toHaveText("Owner");
    await expect.poll(async () => {
      const result = await (await page.request.get(path)).json();
      return getTableViews(parseTableDocument(result.memo.contentMarkdown)!).map(view => view.columns);
    }, { timeout: 55_000 }).toEqual([
      [{ fieldId: "owner", width: 240 }, { fieldId: "title" }],
      [{ fieldId: "owner" }, { fieldId: "title" }],
    ]);
    await page.reload();
    await expect(headers.first()).toHaveText("Owner");
    await expect(edge).toHaveAttribute("aria-valuenow", "160");
    await page.getByRole("button", { name: "Planning", exact: true }).click();
    await expect(edge).toHaveAttribute("aria-valuenow", "240");
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
