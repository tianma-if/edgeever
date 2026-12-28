import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  LogOut,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import type { CloudInstanceInfo } from "@edgeever/shared";
import { OAuthProviderIcon } from "@/components/OAuthProviderIcons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { clearCachedDesktopSession } from "@/lib/api";
import {
  buildCloudIdentityLinkAction,
  CloudAccountRequestError,
  deleteCloudAccount,
  exportCloudAccountMetadata,
  fetchCloudAccountStatus,
  isDesktopAppShell,
  revokeAllCloudSessions,
  unlinkCloudIdentity,
  updateCloudAccountPreferences,
  type CloudAccountStatus,
  type CloudAuthProvider,
} from "@/lib/cloud-account";
import {
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
  SETTINGS_ITEM_TITLE_CLASSNAME,
} from "./settings-ui";

const CLOUD_PROVIDERS: Array<{ key: CloudAuthProvider; label: string }> = [
  { key: "google", label: "Google" },
  { key: "apple", label: "Apple ID" },
  { key: "github", label: "GitHub" },
];

const formatProviderLabel = (provider: string): string =>
  CLOUD_PROVIDERS.find((item) => item.key === provider)?.label ?? provider;

export const CloudAccountSettingsCard = ({
  cloud,
  onLogout,
}: {
  cloud: CloudInstanceInfo;
  onLogout: () => void;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [identityFeedback, setIdentityFeedback] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const [securityFeedback, setSecurityFeedback] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const desktopClient = isDesktopAppShell();

  const queryKey = ["cloud", "account-status", cloud.billingUrl ?? "same-origin"] as const;
  const statusQuery = useQuery({
    queryKey,
    queryFn: () => fetchCloudAccountStatus(cloud),
    retry: false,
    refetchOnWindowFocus: desktopClient,
  });

  useEffect(() => {
    const linked = searchParams.get("linked");
    const linkError = searchParams.get("link_error");
    if (!linked && !linkError) return;
    if (linked) {
      setIdentityFeedback({
        kind: "ok",
        message: t("cloudAccount.providerLinked", { provider: formatProviderLabel(linked) }),
      });
      void queryClient.invalidateQueries({ queryKey });
    } else if (linkError === "already_linked") {
      setIdentityFeedback({
        kind: "error",
        message: t("cloudAccount.providerAlreadyLinked"),
      });
    } else if (linkError) {
      setIdentityFeedback({
        kind: "error",
        message: t("cloudAccount.actionFailed"),
      });
    }
    const next = new URLSearchParams(searchParams);
    next.delete("linked");
    next.delete("link_error");
    setSearchParams(next, { replace: true });
  }, [queryClient, queryKey, searchParams, setSearchParams, t]);

  const unlinkMutation = useMutation({
    mutationFn: (provider: CloudAuthProvider) => unlinkCloudIdentity(provider, cloud),
    onSuccess: (_result, provider) => {
      setIdentityFeedback({
        kind: "ok",
        message: t("cloudAccount.providerUnlinked", { provider: formatProviderLabel(provider) }),
      });
      queryClient.setQueryData<CloudAccountStatus | undefined>(queryKey, (previous) =>
        previous
          ? {
              ...previous,
              account: {
                ...previous.account,
                identities: (previous.account.identities ?? []).filter((item) => item.provider !== provider),
              },
            }
          : previous,
      );
    },
    onError: (error) => {
      const message = error instanceof CloudAccountRequestError && error.message
        ? error.message
        : t("cloudAccount.actionFailed");
      setIdentityFeedback({ kind: "error", message });
    },
  });

  const preferencesMutation = useMutation({
    mutationFn: (marketingConsent: boolean) =>
      updateCloudAccountPreferences({ marketingConsent }, cloud),
    onSuccess: (_result, marketingConsent) => {
      setSecurityFeedback({ kind: "ok", message: t("cloudAccount.preferencesSaved") });
      queryClient.setQueryData<CloudAccountStatus | undefined>(queryKey, (previous) =>
        previous
          ? {
              ...previous,
              account: {
                ...previous.account,
                marketingConsent,
              },
            }
          : previous,
      );
    },
    onError: (error) => {
      const message = error instanceof CloudAccountRequestError && error.message
        ? error.message
        : t("cloudAccount.actionFailed");
      setSecurityFeedback({ kind: "error", message });
    },
  });

  const revokeAllMutation = useMutation({
    mutationFn: () => revokeAllCloudSessions(cloud),
    onSuccess: () => {
      setRevokeDialogOpen(false);
      clearCachedDesktopSession();
      if (desktopClient) {
        onLogout();
      } else {
        window.location.replace("/");
      }
    },
    onError: (error) => {
      const message = error instanceof CloudAccountRequestError && error.message
        ? error.message
        : t("cloudAccount.actionFailed");
      setSecurityFeedback({ kind: "error", message });
      setRevokeDialogOpen(false);
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: (email: string) => deleteCloudAccount(email, cloud),
    onSuccess: () => {
      setDeleteDialogOpen(false);
      clearCachedDesktopSession();
      if (desktopClient) {
        onLogout();
      } else {
        window.location.replace("/");
      }
    },
    onError: (error) => {
      const message = error instanceof CloudAccountRequestError && error.message
        ? error.message
        : t("cloudAccount.actionFailed");
      setDeleteError(message);
    },
  });

  const handleExportMetadata = async () => {
    if (exporting) return;
    setExporting(true);
    setSecurityFeedback(null);
    try {
      await exportCloudAccountMetadata(cloud);
    } catch (error) {
      const message = error instanceof CloudAccountRequestError && error.message
        ? error.message
        : t("cloudAccount.actionFailed");
      setSecurityFeedback({ kind: "error", message });
    } finally {
      setExporting(false);
    }
  };

  const accountEmail = statusQuery.data?.account.email ?? "";
  const identitiesByProvider = new Map(
    (statusQuery.data?.account.identities ?? []).map((item) => [item.provider, item] as const),
  );
  const linkedCount = identitiesByProvider.size;
  const marketingConsent = Boolean(statusQuery.data?.account.marketingConsent);
  const canConfirmDelete =
    Boolean(accountEmail) &&
    deleteConfirmEmail.trim().toLowerCase() === accountEmail.trim().toLowerCase();

  return (
    <>
      <div className="grid gap-4">
        {/* Sign-in methods card (direct grouped list, no inner card nesting) */}
        <Card className="w-full min-w-0 overflow-hidden shadow-none">
          <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
            <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
              <KeyRound className={SETTINGS_CARD_ICON_CLASSNAME} />
              {t("cloudAccount.identitiesTitle")}
            </CardTitle>
          </CardHeader>

          <CardContent className="border-t border-slate-100 p-0 dark:border-slate-800">
            {statusQuery.isPending ? (
              <div className="flex items-center gap-2 p-4 text-xs text-slate-500" role="status">
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                <span>{t("cloudAccount.loading")}</span>
              </div>
            ) : statusQuery.isError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 p-4">
                <p className="text-xs text-rose-600" role="alert">
                  {t("cloudAccount.loadFailed")}
                </p>
                <Button size="sm" variant="outline" onClick={() => void statusQuery.refetch()}>
                  {t("sharing.retry")}
                </Button>
              </div>
            ) : (
              <div>
                {CLOUD_PROVIDERS.map((provider, index) => {
                  const identity = identitiesByProvider.get(provider.key);
                  const isLinked = Boolean(identity);
                  const canUnlink = isLinked && linkedCount > 1;
                  const isUnlinkingThis = unlinkMutation.isPending && unlinkMutation.variables === provider.key;
                  const linkAction = isLinked ? null : buildCloudIdentityLinkAction(provider.key, cloud);
                  const subtitle = isLinked
                    ? (identity?.email?.trim() || identity?.displayName?.trim() || t("cloudAccount.providerStatusLinked"))
                    : t("cloudAccount.providerStatusUnlinked");

                  return (
                    <div key={provider.key}>
                      {index > 0 ? (
                        <div className="ml-[60px] h-px bg-slate-100 dark:bg-slate-800/80" />
                      ) : null}
                      <div
                        data-identity-provider={provider.key}
                        data-identity-linked={isLinked ? "true" : "false"}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={
                              isLinked
                                ? "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100/90 text-[#2a3037] dark:bg-white/[0.06] dark:text-[#eceff3]"
                                : "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100/60 text-slate-500 opacity-75 dark:bg-white/[0.04] dark:text-slate-400"
                            }
                          >
                            <OAuthProviderIcon
                              provider={provider.key}
                              className={
                                provider.key === "apple"
                                  ? "block h-[17px] w-[17px] -translate-y-[0.5px]"
                                  : "block h-4 w-4"
                              }
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium leading-tight text-[#2a3037] dark:text-[#eceff3]">
                              {provider.label}
                            </p>
                            <p
                              className={
                                isLinked
                                  ? "mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400"
                                  : "mt-0.5 truncate text-xs text-slate-400 dark:text-slate-500"
                              }
                            >
                              {subtitle}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {isLinked ? (
                            canUnlink ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 rounded-full px-3 text-xs"
                                aria-label={t("cloudAccount.unlinkProvider", { provider: provider.label })}
                                disabled={unlinkMutation.isPending}
                                onClick={() => {
                                  setIdentityFeedback(null);
                                  unlinkMutation.mutate(provider.key);
                                }}
                              >
                                {isUnlinkingThis ? t("cloudAccount.saving") : t("cloudAccount.unlinkAction")}
                              </Button>
                            ) : (
                              <span
                                title={t("cloudAccount.unlinkLastHint")}
                                className="inline-flex items-center px-1 text-xs font-medium text-slate-500 dark:text-slate-400"
                              >
                                {t("cloudAccount.providerStatusLinked")}
                              </span>
                            )
                          ) : linkAction ? (
                            <a
                              href={linkAction.href}
                              target={linkAction.openInNewTab ? "_blank" : undefined}
                              rel={linkAction.openInNewTab ? "noopener noreferrer" : undefined}
                              aria-label={t("cloudAccount.linkProvider", { provider: provider.label })}
                              className="inline-flex h-7 items-center gap-1 rounded-full border border-slate-200 bg-card px-3 text-xs font-medium text-[#2a3037] transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <span>{t("cloudAccount.linkAction")}</span>
                              {linkAction.openInNewTab ? (
                                <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                              ) : null}
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {identityFeedback ? (
                  <p
                    role={identityFeedback.kind === "error" ? "alert" : "status"}
                    className={
                      identityFeedback.kind === "error"
                        ? "border-t border-slate-100 px-4 py-2.5 text-xs leading-5 text-rose-600 dark:border-slate-800"
                        : "border-t border-slate-100 px-4 py-2.5 text-xs leading-5 text-slate-600 dark:border-slate-800 dark:text-slate-300"
                    }
                  >
                    {identityFeedback.message}
                  </p>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Cloud account management & security card */}
        {!statusQuery.isPending && !statusQuery.isError ? (
          <Card className="w-full min-w-0 overflow-hidden shadow-none">
            <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
              <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
                <ShieldCheck className={SETTINGS_CARD_ICON_CLASSNAME} />
                {t("cloudAccount.title")}
              </CardTitle>
            </CardHeader>

            <CardContent className="divide-y divide-slate-100 border-t border-slate-100 p-0 dark:divide-slate-800 dark:border-slate-800">
              {/* Email notifications */}
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Mail className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                  <p className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("cloudAccount.marketingTitle")}</p>
                </div>
                <Switch
                  checked={marketingConsent}
                  disabled={preferencesMutation.isPending}
                  aria-label={t("cloudAccount.marketingTitle")}
                  onCheckedChange={(checked) => {
                    setSecurityFeedback(null);
                    preferencesMutation.mutate(Boolean(checked));
                  }}
                />
              </div>

              {/* Export account metadata */}
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <Download className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                  <p className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("cloudAccount.exportMetaTitle")}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  disabled={exporting}
                  onClick={() => void handleExportMetadata()}
                >
                  {exporting ? t("cloudAccount.exporting") : t("cloudAccount.exportMetaAction")}
                </Button>
              </div>

              {/* Sign out all devices */}
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <LogOut className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                  <p className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("cloudAccount.revokeAllTitle")}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  disabled={revokeAllMutation.isPending}
                  onClick={() => {
                    setSecurityFeedback(null);
                    setRevokeDialogOpen(true);
                  }}
                >
                  {t("cloudAccount.revokeAllAction")}
                </Button>
              </div>

              {securityFeedback ? (
                <div className="px-4 py-2.5">
                  <p
                    role={securityFeedback.kind === "error" ? "alert" : "status"}
                    className={
                      securityFeedback.kind === "error"
                        ? "text-xs leading-5 text-rose-600"
                        : "text-xs leading-5 text-slate-600 dark:text-slate-300"
                    }
                  >
                    {securityFeedback.message}
                  </p>
                </div>
              ) : null}

              {/* Danger zone: delete account */}
              <div className="flex items-center justify-between gap-3 bg-rose-50/35 px-4 py-3 dark:bg-rose-950/15">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                  <p className="text-xs font-medium leading-5 text-rose-700 dark:text-rose-300">
                    {t("cloudAccount.deleteTitle")}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0 border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-900/70 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  onClick={() => {
                    setDeleteConfirmEmail("");
                    setDeleteError(null);
                    setDeleteDialogOpen(true);
                  }}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {t("cloudAccount.deleteAction")}
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {/* Revoke all sessions dialog */}
      <Dialog
        open={revokeDialogOpen}
        onOpenChange={(open) => {
          if (!revokeAllMutation.isPending) setRevokeDialogOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("cloudAccount.revokeAllConfirmTitle")}</DialogTitle>
            <DialogDescription>{t("cloudAccount.revokeAllConfirmDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={revokeAllMutation.isPending}
              onClick={() => setRevokeDialogOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="solid"
              disabled={revokeAllMutation.isPending}
              onClick={() => revokeAllMutation.mutate()}
            >
              {revokeAllMutation.isPending
                ? t("cloudAccount.revokingAll")
                : t("cloudAccount.revokeAllConfirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete account dialog */}
      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (!deleteAccountMutation.isPending) {
            setDeleteDialogOpen(open);
            if (!open) {
              setDeleteConfirmEmail("");
              setDeleteError(null);
            }
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-rose-600 dark:text-rose-400">
              {t("cloudAccount.deleteConfirmTitle")}
            </DialogTitle>
            <DialogDescription>
              {t("cloudAccount.deleteConfirmDescription", { email: accountEmail })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Input
              type="email"
              value={deleteConfirmEmail}
              autoComplete="off"
              placeholder={accountEmail}
              disabled={deleteAccountMutation.isPending}
              onChange={(event) => setDeleteConfirmEmail(event.target.value)}
            />
            {deleteError ? (
              <p className="text-xs text-rose-600" role="alert">
                {deleteError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleteAccountMutation.isPending}
              onClick={() => setDeleteDialogOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={!canConfirmDelete || deleteAccountMutation.isPending}
              onClick={() => {
                setDeleteError(null);
                deleteAccountMutation.mutate(deleteConfirmEmail.trim());
              }}
            >
              {deleteAccountMutation.isPending
                ? t("cloudAccount.deleting")
                : t("cloudAccount.deleteConfirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
