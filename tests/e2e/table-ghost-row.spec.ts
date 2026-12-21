import { canvasDriver } from "./canvas-driver";
import { expect, test } from "@playwright/test";
import {
  getTableViews,
  markdownToDoc,
  saveTableViews,
  serializeTableDocument,
  tableFallbackMarkdown,
  type LegacyTableDocument,
  type TableDocument,
} from "@edgeever/shared";

test("Canvas appends records, seeds filters and preserves selections and group settings", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();

  const legacy: LegacyTableDocument = {
    schemaVersion: 1,
    fields: [
      { id: "title", name: "名称", type: "text", page: true },
      { id: "status", name: "状态", type: "select", options: ["未开始", "进行中", "完成"] },
      { id: "hours", name: "预计工时", type: "number" },
      { id: "done", name: "已完成", type: "checkbox" },
    ],
    records: [
      { id: "rec_1", cells: { title: "已有任务 1", status: "完成", hours: 2, done: true } },
      { id: "rec_2", cells: { title: "已有任务 2", status: "进行中", hours: 4, done: false } },
    ],
    view: { filters: [], sort: null },
  };
  const table = saveTableViews(legacy, [
    { ...getTableViews(legacy)[0]!, name: "默认视图" },
    {
      id: "view_doing",
      name: "进行中视图",
      match: "all",
      filters: [{ fieldId: "status", operator: "eq", value: "进行中" }],
      sorts: [],
    },
  ]);

  const created = await page.request.post("/api/v1/memos", {
    data: {
      notebookId: notebooks[0].id,
      title: `Ghost row ${Date.now()}`,
      contentMarkdown: serializeTableDocument(table),
      contentJson: markdownToDoc(tableFallbackMarkdown(table)),
    },
  });
  expect(created.status()).toBe(201);
  const { memo } = await created.json();
  const path = `/api/v1/memos/${memo.id}`;

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(memo.title);
    await page.locator(`[data-memo-id="${memo.id}"] button`).first().click();

    const d = canvasDriver(page);
    await d.ready();
    await expect(d.grid).toHaveAttribute("aria-rowcount", "2");
    const append = async (count: number, title: string) => {
      const last = await d.bounds(0, count - 1);
      await d.click(36, last.y + last.height + 16);
      const detail = page.getByRole("dialog").filter({ has: page.getByRole("textbox", { name: "名称" }) });
      await detail.getByRole("textbox", { name: "名称" }).fill(title);
      await detail.getByRole("button", { name: "关闭", exact: true }).click();
      await expect(d.grid).toHaveAttribute("aria-rowcount", String(count + 1));
    };
    await append(2, "追加任务");
    await d.edit("hours", 2, "12");
    await d.cell("done", 2, "single");
    await d.cell("status", 2);
    await page.getByRole("option", { name: "完成", exact: true }).click();
    await d.button("进行中视图").click();
    await expect(d.grid).toHaveAttribute("aria-rowcount", "1");
    await append(1, "筛选任务");
    await d.button("默认视图").click();
    await expect(d.grid).toHaveAttribute("aria-rowcount", "4");
    await d.click(60, 52);
    await expect(page.getByText("已选 1 条记录", { exact: true })).toBeVisible();
    await page.keyboard.down("Shift");
    await d.click(60, 88);
    await page.keyboard.up("Shift");
    await expect(page.getByText("已选 2 条记录", { exact: true })).toBeVisible();
    await d.button("取消选择").click();
    await d.button("分组").click();
    const group = page.getByRole("combobox", { name: "分组字段" });
    for (const label of ["状态", "不分组"]) {
      await group.click();
      await page.getByRole("option", { name: label, exact: true }).click();
      await expect(group).toContainText(label);
    }
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await d.read(path)).records.map(row => row.cells).slice(2)).toMatchObject([
      { title: "追加任务", hours: 12, done: true, status: "完成" },
      { title: "筛选任务", status: "进行中" },
    ]);
    await page.reload();
    await d.ready();
    await expect(d.grid).toHaveAttribute("aria-rowcount", "4");
  } finally {
    await page.request.delete(path);
    await page.request.delete(`${path}?permanent=1`);
  }
});

