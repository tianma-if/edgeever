import { expect, test, type Locator } from "@playwright/test";
import { parseTableDocument, serializeTableDocument, type TableDocument } from "@edgeever/shared";

async function choose(trigger: Locator, name: string) {
  await trigger.click();
  await trigger.page().getByRole("option", { name, exact: true }).click();
}

test("gallery, list, chart views, shared card properties, and row-note navigation work end-to-end", async ({ page }) => {
  test.slow();
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const notebookId = notebooks[0].id;
  const createdIds: string[] = [];

  const table: TableDocument = {
    schemaVersion: 4,
    fields: [
      { id: "title", name: "条目", type: "text", page: true },
      { id: "status", name: "状态", type: "select", options: ["待处理", "进行中", "已完成"], optionColors: { 待处理: "amber", 进行中: "blue", 已完成: "green" } },
      { id: "hours", name: "工时", type: "number" },
      { id: "due", name: "日期", type: "date" },
      { id: "cover", name: "封面", type: "attachment" },
      { id: "owner", name: "负责人", type: "text" },
    ],
    views: [{ id: "grid", name: "总表", match: "all", filters: [], sorts: [] }],
    records: [
      { id: "r1", cells: { title: "画廊交互设计", status: "已完成", hours: 6, due: "2026-12-01", cover: [], owner: "林青" } },
      { id: "r2", cells: { title: "图表聚合引擎", status: "进行中", hours: 4, due: "2026-12-10", cover: [], owner: "周宁" } },
      { id: "r3", cells: { title: "列表目录索引", status: "已完成", hours: 2, due: "2026-11-18", cover: [], owner: "陈远" } },
    ],
  };

  const attachmentOnlyTable: TableDocument = {
    schemaVersion: 3,
    fields: [{ id: "files", name: "附件", type: "attachment" }],
    views: [{ id: "grid", name: "附件表", match: "all", filters: [], sorts: [] }],
    records: [{ id: "r1", cells: { files: [] } }],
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
    const memoId = await createTableMemo("扩展视图验收", table);
    const attachmentOnlyId = await createTableMemo("纯附件表图表提示", attachmentOnlyTable);

    await page.goto(`/notes/${memoId}`);
    const addButton = page.getByRole("button", { name: "新建视图", exact: true });
    const popover = page.getByRole("dialog", { name: "添加新视图" });

    // 1. Create Gallery view (auto-picks cover attachment field).
    await addButton.click();
    await expect(popover).toBeVisible();
    await expect(popover.getByRole("button", { name: "画廊" })).toBeVisible();
    await expect(popover.getByRole("button", { name: "列表" })).toBeVisible();
    await expect(popover.getByRole("button", { name: "图表" })).toBeVisible();
    await popover.getByRole("button", { name: "画廊" }).click();
    await expect(popover).toBeHidden();
    await expect(page.getByRole("button", { name: "画廊", exact: true })).toHaveAttribute("aria-pressed", "true");

    // Gallery cards show titles and summary properties.
    const editor = page.locator(".edgeever-workspace-editor");
    const galleryCard = editor.locator("article").filter({ hasText: "画廊交互设计" });
    await expect(galleryCard).toBeVisible();
    await expect(galleryCard.getByText("林青")).toBeVisible();

    // Gallery shares the Canvas settings popover. Keep it open between the two visibility changes.
    await page.getByRole("button", { name: "表格设置", exact: true }).click();
    await page.getByRole("button", { name: /^字段配置/ }).click();
    await page.getByRole("switch", { name: "隐藏「负责人」" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "字段配置" })).toBeHidden();
    await expect(galleryCard.getByText("林青")).toHaveCount(0);

    await page.getByRole("button", { name: /^字段配置/ }).click();
    await page.getByRole("switch", { name: "显示「负责人」" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "字段配置" })).toBeHidden();
    await expect(galleryCard.getByText("林青")).toBeVisible();

    await page.keyboard.press("Escape");

    // Update gallery card size and cover setting.
    await choose(page.getByLabel("卡片尺寸"), "大");
    await choose(page.getByLabel("封面来源"), "无封面");

    // 2. Create List view and verify row-note opening from List.
    await addButton.click();
    await popover.getByRole("button", { name: "列表" }).click();
    await expect(popover).toBeHidden();
    await expect(page.getByRole("button", { name: "列表", exact: true })).toHaveAttribute("aria-pressed", "true");
    const listRow = editor.locator("article").filter({ hasText: "图表聚合引擎" });
    await expect(listRow).toBeVisible();
    await expect(listRow.getByText("周宁")).toBeVisible();

    // 3. Create Chart view, switch metric to Sum(工时), switch chart types (bar -> donut -> line by date).
    await addButton.click();
    await popover.getByRole("button", { name: "图表" }).click();
    await expect(popover).toBeHidden();
    await expect(page.getByRole("button", { name: "图表", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("svg[role='img']")).toBeVisible();
    await expect(page.locator(".edgeever-workspace-editor").getByText("3 条记录", { exact: true }).last()).toBeVisible();

    // Switch metric to Sum (auto-selects 工时 = 6 + 4 + 2 = 12).
    await choose(page.getByLabel("统计方式"), "求和");
    await expect(page.getByText("12", { exact: true }).first()).toBeVisible();

    // Switch to Donut chart.
    await page.getByRole("button", { name: "环形图", exact: true }).click();
    await expect(page.getByRole("button", { name: "环形图", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("svg[role='img']")).toBeVisible();

    // Switch to Line chart grouped by 日期 (month granularity).
    await page.getByRole("button", { name: "折线图", exact: true }).click();
    await choose(page.getByLabel("分组维度"), "日期");
    await expect(page.getByLabel("日期粒度")).toBeVisible();
    await choose(page.getByLabel("日期粒度"), "按月");

    // 4. Create Board view and verify summary properties & row-note button on Board cards.
    await addButton.click();
    await popover.getByRole("button", { name: "看板" }).click();
    await expect(popover).toBeHidden();
    const boardCard = editor.locator("article[draggable=true]").filter({ hasText: "画廊交互设计" });
    await expect(boardCard.getByText("林青")).toBeVisible();
    await expect(boardCard.getByRole("button", { name: "打开行笔记" })).toBeVisible();

    // Flush save & verify all views persisted cleanly on server.
    await expect.poll(async () => {
      const response = await page.request.get(`/api/v1/memos/${memoId}`);
      const doc = parseTableDocument((await response.json()).memo.contentMarkdown);
      return doc?.schemaVersion !== 1 ? doc?.views.map((view) => ({ name: view.name, layout: view.layout })) : [];
    }, { timeout: 45_000 }).toEqual([
      { name: "总表", layout: undefined },
      { name: "画廊", layout: { type: "gallery", cardSize: "large" } },
      { name: "列表", layout: { type: "list" } },
      {
        name: "图表",
        layout: {
          type: "chart",
          chartType: "line",
          groupFieldId: "due",
          aggregation: "sum",
          valueFieldId: "hours",
          dateGranularity: "month",
        },
      },
      { name: "看板", layout: { type: "board", fieldId: "status" } },
    ]);

    // Click row-note open button from Board card and verify navigation to row note.
    await boardCard.getByRole("button", { name: "打开行笔记" }).click();
    await expect(page.getByTestId("row-table-link")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "无标题笔记", exact: true })).toHaveValue("画廊交互设计");

    // 5. Verify attachment-only table shows guidance when selecting Chart.
    await page.goto(`/notes/${attachmentOnlyId}`);
    await addButton.click();
    await popover.getByRole("button", { name: "图表" }).click();
    await expect(popover.getByText(/需要至少一个非附件字段/)).toBeVisible();
  } finally {
    if (createdIds.length > 0) {
      await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: createdIds } });
    }
  }
});

