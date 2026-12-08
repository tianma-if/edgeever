import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const buildFeatureGraphicSvg = (brandIconSvg) => {
  const pathMatch = brandIconSvg.match(/<path\b[^>]*\bd="([^"]+)"[^>]*\/>/);
  if (!pathMatch) {
    throw new Error("Could not extract brand icon path from assets/brand/edgeever-icon.svg");
  }
  const catPath = pathMatch[1];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1024" y2="500" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#f8fafc" />
      <stop offset="55%" stop-color="#f4fbf7" />
      <stop offset="100%" stop-color="#ecfdf5" />
    </linearGradient>
    <radialGradient id="glowLeft" cx="210" cy="250" r="240" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#36d98e" stop-opacity="0.22" />
      <stop offset="65%" stop-color="#12c578" stop-opacity="0.06" />
      <stop offset="100%" stop-color="#12c578" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glowRight" cx="900" cy="110" r="280" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#36d98e" stop-opacity="0.14" />
      <stop offset="100%" stop-color="#36d98e" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="tile" x1="112" y1="142" x2="328" y2="358" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#36d98e" />
      <stop offset="100%" stop-color="#12c578" />
    </linearGradient>
    <filter id="tileShadow" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#059669" flood-opacity="0.20" />
      <feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#07130b" flood-opacity="0.08" />
    </filter>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#0f172a" stroke-opacity="0.028" stroke-width="1" />
    </pattern>
  </defs>

  <rect width="1024" height="500" fill="url(#bg)" />
  <rect width="1024" height="500" fill="url(#grid)" />
  <rect width="1024" height="500" fill="url(#glowLeft)" />
  <rect width="1024" height="500" fill="url(#glowRight)" />

  <!-- Subtle outer frame accent -->
  <rect x="24" y="24" width="976" height="452" rx="28" fill="none" stroke="#0f172a" stroke-opacity="0.06" stroke-width="1.5" />

  <!-- Official EdgeEver gradient icon tile -->
  <g filter="url(#tileShadow)">
    <rect x="112" y="142" width="216" height="216" rx="49" fill="url(#tile)" />
    <rect x="112.75" y="142.75" width="214.5" height="214.5" rx="48.25" fill="none" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1.5" />
  </g>
  <g transform="translate(112 142) scale(0.26213592) translate(0 0) scale(0.74234234) translate(-72 -72)">
    <path fill="#07130b" fill-rule="evenodd" d="${catPath}" />
  </g>

  <!-- Brand typography & value proposition -->
  <g font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', 'Helvetica Neue', Arial, sans-serif">
    <rect x="376" y="132" width="242" height="30" rx="15" fill="#ffffff" stroke="#a7f3d0" stroke-width="1.2" />
    <circle cx="395" cy="147" r="4.5" fill="#10b981" />
    <text x="408" y="151.5" fill="#065f46" font-size="13" font-weight="700" letter-spacing="0.2">OPEN SOURCE · SELF-HOSTED</text>

    <text x="374" y="236" fill="#07130b" font-size="74" font-weight="800" letter-spacing="-1.8">EdgeEver</text>
    <text x="376" y="284" fill="#334155" font-size="25" font-weight="600" letter-spacing="-0.2">Your notes. Your server. Native AI synergy.</text>

    <!-- Feature badges -->
    <g transform="translate(376, 322)">
      <rect x="0" y="0" width="166" height="38" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.2" />
      <text x="83" y="24" text-anchor="middle" fill="#0f172a" font-size="14.5" font-weight="600">Rich Docs &amp; Tables</text>

      <rect x="178" y="0" width="154" height="38" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.2" />
      <text x="255" y="24" text-anchor="middle" fill="#0f172a" font-size="14.5" font-weight="600">AI Agent · MCP</text>

      <rect x="344" y="0" width="164" height="38" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.2" />
      <text x="426" y="24" text-anchor="middle" fill="#0f172a" font-size="14.5" font-weight="600">Offline-First Sync</text>
    </g>
  </g>
</svg>`;
};

export const prepareStoreFeatureGraphic = async () => {
  const sourcePath = path.join(projectRoot, "assets/brand/edgeever-icon.svg");
  const outputPath = path.join(projectRoot, "apps/mobile/store-assets/feature-graphic.png");
  const brandIconSvg = await readFile(sourcePath, "utf8");
  const svg = buildFeatureGraphicSvg(brandIconSvg);

  await mkdir(path.dirname(outputPath), { recursive: true });
  await sharp(Buffer.from(svg), { density: 192 })
    .resize(1024, 500, { fit: "fill" })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(outputPath);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareStoreFeatureGraphic();
  console.log("[prepare-store-feature-graphic] updated apps/mobile/store-assets/feature-graphic.png");
}
