import { canvasDriver } from "./canvas-driver";
import { expect, test } from "@playwright/test";
import { getTableViews, markdownToDoc, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

test("filter single-select rows by multiple options and reopen saved choices", async ({ page }) => {
  test.setTimeout(95000);
  page.setDefaultTimeout(12000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const options = ["Ready", "Done", "Other"];
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "status", name: "Status", type: "select", options }],
    records: options.map((status, i) => ({ id: "row" + i, cells: { status } })),
    views: [{ id: "default", name: "", match: "all", filters: [], sorts: [] }],
  };
  const response = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "Select conditions", contentMarkdown: serializeTableDocument(table), contentJson: markdownToDoc(tableFallbackMarkdown(table)),
  } });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  const path = "/api/v1/memos/" + memo.id;
  try {
    await page.goto("/notes/" + memo.id);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const driver = canvasDriver(page);
    await driver.ready();
    await button("筛选").click();
    await button("添加筛选").click();
    await expect(button("应用")).toBeDisabled();
    await button("筛选值").click();
    for (const name of options.slice(0, 2)) await page.getByRole("checkbox", { name }).click();
    await page.keyboard.press("Escape");
    await button("应用").click();
    await expect(driver.grid).toHaveAttribute("aria-rowcount", "2");
    expect((await driver.bounds(0, 1)).record).toBe("row1");
    await expect.poll(async () => {
      return getTableViews(await driver.read(path))[0]?.filters;
    }, { timeout: 55000 }).toEqual([{ fieldId: "status", operator: "in", values: options.slice(0, 2) }]);
    await page.reload();
    await expect(driver.grid).toHaveAttribute("aria-rowcount", "2");
    expect((await driver.bounds(0, 1)).record).toBe("row1");
    await page.getByRole("button", { name: /^筛选/ }).click();
    await button("筛选值").focus();
    await expect(page.getByRole("tooltip")).toHaveText("Ready, Done");
    await button("筛选值").click();
    for (const name of options.slice(0, 2)) await expect(page.getByRole("checkbox", { name })).toBeChecked();
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