test("extended view creation blocks cleanly when server health does not advertise tableViewLayouts", async ({ page }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 4,
    fields: [{ id: "title", name: "条目", type: "text" }],
    views: [{ id: "grid", name: "总表", match: "all", filters: [], sorts: [] }],
    records: [{ id: "r1", cells: { title: "旧服务端兼容测试" } }],
  };
  const created = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title: `旧服务端兼容 ${Date.now()}`, contentMarkdown: serializeTableDocument(table) },
  });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();

  try {
    await page.route("**/api/health", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      delete body.tableViewLayouts;
      await route.fulfill({ response, json: body });
    });

    await page.goto(`/notes/${memo.id}`);
    await page.getByRole("button", { name: "新建视图", exact: true }).click();
    const popover = page.getByRole("dialog", { name: "添加新视图" });
    await popover.getByRole("button", { name: "列表" }).click();
    await expect(popover.getByRole("alert")).toContainText("请先升级连接的实例");
    await expect(page.getByRole("group", { name: "视图" }).getByRole("button", { name: "列表", exact: true })).toHaveCount(0);
  } finally {
    await page.unroute("**/api/health");
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

test("beginner onboarding: starter creation, direct gallery cover upload, list row-pages CTA, board quick-add, calendar auto-month, and chart number CTA", async ({ page }, testInfo) => {
  test.slow();
  const captureQa = process.env.CAPTURE_TABLE_VIEW_QA === "1";
  const snap = async (name: string) => {
    if (!captureQa) return;
    await page.waitForTimeout(220);
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: false });
  };
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const notebookId = notebooks[0].id;
  const createdIds: string[] = [];

  // Minimal legacy-like table (no attachment column, no number column, no page field, dated in 2026-11).
  const minimalTable: TableDocument = {
    schemaVersion: 3,
    fields: [
      { id: "name", name: "名称", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["未开始", "进行中", "完成"], optionColors: { 未开始: "amber", 进行中: "blue", 完成: "green" } },
      { id: "due", name: "日期", type: "date" },
    ],
    views: [{ id: "grid", name: "默认视图", match: "all", filters: [], sorts: [] }],
    records: [
      { id: "r1", cells: { name: "视觉封面示例", status: "进行中", due: "2026-11-12" } },
      { id: "r2", cells: { name: "季度排期评审", status: "未开始", due: "2026-11-18" } },
    ],
  };

  const created = await page.request.post("/api/v1/memos", {
    data: { notebookId, title: `新手引导验收 ${Date.now()}`, contentMarkdown: serializeTableDocument(minimalTable) },
  });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  createdIds.push(memo.id);

  // Tiny valid 1x1 PNG image buffer for cover upload verification.
  const pngBuffer = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
    "base64",
  );

  try {
    await page.goto(`/notes/${memo.id}`);
    const addButton = page.getByRole("button", { name: "新建视图", exact: true });
    const popover = page.getByRole("dialog", { name: "添加新视图" });

    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
    // 1. AddViewPopover displays plain-language descriptions for every view.
    await addButton.click();
    await expect(popover).toBeVisible();
    await expect(popover.getByText("像相册墙一样逛，适合书单、影单和灵感")).toBeVisible();
    await expect(popover.getByText("适合待办和项目跟进，可拖拽更新状态")).toBeVisible();
    await expect(popover.getByText("把数字变成图表，适合看花销占比和趋势")).toBeVisible();
    await snap("01-add-view-popover");

    // 2. Gallery on a table WITHOUT an attachment column still shows clickable cover slot + "+ 添加封面列".
    const editor = page.locator(".edgeever-workspace-editor");
    await popover.getByRole("button", { name: "画廊" }).click();
    await expect(popover).toBeHidden();
    await expect(editor.getByRole("button", { name: "添加封面列" })).toBeVisible();
    const firstCard = editor.locator("article").filter({ hasText: "视觉封面示例" });
    const uploadCoverBtn = firstCard.getByRole("button", { name: "点击添加封面图" });
    await expect(uploadCoverBtn).toBeVisible();
    await snap("02-gallery-empty-cover-slot");

    // Click cover slot to upload an image directly -> auto-creates "封面" field, binds it, and renders <img>.
    const [fileChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      uploadCoverBtn.click(),
    ]);
    await fileChooser.setFiles({ name: "cover.png", mimeType: "image/png", buffer: pngBuffer });
    await expect(firstCard.locator("img[alt='cover.png']")).toBeVisible();
    await expect(editor.getByRole("button", { name: "添加封面列" })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await snap("03-gallery-uploaded-cover");

    // 3. List view shows guidance and 1-click "开启行笔记入口".
    await addButton.click();
    await popover.getByRole("button", { name: "列表" }).click();
    await expect(editor.getByRole("button", { name: "开启行笔记入口" })).toBeVisible();
    await editor.getByRole("button", { name: "开启行笔记入口" }).click();
    await expect(editor.getByRole("button", { name: "开启行笔记入口" })).toHaveCount(0);
    await expect(editor.locator("article").filter({ hasText: "视觉封面示例" }).getByRole("button", { name: "视觉封面示例" })).toBeVisible();
    await snap("04-list-with-row-pages");

    // 4. Board view shows lane quick-add "+ 添加记录" and creates record directly inside that lane.
    await addButton.click();
    await popover.getByRole("button", { name: "看板" }).click();
    const inProgressLane = editor.locator("section").filter({ has: page.getByRole("heading", { name: /^进行中/ }) });
    await expect(inProgressLane).toBeVisible();
    await inProgressLane.getByRole("button", { name: "添加记录" }).click();
    const detail = page.getByRole("dialog");
    await expect(detail.getByText("进行中", { exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(inProgressLane.locator("article")).toHaveCount(2);
    await snap("05-board-lanes");

    // 5. Calendar view auto-focuses 2026年11月 where the dated records live.
    await addButton.click();
    await popover.getByRole("button", { name: "日历" }).click();
    await expect(editor.getByText(/2026年11月|November 2026/)).toBeVisible();
    await expect(editor.locator("article").filter({ hasText: "视觉封面示例" })).toBeVisible();
    await snap("06-calendar-auto-month");

    // 6. Chart view shows 1-click "+ 添加数字列" when no numeric column exists, unlocking 求和.
    await addButton.click();
    await popover.getByRole("button", { name: "图表" }).click();
    const addNumberBtn = editor.getByRole("button", { name: "添加数字列" });
    await expect(addNumberBtn).toBeVisible();
    await addNumberBtn.click();
    await expect(addNumberBtn).toHaveCount(0);
    await expect(editor.getByLabel("统计方式")).toBeVisible();
    await snap("07-chart-view");

    // 7. Create a brand-new structured table via the UI menu and verify the starter table works across all 6 views.
    await page.getByRole("button", { name: "选择笔记类型" }).click();
    await page.getByRole("menuitem", { name: "多维表格", exact: true }).click();
    await expect(page).toHaveURL((url) => /\/notes\/memo_/.test(url.pathname) && !url.pathname.includes(memo.id));
    await expect(editor.getByTestId("teable-canvas-grid-container").locator("canvas").first()).toBeVisible();
    const starterUrlMatch = page.url().match(/\/notes\/(memo_[^/?#]+)/);
    if (starterUrlMatch?.[1]) createdIds.push(starterUrlMatch[1]);
    await snap("08-starter-table-grid");

    // Starter table Gallery view immediately shows 3 cards with clickable 16:10 cover slots.
    await addButton.click();
    await popover.getByRole("button", { name: "画廊" }).click();
    await expect(editor.locator("article")).toHaveCount(3);
    await expect(editor.getByRole("button", { name: "点击上传封面图" }).first()).toBeVisible();
    await expect(editor.getByText("梳理本周重点目标")).toBeVisible();
    await expect(editor.getByText("收集灵感与参考封面")).toBeVisible();
    await expect(editor.getByText("复盘进度与下阶段排期")).toBeVisible();
    await snap("09-starter-table-gallery");

    // Starter table Board view immediately distributes cards across all 3 colored lanes.
    await addButton.click();
    await popover.getByRole("button", { name: "看板" }).click();
    await expect(editor.locator("article[draggable=true]")).toHaveCount(3);
    await snap("10-starter-table-board");

    // Starter table Chart view immediately plots effort sums (2 + 5 + 3 = 10) cleanly.
    await addButton.click();
    await popover.getByRole("button", { name: "图表" }).click();
    await choose(editor.getByLabel("统计方式"), "求和");
    await expect(editor.getByText("10", { exact: true }).first()).toBeVisible();
    await snap("11-starter-table-chart");
  } finally {
    if (createdIds.length > 0) {
      await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: createdIds } });
    }
  }
});
