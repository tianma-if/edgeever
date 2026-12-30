import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Copy, ExternalLink, Globe, LoaderCircle, Settings2, Share2, Trash2, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InternalShareSection } from "./InternalShareSection";
import { SharePasswordControls } from "./SharePasswordControls";
import { ShareQrCode } from "./ShareQrCode";
import { SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME, SHARE_DIALOG_WIDTH_CLASS_NAME } from "./share-dialog-layout";
import { Input } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { NotebookSiteSettings } from "../NotebookSiteSettings";
import type { AuthSession } from "@edgeever/shared";
import { api, getConfiguredDesktopApiBaseUrl, getWorkspaceSession } from "@/lib/api";
import { handleCloudBillingLinkClick } from "@/lib/cloud-billing-handoff";
import { isMobileAppShell, resolveBillingLink } from "@/lib/cloud-tier";
import { copyTextToClipboard } from "@/lib/clipboard";

export const getPublicNotebookShareUrl = (token: string, slug?: string | null, originOverride?: string | null) =>
  `${(originOverride?.trim() || getConfiguredDesktopApiBaseUrl() || window.location.origin).replace(/\/$/, "")}${slug ? `/s/${encodeURIComponent(slug)}` : `/share/notebook/${encodeURIComponent(token)}`}`;

