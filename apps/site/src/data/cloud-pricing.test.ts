import { describe, expect, test } from "bun:test";
import {
  BASE_CLOUD_PLANS,
  FALLBACK_CLOUD_PRICING_SNAPSHOT,
  buildPricingMetaDescription,
  computeEffectivePlanPrice,
  formatMonthlyAmount,
  formatPaidPlanCta,
  formatPriceAmount,
  formatPricingSubCopy,
  formatPromoTag,
  normalizeCloudPlansApiPayload,
} from "./cloud-pricing";

describe("cloud-pricing site helper", () => {
  test("normalizes live /api/v1/plans payload with active promo and recommended plan", () => {
    const nowMs = Date.parse("2027-01-01T00:00:00.000Z");
    const payload = {
      cloudPlans: Object.values(BASE_CLOUD_PLANS),
      recommendedPlan: "pro",
      publicPromo: {
        code: "NEWYEAR2027",
        discountPercent: 25,
        endsAt: "2027-01-15T23:59:59+08:00",
        campaign: "new_year_early_bird",
      },
    };

    const snapshot = normalizeCloudPlansApiPayload(payload, nowMs);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.source).toBe("live");
    expect(snapshot!.recommendedPlan).toBe("pro");
    expect(snapshot!.publicPromo?.discountPercent).toBe(25);

    const proCny = computeEffectivePlanPrice(snapshot!.cloudPlans[1]!, "CNY", snapshot!.publicPromo);
    const ultraCny = computeEffectivePlanPrice(snapshot!.cloudPlans[2]!, "CNY", snapshot!.publicPromo);
    expect(proCny.currentFormatted).toBe("¥96");
    expect(proCny.originalFormatted).toBe("¥128");
    expect(proCny.monthlyFormatted).toBe("¥8");
    expect(ultraCny.currentFormatted).toBe("¥193.5");
    expect(ultraCny.originalFormatted).toBe("¥258");
    expect(ultraCny.monthlyFormatted).toBe("¥16.1");

    expect(formatPromoTag(snapshot!.publicPromo, "zh-CN")).toBe("新年早鸟 75 折");
    expect(formatPromoTag(snapshot!.publicPromo, "en-US")).toBe("New Year · 25% off");
    expect(formatPaidPlanCta("Pro", "zh-CN", snapshot!.publicPromo)).toBe("早鸟价开通 Pro");
    expect(formatPricingSubCopy(snapshot!.cloudPlans[1]!, "zh-CN", snapshot!.publicPromo)).toContain("折合 ¥8/月");
    expect(buildPricingMetaDescription("zh-CN", snapshot!)).toContain("¥96/年（原价 ¥128）");
  });

  test("automatically strips expired promo and falls back to regular pricing", () => {
    const afterEndMs = Date.parse("2027-01-16T00:00:00+08:00");
    const payload = {
      cloudPlans: Object.values(BASE_CLOUD_PLANS),
      recommendedPlan: "ultra",
      publicPromo: {
        code: "NEWYEAR2027",
        discountPercent: 25,
        endsAt: "2027-01-15T23:59:59+08:00",
        campaign: "new_year_early_bird",
      },
    };

    const snapshot = normalizeCloudPlansApiPayload(payload, afterEndMs);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.recommendedPlan).toBe("ultra");
    expect(snapshot!.publicPromo).toBeNull();

    const proCny = computeEffectivePlanPrice(snapshot!.cloudPlans[1]!, "CNY", snapshot!.publicPromo);
    expect(proCny.hasDiscount).toBe(false);
    expect(proCny.currentFormatted).toBe("¥128");
    expect(formatPromoTag(snapshot!.publicPromo, "zh-CN")).toBe("");
    expect(formatPaidPlanCta("Pro", "zh-CN", snapshot!.publicPromo)).toBe("开通 Pro（1 年）");
    expect(buildPricingMetaDescription("en-US", FALLBACK_CLOUD_PRICING_SNAPSHOT)).toContain("Pro $48/year and Ultra $96/year");
  });

  test("formats prices and monthly equivalents identically to billing page", () => {
    expect(formatPriceAmount(9600)).toBe("96");
    expect(formatPriceAmount(19350)).toBe("193.5");
    expect(formatMonthlyAmount(9600)).toBe("8");
    expect(formatMonthlyAmount(19350)).toBe("16.1");
    expect(formatMonthlyAmount(3600)).toBe("3");
    expect(formatMonthlyAmount(7200)).toBe("6");
  });
});
