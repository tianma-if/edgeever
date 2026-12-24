import { useEffect, useState } from "react";
import { Cloud, ExternalLink, UserRound } from "lucide-react";
import type { AuthUser, CloudInstanceInfo } from "@edgeever/shared";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { getCloudTierBadgeClassName, isMobileAppShell, resolveCloudTierKind } from "@/lib/cloud-tier";
import { cn } from "@/lib/utils";
import {
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
} from "./settings-ui";

const resolveBillingLink = (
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

const resolveSafeAvatarUrl = (raw?: string | null): string | null => {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
};

export const AccountInfoCard = ({ user, cloud = null, isLoggingOut, onLogout }: {
  user: AuthUser | null;
  cloud?: CloudInstanceInfo | null;
  isLoggingOut: boolean;
  onLogout: () => void;
}) => {
  const { t } = useTranslation();
  const avatarUrl = resolveSafeAvatarUrl(user?.avatarUrl);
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

  if (!user) return null;

  return (
    <Card className="w-full min-w-0 overflow-hidden shadow-none">
      <CardHeader className={cn(SETTINGS_CARD_HEADER_CLASSNAME, "flex-row flex-wrap items-center justify-between gap-2 space-y-0")}>
        <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
          <UserRound className={SETTINGS_CARD_ICON_CLASSNAME} />
          {t("accountInfo.title")}
        </CardTitle>
        {cloud && cloudTier ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              data-cloud-edition-badge="true"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100/90 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Cloud className="h-3 w-3 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span>{cloud.name}</span>
            </span>
            {tierLabel ? (
              <span
                data-cloud-tier-badge="true"
                data-cloud-tier={cloudTier}
                className={cn(
                  "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-none",
                  getCloudTierBadgeClassName(cloudTier),
                )}
              >
                {tierLabel}
              </span>
            ) : null}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-3 p-4 pt-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-slate-700">
              {avatarUrl && !avatarFailed ? (
                <img
                  src={avatarUrl}
                  alt={user.displayName || user.username}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <UserRound className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-medium text-slate-900">
                  {user.displayName || user.username}
                </p>
                <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {t(`users.roles.${user.role}`)}
                </span>
              </div>
              <p className="truncate text-xs text-slate-500">
                @{user.username}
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
        {(cloud || instanceUrl) && (
          <div className="space-y-2 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">
            {cloud && cloudTier ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span>{t("accountInfo.cloudService")}</span>
                  <span className="font-medium text-slate-700">{cloud.name}</span>
                  {tierLabel ? (
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-none",
                        getCloudTierBadgeClassName(cloudTier),
                      )}
                    >
                      {tierLabel}
                    </span>
                  ) : null}
                </div>
                {billingLink ? (
                  <a
                    href={billingLink.href}
                    target={billingLink.openInNewTab ? "_blank" : undefined}
                    rel={billingLink.openInNewTab ? "noopener noreferrer" : undefined}
                    className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-card px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <span>{billingCtaLabel}</span>
                    {billingLink.openInNewTab ? <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" /> : null}
                  </a>
                ) : null}
              </div>
            ) : null}
            {instanceUrl ? (
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span>{t("session.currentInstance")}</span>
                  <span className="break-all font-mono text-slate-700">{instanceUrl}</span>
                </div>
                <p>
                  {desktopClient
                    ? t("session.signOutDescription")
                    : t("session.webSignOutDescription")}
                </p>
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
