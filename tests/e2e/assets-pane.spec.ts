import { expect, test } from "@playwright/test";

test("keeps the global attachment manager independent from the selected note", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "附件", exact: true }).click();

  await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();
  await expect(page.getByText("当前关联笔记")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "上传附件", exact: true })).toHaveCount(0);
});

test("deletes an attachment from the manager and accepts an idempotent retry", async ({ page }) => {
  const api = page.request;
  const notebooksResponse = await api.get("/api/v1/notebooks");
  expect(notebooksResponse.ok(), await notebooksResponse.text()).toBe(true);
  const notebooks = (await notebooksResponse.json() as { notebooks: Array<{ id: string }> }).notebooks;
  expect(notebooks[0]).toBeTruthy();

  const suffix = Date.now();
  const filename = `issue-314-${suffix}.txt`;
  const createMemoResponse = await api.post("/api/v1/memos", {
    data: {
      notebookId: notebooks[0]!.id,
      title: `Issue 314 attachment deletion ${suffix}`,
      contentMarkdown: "Attachment deletion E2E fixture.",
    },
  });
  expect(createMemoResponse.status(), await createMemoResponse.text()).toBe(201);
  const memoId = (await createMemoResponse.json() as { memo: { id: string } }).memo.id;
  let resourceId: string | null = null;

  try {
    const uploadResponse = await api.post(`/api/v1/memos/${memoId}/resources`, {
      multipart: {
        file: {
          name: filename,
          mimeType: "text/plain",
          buffer: Buffer.from("Issue 314 attachment deletion regression test."),
        },
      },
    });
    expect(uploadResponse.status(), await uploadResponse.text()).toBe(201);
    resourceId = (await uploadResponse.json() as { resource: { id: string } }).resource.id;

    await page.goto("/");
    await page.getByRole("button", { name: "附件", exact: true }).click();
    await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();
    await expect(page.getByText(filename, { exact: true })).toBeVisible();

    await page.getByRole("button", { name: `删除附件 ${filename}`, exact: true }).click();
    const confirmation = page.getByRole("dialog");
    await expect(confirmation.getByRole("heading", { name: "删除附件", exact: true })).toBeVisible();
    await confirmation.getByRole("button", { name: "删除", exact: true }).click();

    await expect(page.getByText(filename, { exact: true })).toHaveCount(0);
    const retryResponse = await api.delete(`/api/v1/resources/${resourceId}`);
    expect(retryResponse.status(), await retryResponse.text()).toBe(200);

    const resourcesResponse = await api.get("/api/v1/resources");
    expect(resourcesResponse.ok(), await resourcesResponse.text()).toBe(true);
    const resources = (await resourcesResponse.json() as { resources: Array<{ id: string }> }).resources;
    expect(resources.some((resource) => resource.id === resourceId)).toBe(false);
  } finally {
    if (resourceId) await api.delete(`/api/v1/resources/${resourceId}`);
    await api.delete(`/api/v1/memos/${memoId}`);
    await api.delete(`/api/v1/memos/${memoId}?permanent=1`);
  }
});

test("renames an attachment and downloads selected attachments as a zip archive", async ({ page }) => {
  const api = page.request;
  const notebooksResponse = await api.get("/api/v1/notebooks");
  expect(notebooksResponse.ok(), await notebooksResponse.text()).toBe(true);
  const notebooks = (await notebooksResponse.json() as { notebooks: Array<{ id: string }> }).notebooks;
  expect(notebooks[0]).toBeTruthy();

  const suffix = Date.now();
  const firstFilename = `issue-rename-${suffix}-first.txt`;
  const secondFilename = `issue-rename-${suffix}-second.txt`;
  const renamedFilename = `issue-rename-${suffix}-renamed.txt`;
  const createMemoResponse = await api.post("/api/v1/memos", {
    data: {
      notebookId: notebooks[0]!.id,
      title: `Attachment rename and archive ${suffix}`,
      contentMarkdown: "Attachment rename and archive E2E fixture.",
    },
  });
  expect(createMemoResponse.status(), await createMemoResponse.text()).toBe(201);
  const memoId = (await createMemoResponse.json() as { memo: { id: string } }).memo.id;
  const resourceIds: string[] = [];

  try {
    for (const [filename, content] of [[firstFilename, "First attachment."], [secondFilename, "Second attachment."]]) {
      const uploadResponse = await api.post(`/api/v1/memos/${memoId}/resources`, {
        multipart: {
          file: {
            name: filename,
            mimeType: "text/plain",
            buffer: Buffer.from(content),
          },
        },
      });
      expect(uploadResponse.status(), await uploadResponse.text()).toBe(201);
      resourceIds.push((await uploadResponse.json() as { resource: { id: string } }).resource.id);
    }

    await page.goto("/");
    await page.getByRole("button", { name: "附件", exact: true }).click();
    await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();
    await expect(page.getByText(firstFilename, { exact: true })).toBeVisible();

    await page.getByRole("button", { name: `重命名附件 ${firstFilename}`, exact: true }).click();
    const renameDialog = page.getByRole("dialog");
    await expect(renameDialog.getByRole("heading", { name: "重命名附件", exact: true })).toBeVisible();
    await renameDialog.getByLabel("文件名").fill(renamedFilename);
    await renameDialog.getByRole("button", { name: "保存", exact: true }).click();

    await expect(renameDialog).toBeHidden();
    await expect(page.getByText(renamedFilename, { exact: true })).toBeVisible();
    await expect(page.getByText(firstFilename, { exact: true })).toHaveCount(0);

    const resourcesResponse = await api.get("/api/v1/resources");
    expect(resourcesResponse.ok(), await resourcesResponse.text()).toBe(true);
    const resources = (await resourcesResponse.json() as { resources: Array<{ id: string; filename: string }> }).resources;
    expect(resources.find((resource) => resource.id === resourceIds[0])?.filename).toBe(renamedFilename);

    await page.getByRole("button", { name: "多选", exact: true }).click();
    await page.getByRole("checkbox", { name: `选择附件 ${renamedFilename}`, exact: true }).click();
    await page.getByRole("checkbox", { name: `选择附件 ${secondFilename}`, exact: true }).click();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "下载所选", exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^attachments-\d{8}\.zip$/);
  } finally {
    for (const resourceId of resourceIds) await api.delete(`/api/v1/resources/${resourceId}`);
    await api.delete(`/api/v1/memos/${memoId}`);
    await api.delete(`/api/v1/memos/${memoId}?permanent=1`);
  }
});
