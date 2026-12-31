import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolveMobileThemeColor, resolveMobileThemeStyles } from "./mobile-theme-colors";

describe("mobile dark theme colors", () => {
  test("maps neutral charcoal and semantic foreground colors", () => {
    expect(resolveMobileThemeColor("#2a3037", "dark")).toBe("#f2f2f2");
    expect(resolveMobileThemeColor("#0f172a", "dark")).toBe("#f2f2f2");
    expect(resolveMobileThemeColor("#525b66", "dark")).toBe("#b6b6b8");
    expect(resolveMobileThemeColor("#92400E", "dark")).toBe("#fde68a");
    expect(resolveMobileThemeColor("#1d4ed8", "dark")).toBe("#93c5fd");
  });

  test("maps charcoal surfaces, primary buttons, and semantic borders", () => {
    expect(resolveMobileThemeColor("#f7f8fa", "dark", "background")).toBe("#121315");
    expect(resolveMobileThemeColor("#ffffff", "dark", "background")).toBe("#1d1e20");
    expect(resolveMobileThemeColor("#2a3037", "dark", "background")).toBe("#3a3e45");
    expect(resolveMobileThemeColor("#ffffff", "dark", "border")).toBe("#1d1e20");
    expect(resolveMobileThemeColor("#fef3c7", "dark", "background")).toBe("#78350f");
    expect(resolveMobileThemeColor("#eff6ff", "dark", "background")).toBe("#172554");
    expect(resolveMobileThemeColor("#bfdbfe", "dark", "border")).toBe("#1e3a8a");
  });

  test("resolves StyleSheet-shaped records without changing light mode", () => {
    const styles = { card: { backgroundColor: "#ffffff", borderColor: "#e2e8f0", color: "#2a3037" } };
    expect(resolveMobileThemeStyles(styles, "light")).toBe(styles);
    expect(resolveMobileThemeStyles(styles, "dark")).toEqual({
      card: { backgroundColor: "#1d1e20", borderColor: "#383a3d", color: "#f2f2f2" },
    });
  });

  test("keeps mobile update dots green in light and dark themes", () => {
    const workspaceStyles = readFileSync(new URL("../screens/workspace-styles.ts", import.meta.url), "utf8");
    const settingsView = readFileSync(new URL("../screens/WorkspaceSettingsView.tsx", import.meta.url), "utf8");

    expect(workspaceStyles).toMatch(/bottomNavBadge:\s*\{[^}]*backgroundColor:\s*"#12c578"/);
    expect(workspaceStyles).toMatch(/updateDot:\s*\{[^}]*backgroundColor:\s*"#12c578"/);
    expect(settingsView).toMatch(/updateDot:\s*\{[^}]*backgroundColor:\s*"#12c578"/);
    expect(resolveMobileThemeColor("#12c578", "dark", "background")).toBe("#36d98e");
  });
});
