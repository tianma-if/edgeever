import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

const fixture = encodeURI(fileURLToPath(new URL("../browser/image-side-by-side.html", import.meta.url)));
const PAIR = ".edgeever-image-pair-preview";
const LINE = ".edgeever-image-drop-indicator";
const INITIAL = "top | A | middle text | B | end";

const open = async (page: Page, query = "") => {
  await page.setViewportSize({ width: 1200, height: 1100 });
  await page.goto(`/@fs${fixture}${query}`);
  await expect(page.locator(".ProseMirror img").first()).toBeVisible();
  await expect.poll(() => page.locator(".ProseMirror img").evaluateAll((images) =>
    images.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
};
const outline = (page: Page) => page.evaluate(() => (window as unknown as { outline: () => string }).outline());
const box = async (page: Page, alt: string) => (await page.locator(`.ProseMirror img[alt="${alt}"]`).boundingBox())!;
const grab = async (page: Page, alt: string) => {
  const rect = await box(page, alt);
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2 + 12, rect.y + rect.height / 2 + 12, { steps: 3 });
};
/** CDP reports only dragleave for the move that enters a new element, so nudge once more. */
const dragTo = async (page: Page, x: number, y: number) => {
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.move(x, y + 1);
};
const expectClean = async (page: Page) => {
  await expect(page.locator(PAIR)).toHaveCount(0);
  await expect(page.locator(LINE)).toHaveCount(0);
  await expect(page.locator(".edgeever-image-drag-source")).toHaveCount(0);
};

for (const [name, point, expected] of [
  ["inner right edge", (r: DOMRect) => [r.x + r.width - 8, 0.5], "top | [A B] | middle text | end"],
  ["blank space right of A", (r: DOMRect) => [r.x + r.width + 90, 0.5], "top | [A B] | middle text | end"],
  ["top of the blank space", (r: DOMRect) => [r.x + r.width + 90, 0.04], "top | [A B] | middle text | end"],
  ["page margin right of the text column", () => [1120, 0.5], "top | [A B] | middle text | end"],
  ["inner left edge", (r: DOMRect) => [r.x + 8, 0.5], "top | [B A] | middle text | end"],
  ["page margin left of the text column", () => [160, 0.5], "top | [B A] | middle text | end"],
] as const) {
  test(`dropping B on the ${name} matches the preview`, async ({ page }) => {
    await open(page);
    const a = await box(page, "A") as DOMRect;
    const [x, ratio] = point(a);
    await grab(page, "B");
    await dragTo(page, x, a.y + a.height * ratio);
    await expect(page.locator(PAIR)).toBeVisible();
    await expect(page.locator(LINE)).toHaveCount(0);
    for (const cursor of await page.locator(".prosemirror-dropcursor-block, .prosemirror-dropcursor-inline").all()) {
      await expect(cursor).toBeHidden();
    }
    expect(await outline(page)).toBe(INITIAL);
    const preview = await page.locator(`${PAIR} img`).evaluateAll((images) => images.map((image) => {
      const { x, y, width, height } = image.getBoundingClientRect();
      return { src: (image as HTMLImageElement).src, x, y, width, height };
    }));

    await page.mouse.up();
    await expect.poll(() => outline(page)).toBe(expected);
    await expectClean(page);
    await expect(page.locator(".ProseMirror [data-image-gallery-fit='height'][data-image-gallery-layout='2']")).toHaveCount(1);
    const final = page.locator(".edgeever-image-gallery img");
    await expect(final).toHaveCount(2);
    await page.waitForTimeout(100);
    for (const [index, tile] of preview.entries()) {
      const rect = (await final.nth(index).boundingBox())!;
      await expect(final.nth(index)).toHaveAttribute("src", tile.src);
      for (const key of ["x", "y", "width", "height"] as const) expect(Math.abs(rect[key] - tile[key]), key).toBeLessThan(1);
    }

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => outline(page)).toBe(INITIAL);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(() => outline(page)).toBe(expected);
  });
}

test("the image centre and the gap between blocks reorder with a horizontal line", async ({ page }) => {
  await open(page);
  const a = await box(page, "A");
  await grab(page, "B");
  await dragTo(page, a.x + a.width / 2, a.y + 20);
  await expect(page.locator(PAIR)).toHaveCount(0);
  const line = (await page.locator(LINE).boundingBox())!;
  expect(line.width).toBeGreaterThan(line.height * 20);
  await page.mouse.up();
  await expect.poll(() => outline(page)).toBe("top | B | A | middle text | end");
  await expectClean(page);
});

test("a full-width image still offers both side by side and reordering", async ({ page }) => {
  await open(page, "?doc=full");
  const a = await box(page, "A");
  await grab(page, "B");
  await dragTo(page, a.x + a.width / 2, a.y + a.height - 20);
  await expect(page.locator(LINE)).toBeVisible();
  await dragTo(page, a.x + a.width - 20, a.y + a.height / 2);
  await expect(page.locator(PAIR)).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => outline(page)).toBe("top | [A B] | middle text | end");
});

