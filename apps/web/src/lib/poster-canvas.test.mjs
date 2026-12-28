import { expect, test } from "bun:test";
import {
  groupCjkWrapClusters,
  posterElementFromObject,
  posterObject,
  shouldSplitPosterTextByGrapheme,
} from "./poster-canvas";

for (const type of ["rect", "ellipse", "path"]) {
  for (const zoom of [0.5, 1]) {
    test(`${type} rebuilds its thin shape cache during vertical scaling at ${zoom * 100}% zoom`, async () => {
      const element = {
        id: "thin-shape", type, x: 100, y: 100, width: 190, height: 1,
        rotation: 0, opacity: 1, fill: "#16a06e",
        ...(type === "path" ? { path: "M0 0 H190 V1 H0 Z" } : {}),
      };
      const object = await posterObject(element, async () => { throw new Error("No resources expected"); });
      // Supply only the drawing surface used by Fabric's cache sizing. Keep the
      // active transform set: testing after mouseup misses the stale-cache bug.
      object._cacheCanvas = { width: 256, height: 256 };
      object._cacheContext = {
        setTransform() {}, clearRect() {}, translate() {}, scale() {},
      };
      object.canvas = {
        getZoom: () => zoom, getRetinaScaling: () => 1,
        _currentTransform: { target: object, action: "scaleY" },
      };
      object.zoomX = zoom;
      object.zoomY = zoom;
      for (const height of [500, 8, 300, 1]) {
        object.set({ scaleY: height / object.height });
        expect(object._updateCacheCanvas()).toBe(true);
        expect(object.zoomY).toBeCloseTo(height / object.height * zoom);
        expect(posterElementFromObject(element, object)).toMatchObject({
          x: 100, y: 100, width: 190, height,
        });
      }
    });
  }
}

const withMockCanvasDocument = async (fn) => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const ctx = {
    font: "",
    save() {},
    restore() {},
    measureText(text) {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? 20);
      const width = [...String(text)].reduce(
        (sum, ch) => sum + (/[\u3000-\uffef]/.test(ch) ? size : size * 0.55),
        0,
      );
      return { width };
    },
  };
  globalThis.window = { devicePixelRatio: 1 };
  globalThis.document = {
    createElement(tag) {
      if (tag !== "canvas") return {};
      return {
        width: 0,
        height: 0,
        getContext() {
          return ctx;
        },
      };
    },
  };
  try {
    return await fn();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
};

test("wraps Latin poster text by words instead of breaking mid-word", async () => {
  expect(shouldSplitPosterTextByGrapheme("Next-Gen Second Brain")).toBe(false);
  expect(shouldSplitPosterTextByGrapheme("极客的下一代")).toBe(true);
  expect(shouldSplitPosterTextByGrapheme("原生 MCP / ACP 生态")).toBe(true);
  expect(shouldSplitPosterTextByGrapheme("ノートを検索")).toBe(true);

  await withMockCanvasDocument(async () => {
    const object = await posterObject(
      {
        id: "en-body",
        type: "text",
        text: "Connect Claude, Codex, and Cursor via MCP, drive local agents via ACP, and sync plugins.",
        x: 0,
        y: 0,
        width: 140,
        height: 100,
        rotation: 0,
        opacity: 1,
        fill: "#111111",
        fontSize: 20,
        fontFamily: "Inter",
        fontWeight: "normal",
        textAlign: "left",
      },
      async () => {
        throw new Error("No resources expected");
      },
      true,
    );
    expect(object.splitByGrapheme).toBe(false);
    const wrapped = object.textLines;
    expect(wrapped.length).toBeGreaterThan(2);
    for (const line of wrapped) {
      expect(line).not.toMatch(/^(?:P,|rom|ables|em|on|n)$/);
    }
    expect(wrapped.join(" ")).toBe(object.text);
  });
});

test("keeps Latin words and closing punctuation intact when wrapping mixed CJK poster text", async () => {
  const clusters = groupCjkWrapClusters([
    ..."支持 Notion、印象笔记、Obsidian 一键迁入。",
  ]).map((cluster) => cluster.join(""));
  expect(clusters).toContain("Notion、");
  expect(clusters).toContain("记、");
  expect(clusters).toContain("Obsidian ");
  expect(clusters).toContain("入。");
  expect(clusters.join("")).toBe("支持 Notion、印象笔记、Obsidian 一键迁入。");

  await withMockCanvasDocument(async () => {
    const object = await posterObject(
      {
        id: "zh-body",
        type: "text",
        text: "支持 Notion、印象笔记、Obsidian 一键迁入。",
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        rotation: 0,
        opacity: 1,
        fill: "#111111",
        fontSize: 20,
        fontFamily: "sans-serif",
        fontWeight: "normal",
        textAlign: "left",
      },
      async () => {
        throw new Error("No resources expected");
      },
      true,
    );
    expect(object.splitByGrapheme).toBe(true);
    const wrapped = object.textLines;
    expect(wrapped.join("")).toBe(object.text);
    for (const line of wrapped) {
      expect(line.startsWith("、")).toBe(false);
      expect(line.startsWith("。")).toBe(false);
      expect(line.startsWith(" ")).toBe(false);
    }
    expect(wrapped.some((line) => line.includes("Obsidian"))).toBe(true);

    // Oversized unbreakable token in a narrow CJK box falls back to graphemes without widening the box.
    object.set({ text: "前缀 SuperLongUnbreakableToken", width: 60 });
    object.initDimensions();
    expect(object.textLines.join("")).toBe("前缀 SuperLongUnbreakableToken");
    expect(object.dynamicMinWidth).toBeLessThanOrEqual(60);
  });
});
