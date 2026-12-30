import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { loadLocalPlayAssets } from "../scripts/publish-google-play-assets.mjs";

const read = (relativePath: string) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

const APP_STORE_LIMITS = {
  name: 30,
  subtitle: 30,
  promotionalText: 170,
  description: 4000,
  keywords: 100,
  whatsNew: 4000,
};

const PLAY_LIMITS = {
  title: 50,
  shortDescription: 80,
  fullDescription: 4000,
};

const field = (source: string, label: string) => {
  const match = source.match(new RegExp(`^- ${label}: (.+)$`, "m"));
  if (!match) {
    throw new Error(`Missing field: ${label}`);
  }
  return match[1].trim();
};

const headingBlock = (source: string, heading: string) => {
  const match = source.match(
    new RegExp(`(?:### |## )${heading}\\n\\n([\\s\\S]*?)(?:\\n\\n(?:### |## )|\\n## |$)`),
  );
  if (!match) {
    throw new Error(`Missing heading: ${heading}`);
  }
  return match[1].trim();
};

describe("App Store listing copy", () => {
  const english = read("apps/mobile/store-assets/app-store/metadata.en-US.md");
  const chinese = read("apps/mobile/store-assets/app-store/metadata.zh-CN.md");
  const japanese = read("apps/mobile/store-assets/app-store/metadata.ja.md");

  test("keeps Japanese fields within App Store Connect limits", () => {
    expect(field(japanese, "Name").length).toBeLessThanOrEqual(APP_STORE_LIMITS.name);
    expect(field(japanese, "Subtitle").length).toBeLessThanOrEqual(APP_STORE_LIMITS.subtitle);
    expect(headingBlock(japanese, "Promotional text").length).toBeLessThanOrEqual(
      APP_STORE_LIMITS.promotionalText,
    );
    expect(headingBlock(japanese, "Description").length).toBeLessThanOrEqual(
      APP_STORE_LIMITS.description,
    );
    expect(headingBlock(japanese, "Keywords").length).toBeLessThanOrEqual(APP_STORE_LIMITS.keywords);
    expect(headingBlock(japanese, "What's New").length).toBeLessThanOrEqual(APP_STORE_LIMITS.whatsNew);
  });

  test("points Japanese listing URLs at the English site and keeps the Evernote disclaimer", () => {
    expect(field(japanese, "Privacy policy URL")).toBe("https://edgeever.org/en/privacy");
    expect(japanese).toContain("https://edgeever.org/en/contact");
    expect(japanese).toContain("https://edgeever.org/en/");
    expect(headingBlock(japanese, "Description")).toContain("Evernote Corporation");
    expect(headingBlock(japanese, "Keywords")).not.toContain("Evernote");
  });

  test("keeps retired public demo credentials out of every App Store locale file", () => {
    for (const source of [english, chinese, japanese]) {
      expect(source).not.toContain("https://demo.edgeever.org");
      expect(source).not.toContain("ee-demo");
      expect(source).not.toContain("demo#dZ6Q29Zjfor%");
      expect(source).not.toContain("notes.example.com");
      expect(source).toContain("App Store Connect");
    }
  });
});

describe("Google Play listing copy", () => {
  const english = read("apps/mobile/store-assets/play/metadata.en-US.md");
  const chinese = read("apps/mobile/store-assets/play/metadata.zh-CN.md");
  const japanese = read("apps/mobile/store-assets/play/metadata.ja-JP.md");

  test("keeps Play listing fields within Console limits", () => {
    for (const [source, titleHeading, shortHeading, fullHeading] of [
      [english, "Title", "Short description", "Full description"],
      [chinese, "标题", "简短说明", "完整说明"],
      [japanese, "Title", "Short description", "Full description"],
    ] as const) {
      expect(headingBlock(source, titleHeading).length).toBeLessThanOrEqual(PLAY_LIMITS.title);
      expect(headingBlock(source, shortHeading).length).toBeLessThanOrEqual(
        PLAY_LIMITS.shortDescription,
      );
      expect(headingBlock(source, fullHeading).length).toBeLessThanOrEqual(
        PLAY_LIMITS.fullDescription,
      );
    }
  });

  test("tells Japanese Play users that a self-hosted instance is required", () => {
    expect(headingBlock(japanese, "Full description")).toContain("セルフホスト");
    expect(headingBlock(japanese, "Full description")).toContain("edgeever.org");
  });
});

describe("Store listing graphic assets", () => {
  test("validates Google Play icon, feature graphic, and localized portrait screenshots", async () => {
    const assets = await loadLocalPlayAssets();
    expect(assets.icon.width).toBe(512);
    expect(assets.icon.height).toBe(512);
    expect(assets.featureGraphic.width).toBe(1024);
    expect(assets.featureGraphic.height).toBe(500);

    const zhShots = assets.screenshotsForLanguage("zh-CN");
    const enShots = assets.screenshotsForLanguage("en-US");
    expect(zhShots.length).toBeGreaterThanOrEqual(4);
    expect(enShots.length).toBeGreaterThanOrEqual(4);
    for (const shot of [...zhShots, ...enShots]) {
      expect(shot.width).toBe(1080);
      expect(shot.height).toBe(1920);
    }
  });

  test("validates App Store 6.5-inch and 12.9-inch iPad screenshots are opaque and use Apple-accepted dimensions", async () => {
    const accepted65 = new Set(["1242x2688", "1284x2778"]);
    const suffixes = ["1-list", "2-detail", "3-search", "4-settings", "5-dark"];
    for (const prefix of [
      "apps/mobile/store-assets/app-store/iphone-6.5",
      "apps/mobile/store-assets/app-store/en-US/iphone-6.5",
    ]) {
      for (const suffix of suffixes) {
        const meta = await sharp(new URL(`../${prefix}-${suffix}.jpg`, import.meta.url).pathname).metadata();
        expect(meta.hasAlpha).toBe(false);
        expect(accepted65.has(`${meta.width}x${meta.height}`)).toBe(true);
      }
    }
    for (const prefix of [
      "apps/mobile/store-assets/app-store/ipad-pro-129",
      "apps/mobile/store-assets/app-store/en-US/ipad-pro-129",
    ]) {
      for (const suffix of suffixes) {
        const meta = await sharp(new URL(`../${prefix}-${suffix}.jpg`, import.meta.url).pathname).metadata();
        expect(meta.hasAlpha).toBe(false);
        expect(`${meta.width}x${meta.height}`).toBe("2048x2732");
      }
    }
  });
});
