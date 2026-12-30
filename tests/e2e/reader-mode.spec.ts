import { expect, test, type Page } from "@playwright/test";

const withNote = async (page: Page, contentMarkdown: string, check: (id: string) => Promise<void>) => {
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const title = `Reader mode ${Date.now()}`;
  const response = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title, contentMarkdown },
  });
  expect(response.status()).toBe(201);
  const { memo } = await response.json();
  try {
    await page.goto("/");
    // Startup can restore the last notebook while the first selection is in flight.
    await expect(async () => {
      await page.getByRole("button", { name: "全部笔记", exact: true }).click();
      await page.getByPlaceholder("搜索笔记").fill(title);
      await page.locator(`[data-memo-id="${memo.id}"] button`).first().click({ timeout: 3_000 });
      await expect(page.getByRole("textbox", { name: "无标题笔记" })).toHaveValue(title, { timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.locator(".ProseMirror[contenteditable=true]")).toBeVisible();
    await check(memo.id);
  } finally {
    await page.request.delete(`/api/v1/memos/${memo.id}`);
    await page.request.delete(`/api/v1/memos/${memo.id}?permanent=1`);
  }
};

test("navigates a rich note without changing its content, editor mode or reading protection", async ({ page }) => {
  const markdown = [
    "## Overview",
    "| Item | Count |\n| --- | --- |\n| Samples | 42 |",
    "```js\nconst count = 42;\n```",
    ...Array.from({ length: 40 }, (_, index) => `Observation ${index + 1}.`),
    "## Results",
    "Two observations.",
    "## Conclusions",
    "End of the report.",
  ].join("\n\n");
  await withNote(page, markdown, async (id) => {
    await page.getByRole("button", { name: /^开启阅读保护/ }).click();
    const title = page.getByRole("textbox", { name: "无标题笔记" });
    await expect(title).toHaveJSProperty("readOnly", true);
    await page.getByRole("button", { name: "阅读模式", exact: true }).click();
    const reader = page.getByRole("dialog", { name: "阅读模式" });
    const body = reader.locator("[data-reader-scroll] .ProseMirror[contenteditable=false]");
    await expect(body.locator("table")).toContainText("Samples");
    await expect(body.locator(".edgeever-code-block")).toContainText("const count = 42;");
    const margin = reader.locator(".reader-margin");
    await expect(margin).toBeVisible();
    const marker = margin.locator("i").first();
    const x = await marker.evaluate((el) => el.getBoundingClientRect().x);
    await margin.hover();
    expect(await marker.evaluate((el) => el.getBoundingClientRect().x)).toBe(x);
    await margin.getByRole("button", { name: "Overview" }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(margin.getByRole("button", { name: "Results" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(reader.locator("[data-reader-scroll]")).toBeFocused();
    const heading = body.getByRole("heading", { name: "Conclusions" });
    const scroll = reader.locator("[data-reader-scroll]");
    const progress = reader.getByRole("progressbar", { name: "阅读进度" });
    const toolbar = reader.locator("header[data-retracted]");
    await expect(heading).not.toBeInViewport();
    await expect(progress).toHaveAttribute("aria-valuenow", "0");
    await expect(reader.getByRole("button", { name: "回到顶部" })).toHaveCount(0);
    await scroll.evaluate((el) => { el.scrollTop = 800; });
    await expect(toolbar).toHaveAttribute("data-retracted", "true");
    await expect(progress).not.toHaveAttribute("aria-valuenow", "0");
    await expect(progress).toHaveCSS("height", "1px");
    await expect(progress).toHaveCSS("opacity", "1");
    await expect(progress).toHaveCSS("opacity", "0");
    await scroll.evaluate((el) => { el.scrollTop -= 100; });
    await expect(toolbar).toHaveAttribute("data-retracted", "false");

    // Keep a visible paragraph stable while the text above it reflows.
    const paragraph = body.getByText("Observation 12.", { exact: true });
    await expect(paragraph).toBeInViewport();
    const position = () => paragraph.evaluate((node) => node.getBoundingClientRect().top);
    const before = await position();
    await reader.getByRole("button", { name: "阅读排版" }).click();
    await reader.getByRole("button", { name: "增大字号" }).click();
    await reader.getByRole("button", { name: "宽松", exact: true }).click();
    expect(Math.abs(await position() - before)).toBeLessThan(30);
    await page.keyboard.press("Escape");
    const resumed = await position();
    await page.keyboard.press("Escape");
    await expect(reader).toBeHidden();
    await page.getByRole("button", { name: "阅读模式", exact: true }).click();
    await expect(paragraph).toBeInViewport();
    expect(Math.abs(await position() - resumed)).toBeLessThan(8);
    await expect(toolbar).toHaveAttribute("data-retracted", "false");
    const beforeJump = await position();
    await reader.getByRole("button", { name: "目录", exact: true }).click();
    const jump = reader.locator(".reader-chapters").getByRole("button", { name: "Conclusions", exact: true });
    await jump.click();
    await expect(jump).toBeHidden();
    await expect(scroll).toBeFocused();
    await expect(heading).toBeInViewport();
    await expect(progress).toHaveAttribute("aria-valuenow", "100");
    await expect(progress).toHaveCSS("opacity", "0");
    const back = reader.getByRole("button", { name: "回到刚才的位置", exact: true });
    await back.click();
    await expect(back).toBeHidden();
    await expect(scroll).toBeFocused();
    await expect(paragraph).toBeInViewport();
    await expect.poll(async () => Math.abs(await position() - beforeJump)).toBeLessThan(8);
    await margin.getByRole("button", { name: "Conclusions", exact: true }).click();
    await expect(progress).toHaveAttribute("aria-valuenow", "100");
    await reader.getByRole("button", { name: "目录", exact: true }).click();
    await expect(reader.locator(".reader-chapters [aria-current]")).toHaveText("Conclusions");
    await page.goBack();
    await expect(reader.locator(".reader-chapters")).toBeHidden();
    await expect(scroll).toBeFocused();
    await expect(reader).toBeVisible();
    await margin.getByRole("button", { name: "Conclusions" }).focus();
    await page.keyboard.press("ArrowUp");
    await expect(margin.getByRole("button", { name: "Results" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(scroll).toBeFocused();
    await margin.getByRole("button", { name: "Results" }).click();
    await expect(margin.locator("[aria-current]")).toHaveText("Results");
    await scroll.evaluate((node) => { node.scrollTop -= 160; });
    await expect(margin.locator("[aria-current]")).toHaveText("Overview");
    await scroll.evaluate((node) => { node.scrollTop = node.scrollHeight; });
    await expect(margin.locator("[aria-current]")).toHaveText("Conclusions");
    await page.keyboard.press("Escape");
    await expect(reader).toBeHidden();
    await page.getByRole("button", { name: "阅读模式", exact: true }).click();
    await expect(progress).toHaveAttribute("aria-valuenow", "0");
    await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await reader.getByRole("button", { name: "回到顶部" }).click();
    await expect(scroll).toBeFocused();
    await expect(progress).toHaveAttribute("aria-valuenow", "0");

    await page.keyboard.press("ControlOrMeta+/");
    await reader.getByRole("button", { name: "退出阅读模式" }).click();
    await expect(reader).toBeHidden();
    await expect(title).toHaveJSProperty("readOnly", true);
    await expect(page.locator(".cm-content")).toHaveCount(0);
    const saved = await (await page.request.get(`/api/v1/memos/${id}`)).json();
    expect(saved.memo.contentMarkdown).toBe(markdown);
  });
});

test("resumes after a reload and keeps highlights and selection actions separate from the note", async ({ page }) => {
  const passage = "A passage worth revisiting.";
  const markdown = [
    passage,
    ...Array.from({ length: 40 }, (_, index) => `Reading point ${index + 1}.`),
  ].join("\n\n");
  await withNote(page, markdown, async (id) => {
    const title = page.getByRole("textbox", { name: "无标题笔记" });
    const noteTitle = await title.inputValue();
    const open = page.getByRole("button", { name: "阅读模式", exact: true });
    const reader = page.getByRole("dialog", { name: "阅读模式" });
    const body = reader.locator("[data-reader-scroll] .ProseMirror[contenteditable=false]");
    const first = body.getByText(passage, { exact: true });
    const mark = body.locator("[data-reader-highlight]");
    const assistant = reader.locator(".reader-assistant");
    // The anonymous reader can inspect the selection without sending it to a model.
    let requests = 0;
    await page.route("**/api/v1/companion/turns/**", (route) => {
      requests++;
      return route.abort();
    });
    await open.click();
    await expect(first).toBeInViewport();
    const original = await body.textContent();
    await first.selectText();
    await reader.getByRole("button", { name: "划线", exact: true }).click();
    await expect(mark).toHaveText(passage);
    expect(await body.textContent()).toBe(original);
    await expect(assistant).toHaveCount(0);

    const middle = body.getByText("Reading point 20.", { exact: true });
    const position = () => middle.evaluate((node) => node.getBoundingClientRect().top);
    await middle.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(middle).toBeInViewport();
    const beforeReload = await position();
    await page.reload();
    await expect(title).toHaveValue(noteTitle);
    await expect(page.locator(".ProseMirror[contenteditable=true]")).toContainText(passage);
    await open.click();
    const resume = reader.getByRole("button", { name: /^继续上次阅读/ });
    await expect(resume).toBeInViewport();
    await expect(middle).not.toBeInViewport();
    await expect(mark).toHaveText(passage);
    await resume.click();
    await expect(resume).toBeHidden();
    await expect(middle).toBeInViewport();
    await expect.poll(async () => Math.abs(await position() - beforeReload)).toBeLessThan(8);
    await mark.click();
    await reader.getByRole("button", { name: "取消划线", exact: true }).click();
    await expect(mark).toHaveCount(0);
    expect(await body.textContent()).toBe(original);

    await first.selectText();
    const explain = reader.getByRole("button", { name: "解释", exact: true });
    await expect(explain).toBeVisible();
    await expect(assistant).toHaveCount(0);
    await explain.click();
    await expect(assistant).toBeVisible();
    await expect(assistant).toContainText(passage);
    await page.keyboard.press("Escape");
    await expect(assistant).toBeHidden();
    await expect(reader).toBeVisible();
    expect(requests).toBe(0);
    await page.keyboard.press("Escape");
    await expect(reader).toBeHidden();
    const saved = await (await page.request.get(`/api/v1/memos/${id}`)).json();
    expect(saved.memo.contentMarkdown).toBe(markdown);
  });
});

test("reads the current Markdown draft and keeps typography across visits without leaving source mode", async ({ page }) => {
  await withNote(page, "Original paragraph.", async () => {
    await page.keyboard.press("ControlOrMeta+/");
    const source = page.locator(".cm-content");
    await expect(source).toBeFocused();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.insertText("\n\n**Unsaved draft**");
    const open = page.getByRole("button", { name: "阅读模式", exact: true });
    await open.click();
    const reader = page.getByRole("dialog", { name: "阅读模式" });
    const draft = reader.locator(".ProseMirror strong");
    await expect(draft).toHaveText("Unsaved draft");
    const fontSize = () => draft.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    const initialSize = await fontSize();
    const typography = reader.getByRole("button", { name: "阅读排版" });
    await typography.click();
    const size = reader.getByRole("slider", { name: "字号" });
    await size.press("ArrowRight");
    await expect.poll(fontSize).toBe(initialSize + 1);
    await size.press("ArrowLeft");
    await expect.poll(fontSize).toBe(initialSize);
    const increase = page.getByRole("button", { name: "增大字号" });
    await increase.click();
    const wide = page.getByRole("button", { name: "宽", exact: true });
    await wide.click();
    const warm = reader.getByRole("button", { name: "暖纸", exact: true });
    await warm.click();
    await expect.poll(fontSize).toBeGreaterThan(initialSize);
    await page.keyboard.press("Escape");
    await expect(increase).toBeHidden();
    await expect(reader).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(reader).toBeHidden();
    await expect(source).toContainText("**Unsaved draft**");

    await page.keyboard.press("ControlOrMeta+Shift+e");
    await expect.poll(fontSize).toBeGreaterThan(initialSize);
    await typography.click();
    await expect(wide).toHaveAttribute("aria-pressed", "true");
    await expect(warm).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(wide).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    const scroll = reader.locator("[data-reader-scroll]");
    expect(await scroll.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await typography.click();
    await expect(size).toBeInViewport();
    await expect(warm).toBeInViewport();
    const measure = () => reader.locator("article").first().evaluate((el) => el.clientWidth);
    const wideWidth = await measure();
    await reader.getByRole("button", { name: "窄", exact: true }).click();
    await expect.poll(measure).toBeLessThan(wideWidth);
    await page.setViewportSize({ width: 640, height: 370 });
    await expect(reader.getByRole("button", { name: "宽松", exact: true })).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goBack();
    await expect(size).toBeHidden();
    await expect(reader).toBeVisible();
    await page.goBack();
    await expect(reader).toBeHidden();
    await expect(source).toContainText("**Unsaved draft**");
  });
});
