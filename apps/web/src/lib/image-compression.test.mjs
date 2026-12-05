import { afterEach, expect, test } from "bun:test";
import { IMAGE_COMPRESSION_QUALITY, MIN_COMPRESSIBLE_IMAGE_BYTES } from "@edgeever/shared/image-compression";
import { compressImageForUpload } from "./image-compression.ts";
import { readFileSync } from "node:fs";

const originalWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
afterEach(() => {
  if (originalWorker) Object.defineProperty(globalThis, "Worker", originalWorker);
  else delete globalThis.Worker;
});

const source = (size = MIN_COMPRESSIBLE_IMAGE_BYTES + 2048, type = "image/png", name = "截图.png") =>
  new File([new Uint8Array(size)], name, { type, lastModified: 123 });

const mockWorker = (response) => {
  const state = { terminated: false, message: null };
  globalThis.Worker = class {
    postMessage(message) {
      state.message = message;
      queueMicrotask(() => this.onmessage({ data: response }));
    }
    terminate() { state.terminated = true; }
  };
  return state;
};

test("uses background compression and releases the worker while preserving metadata", async () => {
  const state = mockWorker({ blob: new Blob(["webp"], { type: "image/webp" }), resized: false });
  const file = source();
  const result = await compressImageForUpload(file);
  expect(result.compressed).toBe(true);
  expect(result.file.name).toBe("截图.webp");
  expect(result.file.lastModified).toBe(123);
  expect(result.file.type).toBe("image/webp");
  expect(state.message).toMatchObject({ file, type: "image/webp", quality: IMAGE_COMPRESSION_QUALITY });
  expect(state.terminated).toBe(true);
});

test("skips small images below the compression threshold without starting a worker", async () => {
  globalThis.Worker = class { constructor() { throw new Error("must not start for small images"); } };
  const file = source(MIN_COMPRESSIBLE_IMAGE_BYTES - 1);
  const result = await compressImageForUpload(file);
  expect(result.file).toBe(file);
  expect(result.compressed).toBe(false);
});

test("keeps the original when unscaled savings are too small, or when encoding fails or changes format", async () => {
  const file = source(200_000);
  const marginalSavings = new Blob([new Uint8Array(180_000)], { type: "image/webp" }); // only 10% saved (< 15%)
  const larger = new Blob([new Uint8Array(220_000)], { type: "image/webp" });
  for (const response of [
    { blob: marginalSavings, resized: false },
    { blob: larger, resized: true },
    { blob: new Blob(["png"], { type: "image/png" }), resized: false },
    { blob: null, resized: false, skipped: true },
    { blob: null, resized: false },
  ]) {
    const state = mockWorker(response);
    expect((await compressImageForUpload(file)).file).toBe(file);
    expect(state.terminated).toBe(true);
  }
});

test("accepts smaller output when the image was resized even if savings are under 15%", async () => {
  const file = source(200_000);
  const state = mockWorker({ blob: new Blob([new Uint8Array(180_000)], { type: "image/webp" }), resized: true });
  const result = await compressImageForUpload(file);
  expect(result.compressed).toBe(true);
  expect(result.outputSize).toBe(180_000);
  expect(state.terminated).toBe(true);
});

test("does not decode unsupported images or attachments", async () => {
  globalThis.Worker = class { constructor() { throw new Error("must not start"); } };
  const file = new File([new Uint8Array(MIN_COMPRESSIBLE_IMAGE_BYTES + 1024)], "animation.gif", { type: "image/gif" });
  expect((await compressImageForUpload(file)).file).toBe(file);
});

test("retains the original when both worker and canvas are unavailable", async () => {
  globalThis.Worker = class { constructor() { throw new Error("unavailable"); } };
  const file = source();
  expect((await compressImageForUpload(file)).file).toBe(file);
});

test("terminates the worker when posting fails and retains a usable original", async () => {
  let terminated = false;
  globalThis.Worker = class {
    postMessage() { throw new Error("cannot clone"); }
    terminate() { terminated = true; }
  };
  const file = source();
  expect((await compressImageForUpload(file)).file).toBe(file);
  expect(terminated).toBe(true);
});

test("preserves SVG bytes and filename without starting raster compression", async () => {
  globalThis.Worker = class { constructor() { throw new Error("must not start"); } };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><!-- ${"a".repeat(MIN_COMPRESSIBLE_IMAGE_BYTES)} --><rect width="100" height="60"/></svg>`;
  const file = new File([svg], "diagram.svg", { type: "image/svg+xml" });
  const result = await compressImageForUpload(file);
  expect(result.file).toBe(file);
  expect(result.compressed).toBe(false);
  expect(await result.file.text()).toBe(svg);
});

test("preserves animated raster originals before any static worker or canvas conversion", async () => {
  globalThis.Worker = class { constructor() { throw new Error("Animated files must not start a static encoder"); } };
  for (const [extension, mime] of [["gif", "image/gif"], ["webp", "image/webp"], ["png", "image/png"], ["avif", "image/avif"]]) {
    const raw = new Uint8Array(readFileSync(`tests/fixtures/publish-animation/two-frames.${extension}`));
    // Pad payload past MIN_COMPRESSIBLE_IMAGE_BYTES so the animation detector (not the small-file shortcut) is exercised.
    const padded = new Uint8Array(Math.max(raw.byteLength, MIN_COMPRESSIBLE_IMAGE_BYTES + 1024));
    padded.set(raw);
    const file = new File([padded], `animated.${extension}`, { type: mime });
    const result = await compressImageForUpload(file);
    expect(result.file).toBe(file);
    expect(result.compressed).toBe(false);
    expect(new Uint8Array(await result.file.arrayBuffer())).toEqual(padded);
  }
});
