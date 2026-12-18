import { expect, test, type Page } from "@playwright/test";
import { createDefaultDiagramDocument, parseDiagramDocument, serializeDiagramDocument } from "../../packages/shared/src/diagram";

const png = async (page: Page, width: number, height: number) => Buffer.from(
  await page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#bee4fa";
    context.fillRect(0, 0, width, height);
    return canvas.toDataURL().split(",")[1];
  }, { width, height }),
  "base64",
);

test("inserted image fits, corner drag is proportional, and one undo restores it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const diagram = createDefaultDiagramDocument("mind-map");
  const root = diagram.nodes.find((node) => !node.parentId)!;
  const title = `Mind map image sizing ${Date.now()}`;
  const { notebooks } = await (await page.request.get("/api/v1/notebooks")).json();
  const created = await page.request.post("/api/v1/memos", {
    data: { notebookId: notebooks[0].id, title, contentMarkdown: serializeDiagramDocument(diagram) },
  });
  expect(created.status()).toBe(201);
  const { memo } = await created.json();
  const memoPath = `/api/v1/memos/${memo.id}`;
  const open = async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "全部笔记", exact: true }).click();
    await page.getByPlaceholder("搜索笔记").fill(title);
    await page.locator(`[data-memo-id="${memo.id}"]`).locator("button").first().click();
  };
  const persisted = async () => {
    const body = await (await page.request.get(memoPath)).json();
    return parseDiagramDocument(body.memo.contentMarkdown);
  };

  const syncSave = async (expected: number) => {
    // The editor saves locally and batches remote sync separately. Trigger the same
    // sync event used by the editor's network/visibility handlers.
    await page.keyboard.press("Control+s");
    await expect.poll(async () => {
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
      return (await persisted())?.nodes.find((item) => item.id === root.id)?.imageDisplaySize;
    }).toBe(expected);
  };

  try {
    await open();
    const node = page.locator(`.x6-node[data-cell-id="${root.id}"]`);
    const image = node.locator("image[data-mind-map-image]");
    await node.click();
    const file = await png(page, 1800, 1200);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "添加图片", exact: true }).click();
    await (await chooser).setFiles({ name: "large.png", mimeType: "image/png", buffer: file });
    await expect(image).toHaveAttribute("width", "208");
    await syncSave(208);

    const zoom = page.getByRole("textbox", { name: "缩放百分比" });
    await zoom.fill("75");
    await zoom.press("Enter");
    await expect.poll(async () => (await image.boundingBox())!.width).toBeCloseTo(156, 0);
    const handle = page.getByRole("button", { name: "调整图片大小", exact: true });
    const tooltip = page.getByRole("tooltip");
    await expect(handle).not.toHaveAttribute("title");
    await handle.hover();
    await expect(tooltip).toHaveText("调整图片大小");
    await page.mouse.move(0, 0);
    await expect(tooltip).toBeHidden();
    await handle.focus();
    await expect(tooltip).toHaveText("调整图片大小");

    const dragFrom = async () => {
      const box = await handle.boundingBox();
      const x = box!.x + box!.width / 2;
      const y = box!.y + box!.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      return { x, y };
    };
    const canceled = await dragFrom();
    await expect(tooltip).toBeHidden();
    await page.mouse.move(canceled.x + 45, canceled.y + 30, { steps: 4 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(image).toHaveAttribute("width", "208");

    const start = await dragFrom();
    await page.mouse.move(start.x + 45, start.y + 30, { steps: 5 });
    await expect(image).toHaveAttribute("width", "208");
    await page.mouse.up();
    await expect(image).toHaveAttribute("width", "268");
    expect(Number(await image.getAttribute("width")) / Number(await image.getAttribute("height"))).toBeCloseTo(1.5, 5);
    await syncSave(268);
    const after = await persisted();
    expect(after?.nodes.find((item) => item.id === root.id)).toMatchObject({ imageWidth: 1800, imageHeight: 1200 });
    expect(after?.nodes.map(({ id, parentId }) => ({ id, parentId }))).toEqual(
      diagram.nodes.map(({ id, parentId }) => ({ id, parentId })),
    );

    await page.getByRole("button", { name: "撤销", exact: true }).click();
    await expect(image).toHaveAttribute("width", "208");
    await page.getByRole("button", { name: "重做", exact: true }).click();
    await expect(image).toHaveAttribute("width", "268");
    await syncSave(268);
    await open();
    await expect(image).toHaveAttribute("width", "268");
    await image.dblclick();
    await expect.poll(async () => page.locator(".yarl__container img").first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1800);
  } finally {
    await page.request.delete(memoPath);
    await page.request.delete(`${memoPath}?permanent=1`);
  }
});
