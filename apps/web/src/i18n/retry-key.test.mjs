import { describe, expect, test } from "bun:test";
import {
  de,
  enUS,
  es,
  fr,
  ja,
  pl,
  ru,
  zhCN,
  zhTW,
} from "../../../../packages/shared/src/i18n";

const locales = {
  de,
  "en-US": enUS,
  es,
  fr,
  ja,
  pl,
  ru,
  "zh-CN": zhCN,
  "zh-TW": zhTW,
};

describe("common retry translations", () => {
  test("every shipped locale resolves common.retry to visible text", () => {
    for (const [locale, messages] of Object.entries(locales)) {
      expect(messages.common.retry, locale).toBeString();
      expect(messages.common.retry.trim(), locale).not.toBe("");
    }
  });
});
