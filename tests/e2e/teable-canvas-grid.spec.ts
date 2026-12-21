import { expect, test } from "@playwright/test";
import { markdownToDoc, tableFallbackMarkdown, parseTableDocument, serializeTableDocument, type TableDocument } from "@edgeever/shared";

test("Teable Canvas Grid renders, and persists inline edits", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  const notebooksResp = await page.request.get("/api/v1/notebooks");
  expect(notebooksResp.ok()).toBeTruthy();
  const { notebooks } = await notebooksResp.json();
  const notebookId = notebooks[0].id;

  const title = `Teable Canvas Grid E2E ${Date.now()}`;
  const initialDoc: TableDocument = {
    schemaVersion: 3,
    fields: [
      { id: "f_title", name: "任务名称", type: "text" },
      { id: "f_status", name: "状态", type: "select", options: ["待办", "进行中", "已完成"] },
      { id: "f_score", name: "优先级分", type: "number" },
      { id: "f_done", name: "完成", type: "checkbox" },
      { id: "f_due", name: "截止日期", type: "date" },
      { id: "f_link", name: "文档链接", type: "url" },
    ],
    views: [
      { id: "v_grid", name: "表格", match: "all", filters: [], sorts: [] },
      { id: "v_board", name: "看板", match: "all", filters: [], sorts: [], layout: { type: "board", fieldId: "f_status" } },
    ],
    records: [
      {
        id: "r1",
        cells: {
          f_title: "接入 Teable Canvas Grid",
          f_status: "进行中",
          f_score: 95,
          f_done: false,
          f_due: "2026-12-25",
          f_link: "https://teable.ai",
        },
      },
      {
        id: "r2",
        cells: {
          f_title: "完善看板与日历视图",
          f_status: "待办",
          f_score: 80,
          f_done: false,
          f_due: "2026-12-28",
          f_link: "https://example.com",
        },
      },
      {
        id: "r3",
        cells: {
          f_title: "暗黑模式视觉适配",
          f_status: "已完成",
          f_score: 90,
          f_done: true,
          f_due: "2026-12-20",
          f_link: "",
        },
      },
    ],
  };

  const created = await page.request.post("/api/v1/memos", {
    data: {
      notebookId,
      title,
      contentMarkdown: serializeTableDocument(initialDoc),
    },
  });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    const noteItem = page.locator(`article[data-memo-id="${memo.id}"] button`).first();
    await expect(noteItem).toBeVisible();
    await noteItem.click();

    const gridContainer = page.getByTestId("teable-canvas-grid-container");
    await expect(gridContainer).toBeVisible();

    const canvas = gridContainer.locator("canvas").first();
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(300);
    expect(box!.height).toBeGreaterThan(150);

    // Read the rendered cell padding so a stale Canvas bitmap cannot pass on CSS changes alone.
    const background = (y: number) => canvas.evaluate((node: HTMLCanvasElement, y) => {
      const scale = node.width / node.clientWidth;
      const pixel = node.getContext("2d")!.getImageData(84 * scale, y * scale, 1, 1).data;
      return "#" + Array.from(pixel.slice(0, 3), n => n.toString(16).padStart(2, "0")).join("");
    }, y);
    const cellBackground = () => background(40);
    for (const dark of [false, true]) {
      const editor = await page.evaluate(dark => {
        const root = document.documentElement;
        root.classList.toggle("dark", dark);
        return getComputedStyle(root).getPropertyValue("--workspace-editor").trim();
      }, dark);
      await expect.poll(cellBackground).toBe(editor);
      const footer = () => background(box!.height - 20);
      const idle = await footer();
      await page.mouse.move(box!.x + 136, box!.y + box!.height - 20);
      const hover = await canvas.evaluate(node => {
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.fillStyle = getComputedStyle(node).getPropertyValue("--workspace-hover");
        ctx.fillRect(0, 0, 1, 1);
        return "#" + Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), n => n.toString(16).padStart(2, "0")).join("");
      });
      await expect.poll(footer).toBe(hover);
      await page.screenshot({ animations: "disabled", path: dark ? "/tmp/edgeever-teable-grid-dark.png" : "/tmp/edgeever-teable-grid-light.png" });
      await page.mouse.move(0, 0);
      await expect.poll(footer).toBe(idle);
    }
    await page.evaluate(() => document.documentElement.style.setProperty("--workspace-editor", "#273341"));
    await expect.poll(cellBackground).toBe("#273341");
    await page.evaluate(() => {
      document.documentElement.style.removeProperty("--workspace-editor");
      document.documentElement.classList.remove("dark");
    });

    // Double-click first data cell (column 0, row 0) to edit text via Teable inline editor.
    // Move pointer first so Teable's useMouse tracker registers the cell coordinates.
    // Row header width is ~80px (index + expand icon), header height is 34px, row height is 36px.
    const firstCellX = box!.x + 140;
    const firstCellY = box!.y + 34 + 18;
    await page.mouse.move(firstCellX, firstCellY);
    await page.waitForTimeout(80);
    await page.mouse.dblclick(firstCellX, firstCellY);

    const flushSync = async () => {
      await expect(page.getByText("已保存", { exact: true })).toBeVisible();
      await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
      });
    };

    const inlineInput = gridContainer.locator("textarea, input:not(.opacity-0)").first();
    await expect(inlineInput).toBeVisible();
    await inlineInput.fill("Teable Canvas 表格已跑通");
    await inlineInput.press("Enter");
    await page.waitForTimeout(1400);
    await flushSync();

    // Verify the edited value persists to the backend D1 API.
    await expect
      .poll(async () => {
        const resp = await page.request.get(`/api/v1/memos/${memo.id}`);
        if (!resp.ok()) return null;
        const payload = await resp.json();
        const parsed = parseTableDocument(payload.memo.contentMarkdown);
        return parsed?.records.find((r) => r.id === "r1")?.cells.f_title ?? null;
      })
      .toBe("Teable Canvas 表格已跑通");

    expect(pageErrors).toEqual([]);
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});
test("toolbar removes one filter or sort at a time and preserves the remaining rules", async ({ page }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const title = `Toolbar rules ${Date.now()}`;
  const table: TableDocument = {
    schemaVersion: 3,
    fields: [{ id: "name", name: "任务", type: "text" }, { id: "score", name: "分数", type: "number" }],
    records: [{ id: "record1", cells: { name: "任务一", score: 5 } }],
    views: [{
      id: "grid", name: "表格", match: "all",
      filters: [{ fieldId: "score", operator: "gt", value: 2 }, { fieldId: "score", operator: "lt", value: 9 }],
      sorts: [{ fieldId: "name", direction: "desc" }],
    }],
  };
  const response = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title, contentMarkdown: serializeTableDocument(table) },
  });
  expect(response.ok()).toBeTruthy();
  const { memo } = await response.json();
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    await page.locator(`article[data-memo-id="${memo.id}"] button`).first().click();
    const grid = page.getByTestId("table-toolbar");
    const remove = (name: RegExp) => grid.getByRole("button", { name });
    await remove(/移除规则 筛选 分数 .*2$/).click();
    await expect(remove(/移除规则 筛选 分数 .*9$/)).toBeVisible();
    await remove(/移除规则 排序 任务/).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(remove(/移除规则/)).toHaveCount(1);
    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
    await expect.poll(async () => {
      const result = await (await page.request.get(`/api/v1/memos/${memo.id}`)).json();
      const doc = parseTableDocument(result.memo.contentMarkdown);
      return doc && "views" in doc ? doc.views[0] : null;
    }).toMatchObject({ filters: [{ fieldId: "score", operator: "lt", value: 9 }], sorts: [] });
    await remove(/移除规则/).click();
    await expect(remove(/移除规则/)).toHaveCount(0);
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});
test("configure quick and advanced table automations and trigger from Canvas", async ({ page }) => {
  test.setTimeout(95_000);
  page.setDefaultTimeout(12_000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 3,
    fields: [
      { id: "task", name: "任务", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["待处理", "进行中", "已完成"] },
      { id: "doneAt", name: "完成时间", type: "datetime" },
    ],
    records: [
      { id: "r1", cells: { task: "评审自动化配置", status: "待处理", doneAt: "" } },
    ],
    views: [{ id: "grid", name: "任务清单", match: "all", filters: [], sorts: [] }],
  };
  const created = await page.request.post("/api/v1/memos", {
    data: {
      notebookId: notebooks[0].id,
      title: `规则配置验收 ${Date.now()}`,
      contentMarkdown: serializeTableDocument(table),
      contentJson: markdownToDoc(tableFallbackMarkdown(table)),
    },
  });
  expect(created.status()).toBe(201);
  const { memo } = await created.json();
  const path = `/api/v1/memos/${memo.id}`;

  try {
    await page.goto(`/notes/${memo.id}`);
    const dialog = page.getByRole("dialog");

    // 1. Open automation dialog and verify empty state + template cards
    await page.getByRole("button", { name: "自动化", exact: true }).click();
    await expect(dialog.getByText("暂无自动化规则")).toBeVisible();
    await expect(dialog.getByRole("button", { name: /状态变更自动记录时间/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /自定义条件与动作/ })).toBeVisible();

    // 2. Add quick rule via footer button and verify simple ↔ advanced switching
    await dialog.getByRole("button", { name: "新增规则" }).click();
    await expect(dialog.getByLabel("触发条件")).toContainText("状态");
    await expect(dialog.getByLabel("变为")).toContainText("已完成");
    await expect(dialog.getByLabel("设置字段值")).toContainText("完成时间");

    await dialog.getByRole("button", { name: "高级编辑" }).click();
    await expect(dialog.getByLabel("表达式").last()).toContainText("触发时间");
    await expect(dialog.getByRole("button", { name: "简化视图" })).toBeVisible();
    await dialog.getByRole("button", { name: "简化视图" }).click();
    await expect(dialog.getByRole("button", { name: "高级编辑" })).toBeVisible();

    // 3. Add an advanced rule, verify incomplete-action hint + variable action + condition toggle, then remove it
    await dialog.getByRole("button", { name: "高级规则" }).click();
    await expect(dialog.getByText("无附加条件，触发时始终执行")).toBeVisible();
    await expect(dialog.getByText("请至少添加一个执行动作，规则才可生效。")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "应用" })).toBeDisabled();

    await dialog.getByRole("button", { name: "添加条件" }).click();
    await expect(dialog.getByRole("button", { name: "不限条件" })).toBeVisible();
    await dialog.getByRole("button", { name: "设置变量" }).click();
    await expect(dialog.getByLabel("变量")).toBeVisible();
    await dialog.getByRole("button", { name: "删除" }).nth(1).click();
    await expect(dialog.getByRole("button", { name: "应用" })).toBeEnabled();

    // 4. Apply rule and confirm persistence + toolbar badge count
    await dialog.getByRole("button", { name: "应用" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: /^自动化\s*1$/ })).toBeVisible();

    // 5. Trigger automation by changing status to 已完成, then inspect TableHistoryDialog
    const canvas = page.getByTestId("teable-canvas-grid-container").locator("canvas").first();
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 300, box.y + 52);
    await page.waitForTimeout(100);
    await page.mouse.dblclick(box.x + 300, box.y + 52);
    await page.getByRole("option", { name: "已完成" }).click();
    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
    await expect.poll(async () => {
      const res = await (await page.request.get(path)).json();
      const doc = parseTableDocument(res.memo.contentMarkdown);
      return {
        rules: doc?.rules?.length ?? 0,
        status: doc?.records[0]?.cells.status ?? "",
        hasStamp: Boolean(doc?.records[0]?.cells.doneAt),
      };
    }, { timeout: 55_000 }).toEqual({ rules: 1, status: "已完成", hasStamp: true });
  } finally {
    await page.request.delete(path);
    await page.request.delete(`${path}?permanent=1`);
  }
});

