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

test("follows the selected note font for code and Markdown source by default", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem("edgeever.editorBodyFont", "custom");
    localStorage.setItem("edgeever.editorBodyFontCustom", "Sarasa Mono SC");
  });
  const memo = await createMemo(
    page,
    `Note font ${Date.now()}`,
    '正文 `inline`\n\n```javascript\nconst text = "中文";\n```',
  );

  try {
    const editor = await openMemo(page, memo);
    const font = /^"?Sarasa Mono SC"?,/;
    await expect(editor.locator("p").first()).toHaveCSS("font-family", font);
    await expect(editor.locator("p code")).toHaveCSS("font-family", font);
    await expect(editor.locator(".edgeever-code-source .hljs-string")).toHaveCSS("font-family", font);

    await page.getByRole("button", { name: "切换到 Markdown 源码", exact: true }).click();
    const lines = page.locator(".edgeever-markdown-source-editor .cm-line");
    await expect(lines.filter({ hasText: "正文" })).toHaveCSS("font-family", font);
    await expect(lines.filter({ hasText: "const text" })).toHaveCSS("font-family", font);
    const source = page.locator(".edgeever-markdown-source-editor .cm-content");
    await source.press("Control+Home");
    await source.press("ArrowRight");
    await source.press("Shift+ArrowRight");
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe("文");
  } finally {
    await deleteMemo(page, memo.id);
  }
});

test("overrides the selected note font for code and Markdown source independently", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem("edgeever.editorBodyFont", "custom");
    localStorage.setItem("edgeever.editorBodyFontCustom", "Arial");
  });
  await page.goto("/settings?tab=reading");
  const picker = page.getByRole("combobox", { name: "笔记等宽字体" });
  await expect(picker).toHaveText("跟随正文字体");
  await picker.click();
  await expect(page.getByRole("option", { name: /Maple Mono CN/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /JetBrains Mono/ })).toBeVisible();
  await page.getByRole("option", { name: "系统等宽字体" }).click();
  await expect(page.locator("html")).toHaveCSS("--editor-mono-font-family", /monospace$/);
  await picker.click();
  await page.getByRole("option", { name: "自定义", exact: true }).click();
  await page.getByRole("textbox", { name: "笔记等宽字体" }).fill("Sarasa Mono SC");
  await expect(page.getByRole("textbox", { name: "字体名称", exact: true })).toHaveValue("Arial");

  const memo = await createMemo(page, `Mono font ${Date.now()}`, "正文 `inline`\n\n```\nexample\n```");
  try {
    const editor = await openMemo(page, memo);
    const mono = /^"?Sarasa Mono SC"?,/;
    await expect(editor.locator("p").first()).toHaveCSS("font-family", /^Arial,/);
    await expect(editor.locator("p code")).toHaveCSS("font-family", mono);
    await expect(editor.locator(".edgeever-code-source")).toHaveCSS("font-family", mono);
    await page.getByRole("button", { name: "切换到 Markdown 源码", exact: true }).click();
    await expect(page.locator(".cm-line").first()).toHaveCSS("font-family", mono);

    await page.goto("/settings?tab=reading");
    await picker.click();
    await page.getByRole("option", { name: "跟随正文字体" }).click();
    await expect(page.locator("html")).toHaveCSS("--editor-mono-font-family", /^Arial,/);
  } finally {
    await deleteMemo(page, memo.id);
  }
});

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

