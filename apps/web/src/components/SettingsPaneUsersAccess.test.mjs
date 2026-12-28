import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const settingsPaneSource = readFileSync(new URL("./SettingsPane.tsx", import.meta.url), "utf8");

describe("cloud user management access", () => {
  test("hides the member management tab and card when running in EdgeEver Cloud", () => {
    expect(settingsPaneSource).toContain("const canManageUsers = isOwner && !cloud;");
    expect(settingsPaneSource).toContain("...(canManageUsers");
    expect(settingsPaneSource).toContain("return canManageUsers ?");
    expect(settingsPaneSource).not.toMatch(/case "users":\s*return isOwner \?/);
  });
});
