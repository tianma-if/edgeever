import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./SharePasswordControls.tsx", import.meta.url), "utf8");

describe("SharePasswordControls password visibility", () => {
  test("masks the saved password by default and provides an explicit reveal toggle", () => {
    expect(source).toContain('type={passwordVisible ? "text" : "password"}');
    expect(source).toContain("<Eye");
    expect(source).toContain("<EyeOff");
  });

  test("renders the custom password action as a bordered button", () => {
    expect(source).toContain('variant="outline"');
    expect(source).toContain("t(\"sharing.passwordCustomAction\")");
    expect(source).toContain("<KeyRound");
  });
});
