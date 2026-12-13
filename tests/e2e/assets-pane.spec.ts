import { expect, test, type APIRequestContext } from "@playwright/test";
import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";
import { readFile } from "node:fs/promises";

type FolderNode = { id: string; name: string; children?: FolderNode[] };

const flattenFolders = (folders: FolderNode[]): FolderNode[] => folders.flatMap((folder) => [
  folder,
  ...flattenFolders(folder.children ?? []),
]);

const getResourceFolders = async (request: APIRequestContext) => {
  const response = await request.get("/api/v1/assets/tree");
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json() as { folders: FolderNode[] }).folders;
};

const deleteAssetSharesForResources = async (request: APIRequestContext, resourceIds: string[]) => {
  const response = await request.get("/api/v1/assets/shares?limit=100");
  if (!response.ok()) return;
  const shares = (await response.json() as {
    shares: Array<{ id: string; resourceId: string | null }>;
  }).shares;
  const selected = new Set(resourceIds);
  for (const share of shares.filter((item) => item.resourceId && selected.has(item.resourceId))) {
    await request.delete(`/api/v1/assets/shares/${share.id}`);
  }
};

const listZipEntries = async (path: string) => {
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(path)])));
  const entries = await reader.getEntries();
  return {
    names: entries.map((entry) => entry.filename).sort(),
    text: async (name: string) => {
      const entry = entries.find((candidate) => candidate.filename === name);
      if (!entry?.getData) throw new Error(`Missing ZIP entry: ${name}`);
      return entry.getData(new BlobWriter("text/plain")).then((blob) => blob.text());
    },
    close: () => reader.close(),
  };
};

test("keeps the global attachment manager independent from the selected note", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "附件", exact: true }).click();

  await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();
  await expect(page.getByTestId("assets-toolbar")).toHaveAttribute("data-layout", "upstream");
  const toolbar = page.getByTestId("assets-toolbar");
  await expect(page.getByText("当前关联笔记")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "上传附件", exact: true })).toHaveCount(0);
  await expect(toolbar.getByRole("button", { name: "新建文件夹", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "新建文本", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "上传文件", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "图片", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "文档", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "其他", exact: true })).toBeVisible();
  const sharedButtonBox = await page.getByRole("button", { name: "与我共享", exact: true }).boundingBox();
  const breadcrumbBox = await page.getByRole("navigation", { name: "附件目录路径", exact: true }).boundingBox();
  expect(sharedButtonBox).not.toBeNull();
  expect(breadcrumbBox).not.toBeNull();
  expect(Math.abs(sharedButtonBox!.y - breadcrumbBox!.y)).toBeLessThan(16);
  const newFolderClass = await toolbar.getByRole("button", { name: "新建文件夹", exact: true }).getAttribute("class");
  const uploadClass = await toolbar.getByRole("button", { name: "上传文件", exact: true }).getAttribute("class");
  expect(uploadClass).toBe(newFolderClass);
});

