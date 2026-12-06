import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import {
  getSponsorUrl,
  SPONSOR_URL_EN,
  SPONSOR_URL_ZH,
} from "./SponsorSettingsLink.tsx";

const sponsorLinkSource = readFileSync(new URL("./SponsorSettingsLink.tsx", import.meta.url), "utf8");
const settingsPaneSource = readFileSync(new URL("../SettingsPane.tsx", import.meta.url), "utf8");

describe("sponsor settings link integration", () => {
  test("routes Chinese locales to docs/sponsor.zh-CN.md and other locales to docs/sponsor.md", () => {
    expect(SPONSOR_URL_ZH).toBe("https://github.com/tianma-if/edgeever/blob/main/docs/sponsor.zh-CN.md");
    expect(SPONSOR_URL_EN).toBe("https://github.com/tianma-if/edgeever/blob/main/docs/sponsor.md");
    expect(getSponsorUrl("zh-CN")).toBe(SPONSOR_URL_ZH);
    expect(getSponsorUrl("zh-TW")).toBe(SPONSOR_URL_ZH);
    expect(getSponsorUrl("zh")).toBe(SPONSOR_URL_ZH);
    expect(getSponsorUrl("en-US")).toBe(SPONSOR_URL_EN);
    expect(getSponsorUrl("ja")).toBe(SPONSOR_URL_EN);
    expect(getSponsorUrl(undefined)).toBe(SPONSOR_URL_EN);
    expect(sponsorLinkSource).toContain('target="_blank"');
    expect(sponsorLinkSource).toContain('rel="noopener noreferrer"');
    expect(sponsorLinkSource).not.toMatch(/\btitle=/);
  });

  test("renders in SettingsPane below AuthorXSettingsLink for desktop and mobile web layouts", () => {
    expect(settingsPaneSource.match(/<SponsorSettingsLink\s*\/>/g)).toHaveLength(2);
    expect(settingsPaneSource).toContain("<FeedbackLink />\n                <AuthorXSettingsLink />\n                <SponsorSettingsLink />");
  });

  test("provides sponsor translations across all shipped web locales", () => {
    for (const locale of ["zh-CN", "zh-TW", "en-US", "ja", "de", "es", "fr", "pl", "ru"]) {
      const localeSource = readFileSync(new URL(`../../i18n/resources/${locale}.ts`, import.meta.url), "utf8");
      expect(localeSource).toContain("sponsor:");
    }
  });
});
