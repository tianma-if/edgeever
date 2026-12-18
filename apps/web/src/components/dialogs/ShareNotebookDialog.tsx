import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  LoaderCircle,
  LockKeyhole,
  Settings2,
  Share2,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { ShareRevokeConfirmDialog } from "./ConfirmDialogs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { InternalShareSection } from "./InternalShareSection";
import {
  ShareDialogCard,
  ShareDialogCurrentLink,
  ShareDialogFrame,
  ShareDialogSettingSwitch,
  ShareDialogViewStats,
} from "./ShareDialogFrame";
import { ShareExpiryControls } from "./ShareExpiryControls";
import { SharePasswordControls } from "./SharePasswordControls";
import { ShareAddressLengthControl, ShareSlugControls } from "./ShareSlugControls";
import { ShareQrCode } from "./ShareQrCode";
import { SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME } from "./share-dialog-layout";
import { NotebookSiteSettings } from "../NotebookSiteSettings";
import { SHARE_ADDRESS_DEFAULT_LENGTH, type AuthSession } from "@edgeever/shared";
import { api, ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

export const getPublicNotebookShareUrl = (token: string, slug?: string | null) =>
  `${(getConfiguredDesktopApiBaseUrl() || window.location.origin).replace(/\/$/, "")}${slug ? `/s/${encodeURIComponent(slug)}` : `/share/notebook/${encodeURIComponent(token)}`}`;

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
  const demoMode = queryClient.getQueryData<AuthSession>(["auth", "session"])?.demoMode === true;
  const [activeTab, setActiveTab] = useState<"public" | "internal">(initialTab);
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [codeLength, setCodeLength] = useState(SHARE_ADDRESS_DEFAULT_LENGTH);
  const [trackViews, setTrackViews] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const copyResetTimerRef = useRef<number | null>(null);

  const queryKey = [
    "notebook-share",
    getConfiguredDesktopApiBaseUrl(),
    notebookId,
  ];

  const query = useQuery({
    queryKey,
    queryFn: () => api.getNotebookShare(notebookId),
    enabled: open && activeTab === "public" && !demoMode,
    retry: false,
    gcTime: 0,
    refetchOnMount: "always",
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["notebook-shares"] });

  const create = useMutation({
    mutationFn: () => api.createNotebookShare(notebookId, { codeLength, trackViews }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void invalidate();
    },
  });

  const trackingMutation = useMutation({
    mutationFn: (enabled: boolean) => api.updateNotebookShare(notebookId, { trackViews: enabled }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void invalidate();
    },
  });

  const slugMutation = useMutation({
    mutationFn: (siteSlug: string | null) => api.updateNotebookSite(notebookId, { siteSlug }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void invalidate();
    },
  });

  const passwordMutation = useMutation({
    mutationFn: ({ passwordProtected, password }: { passwordProtected: boolean; password?: string }) =>
      api.updateNotebookShare(notebookId, { passwordProtected, ...(password ? { password } : {}) }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void invalidate();
    },
  });

  const expiryMutation = useMutation({
    mutationFn: (expiresAt: string | null) => api.updateNotebookShare(notebookId, { expiresAt }),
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
    trackingMutation.reset();
    slugMutation.reset();
    passwordMutation.reset();
    expiryMutation.reset();
    revoke.reset();
    setCopyState("idle");
    setCodeLength(SHARE_ADDRESS_DEFAULT_LENGTH);
    setTrackViews(false);
    setActiveTab(initialTab);
    setAdvancedOpen(false);
    setRevokeConfirmOpen(false);
  }, [notebookId, open, initialTab]);

  useEffect(() => () => {
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
  }, []);

  const share = query.data?.share ?? null;
  useEffect(() => {
    setAdvancedOpen(false);
  }, [share?.token]);

  const revealedPassword = share?.passwordProtected ? share.password ?? "" : "";
  const hasPassword = Boolean(share?.passwordProtected && revealedPassword);
  const shareUrl = share ? getPublicNotebookShareUrl(share.token, share.siteSlug) : "";
  const sitePath = `/notebooks/${encodeURIComponent(notebookId)}/site`;
  const busy = query.isFetching || create.isPending || trackingMutation.isPending || slugMutation.isPending || revoke.isPending || passwordMutation.isPending || expiryMutation.isPending;
  const slugTaken = slugMutation.error instanceof ApiRequestError && slugMutation.error.code === "site_slug_conflict";
  const expiryInvalid = expiryMutation.error instanceof ApiRequestError && expiryMutation.error.code === "share_expiry_invalid";
  const failed = query.isError || create.isError || revoke.isError || passwordMutation.isError || (expiryInvalid ? false : expiryMutation.isError) || trackingMutation.isError || (slugTaken ? false : slugMutation.isError);
  const shareTrackViews = share?.trackViews === true;

  const copyValue = async () => {
    if (!shareUrl) return;
    const value = hasPassword
      ? `${t("sharing.linkPrefix")}${shareUrl} ${t("sharing.passwordPrefix")}${revealedPassword}`
      : shareUrl;
    const copied = await copyTextToClipboard(value);
    setCopyState(copied ? "copied" : "error");
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopyState("idle");
      copyResetTimerRef.current = null;
    }, 3000);
  };

  const title = activeTab === "internal"
    ? t("sharing.internalTitle")
    : share ? t("sharing.manage") : t("sharing.notebookTitle");
  const statusLabel = share?.expired
    ? t("sharing.expiredBadge")
    : share?.passwordProtected
      ? t("sharing.passwordProtected")
      : t("sharing.active");
  const footer = share && activeTab === "public" ? (
    <Button variant="danger" disabled={busy} onClick={() => setRevokeConfirmOpen(true)}>
      <Trash2 className="h-4 w-4" />
      {t("sharing.revoke")}
    </Button>
  ) : null;

  return (
    <>
    <ShareDialogFrame
      open={open}
      onOpenChange={onOpenChange}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      title={title}
      description={<span className="font-medium text-slate-700">{notebookName}</span>}
      publicIcon={share ? <Globe className="h-5 w-5 text-slate-700" /> : <Share2 className="h-5 w-5 text-slate-700" />}
      tabLabel={t("sharing.notebookTitle")}
      footer={footer}
    >
      {activeTab === "internal" ? (
        <InternalShareSection kind="notebook" targetId={notebookId} enabled={open && activeTab === "internal"} />
      ) : demoMode ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600" role="status">
          {t("sharing.demoDisabled")}
        </p>
      ) : query.isPending ? (
        <div className="flex min-h-20 items-center justify-center text-slate-500" role="status">
          <LoaderCircle className="h-5 w-5 animate-spin" aria-label={t("sharing.publicLoading")} />
        </div>
      ) : share ? (
        <div className="space-y-3">
          <div className="space-y-1 text-xs leading-5 text-slate-600">
            <p>{t(share.passwordProtected ? "sharing.notebookProtectedScopeHint" : "sharing.notebookScopeHint")}</p>
            {inherited ? <p>{t("sharing.notebookInheritedHint")}</p> : null}
          </div>

          <ShareDialogCard
            title={t("sharing.publicLinkTitle")}
            icon={<Globe className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />}
            status={(
              <span
                className={cn(
                  "inline-flex h-[22px] items-center rounded-full px-2 text-[11px] font-medium",
                  share.expired
                    ? "bg-rose-50 text-rose-700"
                    : share.passwordProtected
                      ? "bg-slate-100 text-slate-600"
                      : "bg-[var(--brand-green-soft)] text-[var(--brand-green-text)]",
                )}
              >
                {statusLabel}
              </span>
            )}
          >
            <ShareDialogCurrentLink
              url={shareUrl}
              copyState={copyState}
              copyLabel={t(hasPassword ? "sharing.copyLinkAndPassword" : "sharing.copy")}
              copiedLabel={t("sharing.copied")}
              copyFailedLabel={t("sharing.copyFailed")}
              onCopy={() => void copyValue()}
              onOpen={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}
              openLabel={t("sharing.open")}
            />
          </ShareDialogCard>

          <ShareDialogCard
            title={t("sharing.accessControlTitle")}
            icon={<LockKeyhole className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />}
          >
            <ShareSlugControls
              slug={share.siteSlug ?? null}
              busy={busy}
              taken={slugTaken}
              prefix="/s/"
              onChange={(siteSlug) => slugMutation.mutate(siteSlug)}
            />
            <div className="h-px bg-slate-100" />
            <SharePasswordControls
              passwordProtected={share.passwordProtected}
              password={revealedPassword}
              busy={busy}
              onChange={(enabled, password) => {
                const payload = { passwordProtected: enabled, password };
                if (password !== undefined) {
                  return passwordMutation.mutateAsync(payload).then(() => undefined);
                }
                passwordMutation.mutate(payload);
              }}
            />
            <div className="h-px bg-slate-100" />
            <ShareExpiryControls
              expiresAt={share.expiresAt}
              expired={share.expired}
              busy={busy}
              invalid={expiryInvalid}
              onChange={(expiresAt) => expiryMutation.mutate(expiresAt)}
            />
          </ShareDialogCard>

          <ShareDialogCard
            title={t("sharing.statsDisplayTitle")}
            icon={<Eye className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />}
          >
            <ShareDialogSettingSwitch
              icon={shareTrackViews ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              label={t("sharing.trackViews")}
              hint={t("sharing.trackViewsHint")}
              checked={shareTrackViews}
              disabled={busy}
              onCheckedChange={(enabled) => trackingMutation.mutate(enabled)}
            />
            <ShareDialogViewStats
              trackViews={shareTrackViews}
              viewCount={share.viewCount}
              lastViewedAt={share.lastViewedAt}
            />
          </ShareDialogCard>

          {share.passwordProtected ? null : (
            <ShareQrCode key={`qr-${share.token}`} url={shareUrl} hint={t("sharing.qrCodeNotebookHint")} />
          )}

          {location.pathname !== sitePath ? (
            <section className="overflow-hidden rounded-lg border border-slate-200 bg-card">
              <Collapsible key={`site-settings-${share.token}`} open={advancedOpen} onOpenChange={setAdvancedOpen}>
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="group flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900/20"
                  >
                    <span className="flex min-w-0 items-start gap-2">
                      <Settings2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-600">
                          {t("notebookSite.advancedSettings")}
                        </span>
                        <span className="mt-0.5 block text-[11px] font-normal leading-4 text-slate-500">
                          {t("sharing.advancedSettingsHint")}
                        </span>
                      </span>
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent forceMount className="border-t border-slate-100 data-[state=closed]:hidden">
                  <NotebookSiteSettings
                    key={`${share.token}-${share.passwordProtected}`}
                    notebookId={notebookId}
                    share={share}
                    showSlug={false}
                    embedded
                    active={advancedOpen}
                    onSaved={(data) => { queryClient.setQueryData(queryKey, data); void invalidate(); }}
                  />
                </CollapsibleContent>
              </Collapsible>
            </section>
          ) : null}
        </div>
      ) : !query.isError ? (
        <div className="space-y-3">
          <p className="text-xs leading-5 text-slate-600">{t(inherited ? "sharing.notebookInheritedOnlyHint" : "sharing.notebookScopeHint")}</p>
          <ShareAddressLengthControl
            value={codeLength}
            disabled={busy}
            onChange={setCodeLength}
          />
          <ShareDialogCard bodyClassName="px-3.5 py-3">
            <ShareDialogSettingSwitch
              icon={trackViews ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              label={t("sharing.trackViews")}
              hint={t("sharing.trackViewsHint")}
              checked={trackViews}
              disabled={busy}
              onCheckedChange={setTrackViews}
            />
          </ShareDialogCard>
          <Button
            className={`h-10 w-full ${SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}`}
            variant="solid"
            type="button"
            disabled={busy}
            onClick={() => create.mutate()}
          >
            {create.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
            {t(inherited ? "sharing.notebookCreateIndependent" : "sharing.create")}
          </Button>
        </div>
      ) : null}

      {failed ? (
        <div role="alert" className="space-y-2 text-xs leading-5 text-rose-600">
          <p>{t("sharing.error")}</p>
          {query.isError ? (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void query.refetch()}>
              {t("sharing.retry")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </ShareDialogFrame>
    {revokeConfirmOpen ? (
      <ShareRevokeConfirmDialog
        isWorking={revoke.isPending}
        error={revoke.error?.message}
        onCancel={() => { if (!revoke.isPending) setRevokeConfirmOpen(false); }}
        onConfirm={() => revoke.mutate(undefined, {
          onSuccess: () => setRevokeConfirmOpen(false),
        })}
      />
    ) : null}
    </>
  );
};
