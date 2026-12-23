import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { buildFullFrameIconSvg, buildOpaqueIconSvg } from "./prepare-brand-icons.mjs";

const projectFile = (relativePath) => fileURLToPath(new URL(`../${relativePath}`, import.meta.url));

const measureVisibleBounds = async (input, size) => {
  const image = sharp(input);
  const metadata = await image.metadata();
  const { data } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  let minX = size;
  let maxX = -1;
  let minY = size;
  let maxY = -1;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (data[(y * size + x) * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  return {
    metadata,
    topLeftAlpha: data[3],
    minX,
    minY,
    spanX: maxX - minX + 1,
    spanY: maxY - minY + 1,
  };
};

describe("prepare-brand-icons framing", () => {
  test("keeps the macOS safe-margin master SVG while reframing full-frame icons to the tile bounds", () => {
    const masterSvg = readFileSync(projectFile("assets/brand/edgeever-icon.svg"), "utf8");
    expect(masterSvg).toContain('viewBox="0 0 1024 1024"');
    expect(masterSvg).toContain('<rect x="100" y="100" width="824" height="824" rx="188"');

    const fullFrameSvg = buildFullFrameIconSvg(masterSvg);
    expect(fullFrameSvg).toContain('viewBox="100 100 824 824"');

    const opaqueSvg = buildOpaqueIconSvg(masterSvg);
    expect(opaqueSvg).toContain('<rect width="100%" height="100%" fill="url(#edgeever-tile)" />');
  });

  test.each([
    "apps/web/public/favicon.svg",
    "apps/site/public/favicon.svg",
  ])("%s frames directly to the rounded tile without macOS outer padding", (relativePath) => {
    const svg = readFileSync(projectFile(relativePath), "utf8");
    expect(svg).toContain('viewBox="100 100 824 824"');
  });

  test.each([
    ["apps/web/public/pwa-192x192.png", 192],
    ["apps/web/public/pwa-512x512.png", 512],
    ["apps/site/public/icon-192.png", 192],
    ["apps/site/public/icon-512.png", 512],
    ["apps/extension/public/icons/icon-16.png", 16],
    ["apps/extension/public/icons/icon-32.png", 32],
    ["apps/extension/public/icons/icon-48.png", 48],
    ["apps/extension/public/icons/icon-128.png", 128],
  ])("%s fills the full %dpx canvas with rounded transparent corners", async (relativePath, size) => {
    const bounds = await measureVisibleBounds(projectFile(relativePath), size);
    expect(bounds.metadata).toMatchObject({
      width: size,
      height: size,
      format: "png",
      hasAlpha: true,
    });
    expect(bounds.topLeftAlpha).toBe(0);
    expect(bounds.minX).toBe(0);
    expect(bounds.minY).toBe(0);
    expect(bounds.spanX).toBe(size);
    expect(bounds.spanY).toBe(size);
  });

  test("apps/site/public/favicon.ico embeds a full-frame 32px rounded icon", async () => {
    const ico = readFileSync(projectFile("apps/site/public/favicon.ico"));
    const pngOffset = ico.readUInt32LE(18);
    const pngLength = ico.readUInt32LE(14);
    const embeddedPng = ico.subarray(pngOffset, pngOffset + pngLength);
    const bounds = await measureVisibleBounds(embeddedPng, 32);

    expect(bounds.metadata).toMatchObject({
      width: 32,
      height: 32,
      format: "png",
      hasAlpha: true,
    });
    expect(bounds.topLeftAlpha).toBe(0);
    expect(bounds.minX).toBe(0);
    expect(bounds.minY).toBe(0);
    expect(bounds.spanX).toBe(32);
    expect(bounds.spanY).toBe(32);
  });

  test.each([
    ["apps/web/public/maskable-icon-512x512.png", 512],
    ["apps/web/public/apple-touch-icon.png", 180],
    ["apps/site/public/apple-touch-icon.png", 180],
    ["apps/mobile/store-assets/play-icon-512.png", 512],
    ["apps/ios/EdgeEver/Resources/Assets.xcassets/AppIcon.appiconset/icon.png", 1024],
  ])("%s stays opaque full-bleed for platform masking", async (relativePath, size) => {
    const metadata = await sharp(projectFile(relativePath)).metadata();
    expect(metadata).toMatchObject({
      width: size,
      height: size,
      format: "png",
      hasAlpha: false,
    });
  });
});
