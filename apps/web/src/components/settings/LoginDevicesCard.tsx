import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Laptop, MonitorSmartphone, Pencil, Smartphone, Tablet, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
  SETTINGS_STATUS_BADGE_CLASSNAME,
} from "./settings-ui";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { LoginSessionRevokeDialog, type LoginSessionRevokeTarget } from "./LoginSessionRevokeDialog";

interface LoginDevicesCardProps {
  authRequired: boolean;
}

type DeviceKind = "mobile" | "tablet" | "desktop" | "unknownDevice";

const describeUserAgent = (userAgent: string | null) => {
  if (!userAgent) return { deviceKind: "unknownDevice" as const, os: "", browser: "" };

  const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(userAgent) || (/Android/i.test(userAgent) && !/Mobile/i.test(userAgent));
  const isMobile = !isTablet && /Mobile|iPhone|iPod|Android|IEMobile|Opera Mini|okhttp/i.test(userAgent);
  const deviceKind: DeviceKind = isTablet ? "tablet" : isMobile ? "mobile" : "desktop";
  const os = /Windows NT/i.test(userAgent)
    ? "Windows"
    : /iPad|iPhone|iPod/i.test(userAgent)
      ? "iOS"
      : /Android/i.test(userAgent)
        ? "Android"
        : /Mac OS X|Macintosh/i.test(userAgent)
          ? "macOS"
          : /CrOS/i.test(userAgent)
            ? "ChromeOS"
            : /Linux/i.test(userAgent)
              ? "Linux"
              : "";
  const browser = /EdgeEver|okhttp/i.test(userAgent)
    ? "EdgeEver"
    : /EdgA?\//i.test(userAgent)
    ? "Edge"
    : /OPR\//i.test(userAgent)
      ? "Opera"
      : /CriOS|Chrome\//i.test(userAgent)
        ? "Chrome"
        : /FxiOS|Firefox\//i.test(userAgent)
          ? "Firefox"
          : /Safari\//i.test(userAgent)
            ? "Safari"
            : "";

  return { deviceKind, os, browser };
};

const getDeviceIcon = (deviceKind: DeviceKind) => {
  if (deviceKind === "mobile") return Smartphone;
  if (deviceKind === "tablet") return Tablet;
  if (deviceKind === "desktop") return Laptop;
  return MonitorSmartphone;
};

