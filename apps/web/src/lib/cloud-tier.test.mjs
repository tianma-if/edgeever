import { describe, expect, test } from "bun:test";
import {
  computeTrialDaysRemaining,
  formatCloudPromoEndDate,
  getCloudTierBadgeClassName,
  resolveActiveCloudPromo,
  resolveCloudTierKind,
} from "./cloud-tier.ts";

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

  test("computes remaining trial days cleanly and handles invalid or expired dates", () => {
    const now = Date.parse("2026-12-25T00:00:00.000Z");
    expect(computeTrialDaysRemaining("2027-01-21T00:00:00.000Z", now)).toBe(27);
    expect(computeTrialDaysRemaining("2026-12-25T01:00:00.000Z", now)).toBe(1);
    expect(computeTrialDaysRemaining("2026-12-24T00:00:00.000Z", now)).toBe(0);
    expect(computeTrialDaysRemaining(null, now)).toBeNull();
    expect(computeTrialDaysRemaining("not-a-date", now)).toBeNull();
  });

  test("resolves active cloud promotions and filters expired or invalid entries", () => {
    const now = Date.parse("2026-12-29T00:00:00.000Z");
    expect(
      resolveActiveCloudPromo(
        {
          campaign: "new_year_early_bird",
          discountPercent: 25,
          endsAt: "2027-01-15T15:59:59.000Z",
        },
        now,
      ),
    ).toEqual({
      campaign: "new_year_early_bird",
      discountPercent: 25,
      endsAt: "2027-01-15T15:59:59.000Z",
    });

    // Unknown campaign falls back to generic seasonal copy
    expect(
      resolveActiveCloudPromo({ campaign: "spring_launch", discountPercent: 15, endsAt: null }, now),
    ).toEqual({
      campaign: "seasonal",
      discountPercent: 15,
      endsAt: null,
    });

    // Expired, invalid date, or invalid percentage returns null
    expect(
      resolveActiveCloudPromo(
        { campaign: "new_year_early_bird", discountPercent: 25, endsAt: "2026-12-28T23:59:59.000Z" },
        now,
      ),
    ).toBeNull();
    expect(
      resolveActiveCloudPromo({ campaign: "early_bird", discountPercent: 25, endsAt: "not-a-date" }, now),
    ).toBeNull();
    expect(resolveActiveCloudPromo({ campaign: "early_bird", discountPercent: 0 }, now)).toBeNull();
    expect(resolveActiveCloudPromo({ campaign: "early_bird", discountPercent: 95 }, now)).toBeNull();
    expect(resolveActiveCloudPromo(null, now)).toBeNull();
    expect(formatCloudPromoEndDate("2027-01-15T15:59:59.000Z", "en-US")).toContain("15");
    expect(formatCloudPromoEndDate("invalid", "en-US")).toBeNull();
  });
});
