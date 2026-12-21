import { canvasDriver } from "./canvas-driver";
import { expect, test } from "@playwright/test";
import { getTableViews, markdownToDoc, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

test("column menu preserves header interactions and view settings", async ({ page }) => {
  test.setTimeout(100_000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "title", name: "Task", type: "text" }, { id: "owner", name: "Owner", type: "text" }],
    records: [{ id: "row", cells: { title: "Ship it", owner: "Alex" } }, { id: "second", cells: { title: "A", owner: "Z" } }],
    views: ["Planning", "Delivery"].map(name => ({ id: name, name, match: "all", filters: [], sorts: [], columns: [{ fieldId: "owner", width: 240 }] })),
  };
  const response = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "View columns", contentMarkdown: serializeTableDocument(table), contentJson: markdownToDoc(tableFallbackMarkdown(table)),
  } });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  const path = '/api/v1/memos/' + memo.id;
  try {
    await page.goto('/notes/' + memo.id);
    await page.setViewportSize({ width: 1720, height: 800 });
    const d = canvasDriver(page);
    await d.ready();
    const name = page.getByRole("textbox", { name: "字段名", exact: true });
    const run = async (field: string, action: string) => {
      await d.click((await d.bounds(field)).x + 40, 17, "right");
      await d.button(action).click();
      if (!action.includes("插入列")) await expect(name).toBeHidden();
    };
    await d.header("title");
    await expect(name).toHaveValue("Task");
    await name.press("Escape");
    await run("title", "向左插入列");
    await name.fill("task");
    await d.button("应用").click();
    await expect(page.getByRole("alert")).toBeVisible();
    await name.press("Escape");
    await run("owner", "冻结至此列");
    await run("owner", "取消冻结");
    await run("owner", "恢复默认列宽");
    await run("title", "复制列");
    await expect(d.grid).toHaveAttribute("aria-colcount", "3");
    const copy = (await d.bounds(2)).field;
    await d.cell(copy, "row");
    await expect(d.input).toHaveValue("Ship it");
    await d.input.press("Escape");
    await run("title", "自适应列宽");
    await run("title", "恢复默认列宽");
    await run("title", "升序排列");
    await expect.poll(async () => (await d.measure())?.record).toBe("second");
    await run("title", "降序排列");
    await expect.poll(async () => (await d.measure())?.record).toBe("row");
    await run("title", "取消当前列排序");
    await run("title", "按「Task」筛选");
    await expect(page.getByRole("dialog")).toContainText("Task");
    await page.keyboard.press("Escape");
    await run("title", "隐藏此列");
    await expect.poll(() => d.measure("title")).toBeNull();
    await d.button("表格设置").click();
    await page.getByRole("button", { name: /^字段配置/ }).click();
    await page.getByRole("switch", { name: "显示「Task」" }).click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    for (const side of ["左", "右"]) {
      await run("title", "向" + side + "插入列");
      await name.fill(side);
      await d.button("应用").click();
      await expect(name).toBeHidden();
    }
    const left = (await d.bounds(1)).field;
    expect((await d.bounds(2)).field).toBe("title");
    expect((await d.bounds(4)).field).toBe(copy);
    page.once("dialog", dialog => dialog.accept());
    await run(copy, "删除列");
    await expect.poll(() => d.measure(copy)).toBeNull();
    await run("title", "隐藏此列");
    await run(left, "冻结至此列");
    await expect.poll(async () => getTableViews(await d.read(path)).map(view =>
      view.columns?.filter(column => column.hidden || column.freezeEnd).length)).toEqual([2, 0]);
    await page.reload();
    await d.ready();
    expect(await d.measure("title")).toBeNull();
    expect((await d.bounds(1)).field).toBe(left);
    await d.button("Delivery").click();
    expect((await d.bounds("title")).field).toBe("title");
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
