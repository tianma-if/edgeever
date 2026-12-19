import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./SharePasswordControls.tsx", import.meta.url), "utf8");

describe("SharePasswordControls password editing", () => {
  test("masks the saved password by default and provides an explicit reveal toggle", () => {
    expect(source).toContain('type={visible ? "text" : "password"}');
    expect(source).toContain("<Eye");
    expect(source).toContain("<EyeOff");
  });

  test("supports direct input, generation, and explicit save without a separate custom-password flow", () => {
    expect(source).toContain("value={draft}");
    expect(source).toContain("onChange={(event) => {");
    expect(source).toContain("generateSharePassword()");
    expect(source).toContain("isValidSharePassword(draft)");
    expect(source).toContain('t("common.save")');
    expect(source).toContain("<RefreshCw");
    expect(source).not.toContain("passwordCustomAction");
    expect(source).not.toContain("KeyRound");
  });

  test("enforces the shared length and safe-character rules in the UI", () => {
    expect(source).toContain("SHARE_PASSWORD_PATTERN.test(draft)");
    expect(source).toContain("SHARE_PASSWORD_MIN_LENGTH");
    expect(source).toContain("SHARE_PASSWORD_MAX_LENGTH");
    expect(source).toContain("maxLength={SHARE_PASSWORD_MAX_LENGTH}");
    expect(source).toContain('t("sharing.passwordRuleInvalidChars")');
    expect(source).toContain('t("sharing.passwordRuleTooShort"');
    expect(source).toContain('t("sharing.passwordRuleTooLong")');
  });

  test("treats an untouched draft as the live password instead of asking for a save", () => {
    expect(source).toContain("const unchanged = draft === password;");
    expect(source).toContain("const canSave = valid && !busy && !saving && !unchanged;");
    expect(source).toContain("saved || (unchanged && draft.length > 0)");
  });
});
