import { canvasDriver } from "./canvas-driver";
import { expect, test } from "@playwright/test";
import { markdownToDoc, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

test("table search filters the current view without saving, handles IME and clears on view change", async ({ page }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "task", name: "Task", type: "text" }, { id: "owner", name: "Owner", type: "text" }],
    records: Array.from({ length: 102 }, (_, i) => ({ id: "row" + i, cells: {
      task: i >= 100 ? "测试 A+B" : "Work " + i, owner: i === 101 ? "excluded" : i === 100 ? "张冠军" : "Bob",
    } })),
    views: [{ id: "current", name: "Current", match: "all", filters: [{ fieldId: "owner", operator: "neq", value: "excluded" }],
      sorts: [{ fieldId: "task", direction: "asc" }], columns: [{ fieldId: "owner", hidden: true }] },
      { id: "all", name: "Everything", match: "all", filters: [], sorts: [] }],
  };
  const response = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "Table search", contentMarkdown: serializeTableDocument(table),
    contentJson: markdownToDoc(tableFallbackMarkdown(table)),
  } });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  const path = "/api/v1/memos/" + memo.id;
  try {
    await page.goto("/notes/" + memo.id);
    const button = page.getByRole("button", { name: "搜索记录" });
    const search = page.getByPlaceholder("搜索记录…");
    const driver = canvasDriver(page);
    await driver.ready();
    const count = (n: number) => expect(driver.grid).toHaveAttribute("aria-rowcount", String(n));
    const match = async () => {
      await count(1);
      await expect.poll(async () => (await driver.measure())?.record).toBe("row100");
    };
    await expect(button).toBeVisible();
    await page.keyboard.press("Control+f");
    await expect(search).toBeFocused();
    await search.fill("a+b");
    await count(1);
    await match();
    await expect(page.getByText("1 / 102 条记录")).toBeVisible();
    await search.fill("zgj");
    await count(1);
    await match();
    await search.fill("zgj 测试");
    await match();
    await search.fill("ceshi zhanggj");
    await match();
    await search.fill("zgj Work");
    await count(0);
    await search.fill("cs");
    await match();
    await search.dispatchEvent("compositionstart");
    await search.fill("uncommitted");
    await count(1);
    await search.fill("张冠军");
    await search.dispatchEvent("compositionend");
    await match();
    await search.fill("excluded");
    await expect(page.getByText("没有符合筛选的记录")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(search).toHaveCount(0);
    await count(101);
    await button.click();
    await search.fill("测试");
    await page.getByRole("button", { name: "Everything", exact: true }).click();
    await expect(search).toHaveCount(0);
    await button.click();
    await search.fill("测试");
    await count(2);
    await page.getByRole("button", { name: "清空搜索", exact: true }).click();
    await expect(search).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(search).toHaveCount(0);
    expect((await (await page.request.get(path)).json()).memo.revision).toBe(memo.revision);
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
