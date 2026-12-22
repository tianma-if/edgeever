import { expect, test, type Locator, type Page } from "@playwright/test";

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
  return editor;
};

const languageSelect = (editor: Locator) => editor.getByRole("combobox", { name: "代码语言" });
const descriptionInput = (editor: Locator) => editor.getByRole("textbox", { name: "代码块描述" });

test("switches a code block language and saves its description", async ({ page }) => {
  test.setTimeout(90_000);
  const title = `Code block heading ${Date.now()}`;
  const memo = await createMemo(
    page,
    title,
    '```plaintext title="demo.py"\nprint("hello")\n```',
  );

  try {
    let editor = await openMemo(page, memo);
    await expect(languageSelect(editor)).toContainText("纯文本");
    await expect(descriptionInput(editor)).toHaveValue("demo.py");

    await languageSelect(editor).click();
    const languageSearch = page.getByRole("combobox", { name: "搜索语言" });
    await expect(languageSearch).toBeVisible();
    await languageSearch.fill("py");
    // Confirm from the keyboard immediately: filtering must already be in step with the query.
    await languageSearch.press("Enter");
    await expect(languageSelect(editor)).toContainText("Python");
    await expect(descriptionInput(editor)).toHaveValue("demo.py");
    await expect(editor.locator(".hljs-string").first()).toHaveText('"hello"');

    await languageSelect(editor).click();
    await expect(languageSearch).toBeVisible();
    await languageSearch.fill("py");
    await expect(page.getByRole("option", { name: "JavaScript", exact: true })).toHaveCount(0);
    await expect(page.getByRole("option", { name: "Python", exact: true })).toBeVisible();
    await page.getByRole("option", { name: "Python", exact: true }).click();
    await expect(languageSelect(editor)).toContainText("Python");
    await expect(descriptionInput(editor)).toHaveValue("demo.py");

    await languageSelect(editor).click();
    await languageSearch.fill("javascript");
    await languageSearch.press("Enter");
    await expect(languageSelect(editor)).toContainText("JavaScript");

    await languageSelect(editor).click();
    await languageSearch.fill("java");
    // JavaScript still matches "java", but Enter must choose the top match Java.
    await languageSearch.press("Enter");
    await expect(languageSelect(editor)).toContainText("Java");
    await expect(languageSelect(editor)).not.toContainText("JavaScript");

    await languageSelect(editor).click();
    await languageSearch.fill("py");
    await languageSearch.press("Enter");
    await expect(languageSelect(editor)).toContainText("Python");

    const longDescription = "超长代码块描述".repeat(20);
    await descriptionInput(editor).fill(longDescription);
    await descriptionInput(editor).press("Enter");
    await expect(descriptionInput(editor)).toHaveValue(longDescription);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await descriptionInput(editor).hover();
    await expect(page.getByRole("tooltip")).toHaveText(longDescription);

    const maxDescription = "x".repeat(200);
    await descriptionInput(editor).fill(maxDescription);
    await expect(editor.getByText("已达 200 字上限")).toBeVisible();
    await descriptionInput(editor).press("x");
    await expect(descriptionInput(editor)).toHaveValue(maxDescription);

    await descriptionInput(editor).fill("互动示例.py");
    await expect(editor.getByText("已达 200 字上限")).toHaveCount(0);
    await descriptionInput(editor).press("Enter");
    await expect(descriptionInput(editor)).toHaveValue("互动示例.py");

    await expect.poll(async () => {
      const response = await page.request.get(`/api/v1/memos/${memo.id}`);
      const body = await response.json() as { memo: { contentMarkdown: string } };
      return body.memo.contentMarkdown.trimEnd();
    }, { timeout: 45_000 }).toBe('```python title="互动示例.py"\nprint("hello")\n```');

    editor = await openMemo(page, memo);
    await expect(languageSelect(editor)).toContainText("Python");
    await expect(descriptionInput(editor)).toHaveValue("互动示例.py");
  } finally {
    await deleteMemo(page, memo.id);
  }
});

test("resets an unknown raw code block language to plain text", async ({ page }) => {
  test.setTimeout(60_000);
  const title = `Unknown code language ${Date.now()}`;
  const memo = await createMemo(
    page,
    title,
    '```unknown-lang\nprint("hello")\n```',
  );

  try {
    const editor = await openMemo(page, memo);
    await expect(languageSelect(editor)).toContainText("unknown-lang");

    await languageSelect(editor).click();
    const languageSearch = page.getByRole("combobox", { name: "搜索语言" });
    await languageSearch.fill("纯文本");
    await page.getByRole("option", { name: "纯文本", exact: true }).click();
    await expect(languageSelect(editor)).toContainText("纯文本");
  } finally {
    await deleteMemo(page, memo.id);
  }
});
