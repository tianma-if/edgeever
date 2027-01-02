import type { SiteLocale } from "../i18n";

export const CLOUD_PLANS_API_URL = "https://cloud.edgeever.org/api/v1/plans";

export type CloudPlanCode = "free" | "pro" | "ultra";
export type PaidCloudPlanCode = "pro" | "ultra";
export type CloudCurrency = "CNY" | "USD";
export type PublicPromoCampaign = "new_year_early_bird" | "early_bird" | "seasonal";

export interface CloudPlanPricing {
  USD: { monthlyCents: number; yearlyCents: number };
  CNY: { monthlyCents: number; yearlyCents: number };
}

export interface CloudPlanQuotas {
  storageQuotaBytes: number;
  maxDbBytes: number;
  maxUploadBytes: number;
  maxUsers: number;
  maxActiveDevices: number | null;
  maxApiTokens: number | null;
  backupRetentionDays: number;
  allowPublicSharing: boolean;
  allowCustomDomain: boolean;
  allowExternalObjectStorage: boolean;
}

export interface CloudPlanRateLimits {
  apiDailyRequests: number;
  mcpDailyRequests: number;
}

export interface CloudPlanSnapshot {
  code: CloudPlanCode;
  name: string;
  recommended?: boolean;
  pricing: CloudPlanPricing;
  quotas: CloudPlanQuotas;
  rateLimits?: Partial<CloudPlanRateLimits>;
  includesProSuite: boolean;
}

export interface ActivePublicPromoSnapshot {
  code: string;
  discountPercent: number;
  endsAt: string | null;
  campaign: PublicPromoCampaign;
}

export interface CloudBillingModelSnapshot {
  mode: "annual_pass";
  refundGuaranteeDays: number;
  paymentMethods: readonly string[];
}

export interface CloudPricingSnapshot {
  cloudPlans: CloudPlanSnapshot[];
  recommendedPlan: PaidCloudPlanCode;
  publicPromo: ActivePublicPromoSnapshot | null;
  billingModel: CloudBillingModelSnapshot;
  source: "live" | "fallback";
}

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

export const BASE_CLOUD_PLANS: Record<CloudPlanCode, CloudPlanSnapshot> = {
  free: {
    code: "free",
    name: "Free",
    recommended: false,
    pricing: {
      USD: { monthlyCents: 0, yearlyCents: 0 },
      CNY: { monthlyCents: 0, yearlyCents: 0 },
    },
    quotas: {
      storageQuotaBytes: 150 * MIB,
      maxDbBytes: 30 * MIB,
      maxUploadBytes: 20 * MIB,
      maxUsers: 1,
      maxActiveDevices: 2,
      maxApiTokens: 1,
      backupRetentionDays: 0,
      allowPublicSharing: false,
      allowCustomDomain: false,
      allowExternalObjectStorage: false,
    },
    rateLimits: {
      apiDailyRequests: 5_000,
      mcpDailyRequests: 30,
    },
    includesProSuite: false,
  },
  pro: {
    code: "pro",
    name: "Pro",
    recommended: true,
    pricing: {
      USD: { monthlyCents: 600, yearlyCents: 4800 },
      CNY: { monthlyCents: 1900, yearlyCents: 12800 },
    },
    quotas: {
      storageQuotaBytes: 10 * GIB,
      maxDbBytes: 1 * GIB,
      maxUploadBytes: 1 * GIB,
      maxUsers: 1,
      maxActiveDevices: null,
      maxApiTokens: null,
      backupRetentionDays: 14,
      allowPublicSharing: true,
      allowCustomDomain: false,
      allowExternalObjectStorage: false,
    },
    rateLimits: {
      apiDailyRequests: 50_000,
      mcpDailyRequests: 2_000,
    },
    includesProSuite: false,
  },
  ultra: {
    code: "ultra",
    name: "Ultra",
    recommended: false,
    pricing: {
      USD: { monthlyCents: 1200, yearlyCents: 9600 },
      CNY: { monthlyCents: 3900, yearlyCents: 25800 },
    },
    quotas: {
      storageQuotaBytes: 50 * GIB,
      maxDbBytes: 2 * GIB,
      maxUploadBytes: 1 * GIB,
      maxUsers: 1,
      maxActiveDevices: null,
      maxApiTokens: null,
      backupRetentionDays: 30,
      allowPublicSharing: true,
      allowCustomDomain: true,
      allowExternalObjectStorage: true,
    },
    rateLimits: {
      apiDailyRequests: 200_000,
      mcpDailyRequests: 10_000,
    },
    includesProSuite: true,
  },
};

