import { canvasDriver } from "./canvas-driver";
import { expect, test } from "@playwright/test";
import { getTableViews, markdownToDoc, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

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
    const d = canvasDriver(page);
    await d.ready();
    const owner = await d.bounds("owner");
    const task = await d.bounds("title");
    await d.drag(owner.x + 60, 17, task.x + 12, 17);
    await expect.poll(async () => (await d.measure())?.field).toBe("owner");
    await d.cell(0, 0);
    await expect(d.input).toHaveValue("Alex");
    await d.input.press("Escape");
    const edge = task.x + owner.width;
    await d.drag(edge, 17, edge + 80, 17);
    await expect.poll(async () => (await d.measure())?.width).toBe(owner.width + 80);
    await d.button("Delivery").click();
    await expect.poll(async () => (await d.measure())?.field).toBe("title");
    expect((await d.bounds("owner")).width).toBe(owner.width);
    await d.button("表格设置").click();
    await d.button("字段配置").click();
    await d.button("上移「Owner」").click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await d.measure())?.field).toBe("owner");
    await expect.poll(async () => getTableViews(await d.read(path)).map(view => view.columns), { timeout: 30000 }).toEqual([
      [{ fieldId: "owner", width: owner.width + 80 }, { fieldId: "title" }],
      [{ fieldId: "owner" }, { fieldId: "title" }],
    ]);
    await page.reload();
    await d.ready();
    expect((await d.bounds()).field).toBe("owner");
    expect((await d.bounds()).width).toBe(owner.width);
    await d.button("Planning").click();
    await expect.poll(async () => (await d.measure())?.width).toBe(owner.width + 80);
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
