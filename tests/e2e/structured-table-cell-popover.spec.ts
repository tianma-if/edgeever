import { canvasDriver } from "./canvas-driver";
import { expect, test } from "@playwright/test";
import {
  markdownToDoc,
  parseTableDocument,
  serializeTableDocument,
  tableFallbackMarkdown,
  type LegacyTableDocument,
} from "@edgeever/shared";

test("Canvas expands long text, commits multiline edits and protects read-only cells", async ({ page }) => {
  test.setTimeout(90_000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const longTitle = "实测11款模型1.3万条真实长文本任务：多维表格单击在原位无缝展开完整内容验证标题，确保长内容会自动向下扩展而无需弹出厚重对话框";
  const longMultilineBody = [
    "以后别再迷信「AI 自动写爆款」这种话术了。",
    "真正跑通工作流的关键，是把选题库、原文链接、评分标准和候选正文放进多维表格里随时查看完整内容。",
    "第三行用来验证多行内容在原位浮层中能够完整阅读并支持继续换行编辑。",
  ].join("\n");
  const longUrl = "https://example.com/articles/2026/12/multi-dimensional-table-long-cell-viewer?utm_source=edgeever&ref=long-query-param";

  const table: LegacyTableDocument = {
    schemaVersion: 1,
    fields: [
      { id: "title", name: "热点标题", type: "text" },
      { id: "link", name: "原文链接", type: "url" },
      { id: "body", name: "候选推文正文", type: "text" },
    ],
    records: [
      {
        id: "rec_1",
        cells: {
          title: longTitle,
          link: longUrl,
          body: longMultilineBody,
        },
      },
    ],
    view: { filters: [], sort: null },
  };

  const created = await page.request.post("/api/v1/memos", {
    data: {
      notebookId: notebooks[0].id,
      title: `Long cell popover ${Date.now()}`,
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
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH" && new URL(request.url()).pathname === path) writes.push(request.url());
    });

    await d.cell("title", 0);
    await expect(d.input).toBeFocused();
    await expect(d.input).toHaveValue(longTitle);
    const cell = await d.bounds("title");
    const editor = (await d.input.boundingBox())!;
    const origin = (await d.canvas.boundingBox())!;
    expect(Math.abs(editor.x - origin.x - cell.x)).toBeLessThan(5);
    expect(editor.height).toBeGreaterThan(cell.height);
    await d.input.press("Escape");
    await expect(d.input).toBeHidden();
    expect(writes).toHaveLength(0);
    await d.cell("body", 0);
    await expect(d.input).toHaveValue(longMultilineBody);
    await d.input.press("Control+End");
    await d.input.press("Shift+Enter");
    await d.input.pressSequentially("第四行补充内容");
    await expect(d.input).toHaveValue(longMultilineBody + "\n第四行补充内容");
    await d.input.press("Enter");
    await expect.poll(async () => (await d.read(path)).records[0]?.cells.body).toBe(longMultilineBody + "\n第四行补充内容");
    expect(writes).toHaveLength(1);
    const updatedDoc = parseTableDocument((await (await page.request.get(path)).json()).memo.contentMarkdown)!;
    expect(updatedDoc.records[0]?.cells.body).toBe(`${longMultilineBody}\n第四行补充内容`);

    await page.reload();
    await d.ready();
    await d.cell("body", 0);
    await expect(d.input).toHaveValue(longMultilineBody + "\n第四行补充内容");
    await d.input.press("Escape");
    const memoItem = page.locator(`[data-memo-id="${memo.id}"] button`).first();
    await memoItem.click({ button: "right" });
    await page.getByRole("menuitem", { name: "删除笔记" }).click();
    await expect(memoItem).toHaveCount(0);

    await page.getByRole("button", { name: "回收站", exact: true }).click();
    await page.locator(`[data-memo-id="${memo.id}"] button`).first().click();

    await d.cell("title", 0);
    const detail = page.getByRole("dialog");
    await expect(detail).toContainText(longTitle);
    await expect(detail.locator("textarea:enabled, input:enabled")).toHaveCount(0);
    await detail.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(detail).toBeHidden();
    expect(writes).toHaveLength(1);
  } finally {
    await page.request.delete(path).catch(() => undefined);
    await page.request.delete(`${path}?permanent=1`).catch(() => undefined);
  }
});