test("downloads files, folders, and the current multi-selection", async ({ page, request }) => {
  const rootFolder = (await getResourceFolders(request))[0];
  expect(rootFolder).toBeTruthy();
  const suffix = Date.now();
  const folderName = `Download folder ${suffix}`;
  const nestedFolderName = "Nested";
  const rootFilename = `root-${suffix}.txt`;
  const childFilename = `child-${suffix}.txt`;
  const nestedFilename = `nested-${suffix}.txt`;
  const resourceIds: string[] = [];
  let folderId: string | null = null;
  let nestedFolderId: string | null = null;

  try {
    const createResource = async (parentId: string, filename: string, content: string) => {
      const response = await request.post(`/api/v1/assets/folders/${encodeURIComponent(parentId)}/text`, {
        data: { folderId: parentId, filename, content },
      });
      expect(response.status(), await response.text()).toBe(201);
      resourceIds.push((await response.json() as { resource: { id: string } }).resource.id);
    };

    const folderResponse = await request.post("/api/v1/assets/folders", {
      data: { name: folderName, parentId: rootFolder!.id },
    });
    expect(folderResponse.status(), await folderResponse.text()).toBe(201);
    folderId = (await folderResponse.json() as { folder: { id: string } }).folder.id;

    const nestedResponse = await request.post("/api/v1/assets/folders", {
      data: { name: nestedFolderName, parentId: folderId },
    });
    expect(nestedResponse.status(), await nestedResponse.text()).toBe(201);
    nestedFolderId = (await nestedResponse.json() as { folder: { id: string } }).folder.id;

    await createResource(rootFolder!.id, rootFilename, "root download");
    await createResource(folderId, childFilename, "child download");
    await createResource(nestedFolderId, nestedFilename, "nested download");

    await page.goto("/");
    await page.getByRole("button", { name: "附件", exact: true }).click();
    await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();

    const rootCard = page.locator("article").filter({ hasText: rootFilename });
    await rootCard.hover();
    const fileDownload = page.waitForEvent("download");
    await rootCard.getByRole("button", { name: `下载文件 ${rootFilename}`, exact: true }).click();
    const downloadedFile = await fileDownload;
    expect(downloadedFile.suggestedFilename()).toBe(rootFilename);
    expect(await readFile((await downloadedFile.path())!, "utf8")).toBe("root download");

    const folderCard = page.locator("article").filter({ hasText: folderName });
    await folderCard.hover();
    const folderDownload = page.waitForEvent("download");
    await folderCard.getByRole("button", { name: `打包下载文件夹 ${folderName}`, exact: true }).click();
    const downloadedFolder = await folderDownload;
    expect(downloadedFolder.suggestedFilename()).toBe(`${folderName}.zip`);
    const folderZip = await listZipEntries((await downloadedFolder.path())!);
    expect(folderZip.names).toContain(`${folderName}/${childFilename}`);
    expect(folderZip.names).toContain(`${folderName}/${nestedFolderName}/${nestedFilename}`);
    expect(await folderZip.text(`${folderName}/${childFilename}`)).toBe("child download");
    await folderZip.close();

    await page.getByRole("button", { name: "多选", exact: true }).click();
    await page.locator("article").filter({ hasText: rootFilename })
      .getByRole("checkbox", { name: `选择附件 ${rootFilename}`, exact: true }).click();
    await page.locator("article").filter({ hasText: folderName })
      .getByRole("checkbox", { name: `选择附件 ${folderName}`, exact: true }).click();
    await expect(page.getByText("已选 2 项", { exact: true })).toBeVisible();

    const selectionDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "下载所选 (2)", exact: true }).click();
    const downloadedSelection = await selectionDownload;
    expect(downloadedSelection.suggestedFilename()).toMatch(/^attachments-\d{8}\.zip$/);
    const selectionZip = await listZipEntries((await downloadedSelection.path())!);
    expect(selectionZip.names).toContain(rootFilename);
    expect(selectionZip.names).toContain(`${folderName}/${nestedFolderName}/${nestedFilename}`);
    expect(await selectionZip.text(rootFilename)).toBe("root download");
    await selectionZip.close();
  } finally {
    for (const resourceId of resourceIds) await request.delete(`/api/v1/resources/${resourceId}`);
    if (nestedFolderId) await request.delete(`/api/v1/assets/folders/${nestedFolderId}`);
    if (folderId) await request.delete(`/api/v1/assets/folders/${folderId}`);
  }
});