export const FALLBACK_CLOUD_PRICING_SNAPSHOT: CloudPricingSnapshot = {
  cloudPlans: [BASE_CLOUD_PLANS.free, BASE_CLOUD_PLANS.pro, BASE_CLOUD_PLANS.ultra],
  recommendedPlan: "pro",
  publicPromo: null,
  billingModel: {
    mode: "annual_pass",
    refundGuaranteeDays: 14,
    paymentMethods: ["wechat_pay", "visa", "mastercard", "apple_pay", "google_pay", "paypal"],
  },
  source: "fallback",
};

export function isPromoActiveAt(
  promo: ActivePublicPromoSnapshot | null | undefined,
  nowMs = Date.now(),
): promo is ActivePublicPromoSnapshot {
  if (!promo || typeof promo.discountPercent !== "number") return false;
  if (!Number.isFinite(promo.discountPercent) || promo.discountPercent < 1 || promo.discountPercent > 90) {
    return false;
  }
  if (promo.endsAt) {
    const endsMs = Date.parse(promo.endsAt);
    if (!Number.isFinite(endsMs) || nowMs > endsMs) {
      return false;
    }
  }
  return true;
}

export function normalizeCloudPlansApiPayload(
  raw: unknown,
  nowMs = Date.now(),
): CloudPricingSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.cloudPlans) || record.cloudPlans.length === 0) return null;

  const byCode = new Map<CloudPlanCode, CloudPlanSnapshot>();
  for (const item of record.cloudPlans) {
    if (!item || typeof item !== "object") continue;
    const plan = item as Partial<CloudPlanSnapshot>;
    if (plan.code !== "free" && plan.code !== "pro" && plan.code !== "ultra") continue;
    const usdYearly = plan.pricing?.USD?.yearlyCents;
    const cnyYearly = plan.pricing?.CNY?.yearlyCents;
    if (typeof usdYearly !== "number" || typeof cnyYearly !== "number") continue;

    const base = BASE_CLOUD_PLANS[plan.code];
    byCode.set(plan.code, {
      ...base,
      ...plan,
      pricing: {
        USD: {
          monthlyCents: plan.pricing?.USD?.monthlyCents ?? base.pricing.USD.monthlyCents,
          yearlyCents: usdYearly,
        },
        CNY: {
          monthlyCents: plan.pricing?.CNY?.monthlyCents ?? base.pricing.CNY.monthlyCents,
          yearlyCents: cnyYearly,
        },
      },
      quotas: {
        ...base.quotas,
        ...plan.quotas,
      },
      rateLimits: {
        ...base.rateLimits,
        ...plan.rateLimits,
      },
    });
  }

  if (!byCode.has("pro") || !byCode.has("ultra")) return null;

  const rawRecommended = record.recommendedPlan;
  const planMarkedRecommended = [...byCode.values()].find(
    (p) => (p.code === "pro" || p.code === "ultra") && p.recommended === true,
  )?.code as PaidCloudPlanCode | undefined;
  const recommendedPlan: PaidCloudPlanCode =
    rawRecommended === "pro" || rawRecommended === "ultra"
      ? rawRecommended
      : (planMarkedRecommended ?? FALLBACK_CLOUD_PRICING_SNAPSHOT.recommendedPlan);

  const rawPromo = record.publicPromo as ActivePublicPromoSnapshot | null | undefined;
  const promoCampaign: PublicPromoCampaign =
    rawPromo?.campaign === "early_bird" || rawPromo?.campaign === "seasonal"
      ? rawPromo.campaign
      : "new_year_early_bird";
  const publicPromo: ActivePublicPromoSnapshot | null = isPromoActiveAt(rawPromo, nowMs)
    ? {
        code: String(rawPromo.code || ""),
        discountPercent: Math.round(rawPromo.discountPercent),
        endsAt: typeof rawPromo.endsAt === "string" && rawPromo.endsAt.trim() ? rawPromo.endsAt.trim() : null,
        campaign: promoCampaign,
      }
    : null;

  const rawBillingModel = record.billingModel as Partial<CloudBillingModelSnapshot> | undefined;
  const billingModel: CloudBillingModelSnapshot = {
    mode: "annual_pass",
    refundGuaranteeDays:
      typeof rawBillingModel?.refundGuaranteeDays === "number" && rawBillingModel.refundGuaranteeDays > 0
        ? rawBillingModel.refundGuaranteeDays
        : FALLBACK_CLOUD_PRICING_SNAPSHOT.billingModel.refundGuaranteeDays,
    paymentMethods:
      Array.isArray(rawBillingModel?.paymentMethods) && rawBillingModel.paymentMethods.length > 0
        ? rawBillingModel.paymentMethods.map(String)
        : FALLBACK_CLOUD_PRICING_SNAPSHOT.billingModel.paymentMethods,
  };

  return {
    cloudPlans: [
      { ...(byCode.get("free") ?? BASE_CLOUD_PLANS.free), recommended: false },
      { ...byCode.get("pro")!, recommended: recommendedPlan === "pro" },
      { ...byCode.get("ultra")!, recommended: recommendedPlan === "ultra" },
    ],
    recommendedPlan,
    publicPromo,
    billingModel,
    source: "live",
  };
}

