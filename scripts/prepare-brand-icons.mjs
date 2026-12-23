import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { buildReframedIconSvg, prepareDesktopIcons } from "./prepare-desktop-icons.mjs";
import { prepareMobileIcons } from "./prepare-mobile-icons.mjs";
import { prepareStoreFeatureGraphic } from "./prepare-store-feature-graphic.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(projectRoot, "assets/brand/edgeever-icon.svg");
const adaptiveForegroundSourcePath = path.join(projectRoot, "apps/mobile/assets/adaptive-icon-foreground.svg");

// Browser favicons, transparent web/PWA icons, and browser-extension icons
// render without macOS's 824/1024 Dock safe margin, so frame directly to the
// rounded tile bounds while keeping the macOS-padded master untouched.
export const FULL_FRAME_ICON_TILE_OCCUPANCY = 1;

export const buildOpaqueIconSvg = (iconSvg) => {
  const opaqueSvg = iconSvg.replace(
    /<rect x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" rx="[^"]+" (fill="[^"]+") \/>/,
    '<rect width="100%" height="100%" $1 />',
  );
  if (opaqueSvg === iconSvg) throw new Error("The brand icon is missing its rounded tile");
  return opaqueSvg;
};

export const buildFullFrameIconSvg = (iconSvg) =>
  buildReframedIconSvg(iconSvg, FULL_FRAME_ICON_TILE_OCCUPANCY);

const pngTargets = [
  ["apps/web/public/pwa-192x192.png", 192, { preserveAlpha: true }],
  ["apps/web/public/pwa-512x512.png", 512, { preserveAlpha: true }],
  ["apps/web/public/maskable-icon-512x512.png", 512],
  ["apps/web/public/apple-touch-icon.png", 180],
  ["apps/site/public/icon-192.png", 192, { preserveAlpha: true }],
  ["apps/site/public/icon-512.png", 512, { preserveAlpha: true }],
  ["apps/site/public/apple-touch-icon.png", 180],
  ["apps/mobile/store-assets/play-icon-512.png", 512],
  ["apps/ios/EdgeEver/Resources/Assets.xcassets/AppIcon.appiconset/icon.png", 1024],
  ["apps/extension/public/icons/icon-16.png", 16, { preserveAlpha: true }],
  ["apps/extension/public/icons/icon-32.png", 32, { preserveAlpha: true }],
  ["apps/extension/public/icons/icon-48.png", 48, { preserveAlpha: true }],
  ["apps/extension/public/icons/icon-128.png", 128, { preserveAlpha: true }],
];

const renderPng = async (input, destination, size, { preserveAlpha = false } = {}) => {
  const outputPath = path.join(projectRoot, destination);
  await mkdir(path.dirname(outputPath), { recursive: true });
  const pipeline = sharp(input, { density: 384 }).resize(size, size, {
    fit: "contain",
    background: { r: 0, g: 0, b: 0, alpha: 0 },
    kernel: sharp.kernel.lanczos3,
  });
  if (!preserveAlpha) {
    pipeline.removeAlpha();
  }
  await pipeline.png({ compressionLevel: 9 }).toFile(outputPath);
};

export const prepareBrandIcons = async () => {
  const source = await readFile(sourcePath, "utf8");
  const adaptiveForegroundSource = await readFile(adaptiveForegroundSourcePath);
  const opaqueSource = buildOpaqueIconSvg(source);
  const fullFrameSource = buildFullFrameIconSvg(source);

  await writeFile(path.join(projectRoot, "apps/web/public/favicon.svg"), fullFrameSource);
  await writeFile(path.join(projectRoot, "apps/site/public/favicon.svg"), fullFrameSource);

  for (const [destination, size, options] of pngTargets) {
    const input = options?.preserveAlpha ? fullFrameSource : opaqueSource;
    await renderPng(Buffer.from(input), destination, size, options);
  }

  await renderPng(adaptiveForegroundSource, "apps/mobile/assets/adaptive-icon-foreground.png", 1024, {
    preserveAlpha: true,
  });
  await prepareMobileIcons();

  const faviconPng = await sharp(Buffer.from(fullFrameSource), { density: 384 })
    .resize(32, 32, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: sharp.kernel.lanczos3,
    })
    .png({ compressionLevel: 9 })
    .toBuffer();
  const icoHeader = Buffer.alloc(22);
  icoHeader.writeUInt16LE(0, 0);
  icoHeader.writeUInt16LE(1, 2);
  icoHeader.writeUInt16LE(1, 4);
  icoHeader.writeUInt8(32, 6);
  icoHeader.writeUInt8(32, 7);
  icoHeader.writeUInt16LE(1, 10);
  icoHeader.writeUInt16LE(32, 12);
  icoHeader.writeUInt32LE(faviconPng.length, 14);
  icoHeader.writeUInt32LE(22, 18);
  await writeFile(path.join(projectRoot, "apps/site/public/favicon.ico"), Buffer.concat([icoHeader, faviconPng]));

  await prepareDesktopIcons();
  await prepareStoreFeatureGraphic();
  console.log("[prepare-brand-icons] updated shared brand icons");
};

if (import.meta.main) {
  await prepareBrandIcons();
}