test("deletes a standalone attachment from the manager and accepts an idempotent retry", async ({ page, request }) => {
  const rootFolder = (await getResourceFolders(request))[0];
  expect(rootFolder).toBeTruthy();

  const suffix = Date.now();
  const filename = `issue-314-${suffix}.txt`;
  let resourceId: string | null = null;

  try {
    const uploadResponse = await request.post(`/api/v1/assets/folders/${rootFolder!.id}/files`, {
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

    await page.locator("article").filter({ hasText: filename }).hover();
    await page.getByRole("button", { name: `删除附件 ${filename}`, exact: true }).click();
    const confirmation = page.getByRole("dialog");
    await expect(confirmation.getByRole("heading", { name: "删除附件", exact: true })).toBeVisible();
    await confirmation.getByRole("button", { name: "删除", exact: true }).click();

    await expect(page.getByText(filename, { exact: true })).toHaveCount(0);
    const retryResponse = await request.delete(`/api/v1/resources/${resourceId}`);
    expect(retryResponse.status(), await retryResponse.text()).toBe(200);

    const resourcesResponse = await request.get(`/api/v1/assets/folders/${rootFolder!.id}/items?limit=200`);
    expect(resourcesResponse.ok(), await resourcesResponse.text()).toBe(true);
    const resources = (await resourcesResponse.json() as { resources: Array<{ id: string }> }).resources;
    expect(resources.some((resource) => resource.id === resourceId)).toBe(false);
    resourceId = null;
  } finally {
    if (resourceId) await request.delete(`/api/v1/resources/${resourceId}`);
  }
});

test("selects from the grid checkbox and opens batch sharing", async ({ page, request }) => {
  const rootFolder = (await getResourceFolders(request))[0];
  expect(rootFolder).toBeTruthy();
  const suffix = Date.now();
  const filenames = [`selected-a-${suffix}.txt`, `selected-b-${suffix}.txt`];
  const resourceIds: string[] = [];

  try {
    for (const filename of filenames) {
      const response = await request.post(`/api/v1/assets/folders/${encodeURIComponent(rootFolder!.id)}/text`, {
        data: { folderId: rootFolder!.id, filename, content: `${filename}\n` },
      });
      expect(response.status(), await response.text()).toBe(201);
      resourceIds.push((await response.json() as { resource: { id: string } }).resource.id);
    }

    await page.goto("/");
    await page.getByRole("button", { name: "附件", exact: true }).click();
    await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "多选", exact: true }).click();

    const firstCard = page.locator("article").filter({ hasText: filenames[0] });
    const secondCard = page.locator("article").filter({ hasText: filenames[1] });
    const firstCheckbox = firstCard.getByRole("checkbox", { name: `选择附件 ${filenames[0]}`, exact: true });

    await firstCheckbox.click();
    await expect(page.getByText("已选 1 项", { exact: true })).toBeVisible();
    await firstCheckbox.click();
    await expect(page.getByText("已选 0 项", { exact: true })).toBeVisible();
    await firstCheckbox.click();
    await secondCard.getByRole("checkbox", { name: `选择附件 ${filenames[1]}`, exact: true }).click();
    await expect(page.getByText("已选 2 项", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "分享", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "分享所选附件", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("combobox")).toHaveCount(0);
    await expect(dialog.getByText("已选 2 项", { exact: true })).toBeVisible();
    await expect(dialog.getByText("待创建 2 个公开链接", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("tree", { name: "即将分享的文件和文件夹", exact: true })).toBeVisible();
    await expect(dialog.getByText(filenames[0], { exact: true })).toBeVisible();
    await expect(dialog.getByText(filenames[1], { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "创建全部链接", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "复制全部链接", exact: true })).toBeVisible();
    const secondTarget = dialog.getByRole("button").filter({ hasText: filenames[1] });
    await expect(secondTarget).toBeVisible();
    await secondTarget.click();
    await expect(secondTarget).toHaveAttribute("aria-pressed", "true");
  } finally {
    await deleteAssetSharesForResources(request, resourceIds);
    for (const resourceId of resourceIds) await request.delete(`/api/v1/resources/${resourceId}`);
  }
});

test("single files and folders use the unified share picker", async ({ page, request }) => {
  const rootFolder = (await getResourceFolders(request))[0];
  expect(rootFolder).toBeTruthy();
  const suffix = Date.now();
  const folderName = `Shared folder ${suffix}`;
  const filename = `shared-file-${suffix}.txt`;
  let folderId: string | null = null;
  let resourceId: string | null = null;

  try {
    const folderResponse = await request.post("/api/v1/assets/folders", {
      data: { name: folderName, parentId: rootFolder!.id },
    });
    expect(folderResponse.status(), await folderResponse.text()).toBe(201);
    folderId = (await folderResponse.json() as { folder: { id: string } }).folder.id;

    const resourceResponse = await request.post(`/api/v1/assets/folders/${encodeURIComponent(folderId)}/text`, {
      data: { folderId, filename, content: `${filename}\n` },
    });
    expect(resourceResponse.status(), await resourceResponse.text()).toBe(201);
    resourceId = (await resourceResponse.json() as { resource: { id: string } }).resource.id;

    await page.goto("/");
    await page.getByRole("button", { name: "附件", exact: true }).click();
    await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();

    const folderCard = page.locator("article").filter({ hasText: folderName });
    await folderCard.hover();
    await folderCard.getByRole("button", { name: "分享", exact: true }).click();

    const folderDialog = page.getByRole("dialog", { name: folderName, exact: true });
    await expect(folderDialog.getByText("已选 1 项", { exact: true })).toBeVisible();
    await expect(folderDialog.getByText("待创建 1 个公开链接", { exact: true })).toBeVisible();
    await expect(folderDialog.getByRole("tree", { name: "即将分享的文件和文件夹", exact: true })).toBeVisible();
    await expect(folderDialog.getByRole("button", { name: "创建分享链接", exact: true })).toBeVisible();
    await folderDialog.getByRole("tab", { name: "站内共享", exact: true }).click();
    await expect(folderDialog.getByText("选择用户共享只读访问；已有共享将自动跳过。", { exact: true })).toBeVisible();
    await expect(folderDialog.getByRole("tree", { name: "即将分享的文件和文件夹", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: `打开文件夹 ${folderName}`, exact: true }).click();
    const fileCard = page.locator("article").filter({ hasText: filename });
    await fileCard.hover();
    await fileCard.getByRole("button", { name: "分享", exact: true }).click();

    const fileDialog = page.getByRole("dialog", { name: filename, exact: true });
    await expect(fileDialog.getByText("已选 1 项", { exact: true })).toBeVisible();
    await expect(fileDialog.getByText("待创建 1 个公开链接", { exact: true })).toBeVisible();
    await expect(fileDialog.getByRole("tree", { name: "即将分享的文件和文件夹", exact: true })).toBeVisible();
    await expect(fileDialog.getByRole("button", { name: "创建分享链接", exact: true })).toBeVisible();
    await fileDialog.getByRole("tab", { name: "站内共享", exact: true }).click();
    await expect(fileDialog.getByText("选择用户共享只读访问；已有共享将自动跳过。", { exact: true })).toBeVisible();
    await expect(fileDialog.getByRole("tree", { name: "即将分享的文件和文件夹", exact: true })).toBeVisible();
  } finally {
    if (resourceId) await request.delete(`/api/v1/resources/${resourceId}`);
    if (folderId) await request.delete(`/api/v1/assets/folders/${folderId}`);
  }
});

test("shows raw content only for unprotected text shares and copies the upstream label", async ({ page, request }) => {
  const rootFolder = (await getResourceFolders(request))[0];
  expect(rootFolder).toBeTruthy();
  const suffix = Date.now();
  const folderName = `Raw text ${suffix}`;
  let folderId: string | null = null;
  let resourceId: string | null = null;
  let shareId: string | null = null;
  let shareToken: string | null = null;

  try {
    const folderResponse = await request.post("/api/v1/assets/folders", {
      data: { name: folderName, parentId: rootFolder!.id },
    });
    expect(folderResponse.status(), await folderResponse.text()).toBe(201);
    folderId = (await folderResponse.json() as { folder: { id: string } }).folder.id;

    const uploadResponse = await request.post(`/api/v1/assets/folders/${folderId}/files`, {
      multipart: {
        file: {
          name: "Dockerfile",
          mimeType: "application/octet-stream",
          buffer: Buffer.from("FROM oven/bun:1\nWORKDIR /app\n"),
        },
      },
    });
    expect(uploadResponse.status(), await uploadResponse.text()).toBe(201);
    const uploaded = (await uploadResponse.json() as {
      resource: { id: string; mimeType: string | null; editable: boolean };
    }).resource;
    resourceId = uploaded.id;
    expect(uploaded.mimeType).toBe("text/plain");
    expect(uploaded.editable).toBe(true);

    const shareResponse = await request.post("/api/v1/assets/shares", { data: { resourceId } });
    expect(shareResponse.status(), await shareResponse.text()).toBe(201);
    const share = (await shareResponse.json() as { share: { id: string; code: string } }).share;
    shareId = share.id;
    shareToken = share.code;

    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/");
    await page.getByRole("button", { name: "附件", exact: true }).click();
    await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();
    await page.getByRole("button", { name: `打开文件夹 ${folderName}`, exact: true }).click();

    const card = page.locator("article").filter({ hasText: "Dockerfile" });
    await card.hover();
    await card.getByRole("button", { name: "分享", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Dockerfile", exact: true });
    await expect(dialog.getByRole("button", { name: "查看原始内容", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "复制链接", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "复制原始链接", exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `${new URL(page.url()).origin}/share/asset/${encodeURIComponent(shareToken!)}/raw`,
    );

    const passwordResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "PATCH"
      && new URL(response.url()).pathname === `/api/v1/assets/shares/${shareId}`
    ));
    await dialog.getByRole("switch", { name: "访问密码", exact: true }).click();
    expect((await passwordResponsePromise).status()).toBe(200);
    await expect(dialog.getByRole("button", { name: "查看原始内容", exact: true })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "复制原始链接", exact: true })).toHaveCount(0);
    const copyBoth = dialog.getByRole("button", { name: "复制链接和密码", exact: true });
    await expect(copyBoth).toBeVisible();
    await copyBoth.click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.startsWith(`http://127.0.0.1:5173/share/asset/${encodeURIComponent(shareToken!)} 密码：`)).toBe(true);
  } finally {
    if (shareId) await request.delete(`/api/v1/assets/shares/${shareId}`);
    if (resourceId) await request.delete(`/api/v1/resources/${resourceId}`);
    if (folderId) await request.delete(`/api/v1/assets/folders/${folderId}`);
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
      && new URL(response.url()).pathname === "/api/v1/assets/folders"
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
      && new URL(response.url()).pathname === "/api/v1/assets/folders"
    ));
    await dialog.getByRole("button", { name: "新建文件夹", exact: true }).click();
    const childResponse = await childResponsePromise;
    expect(childResponse.status()).toBe(201);
    childId = (await childResponse.json() as { folder: { id: string } }).folder.id;
    await page.getByRole("button", { name: `打开文件夹 ${childName}`, exact: true }).click();
    await page.getByRole("button", { name: "返回上一页", exact: true }).click();
    await expect(page.getByRole("heading", { name: "附件管理", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: `打开文件夹 ${childName}`, exact: true })).toBeVisible();
    await page.getByRole("button", { name: `打开文件夹 ${childName}`, exact: true }).click();
    await expect(page.getByRole("navigation", { name: "附件目录路径", exact: true })).toContainText(childName);

    await page.getByRole("button", { name: "新建文本", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "新建文本文件" });
    await dialog.getByLabel("名称", { exact: true }).fill(filename);
    await dialog.getByLabel("内容", { exact: true }).fill("const version = 1;\n");
    const createResourceResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && /\/api\/v1\/assets\/folders\/[^/]+\/text$/.test(new URL(response.url()).pathname)
    ));
    await dialog.getByRole("button", { name: "创建文件", exact: true }).click();
    const createResourceResponse = await createResourceResponsePromise;
    expect(createResourceResponse.status()).toBe(201);
    resourceId = (await createResourceResponse.json() as { resource: { id: string } }).resource.id;

    const editor = page.getByRole("dialog", { name: filename, exact: true });
    await expect(editor).toBeVisible();
    await editor.getByLabel(`${filename} 的文本内容`, { exact: true }).fill("const version = 2;\n");
    const saveResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "PUT"
      && /\/api\/v1\/assets\/files\/[^/]+\/content$/.test(new URL(response.url()).pathname)
    ));
    await editor.getByRole("button", { name: "保存", exact: true }).click();
    const saveResponse = await saveResponsePromise;
    expect(saveResponse.status(), await saveResponse.text()).toBe(200);
    await expect(editor.getByRole("status").filter({ hasText: "已保存" })).toBeVisible();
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

    const itemsResponse = await request.get(`/api/v1/assets/folders/${childId}/items?limit=50&query=${encodeURIComponent(renamed)}`);
    expect(itemsResponse.ok(), await itemsResponse.text()).toBe(true);
    const items = await itemsResponse.json() as { resources: Array<{ id: string; filename: string }> };
    const resource = items.resources.find((item) => item.filename === renamed);
    expect(resource).toBeTruthy();
    expect(resource!.id).toBe(resourceId);

    const contentResponse = await request.get(`/api/v1/assets/files/${resourceId}/content`);
    expect(contentResponse.ok(), await contentResponse.text()).toBe(true);
    expect((await contentResponse.json() as { text: string }).text).toBe("const version = 2;\n");

    const createShareResponse = await request.post("/api/v1/assets/shares", { data: { resourceId } });
    expect(createShareResponse.status(), await createShareResponse.text()).toBe(201);
    const share = (await createShareResponse.json() as { share: { id: string; code: string } }).share;
    shareId = share.id;

    const publicShareResponse = await request.get(`/share/asset/${share.code}/data`);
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
    if (shareId) await request.delete("/api/v1/assets/shares/" + shareId);
    if (resourceId) await request.delete("/api/v1/resources/" + resourceId);
    if (childId) await request.delete("/api/v1/assets/folders/" + childId);
    if (folderId) await request.delete("/api/v1/assets/folders/" + folderId);
  }
});