let cachedBuildSnapshotPromise: Promise<CloudPricingSnapshot> | null = null;

export async function getCloudPricingSnapshot(): Promise<CloudPricingSnapshot> {
  if (typeof process !== "undefined" && process.env?.EDGEEVER_SITE_OFFLINE_PRICING === "1") {
    return FALLBACK_CLOUD_PRICING_SNAPSHOT;
  }
  if (!cachedBuildSnapshotPromise) {
    cachedBuildSnapshotPromise = (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(CLOUD_PLANS_API_URL, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) return FALLBACK_CLOUD_PRICING_SNAPSHOT;
        const json = await res.json();
        return normalizeCloudPlansApiPayload(json) ?? FALLBACK_CLOUD_PRICING_SNAPSHOT;
      } catch {
        return FALLBACK_CLOUD_PRICING_SNAPSHOT;
      }
    })();
  }
  return cachedBuildSnapshotPromise;
}

export function getPlanFromSnapshot(
  snapshot: CloudPricingSnapshot,
  code: CloudPlanCode,
): CloudPlanSnapshot {
  return snapshot.cloudPlans.find((p) => p.code === code) ?? BASE_CLOUD_PLANS[code];
}

export function formatPriceAmount(cents: number): string {
  const rounded = Math.round(cents);
  if (rounded % 100 === 0) return String(rounded / 100);
  if (rounded % 10 === 0) return (rounded / 100).toFixed(1);
  return (rounded / 100).toFixed(2);
}

export function formatMonthlyAmount(yearlyCents: number): string {
  const monthlyTenths = Math.round((yearlyCents / 100 / 12) * 10);
  if (monthlyTenths % 10 === 0) return String(monthlyTenths / 10);
  return (monthlyTenths / 10).toFixed(1);
}

export interface ComputedPlanPrice {
  currency: CloudCurrency;
  symbol: "¥" | "$";
  originalCents: number;
  currentCents: number;
  hasDiscount: boolean;
  discountPercent: number;
  currentFormatted: string;
  originalFormatted: string;
  monthlyFormatted: string;
}

