import { expect, test } from "@playwright/test";
import { markdownToDoc, parseTableDocument, serializeTableDocument, tableFallbackMarkdown, type TableDocument } from "@edgeever/shared";

test("row pages share a title and properties, retain a separate body and follow notebook access", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(12_000);
  await page.setViewportSize({ width: 1550, height: 680 });
  const request = page.request;
  const visitor = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const { notebook: parent } = await (await request.post("/api/v1/notebooks", { data: { name: `Roadmap ${Date.now()}` } })).json();
  const parentPath = `/api/v1/notebooks/${parent.id}`;
  const book = await request.post("/api/v1/notebooks", { data: { parentId: parent.id, name: `Sprint ${Date.now().toString().slice(-6)}` } });
  const { notebook } = await book.json();
  const bookPath = `/api/v1/notebooks/${notebook.id}`;
  const longTitle = "Draft release notes".padEnd(161, "…");
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "name", name: "Task", type: "text" }, { id: "status", name: "Status", type: "select", options: ["Todo", "Done"] },
      { id: "due", name: "Due", type: "date" }],
    records: [
      { id: "one", cells: { name: "Review agenda", status: "Todo", due: "2026-12-13" } },
      { id: "two", cells: { name: longTitle, status: "Todo", due: "2026-12-14" } },
    ],
    views: [
      { id: "all", name: "All tasks", match: "all", filters: [], sorts: [{ fieldId: "name", direction: "asc" }] },
      { id: "done", name: "Finished", match: "all", filters: [{ fieldId: "status", operator: "eq", value: "Done" }], sorts: [] },
    ],
  };
  const created = await request.post("/api/v1/memos", { data: {
    notebookId: notebook.id, title: notebook.name, contentMarkdown: serializeTableDocument(table), contentJson: markdownToDoc(tableFallbackMarkdown(table)),
  } });
  expect(created.status()).toBe(201);
  const { memo } = await created.json();
  const path = `/api/v1/memos/${memo.id}`;
  const list = async () => (await (await request.get(`/api/v1/memos?notebookId=${notebook.id}`)).json()).memos;
  const read = async (url: string) => (await (await request.get(url)).json()).memo;
  const rows = async () => parseTableDocument((await read(path)).contentMarkdown)!.records;
  const grid = page.locator(".edgeever-workspace-editor table");
  const tableLink = page.getByTestId("row-table-link");
  const noteTitle = page.getByRole("textbox", { name: "无标题笔记", exact: true });
  const body = page.locator(".ProseMirror[contenteditable='true']");
  const secret = "Review the updated schedule with the team.";
  const screenshot = (name: string) => page.locator(".edgeever-workspace-editor").screenshot({
    path: test.info().outputPath(name + ".png"), animations: "disabled",
  });
  const openTable = () => tableLink.click();
  const row = grid.locator('[data-record-id="one"]');
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(memo.title);
    await page.locator(`[data-memo-id="${memo.id}"] button`).first().click();
    await grid.getByRole("button", { name: "编辑字段 Task" }).click();
    const pageEntrySwitch = page.getByRole("switch", { name: "行笔记入口" });
    await expect(pageEntrySwitch).not.toBeChecked();
    await pageEntrySwitch.click();
    await expect(pageEntrySwitch).toBeChecked();
    await expect.poll(async () => parseTableDocument((await read(path)).contentMarkdown)?.fields[0].page).toBe(true);
    await page.keyboard.press("Escape");
    await expect(pageEntrySwitch).toHaveCount(0);
    expect(await list()).toHaveLength(1);
    await expect(grid.locator("tr[data-record-id]").first()).toHaveAttribute("data-record-id", "two");
    await grid.getByText(longTitle).click();
    await expect(page.getByText("请将标题缩短至 160 个字符以内再打开笔记。")).toBeVisible();
    expect((await rows())[1].cells.name).toBe(longTitle);
    expect(await list()).toHaveLength(1);
    const { share: ancestor } = await (await request.post(`${parentPath}/share`)).json();
    await row.getByText("Review agenda").dblclick();
    await expect(tableLink).toBeVisible();
    await expect(tableLink).toContainText(notebook.name);
    await expect(noteTitle).toHaveValue("Review agenda");
    const notes = await list();
    expect(notes).toHaveLength(2);
    const id = notes.find((item: { id: string }) => item.id !== memo.id).id;
    const notePath = `/api/v1/memos/${id}`;
    await expect(page.locator(`[data-memo-id="${id}"]`)).toBeVisible();
    await body.click();
    await page.keyboard.insertText(secret);
    await noteTitle.fill("Confirm agenda");
    await expect.poll(async () => (await rows())[0].cells.name).toBe("Confirm agenda");
    await expect.poll(async () => (await read(notePath)).contentText).toContain(secret);
    const card = page.locator(`[data-memo-id="${id}"]`);
    const toggle = async () => {
      await page.getByRole("button", { name: "列表更多操作" }).click();
      await page.getByRole("menuitemcheckbox", { name: "隐藏表格行笔记" }).click();
    };
    await expect(card).toContainText(notebook.name);
    await expect(card).toHaveClass(/edgeever-workspace-selection/);
    await toggle();
    await expect(card).toHaveCount(0);
    await expect(tableLink).toHaveCount(0);
    await expect(page.locator("[data-memo-id].edgeever-workspace-selection")).toHaveCount(1);
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await expect(card).toHaveCount(0);
    await page.getByPlaceholder("搜索笔记").fill("Confirm agenda");
    await expect(card).toBeVisible();
    await page.getByPlaceholder("搜索笔记").fill("");
    await expect(card).toHaveCount(0);
    await page.locator(`[data-memo-id="${memo.id}"] button`).first().click();
    await row.getByText("Confirm agenda").click();
    await expect(tableLink).toBeVisible();
    await expect(card).toHaveCount(0);
    await openTable();
    await grid.getByRole("button", { name: "编辑字段 Task" }).click();
    for (const enabled of [false, true]) {
      await pageEntrySwitch.click();
      await expect(pageEntrySwitch).toBeChecked({ checked: enabled });
      await expect.poll(async () => Boolean(parseTableDocument((await read(path)).contentMarkdown)?.fields[0].page)).toBe(enabled);
      await expect(card).toHaveCount(enabled ? 0 : 1);
      await expect(row).toContainText("Confirm agenda");
      await expect(page.locator(`[data-memo-id="${memo.id}"]`)).toHaveClass(/edgeever-workspace-selection/);
      const saved = await read(notePath);
      expect(saved.contentText).toContain(secret);
      expect(saved.rowPage.tableId).toBe(memo.id);
    }
    await page.keyboard.press("Escape");
    await expect(pageEntrySwitch).toHaveCount(0);
    await row.getByText("Confirm agenda").click();
    await expect(tableLink).toBeVisible();
    await toggle();
    await expect(card).toBeVisible();
    await body.click();
    await openTable();
    await row.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Done", exact: true }).click();
    await expect.poll(async () => (await rows())[0].cells.status).toBe("Done");
    await expect(row).toContainText("Done");
    await expect(grid.locator("tr[data-record-id]").first()).toHaveAttribute("data-record-id", "one");
    await page.getByText("Finished", { exact: true }).click();
    await expect(grid.locator("tr[data-record-id]")).toHaveCount(1);
    await row.getByRole("button", { name: "编辑行标题" }).click();
    const taskEditor = page.locator('[data-table-cell-editor][data-field-id="name"]').getByRole("textbox", { name: "Task" });
    await taskEditor.fill(longTitle);
    await taskEditor.press("Enter");
    await expect(page.getByText("请将标题缩短至 160 个字符以内再打开笔记。")).toBeVisible();
    expect((await read(notePath)).title).toBe("Confirm agenda");
    await taskEditor.fill("Publish agenda");
    await taskEditor.press("Enter");
    await row.getByRole("button", { name: "Due", exact: true }).click();
    await page.locator('[data-day="2026-12-20"] button').click();
    await expect.poll(async () => (await rows())[0].cells.due).toBe("2026-12-20");
    await expect.poll(async () => (await read(notePath)).title).toBe("Publish agenda");
    await row.getByText("Publish agenda").hover();
    await screenshot("table");
    await row.getByText("Publish agenda").click();
    await expect(noteTitle).toHaveValue("Publish agenda");
    await expect(tableLink).toContainText(notebook.name);
    await expect(body).toContainText(secret);
    await page.reload();
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill("Publish agenda");
    await page.locator(`[data-memo-id="${id}"] button`).first().click();
    await expect(body).toContainText(secret);
    await expect(tableLink).toContainText(notebook.name);
    await screenshot("note");
    expect(await list()).toHaveLength(2);
    const inherited = `/api/public/notebook-shares/${ancestor.token}/memos/${id}`;
    expect(await (await visitor.request.get(inherited)).text()).toContain(secret);
    await request.delete(`${parentPath}/share`);
    expect((await visitor.request.get(inherited)).status()).toBe(404);
    const single = (await (await request.post(`${path}/share`)).json()).share;
    const published = await visitor.request.get(`/api/public/shares/${single.token}`);
    expect(published.status()).toBe(200);
    const json = await published.text();
    expect(json).not.toContain(secret);
    expect(json).not.toContain(id);
    const publicPage = await visitor.newPage();
    await publicPage.goto(`/share/${single.token}`);
    await expect(publicPage.getByText("Publish agenda", { exact: true }).first()).toBeVisible();
    await expect(publicPage.locator("body")).not.toContainText(secret);
    await expect(publicPage.getByRole("link", { name: "Publish agenda" })).toHaveCount(0);
    const site = (await (await request.post(`${bookPath}/share`)).json()).share;
    const sitePage = `/api/public/notebook-shares/${site.token}/memos/${id}`;
    expect(await (await visitor.request.get(sitePage)).text()).toContain(secret);
    await publicPage.goto(`/share/notebook/${site.token}/${id}`);
    await expect(publicPage.locator("body")).toContainText(secret);
    const setExcluded = (excluded: boolean) => request.patch(`${bookPath}/share/memos/${id}`, { data: { excluded } });
    expect((await setExcluded(true)).ok()).toBe(true);
    expect((await visitor.request.get(sitePage)).status()).toBe(404);
    expect((await setExcluded(false)).ok()).toBe(true);
    expect(await (await visitor.request.get(sitePage)).text()).toContain(secret);
    await request.delete(`${bookPath}/share`);
    expect((await visitor.request.get(sitePage)).status()).toBe(404);
    const memoItem = page.locator(`[data-memo-id="${id}"] button`).first();
    const findTable = async () => {
      await page.goto("/");
      await page.getByRole("button", { name: "全部笔记", exact: true }).click();
      await page.getByPlaceholder("搜索笔记").fill(memo.title);
      await page.locator(`[data-memo-id="${memo.id}"] button`).first().click();
    };
    await memoItem.click({ button: "right" });
    await page.getByRole("menuitem", { name: "删除笔记" }).click();
    await expect(memoItem).toHaveCount(0);
    await findTable();
    await row.getByText("Publish agenda").click();
    await expect(page.getByText("请先从回收站恢复这篇笔记。")).toBeVisible();
    expect(await list()).toHaveLength(1);
    await page.getByRole("button", { name: "回收站", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill("Publish agenda");
    await page.locator(`[data-memo-id="${id}"]`).getByRole("button", { name: "恢复笔记" }).click();
    await expect(memoItem).toHaveCount(0);
    await findTable();
    await row.getByText("Publish agenda").click();
    await expect(body).toContainText(secret);
    expect(await list()).toHaveLength(2);
    await openTable();
    await row.getByRole("button", { name: "更多行操作" }).click();
    await page.getByRole("menuitem", { name: "删除这条记录" }).click();
    await expect.poll(async () => (await rows()).length).toBe(1);
    const detached = await read(notePath);
    expect(detached.rowPage).toBeUndefined();
    expect(detached.contentText).toContain(secret);
    await page.getByPlaceholder("搜索笔记").fill(detached.title);
    await memoItem.click();
    await expect(body).toContainText(secret);
    await expect(tableLink).toHaveCount(0);
  } finally {
    await visitor.close();
    await request.delete(`${path}/share`);
    await request.delete(`${bookPath}/share`);
    await request.delete(`${parentPath}/share`);
    await request.post(`${parentPath}/trash`);
  }
});

