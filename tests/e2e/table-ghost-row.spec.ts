import { expect, test } from "@playwright/test";
import {
  getTableViews,
  markdownToDoc,
  parseTableDocument,
  saveTableViews,
  serializeTableDocument,
  tableFallbackMarkdown,
  type LegacyTableDocument,
  type TableDocument,
} from "@edgeever/shared";

test("trailing ghost row stays virtual until filled, promotes on first edit, and spawns a fresh empty row", async ({ page }) => {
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

    const grid = page.locator(".edgeever-workspace-editor table");
    const realRows = grid.locator("tbody tr[data-record-id]");
    const ghostRow = grid.locator("tbody tr[data-ghost-row]");

    await expect(realRows).toHaveCount(2);
    await expect(ghostRow).toHaveCount(1);
    await expect(grid.getByRole("checkbox", { name: "全选当前记录", exact: true })).toHaveCount(1);
    await expect(realRows.nth(0).locator("[data-row-index]")).toHaveText("1");
    await expect(realRows.nth(1).locator("[data-row-index]")).toHaveText("2");
    await expect(page.getByRole("region", { name: /^已选 \d+ 条记录$/ })).toHaveCount(0);
    await expect(page.locator(".edgeever-workspace-editor")).toContainText("2 条记录");

    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH" && new URL(request.url()).pathname === path) writes.push(request.url());
    });

    // 1. Opening ghost cell renders an in-place editor matching the cell bounds, and committing whitespace / pressing Escape creates no record or save.
    const ghostTitleCell = ghostRow.locator('td[data-field-id="title"]');
    const ghostTitleTrigger = ghostTitleCell.locator("button.grid-hit");
    const ghostCellBox = await ghostTitleCell.boundingBox();
    expect(ghostCellBox).not.toBeNull();
    await ghostTitleTrigger.click();
    const titleEditor = page.locator('[data-table-cell-editor][data-field-id="title"]');
    const titleInput = titleEditor.getByRole("textbox", { name: "名称", exact: true });
    await expect(titleInput).toBeFocused();
    await expect(page.getByRole("dialog", { name: "名称", exact: true })).toHaveCount(0);
    const ghostEditorBox = await titleEditor.boundingBox();
    expect(ghostEditorBox).not.toBeNull();
    expect(Math.abs(ghostEditorBox!.width - ghostCellBox!.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(ghostEditorBox!.height - ghostCellBox!.height)).toBeLessThanOrEqual(2);
    await titleInput.fill("   ");
    await titleInput.press("Enter");
    await expect(titleEditor).toHaveCount(0);
    await expect(realRows).toHaveCount(2);
    await expect(ghostRow).toHaveCount(1);

    await ghostTitleTrigger.click();
    await titleInput.fill("放弃输入");
    await titleInput.press("Escape");
    await expect(titleEditor).toHaveCount(0);
    await page.waitForTimeout(350);
    await expect(realRows).toHaveCount(2);
    expect(writes).toHaveLength(0);

    // 2. Typing into the page-title cell of the ghost row and pressing Enter promotes it and keeps a fresh ghost row.
    const firstSave = page.waitForResponse((response) => response.request().method() === "PATCH"
      && new URL(response.url()).pathname === path);
    await ghostTitleTrigger.click();
    await titleInput.fill("幽灵行任务 3");
    await titleInput.press("Enter");

    await expect(realRows).toHaveCount(3);
    await expect(ghostRow).toHaveCount(1);
    await expect(page.locator(".edgeever-workspace-editor")).toContainText("3 条记录");
    await expect(realRows.nth(2)).toContainText("幽灵行任务 3");
    expect((await firstSave).status()).toBe(200);

    // 3. Typing into the new ghost row and pressing Tab promotes it and moves focus to the next cell of the new real row.
    await ghostTitleTrigger.click();
    await titleInput.fill("幽灵行任务 4");
    await titleInput.press("Tab");

    await expect(realRows).toHaveCount(4);
    await expect(ghostRow).toHaveCount(1);
    const fourthRowStatusButton = realRows.nth(3).locator('td[data-field-id="status"] button.grid-hit');
    await expect(fourthRowStatusButton).toBeFocused();

    // 4. Directly selecting a status on the ghost row promotes a 5th row and spawns another empty ghost row.
    await ghostRow.locator('td[data-field-id="status"] button.grid-hit').click();
    await page.getByRole("option", { name: "进行中", exact: true }).click();
    await expect(realRows).toHaveCount(5);
    await expect(ghostRow).toHaveCount(1);
    await expect(realRows.nth(4)).toContainText("进行中");

    // 5. Directly checking the checkbox on the ghost row promotes a 6th row.
    const sixthSave = page.waitForResponse((response) => response.request().method() === "PATCH"
      && new URL(response.url()).pathname === path);
    await ghostRow.locator('td[data-field-id="done"] button.grid-hit').click();
    await expect(realRows).toHaveCount(6);
    await expect(ghostRow).toHaveCount(1);
    expect((await sixthSave).status()).toBe(200);

    // 6. Filtered view seeds exact-match filters so the new row stays visible.
    await page.getByRole("button", { name: "进行中视图", exact: true }).click();
    await expect(realRows).toHaveCount(2);
    await expect(ghostRow).toHaveCount(1);
    const filteredSave = page.waitForResponse((response) => response.request().method() === "PATCH"
      && new URL(response.url()).pathname === path);
    await ghostTitleTrigger.click();
    await titleInput.fill("筛选视图新建任务");
    await titleInput.press("Enter");
    await expect(realRows).toHaveCount(3);
    await expect(realRows.nth(2)).toContainText("筛选视图新建任务");
    await expect(realRows.nth(2)).toContainText("进行中");
    expect((await filteredSave).status()).toBe(200);

    // 7. When search hides a newly promoted row, show the notice with "查看记录".
    await page.getByRole("button", { name: "搜索记录", exact: true }).click();
    await page.getByPlaceholder("搜索记录…").fill("绝对搜不到的词");
    await expect(realRows).toHaveCount(0);
    await expect(ghostRow).toHaveCount(1);
    const hiddenSave = page.waitForResponse((response) => response.request().method() === "PATCH"
      && new URL(response.url()).pathname === path);
    await ghostTitleTrigger.click();
    await titleInput.fill("被搜索隐藏的任务");
    await titleInput.press("Enter");
    await expect(page.locator(".edgeever-workspace-editor").getByRole("status")).toContainText("已添加新记录");
    await expect(page.getByRole("button", { name: "查看记录", exact: true })).toBeVisible();
    expect((await hiddenSave).status()).toBe(200);

    // 8. Feishu-style always-present lead column shows row indices by default, supports direct hover/click & Shift range selection, auto-shows batch bar, and places detail trigger on column 1 hover.
    await page.getByPlaceholder("搜索记录…").fill("");
    await page.getByRole("button", { name: "默认视图", exact: true }).click();
    const toolbar = page.locator("[data-table-view-toolbar]");
    await expect(toolbar.getByRole("button", { name: "多选", exact: true })).toHaveCount(0);
    await expect(grid.getByRole("checkbox", { name: "全选当前记录", exact: true })).toHaveCount(1);
    await expect(grid.locator("tfoot td").first()).toHaveText("统计");
    await expect(realRows).toHaveCount(8);
    await ghostRow.getByRole("button", { name: "点击单元格输入以添加记录", exact: true }).click();
    await expect(titleInput).toBeFocused();
    await titleInput.press("Escape");
    await expect(titleEditor).toHaveCount(0);
    await realRows.nth(0).hover();
    await grid.getByRole("checkbox", { name: "选择第 1 行", exact: true }).click();
    await expect(page.getByRole("region", { name: "已选 1 条记录" })).toBeVisible();
    await grid.getByRole("checkbox", { name: "选择第 3 行", exact: true }).click({ modifiers: ["Shift"] });
    await expect(page.getByRole("region", { name: "已选 3 条记录" })).toBeVisible();
    await page.getByRole("button", { name: "取消选择", exact: true }).click();
    await expect(page.getByRole("region", { name: /^已选 \d+ 条记录$/ })).toHaveCount(0);
    await realRows.nth(0).hover();
    await realRows.nth(0).locator("[data-row-detail-trigger]").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "关闭", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 9. Enabling grouping hides the ghost row; clearing grouping brings it back.
    await page.getByRole("button", { name: "分组", exact: true }).click();
    await page.getByRole("combobox", { name: "分组字段", exact: true }).click();
    await page.getByRole("option", { name: "状态", exact: true }).click();
    await expect(ghostRow).toHaveCount(0);
    await page.getByRole("combobox", { name: "分组字段", exact: true }).click();
    await page.getByRole("option", { name: "不分组", exact: true }).click();
    await expect(ghostRow).toHaveCount(1);

    // Verify server persisted exactly 8 real records (no phantom ghost rows).
    const persisted = await (await page.request.get(path)).json();
    const reopened = parseTableDocument(persisted.memo.contentMarkdown)!;
    expect(reopened.records).toHaveLength(8);
    expect(reopened.records.at(-1)?.cells.title).toBe("被搜索隐藏的任务");
  } finally {
    await page.request.delete(path);
    await page.request.delete(`${path}?permanent=1`);
  }
});