export function computeEffectivePlanPrice(
  plan: CloudPlanSnapshot,
  currency: CloudCurrency,
  promo: ActivePublicPromoSnapshot | null,
): ComputedPlanPrice {
  const symbol: "¥" | "$" = currency === "CNY" ? "¥" : "$";
  const originalCents = plan.pricing[currency].yearlyCents;
  const activePromo = isPromoActiveAt(promo) ? promo : null;
  const discountPercent = activePromo ? activePromo.discountPercent : 0;
  const currentCents = activePromo
    ? Math.round((originalCents * (100 - activePromo.discountPercent)) / 100)
    : originalCents;

  return {
    currency,
    symbol,
    originalCents,
    currentCents,
    hasDiscount: Boolean(activePromo && currentCents < originalCents),
    discountPercent,
    currentFormatted: `${symbol}${formatPriceAmount(currentCents)}`,
    originalFormatted: `${symbol}${formatPriceAmount(originalCents)}`,
    monthlyFormatted: `${symbol}${formatMonthlyAmount(currentCents)}`,
  };
}

export function formatZhDiscountText(discountPercent: number): string {
  const remain = 100 - discountPercent;
  if (remain > 0 && remain < 100 && remain % 10 === 0) {
    return `${remain / 10} 折`;
  }
  if (remain > 0 && remain < 100 && remain % 5 === 0) {
    return `${remain} 折`;
  }
  return `立省 ${discountPercent}%`;
}