test("small movement across a boundary does not flip the preview", async ({ page }) => {
  await open(page);
  const a = await box(page, "A");
  const edge = a.x + a.width * 0.8;
  await grab(page, "B");
  await dragTo(page, edge + 6, a.y + a.height / 2);
  await expect(page.locator(PAIR)).toBeVisible();
  for (const offset of [-4, 3, -6, 2, -8]) {
    await page.mouse.move(edge + offset, a.y + a.height / 2);
    await expect(page.locator(PAIR)).toHaveCount(1);
  }
  await dragTo(page, edge - 30, a.y + a.height / 2);
  await expect(page.locator(PAIR)).toHaveCount(0);
  await page.mouse.up();
});

test("leaving for the sidebar clears the preview and drops nothing", async ({ page }) => {
  await open(page);
  const a = await box(page, "A");
  await grab(page, "B");
  await dragTo(page, a.x + a.width + 60, a.y + a.height / 2);
  await expect(page.locator(PAIR)).toBeVisible();
  await dragTo(page, 40, a.y + a.height / 2);
  await expect(page.locator(PAIR)).toHaveCount(0);
  await page.mouse.up();
  await expectClean(page);
  expect(await outline(page)).toBe(INITIAL);
});

test("dragging downwards pairs, too, and keeps the pair in view", async ({ page }) => {
  await open(page);
  const b = await box(page, "B");
  await grab(page, "A");
  await dragTo(page, b.x + b.width + 60, b.y + b.height / 2);
  const tiles = await page.locator(`${PAIR} img`).evaluateAll((images) => images.map((image) => image.getBoundingClientRect().toJSON()));
  await page.mouse.up();
  await expect.poll(() => outline(page)).toBe("top | middle text | [B A] | end");
  for (const [index, alt] of ["B", "A"].entries()) {
    const rect = await box(page, alt);
    for (const key of ["x", "width", "height"] as const) expect(Math.abs(rect[key] - tiles[index]![key]), key).toBeLessThan(1);
    expect(rect.y).toBeGreaterThanOrEqual(0);
  }
});

test("Escape cancels the drag, and dropping an image on itself changes nothing", async ({ page }) => {
  await open(page);
  const a = await box(page, "A");
  await grab(page, "B");
  await dragTo(page, a.x + a.width + 60, a.y + a.height / 2);
  await expect(page.locator(PAIR)).toBeVisible();
  await page.keyboard.press("Escape");
  await expectClean(page);
  await page.mouse.up();
  expect(await outline(page)).toBe(INITIAL);

  await grab(page, "A");
  await dragTo(page, a.x + a.width + 60, a.y + a.height / 2);
  await expect(page.locator(PAIR)).toHaveCount(0);
  await page.mouse.up();
  await expectClean(page);
  expect(await outline(page)).toBe(INITIAL);
});

