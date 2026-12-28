import { useEffect, useState } from "react";
import { Cloud, ExternalLink, UserRound } from "lucide-react";
import type { AuthUser, CloudInstanceInfo } from "@edgeever/shared";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { resolveAvatarInitials, resolveSafeAvatarUrl } from "@/lib/avatar";
import { handleCloudBillingLinkClick } from "@/lib/cloud-billing-handoff";
import {
  computeTrialDaysRemaining,
  formatCloudPromoEndDate,
  getCloudTierBadgeClassName,
  isMobileAppShell,
  resolveActiveCloudPromo,
  resolveBillingLink,
  resolveCloudTierKind,
} from "@/lib/cloud-tier";
import { cn } from "@/lib/utils";
import {
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
  SETTINGS_STATUS_BADGE_CLASSNAME,
} from "./settings-ui";

const formatStorageBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx >= 3 ? 2 : idx >= 2 ? 1 : 0;
  return `${value.toFixed(decimals)} ${units[idx]}`;
};

export const AccountInfoCard = ({
  user,
  cloud = null,
  storageQuotaBytes = null,
  storageUsedBytes = null,
  readOnly = false,
  isLoggingOut,
  onLogout,
}: {
  user: AuthUser | null;
  cloud?: CloudInstanceInfo | null;
  storageQuotaBytes?: number | null;
  storageUsedBytes?: number | null;
  readOnly?: boolean;
  isLoggingOut: boolean;
  onLogout: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const avatarUrl = resolveSafeAvatarUrl(user?.avatarUrl);
  const avatarInitials = resolveAvatarInitials(user);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  const desktopClient = typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable === true;
  const mobileShell = isMobileAppShell();
  const instanceUrl = desktopClient
    ? getConfiguredDesktopApiBaseUrl()
    : typeof window !== "undefined" ? window.location.origin : "";
  const billingLink = mobileShell ? null : resolveBillingLink(cloud?.billingUrl, desktopClient);
  const cloudTier = resolveCloudTierKind(cloud);
  const tierLabel = cloudTier === "trial"
    ? t("accountInfo.cloudTrial")
    : cloudTier === "ultra"
      ? t("accountInfo.cloudPlans.ultra")
      : cloudTier === "pro"
        ? t("accountInfo.cloudPlans.pro")
        : cloudTier === "free"
          ? t("accountInfo.cloudPlans.free")
          : null;
  const billingCtaLabel = cloudTier === "trial" || cloudTier === "free"
    ? t("accountInfo.cloudUpgrade")
    : t("accountInfo.cloudBilling");
  const isUpgradeCta = cloudTier === "trial" || cloudTier === "free";
  const trialDaysRemaining = cloudTier === "trial" ? computeTrialDaysRemaining(cloud?.trialEndsAt) : null;
  const activeCloudPromo = billingLink ? resolveActiveCloudPromo(cloud?.promo) : null;
  const promoCampaignLabel = activeCloudPromo
    ? t(`accountInfo.cloudPromo.campaigns.${activeCloudPromo.campaign}`)
    : null;
  const promoDiscountLabel = activeCloudPromo
    ? t("accountInfo.cloudPromo.discountBadge", { percent: activeCloudPromo.discountPercent })
    : null;
  const promoEndDateLabel = activeCloudPromo
    ? formatCloudPromoEndDate(activeCloudPromo.endsAt, i18n.language)
    : null;
  const promoTooltip = activeCloudPromo && promoCampaignLabel && promoDiscountLabel
    ? promoEndDateLabel
      ? `${promoCampaignLabel} · ${promoDiscountLabel} · ${t("accountInfo.cloudPromo.until", { date: promoEndDateLabel })}`
      : `${promoCampaignLabel} · ${promoDiscountLabel}`
    : undefined;
  const showInstanceUrl = Boolean(instanceUrl && !cloud);
  const accountHandle = user?.username.includes("@") ? user.username : `@${user?.username ?? ""}`;

  if (!user) return null;

  return (
    <Card className="w-full min-w-0 overflow-hidden shadow-none">
      <CardHeader className={cn(SETTINGS_CARD_HEADER_CLASSNAME, "pb-3")}>
        <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
          <UserRound className={SETTINGS_CARD_ICON_CLASSNAME} />
          {t("accountInfo.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4">
          <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-slate-700 ring-1 ring-slate-200/80 dark:ring-slate-700/80">
              {avatarUrl && !avatarFailed ? (
                <img
                  src={avatarUrl}
                  alt={user.displayName || user.username}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                  onError={() => setAvatarFailed(true)}
                />
              ) : avatarInitials ? (
                <span
                  data-avatar-initials="true"
                  aria-hidden="true"
                  className="flex h-full w-full select-none items-center justify-center bg-gradient-to-b from-[#f1f3f6] to-[#e4e8ee] text-sm font-semibold tracking-tight text-[#2a3037] dark:from-[#3d444d] dark:to-[#2a3037] dark:text-slate-100"
                >
                  {avatarInitials}
                </span>
              ) : (
                <UserRound className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-medium text-slate-900">
                  {user.displayName || user.username}
                </p>
                {!cloud ? (
                  <span className={cn(SETTINGS_STATUS_BADGE_CLASSNAME, "border border-slate-200/80 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300")}>
                    {t(`users.roles.${user.role}`)}
                  </span>
                ) : null}
              </div>
              <p className="truncate text-xs text-slate-500">
                {accountHandle}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            disabled={isLoggingOut}
            onClick={onLogout}
          >
            {isLoggingOut ? t("session.loggingOut") : t("session.logout")}
          </Button>
        </div>

        {cloud && cloudTier ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/30">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span
                data-cloud-edition-badge="true"
                className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-100"
              >
                <Cloud className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>{cloud.name}</span>
              </span>
              {tierLabel ? (
                <span
                  data-cloud-tier-badge="true"
                  data-cloud-tier={cloudTier}
                  className={cn(SETTINGS_STATUS_BADGE_CLASSNAME, getCloudTierBadgeClassName(cloudTier))}
                >
                  {tierLabel}
                </span>
              ) : null}
              {trialDaysRemaining !== null ? (
                <span className="text-xs text-slate-500">
                  {t("accountInfo.cloudTrialDaysLeft", { days: trialDaysRemaining })}
                </span>
              ) : null}
              {activeCloudPromo && promoCampaignLabel && promoDiscountLabel ? (
                <span
                  data-cloud-promo-badge="true"
                  title={promoTooltip}
                  className={cn(
                    SETTINGS_STATUS_BADGE_CLASSNAME,
                    "border border-[#2a3037] bg-[#2a3037] text-white dark:border-slate-100 dark:bg-slate-100 dark:text-[#181a1d]",
                  )}
                >
                  {promoCampaignLabel} · {promoDiscountLabel}
                </span>
              ) : null}
            </div>
            {billingLink ? (
              <a
                href={billingLink.href}
                target={billingLink.openInNewTab ? "_blank" : undefined}
                rel={billingLink.openInNewTab ? "noopener noreferrer" : undefined}
                onClick={(event) => handleCloudBillingLinkClick(event, billingLink)}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:ring-offset-2",
                  isUpgradeCta
                    ? "bg-primary/90 text-primary-foreground hover:bg-primary"
                    : "border border-slate-200 bg-card text-slate-700 hover:bg-slate-50 hover:text-slate-950 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800",
                )}
              >
                <span>{billingCtaLabel}</span>
                {billingLink.openInNewTab ? (
                  <ExternalLink
                    className={cn("h-3 w-3 shrink-0", isUpgradeCta ? "text-primary-foreground/80" : "text-slate-400")}
                    aria-hidden="true"
                  />
                ) : null}
              </a>
            ) : null}
          </div>
        ) : null}

        {storageQuotaBytes && storageQuotaBytes > 0 ? (() => {
          const used = Math.max(0, storageUsedBytes ?? 0);
          const pct = Math.min(100, Math.round((used / storageQuotaBytes) * 100));
          const isFull = used >= storageQuotaBytes;
          const isNearFull = !isFull && pct >= 85;
          return (
            <div className="space-y-1.5 border-t border-slate-100 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {t("accountInfo.storageUsage")}
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {formatStorageBytes(used)} / {formatStorageBytes(storageQuotaBytes)} ({pct}%)
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    isFull
                      ? "bg-rose-600 dark:bg-rose-500"
                      : isNearFull
                        ? "bg-amber-500 dark:bg-amber-400"
                        : "bg-[#2a3037] dark:bg-slate-300",
                  )}
                  style={{ width: `${pct}%` }}
                />
              </div>
              {isFull ? (
                <p className="text-xs text-rose-600 dark:text-rose-400" role="status">
                  {t("accountInfo.storageQuotaExceeded")}
                </p>
              ) : isNearFull ? (
                <p className="text-xs text-amber-700 dark:text-amber-300" role="status">
                  {t("accountInfo.storageQuotaNearLimit")}
                </p>
              ) : null}
            </div>
          );
        })() : null}

        {readOnly ? (
          <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs leading-5 text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300" role="status">
            {t("accountInfo.instanceReadOnlyNotice")}
          </div>
        ) : null}

        {showInstanceUrl ? (
          <div className="space-y-1 border-t border-slate-100 px-4 py-3 text-xs leading-5 text-slate-500 dark:border-slate-800">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span>{t("session.currentInstance")}</span>
              <span className="break-all font-mono text-slate-700">{instanceUrl}</span>
            </div>
            {desktopClient ? (
              <p>{t("session.signOutDescription")}</p>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};
