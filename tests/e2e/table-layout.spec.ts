import { canvasDriver } from "./canvas-driver";
import type { Locator } from "@playwright/test";

async function choose(trigger: Locator, name: string) {
  await trigger.click();
  await trigger.page().getByRole("option", { name, exact: true }).click();
}

import { test, expect } from "@playwright/test";
import { parseTableDocument, serializeTableDocument, type TableDocument } from "@edgeever/shared";
import { E2E_STORAGE_STATE_PATH } from "./global-setup";

test("desktop board stays read-only until the conflict draft is resolved", async ({ page }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const title = `桌面看板 ${Date.now()}`;
  const board = (status: string) => serializeTableDocument({
    schemaVersion: 3,
    fields: [{ id: "name", name: "任务", type: "text" }, { id: "status", name: "状态", type: "select", options: ["返工", "已完成"] }],
    views: [{ id: "board", name: "交付看板", match: "all", filters: [], sorts: [], layout: { type: "board", fieldId: "status" } }],
    records: [{ id: "row", cells: { name: "确认交付", status } }],
  });
  const created = await page.request.post("/api/v1/memos", { data: { notebookId: notebooks[0].id, title, contentMarkdown: board("已完成") } });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    const item = page.locator(`article[data-memo-id="${memo.id}"] button`).first();
    await expect(item).toBeVisible();
    await page.evaluate(id => {
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      let draft: string | null = null;
      Object.assign(window, {
        supplyDraft: (markdown: string | null) => {
          draft = markdown;
          release();
          window.dispatchEvent(new CustomEvent("edgeever:sync-completed"));
        },
        edgeeverDesktop: { isAvailable: true, syncScheduledTasks: async () => {}, setAccountScope: async () => {}, onCommand: () => () => {}, onImportMarkdown: () => () => {},
          recordRendererError: async (error: { message: string }) => console.error(error.message),
          sidecarRequest: async (method: string) => {
          if (method !== "sync.outbox.list") throw new Error(method);
          await pending;
          return { items: draft === null ? [] : [{ entityId: id, kind: "memo.update", status: "conflict", payload: { contentMarkdown: draft } }] };
        } },
      });
    }, memo.id);
    const supply = (value: string | null) => page.evaluate(markdown => Reflect.get(window, "supplyDraft")(markdown), value);
    await item.click();
    const status = page.getByLabel("确认交付 · 状态");
    await expect(page.getByRole("region", { name: "已完成" }).getByText("确认交付")).toBeVisible();
    await expect(status).toHaveCount(0);
    await supply("invalid table");
    await expect(page.getByRole("alert").filter({ hasText: "无法读取" })).toBeVisible();
    await expect(status).toHaveCount(0);
    await supply(board("返工"));
    await expect(page.getByRole("alert").filter({ hasText: "同步冲突" })).toBeVisible();
    await expect(page.getByRole("region", { name: "返工" }).getByText("确认交付")).toBeVisible();
    await expect(status).toHaveCount(0);
    await supply(null);
    await expect(status).toHaveText("已完成");
    await expect(status).toBeEnabled();
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

test("two browsers retain the winning board timestamp and surface the offline conflict", async ({ page, browser, baseURL }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const title = `双端看板 ${Date.now()}`;
  const table: TableDocument = {
    schemaVersion: 3,
    fields: [
      { id: "name", name: "任务", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["待处理", "返工", "已完成"] },
      { id: "stamp", name: "变更时间", type: "datetime" },
    ],
    views: [{ id: "board", name: "交付看板", match: "all", filters: [], sorts: [], layout: { type: "board", fieldId: "status" } }],
    records: [{ id: "row", cells: { name: "确认交付", status: "待处理", stamp: "" } }],
    rules: [{ trigger: { field: "status" }, condition: true, actions: [{ field: "stamp", value: { triggerTime: true } }] }],
  };
  const other = await browser.newContext({ baseURL, locale: "zh-CN", storageState: E2E_STORAGE_STATE_PATH });
  const second = await other.newPage();
  const created = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title, contentMarkdown: serializeTableDocument(table),
  } });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  const queued = (client: typeof page) => client.evaluate(async id => {
    const path = "/src/lib/local-db.ts";
    const { localDb } = await import(path);
    return localDb.syncQueue.get(`memo.update:${id}`);
  }, memo.id);
  const saved = async () => {
    const response = await page.request.get(`/api/v1/memos/${memo.id}`);
    return parseTableDocument((await response.json()).memo.contentMarkdown)?.records[0]?.cells;
  };
  try {
    await Promise.all([page, second].map(async client => {
      await client.goto("/");
      await client.getByRole("button", { name: "全部笔记", exact: true }).click();
      await client.getByPlaceholder("搜索笔记").fill(title);
      await client.locator(`article[data-memo-id="${memo.id}"] button`).first().click();
      await expect(client.getByLabel("确认交付 · 状态")).toHaveText("待处理");
      await client.context().setOffline(true);
    }));
    await choose(second.getByLabel("确认交付 · 状态"), "返工");
    await expect.poll(async () => (await queued(second))?.status).toBe("pending");
    await choose(page.getByLabel("确认交付 · 状态"), "已完成");
    await expect.poll(async () => (await queued(page))?.status).toBe("pending");
    await page.context().setOffline(false);
    await expect.poll(saved).toMatchObject({ status: "已完成", stamp: expect.stringMatching(/T.*Z$/) });
    const winner = await saved();
    await expect(second.getByText(/冲突/)).toHaveCount(0);
    await other.setOffline(false);
    await expect.poll(async () => (await queued(second))?.status).toBe("conflict");
    expect(parseTableDocument((await queued(second)).payload.contentMarkdown)?.records[0]?.cells.status).toBe("返工");
    await expect(second.getByRole("alert").filter({ hasText: "同步冲突" })).toBeVisible();
    await expect(second.getByRole("region", { name: "返工" }).getByText("确认交付")).toBeVisible();
    const adopt = second.getByRole("button", { name: "采用云端版本" });
    second.once("dialog", dialog => dialog.dismiss());
    await adopt.click();
    expect((await queued(second)).status).toBe("conflict");
    await expect(adopt).toBeVisible();
    second.once("dialog", dialog => dialog.accept());
    await adopt.click();
    await expect(adopt).toBeHidden();
    await expect.poll(() => queued(second)).toBeUndefined();
    await expect(second.getByLabel("确认交付 · 状态")).toHaveText("已完成");
    expect(await saved()).toEqual(winner);
  } finally {
    await other.close();
    await page.context().setOffline(false);
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

for (const { version, offlineUpgrade, name } of [
  { version: 2, offlineUpgrade: false, name: "a named v2 table syncs a formula upgrade while continuously online" },
  { version: 2, offlineUpgrade: true, name: "a named v2 table blocks offline upgrades and allows retry after reconnect" },
  { version: 3, offlineUpgrade: false, name: "board drag persists the status and automation timestamp together" },
] as const) test(name, async ({ page }) => {
  // These flows cover deferred uploads or a full series of picker, formula and drag interactions.
  test.slow();
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: version,
    fields: [
      { id: "name", name: "任务", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["待处理", "已完成"] },
      ...(version === 3 ? [{ id: "stamp", name: "完成时间", type: "datetime" as const }] : []),
      { id: "due", name: "截止日期", type: "date" },
      { id: "summary", name: "进度摘要", type: "select", options: ["待处理", "已完成"] },
    ],
    views: [{ id: "grid", name: "任务清单", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { name: "确认交付", status: "待处理", ...(version === 3 && { stamp: "" }), due: "", summary: "" } }],
  };
  const title = `看板验收 ${Date.now()}`;
  const created = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title, contentMarkdown: serializeTableDocument(table),
  } });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  try {
    await page.goto("/");
    const openTable = async () => {
      await expect(page.getByRole("button", { name: /^(当前|切换到 ).*条笔记/ }).first()).toBeVisible();
      await page.getByRole("button", { name: "全部笔记", exact: true }).click();
      await expect(page.getByRole("button", { name: /^当前：.*条笔记/ })).toHaveCount(0);
      await page.getByPlaceholder("搜索笔记").fill(title);
      const item = page.locator(`article[data-memo-id="${memo.id}"] button`).first();
      await expect(item).toBeVisible();
      await item.click();
    };
    await page.setViewportSize({ width: 1800, height: 900 });
    await openTable();
    const d = canvasDriver(page);
    await d.ready();
    await expect(page.getByRole("button", { name: "新建视图" })).toBeVisible();
    const dialog = page.getByRole("dialog");
    if (version === 3) {
      const dueButton = page.getByRole("button", { name: "截止日期", exact: true });
      await d.cell("due", 0);
      await expect(dialog.getByRole("grid")).toBeInViewport({ ratio: 1 });
      const light = await dialog.evaluate(node => getComputedStyle(node).backgroundColor);
      await page.evaluate(() => document.documentElement.classList.add("dark"));
      await expect.poll(() => dialog.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(light);
      await expect(dialog.getByRole("grid")).toBeInViewport({ ratio: 1 });
      await page.evaluate(() => document.documentElement.classList.remove("dark"));
      await dialog.getByRole("button", { name: "明天" }).click();
      await d.cell("due", 0);
      await expect(dueButton).toHaveAttribute("data-value", /^\d{4}-\d{2}-\d{2}$/);
      await dialog.getByRole("button", { name: "清除" }).click();
      await d.cell("due", 0);
      await expect(dueButton).toHaveAttribute("data-value", "");
      const stamp = page.getByRole("button", { name: "完成时间", exact: true });
      await page.keyboard.press("Escape");
      await d.cell("stamp", 0);
      await choose(dialog.getByLabel("小时"), "09");
      await choose(dialog.getByLabel("分钟"), "35");
      await dialog.getByRole("button", { name: "应用" }).click();
      await d.cell("stamp", 0);
      await expect(stamp).toContainText("09:35");
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await page.getByRole("button", { name: "撤销上次记录修改" }).click();
      await d.cell("stamp", 0);
      await expect(stamp).toHaveAttribute("data-value", "");
      await page.keyboard.press("Escape");
    }
    await page.getByRole("button", { name: /^自动化/ }).click();
    await dialog.getByRole("button", { name: "应用" }).click();
    await expect(dialog).toBeHidden();
    const unchanged = await (await page.request.get(`/api/v1/memos/${memo.id}`)).json();
    expect(unchanged.memo.revision).toBe(memo.revision);
    expect(parseTableDocument(unchanged.memo.contentMarkdown)?.schemaVersion).toBe(version);
    await d.header("summary", "编辑字段");
    await expect(page.getByText("单选", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await d.button("更改类型").click();
    await page.getByRole("option", { name: "公式", exact: true }).click();
    await expect(page.getByLabel("字段名", { exact: true })).toHaveValue("进度摘要");
    const formula = page.locator(".cm-content");
    await formula.fill('FIELD("状态")');
    if (version === 2 && !offlineUpgrade) {
      await expect(formula).toHaveText('FIELD("状态")');
      await formula.fill('globalThis.fetch("/")');
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(page.getByRole("button", { name: "应用" })).toBeDisabled();
      await formula.fill('FIELD("状态")');
      await expect(page.getByRole("alert")).toHaveCount(0);
    }
    if (version === 2) {
      if (offlineUpgrade) {
        await page.context().setOffline(true);
        await page.getByRole("button", { name: "应用" }).click();
        await expect(page.getByRole("alert")).toContainText("连接实例");
        await page.context().setOffline(false);
      }
      const upload = page.waitForResponse(response => response.request().method() === "PATCH"
        && new URL(response.url()).pathname === `/api/v1/memos/${memo.id}`);
      await page.getByRole("button", { name: "应用" }).click();
      await expect(formula).toBeHidden();
      await expect(page.getByText("已保存", { exact: true })).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
      expect((await upload).ok()).toBeTruthy();
      const saved = await (await page.request.get(`/api/v1/memos/${memo.id}`)).json();
      expect(parseTableDocument(saved.memo.contentMarkdown)).toMatchObject({
        ...table, schemaVersion: 4, computed: { summary: { field: "status" } },
      });
      return;
    }
    await page.getByRole("button", { name: "应用" }).click();
    await expect(formula).toBeHidden();
    await page.getByRole("button", { name: /^自动化/ }).click();
    await dialog.getByRole("button", { name: "新增规则" }).click();
    await expect(dialog.getByLabel("触发条件")).toContainText("状态");
    await expect(dialog.getByLabel("变为")).toContainText("已完成");
    await expect(dialog.getByLabel("设置字段值")).toContainText("完成时间");
    await dialog.getByRole("button", { name: "高级编辑" }).click();
    await expect(dialog.getByLabel("表达式").last()).toContainText("触发时间");
    await dialog.getByRole("button", { name: "应用" }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "新建视图" }).click();
    await expect(dialog.getByRole("button", { name: "表格" })).toBeVisible();
    await dialog.getByRole("button", { name: "看板" }).click();
    // 进度摘要 is computed, so 状态 is the only eligible select field and one-click creates the board view directly.
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "看板", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "视图操作" }).click();
    await page.getByRole("menuitem", { name: "重命名视图" }).click();
    await dialog.getByRole("textbox").fill("交付看板");
    await dialog.getByRole("button", { name: "应用" }).click();
    await expect(dialog).toBeHidden();
    const card = page.locator("article[draggable=true]").filter({ hasText: "确认交付" });
    const done = page.locator("section").filter({ has: page.getByRole("heading", { name: /^已完成/ }) }).last();
    await page.context().setOffline(true);
    await card.getByText("确认交付", { exact: true }).dragTo(done);
    await page.getByRole("button", { name: "撤销上次记录修改" }).click();
    await expect(card.getByRole("combobox")).toHaveText("待处理");
    await page.getByRole("button", { name: "任务清单", exact: true }).click();
    await d.cell("stamp", 0);
    await expect(d.button("完成时间")).toHaveAttribute("data-value", "");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "交付看板", exact: true }).click();
    await card.getByText("确认交付", { exact: true }).dragTo(done);
    await expect(done.getByText("确认交付")).toBeVisible();
    await page.getByRole("button", { name: "新建视图" }).click();
    await dialog.getByRole("button", { name: "日历" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "日历", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: "未排期" }).getByText("确认交付")).toBeVisible();
    const calendar = page.getByRole("region", { name: "日历", exact: true });
    const nextMonth = page.getByRole("button", { name: "下个月" });
    await page.setViewportSize({ width: 1280, height: 800 });
    const initialPosition = await nextMonth.boundingBox();
    const horizontalOffset = await calendar.evaluate(grid => {
      grid.scrollLeft = grid.scrollWidth;
      return grid.scrollLeft;
    });
    expect(horizontalOffset).toBeGreaterThan(0);
    await expect(nextMonth).toBeInViewport();
    expect(await nextMonth.boundingBox()).toEqual(initialPosition);
    await calendar.evaluate(grid => { grid.scrollLeft = 0; });
    const due = await page.evaluate(() => {
      const today = new Date();
      return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-21`;
    });
    const day = page.getByRole("region", { name: due });
    await card.getByText("确认交付", { exact: true }).dragTo(day);
    await expect(day.getByText("确认交付")).toBeVisible();
    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
    await page.context().setOffline(false);
    const savedCells = async () => {
      const response = await page.request.get(`/api/v1/memos/${memo.id}`);
      return parseTableDocument((await response.json()).memo.contentMarkdown)?.records[0]?.cells;
    };
    await expect.poll(savedCells).toMatchObject({ status: "已完成", due, stamp: expect.stringMatching(/T.*Z$/) });
    const saved = await savedCells();
    await page.reload();
    await openTable();
    await expect(day.getByText("确认交付")).toBeVisible();
    await page.getByRole("button", { name: "交付看板", exact: true }).click();
    await expect(done.getByText("确认交付")).toBeVisible();
    for (const width of [1024, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      const switchView = async (name: string) => {
        const tab = page.getByRole("button", { name, exact: true });
        await tab.scrollIntoViewIfNeeded();
        await expect(tab).toBeInViewport({ ratio: 1 });
        await tab.click();
      };
      const status = card.getByRole("combobox");
      await status.scrollIntoViewIfNeeded();
      await expect(status).toBeInViewport({ ratio: 1 });
      await expect(status).toHaveText("已完成");
      await switchView("任务清单");
      await d.cell("name", 0, "right");
      await d.button("查看/编辑记录详情").click();
      const timestamp = dialog.getByRole("button", { name: "完成时间", exact: true });
      await timestamp.scrollIntoViewIfNeeded();
      await expect(timestamp).toBeInViewport({ ratio: 1 });
      await expect(timestamp).not.toHaveAttribute("data-value", "");
      await dialog.getByRole("button", { name: "关闭", exact: true }).click();
      await expect(page.getByRole("button", { name: "更多表操作", exact: true })).toBeInViewport({ ratio: 1 });
      await switchView("交付看板");
    }
    expect(await savedCells()).toEqual(saved);
  } finally {
    await page.context().setOffline(false);
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

test("v4 persists tracked edits, formula column renames and cleanup after reload", async ({ page }) => {
  test.slow();
  const version = 3;
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: version,
    fields: [
      { id: "name", name: "任务", type: "text" },
      { id: "status", name: "状态", type: "select", options: ["待处理", "已完成"] },
      ...(version === 3 ? [{ id: "stamp", name: "完成时间", type: "datetime" as const }] : []),
      { id: "due", name: "截止日期", type: "date" },
      { id: "summary", name: "进度摘要", type: "select", options: ["待处理", "已完成"] },
    ],
    views: [{ id: "grid", name: "任务清单", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { name: "确认交付", status: "待处理", ...(version === 3 && { stamp: "" }), due: "", summary: "" } }],
  };
  const title = `看板验收 ${Date.now()}`;
  const created = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title, contentMarkdown: serializeTableDocument(table),
  } });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  try {
    await page.goto("/");
    const openTable = async () => {
      await expect(page.getByRole("button", { name: /^(当前|切换到 ).*条笔记/ }).first()).toBeVisible();
      await page.getByRole("button", { name: "全部笔记", exact: true }).click();
      await expect(page.getByRole("button", { name: /^当前：.*条笔记/ })).toHaveCount(0);
      await page.getByPlaceholder("搜索笔记").fill(title);
      const item = page.locator(`article[data-memo-id="${memo.id}"] button`).first();
      await expect(item).toBeVisible();
      await item.click();
    };
    await page.setViewportSize({ width: 1800, height: 900 });
    await openTable();
    const d = canvasDriver(page);
    await d.ready();
    await expect(page.getByRole("button", { name: "新建视图" })).toBeVisible();
    const dialog = page.getByRole("dialog");
    const saved = async () => parseTableDocument((await (await page.request.get(`/api/v1/memos/${memo.id}`)).json()).memo.contentMarkdown);
    const history = page.getByRole("button", { name: "活动", exact: true });
    await d.cell("name", 0, "right");
    await history.click();
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await page.keyboard.press("Escape");
    // Normal uploads are deferred by 30 seconds. Reconnecting flushes the same queue.
    const flush = async () => {
      await expect(page.getByText("已保存", { exact: true })).toBeVisible();
      await page.context().setOffline(true);
      await page.context().setOffline(false);
    };
    await d.cell("due", 0);
    await dialog.getByRole("button", { name: "明天" }).click();
    await flush();
    await expect.poll(async () => (await saved())?.history?.events.length).toBe(1);
    await expect.poll(async () => (await saved())?.schemaVersion).toBe(4);
    const addFormula = async (name: string) => {
      await d.header("summary", "向右插入列");
      await d.button("文本").click();
      await page.getByRole("option", { name: "公式", exact: true }).click();
      await page.getByLabel("字段名", { exact: true }).fill(name);
    };
    await addFormula("取消后不创建");
    await page.keyboard.press("Escape");
    await expect(d.grid).toHaveAttribute("aria-colcount", "5");
    await addFormula("修改次数");
    await expect(d.button("可视化")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByText("自定义函数")).toHaveCount(0);
    await page.locator(".cm-content").fill('CHANGE_COUNT("截止日期")');
    await page.getByRole("button", { name: "应用" }).click();
    await flush();
    await expect.poll(async () => (await saved())?.fields.at(-1)?.name).toBe("修改次数");
    await page.reload();
    await openTable();
    await d.header(5, "编辑字段");
    await expect(page.getByRole("button", { name: "公式", pressed: true })).toBeVisible();
    await expect(page.locator(".cm-content")).toHaveText('CHANGE_COUNT("截止日期")');
    await page.locator(".cm-content").fill("42");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await d.header(5, "编辑字段");
    await expect(page.getByRole("button", { name: "公式", pressed: true })).toBeVisible();
    await expect(page.getByLabel("字段名")).toHaveValue("修改次数");
    await expect(page.locator(".cm-content")).toHaveText('CHANGE_COUNT("截止日期")');
    await page.keyboard.press("Escape");
    await page.getByLabel("字段名").fill("日期变更次数");
    await page.getByLabel("字段名").press("Enter");
    await flush();
    await expect.poll(async () => (await saved())?.fields.at(-1)?.name).toBe("日期变更次数");
    const renamed = await saved();
    expect(renamed?.computed?.[renamed.fields.at(-1)!.id]).toEqual({ history: "CHANGE_COUNT", fieldId: "due" });
    await d.cell("name", 0, "right");
    await history.click();
    await choose(dialog.getByLabel("字段", { exact: true }), "截止日期");
    await dialog.getByText("更多操作", { exact: true }).click();
    page.once("dialog", prompt => prompt.accept());
    await page.getByRole("menuitem", { name: /清理历史/ }).click();
    await expect(dialog.getByText("暂无变更记录")).toBeVisible();
    await flush();
    await expect.poll(async () => (await saved())?.history?.deleted.length).toBe(1);
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

test("anonymous v4 form submission creates one tracked automation event and hides formulas", async ({ page, browser, baseURL }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const table: TableDocument = {
    schemaVersion: 4,
    fields: [{ id: "name", name: "Task", type: "text" }, { id: "state", name: "State", type: "text", trackHistory: true },
      { id: "summary", name: "Internal summary", type: "text" }],
    computed: { summary: { field: "name" } },
    rules: [{ trigger: "create", condition: true, actions: [{ field: "state", value: "received" }] }],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    history: { events: [], deleted: [] }, records: [],
  };
  const created = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "Form test", contentMarkdown: serializeTableDocument(table),
  } });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  const visitor = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const path = `/api/v1/memos/${memo.id}/form`;
  const settings = { enabled: true, passwordProtected: false, title: "Submit task", description: "", submitLabel: "Send task",
    fields: [{ fieldId: "name", required: true }, { fieldId: "summary", required: false }] };
  try {
    const published = await page.request.put(path, { data: settings });
    expect(published.ok()).toBeTruthy();
    const { form } = await published.json();
    const client = await visitor.newPage();
    await client.goto(`/form/${form.token}`);
    await client.getByLabel("Task", { exact: true }).fill("Collect feedback");
    await expect(client.getByText("Internal summary")).toHaveCount(0);
    const response = client.waitForResponse(r => r.url().endsWith("/submissions"));
    await client.getByRole("button", { name: "Send task" }).click();
    expect((await response).status()).toBe(201);
    const stored = parseTableDocument((await (await page.request.get(`/api/v1/memos/${memo.id}`)).json()).memo.contentMarkdown);
    expect(stored?.records).toHaveLength(1);
    expect(stored?.records[0].cells).toMatchObject({ name: "Collect feedback", state: "received" });
    expect(stored?.history?.events).toMatchObject([{ fieldId: "state", source: "automation", newValue: "received" }]);
  } finally {
    await visitor.close();
    await page.request.put(path, { data: { ...settings, enabled: false } });
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});
