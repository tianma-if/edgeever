import { expect, type Page } from "@playwright/test";
import { parseTableDocument } from "@edgeever/shared";

type Axis = number | string;
type Bounds = { x: number; y: number; width: number; height: number; record: string; field: string };
type Surface = HTMLElement & { measureGridCell?: (column: Axis, row: Axis) => Bounds | null };

export function canvasDriver(page: Page) {
  const grid = page.getByTestId("teable-canvas-grid-container");
  const canvas = grid.locator("canvas").first();
  const input = grid.locator("[style*='pointer-events: auto'] > textarea, input[style*='pointer-events: auto']").first();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  async function ready() {
    await expect(canvas).toBeVisible();
    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  }
  const measure = (column: Axis = 0, row: Axis = 0) =>
    grid.evaluate((node: Surface, [c, r]) => node.measureGridCell?.(c, r) ?? null, [column, row]);
  async function bounds(column: Axis = 0, row: Axis = 0) {
    await expect.poll(() => measure(column, row)).not.toBeNull();
    return (await measure(column, row))!;
  }
  async function move(x: number, y: number, steps = 1) {
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + x, box.y + y, { steps });
    // The grid hit-tests the latest pointer sample in its animation frame.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    return { x: box.x + x, y: box.y + y };
  }
  async function click(x: number, y: number, mode: "double" | "right" | "single" = "single") {
    const point = await move(x, y);
    await page.mouse.click(point.x, point.y, { button: mode === "right" ? "right" : "left", clickCount: mode === "double" ? 2 : 1 });
  }
  async function cell(column: Axis, row: Axis, mode: "double" | "right" | "single" = "double", bottom = false) {
    const b = await bounds(column, row);
    await click(b.x + b.width / 2, b.y + (bottom ? b.height - 6 : b.height / 2), mode);
  }
  async function edit(column: Axis, row: Axis, value: string, expected?: string) {
    await cell(column, row);
    if (expected !== undefined) await expect(input).toHaveValue(expected);
    await input.fill(value);
    await input.press("Enter");
    await expect(input).toBeHidden();
  }
  async function header(column: Axis, action?: string) {
    const b = await bounds(column);
    await click(b.x + b.width - 12, 17);
    if (action) await button(action).click();
  }
  async function drag(x: number, y: number, endX: number, endY: number) {
    await move(x, y);
    await page.mouse.down();
    await move(endX, endY, 12);
    await page.mouse.up();
  }
  async function height(name: string) {
    await button("表格设置").click();
    await page.getByRole("combobox", { name: "行高" }).click();
    await page.getByRole("option", { name, exact: true }).click();
    await page.keyboard.press("Escape");
  }
  async function read(path: string) {
    // A queue flush before the local save completes can race the initial sync.
    // Wait for the local write before asking the server for the resulting data.
    await expect(page.getByText("已保存", { exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")));
    const response = await page.request.get(path);
    expect(response.ok()).toBeTruthy();
    return parseTableDocument((await response.json()).memo.contentMarkdown)!;
  }
  return { grid, canvas, input, button, ready, bounds, measure, move, click, cell, edit, header, drag, height, read };
}
