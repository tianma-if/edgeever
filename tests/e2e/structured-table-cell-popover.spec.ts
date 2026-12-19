import { expect, test } from "@playwright/test";
import {
  markdownToDoc,
  parseTableDocument,
  serializeTableDocument,
  tableFallbackMarkdown,
  type LegacyTableDocument,
} from "@edgeever/shared";

test("clicking a text cell opens a seamless in-place floating editor that grows vertically on overflow, while read-only mode keeps the viewer popover", async ({ page }) => {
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

    const grid = page.locator(".edgeever-workspace-editor table");
    const titleCell = grid.locator('tr[data-record-id="rec_1"] td[data-field-id="title"]');
    const titleButton = grid.getByRole("button", { name: longTitle, exact: true });
    await expect(titleButton).toBeVisible();

    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH" && new URL(request.url()).pathname === path) writes.push(request.url());
    });

    // 1. Single-click truncated cell opens a seamless in-place floating editor flush with cell width and growing vertically without dialog chrome.
    await titleButton.click();

    const editor = page.locator('[data-table-cell-editor][data-field-id="title"]');
    const textarea = editor.getByRole("textbox", { name: "热点标题", exact: true });
    await expect(editor).toBeVisible();
    await expect(page.getByRole("dialog", { name: "热点标题", exact: true })).toHaveCount(0);
    await expect(textarea).toBeFocused();
    await expect(textarea).toHaveValue(longTitle);

    const cellBox = await titleCell.boundingBox();
    const editorBox = await editor.boundingBox();
    expect(cellBox).not.toBeNull();
    expect(editorBox).not.toBeNull();
    expect(Math.abs(editorBox!.x - cellBox!.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(editorBox!.y - cellBox!.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(editorBox!.width - cellBox!.width)).toBeLessThanOrEqual(2);
    expect(editorBox!.height).toBeGreaterThan(cellBox!.height);

    // Clicking outside without changes closes cleanly and triggers zero PATCH saves.
    await page.locator(".edgeever-workspace-editor").click({ position: { x: 20, y: 20 } });
    await expect(editor).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(writes).toHaveLength(0);

    // 2. Multiline text cell displays full content in-place and supports Shift+Enter newline + Enter commit.
    const bodyButton = grid.getByRole("button", { name: longMultilineBody.replace(/\n/g, " "), exact: true });
    await bodyButton.click();

    const bodyEditor = page.locator('[data-table-cell-editor][data-field-id="body"]');
    const bodyTextarea = bodyEditor.getByRole("textbox", { name: "候选推文正文", exact: true });
    await expect(bodyTextarea).toHaveValue(longMultilineBody);

    await bodyTextarea.focus();
    await bodyTextarea.press("Shift+Enter");
    await bodyTextarea.pressSequentially("第四行补充内容");
    await expect(bodyTextarea).toHaveValue(`${longMultilineBody}\n第四行补充内容`);
    const saved = page.waitForResponse((response) => response.request().method() === "PATCH"
      && new URL(response.url()).pathname === path);
    await bodyTextarea.press("Enter");
    expect((await saved).status()).toBe(200);
    await expect(bodyEditor).toHaveCount(0);

    const updatedDoc = parseTableDocument((await (await page.request.get(path)).json()).memo.contentMarkdown)!;
    expect(updatedDoc.records[0]?.cells.body).toBe(`${longMultilineBody}\n第四行补充内容`);

    // 3. Read-only mode (in Trash) still allows single-click viewing and copying of full truncated text.
    const memoItem = page.locator(`[data-memo-id="${memo.id}"] button`).first();
    await memoItem.click({ button: "right" });
    await page.getByRole("menuitem", { name: "删除笔记" }).click();
    await expect(memoItem).toHaveCount(0);

    await page.getByRole("button", { name: "回收站", exact: true }).click();
    await page.locator(`[data-memo-id="${memo.id}"] button`).first().click();

    const readOnlyTitleButton = grid.getByRole("button", { name: longTitle, exact: true });
    await expect(readOnlyTitleButton).toBeEnabled();
    await readOnlyTitleButton.click();

    const readOnlyDialog = page.getByRole("dialog", { name: "热点标题", exact: true });
    await expect(readOnlyDialog).toBeVisible();
    await expect(readOnlyDialog).toContainText(longTitle);
    await expect(readOnlyDialog.getByRole("textbox")).toHaveCount(0);
    const copyButton = readOnlyDialog.getByRole("button", { name: "复制内容", exact: true });
    await copyButton.click();
    await expect(readOnlyDialog.getByRole("button", { name: "已复制", exact: true })).toBeVisible();
    await expect(readOnlyDialog).toBeVisible();
    await readOnlyDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(readOnlyDialog).toHaveCount(0);
  } finally {
    await page.request.delete(path).catch(() => undefined);
    await page.request.delete(`${path}?permanent=1`).catch(() => undefined);
  }
});
