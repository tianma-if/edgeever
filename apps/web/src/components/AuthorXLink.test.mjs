import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

const authorXSource = readFileSync(new URL("./AuthorXLink.tsx", import.meta.url), "utf8");
const settingsLinkSource = readFileSync(new URL("./settings/AuthorXSettingsLink.tsx", import.meta.url), "utf8");
const loginSource = readFileSync(new URL("./LoginScreen.tsx", import.meta.url), "utf8");
const settingsPaneSource = readFileSync(new URL("./SettingsPane.tsx", import.meta.url), "utf8");

describe("author X link integration", () => {
  test("points to @tianma_if on X and uses shadcn Tooltip instead of native title", () => {
    expect(authorXSource).toContain('export const AUTHOR_X_HANDLE = "@tianma_if"');
    expect(authorXSource).toContain('export const AUTHOR_X_URL = "https://x.com/tianma_if"');
    expect(authorXSource).toContain("<TooltipTrigger asChild>");
    expect(authorXSource).not.toMatch(/\btitle=/);
    expect(settingsLinkSource).toContain("AUTHOR_X_URL");
    expect(settingsLinkSource).toContain("AUTHOR_X_HANDLE");
    expect(settingsLinkSource).not.toMatch(/\btitle=/);
  });

  test("keeps GitHubRepositoryLink on LoginScreen (without AuthorXLink) and renders AuthorXSettingsLink in SettingsPane below FeedbackLink", () => {
    expect(loginSource).not.toContain("<AuthorXLink");
    expect(loginSource).toContain("<GitHubRepositoryLink");
    expect(settingsPaneSource.match(/<AuthorXSettingsLink\s*\/>/g)).toHaveLength(2);
    expect(settingsPaneSource).toContain("<FeedbackLink />\n                <AuthorXSettingsLink />");
  });

  test("provides authorX translations across all shipped web locales", () => {
    for (const locale of ["zh-CN", "zh-TW", "en-US", "ja", "de", "es", "fr", "pl", "ru"]) {
      const localeSource = readFileSync(new URL(`../i18n/resources/${locale}.ts`, import.meta.url), "utf8");
      expect(localeSource).toContain("authorX:");
      expect(localeSource).toContain("@tianma_if");
    }
  });
});
