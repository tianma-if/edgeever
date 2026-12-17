import { expect, test } from "@playwright/test";
import { getTableViews, markdownToDoc, parseTableDocument, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

test("switch row heights independently and wrap multiline text", async ({ page }) => {
  test.setTimeout(100_000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "title", name: "Task", type: "text" }, { id: "owner", name: "Owner", type: "text" }],
    records: [{ id: "row", cells: { title: "One\nTwo\nThree\nFour\nFive\nSix", owner: "Alex" } }, { id: "short", cells: { title: "Short" } }],
    views: ["Planning", "Delivery"].map(name => ({ id: name, name, match: "all", filters: [], sorts: [] })),
  };
  const response = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "Row heights", contentMarkdown: serializeTableDocument(table), contentJson: markdownToDoc(tableFallbackMarkdown(table)),
  } });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  const path = '/api/v1/memos/' + memo.id;
  try {
    await page.goto('/notes/' + memo.id);
    const row = page.locator('tr[data-record-id="row"]');
    const height = () => row.evaluate(el => el.getBoundingClientRect().height);
    const choose = async (name: string) => {
      await page.getByRole("button", { name: "行高", exact: true }).click();
      await page.getByRole("menuitemradio", { name, exact: true }).click();
    };
    await expect.poll(height).toBe(40);
    for (const [name, px] of [["中等", 64], ["高", 88], ["超高", 136], ["低", 40]] as const) {
      await choose(name);
      await expect.poll(height).toBe(px);
    }
    await choose("自适应");
    await expect.poll(height).toBeGreaterThan(136);
    await expect(page.locator('tr[data-record-id="short"]')).toHaveCSS("height", "40px");
    await page.getByRole("button", { name: "Delivery", exact: true }).click();
    await expect.poll(height).toBe(40);
    await choose("高");
    await expect.poll(async () => {
      const result = await (await page.request.get(path)).json();
      return getTableViews(parseTableDocument(result.memo.contentMarkdown)!).map(view => view.rowHeight);
    }, { timeout: 55_000 }).toEqual(["auto", "high"]);
    await page.reload();
    await expect.poll(height).toBe(88);
    await page.getByRole("button", { name: "Planning", exact: true }).click();
    await expect.poll(height).toBeGreaterThan(136);
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
