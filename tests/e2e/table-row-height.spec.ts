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
      const trigger = page.getByRole("button", { name: "行高", exact: true });
      await trigger.click();
      await page.getByRole("menuitemradio", { name, exact: true }).click();
      await expect(trigger).toBeFocused();
    };
    await expect.poll(height).toBe(40);
    for (const [name, px] of [["中等", 64], ["高", 88], ["超高", 136], ["低", 40]] as const) {
      await choose(name);
      await expect.poll(height).toBe(px);
      const owner = row.locator("td.grid-data-cell").nth(1);
      await owner.click({ position: { x: 5, y: px - 5 } });
      const editor = page.locator('[data-table-cell-editor][data-field-id="owner"]');
      const input = editor.getByRole("textbox", { name: "Owner", exact: true });
      await expect(input).toBeFocused();
      const editorBox = (await editor.boundingBox())!;
      expect(Math.abs(editorBox.height - px)).toBeLessThanOrEqual(2);
      await expect.poll(() => input.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return document.elementFromPoint(rect.left + 15, rect.bottom - 15) === el;
      })).toBe(true);
      await input.press("Escape");
      await expect(owner).toHaveText("Alex");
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
    const row = page.locator('tr[data-record-id="target"]');
    const cell = (index: number) => row.locator("td.grid-data-cell").nth(index);
    const clickBottom = async (index: number) => {
      const target = cell(index);
      await target.scrollIntoViewIfNeeded();
      const box = (await target.boundingBox())!;
      await target.click({ position: { x: 5, y: box.height - 5 } });
    };
    await expect(row).toBeVisible();
    const height = (await row.boundingBox())!.height;
    expect(height).toBeGreaterThan(136);
    await clickBottom(1);
    const noteEditor = page.locator('[data-table-cell-editor][data-field-id="note"]');
    const note = noteEditor.getByRole("textbox", { name: "Note", exact: true });
    await expect(note).toBeFocused();
    expect(Math.abs((await noteEditor.boundingBox())!.height - height)).toBeLessThanOrEqual(2);
    await note.fill("Canceled");
    await note.press("Escape");
    await expect(cell(1)).toHaveText("Short");
    await clickBottom(0);
    const titleEditor = page.locator('[data-table-cell-editor][data-field-id="title"]');
    const title = titleEditor.getByRole("textbox", { name: "Title", exact: true });
    await expect(title).toBeFocused();
    expect((await titleEditor.boundingBox())!.height).toBeGreaterThanOrEqual(height - 2);
    expect((await row.boundingBox())!.height).toBeCloseTo(height, 2);
    await page.keyboard.press("Tab");
    await expect(note).toBeFocused();
    await note.fill("Line");
    await note.press("Shift+Enter");
    await note.press("x");
    await expect(note).toHaveValue("Line\nx");
    await note.press("Enter");
    await expect(cell(1)).toHaveText("Line x");
    await clickBottom(2);
    await page.getByRole("option", { name: "Ready" }).click();
    await expect(cell(2)).toHaveText("Ready");
    await clickBottom(3);
    await expect(cell(3).getByRole("checkbox")).toBeChecked();
    await clickBottom(4);
    await expect(cell(4).getByRole("button")).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(cell(5).getByRole("link")).toHaveAttribute("href", /example.org/);
    await clickBottom(5);
    await expect(page.locator('[data-table-cell-editor][data-field-id="url"]')).toBeVisible();
    await page.keyboard.press("Escape");
  } finally {
    await page.request.delete(path);
    await page.request.delete(path + "?permanent=1");
  }
});
