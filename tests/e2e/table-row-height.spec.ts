import { canvasDriver } from "./canvas-driver";
import { expect, test } from "@playwright/test";
import { getTableViews, markdownToDoc, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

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
    const d = canvasDriver(page);
    await d.ready();
    const height = () => d.measure().then(b => b?.height);
    await expect.poll(height).toBe(36);
    for (const [name, px] of [["中等", 64], ["高", 88], ["超高", 136], ["低", 36]] as const) {
      await d.height(name);
      await expect.poll(height).toBe(px);
      await d.cell("owner", "row", "double", true);
      await expect(d.input).toBeFocused();
      await expect(d.input).toHaveValue("Alex");
      await d.input.press("Escape");
      expect(await height()).toBe(px);
    }
    await d.height("自适应");
    await expect.poll(height).toBeGreaterThan(136);
    expect((await d.bounds(0, 1)).height).toBe(36);
    await d.button("Delivery").click();
    await expect.poll(height).toBe(36);
    await d.height("高");
    await expect.poll(async () => getTableViews(await d.read(path)).map(v => v.rowHeight), { timeout: 30000 }).toEqual(["auto", "high"]);
    await page.reload();
    await d.ready();
    await expect.poll(height).toBe(88);
    await d.button("Planning").click();
    await expect.poll(height).toBeGreaterThan(136);
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});

test("the bottom of a tall cell activates its own control and preserves row height", async ({ page }) => {
  test.setTimeout(90_000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [
      { id: "title", type: "text", name: "Title" },
      { id: "note", type: "text", name: "Note" },
      { id: "status", type: "select", name: "Status", options: ["Ready", "Done"] },
      { id: "done", type: "checkbox", name: "Complete" },
      { id: "date", type: "date", name: "Date" },
      { id: "url", type: "url", name: "Website" },
    ],
    records: [{ id: "target", cells: { title: "A\nB\nC\nD\nE\nF", note: "Short", url: "https://example.org" } }],
    views: [{ id: "view", name: "Tasks", match: "all", filters: [], sorts: [], rowHeight: "auto" }],
  };
  const response = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "Cell hit areas", contentMarkdown: serializeTableDocument(table),
    contentJson: markdownToDoc(tableFallbackMarkdown(table)),
  } });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  const path = "/api/v1/memos/" + memo.id;
  try {
    await page.goto("/notes/" + memo.id);
    await page.setViewportSize({ width: 1800, height: 850 });
    const d = canvasDriver(page);
    await d.ready();
    const bottom = (column: number) => d.cell(column, 0, "double", true);
    const height = (await d.bounds()).height;
    expect(height).toBeGreaterThan(136);
    await bottom(1);
    await expect(d.input).toHaveValue("Short");
    await d.input.fill("Canceled");
    await d.input.press("Escape");
    await bottom(0);
    await expect(d.input).toHaveValue("A\nB\nC\nD\nE\nF");
    await d.input.press("Tab");
    await page.keyboard.press("Enter");
    await expect(d.input).toHaveValue("Short");
    await d.input.fill("Line");
    await d.input.press("Shift+Enter");
    await d.input.press("x");
    await expect(d.input).toHaveValue("Line\nx");
    await d.input.press("Enter");
    await bottom(2);
    await page.getByRole("option", { name: "Ready" }).click();
    await d.cell(3, 0, "single");
    await bottom(4);
    await expect(page.getByRole("grid").last().getByRole("gridcell").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await bottom(5);
    await expect(d.input).toHaveValue("https://example.org");
    await d.input.press("Escape");
    await expect.poll(async () => (await d.read(path)).records[0].cells).toMatchObject({
      note: "Line\nx", status: "Ready", done: true, url: "https://example.org",
    });
    await page.reload();
    await d.ready();
    expect((await d.bounds()).height).toBe(height);
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