test("places view tabs and Feishu-style toolbar on separate rows and supports toolbar plus inline add entries", async ({ page }) => {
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

    // 1. View tabs and view toolbar occupy two separate stacked rows, with active view actions inside the tabs row and Feishu-style left-to-right toolbar order.
    await expect(viewTabs).toBeVisible();
    await expect(viewToolbar).toBeVisible();
    const tabsBox = await viewTabs.boundingBox();
    const toolbarBox = await viewToolbar.boundingBox();
    expect(tabsBox && toolbarBox && toolbarBox.y >= tabsBox.y + tabsBox.height - 1).toBe(true);
    await expect(viewTabs.getByRole("button", { name: "视图操作", exact: true })).toBeVisible();

    const orderedLeftButtons = ["添加记录", "字段配置", "筛选", "分组", "排序", "行高"];
    const boxes = await Promise.all(
      orderedLeftButtons.map((name) => viewToolbar.getByRole("button", { name, exact: true }).boundingBox()),
    );
    for (let index = 1; index < boxes.length; index += 1) {
      expect(boxes[index - 1] && boxes[index] && boxes[index]!.x > boxes[index - 1]!.x).toBe(true);
    }
    const searchBox = await viewToolbar.getByRole("button", { name: "搜索记录", exact: true }).boundingBox();
    expect(searchBox && boxes.at(-1) && searchBox.x > boxes.at(-1)!.x).toBe(true);

    // Header more menu no longer duplicates "添加记录".
    await editor.getByRole("button", { name: "更多表操作", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "添加记录", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // 2. Clicking toolbar "+ 添加记录" in grid view creates a record and opens the detail dialog.
    await viewToolbar.getByRole("button", { name: "添加记录", exact: true }).click();
    const detailDialog = page.getByRole("dialog");
    await expect(detailDialog).toBeVisible();
    await detailDialog.getByRole("textbox", { name: "名称", exact: true }).fill("工具栏新建条目");
    await detailDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(detailDialog).toHaveCount(0);
    await expect(editor.locator("tbody tr[data-record-id]")).toHaveCount(2);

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

    // 4. List view keeps its trailing inline "+ 添加记录" row alongside the toolbar button.
    const finalSave = page.waitForResponse((response) => response.request().method() === "PATCH"
      && new URL(response.url()).pathname === path);
    await viewTabs.getByRole("button", { name: "列表视图", exact: true }).click();
    await expect(editor.locator("article")).toHaveCount(3);
    await editor.getByRole("button", { name: "添加记录", exact: true }).last().click();
    await expect(detailDialog).toBeVisible();
    await detailDialog.getByRole("textbox", { name: "名称", exact: true }).fill("列表新建行");
    await detailDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(detailDialog).toHaveCount(0);
    await expect(editor.locator("article")).toHaveCount(4);
    await expect(editor.locator("article").filter({ hasText: "列表新建行" })).toHaveCount(1);
    expect((await finalSave).status()).toBe(200);
  } finally {
    await page.request.delete(path);
    await page.request.delete(`${path}?permanent=1`);
  }
});

test("Feishu-style single-select picker supports inline option creation, search, and tag clearing", async ({ page }) => {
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
    const editor = page.locator(".edgeever-workspace-editor");
    const realRows = editor.locator("tbody tr[data-record-id]");
    const ghostRow = editor.locator("tbody tr[data-ghost-row]");
    const firstStatus = realRows.nth(0).locator('td[data-field-id="status"] button.grid-hit');
    const secondStatus = realRows.nth(1).locator('td[data-field-id="status"] button.grid-hit');
    const fetchDoc = async () => {
      const response = await page.request.get(path);
      return parseTableDocument((await response.json()).memo.contentMarkdown);
    };

    await expect(firstStatus).toHaveText("完成");
    await firstStatus.click();

    // 1. No awkward empty "—" option in listbox; search/create input is focused automatically.
    await expect(page.getByRole("option", { name: "—", exact: true })).toHaveCount(0);
    const pickerInput = page.getByPlaceholder("搜索或输入新建选项…");
    await expect(pickerInput).toBeFocused();

    // 2. Typing a brand-new option shows the create preview button; pressing Enter creates & selects it.
    await pickerInput.fill("待评审");
    const createButton = page.locator("button[data-create-option]");
    await expect(createButton).toBeVisible();
    await expect(createButton).toContainText("待评审");
    await pickerInput.press("Enter");

    await expect(firstStatus).toHaveText("待评审");

    // 3. Newly created option is immediately available in another row.
    await secondStatus.click();
    await expect(page.getByRole("option", { name: "待评审", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");

    // 4. Clicking the inline clear button on the selected pill clears the single-select value.
    await firstStatus.click();
    await page.getByRole("button", { name: "清空当前选项", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(firstStatus).toHaveText("—");

    // 5. Ghost row single-select can also create a brand-new option inline and promote a new row.
    await ghostRow.locator('td[data-field-id="status"] button.grid-hit').click();
    const ghostInput = page.getByPlaceholder("搜索或输入新建选项…");
    await expect(ghostInput).toBeFocused();
    await ghostInput.fill("已阻塞");
    await ghostInput.press("Enter");

    await expect(realRows).toHaveCount(3);
    await expect(realRows.nth(2).locator('td[data-field-id="status"] button.grid-hit')).toHaveText("已阻塞");

    // 6. Wait for local autosave, flush deferred sync, and confirm server + reload persistence.
    await expect(editor.getByText("已保存", { exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
    await expect.poll(async () => {
      const doc = await fetchDoc();
      return {
        options: doc?.fields.find((field) => field.id === "status")?.options,
        firstStatus: doc?.records.find((row) => row.id === "rec_1")?.cells.status,
        count: doc?.records.length,
        lastStatus: doc?.records.at(-1)?.cells.status,
      };
    }).toEqual({
      options: ["未开始", "进行中", "完成", "待评审", "已阻塞"],
      firstStatus: "",
      count: 3,
      lastStatus: "已阻塞",
    });

    await page.reload();
    await expect(editor.locator("tbody tr[data-record-id]")).toHaveCount(3);
    await expect(editor.locator('tbody tr[data-record-id]').nth(0).locator('td[data-field-id="status"] button.grid-hit')).toHaveText("—");
    await expect(editor.locator('tbody tr[data-record-id]').nth(2).locator('td[data-field-id="status"] button.grid-hit')).toHaveText("已阻塞");
  } finally {
    await page.request.delete(path);
    await page.request.delete(`${path}?permanent=1`);
  }
});
