/**
 * Build desktop app icons:
 * - macOS ICNS (`icon.icns`) + 1024 PNG fallback (`icon.png`) keeping the macOS
 *   824/1024 safe margin so Dock icons match system apps.
 * - Windows/Linux 1024 PNG (`icon-desktop.png`) reframed to 960/1024 (93.75%)
 *   so taskbar/Dock icons match native and cross-platform apps without extra
 *   macOS padding.
 * - macOS monochrome tray templates (`trayTemplate*.png`) and Windows/Linux
 *   full-frame rounded tray PNG (`tray.png`).
 *
 * Why ICNS is prebuilt:
 * electron-builder converting a lone 512 PWA PNG yields a thin ICNS that often
 * omits ic10 (1024). Dock then falls back to the generic empty placeholder —
 * including after clean installs. We prebuild a full iconutil pack and commit it.
 *
 * Usage: bun run prepare:desktop:icons
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { assertMacIcnsComplete } from "./desktop-icns.mjs";

const projectRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const brandIconPath = join(projectRoot, "assets/brand/edgeever-icon.svg");
const brandMarkPath = join(projectRoot, "assets/brand/edgeever-mark.svg");
const assetsDir = join(projectRoot, "apps/desktop/assets");

/** iconutil expects these exact basenames inside a .iconset directory. */
const ICONSET_FILES = [
  { name: "icon_16x16.png", size: 16 },
  { name: "icon_16x16@2x.png", size: 32 },
  { name: "icon_32x32.png", size: 32 },
  { name: "icon_32x32@2x.png", size: 64 },
  { name: "icon_128x128.png", size: 128 },
  { name: "icon_128x128@2x.png", size: 256 },
  { name: "icon_256x256.png", size: 256 },
  { name: "icon_256x256@2x.png", size: 512 },
  { name: "icon_512x512.png", size: 512 },
  { name: "icon_512x512@2x.png", size: 1024 },
];

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed:\n${result.stderr || result.stdout || result.error}`,
    );
  }
  return result;
};

const renderIconPng = async (sourceBuffer, size, destination) => {
  await sharp(sourceBuffer, { density: 384 })
    .resize(size, size, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: sharp.kernel.lanczos3,
    })
    .png({ compressionLevel: 9 })
    .toFile(destination);
};

const TRAY_MARK_CENTER = { x: 627, y: 580 };
// 22pt matches other macOS menu-bar extras. A round stroke adds ink so the
// open cat face keeps up with filled marks like Notion and WeChat.
export const TRAY_MARK_SCALE = 1.1;
export const TRAY_MARK_STROKE_WIDTH = 36;
export const TRAY_TEMPLATE_SIZE = 22;
export const TRAY_TEMPLATE_SIZE_2X = 44;

export const buildMacTrayTemplateSvg = (markSvg) => {
  const pathMatch = markSvg.match(/<path\b[^>]*\sd="([^"]+)"/);
  if (!pathMatch) throw new Error("Brand mark is missing a path");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="EdgeEver">
  <g transform="translate(512 512) scale(${TRAY_MARK_SCALE}) translate(-${TRAY_MARK_CENTER.x} -${TRAY_MARK_CENTER.y})">
    <path fill="#000000" stroke="#000000" stroke-width="${TRAY_MARK_STROKE_WIDTH}" stroke-linejoin="round" paint-order="stroke fill" fill-rule="evenodd" d="${pathMatch[1]}" />
  </g>
</svg>
`;
};

// Windows 11 taskbar and Linux Dock expect rounded-square app icons to fill
// ~94% of the canvas (32px inset on 1024 = exact 1px inset at 32px), whereas
// macOS Big Sur+ uses an 824/1024 (80.5%) grid.
export const DESKTOP_ICON_TILE_OCCUPANCY = 960 / 1024;
export const TRAY_COLOR_ICON_SIZE = 192;
export const TRAY_COLOR_ICON_TILE_OCCUPANCY = 1;

export const buildReframedIconSvg = (iconSvg, targetOccupancy) => {
  if (!Number.isFinite(targetOccupancy) || targetOccupancy <= 0 || targetOccupancy > 1) {
    throw new Error(`Invalid target occupancy: ${targetOccupancy}`);
  }
  if (!/\bviewBox="[^"]+"/.test(iconSvg)) {
    throw new Error("Brand icon is missing its viewBox");
  }
  const tileMatch = iconSvg.match(
    /<rect\b[^>]*\bx="([^"]+)"[^>]*\by="([^"]+)"[^>]*\bwidth="([^"]+)"[^>]*\bheight="([^"]+)"/,
  );
  if (!tileMatch) throw new Error("Brand icon is missing its rounded tile rect");
  const tileX = Number(tileMatch[1]);
  const tileY = Number(tileMatch[2]);
  const tileWidth = Number(tileMatch[3]);
  const tileHeight = Number(tileMatch[4]);
  if (
    ![tileX, tileY, tileWidth, tileHeight].every(Number.isFinite) ||
    tileWidth <= 0 ||
    tileWidth !== tileHeight
  ) {
    throw new Error("Brand icon rounded tile must be a valid square");
  }
  const viewSize = tileWidth / targetOccupancy;
  const margin = (viewSize - tileWidth) / 2;
  const viewX = tileX - margin;
  const viewY = tileY - margin;
  const format = (value) => Number(value.toFixed(4)).toString();
  return iconSvg.replace(
    /\bviewBox="[^"]+"/,
    `viewBox="${format(viewX)} ${format(viewY)} ${format(viewSize)} ${format(viewSize)}"`,
  );
};