test("images in a list are not paired, as source or as target", async ({ page }) => {
  await open(page, "?doc=list");
  const before = await outline(page);
  const a = await box(page, "A");
  for (const source of ["B", "C"]) {
    await grab(page, source);
    await dragTo(page, a.x + a.width - 5, a.y + a.height / 2);
    await expect(page.locator(PAIR)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.mouse.up();
  }
  const c = await box(page, "C");
  await grab(page, "A");
  await dragTo(page, c.x + c.width - 5, c.y + c.height / 2);
  await expect(page.locator(PAIR)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await outline(page)).toBe(before);
});

test.describe("existing galleries keep their columns, and the line marks where the image lands", () => {
  const dropIn = async (page: Page, doc: string, source: string, target: string, ratio: [number, number], expected: string) => {
    await open(page, `?doc=${doc}`);
    const rect = await box(page, target);
    await grab(page, source);
    await dragTo(page, rect.x + rect.width * ratio[0], rect.y + rect.height * ratio[1]);
    await expect(page.locator(PAIR)).toHaveCount(0);
    const line = (await page.locator(LINE).boundingBox())!;
    await page.mouse.up();
    await expect.poll(() => outline(page)).toBe(expected);
    await expectClean(page);
    await page.waitForTimeout(100);
    await expect(page.locator(".edgeever-image-gallery")).toHaveAttribute("data-image-gallery-layout", "2");
    return { line, landed: await box(page, source), before: rect };
  };
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(14);

  test("a third image after a full row goes to the next row", async ({ page }) => {
    const { line, landed, before } = await dropIn(page, "gallery", "C", "B", [0.9, 0.5], "top | [A B C] | middle text | end");
    expect(line.width).toBeGreaterThan(line.height * 20);
    near(line.x, landed.x);
    near(line.width, landed.width);
    near(line.y, before.y + before.height);
  });
  test("a third image before the first takes the first cell", async ({ page }) => {
    const { line, landed } = await dropIn(page, "gallery", "C", "A", [0.1, 0.5], "top | [C A B] | middle text | end");
    expect(line.height).toBeGreaterThan(line.width * 20);
    near(line.x, landed.x);
  });
  test("a fourth image fills the open cell beside the third", async ({ page }) => {
    const { line, landed } = await dropIn(page, "odd", "D", "C", [0.5, 0.9], "top | [A B C D] | middle text | end");
    expect(line.height).toBeGreaterThan(line.width * 20);
    near(line.x, landed.x);
  });
  test("moving backwards past a row end marks the next row", async ({ page }) => {
    const { line, landed } = await dropIn(page, "four", "D", "B", [0.9, 0.5], "top | [A B D C] | end");
    near(line.x, landed.x);
    near(line.y, landed.y);
  });
  test("moving forwards to a row start marks the previous row", async ({ page }) => {
    const { line, landed } = await dropIn(page, "four", "A", "C", [0.1, 0.5], "top | [B A C D] | end");
    near(line.x, landed.x + landed.width);
    near(line.y, landed.y);
  });
  test("swapping two images", async ({ page }) => {
    const { line, landed } = await dropIn(page, "gallery", "A", "B", [0.9, 0.5], "top | [B A] | middle text | C | end");
    near(line.x, landed.x + landed.width);
  });
});

test.describe("typing right after a drop", () => {
  const pairUp = async (page: Page, doc: string) => {
    await open(page, `?doc=${doc}`);
    const a = await box(page, "A");
    await grab(page, "B");
    await dragTo(page, a.x + a.width + 60, a.y + a.height / 2);
    await page.mouse.up();
    await expect(page.locator(".edgeever-image-gallery img")).toHaveCount(2);
  };
  for (const [doc, dropped, typed] of [
    ["standalone", "top | [A B] | middle text | end", "top | [A B] | newmiddle text | end"],
    ["heading", "top | [A B] |  | Title | end", "top | [A B] | new | Title | end"],
    ["code", "top | [A B] |  | x = 1 | end", "top | [A B] | new | x = 1 | end"],
    ["last", "top | middle text | [A B] | ", "top | middle text | [A B] | new"],
  ] as const) {
    test(`goes below the pair (${doc})`, async ({ page }) => {
      await open(page, `?doc=${doc}`);
      const initial = await outline(page);
      await pairUp(page, doc);
      expect(await outline(page)).toBe(dropped);
      await page.keyboard.type("new");
      expect(await outline(page)).toBe(typed);
      await page.keyboard.press("ControlOrMeta+z");
      await expect.poll(() => outline(page)).toBe(dropped);
      await page.keyboard.press("ControlOrMeta+z");
      // The editor itself keeps an empty paragraph at the end of the note.
      await expect.poll(async () => (await outline(page)).replace(/ \| $/, "")).toBe(initial);
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect.poll(() => outline(page)).toBe(dropped);
    });
  }
  test("composition, paste and empty paste keep both images", async ({ page }) => {
    await pairUp(page, "heading");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
    await cdp.send("Input.insertText", { text: "你" });
    await expect.poll(() => outline(page)).toBe("top | [A B] | 你 | Title | end");
    const paste = (value: string) => page.evaluate((text) => {
      const clipboardData = new DataTransfer();
      if (text) clipboardData.setData("text/plain", text);
      document.querySelector(".ProseMirror")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    }, value);
    await paste("好");
    await expect.poll(() => outline(page)).toBe("top | [A B] | 你好 | Title | end");
    await pairUp(page, "heading");
    await paste("");
    await expect.poll(() => outline(page)).toBe("top | [A B] |  | Title | end");
  });
  for (const doc of ["standalone", "heading", "last"]) {
    for (const key of ["Backspace", "Delete"]) {
      test(`one ${key} never removes an image (${doc})`, async ({ page }) => {
        await pairUp(page, doc);
        await page.keyboard.press(key);
        expect(await outline(page)).toContain("[A B]");
        await page.keyboard.press("ControlOrMeta+z");
      });
    }
  }
});

test("an image leaves a pair to form another one in a single undo step", async ({ page }) => {
  await open(page, "?doc=gallery");
  const c = await box(page, "C");
  await grab(page, "A");
  await dragTo(page, c.x + c.width + 50, c.y + c.height / 2);
  await expect(page.locator(PAIR)).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => outline(page)).toBe("top | B | middle text | [C A] | end");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => outline(page)).toBe("top | [A B] | middle text | C | end");
});

test("the preview follows focus-mode zoom", async ({ page }) => {
  await open(page, "?zoom=1.25");
  const a = await box(page, "A");
  await grab(page, "B");
  await dragTo(page, a.x + a.width + 60, a.y + a.height / 2);
  const tile = (await page.locator(`${PAIR} img`).first().boundingBox())!;
  await page.mouse.up();
  await expect.poll(() => outline(page)).toBe("top | [A B] | middle text | end");
  const final = (await page.locator(".edgeever-image-gallery img").first().boundingBox())!;
  for (const key of ["x", "y", "width", "height"] as const) expect(Math.abs(final[key] - tile[key]), key).toBeLessThan(1.5);
});
