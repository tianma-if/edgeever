import { expect, test, type APIRequestContext } from "@playwright/test";

type FolderNode = { id: string; name: string; children?: FolderNode[] };

const flattenFolders = (folders: FolderNode[]): FolderNode[] => folders.flatMap((folder) => [
  folder,
  ...flattenFolders(folder.children ?? []),
]);

const getResourceFolders = async (request: APIRequestContext) => {
  const response = await request.get("/api/v1/resource-folders/tree");
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json() as { folders: FolderNode[] }).folders;
};

test("keeps the global attachment manager independent from the selected note", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "附件", exact: true }).click();

  await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();
  await expect(page.getByText("当前关联笔记")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "上传附件", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "新建文件夹", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "新建文本", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "上传文件", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "图片", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "文档", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "其他", exact: true })).toBeVisible();
});

test("deletes a standalone attachment from the manager and accepts an idempotent retry", async ({ page, request }) => {
  const rootFolder = (await getResourceFolders(request))[0];
  expect(rootFolder).toBeTruthy();

  const suffix = Date.now();
  const filename = `issue-314-${suffix}.txt`;
  let resourceId: string | null = null;

  try {
    const uploadResponse = await request.post(`/api/v1/resource-folders/${rootFolder!.id}/resources`, {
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
    const retryResponse = await request.delete(`/api/v1/resources/${resourceId}`);
    expect(retryResponse.status(), await retryResponse.text()).toBe(200);

    const resourcesResponse = await request.get(`/api/v1/resource-folders/${rootFolder!.id}/items?limit=200`);
    expect(resourcesResponse.ok(), await resourcesResponse.text()).toBe(true);
    const resources = (await resourcesResponse.json() as { resources: Array<{ id: string }> }).resources;
    expect(resources.some((resource) => resource.id === resourceId)).toBe(false);
    resourceId = null;
  } finally {
    if (resourceId) await request.delete(`/api/v1/resources/${resourceId}`);
  }
});

test("creates nested folders, edits and renames a text file, then serves its shared content", async ({ page, request }) => {
  const suffix = Date.now();
  const folderName = `E2E assets ${suffix}`;
  const childName = "Nested";
  const filename = `draft-${suffix}.ts`;
  const renamed = `edited-${suffix}.ts`;
  let folderId: string | null = null;
  let childId: string | null = null;
  let resourceId: string | null = null;
  let shareId: string | null = null;

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "附件", exact: true }).click();
    await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "新建文件夹", exact: true }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("名称", { exact: true }).fill(folderName);
    const folderResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/v1/resource-folders"
    ));
    await dialog.getByRole("button", { name: "新建文件夹", exact: true }).click();
    const folderResponse = await folderResponsePromise;
    expect(folderResponse.status()).toBe(201);
    folderId = (await folderResponse.json() as { folder: { id: string } }).folder.id;
    await expect(page.getByText(folderName, { exact: true })).toBeVisible();

    await page.getByRole("button", { name: `打开文件夹 ${folderName}`, exact: true }).click();
    await page.getByRole("button", { name: "新建文件夹", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("名称", { exact: true }).fill(childName);
    const childResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/v1/resource-folders"
    ));
    await dialog.getByRole("button", { name: "新建文件夹", exact: true }).click();
    const childResponse = await childResponsePromise;
    expect(childResponse.status()).toBe(201);
    childId = (await childResponse.json() as { folder: { id: string } }).folder.id;
    await page.getByRole("button", { name: `打开文件夹 ${childName}`, exact: true }).click();

    await page.getByRole("button", { name: "新建文本", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "新建文本文件" });
    await dialog.getByLabel("名称", { exact: true }).fill(filename);
    await dialog.getByLabel("内容", { exact: true }).fill("const version = 1;\n");
    const createResourceResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/v1/resource-folders/text"
    ));
    await dialog.getByRole("button", { name: "创建文件", exact: true }).click();
    const createResourceResponse = await createResourceResponsePromise;
    expect(createResourceResponse.status()).toBe(201);
    resourceId = (await createResourceResponse.json() as { resource: { id: string } }).resource.id;

    const editor = page.getByRole("dialog", { name: `编辑 ${filename}`, exact: true });
    await expect(editor).toBeVisible();
    await editor.getByLabel(`${filename} 的文本内容`, { exact: true }).fill("const version = 2;\n");
    const saveResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "PUT"
      && /\/api\/v1\/resources\/[^/]+\/content$/.test(new URL(response.url()).pathname)
    ));
    await editor.getByRole("button", { name: "保存", exact: true }).click();
    const saveResponse = await saveResponsePromise;
    expect(saveResponse.status(), await saveResponse.text()).toBe(200);
    await expect(editor.getByText("已保存", { exact: true })).toBeVisible();
    await editor.getByRole("button", { name: "返回上一页", exact: true }).click();

    await page.getByText(filename, { exact: true }).hover();
    await page.getByRole("button", { name: `重命名 ${filename}`, exact: true }).click();
    dialog = page.getByRole("dialog", { name: "重命名文件", exact: true });
    await dialog.getByLabel("名称", { exact: true }).fill(renamed);
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.getByText(renamed, { exact: true })).toBeVisible();

    const folders = flattenFolders(await getResourceFolders(request));
    expect(folders.find((folder) => folder.id === folderId)?.name).toBe(folderName);
    expect(folders.find((folder) => folder.id === childId)?.name).toBe(childName);

    const itemsResponse = await request.get(`/api/v1/resource-folders/${childId}/items?limit=50&query=${encodeURIComponent(renamed)}`);
    expect(itemsResponse.ok(), await itemsResponse.text()).toBe(true);
    const items = await itemsResponse.json() as { resources: Array<{ id: string; filename: string }> };
    const resource = items.resources.find((item) => item.filename === renamed);
    expect(resource).toBeTruthy();
    expect(resource!.id).toBe(resourceId);

    const contentResponse = await request.get(`/api/v1/resources/${resourceId}/content`);
    expect(contentResponse.ok(), await contentResponse.text()).toBe(true);
    expect((await contentResponse.json() as { text: string }).text).toBe("const version = 2;\n");

    const createShareResponse = await request.post("/api/v1/asset-shares", { data: { resourceId } });
    expect(createShareResponse.status(), await createShareResponse.text()).toBe(201);
    const share = (await createShareResponse.json() as { share: { id: string; token: string } }).share;
    shareId = share.id;

    const publicShareResponse = await request.get(`/api/public/asset-shares/${share.token}`);
    expect(publicShareResponse.ok(), await publicShareResponse.text()).toBe(true);
    const publicShare = (await publicShareResponse.json() as {
      share: {
        target: { type: string };
        resources: Array<{ id: string; url: string }>;
      };
    }).share;
    expect(publicShare.target.type).toBe("resource");
    const sharedResource = publicShare.resources.find((item) => item.id === resourceId);
    expect(sharedResource).toBeTruthy();
    const rawResponse = await request.get(sharedResource!.url);
    expect(rawResponse.ok(), await rawResponse.text()).toBe(true);
    expect(await rawResponse.text()).toBe("const version = 2;\n");
  } finally {
    if (shareId) await request.delete(`/api/v1/asset-shares/${shareId}`);
    if (resourceId) await request.delete(`/api/v1/resources/${resourceId}`);
    if (childId) await request.delete(`/api/v1/resource-folders/${childId}`);
    if (folderId) await request.delete(`/api/v1/resource-folders/${folderId}`);
  }
});
