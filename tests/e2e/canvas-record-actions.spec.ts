import { canvasDriver } from "./canvas-driver";
import { test, expect, type Page } from "@playwright/test";
import { parseTableDocument, serializeTableDocument, type TableDocument } from "@edgeever/shared";

async function withGrid(page: Page, run: (grid: Awaited<ReturnType<typeof controls>>) => Promise<void>, auto = false, mode?: "group" | "filter" | "sorted") {
  test.setTimeout(85000);
  page.setDefaultTimeout(6500);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const doc: TableDocument = {
    schemaVersion: 3,
    fields: [{ id: "name", name: "事项", type: "text" }, { id: "day", name: "日期", type: "date" },
      { id: "time", name: "时间", type: "datetime" }, { id: "files", name: "附件", type: "attachment" }],
    records: ["甲", "乙", "丙"].map((name, i) => ({ id: "r"+i, cells: { name: auto && !i ? name.repeat(54) : name } })),
    views: [{ id: "grid", name: "表格", filters: [], match: "all", sorts: [], rowHeight: auto ? "auto" : "low" }],
  };
  const view = doc.views[0]!;
  if (mode === "group") {
    doc.fields.push({ id: "stage", name: "状态", type: "select", options: ["A", "B"] },
      { id: "note", name: "记录", type: "text" });
    doc.records.forEach((row, index) => { row.cells.stage = index === 1 ? "B" : "A"; });
    view.groupBy = { fieldId: "stage" };
    doc.rules = [{ trigger: { field: "stage" }, condition: true, actions: [{ field: "note", value: "changed" }] }];
  }
  if (mode === "filter") view.filters = [{ fieldId: "name", operator: "neq", value: "乙" }];
  if (mode === "sorted") view.sorts = [{ fieldId: "name", direction: "asc" }];
  const created = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "Canvas-" + Date.now(), contentMarkdown: serializeTableDocument(doc),
  } });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  try {
    await page.goto("/notes/"+memo.id);
    await run(await controls(page, memo.id));
    expect(errors).toEqual([]);
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
}

async function controls(page: Page, id: string) {
  const grid = page.getByTestId("teable-canvas-grid-container");
  await expect(grid.locator("canvas").first()).toBeVisible();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const at = async (x: number, y: number, mode: "double" | "right" | "left" | "move" = "right") => {
    const box = (await grid.boundingBox())!;
    await page.mouse.move(box.x + x, box.y + y);
    await page.waitForTimeout(95);
    if (mode !== "move") await page.mouse.click(box.x + x, box.y + y, { button: mode === "right" ? "right" : "left", clickCount: mode === "double" ? 2 : 1 });
  };
  const read = async () => {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
    const { memo } = await (await page.request.get("/api/v1/memos/"+id)).json();
    return parseTableDocument(memo.contentMarkdown)!;
  };
  const names = () => expect.poll(async () => (await read()).records.map(r => r.cells.name ?? ""), { timeout: 14000 });
  return { grid, button, at, read, names };
}

test("row menu inserts and duplicates, range selection supports batch edits and removal", async ({ page }) => {
  await withGrid(page, async ({ at, names, button }) => {
    await at(30, 52);
    await button("在下方插入行").click();
    await names().toEqual(["甲", "", "乙", "丙"]);
    await at(30, 124);
    await button("复制记录").click();
    await names().toEqual(["甲", "", "乙", "乙", "丙"]);
    await button("取消选择").click();
    await at(60, 52, "left");
    await page.keyboard.down("Shift");
    await at(60, 88, "left");
    await page.keyboard.up("Shift");
    await expect(page.getByText("已选 2 条记录", { exact: true })).toBeVisible();
    await button("批量修改字段").click();
    await page.getByRole("dialog").getByRole("textbox").fill("批量");
    await button("应用").click();
    await names().toEqual(["批量", "批量", "乙", "乙", "丙"]);
    await button("批量复制").click();
    await names().toEqual(["批量", "批量", "批量", "批量", "乙", "乙", "丙"]);
    await at(60, 52, "left");
    await page.keyboard.down("Shift");
    await at(60, 88, "left");
    await page.keyboard.up("Shift");
    page.once("dialog", d => d.accept());
    await button("批量删除").click();
    await names().toEqual(["批量", "批量", "乙", "乙", "丙"]);
  });
});