export const prepareTrayIcons = async ({
  markPath = brandMarkPath,
  iconPath = brandIconPath,
  assetsDirectory = assetsDir,
} = {}) => {
  await mkdir(assetsDirectory, { recursive: true });
  const markSvg = await readFile(markPath, "utf8");
  const templateSvg = buildMacTrayTemplateSvg(markSvg);
  await writeFile(join(assetsDirectory, "trayTemplate.svg"), templateSvg);

  const sourceBuffer = Buffer.from(templateSvg);
  const render = async (size, density, fileName) => {
    const { data, info } = await sharp(sourceBuffer, { density: 384 })
      .resize(size, size, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
        kernel: sharp.kernel.lanczos3,
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Preserve anti-aliased edge alpha for crisp Retina menu-bar curves while
    // normalizing RGB to pure black so macOS Template tinting stays clean.
    for (let offset = 0; offset < data.length; offset += 4) {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
    }
    await sharp(data, {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .withMetadata({ density })
      .png({ compressionLevel: 9 })
      .toFile(join(assetsDirectory, fileName));
  };

  await render(TRAY_TEMPLATE_SIZE, 72, "trayTemplate.png");
  await render(TRAY_TEMPLATE_SIZE_2X, 144, "trayTemplate@2x.png");

  const iconSvg = await readFile(iconPath, "utf8");
  const colorTrayBuffer = Buffer.from(buildReframedIconSvg(iconSvg, TRAY_COLOR_ICON_TILE_OCCUPANCY));
  await renderIconPng(colorTrayBuffer, TRAY_COLOR_ICON_SIZE, join(assetsDirectory, "tray.png"));
  console.log("[prepare-desktop-icons] wrote macOS tray templates and Windows/Linux tray icon");
};

export const prepareDesktopIcons = async ({
  sourcePath = brandIconPath,
  assetsDirectory = assetsDir,
  requireIconutil = process.platform === "darwin",
} = {}) => {
  await mkdir(assetsDirectory, { recursive: true });
  await prepareTrayIcons({ iconPath: sourcePath, assetsDirectory });
  const sourceSvg = await readFile(sourcePath, "utf8");
  const sourceBuffer = Buffer.from(sourceSvg);
  const desktopIconBuffer = Buffer.from(buildReframedIconSvg(sourceSvg, DESKTOP_ICON_TILE_OCCUPANCY));

  // macOS-padded 1024 PNG master (Dock fallback) and tight-framed 1024 PNG for Windows/Linux.
  const pngPath = join(assetsDirectory, "icon.png");
  const desktopPngPath = join(assetsDirectory, "icon-desktop.png");
  const trayPngPath = join(assetsDirectory, "tray.png");
  await renderIconPng(sourceBuffer, 1024, pngPath);
  await renderIconPng(desktopIconBuffer, 1024, desktopPngPath);

  if (!requireIconutil) {
    console.log("[prepare-desktop-icons] skipped iconutil on non-macOS; desktop PNGs written.");
    return { icnsPath: join(assetsDirectory, "icon.icns"), pngPath, desktopPngPath, trayPngPath };
  }

  const workRoot = await mkdtemp(join(tmpdir(), "edgeever-desktop-icon-"));
  const iconsetDir = join(workRoot, "EdgeEver.iconset");
  await mkdir(iconsetDir, { recursive: true });

  try {
    for (const { name, size } of ICONSET_FILES) {
      await renderIconPng(sourceBuffer, size, join(iconsetDir, name));
    }

    const icnsPath = join(assetsDirectory, "icon.icns");
    run("iconutil", ["-c", "icns", iconsetDir, "-o", icnsPath]);
    const icnsData = await readFile(icnsPath);
    assertMacIcnsComplete(icnsData, icnsPath);

    console.log(`[prepare-desktop-icons] wrote ${icnsPath} (${icnsData.length} bytes)`);
    console.log(`[prepare-desktop-icons] wrote ${pngPath} (1024×1024 macOS master)`);
    console.log(`[prepare-desktop-icons] wrote ${desktopPngPath} (1024×1024 Windows/Linux master)`);
    return { icnsPath, pngPath, desktopPngPath, trayPngPath };
  } finally {
    await rm(workRoot, { recursive: true, force: true });
  }
};

if (import.meta.main) {
  try {
    await prepareDesktopIcons();
  } catch (error) {
    console.error(`[prepare-desktop-icons] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
