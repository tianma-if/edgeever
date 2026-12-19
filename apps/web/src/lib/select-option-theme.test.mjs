import { describe, expect, test } from "bun:test";
import { TABLE_SELECT_COLORS } from "@edgeever/shared";
import { contrastRatio } from "./color-contrast";
import { SELECT_OPTION_THEME } from "./select-option-theme";

describe("select option badge color palette", () => {
  test("provides accessible light and dark contrast (>= 4.5:1) for every select color", () => {
    for (const color of TABLE_SELECT_COLORS) {
      const tokens = SELECT_OPTION_THEME[color];
      expect(tokens).toBeDefined();
      expect(contrastRatio(tokens.lightText, tokens.lightBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.darkText, tokens.darkBg)).toBeGreaterThanOrEqual(4.5);
      expect(tokens.badgeClassName).toContain(tokens.lightBg);
      expect(tokens.badgeClassName).toContain(tokens.lightText);
      expect(tokens.badgeClassName).toContain(tokens.lightBorder);
      expect(tokens.badgeClassName).toContain(tokens.darkBg);
      expect(tokens.badgeClassName).toContain(tokens.darkText);
      expect(tokens.badgeClassName).toContain(tokens.darkBorder);
      expect(tokens.dotClassName).toContain(tokens.lightDot);
      expect(tokens.dotClassName).toContain(tokens.darkDot);
    }
  });
});