test("blank row titles open the same note after per-view column and height changes", async ({ page }) => {
  const { request } = page;
  const { notebook } = await (await request.post("/api/v1/notebooks", { data: { name: `Row views ${Date.now()}` } })).json();
  const table: TableDocument = {
    schemaVersion: 2,
    fields: [{ id: "task", name: "Task", type: "text", page: true }, { id: "owner", name: "Owner", type: "text" }],
    records: [{ id: "blank", cells: { task: "   ", owner: "Alex" } }],
    views: ["Planning", "Delivery"].map(name => ({ id: name, name, match: "all", filters: [], sorts: [] })),
  };
  try {
    const { memo } = await (await request.post("/api/v1/memos", { data: {
      notebookId: notebook.id, title: "Row views", contentMarkdown: serializeTableDocument(table),
      contentJson: markdownToDoc(tableFallbackMarkdown(table)),
    } })).json();
    await page.goto("/notes/" + memo.id);
    await page.getByRole("button", { name: "编辑字段 Owner" }).click();
    const ownerPageSwitch = page.getByRole("switch", { name: "行笔记入口" });
    await expect(ownerPageSwitch).not.toBeChecked();
    await expect(page.getByText("当前入口为「Task」，开启后将切换至此列")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ownerPageSwitch).toHaveCount(0);
    const headers = page.locator(".edgeever-workspace-editor thead th[data-field-id]");
    const row = page.locator('tr[data-record-id="blank"]');
    const link = row.locator("button[data-row-page-link] .grid-cell-text");
    const source = page.getByTestId("row-table-link");
    let noteId: string | undefined;
    for (const [view, height, px] of [["Planning", "高", 88], ["Delivery", "中等", 64]] as const) {
      await page.getByRole("button", { name: view, exact: true }).click();
      await expect(headers.first()).toHaveText("Task");
      await headers.first().click({ button: "right", position: { x: 24, y: 15 } });
      await page.getByRole("menuitem", { name: "右移一列", exact: true }).click();
      await expect(headers.nth(1)).toHaveText("Task");
      await page.getByRole("button", { name: "行高", exact: true }).click();
      await page.getByRole("menuitemradio", { name: height, exact: true }).click();
      await expect(row).toHaveCSS("height", px + "px");
      await expect(link).toHaveText("无标题笔记");
      await link.click();
      await expect(source).toContainText("Row views");
      const { memos } = await (await request.get(`/api/v1/memos?notebookId=${notebook.id}`)).json();
      expect(memos).toHaveLength(2);
      const id = memos.find((item: { id: string }) => item.id !== memo.id).id;
      noteId ??= id;
      expect(id).toBe(noteId);
      await expect(page.locator(`[data-memo-id="${id}"]`)).toHaveClass(/edgeever-workspace-selection/);
      await source.click();
    }
  } finally {
    await request.post(`/api/v1/notebooks/${notebook.id}/trash`);
  }
});