test("places view tabs and toolbar on one row and supports toolbar plus inline add entries", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();

  const legacy: LegacyTableDocument = {
    schemaVersion: 1,
    fields: [
      { id: "title", name: "名称", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["待处理", "进行中", "已完成"] },
    ],
    records: [
      { id: "rec_1", cells: { title: "初始条目", status: "待处理" } },
    ],
    view: { filters: [], sort: null },
  };
  const table = saveTableViews(legacy, [
    { ...getTableViews(legacy)[0]!, name: "默认视图" },
    { id: "view_gallery", name: "画廊视图", match: "all", filters: [], sorts: [], layout: { type: "gallery", cardSize: "medium", coverFit: "cover" } },
    { id: "view_list", name: "列表视图", match: "all", filters: [], sorts: [], layout: { type: "list" } },
  ]);

  const created = await page.request.post("/api/v1/memos", {
    data: {
      notebookId: notebooks[0].id,
      title: `Inline add entries ${Date.now()}`,
      contentMarkdown: serializeTableDocument(table),
      contentJson: markdownToDoc(tableFallbackMarkdown(table)),
    },
  });
  expect(created.status()).toBe(201);
  const { memo } = await created.json();
  const path = `/api/v1/memos/${memo.id}`;

  try {
    await page.goto(`/notes/${memo.id}`);
    const editor = page.locator(".edgeever-workspace-editor");
    const viewTabs = editor.locator("[data-table-view-tabs]");
    const viewToolbar = editor.locator("[data-table-view-toolbar]");

    const d = canvasDriver(page);
    await d.ready();
    const tabsBox = (await viewTabs.boundingBox())!;
    const toolbarBox = (await viewToolbar.boundingBox())!;
    expect(Math.abs(tabsBox.y - toolbarBox.y)).toBeLessThan(8);
    const buttons = ["筛选", "分组", "排序", "表格设置", "搜索记录", "添加记录"];
    const offsets = await Promise.all(buttons.map(async name =>
      (await viewToolbar.getByRole("button", { name, exact: true }).boundingBox())!.x));
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));

    // Header more menu no longer duplicates "添加记录".
    await editor.getByRole("button", { name: "更多表操作", exact: true }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "添加记录", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await d.move(110, 54);
    await expect(page.getByRole("menu")).toBeHidden();
    await d.button("添加记录").focus();
    // 2. Clicking toolbar "+ 添加记录" in grid view creates a record and opens the detail dialog.
    await viewToolbar.getByRole("button", { name: "添加记录", exact: true }).click();
    const detailDialog = page.getByRole("dialog");
    await expect(detailDialog).toBeVisible();
    await detailDialog.getByRole("textbox", { name: "名称", exact: true }).fill("工具栏新建条目");
    await detailDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(detailDialog).toHaveCount(0);
    await expect(d.grid).toHaveAttribute("aria-rowcount", "2");

    await expect.poll(async () => (await d.read(path)).records.at(-1)?.cells.title).toBe("工具栏新建条目");
    // 3. Gallery view keeps its dashed inline "+ 添加记录" card alongside the toolbar button.
    await viewTabs.getByRole("button", { name: "画廊视图", exact: true }).click();
    await expect(editor.locator("article")).toHaveCount(2);
    await editor.getByRole("button", { name: "添加记录", exact: true }).last().click();
    await expect(detailDialog).toBeVisible();
    await detailDialog.getByRole("textbox", { name: "名称", exact: true }).fill("画廊新建卡片");
    await detailDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(detailDialog).toHaveCount(0);
    await expect(editor.locator("article")).toHaveCount(3);
    await expect(editor.locator("article").filter({ hasText: "画廊新建卡片" })).toHaveCount(1);

    await expect.poll(async () => (await d.read(path)).records.at(-1)?.cells.title).toBe("画廊新建卡片");
    // 4. List view keeps its trailing inline "+ 添加记录" row alongside the toolbar button.
    await viewTabs.getByRole("button", { name: "列表视图", exact: true }).click();
    await expect(editor.locator("article")).toHaveCount(3);
    await editor.getByRole("button", { name: "添加记录", exact: true }).last().click();
    await expect(detailDialog).toBeVisible();
    await detailDialog.getByRole("textbox", { name: "名称", exact: true }).fill("列表新建行");
    await detailDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(detailDialog).toHaveCount(0);
    await expect(editor.locator("article")).toHaveCount(4);
    await expect(editor.locator("article").filter({ hasText: "列表新建行" })).toHaveCount(1);
    await expect.poll(async () => (await d.read(path)).records.length).toBe(4);
  } finally {
    await page.request.delete(path);
    await page.request.delete(`${path}?permanent=1`);
  }
});

