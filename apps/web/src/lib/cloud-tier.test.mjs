import { describe, expect, test } from "bun:test";
import { getCloudTierBadgeClassName, resolveCloudTierKind } from "./cloud-tier.ts";

describe("cloud tier resolution", () => {
  test("distinguishes trial, free, pro, ultra, and fallback cloud tiers", () => {
    expect(resolveCloudTierKind(null)).toBeNull();
    expect(resolveCloudTierKind({ name: "EdgeEver Cloud", planCode: "pro", isTrial: true })).toBe("trial");
    expect(resolveCloudTierKind({ name: "EdgeEver Cloud", planCode: "free", isTrial: false })).toBe("free");
    expect(resolveCloudTierKind({ name: "EdgeEver Cloud", planCode: "pro", isTrial: false })).toBe("pro");
    expect(resolveCloudTierKind({ name: "EdgeEver Cloud", planCode: "ultra", isTrial: false })).toBe("ultra");
    expect(resolveCloudTierKind({ name: "EdgeEver Cloud" })).toBe("cloud");
  });

  test("assigns charcoal flagship styling to ultra without brand green", () => {
    for (const tier of ["trial", "free", "pro", "ultra", "cloud"]) {
      const cls = getCloudTierBadgeClassName(tier);
      expect(cls).not.toContain("emerald");
      expect(cls).not.toContain("green");
    }
    expect(getCloudTierBadgeClassName("ultra")).toContain("bg-[#2a3037]");
  });
});
