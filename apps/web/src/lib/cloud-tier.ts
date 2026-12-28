import type { CloudInstanceInfo, CloudPromoCampaign, CloudPromoInfo } from "@edgeever/shared";

export type CloudTierKind = "trial" | "free" | "pro" | "ultra" | "cloud";

export type ResolvedCloudPromo = {
  campaign: CloudPromoCampaign;
  discountPercent: number;
  endsAt: string | null;
};

export const resolveActiveCloudPromo = (
  promo: CloudPromoInfo | null | undefined,
  nowMs: number = Date.now(),
): ResolvedCloudPromo | null => {
  if (!promo) return null;
  const discountPercent = Math.trunc(promo.discountPercent);
  if (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 90) {
    return null;
  }
  const rawEndsAt = promo.endsAt?.trim() || null;
  if (rawEndsAt) {
    const endsMs = Date.parse(rawEndsAt);
    if (!Number.isFinite(endsMs) || nowMs > endsMs) {
      return null;
    }
  }
  const rawCampaign = promo.campaign?.trim().toLowerCase();
  const campaign: CloudPromoCampaign =
    rawCampaign === "new_year_early_bird" || rawCampaign === "early_bird" || rawCampaign === "seasonal"
      ? rawCampaign
      : "seasonal";
  return {
    campaign,
    discountPercent,
    endsAt: rawEndsAt,
  };
};

export const formatCloudPromoEndDate = (
  endsAt: string | null | undefined,
  locale?: string,
): string | null => {
  const trimmed = endsAt?.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  try {
    return new Intl.DateTimeFormat(locale || undefined, {
      month: "short",
      day: "numeric",
    }).format(new Date(parsed));
  } catch {
    return new Date(parsed).toISOString().slice(5, 10);
  }
};

export const resolveCloudTierKind = (
  cloud: CloudInstanceInfo | null | undefined,
): CloudTierKind | null => {
  if (!cloud) return null;
  if (cloud.isTrial) return "trial";
  const normalized = cloud.planCode?.trim().toLowerCase();
  if (normalized === "ultra") return "ultra";
  if (normalized === "pro") return "pro";
  if (normalized === "free") return "free";
  return "cloud";
};

export const getCloudTierBadgeClassName = (tier: CloudTierKind): string => {
  switch (tier) {
    case "ultra":
      return "border border-[#2a3037] bg-[#2a3037] text-white dark:border-slate-100 dark:bg-slate-100 dark:text-[#181a1d]";
    case "pro":
      return "border border-slate-300/90 bg-slate-200/80 text-slate-800 dark:border-slate-600/80 dark:bg-slate-700/80 dark:text-slate-100";
    case "trial":
    case "free":
      return "border border-slate-200/90 bg-card text-slate-500 dark:border-slate-700/80 dark:bg-transparent dark:text-slate-400";
    default:
      return "border border-slate-200/90 bg-slate-100/90 text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300";
  }
};

export const computeTrialDaysRemaining = (
  trialEndsAt: string | null | undefined,
  nowMs: number = Date.now(),
): number | null => {
  const trimmed = trialEndsAt?.trim();
  if (!trimmed) return null;
  const endMs = Date.parse(trimmed);
  if (!Number.isFinite(endMs)) return null;
  return Math.max(0, Math.ceil((endMs - nowMs) / (24 * 60 * 60 * 1000)));
};

export const isMobileAppShell = (): boolean => {
  if (typeof window === "undefined") return false;
  const win = window as Window & { Capacitor?: unknown; ReactNativeWebView?: unknown };
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  return Boolean(win.Capacitor || win.ReactNativeWebView || /EdgeEverMobile/i.test(ua));
};

export const resolveBillingLink = (
  billingUrl: string | null | undefined,
  desktopClient: boolean,
): { href: string; openInNewTab: boolean } | null => {
  const trimmed = billingUrl?.trim();
  if (!trimmed) return null;
  if (desktopClient || typeof window === "undefined") {
    return { href: trimmed, openInNewTab: true };
  }
  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (parsed.origin === window.location.origin) {
      return { href: `${parsed.pathname}${parsed.search}${parsed.hash}`, openInNewTab: false };
    }
    return { href: parsed.toString(), openInNewTab: true };
  } catch {
    return { href: trimmed, openInNewTab: true };
  }
};
