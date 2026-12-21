import { canvasDriver } from "./canvas-driver";
import { expect, test } from "@playwright/test";
import {
  markdownToDoc,
  parseTableDocument,
  serializeTableDocument,
  tableFallbackMarkdown,
  type TableDocument,
} from "@edgeever/shared";

test("configure quick and advanced table automations and inspect record activity timeline", async ({ page }) => {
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
    const driver = canvasDriver(page);
    await driver.ready();
    await expect.poll(async () => (await driver.read(path)).rules?.length).toBe(1);
    await driver.cell("status", "r1");
    await page.getByRole("option", { name: "已完成" }).click();
    await expect.poll(async () => (await driver.read(path)).records[0]?.cells.doneAt).toMatch(/T.*Z$/);
    await driver.cell("task", "r1", "right");
    await page.getByRole("dialog").getByRole("button", { name: "活动" }).click();
    await expect(dialog.getByRole("heading", { name: /活动/ })).toBeVisible();
    await expect(dialog.getByText("自动化", { exact: true })).toBeVisible();
    await expect(dialog.getByText("用户", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/T\d\d:\d\d:\d\d.*Z/)).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "更多操作" })).toBeVisible();
    await dialog.getByRole("button", { name: "关闭" }).last().click();
    await expect(dialog).toBeHidden();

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