test("cell menu clipboard, clearing, undo, redo and quick filter", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await withGrid(page, async ({ at, names, button, read }) => {
    await at(125, 52);
    await button("复制内容").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("甲");
    await at(125, 88);
    await button("粘贴").click();
    await names().toEqual(["甲", "甲", "丙"]);
    await at(125, 88);
    await button("清空内容").click();
    await names().toEqual(["甲", "", "丙"]);
    await page.keyboard.press("Control+z");
    await names().toEqual(["甲", "甲", "丙"]);
    await page.keyboard.press("Control+Shift+z");
    await names().toEqual(["甲", "", "丙"]);
    await at(125, 52);
    await button("按此值筛选").click();
    await expect.poll(async () => {
      const doc = await read();
      return "views" in doc ? doc.views[0]?.filters[0] : null;
    }).toMatchObject({ operator: "eq", fieldId: "name", value: "甲" });
  });
});

test("Canvas row drag and drop persists display order", async ({ page }) => {
  await withGrid(page, async ({ at, names }) => {
    await at(12, 49, "move");
    await page.mouse.down();
    await at(12, 86, "move");
    await at(12, 137, "move");
    await page.mouse.up();
    await names().toEqual(["乙", "丙", "甲"]);
    await page.reload();
    await names().toEqual(["乙", "丙", "甲"]);
  });
});

test("filtered drag leaves hidden rows in their original slots", async ({ page }) => {
  await withGrid(page, async ({ at, names }) => {
    await at(12, 49, "move");
    await page.mouse.down();
    await at(12, 86, "move");
    await at(12, 101, "move");
    await page.mouse.up();
    await names().toEqual(["丙", "乙", "甲"]);
  }, false, "filter");
});

test("sorted drag explains why manual reordering is disabled", async ({ page }) => {
  await withGrid(page, async ({ at, names }) => {
    await at(12, 49, "move");
    await expect(page.getByText("请先取消排序，再拖动记录")).toBeVisible();
    await page.mouse.down();
    await at(12, 135, "move");
    await page.mouse.up();
    await names().toEqual(["甲", "乙", "丙"]);
  }, false, "sorted");
});

test("grouped drag reorders in place, crosses groups with automation, and undoes atomically", async ({ page }) => {
  await withGrid(page, async ({ at, names, read, grid }) => {
    const drag = async (to: number) => {
      await at(12, 97, "move");
      await page.mouse.down();
      await at(12, 128, "move");
      await at(12, to, "move");
      await page.mouse.up();
    };
    await drag(149);
    await names().toEqual(["丙", "乙", "甲"]);
    expect((await read()).records.some(row => row.cells.note)).toBe(false);
    await drag(240);
    await names().toEqual(["丙", "乙", "甲"]);
    await expect.poll(async () => (await read()).records[0]?.cells).toMatchObject({ stage: "B", note: "changed" });
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await read()).records[0]?.cells).toMatchObject({ stage: "A", note: "" });
    await drag(265);
    await names().toEqual(["乙", "丙", "甲"]);
    await page.reload();
    await expect(grid).toBeVisible();
    expect((await read()).records[1]?.cells).toMatchObject({ stage: "B", note: "changed" });
  }, false, "group");
});

test("dragging selected rows onto a group header moves the selection in display order", async ({ page }) => {
  await withGrid(page, async ({ at, read, names }) => {
    await at(60, 97, "left");
    await page.keyboard.down("Shift");
    await at(60, 133, "left");
    await page.keyboard.up("Shift");
    await expect(page.getByText("已选 2 条记录", { exact: true })).toBeVisible();
    await at(12, 97, "move");
    await page.mouse.down();
    await at(12, 130, "move");
    await at(12, 192, "move");
    await page.mouse.up();
    await names().toEqual(["甲", "丙", "乙"]);
    const rows = (await read()).records;
    expect(rows.map(row => row.cells.stage)).toEqual(["B", "B", "B"]);
    expect(rows.map(row => row.cells.note)).toEqual(["changed", "changed", ""]);
  }, false, "group");
});

test("Canvas date and time support apply, cancel and clear with reload", async ({ page }) => {
  await withGrid(page, async ({ at, read, button, grid }) => {
    await at(316, 52, "double");
    await button("明天").click();
    const date = async () => (await read()).records[0]?.cells.day;
    await expect.poll(date).toBeTruthy();
    const first = await date();
    await at(496, 52, "double");
    await button("明天").click();
    await button("应用").click();
    const time = async () => (await read()).records[0]?.cells.time;
    await expect.poll(time).toBeTruthy();
    const saved = await time();
    await page.reload();
    await expect(grid).toBeVisible();
    await at(496, 52, "double");
    await button("今天").click();
    await page.keyboard.press("Escape");
    await at(316, 52, "double");
    await page.keyboard.press("Escape");
    await expect.poll(date).toBe(first);
    await expect.poll(time).toBe(saved);
    for (const x of [316, 496]) {
      await at(x, 52, "double");
      await button("清除").click();
    }
    await expect.poll(date).toBeFalsy();
    await expect.poll(time).toBeFalsy();
    await page.reload();
    await expect(grid).toBeVisible();
    await expect.poll(date).toBeFalsy();
    await expect.poll(time).toBeFalsy();
  });
});

