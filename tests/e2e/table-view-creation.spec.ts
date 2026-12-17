import { expect, test } from "@playwright/test";
import { parseTableDocument, serializeTableDocument, type TableDocument } from "@edgeever/shared";

test("add view popover supports one-click creation, multi-field selection, and missing-field guidance", async ({ page }) => {
  test.slow();
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const notebookId = notebooks[0].id;
  const createdIds: string[] = [];

  const singleFieldTable: TableDocument = {
    schemaVersion: 4,
    fields: [
      { id: "title", name: "任务", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["待处理", "已完成"] },
      { id: "computedStatus", name: "进度摘要", type: "select", options: ["待处理", "已完成"] },
      { id: "due", name: "截止日期", type: "date" },
    ],
    computed: { computedStatus: { field: "status" } },
    views: [{ id: "grid", name: "表格", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { title: "确认交付", status: "待处理", computedStatus: "待处理", due: "" } }],
  };

  const multiSelectTable: TableDocument = {
    schemaVersion: 3,
    fields: [
      { id: "title", name: "选题", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["待写", "已发布"] },
      { id: "priority", name: "优先级", type: "select", options: ["高", "低"] },
    ],
    views: [{ id: "grid", name: "选题总表", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { title: "交互升级", status: "待写", priority: "高" } }],
  };

  const textOnlyTable: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "title", name: "条目", type: "text" }],
    views: [{ id: "default", name: "", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { title: "纯文本记录" } }],
  };

  const createTableMemo = async (label: string, doc: TableDocument) => {
    const response = await page.request.post("/api/v1/memos", {
      data: { notebookId, title: `${label} ${Date.now()}`, contentMarkdown: serializeTableDocument(doc) },
    });
    expect(response.ok()).toBeTruthy();
    const { memo } = await response.json();
    createdIds.push(memo.id);
    return memo.id as string;
  };

  try {
    const singleId = await createTableMemo("一键新建视图", singleFieldTable);
    const multiId = await createTableMemo("多字段看板", multiSelectTable);
    const textOnlyId = await createTableMemo("无字段提示", textOnlyTable);

    // 1. One-click creation: table auto-increments name, board ignores computed select field, calendar uses single date field.
    await page.goto(`/notes/${singleId}`);
    const addButton = page.getByRole("button", { name: "新建视图", exact: true });
    const popover = page.getByRole("dialog", { name: "添加新视图" });

    await addButton.click();
    await expect(popover).toBeVisible();
    await popover.getByRole("button", { name: "表格" }).click();
    await expect(popover).toBeHidden();
    await expect(page.getByRole("button", { name: "表格 2", exact: true })).toHaveAttribute("aria-pressed", "true");

    await addButton.click();
    await popover.getByRole("button", { name: "看板" }).click();
    await expect(popover).toBeHidden();
    await expect(page.getByRole("button", { name: "看板", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: /^待处理/ })).toBeVisible();

    await addButton.click();
    await popover.getByRole("button", { name: "日历" }).click();
    await expect(popover).toBeHidden();
    await expect(page.getByRole("button", { name: "日历", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: "未排期" }).getByText("确认交付")).toBeVisible();

    // Double-click active view tab opens the compact rename dialog.
    await page.getByRole("button", { name: "日历", exact: true }).dblclick();
    const renameDialog = page.getByRole("dialog");
    await renameDialog.getByRole("textbox").fill("交付日历");
    await renameDialog.getByRole("button", { name: "应用" }).click();
    await expect(renameDialog).toBeHidden();
    await expect(page.getByRole("button", { name: "交付日历", exact: true })).toHaveAttribute("aria-pressed", "true");

    // Verify stored schema views.
    await expect.poll(async () => {
      const response = await page.request.get(`/api/v1/memos/${singleId}`);
      const doc = parseTableDocument((await response.json()).memo.contentMarkdown);
      return doc?.schemaVersion !== 1 ? doc?.views.map((view) => ({ name: view.name, layout: view.layout })) : [];
    }, { timeout: 45_000 }).toEqual([
      { name: "表格", layout: undefined },
      { name: "表格 2", layout: undefined },
      { name: "看板", layout: { type: "board", fieldId: "status" } },
      { name: "交付日历", layout: { type: "calendar", fieldId: "due" } },
    ]);

    // 2. Multi-field table prompts inline inside the same popover to choose the grouping field.
    await page.goto(`/notes/${multiId}`);
    await addButton.click();
    await popover.getByRole("button", { name: "看板" }).click();
    await expect(popover).toBeVisible();
    await expect(popover.getByText("选择分组字段")).toBeVisible();
    await popover.getByRole("button", { name: "返回" }).click();
    await expect(popover.getByText("添加新视图")).toBeVisible();
    await popover.getByRole("button", { name: "看板" }).click();
    await popover.getByRole("button", { name: "优先级", exact: true }).click();
    await expect(popover).toBeHidden();
    await expect(page.getByRole("button", { name: "看板", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: /^高/ })).toBeVisible();

    // 3. Text-only table still displays board and calendar icons and shows inline guidance when selected.
    await page.goto(`/notes/${textOnlyId}`);
    await addButton.click();
    await expect(popover.getByRole("button", { name: "看板" })).toBeVisible();
    await expect(popover.getByRole("button", { name: "日历" })).toBeVisible();
    await popover.getByRole("button", { name: "看板" }).click();
    await expect(popover.getByText(/需要至少一个单选字段/)).toBeVisible();
    await popover.getByRole("button", { name: "返回" }).click();
    await popover.getByRole("button", { name: "日历" }).click();
    await expect(popover.getByText(/需要至少一个日期字段/)).toBeVisible();
  } finally {
    if (createdIds.length > 0) {
      await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: createdIds } });
    }
  }
});