export const ShareNotebookDialog = ({
  notebookId,
  notebookName,
  inherited = false,
  open,
  onOpenChange,
  initialTab = "public",
}: {
  notebookId: string;
  notebookName: string;
  inherited?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: "public" | "internal";
}) => {
  const { t } = useTranslation();
  const location = useLocation();
  const queryClient = useQueryClient();
  const sessionQuery = useQuery<AuthSession>({
    queryKey: ["auth", "session"],
    queryFn: getWorkspaceSession,
    enabled: false,
  });
  const session = sessionQuery.data ?? queryClient.getQueryData<AuthSession>(["auth", "session"]);
  const demoMode = session?.demoMode === true;
  const publicSharingDisabled = session?.publicSharingEnabled === false;
  const publicShareOrigin = session?.publicShareOrigin ?? null;
  const desktopClient = typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable === true;
  const billingLink = isMobileAppShell() ? null : resolveBillingLink(session?.cloud?.billingUrl, desktopClient);
  const [activeTab, setActiveTab] = useState<"public" | "internal">(initialTab);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const copyResetTimerRef = useRef<number | null>(null);
  const dialogContentRef = useRef<HTMLDivElement>(null);

  const queryKey = [
    "notebook-share",
    getConfiguredDesktopApiBaseUrl(),
    notebookId,
  ];

  const query = useQuery({
    queryKey,
    queryFn: () => api.getNotebookShare(notebookId),
    enabled: open && activeTab === "public" && !demoMode && !publicSharingDisabled,
    retry: false,
    gcTime: 0,
    refetchOnMount: "always",
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["notebook-shares"] });

  const create = useMutation({
    mutationFn: () => api.createNotebookShare(notebookId),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void invalidate();
    },
  });

  const passwordMutation = useMutation({
    mutationFn: (passwordProtected: boolean) => api.updateNotebookShare(notebookId, { passwordProtected }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void invalidate();

    },
  });

  const revoke = useMutation({
    mutationFn: () => api.revokeNotebookShare(notebookId),
    onSuccess: () => {
      queryClient.setQueryData(queryKey, { share: null });
      setCopyState("idle");
      void invalidate();
    },
  });

  useEffect(() => {
    create.reset();
    passwordMutation.reset();
    revoke.reset();
    setCopyState("idle");
    setActiveTab(initialTab);
  }, [notebookId, open, initialTab]);

  useEffect(() => () => {
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
  }, []);

  const share = query.data?.share ?? null;

  const revealedPassword = share?.passwordProtected ? share.password ?? "" : "";

  const shareUrl = share ? getPublicNotebookShareUrl(share.token, share.siteSlug, publicShareOrigin) : "";
  const sitePath = `/notebooks/${encodeURIComponent(notebookId)}/site`;
  const busy = query.isFetching || create.isPending || revoke.isPending || passwordMutation.isPending;
  const failed = query.isError || create.isError || revoke.isError || passwordMutation.isError;
  const hasPassword = Boolean(share?.passwordProtected && revealedPassword);

  const handlePrimaryCopy = async () => {
    const value = hasPassword
      ? `${shareUrl}\n${t("sharing.passwordPrefix")}${revealedPassword}`
      : shareUrl;
    const ok = await copyTextToClipboard(value);
    setCopyState(ok ? "copied" : "error");
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopyState("idle");
      copyResetTimerRef.current = null;
    }, 3000);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogContentRef}
        className={`${SHARE_DIALOG_WIDTH_CLASS_NAME} max-h-[90dvh] overflow-y-auto space-y-4`}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          dialogContentRef.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="space-y-1.5 text-left">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            {activeTab === "internal" ? <Users className="h-5 w-5 text-slate-700" /> : <Share2 className="h-5 w-5 text-slate-700" />}
            {t(activeTab === "internal" ? "sharing.internalTitle" : "sharing.notebookTitle")}
          </DialogTitle>
          <DialogDescription className="text-xs leading-5 text-slate-500">
            <span className="font-medium text-slate-800">{notebookName}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label={t("sharing.notebookTitle")}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "public"}
            onClick={() => setActiveTab("public")}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${activeTab === "public" ? "bg-card text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
          >
            <Globe className="h-3.5 w-3.5" />
            {t("sharing.publicTab")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "internal"}
            onClick={() => setActiveTab("internal")}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${activeTab === "internal" ? "bg-card text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
          >
            <Users className="h-3.5 w-3.5" />
            {t("sharing.internalTab")}
          </button>
        </div>

        {activeTab === "internal" ? (
          <InternalShareSection kind="notebook" targetId={notebookId} enabled={open && activeTab === "internal"} />
        ) : demoMode ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600" role="status">
            {t("sharing.demoDisabled")}
          </p>
        ) : publicSharingDisabled ? (() => {
          const isFreeCloudPlan =
            session?.cloud?.planCode?.toLowerCase() === "free" && !session?.cloud?.isTrial;
          const isUnpaidCloudGate = Boolean(session?.cloud?.isTrial || isFreeCloudPlan);
          return (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300" role="status">
            <p>
              {isFreeCloudPlan
                ? t("sharing.freeDisabled")
                : session?.cloud?.isTrial
                  ? t("sharing.trialDisabled")
                  : t("sharing.instanceDisabled")}
            </p>
            {isUnpaidCloudGate && billingLink ? (
              <a
                href={billingLink.href}
                target={billingLink.openInNewTab ? "_blank" : undefined}
                rel={billingLink.openInNewTab ? "noopener noreferrer" : undefined}
                onClick={(event) => handleCloudBillingLinkClick(event, billingLink)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#2a3037] px-3 text-xs font-medium text-white transition-colors hover:bg-[#363c44] dark:bg-[#e8eaed] dark:text-[#141619] dark:hover:bg-white"
              >
                <span>{t("accountInfo.cloudUpgrade")}</span>
                {billingLink.openInNewTab ? <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
              </a>
            ) : null}
          </div>
          );
        })() : (
        <>
        {query.isPending ? (
          <div className="flex min-h-20 items-center justify-center text-slate-500" role="status">
            <LoaderCircle className="h-5 w-5 animate-spin" aria-label={t("sharing.publicLoading")} />
          </div>
        ) : share ? (
          <div className="space-y-3.5">
            <p className="text-xs leading-5 text-slate-600">
              {t(share.passwordProtected ? "sharing.notebookProtectedScopeHint" : "sharing.notebookScopeHint")}
            </p>
            {inherited ? (
              <p className="text-xs leading-5 text-slate-600">{t("sharing.notebookInheritedHint")}</p>
            ) : null}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={shareUrl}
                readOnly
                aria-label={t("sharing.linkLabel")}
                className="min-w-0 font-mono text-xs"
              />
              <Button
                variant={copyState === "copied" ? "solid" : copyState === "error" ? "danger" : "outline"}
                className={`min-w-28 shrink-0 self-end sm:self-auto ${copyState === "copied" ? SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME : ""}`}
                aria-live="polite"
                onClick={() => void handlePrimaryCopy()}
              >
                {copyState === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {t(
                  copyState === "copied"
                    ? "sharing.copied"
                    : copyState === "error"
                      ? "sharing.copyFailed"
                      : hasPassword
                        ? "sharing.copyLinkAndPassword"
                        : "sharing.copy",
                )}
              </Button>
            </div>

            <SharePasswordControls
              key={share.token}
              passwordProtected={share.passwordProtected}
              password={revealedPassword}
              busy={busy}
              shareUrl={shareUrl}
              hideCopyBoth={true}
              onChange={(enabled) => passwordMutation.mutate(enabled)}
            />

            {share.passwordProtected ? null : (
              <ShareQrCode key={`qr-${share.token}`} url={shareUrl} hint={t("sharing.qrCodeNotebookHint")} />
            )}
            {location.pathname !== sitePath && <Collapsible key={`site-settings-${share.token}`}>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="outline" className="group w-full justify-between">
                  <span className="flex items-center gap-2"><Settings2 className="h-4 w-4" />{t("notebookSite.advancedSettings")}</span>
                  <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent forceMount className="pt-4 data-[state=closed]:hidden">
                <NotebookSiteSettings
                  key={`${share.token}-${share.passwordProtected}`}
                  notebookId={notebookId}
                  share={share}
                  onSaved={(data) => { queryClient.setQueryData(queryKey, data); void invalidate(); }}
                />
              </CollapsibleContent>
            </Collapsible>}

            <p className="text-[11px] leading-4 text-slate-500">
              {t("sharing.publicContentPolicyNotice")}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => revoke.mutate()}
              >
                <Trash2 className="h-4 w-4" />
                {t("sharing.revoke")}
              </Button>
              <Button
                variant="outline"
                className="ml-auto"
                onClick={() =>
                  window.open(shareUrl, "_blank", "noopener,noreferrer")
                }
              >
                <ExternalLink className="h-4 w-4" />
                {t("sharing.open")}
              </Button>
            </div>
          </div>
        ) : !query.isError ? (
          <div className="space-y-3">
            <p className="text-xs leading-6 text-slate-600">{t(inherited ? "sharing.notebookInheritedOnlyHint" : "sharing.notebookScopeHint")}</p>
            <p className="text-[11px] leading-4 text-slate-500">{t("sharing.publicContentPolicyNotice")}</p>
            <Button className={`w-full ${SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}`} variant="solid" disabled={busy} onClick={() => create.mutate()}>
              {create.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              {t(inherited ? "sharing.notebookCreateIndependent" : "sharing.create")}
            </Button>
          </div>
        ) : null}

        {failed ? (
          <div role="alert" className="space-y-2 text-sm text-rose-600">
            <p>{t("sharing.error")}</p>
            {query.isError ? (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void query.refetch()}
              >
                {t("sharing.retry")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {location.pathname !== "/settings" ? (
          <div className="pt-1 text-center">
            <Link
              to="/settings?tab=sharing"
              onClick={() => onOpenChange(false)}
              className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground underline underline-offset-4"
            >
              {t("sharing.viewAll")}
            </Link>
          </div>
        ) : null}
        </>
        )}
      </DialogContent>
    </Dialog>
  );
};