test("edit linked records, refresh the relation and preserve the lookup definition", async ({ page, browser, baseURL }) => {
  test.setTimeout(95000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const ids: string[] = [];
  const create = async (title: string, fields: object[], records: object[]) => {
    const raw = { schemaVersion: 4, fields, records, views: [{ id: "grid", name: "表格", match: "all", filters: [], sorts: [] }] };
    const contentMarkdown = serializeTableDocument(raw as TableDocument);
    const response = await page.request.post("/api/v1/memos", { data: { notebookId: notebooks[0].id, title, contentMarkdown } });
    expect(response.ok()).toBeTruthy();
    const { memo } = await response.json();
    ids.push(memo.id);
    return memo;
  };
  try {
    const target = await create("供应商", [{ id: "name", name: "名称", type: "text" }, { id: "city", name: "城市", type: "text" }], [
      { id: "a", cells: { name: "一号供应商", city: "杭州" } }, { id: "b", cells: { name: "二号供应商", city: "上海" } },
      { id: "c", cells: { name: "二号供应商", city: "广州" } },
    ]);
    const memo = await create("采购计划", [
      { id: "vendor", name: "供应商", type: "link", link: { targetMemoId: target.id, displayFieldId: "name" } },
      { id: "city", name: "所在地", type: "lookup", lookup: { relationFieldId: "vendor", targetFieldId: "city" } },
    ], [{ id: "purchase", cells: { vendor: ["a"], city: null } }]);
    await page.goto("/notes/" + memo.id);
    const grid = page.getByTestId("teable-canvas-grid-container");
    const canvas = grid.locator("canvas").first();
    await expect(canvas).toBeVisible();
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 125, box.y + 52);
    await page.waitForTimeout(600);
    await page.mouse.dblclick(box.x + 125, box.y + 52);
    await expect(page.getByRole("option", { name: /二号供应商/ })).toHaveCount(2);
    await page.getByPlaceholder("搜索关联记录").fill("上海");
    await expect(page.getByRole("option", { name: /二号供应商/ })).toHaveCount(1);
    await page.getByRole("option", { name: /二号供应商.*上海/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
    await expect.poll(async () => {
      const { memo: saved } = await (await page.request.get("/api/v1/memos/" + memo.id)).json();
      return parseTableDocument(saved.contentMarkdown)?.records[0]?.cells;
    }).toMatchObject({ vendor: ["a", "b"], city: null });
    const lookup = async (expected: string) => {
      await page.mouse.move(box.x + 300, box.y + 52);
      await page.mouse.click(box.x + 300, box.y + 52);
      await expect.poll(() => page.evaluate(() => {
        const clipboardData = new DataTransfer();
        document.activeElement?.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData }));
        return clipboardData.getData("text/plain");
      })).toBe(expected);
    };
    await lookup("杭州, 上海");
    const source = await browser.newPage({ baseURL, locale: "zh-CN", storageState: await page.context().storageState() });
    try {
      await source.goto("/notes/" + target.id);
      const sourceGrid = source.getByTestId("teable-canvas-grid-container");
      await expect(sourceGrid.locator("canvas").first()).toBeVisible();
      const sourceBox = (await sourceGrid.boundingBox())!;
      await source.mouse.move(sourceBox.x + 310, sourceBox.y + 88);
      await source.mouse.dblclick(sourceBox.x + 310, sourceBox.y + 88);
      const edit = sourceGrid.locator("textarea, input:not(.opacity-0)").first();
      await expect(edit).toHaveValue("上海");
      await edit.fill("南京");
      const saved = source.waitForResponse(response => response.request().method() === "PATCH"
        && new URL(response.url()).pathname === "/api/v1/memos/" + target.id, { timeout: 55000 });
      await sourceGrid.click({ position: { x: 160, y: 52 } });
      await expect(source.getByRole("button", { name: "撤销上次记录修改" })).toBeVisible();
      await expect(source.getByText("已保存", { exact: true })).toBeVisible();
      await source.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
      expect((await saved).ok()).toBeTruthy();
      const { memo: changed } = await (await source.request.get("/api/v1/memos/" + target.id)).json();
      expect(parseTableDocument(changed.contentMarkdown)?.records[1]?.cells.city).toBe("南京");
    } finally { await source.close(); }
    await page.bringToFront();
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await lookup("杭州, 南京");
    const persisted = await (await page.request.get("/api/v1/memos/" + memo.id)).json();
    expect(parseTableDocument(persisted.memo.contentMarkdown)?.records[0]?.cells.city).toBeNull();
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: ids } });
  }
});

