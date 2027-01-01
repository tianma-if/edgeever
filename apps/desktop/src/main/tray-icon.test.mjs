import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { trayIconPath } from "./tray-icon.mjs";

describe("trayIconPath", () => {
  test("uses the macOS template icon during development", () => {
    expect(trayIconPath({
      isPackaged: false,
      platform: "darwin",
      projectRoot: "/project",
      resourcesPath: "/resources",
    })).toBe("/project/apps/desktop/assets/trayTemplate.png");
  });

  test("uses the packaged macOS template icon", () => {
    expect(trayIconPath({
      isPackaged: true,
      platform: "darwin",
      projectRoot: "/project",
      resourcesPath: "/resources",
    })).toBe("/resources/tray/trayTemplate.png");
  });

  test("uses the full-frame color tray icon outside macOS", () => {
    expect(trayIconPath({
      isPackaged: true,
      platform: "win32",
      projectRoot: "/project",
      resourcesPath: "/resources",
    })).toBe("/resources/tray/tray.png");
    expect(trayIconPath({
      isPackaged: false,
      platform: "linux",
      projectRoot: "/project",
      resourcesPath: "/resources",
    })).toBe("/project/apps/desktop/assets/tray.png");
  });

  test("uses a dedicated solid-silhouette 22pt menu-bar cat without stroke collapse", () => {
    const svg = readFileSync(new URL("../../assets/trayTemplate.svg", import.meta.url), "utf8");
    expect(svg).not.toContain("M9 2h14a6 6 0 0 1 6 6v16a6 6 0 0 1-6 6H9");
    expect(svg).not.toContain("scale(0.74234234)");
    expect(svg).not.toContain("stroke-width=");
    expect(svg).toContain('viewBox="0 0 1024 1024"');
    expect(svg).toContain('fill="#000000"');
    expect(svg).toContain('fill-rule="evenodd"');
  });

  test.each([
    ["trayTemplate.png", 22, 72, 16, 18],
    ["trayTemplate@2x.png", 44, 144, 32, 36],
  ])("%s is an optically sized anti-aliased black template glyph", async (name, size, density, minSpan, maxSpan) => {
    const path = fileURLToPath(new URL(`../../assets/${name}`, import.meta.url));
    const image = sharp(path);
    const metadata = await image.metadata();
    const { data } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let opaque = 0;
    let soft = 0;
    let alphaSum = 0;
    let nonZeroRgb = 0;
    let minX = size;
    let maxX = -1;
    let minY = size;
    let maxY = -1;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const offset = (y * size + x) * 4;
        if (data[offset] !== 0 || data[offset + 1] !== 0 || data[offset + 2] !== 0) nonZeroRgb += 1;
        const alpha = data[offset + 3];
        alphaSum += alpha;
        if (alpha >= 250) opaque += 1;
        else if (alpha > 0) soft += 1;
        if (alpha > 16) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const alphaCoverage = alphaSum / (255 * size * size);
    const spanX = maxX - minX + 1;
    const spanY = maxY - minY + 1;

    expect(metadata).toMatchObject({
      width: size,
      height: size,
      density,
      format: "png",
      hasAlpha: true,
    });
    expect(nonZeroRgb).toBe(0);
    expect(opaque).toBeGreaterThan(0);
    expect(soft).toBeGreaterThan(0);
    expect(spanX).toBeGreaterThanOrEqual(minSpan);
    expect(spanX).toBeLessThanOrEqual(maxSpan);
    expect(spanY).toBeGreaterThanOrEqual(minSpan);
    expect(spanY).toBeLessThanOrEqual(maxSpan);
    expect(alphaCoverage).toBeGreaterThan(0.35);
    expect(alphaCoverage).toBeLessThan(0.5);
  });

  test.each([
    ["icon.png", 1024, 100, 824],
    ["icon-desktop.png", 1024, 32, 960],
    ["tray.png", 192, 0, 192],
  ])("%s matches its platform framing (%dpx canvas, %dpx inset)", async (name, size, expectedInset, expectedSpan) => {
    const path = fileURLToPath(new URL(`../../assets/${name}`, import.meta.url));
    const image = sharp(path);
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

    expect(metadata).toMatchObject({
      width: size,
      height: size,
      format: "png",
      hasAlpha: true,
    });
    expect(data[3]).toBe(0);
    expect(minX).toBe(expectedInset);
    expect(minY).toBe(expectedInset);
    expect(maxX - minX + 1).toBe(expectedSpan);
    expect(maxY - minY + 1).toBe(expectedSpan);
  });
});
