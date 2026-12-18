import { expect, test } from "@playwright/test";
import { getTableViews, markdownToDoc, parseTableDocument, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

test("column menu preserves header interactions and view settings", async ({ page }) => {
  test.setTimeout(100_000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "title", name: "Task", type: "text" }, { id: "owner", name: "Owner", type: "text" }],
    records: [{ id: "row", cells: { title: "Ship it", owner: "Alex" } }, { id: "second", cells: { title: "A", owner: "Z" } }],
    views: ["Planning", "Delivery"].map(name => ({ id: name, name, match: "all", filters: [], sorts: [], columns: [{ fieldId: "owner", width: 1100 }] })),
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
    const header = (name: string) => headers.filter({ has: page.getByText(name, { exact: true }) });
    const run = async (field: string, action: string) => {
      await header(field).click({ button: "right", position: { x: 24, y: 15 } });
      await expect(page.getByRole("menuitem")).toHaveCount(15);
      await page.getByRole("menuitem", { name: action, exact: true }).click();
    };
    const trigger = header("Task").getByRole("button");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await run("Task", "向左插入列");
    const insert = page.getByRole("dialog");
    await insert.getByRole("textbox").first().fill("task");
    await insert.getByRole("button", { name: "应用" }).click();
    await expect(insert.getByRole("alert")).toBeVisible();
    await insert.getByRole("button", { name: "取消" }).click();
    await expect(insert).toHaveCount(0);
    await run("Owner", "冻结至此列");
    const scroller = headers.first().locator("xpath=ancestor::table/..");
    const x = (name: string) => header(name).evaluate(el => el.getBoundingClientRect().x);
    const before = await x("Owner");
    await scroller.evaluate(el => { el.scrollLeft = 100; });
    await expect.poll(() => x("Owner")).toBe(before);
    await run("Owner", "取消冻结");
    await scroller.evaluate(el => { el.scrollLeft = 0; });
    await run("Owner", "恢复默认列宽");
    await run("Task", "复制列");
    await expect(headers.nth(2)).toHaveText("Task 副本");
    await expect(page.locator('tr[data-record-id="row"] td.grid-data-cell').nth(2)).toHaveText("Ship it");
    await run("Task", "左移一列");
    await expect(headers.first()).toHaveText("Task");
    await run("Task", "右移一列");
    await run("Task", "自适应列宽");
    await run("Task", "恢复默认列宽");
    await run("Task", "升序排列");
    await expect(page.locator("tr[data-record-id]").first()).toHaveAttribute("data-record-id", "second");
    await run("Task", "降序排列");
    await expect(page.locator("tr[data-record-id]").first()).toHaveAttribute("data-record-id", "row");
    await run("Task", "取消当前列排序");
    await run("Task", "按「Task」筛选");
    await expect(page.getByRole("dialog")).toContainText("Task");
    await page.keyboard.press("Escape");
    await run("Task", "隐藏此列");
    await expect(header("Task")).toHaveCount(0);
    await page.getByRole("button", { name: "字段配置", exact: true }).click();
    await page.getByRole("switch", { name: "显示「Task」" }).click();
    await page.keyboard.press("Escape");
    for (const side of ["左", "右"]) {
      await run("Task", "向" + side + "插入列");
      await page.getByRole("dialog").getByRole("textbox").first().fill(side);
      await page.getByRole("button", { name: "应用", exact: true }).click();
      await expect(header(side)).toHaveCount(1);
    }
    await expect(headers).toHaveText(["Owner", "左", "Task", "右", "Task 副本"]);
    page.once("dialog", dialog => dialog.accept());
    await run("Task 副本", "删除列");
    await expect(header("Task 副本")).toHaveCount(0);
    await run("Task", "隐藏此列");
    await run("左", "冻结至此列");
    await expect.poll(async () => {
      const result = await (await page.request.get(path)).json();
      return getTableViews(parseTableDocument(result.memo.contentMarkdown)!).map(view =>
        view.columns?.filter(column => column.hidden || column.freezeEnd).length);
    }, { timeout: 55_000 }).toEqual([2, 0]);
    await page.reload();
    await expect(header("左")).toHaveCSS("position", "sticky");
    await expect(header("Task")).toHaveCount(0);
    await page.getByRole("button", { name: "Delivery", exact: true }).click();
    await expect(header("Task")).toHaveCount(1);
    await expect(header("左")).toHaveCSS("position", "relative");
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