test("Canvas header selection, inline rename, nested type picker, insertion and bulk hide", async ({ page }) => {
  test.setTimeout(85000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const doc: TableDocument = {
    schemaVersion: 3,
    fields: [{ id: "task", name: "任务", type: "text" }, { id: "cost", name: "成本", type: "number" },
      { id: "stage", name: "阶段", type: "select", options: ["计划中", "完成"] }],
    records: [{ id: "row", cells: { task: "调研", cost: 1, stage: "计划中" } }],
    views: [{ id: "view", name: "表格", match: "all", filters: [], sorts: [] }],
  };
  const response = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title: "字段菜单测试", contentMarkdown: serializeTableDocument(doc) },
  });
  expect(response.ok()).toBeTruthy();
  const { memo } = await response.json();
  try {
    await page.goto("/notes/" + memo.id);
    const canvas = page.getByTestId("teable-canvas-grid-container").locator("canvas").first();
    await expect(canvas).toBeVisible();
    const header = async (x: number, action: "click" | "double" | "right" = "click") => {
      const box = (await canvas.boundingBox())!;
      const point = [box.x + x, box.y + 17] as const;
      await page.mouse.move(...point);
      await page.waitForTimeout(90);
      await page.mouse.click(...point, { clickCount: action === "double" ? 2 : 1, button: action === "right" ? "right" : "left" });
    };
    const name = page.getByRole("textbox", { name: "字段名", exact: true });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await header(130);
    await expect(name).toHaveCount(0);
    await header(130, "double");
    await expect(name).toBeFocused();
    await name.fill("取消重命名");
    await name.press("Escape");
    await expect(name).toHaveCount(0);
    await header(130, "right");
    await expect(name).toHaveValue("任务");
    await name.fill("事项");
    await name.press("Enter");
    await expect(name).toHaveCount(0);
    await header(130, "right");
    await expect(name).toHaveValue("事项");
    await button("更改类型").click();
    const search = page.getByPlaceholder("搜索字段类型");
    await search.fill("多选");
    await expect(page.getByRole("option", { name: "多选", exact: true })).toBeVisible();
    await search.press("Escape");
    await expect(search).toHaveCount(0);
    await expect(name).toBeVisible();
    await button("向右插入列").click();
    await name.fill("负责人");
    await button("应用").click();
    await expect(name).toHaveCount(0);
    await header(305, "double");
    await expect(name).toHaveValue("负责人");
    await name.press("Escape");
    await header(130);
    await page.keyboard.down("Shift");
    await header(305);
    await page.keyboard.up("Shift");
    await header(130, "right");
    await button("隐藏 2 列").click();
    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
    await expect.poll(async () => {
      const result = await (await page.request.get("/api/v1/memos/" + memo.id)).json();
      const saved = parseTableDocument(result.memo.contentMarkdown);
      if (!saved || !("views" in saved)) return [];
      return saved.views[0]!.columns?.filter(c => c.hidden).map(c => saved.fields.find(f => f.id === c.fieldId)?.name);
    }).toEqual(["事项", "负责人"]);
    expect(errors).toEqual([]);
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

test("Canvas arrow opens quick settings, + creates a field and statistics stay inline", async ({ page }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const doc: TableDocument = {
    schemaVersion: 3,
    fields: [{ id: "stage", name: "阶段", type: "select", options: ["计划中", "完成"] },
      { id: "amount", name: "金额", type: "number" }],
    records: [{ id: "row", cells: { amount: 12, stage: "计划中" } }],
    views: [{ id: "view", name: "表格", match: "all", filters: [], sorts: [] }],
  };
  const { memo } = await (await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title: "快速设置", contentMarkdown: serializeTableDocument(doc) },
  })).json();
  try {
    await page.goto("/notes/" + memo.id);
    const canvas = page.getByTestId("teable-canvas-grid-container").locator("canvas").first();
    await expect(canvas).toBeVisible();
    const box = (await canvas.boundingBox())!;
    const click = async (x: number, y = 17) => {
      await page.mouse.move(box.x + x, box.y + y);
      await page.waitForTimeout(80);
      await page.mouse.click(box.x + x, box.y + y);
    };
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await click(241);
    await button("编辑字段").click();
    const option = page.getByRole("textbox", { name: "添加选项", exact: true });
    await option.fill("推迟");
    await option.press("Enter");
    await expect(page.getByText("推迟", { exact: true })).toBeVisible();
    await page.getByRole("switch", { name: "记录变更历史" }).click();
    await expect(page.getByRole("switch", { name: "记录变更历史" })).toBeChecked();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await click(449);
    await page.getByRole("textbox", { name: "字段名" }).fill("标签");
    await button("文本").click();
    await page.getByRole("option", { name: "多选", exact: true }).click();
    await button("应用").click();
    await expect(page.getByRole("textbox", { name: "字段名" })).toHaveCount(0);
    await click(305, box.height - 15);
    await button("总计行数").click();
    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
    await expect.poll(async () => {
      const result = await (await page.request.get("/api/v1/memos/" + memo.id)).json();
      const saved = parseTableDocument(result.memo.contentMarkdown);
      if (!saved || !("views" in saved)) return null;
      return [saved.fields[0]?.options, saved.fields[0]?.trackHistory, saved.fields[2]?.type,
        saved.views[0]?.columns?.find(c => c.fieldId === "amount")?.summary];
    }).toEqual([["计划中", "完成", "推迟"], true, "multiSelect", "countAll"]);
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

test.describe("Canvas touch menus", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("tap opens a field menu and the type picker fits the viewport", async ({ page }) => {
    const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
    const doc: TableDocument = {
      schemaVersion: 3,
      fields: [{ id: "task", name: "任务", type: "text" }],
      records: [{ id: "row", cells: { task: "调研" } }],
      views: [{ id: "view", name: "表格", match: "all", filters: [], sorts: [] }],
    };
    const { memo } = await (await page.request.post("/api/v1/memos", {
      data: { notebookId: notebooks[0].id, title: "触屏列菜单测试", contentMarkdown: serializeTableDocument(doc) },
    })).json();
    try {
      await page.goto("/notes/" + memo.id);
      const canvas = page.getByTestId("teable-canvas-grid-container").locator("canvas").first();
      await expect(canvas).toBeVisible();
      await canvas.tap({ position: { x: 110, y: 16 }, force: true });
      await page.getByRole("button", { name: "更改类型", exact: true }).tap();
      const picker = page.getByRole("dialog", { name: "更改类型", exact: true });
      await expect(picker).toBeInViewport({ ratio: 1 });
      await expect(page.getByPlaceholder("搜索字段类型")).not.toBeFocused();
      await page.getByRole("option", { name: "数字", exact: true }).tap();
      await expect(page.getByRole("button", { name: "应用", exact: true })).toBeInViewport();
    } finally {
      await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
    }
  });
});