test("reuses the last selected code block language within the editing session", async ({ page }) => {
  test.setTimeout(60_000);
  const title = `Code block language memory ${Date.now()}`;
  const memo = await createMemo(
    page,
    title,
    '```plaintext\nprint(1)\n```\n\nfirst target\n\nsecond target',
  );

  try {
    let editor = await openMemo(page, memo);
    const firstLanguage = editor.getByRole("combobox", { name: "代码语言" }).first();
    await firstLanguage.click();
    const languageSearch = page.getByRole("combobox", { name: "搜索语言" });
    await languageSearch.fill("py");
    await languageSearch.press("Enter");
    await expect(firstLanguage).toContainText("Python");

    await editor.getByText("first target", { exact: true }).click();
    await page.keyboard.press("Control+Alt+c");
    await expect(editor.getByRole("combobox", { name: "代码语言" }).last()).toContainText("Python");

    // A full reload starts a new editing session, so the memory must be gone.
    editor = await openMemo(page, memo);
    await editor.getByText("second target", { exact: true }).click();
    await page.keyboard.press("Control+Alt+c");
    await expect(editor.getByRole("combobox", { name: "代码语言" }).last()).toContainText("纯文本");
  } finally {
    await deleteMemo(page, memo.id);
  }
});

test("records a toolbar language selection and reuses it for slash-created blocks", async ({ page }) => {
  test.setTimeout(60_000);
  const title = `Code block toolbar memory ${Date.now()}`;
  const memo = await createMemo(
    page,
    title,
    '```plaintext\nprint(1)\n```\n\ncreate here',
  );

  try {
    const editor = await openMemo(page, memo);
    await editor.locator(".edgeever-code-source").first().click();
    const expandTools = page.getByRole("button", { name: "显示更多编辑工具", exact: true });
    if (await expandTools.isVisible().catch(() => false)) {
      await expandTools.click();
    }
    const toolbarLanguage = page
      .getByRole("toolbar", { name: "编辑器工具栏" })
      .getByRole("combobox", { name: "代码语言" });
    await expect(toolbarLanguage).toBeVisible();
    await toolbarLanguage.click();
    await page.getByRole("option", { name: "Ruby", exact: true }).click();
    await expect(editor.getByRole("combobox", { name: "代码语言" }).first()).toContainText("Ruby");

    await editor.getByText("create here", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    const slashMenu = page.getByLabel("插入功能菜单");
    await expect(slashMenu).toBeVisible();
    await slashMenu.getByText("代码块", { exact: true }).click();
    await expect(editor.getByRole("combobox", { name: "代码语言" }).last()).toContainText("Ruby");
  } finally {
    await deleteMemo(page, memo.id);
  }
});

test("deletes only the chosen code block from adjacent blocks after confirmation", async ({ page }) => {
  test.setTimeout(120_000);
  const title = `Delete adjacent code block ${Date.now()}`;
  const memo = await createMemo(
    page,
    title,
    [
      '```python title="first.py"',
      'print("first")',
      "```",
      '```javascript title="middle.js"',
      'console.log("middle")',
      "```",
      '```typescript title="last.ts"',
      "const last = 3;",
      "```",
    ].join("\n"),
  );

  try {
    const editor = await openMemo(page, memo);
    const blocks = editor.locator(".edgeever-code-block");
    await expect(blocks).toHaveCount(3);

    const middle = blocks.nth(1);
    await middle.getByRole("button", { name: "代码块操作" }).click();
    await page.getByRole("menuitem", { name: "删除代码块" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("确认删除代码块？");
    await expect(blocks).toHaveCount(3);
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(blocks).toHaveCount(3);

    await middle.getByRole("button", { name: "代码块操作" }).click();
    await page.getByRole("menuitem", { name: "删除代码块" }).click();
    await dialog.getByRole("button", { name: "删除", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await expect(blocks).toHaveCount(2);
    await expect(blocks.nth(0)).toContainText('print("first")');
    await expect(blocks.nth(0)).not.toContainText("console.log");
    await expect(blocks.nth(1)).toContainText("const last = 3;");
    await expect(blocks.nth(1)).not.toContainText("console.log");
    await expect(blocks.nth(0).getByRole("combobox", { name: "代码语言" })).toContainText("Python");
    await expect(blocks.nth(0).getByRole("textbox", { name: "代码块描述" })).toHaveValue("first.py");
    await expect(blocks.nth(1).getByRole("combobox", { name: "代码语言" })).toContainText("TypeScript");
    await expect(blocks.nth(1).getByRole("textbox", { name: "代码块描述" })).toHaveValue("last.ts");

    await expect.poll(async () => {
      const response = await page.request.get(`/api/v1/memos/${memo.id}`);
      const body = await response.json() as { memo: { contentMarkdown: string } };
      return body.memo.contentMarkdown.trimEnd();
    }, { timeout: 45_000 }).toBe(
      '```python title="first.py"\nprint("first")\n```\n\n```typescript title="last.ts"\nconst last = 3;\n```',
    );

    const reopenedEditor = await openMemo(page, memo);
    await expect(reopenedEditor.locator(".edgeever-code-block")).toHaveCount(2);
    await expect(reopenedEditor.locator(".edgeever-code-block").nth(0)).toContainText('print("first")');
    await expect(reopenedEditor.locator(".edgeever-code-block").nth(1)).toContainText("const last = 3;");
  } finally {
    await deleteMemo(page, memo.id);
  }
});

test("deletes the only code block and leaves an editable empty editor", async ({ page }) => {
  test.setTimeout(60_000);
  const title = `Delete only code block ${Date.now()}`;
  const memo = await createMemo(
    page,
    title,
    '```python title="only.py"\nprint("only")\n```',
  );

  try {
    const editor = await openMemo(page, memo);
    const blocks = editor.locator(".edgeever-code-block");
    await expect(blocks).toHaveCount(1);

    await blocks.getByRole("button", { name: "代码块操作" }).click();
    await page.getByRole("menuitem", { name: "删除代码块" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "删除", exact: true }).click();

    await expect(blocks).toHaveCount(0);
    await expect(editor).toBeEditable();
    await editor.click();
    await page.keyboard.type("still editable");
    await expect(editor).toContainText("still editable");
  } finally {
    await deleteMemo(page, memo.id);
  }
});

test("inserts a blank line between adjacent code blocks and saves it", async ({ page }) => {
  test.setTimeout(120_000);
  const title = `Insert line between code blocks ${Date.now()}`;
  const sourceMarkdown = [
    "```xml",
    "  <dependency>",
    "    <version />",
    "  </dependency>",
    "```",
    "```java",
    "  public class Demo {}",
    "```",
  ].join("\n");
  const memo = await createMemo(page, title, sourceMarkdown);

  const hasEmptyParagraphBetweenCodeBlocks = (editor: Locator) => editor.evaluate((element) => {
    const blocks = Array.from(element.querySelectorAll(".edgeever-code-block"));
    if (blocks.length !== 2) return false;
    const [first, second] = blocks;
    return Array.from(element.querySelectorAll("p")).some((paragraph) => (
      paragraph.textContent === ""
      && (first.compareDocumentPosition(paragraph) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      && (paragraph.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    ));
  });

  try {
    const editor = await openMemo(page, memo);
    const blocks = editor.locator(".edgeever-code-block");
    await expect(blocks).toHaveCount(2);
    await expect(blocks.nth(0)).toContainText("<dependency>");
    await expect(blocks.nth(1)).toContainText("public class Demo {}");

    const insertButton = editor.getByRole("button", { name: "在代码块之间插入空行" });
    await expect(insertButton).toHaveCount(1);
    await insertButton.hover();
    await insertButton.click();

    await expect(insertButton).toHaveCount(0);
    await expect.poll(() => hasEmptyParagraphBetweenCodeBlocks(editor)).toBe(true);
    await expect(blocks).toHaveCount(2);
    await expect(blocks.nth(0)).toContainText("<dependency>");
    await expect(blocks.nth(1)).toContainText("public class Demo {}");

    await expect.poll(async () => {
      const response = await page.request.get(`/api/v1/memos/${memo.id}`);
      const body = await response.json() as { memo: { contentMarkdown: string } };
      return body.memo.contentMarkdown.trimEnd();
    }, { timeout: 45_000 }).toBe(
      "```xml\n  <dependency>\n    <version />\n  </dependency>\n```\n\n\n```java\n  public class Demo {}\n```",
    );

    const reopenedEditor = await openMemo(page, memo);
    await expect(reopenedEditor.locator(".edgeever-code-block")).toHaveCount(2);
    await expect.poll(() => hasEmptyParagraphBetweenCodeBlocks(reopenedEditor)).toBe(true);
    await expect(reopenedEditor.locator(".edgeever-code-block").nth(0)).toContainText("<dependency>");
    await expect(reopenedEditor.locator(".edgeever-code-block").nth(1)).toContainText("public class Demo {}");
    await expect(reopenedEditor.getByRole("button", { name: "在代码块之间插入空行" })).toHaveCount(0);
  } finally {
    await deleteMemo(page, memo.id);
  }
});

test("deletes an inserted blank line without removing an adjacent empty code block", async ({ page }) => {
  test.setTimeout(60_000);
  const title = `Delete inserted line between code blocks ${Date.now()}`;
  const memo = await createMemo(
    page,
    title,
    ["```xml", "```", "```java", "```"].join("\n"),
  );

  try {
    const editor = await openMemo(page, memo);
    const blocks = editor.locator(".edgeever-code-block");
    await expect(blocks).toHaveCount(2);
    await expect(blocks.nth(0).getByRole("combobox", { name: "代码语言" })).toContainText("XML");
    await expect(blocks.nth(1).getByRole("combobox", { name: "代码语言" })).toContainText("Java");

    const insertButton = editor.getByRole("button", { name: "在代码块之间插入空行" });
    await expect(insertButton).toHaveCount(1);
    await insertButton.click();
    await expect(insertButton).toHaveCount(0);

    await page.keyboard.press("Backspace");

    await expect(blocks).toHaveCount(2);
    await expect(blocks.nth(0)).toContainText("XML");
    await expect(blocks.nth(1)).toContainText("Java");
    await expect(editor.getByRole("button", { name: "在代码块之间插入空行" })).toHaveCount(1);
  } finally {
    await deleteMemo(page, memo.id);
  }
});

test("deletes a Mermaid code block after confirmation while keeping adjacent code", async ({ page }) => {
  test.setTimeout(90_000);
  const title = `Delete Mermaid code block ${Date.now()}`;
  const memo = await createMemo(
    page,
    title,
    [
      '```mermaid title="diagram.mmd"',
      "flowchart TD",
      "  A --> B",
      "```",
      '```python title="keep.py"',
      'print("keep")',
      "```",
    ].join("\n"),
  );

  try {
    const editor = await openMemo(page, memo);
    const mermaidBlocks = editor.locator(".edgeever-mermaid-code-block");
    await expect(mermaidBlocks).toHaveCount(1);
    await mermaidBlocks.hover();

    await mermaidBlocks.getByRole("button", { name: "删除代码块" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("确认删除代码块？");
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(mermaidBlocks).toHaveCount(1);

    await mermaidBlocks.hover();
    await mermaidBlocks.getByRole("button", { name: "删除代码块" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "删除", exact: true }).click();

    await expect(mermaidBlocks).toHaveCount(0);
    const blocks = editor.locator(".edgeever-code-block");
    await expect(blocks).toHaveCount(1);
    await expect(blocks).toContainText('print("keep")');
    await expect(blocks.getByRole("combobox", { name: "代码语言" })).toContainText("Python");
    await expect(blocks.getByRole("textbox", { name: "代码块描述" })).toHaveValue("keep.py");

    await expect.poll(async () => {
      const response = await page.request.get(`/api/v1/memos/${memo.id}`);
      const body = await response.json() as { memo: { contentMarkdown: string } };
      return body.memo.contentMarkdown.trimEnd();
    }, { timeout: 45_000 }).toBe('```python title="keep.py"\nprint("keep")\n```');
  } finally {
    await deleteMemo(page, memo.id);
  }
});