const formatSessionTime = (value: string, locale: string, compact = false) => {
  const date = new Date(value);
  const sameYear = compact && date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(locale, {
    ...(sameYear ? {} : { year: "numeric" }),
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

export const LoginDevicesCard = ({ authRequired }: LoginDevicesCardProps) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [revokeTarget, setRevokeTarget] = useState<LoginSessionRevokeTarget | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const sessionsQuery = useQuery({
    queryKey: ["auth", "sessions"],
    queryFn: api.listLoginDeviceSessions,
    enabled: authRequired,
  });
  const revokeMutation = useMutation({
    mutationFn: (target: LoginSessionRevokeTarget) =>
      target.type === "others"
        ? api.revokeOtherLoginDeviceSessions()
        : api.revokeLoginDeviceSession(target.sessionId),
    onSuccess: async () => {
      setRevokeTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["auth", "sessions"] });
    },
  });
  const labelMutation = useMutation({
    mutationFn: ({ sessionId, label }: { sessionId: string; label: string | null }) =>
      api.updateLoginDeviceSession(sessionId, { label }),
    onSuccess: async () => {
      setEditingSessionId(null);
      await queryClient.invalidateQueries({ queryKey: ["auth", "sessions"] });
    },
  });

  if (!authRequired) return null;

  const handleDialogOpenChange = (open: boolean) => {
    if (!open && !revokeMutation.isPending) {
      setRevokeTarget(null);
      revokeMutation.reset();
    }
  };

  const sessions = sessionsQuery.data?.sessions ?? [];
  const otherSessionCount = sessions.filter((session) => !session.isCurrent).length;

  return (
    <>
      <Card className="w-full min-w-0 overflow-hidden shadow-none">
        <CardHeader className={cn(SETTINGS_CARD_HEADER_CLASSNAME, "flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3")}>
          <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
            <MonitorSmartphone className={SETTINGS_CARD_ICON_CLASSNAME} />
            <span>{t("loginDevices.title")}</span>
            {sessions.length > 0 ? (
              <span className={cn(SETTINGS_STATUS_BADGE_CLASSNAME, "bg-slate-100 tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300")}>
                {sessions.length}
              </span>
            ) : null}
          </CardTitle>
          {otherSessionCount > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
              disabled={revokeMutation.isPending}
              onClick={() => setRevokeTarget({ type: "others" })}
            >
              {t("loginDevices.revokeOthers")}
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {sessionsQuery.isLoading ? <p className="text-xs leading-5 text-slate-500">{t("loginDevices.loading")}</p> : null}
          {sessionsQuery.isError ? <p className="text-xs font-medium leading-5 text-rose-600" role="alert">{t("loginDevices.loadFailed")}</p> : null}
          {sessionsQuery.data && sessions.length === 0 ? <p className="text-xs leading-5 text-slate-500">{t("loginDevices.empty")}</p> : null}
          {sessions.length ? (
            <TooltipProvider delayDuration={0} skipDelayDuration={0}>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {sessions.map((session) => {
                  const { deviceKind, os, browser } = describeUserAgent(session.userAgent);
                  const DeviceIcon = getDeviceIcon(deviceKind);
                  const environment = [os, browser || t("loginDevices.unknownBrowser")].filter(Boolean).join(" · ");
                  const location = [session.ipAddress, session.ipCountry, session.ipRegion].filter(Boolean).join(" · ");
                  const metaLine = [environment, location].filter(Boolean).join(" · ");
                  const lastSeenCompact = formatSessionTime(session.lastSeenAt, locale, true);
                  const signedInFull = formatSessionTime(session.createdAt, locale);
                  const isEditing = editingSessionId === session.id;

                  return (
                    <li key={session.id} className="group flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <DeviceIcon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isEditing ? (
                            <Input
                              autoFocus
                              maxLength={80}
                              className="h-7 w-48 text-xs"
                              value={labelDraft}
                              placeholder={t("loginDevices.labelPlaceholder")}
                              onChange={(event) => setLabelDraft(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") labelMutation.mutate({ sessionId: session.id, label: labelDraft.trim() || null });
                                if (event.key === "Escape") setEditingSessionId(null);
                              }}
                            />
                          ) : (
                            <p className="truncate text-xs font-medium leading-5 text-slate-900">
                              {session.label || t(`loginDevices.${deviceKind}`)}
                            </p>
                          )}
                          {session.isCurrent ? (
                            <span className={cn(SETTINGS_STATUS_BADGE_CLASSNAME, "border border-slate-200/80 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300")}>
                              {t("loginDevices.current")}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs leading-5 text-slate-500">
                          <span className="truncate">{metaLine}</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                tabIndex={0}
                                className="shrink-0 cursor-default rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-slate-400"
                              >
                                {t("loginDevices.lastSeen", { time: lastSeenCompact })}
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">
                              {t("loginDevices.signedIn", { time: signedInFull })}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {isEditing ? (
                          <>
                            <Button
                              size="icon-sm"
                              variant="outline"
                              aria-label={t("loginDevices.saveLabel")}
                              disabled={labelMutation.isPending}
                              onClick={() => labelMutation.mutate({ sessionId: session.id, label: labelDraft.trim() || null })}
                            ><Check className="h-3.5 w-3.5" /></Button>
                            <Button size="icon-sm" variant="ghost" aria-label={t("loginDevices.cancelLabel")} onClick={() => setEditingSessionId(null)}>
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="text-slate-400 hover:text-slate-700 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus-visible:opacity-100"
                            title={t("loginDevices.editLabel")}
                            aria-label={t("loginDevices.editLabel")}
                            onClick={() => { setEditingSessionId(session.id); setLabelDraft(session.label ?? ""); }}
                          ><Pencil className="h-3.5 w-3.5" /></Button>
                        )}
                        {!session.isCurrent && (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title={t("loginDevices.revokeDevice")}
                            aria-label={t("loginDevices.revokeDevice")}
                            disabled={revokeMutation.isPending}
                            onClick={() => setRevokeTarget({ type: "session", sessionId: session.id })}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </TooltipProvider>
          ) : null}
        </CardContent>
      </Card>
      <LoginSessionRevokeDialog
        target={revokeTarget}
        isPending={revokeMutation.isPending}
        isError={revokeMutation.isError}
        onOpenChange={handleDialogOpenChange}
        onConfirm={() => revokeTarget && revokeMutation.mutate(revokeTarget)}
      />
    </>
  );
};
