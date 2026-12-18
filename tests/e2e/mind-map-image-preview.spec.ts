import { expect, test } from "@playwright/test";
import { createDefaultDiagramDocument, serializeDiagramDocument } from "../../packages/shared/src/diagram";

test.use({ hasTouch: true });

test("mind-map images open at the stored resolution without editing the topic or zooming the canvas", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const diagram = createDefaultDiagramDocument("mind-map");
  const root = diagram.nodes.find((item) => !item.parentId)!;
  diagram.nodes = [root];
  diagram.edges = [];
  const title = `Mind-map preview ${Date.now()}`;
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const created = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title, contentMarkdown: serializeDiagramDocument(diagram) },
  });
  expect(created.status()).toBe(201);
  const { memo } = await created.json();

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    await page.locator(`[data-memo-id="${memo.id}"]`).locator("button").first().click();
    const node = page.locator(`.x6-node[data-cell-id="${root.id}"]`);
    await node.click();
    const file = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1800;
      canvas.height = 1200;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#bee4fa";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#151515";
      context.font = "30px sans-serif";
      context.fillText("Full-resolution preview", 36, 72);
      return canvas.toDataURL().split(",")[1];
    });
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "添加图片", exact: true }).click();
    await (await chooser).setFiles({ name: "sample.png", mimeType: "image/png", buffer: Buffer.from(file, "base64") });
    const thumbnail = node.locator("image");
    await expect(thumbnail).toBeVisible();
    const source = await thumbnail.getAttribute("href");
    expect(source).toMatch(/^\/api\/v1\/resources\/[^/]+\/blob$/);
    const zoom = page.getByRole("textbox", { name: "缩放百分比" });
    const originalZoom = await zoom.inputValue();
    await page.locator(".edgeever-diagram-scroller").click({ position: { x: 55, y: 60 } });
    await expect(page.getByRole("button", { name: "预览大图", exact: true })).toHaveCount(0);
    await thumbnail.dblclick();
    const preview = page.locator(".yarl__container img").first();
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute("src", source!);
    await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1800);
    const size = await preview.boundingBox();
    await page.getByRole("button", { name: "放大图片" }).click();
    await expect.poll(async () => (await preview.boundingBox())?.width).toBeGreaterThan(size!.width);
    await page.keyboard.press("Delete");
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await expect(zoom).toHaveValue(originalZoom);
    await expect(thumbnail).toBeVisible();
    const labelEditor = page.getByLabel("编辑节点文字");
    await expect(labelEditor).toHaveCount(0);
    await page.getByRole("button", { name: "预览大图", exact: true }).press("Enter");
    await expect(preview).toBeVisible();
    await page.getByRole("button", { name: "关闭图片查看器" }).click();
    await expect(preview).toHaveCount(0);
    await thumbnail.tap();
    await expect(preview).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);

    await expect(page.getByRole("button", { name: "预览大图", exact: true })).toBeVisible();
    const start = await thumbnail.boundingBox();
    const x = start!.x + start!.width / 2;
    const y = start!.y + start!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 50, y + 50, { steps: 6 });
    await page.mouse.up();
    await expect(preview).toHaveCount(0);
    await expect.poll(async () => (await thumbnail.boundingBox())?.x).toBeGreaterThan(start!.x + 15);
    await node.locator("text").dblclick();
    await expect(labelEditor).toBeVisible();
    await page.keyboard.press("Escape");
  } finally {
    await page.request.delete(`/api/v1/memos/${memo.id}`);
    await page.request.delete(`/api/v1/memos/${memo.id}?permanent=1`);
  }
});

test("a shared mind-map opens the share-scoped attachment by keyboard and touch", async ({ page }) => {
  const diagram = createDefaultDiagramDocument("mind-map");
  const resourceId = "res_preview_test";
  diagram.nodes = [{ ...diagram.nodes[0], label: "", imageResourceId: resourceId, imageWidth: 1800, imageHeight: 1200 }];
  diagram.edges = [];
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const created = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title: "Shared diagram", contentMarkdown: serializeDiagramDocument(diagram) },
  });
  expect(created.status()).toBe(201);
  const { memo } = await created.json();
  try {
    const published = await page.request.post(`/api/v1/memos/${memo.id}/share`);
    expect(published.ok()).toBe(true);
    const { share } = await published.json();
    const sharedUrl = `/api/public/shares/${share.token}/resources/${resourceId}/blob`;
    await page.route(sharedUrl, (route) => route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1200"><text y="50">Preview</text></svg>',
    }));
    await page.goto(`/share/${share.token}`);
    const sharedImage = page.getByRole("button", { name: /预览大图/ });
    const preview = page.locator(".yarl__container img").first();
    await expect(sharedImage).toHaveAttribute("href", sharedUrl);
    await sharedImage.press("Enter");
    await expect(preview).toHaveAttribute("src", sharedUrl);
    await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1800);
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await sharedImage.dispatchEvent("click", { detail: 0 });
    await expect(preview).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await sharedImage.tap();
    await expect(preview).toBeVisible();
  } finally {
    await page.request.delete(`/api/v1/memos/${memo.id}/share`);
    await page.request.delete(`/api/v1/memos/${memo.id}`);
    await page.request.delete(`/api/v1/memos/${memo.id}?permanent=1`);
  }
});
