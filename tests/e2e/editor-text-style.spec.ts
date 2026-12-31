import { expect, test, type Locator, type Page } from "@playwright/test";

const ENTRY = "文字样式";
const SOURCE = "Alpha beta gamma";

const createMemo = async (page: Page, title: string, contentMarkdown: string) => {
  const notebooksResponse = await page.request.get("/api/v1/notebooks");
  expect(notebooksResponse.ok()).toBe(true);
  const notebooks = await notebooksResponse.json() as { notebooks: Array<{ id: string }> };
  const notebookId = notebooks.notebooks[0]?.id;
  expect(notebookId).toBeTruthy();

  const createResponse = await page.request.post("/api/v1/memos", {
    data: { notebookId, title, contentMarkdown },
  });
  expect(createResponse.status()).toBe(201);
  return (await createResponse.json() as { memo: { id: string } }).memo;
};

const deleteMemo = async (page: Page, memoId: string) => {
  await page.request.delete(`/api/v1/memos/${memoId}`);
  await page.request.delete(`/api/v1/memos/${memoId}?permanent=1`);
};

const openMemo = async (page: Page, memo: { id: string }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "全部笔记", exact: true }).click();
  await page.locator(`[data-memo-id="${memo.id}"]`).locator("button").first().click();
  const editor = page.locator(".ProseMirror[contenteditable='true']");
  await expect(editor).toBeEditable();
  await editor.click();
  return editor;
};

// The toolbar folds wrapped rows away; expand it first if the entry ended up there.
const entryButton = async (page: Page) => {
  const expand = page.getByRole("button", { name: "显示更多编辑工具" });
  if (await expand.isVisible()) await expand.click();
  return page.getByRole("button", { name: ENTRY, exact: true });
};

const openStylePanel = async (page: Page) => {
  const entry = await entryButton(page);
  await expect(entry).toBeEnabled();
  await entry.click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  return panel;
};

const selectEditorText = async (editor: Locator, text: string) => {
  const selected = await editor.evaluate((element, needle) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.textContent ?? "";
      const start = value.indexOf(needle);
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + needle.length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      element.dispatchEvent(new Event("selectionchange", { bubbles: true }));
      element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      return selection?.toString() ?? "";
    }
    return "";
  }, text);

  expect(selected).toBe(text);
};

test.describe("editor text style tools", () => {
  test("font size tools change only the selected text, stepping from its current size", async ({ page }) => {
    const memo = await createMemo(page, `Text style size ${Date.now()}`, SOURCE);

    try {
      const editor = await openMemo(page, memo);
      await selectEditorText(editor, "beta");
      const panel = await openStylePanel(page);
      const styled = editor.locator('span[style*="font-size"]');

      await panel.getByRole("button", { name: "放大字号" }).click();
      await expect(styled).toHaveText("beta");
      await expect(styled).toHaveAttribute("style", /font-size:\s*1\.25em/);
      await expect(editor).toHaveText(SOURCE);

      // The panel stays open and keeps the selection, so a size can be stepped more than once.
      await panel.getByRole("button", { name: "放大字号" }).click();
      await expect(styled).toHaveAttribute("style", /font-size:\s*1\.5em/);
      await expect(styled).toHaveText("beta");
      await expect(panel).toBeVisible();

      await panel.getByRole("button", { name: "缩小字号" }).click();
      await expect(styled).toHaveAttribute("style", /font-size:\s*1\.25em/);
      await panel.getByRole("button", { name: "缩小字号" }).click();
      await expect(styled).toHaveCount(0);
      await expect(editor).toHaveText(SOURCE);
      await expect(panel.getByRole("button", { name: "缩小字号" })).toBeEnabled();

      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(editor).toBeFocused();
    } finally {
      await deleteMemo(page, memo.id);
    }
  });

  test("text color and background color apply to the selection and persist with the note", async ({ page }) => {
    test.setTimeout(90_000);
    const memo = await createMemo(page, `Text style color ${Date.now()}`, SOURCE);

    try {
      let editor = await openMemo(page, memo);
      await selectEditorText(editor, "beta");
      const panel = await openStylePanel(page);
      const colored = editor.locator('span[style*="color"]');

      await panel.getByRole("button", { name: "文字颜色 #dc2626" }).click();
      await expect(colored).toHaveText("beta");
      // Browsers normalize hex colors in the rendered style attribute.
      await expect(colored).toHaveCSS("color", "rgb(220, 38, 38)");

      // Backgrounds are translucent tints so dark editor themes keep their light text readable.
      await panel.getByRole("button", { name: "背景颜色 #dc2626" }).click();
      await expect(colored).toHaveCSS("background-color", "rgba(220, 38, 38, 0.25)");
      await expect(editor).toHaveText(SOURCE);
      await expect(editor.locator('span[style*="color"]')).toHaveCount(1);

      await panel.getByRole("button", { name: "背景颜色 默认" }).click();
      await expect(colored).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(colored).toHaveCSS("color", "rgb(220, 38, 38)");
      await panel.getByRole("button", { name: "背景颜色 #dc2626" }).click();

      // The custom picker covers colors that are not on the swatch row.
      await panel.getByLabel("自定义颜色").first().evaluate((input: HTMLInputElement) => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setValue?.call(input, "#1d4ed8");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await expect(colored).toHaveCSS("color", "rgb(29, 78, 216)");

      await expect.poll(async () => {
        const response = await page.request.get(`/api/v1/memos/${memo.id}`);
        const body = await response.json() as { memo: { contentJson: unknown } };
        return JSON.stringify(body.memo.contentJson);
      }, { timeout: 45_000 }).toContain('"backgroundColor":"rgba(220, 38, 38, 0.25)"');

      editor = await openMemo(page, memo);
      await expect(editor.locator('span[style*="color"]')).toHaveText("beta");
      await expect(editor.locator('span[style*="color"]')).toHaveCSS("color", "rgb(29, 78, 216)");
    } finally {
      await deleteMemo(page, memo.id);
    }
  });

  test("the text style entry stays disabled until text is selected", async ({ page }) => {
    const memo = await createMemo(page, `Text style disabled ${Date.now()}`, "Nothing selected here");

    try {
      await openMemo(page, memo);
      const entry = await entryButton(page);
      await expect(entry).toBeDisabled();
      // A disabled button ignores pointer events; hover through it to reach the tooltip wrapper.
      await entry.hover({ force: true });
      await expect(page.getByRole("tooltip")).toHaveText("文字样式 · 请先选中要设置的文本");
    } finally {
      await deleteMemo(page, memo.id);
    }
  });

  test("pasting styled text from outside keeps the previous plain behavior", async ({ page }) => {
    const memo = await createMemo(page, `Text style paste ${Date.now()}`, "Existing paragraph");

    try {
      const editor = await openMemo(page, memo);
      await editor.press("ControlOrMeta+End");
      await editor.press("Enter");
      await editor.evaluate((element) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", "pasted");
        clipboardData.setData(
          "text/html",
          '<span style="color: red; font-size: 24px; font-family: serif">pasted</span>',
        );
        element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
      });

      await expect(editor).toContainText("pasted");
      await expect(editor.locator('span[style*="color"]')).toHaveCount(0);
      await expect(editor.locator('span[style*="font-size"]')).toHaveCount(0);
    } finally {
      await deleteMemo(page, memo.id);
    }
  });
});
