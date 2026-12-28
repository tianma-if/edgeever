import { expect, test } from "@playwright/test";

test("keeps All notes selected when the demo notebook loads late", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const title = `Startup selection ${Date.now()}`;
  const response = await page.request.post("/api/v1/memos", {
    data: { notebookId: "nb_inbox", title, contentMarkdown: "Preview row for the startup race." },
  });
  expect(response.status()).toBe(201);
  const { memo } = await response.json() as { memo: { id: string } };

  let releaseNotebooks!: () => void;
  const notebookGate = new Promise<void>((resolve) => { releaseNotebooks = resolve; });
  await page.route(/\/api\/v1\/sync\/bootstrap(\?|$)/, async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    await route.fulfill({
      response,
      json: {
        ...snapshot,
        notebooks: snapshot.notebooks.filter(({ id }: { id: string }) => !id.startsWith("nb_demo_features")),
      },
    });
  });
  await page.route(/\/api\/v1\/notebooks(\?|$)/, async (route) => {
    await notebookGate;
    await route.continue();
  });

  try {
    await page.goto("/");
    const allNotes = page.getByRole("button", { name: "全部笔记", exact: true });
    await allNotes.click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    // The new memo is already visible before the debounced search commits. Wait
    // for the filtered result so the row cannot unmount before measuring it.
    await expect(page.getByRole("status").filter({ hasText: "1 条结果" })).toBeVisible();
    const row = page.locator(`article[data-memo-id="${memo.id}"]`);
    await expect(row).toBeVisible();
    expect(await row.boundingBox()).not.toBeNull();
    releaseNotebooks();
    await expect(page.getByRole("button", { name: /功能演示/ })).toBeVisible();
    await expect(allNotes).toHaveAttribute("aria-current", "page");
    await expect(row).toBeVisible();
  } finally {
    releaseNotebooks();
    await page.request.delete(`/api/v1/memos/${memo.id}`);
    await page.request.delete(`/api/v1/memos/${memo.id}?permanent=1`);
  }
});

test("validates a fixed startup target after the notebook catalog loads", async ({ page, request, baseURL }) => {
  const session = await request.get("/api/v1/auth/session");
  expect(session.ok()).toBeTruthy();
  const { user } = await session.json();
  const created = await request.post("/api/v1/notebooks", { data: { name: "Startup target" } });
  expect(created.status()).toBe(201);
  const { notebook } = await created.json() as { notebook: { id: string } };
  const target = page.locator(`[data-notebook-id="${notebook.id}"] [data-notebook-tree-button]`);

  await page.addInitScript(({ id, scope }) => {
    localStorage.setItem(`edgeever.startupNotebook:${scope}:preference`, JSON.stringify({ mode: "specific", notebookId: id }));
  }, { id: notebook.id, scope: `${new URL(baseURL!).origin}|${user?.id ?? "anonymous"}` });
  let releaseNotebooks!: () => void;
  const notebookGate = new Promise<void>((resolve) => { releaseNotebooks = resolve; });
  await page.route(/\/api\/v1\/sync\/bootstrap(\?|$)/, async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    await route.fulfill({
      response,
      json: { ...snapshot, notebooks: snapshot.notebooks.filter(({ id }: { id: string }) => id !== notebook.id) },
    });
  });
  await page.route(/\/api\/v1\/notebooks(\?|$)/, async (route) => {
    await notebookGate;
    await route.continue();
  });

  let deleted = false;
  try {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "全部笔记", exact: true })).toBeVisible();
    await expect(target).toHaveCount(0);
    releaseNotebooks();
    await expect(target).toHaveAttribute("aria-current", "page");

    const response = await request.delete(`/api/v1/notebooks/${notebook.id}`);
    expect(response.ok()).toBeTruthy();
    deleted = true;
    await page.reload();
    await expect(target).toHaveCount(0);
    await expect(page.getByRole("button", { name: "全部笔记", exact: true })).toHaveAttribute("aria-current", "page");
    await page.goto("/settings?tab=general");
    await expect(page.getByText("原笔记本已不可用，下次启动将打开全部笔记。")).toBeVisible();
  } finally {
    releaseNotebooks();
    if (!deleted) await request.delete(`/api/v1/notebooks/${notebook.id}`);
  }
});