test("public asset shares download from both the file row and download action", async ({ page, request }) => {
  const rootFolder = (await getResourceFolders(request))[0];
  expect(rootFolder).toBeTruthy();
  const suffix = Date.now();
  const filename = "public-download-" + suffix + ".txt";
  const content = "public download " + suffix + "\n";
  let resourceId: string | null = null;
  let shareId: string | null = null;

  try {
    const resourceResponse = await request.post(`/api/v1/assets/folders/${encodeURIComponent(rootFolder!.id)}/text`, {
      data: { folderId: rootFolder!.id, filename, content },
    });
    expect(resourceResponse.status(), await resourceResponse.text()).toBe(201);
    resourceId = (await resourceResponse.json() as { resource: { id: string } }).resource.id;

    const shareResponse = await request.post("/api/v1/assets/shares", { data: { resourceId } });
    expect(shareResponse.status(), await shareResponse.text()).toBe(201);
    const share = (await shareResponse.json() as {
      share: { id: string; code: string };
    }).share;
    shareId = share.id;
    const shareCode = share.code;

    await page.goto("/share/asset/" + encodeURIComponent(shareCode!));
    await expect(page.getByRole("heading", { name: filename, exact: true })).toBeVisible();

    const actionDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "下载 " + filename, exact: true }).click();
    const actionDownload = await actionDownloadPromise;
    expect(actionDownload.suggestedFilename()).toBe(filename);
    expect(await readFile((await actionDownload.path())!, "utf8")).toBe(content);

    const rowDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button").filter({ hasText: filename }).click();
    const rowDownload = await rowDownloadPromise;
    expect(rowDownload.suggestedFilename()).toBe(filename);
    expect(await readFile((await rowDownload.path())!, "utf8")).toBe(content);
  } finally {
    if (shareId) await request.delete("/api/v1/assets/shares/" + shareId);
    if (resourceId) await request.delete("/api/v1/resources/" + resourceId);
  }
});