test("Canvas and record details share new select options, search and clearing", async ({ page }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const title = `单选新建验证 ${Date.now()}`;
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [
      { id: "title", name: "名称", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["未开始", "进行中", "完成"] },
    ],
    views: [
      { id: "view_default", name: "默认视图", match: "all", filters: [], sorts: [] },
    ],
    records: [
      { id: "rec_1", cells: { title: "梳理本周重点目标", status: "完成" } },
      { id: "rec_2", cells: { title: "收集灵感与参考封面", status: "未开始" } },
    ],
  };

  const created = await page.request.post("/api/v1/memos", {
    data: {
      notebookId: notebooks[0].id,
      title,
      contentMarkdown: serializeTableDocument(table),
    },
  });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  const path = `/api/v1/memos/${memo.id}`;

  try {
    await page.goto(`/notes/${memo.id}`);
    const d = canvasDriver(page);
    await d.ready();
    const create = async (option: string) => {
      const detail = page.getByRole("dialog").filter({ has: page.getByRole("textbox", { name: "名称" }) });
      await detail.getByRole("combobox", { name: "状态" }).click();
      await expect(page.getByRole("option", { name: "—", exact: true })).toHaveCount(0);
      const picker = page.getByPlaceholder("搜索或输入新建选项…");
      await expect(picker).toBeFocused();
      await picker.fill(option);
      await expect(page.locator("button[data-create-option]")).toContainText(option);
      await picker.press("Enter");
      await expect(detail.getByRole("combobox", { name: "状态" })).toContainText(option);
      await detail.getByRole("button", { name: "关闭", exact: true }).click();
    };
    await d.cell("status", 0, "right");
    await d.button("查看/编辑记录详情").click();
    await create("待评审");
    await d.cell("status", 1);
    await page.getByPlaceholder("搜索选项…").fill("评审");
    await page.getByRole("option", { name: "待评审" }).click();
    await d.cell("status", 0, "single");
    await page.keyboard.press("Delete");
    await d.button("添加记录").click();
    await create("已阻塞");
    await expect.poll(async () => {
      const doc = await d.read(path);
      return { options: doc.fields[1].options, values: doc.records.map(row => row.cells.status) };
    }).toEqual({ options: ["未开始", "进行中", "完成", "待评审", "已阻塞"], values: ["", "待评审", "已阻塞"] });
    await page.reload();
    await d.ready();
    await expect(d.grid).toHaveAttribute("aria-rowcount", "3");
    await d.cell("status", 2, "right");
    await d.button("查看/编辑记录详情").click();
    await expect(page.getByRole("combobox", { name: "状态" })).toContainText("已阻塞");
  } finally {
    await page.request.delete(path);
    await page.request.delete(`${path}?permanent=1`);
  }
});