test("Canvas auto height maps a wrapped line back to the right record", async ({ page }) => {
  await withGrid(page, async ({ at, button, names }) => {
    await at(120, 96);
    await button("清空内容").click();
    await names().toEqual(["", "乙", "丙"]);
    await at(120, 96);
    await button("清空内容").click();
    await names().toEqual(["", "", "丙"]);
  }, true);
});

test("a pending Canvas upload survives closing its popover and editing a different record", async ({ page }) => {
  await page.setViewportSize({ width: 1650, height: 890 });
  await withGrid(page, async ({ at, read, grid }) => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/v1/memos/*/resources", async route => {
      await gate;
      await route.continue();
    }, { times: 1 });
    const editor = grid.locator("textarea, input:not(.opacity-0)").first();
    try {
      await at(680, 52, "double");
      const files = page.getByRole("dialog", { name: "附件", exact: true });
      const upload = files.locator("input[type=file]");
      const request = page.waitForRequest("**/api/v1/memos/*/resources");
      await upload.setInputFiles({ name: "sample.txt", mimeType: "text/plain", buffer: Buffer.from("pending") });
      await request;
      await expect(upload).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(files).toBeHidden();
      await at(680, 52, "double");
      await expect(upload).toBeDisabled();
      await page.keyboard.press("Escape");
      await at(120, 88, "double");
      await editor.fill("Still typing during upload");
    } finally { release(); }
    await expect.poll(async () => (await read()).records[0]?.cells.files).toMatchObject([{ filename: "sample.txt" }]);
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue("Still typing during upload");
    await editor.press("Enter");
    await expect.poll(async () => (await read()).records[1]?.cells.name).toBe("Still typing during upload");
    expect((await read()).records[0]?.cells.files).toMatchObject([{ filename: "sample.txt" }]);
  });
});

test("Canvas row detail accepts tomorrow and persists after reopening", async ({ page }) => {
  await withGrid(page, async ({ at, read, button, grid }) => {
    await at(35, 49, "left");
    const date = button("日期");
    await date.click();
    await button("明天").click();
    await expect(date).toHaveAttribute("data-value", /^\d{4}-\d{2}-\d{2}$/);
    const expected = await date.getAttribute("data-value");
    await expect.poll(async () => (await read()).records[0]?.cells.day).toBe(expected);
    await page.reload();
    await expect(grid).toBeVisible();
    await at(35, 49, "left");
    await expect(date).toHaveAttribute("data-value", expected!);
  });
});

test("Canvas attachments upload, open and remove without leaving the cell", async ({ page }) => {
  await page.setViewportSize({ width: 1650, height: 890 });
  await withGrid(page, async ({ at, read }) => {
    await at(680, 52, "double");
    const files = page.getByRole("dialog", { name: "附件", exact: true });
    await files.locator("input[type=file]").setInputFiles({ name: "demo.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64") });
    const values = async () => (await read()).records[0]?.cells.files;
    await expect.poll(values).toHaveLength(1);
    await files.getByRole("button", { name: /打开.*demo/ }).click();
    await expect(page.getByRole("dialog").last().locator("img").first()).toBeVisible();
    await page.keyboard.press("Escape");
    if (!await files.isVisible()) await at(680, 52, "double");
    await files.getByRole("button", { name: /移除.*demo|删除.*demo/ }).click();
    await expect.poll(async () => (await values()) ?? []).toEqual([]);
  });
});

test("fill handle repeats the source both down and up without appending rows", async ({ page }) => {
  await withGrid(page, async ({ names }) => {
    const d = canvasDriver(page);
    await d.ready();
    const drag = async (source: number, to: number) => {
      await d.cell("name", source, "single");
      const start = await d.bounds("name", source);
      const end = await d.bounds("name", to);
      await d.drag(start.x + start.width - 1, start.y + start.height - 1,
        end.x + end.width - 16, end.y + end.height / 2);
    };
    await drag(0, 1);
    await names().toEqual(["甲", "甲", "丙"]);
    await drag(2, 0);
    await names().toEqual(["丙", "丙", "丙"]);
  });
});

test("Canvas formula saves and reopens a new column", async ({ page }) => {
  await page.setViewportSize({ width: 1650, height: 860 });
  await withGrid(page, async ({ at, button, read }) => {
    await at(125, 16);
    await button("向右插入列").click();
    await page.getByRole("textbox", { name: "字段名", exact: true }).fill("说明");
    await button("文本").click();
    await page.getByRole("option", { name: "公式", exact: true }).click();
    const formula = page.locator(".cm-content");
    await formula.fill('CONCAT(FIELD("事项"), "!")');
    await button("应用").click();
    await expect.poll(async () => {
      const doc = await read();
      return doc.computed?.[doc.fields.at(-1)!.id];
    }).toMatchObject({ op: "concat" });
    await page.reload();
    await expect(page.getByTestId("teable-canvas-grid-container")).toBeVisible();
    await at(295, 17);
    await button("编辑字段").click();
    await expect(page.locator(".cm-content")).toContainText("事项");
  });
});

test("Canvas scrolls through 500 rows and persists only the edited distant record", async ({ page }) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const doc: TableDocument = {
    schemaVersion: 3,
    fields: [{ id: "name", name: "事项", type: "text" }, { id: "state", name: "状态", type: "text" }],
    records: Array.from({ length: 500 }, (_, i) => ({ id: "r"+i, cells: { name: "Task "+i, state: "" } })),
    views: [{ id: "grid", name: "表格", filters: [], match: "all", sorts: [], columns: [{ fieldId: "name", width: 290 }, { fieldId: "state", hidden: true }] }],
  };
  const { memo } = await (await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "长表-"+Date.now(), contentMarkdown: serializeTableDocument(doc),
  } })).json();
  try {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    const writes: string[] = [];
    page.on("request", req => {
      if (req.method() === "PATCH" && new URL(req.url()).pathname === "/api/v1/memos/" + memo.id) writes.push(req.url());
    });
    await page.goto("/notes/"+memo.id);
    const { grid, at, read } = await controls(page, memo.id);
    await at(310, 82, "move");
    await page.mouse.wheel(0, 12000);
    await page.waitForTimeout(550);
    await at(310, 122, "double");
    const input = grid.locator("textarea, input:not(.opacity-0)").first();
    await expect(input).toBeVisible();
    const index = Number((await input.inputValue()).split(" ")[1]);
    expect(index).toBeGreaterThan(100);
    await input.fill("更新远处记录");
    const editorTop = (await input.boundingBox())!.y;
    await page.mouse.move((await grid.boundingBox())!.x + 410, editorTop + 60);
    await page.mouse.wheel(0, -20000);
    await expect.poll(async () => (await input.boundingBox())?.y ?? 0).toBeGreaterThan(editorTop + 100);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("更新远处记录");
    await page.mouse.wheel(0, 12000);
    await expect.poll(async () => (await input.boundingBox())?.y).toBe(editorTop);
    await expect(input).toBeFocused();
    expect(writes).toHaveLength(0);
    await input.press("Enter");
    await expect.poll(async () => (await read()).records[index]?.cells.name).toBe("更新远处记录");
    const saved = await read();
    expect(writes).toHaveLength(1);
    expect(saved.records.filter((_, i) => i !== index)).toEqual(doc.records.filter((_, i) => i !== index));
    expect("views" in saved && saved.views[0]?.columns).toMatchObject([{ fieldId: "name", width: 290 }, { fieldId: "state", hidden: true }]);
    expect(errors).toEqual([]);
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

test("Canvas menus follow dark appearance and translated labels", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("edgeever.locale.preference", "fr");
    localStorage.setItem("edgeever.theme", "dark");
  });
  await withGrid(page, async ({ at, button }) => {
    await expect(page.locator("html")).toHaveClass(/dark/);
    await at(120, 52);
    const menu = page.getByRole("dialog", { name: "Actions de ligne" });
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(button("Filtrer par cette valeur")).toBeVisible();
    await expect(button("Effacer le contenu")).toBeVisible();
    await expect(button("Coller")).toBeVisible();
    const colors = await menu.evaluate(el => {
      const style = getComputedStyle(el);
      const ctx = document.createElement("canvas").getContext("2d")!;
      const luminance = (color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data).map(v => {
          const s = v / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return r * 0.2126 + g * 0.7152 + b * 0.0722;
      };
      return { bg: luminance(style.backgroundColor), fg: luminance(style.color) };
    });
    expect((colors.fg + 0.05) / (colors.bg + 0.05)).toBeGreaterThan(4.5);
    await page.keyboard.press("Escape");
    await at(36, 52);
    await expect(button("Insérer au-dessus")).toBeVisible();
    await expect(button("Dupliquer la fiche")).toBeVisible();
  });
});

test("Canvas recalculates dependencies and rules, retaining multiselect across board, calendar and reload", async ({ page }) => {
  test.setTimeout(85000);
  page.setDefaultTimeout(7000);
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const gridView = { id: "grid", name: "采购表", match: "all" as const, filters: [], sorts: [] };
  const table: TableDocument = {
    schemaVersion: 4,
    fields: [
      { id: "title", name: "名称", type: "text" }, { id: "qty", name: "数量", type: "number" },
      { id: "tags", name: "类别", type: "multiSelect", options: ["原料", "配件", "工具"] },
      { id: "stage", name: "状态", type: "select", options: ["草稿", "待审核"] },
      { id: "day", name: "到货日期", type: "date" }, { id: "total", name: "金额", type: "number" },
      { id: "priority", name: "级别", type: "text" },
    ],
    computed: {
      total: { op: "multiply", left: { field: "qty" }, right: 200 },
      priority: { op: "if", condition: { op: "gte", left: { field: "total" }, right: 500 }, yes: "重点", no: "常规" },
    },
    rules: [{ trigger: { field: "qty" }, condition: { op: "eq", left: { field: "priority" }, right: "重点" },
      actions: [{ field: "stage", value: "待审核" }] }],
    views: [gridView, { ...gridView, id: "board", name: "审批看板", layout: { type: "board", fieldId: "stage" } },
      { ...gridView, id: "calendar", name: "到货日历", layout: { type: "calendar", fieldId: "day" } }],
    records: [{ id: "order", cells: { title: "采购零件", qty: 2, stage: "草稿", day: "", tags: ["原料"], total: null, priority: null } }],
  };
  const created = await page.request.post("/api/v1/memos", { data: {
    notebookId: notebooks[0].id, title: "采购-"+Date.now(), contentMarkdown: serializeTableDocument(table),
  } });
  expect(created.ok()).toBeTruthy();
  const { memo } = await created.json();
  try {
    await page.goto("/notes/" + memo.id);
    const { grid, at, read, button } = await controls(page, memo.id);
    const d = canvasDriver(page);
    await d.ready();
    const detail = async (amount: string, level: string) => {
      await at(35, 49, "left");
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText(amount, { exact: true })).toBeVisible();
      await expect(dialog.getByText(level, { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "关闭", exact: true }).click();
      await expect(dialog).toBeHidden();
    };
    await detail("400", "常规");
    await d.edit("qty", 0, "3", "2");
    await expect.poll(async () => (await read()).records[0].cells.qty).toBe(3);
    await detail("600", "重点");
    await at(487, 52, "double");
    await page.getByRole("option", { name: "配件", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await read()).records[0]?.cells, { timeout: 15000 })
      .toMatchObject({ qty: 3, tags: ["原料", "配件"], stage: "待审核" });
    await button("审批看板").click();
    await expect(page.getByRole("region", { name: "待审核" }).getByText("采购零件")).toBeVisible();
    await button("到货日历").click();
    await expect(page.getByRole("region", { name: "未排期" }).getByText("采购零件")).toBeVisible();
    await button("采购表").click();
    await expect(grid).toBeVisible();
    await page.reload();
    await expect(grid).toBeVisible();
    await detail("600", "重点");
    expect((await read()).records[0]?.cells.tags).toEqual(["原料", "配件"]);
  } finally {
    await page.request.post("/api/v1/memos/batch/delete", { data: { memoIds: [memo.id] } });
  }
});

test("keyboard range deletion persists only selected cells after reload", async ({ page }) => {
  await withGrid(page, async ({ names }) => {
    const d = canvasDriver(page);
    await d.ready();
    await d.cell("name", "r0", "single");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Delete");
    await names().toEqual(["", "", "丙"]);
    await page.reload();
    await d.ready();
    await d.cell("name", "r0");
    await expect(d.input).toHaveValue("");
    await d.input.press("Escape");
    await d.cell("name", "r1");
    await expect(d.input).toHaveValue("");
    await d.input.press("Escape");
    await d.cell("name", "r2");
    await expect(d.input).toHaveValue("丙");
  });
});
