import { useEffect, useState } from "react";
import { Cloud, ExternalLink, UserRound } from "lucide-react";
import type { AuthUser, CloudInstanceInfo } from "@edgeever/shared";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { resolveAvatarInitials, resolveSafeAvatarUrl } from "@/lib/avatar";
import {
  computeTrialDaysRemaining,
  getCloudTierBadgeClassName,
  isMobileAppShell,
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

export const AccountInfoCard = ({ user, cloud = null, isLoggingOut, onLogout }: {
  user: AuthUser | null;
  cloud?: CloudInstanceInfo | null;
  isLoggingOut: boolean;
  onLogout: () => void;
}) => {
  const { t } = useTranslation();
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
  const showInstanceUrl = Boolean(instanceUrl && (!cloud || desktopClient));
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
            </div>
            {billingLink ? (
              <a
                href={billingLink.href}
                target={billingLink.openInNewTab ? "_blank" : undefined}
                rel={billingLink.openInNewTab ? "noopener noreferrer" : undefined}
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