export function formatPromoDate(endsAt: string | null, locale: "zh-CN" | "en-US"): string {
  if (!endsAt) return "";
  const ms = Date.parse(endsAt);
  if (!Number.isFinite(ms)) return "";
  const date = new Date(ms);
  if (locale === "zh-CN") {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
    return parts.replace(/-/g, "\u2011");
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatPromoTag(
  promo: ActivePublicPromoSnapshot | null,
  locale: SiteLocale,
): string {
  if (!isPromoActiveAt(promo)) return "";
  const pct = promo.discountPercent;
  const isNewYear = promo.campaign === "new_year_early_bird";
  const isEarlyBird = promo.campaign === "early_bird";

  switch (locale) {
    case "zh-CN": {
      const zhDisc = formatZhDiscountText(pct);
      if (isNewYear) return `新年早鸟 ${zhDisc}`;
      if (isEarlyBird) return `早鸟特惠 ${zhDisc}`;
      return `限时特惠 ${zhDisc}`;
    }
    case "zh-TW": {
      const zhDisc = formatZhDiscountText(pct);
      if (isNewYear) return `新年早鳥 ${zhDisc}`;
      if (isEarlyBird) return `早鳥優惠 ${zhDisc}`;
      return `限時優惠 ${zhDisc}`;
    }
    case "en-US":
      return isNewYear
        ? `New Year · ${pct}% off`
        : isEarlyBird
          ? `Early-Bird · ${pct}% off`
          : `Limited Offer · ${pct}% off`;
    case "es":
      return isNewYear ? `Año Nuevo · -${pct}%` : `Oferta · -${pct}%`;
    case "de":
      return isNewYear ? `Neujahr · ${pct} % Rabatt` : `Angebot · -${pct} %`;
    case "fr":
      return isNewYear ? `Nouvel An · -${pct} %` : `Offre · -${pct} %`;
    case "ja":
      return isNewYear ? `新年早割 ${pct}% OFF` : `期間限定 ${pct}% OFF`;
    case "pl":
      return isNewYear ? `Nowy Rok · -${pct}%` : `Promocja · -${pct}%`;
    case "ru":
      return isNewYear ? `Новый год · -${pct}%` : `Скидка -${pct}%`;
  }
}

export function formatPricingSubCopy(
  plan: CloudPlanSnapshot,
  locale: "zh-CN" | "en-US",
  promo: ActivePublicPromoSnapshot | null,
): string {
  const activePromo = isPromoActiveAt(promo) ? promo : null;
  if (locale === "zh-CN") {
    const cny = computeEffectivePlanPrice(plan, "CNY", activePromo);
    const usd = computeEffectivePlanPrice(plan, "USD", activePromo);
    if (activePromo) {
      const zhDisc = formatZhDiscountText(activePromo.discountPercent);
      const endLabel = formatPromoDate(activePromo.endsAt, "zh-CN");
      const promoPart = endLabel ? `结算自动 ${zhDisc}（至 ${endLabel}）` : `结算自动 ${zhDisc}`;
      return `折合 ${cny.monthlyFormatted}/月 · ${promoPart} · 海外 ${usd.currentFormatted}/年（原价 ${usd.originalFormatted}）`;
    }
    return `折合 ${cny.monthlyFormatted}/月 · 一次性按年买断不自动续费 · 海外 ${usd.currentFormatted}/年`;
  }

  const usd = computeEffectivePlanPrice(plan, "USD", activePromo);
  if (activePromo) {
    const endLabel = formatPromoDate(activePromo.endsAt, "en-US");
    const promoPart = endLabel
      ? `Auto-applied through ${endLabel} (reg. ${usd.originalFormatted}/yr)`
      : `Auto-applied ${activePromo.discountPercent}% off (reg. ${usd.originalFormatted}/yr)`;
    return `${usd.monthlyFormatted}/mo equivalent · ${promoPart} · No auto-renewal`;
  }
  return `${usd.monthlyFormatted}/mo equivalent · One-time 1-year pass · No auto-renewal`;
}

export function formatPaidPlanCta(
  planName: string,
  locale: "zh-CN" | "en-US",
  promo: ActivePublicPromoSnapshot | null,
): string {
  const hasPromo = isPromoActiveAt(promo);
  if (locale === "zh-CN") {
    return hasPromo ? `早鸟价开通 ${planName}` : `开通 ${planName}（1 年）`;
  }
  return hasPromo ? `Get ${planName} Early-Bird` : `Get ${planName} (1 Year)`;
}

export function buildPricingMetaDescription(
  locale: "zh-CN" | "en-US",
  snapshot: CloudPricingSnapshot,
): string {
  const pro = getPlanFromSnapshot(snapshot, "pro");
  const ultra = getPlanFromSnapshot(snapshot, "ultra");
  const activePromo = isPromoActiveAt(snapshot.publicPromo) ? snapshot.publicPromo : null;

  if (locale === "zh-CN") {
    const proCny = computeEffectivePlanPrice(pro, "CNY", activePromo);
    const ultraCny = computeEffectivePlanPrice(ultra, "CNY", activePromo);
    const promoSummary = activePromo
      ? `${formatPromoTag(activePromo, "zh-CN")}${activePromo.endsAt ? `（至 ${formatPromoDate(activePromo.endsAt, "zh-CN").replace(/\u2011/g, "-")}）` : ""}Pro ${proCny.currentFormatted}/年（原价 ${proCny.originalFormatted}）、Ultra ${ultraCny.currentFormatted}/年（原价 ${ultraCny.originalFormatted}）`
      : `Pro ${proCny.currentFormatted}/年、Ultra ${ultraCny.currentFormatted}/年`;
    return `EdgeEver 开源自托管 100% 免费，官方托管云现已正式上线：新用户享永久 Free 免费版（150 MiB 存储、支持 2 台设备同时在线），${promoSummary}，付费方案不限设备同步，一次性按年买断不自动续费，14 天无理由全额退款。`;
  }

  const proUsd = computeEffectivePlanPrice(pro, "USD", activePromo);
  const ultraUsd = computeEffectivePlanPrice(ultra, "USD", activePromo);
  const promoSummary = activePromo
    ? `${formatPromoTag(activePromo, "en-US")}${activePromo.endsAt ? ` (through ${formatPromoDate(activePromo.endsAt, "en-US")})` : ""}—Pro ${proUsd.currentFormatted}/year (reg. ${proUsd.originalFormatted}) and Ultra ${ultraUsd.currentFormatted}/year (reg. ${ultraUsd.originalFormatted})`
    : `Pro ${proUsd.currentFormatted}/year and Ultra ${ultraUsd.currentFormatted}/year`;
  return `Transparent pricing for EdgeEver Cloud managed hosting: permanent Free tier (150 MiB storage), ${promoSummary}, one-time annual pass with no auto-renewal, 14-day full refund guarantee, and 100% free open-source self-hosting.`;
}
