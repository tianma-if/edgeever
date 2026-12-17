import { _electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseTableDocument, serializeTableDocument, type TableDocument } from "@edgeever/shared";

test("desktop reconnects and syncs a tracked board edit exactly once", async ({ page, baseURL }) => {
  test.skip(process.env.EDGE_EVER_TABLE_DESKTOP_TEST !== "1", "Requires a built Sidecar, desktop worker and Electron");
  test.slow();
  expect(baseURL).toBe("http://127.0.0.1:5173");
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const title = `双端看板 ${Date.now()}`;
  const table: TableDocument = {
    schemaVersion: 4, history: { events: [], deleted: [] },
    fields: [
      { id: "name", name: "任务", type: "text" },
      { id: "status", name: "状态", type: "select", trackHistory: true, options: ["待处理", "返工", "已完成"] },
      { id: "stamp", name: "变更时间", type: "datetime", trackHistory: true },
    ],
    views: [{ id: "board", name: "交付看板", match: "all", filters: [], sorts: [], layout: { type: "board", fieldId: "status" } }],
    records: [{ id: "row", cells: { name: "确认交付", status: "待处理", stamp: "" } }],
    rules: [{ trigger: { field: "status" }, condition: true, actions: [{ field: "stamp", value: { triggerTime: true } }] }],
  };
  const created = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title, contentMarkdown: serializeTableDocument(table),
  } });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  const profile = await mkdtemp(join(tmpdir(), "edgeever-table-"));
  let app;
  try {
    app = await _electron.launch({
      executablePath: createRequire(resolve("apps/desktop/package.json"))("electron"),
      args: [resolve("apps/desktop"), "--lang=zh-CN", "--user-data-dir=" + profile],
      env: { ...process.env, EDGE_EVER_API_URL: baseURL!, EDGE_EVER_DESKTOP_WEB_URL: baseURL! },
    });
    const client = await app.firstWindow();
    await expect.poll(() => client.evaluate(() => "edgeeverDesktop" in window && !!(window.edgeeverDesktop as { isAvailable?: boolean })?.isAvailable)).toBe(true);
    await client.getByRole("button", { name: "全部笔记", exact: true }).click({ timeout: 30000 });
    await client.getByPlaceholder("搜索笔记").fill(title);
    await client.locator(`article[data-memo-id="${memo.id}"] button`).first().click({ timeout: 30000 });
    const status = client.getByLabel("确认交付 · 状态");
    await expect(status).toHaveText("待处理");
    await client.context().setOffline(true);
    await status.click();
    await client.getByRole("option", { name: "返工", exact: true }).click();
    await expect(status).toHaveText("返工");
    await expect(client.getByText("已保存", { exact: true })).toBeVisible();
    const read = async () => parseTableDocument((await (await page.request.get(`/api/v1/memos/${memo.id}`)).json()).memo.contentMarkdown);
    expect((await read())?.records[0].cells.status).toBe("待处理");
    await client.context().setOffline(false);
    await expect.poll(async () => (await read())?.records[0].cells.status, { timeout: 45000 }).toBe("返工");
    const saved = await read();
    expect(saved?.history?.events.map(event => event.source).sort()).toEqual(["automation", "user"]);
    expect(new Set(saved?.history?.events.map(event => event.operationId)).size).toBe(1);
    expect(saved?.records[0].cells.stamp).toMatch(/T.*Z$/);
  } finally {
    await app?.close();
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
    await rm(profile, { recursive: true, force: true, maxRetries: 4 });
  }
});
