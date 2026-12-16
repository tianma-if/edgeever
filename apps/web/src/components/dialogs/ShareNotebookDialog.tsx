import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Eye, EyeOff, Globe, LoaderCircle, Settings2, Share2, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { InternalShareSection } from "./InternalShareSection";
import { ShareDialogCurrentLink, ShareDialogFrame, ShareDialogSettingSwitch, ShareDialogViewStats } from "./ShareDialogFrame";
import { ShareExpiryControls } from "./ShareExpiryControls";
import { SharePasswordControls } from "./SharePasswordControls";
import { ShareAddressLengthControl, ShareSlugControls } from "./ShareSlugControls";
import { ShareQrCode } from "./ShareQrCode";
import { SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME } from "./share-dialog-layout";
import { NotebookSiteSettings } from "../NotebookSiteSettings";
import { SHARE_ADDRESS_DEFAULT_LENGTH, type AuthSession } from "@edgeever/shared";
import { api, ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";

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
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [codeLength, setCodeLength] = useState(SHARE_ADDRESS_DEFAULT_LENGTH);
  const [trackViews, setTrackViews] = useState(false);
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
  }, [notebookId, open, initialTab]);

  useEffect(() => () => {
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
  }, []);

  const share = query.data?.share ?? null;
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
  const footer = share && activeTab === "public" ? (
    <>
      <Button variant="danger" disabled={busy} onClick={() => revoke.mutate()}>
        <Trash2 className="h-4 w-4" />
        {t("sharing.revoke")}
      </Button>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}>
          <ExternalLink className="h-4 w-4" />
          {t("sharing.open")}
        </Button>
      </div>
    </>
  ) : null;

  return (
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
        <>
          <div className="space-y-3.5">
            <p className="text-xs leading-5 text-slate-600">
              {t(share.passwordProtected ? "sharing.notebookProtectedScopeHint" : "sharing.notebookScopeHint")}
            </p>
            {inherited ? (
              <p className="text-xs leading-5 text-slate-600">{t("sharing.notebookInheritedHint")}</p>
            ) : null}
            <ShareDialogCurrentLink
              url={shareUrl}
              copyState={copyState}
              copyLabel={t(hasPassword ? "sharing.copyLinkAndPassword" : "sharing.copy")}
              copiedLabel={t("sharing.copied")}
              copyFailedLabel={t("sharing.copyFailed")}
              onCopy={() => void copyValue()}
            />

            <SharePasswordControls
              key={share.token}
              passwordProtected={share.passwordProtected}
              password={revealedPassword}
              busy={busy}
              shareUrl={shareUrl}
              hideCopyBoth
              allowCustomPassword
              onChange={(enabled, password) => {
                const payload = { passwordProtected: enabled, password };
                if (password !== undefined) {
                  return passwordMutation.mutateAsync(payload).then(() => undefined);
                }
                passwordMutation.mutate(payload);
              }}
            />

            <ShareSlugControls
              slug={share.siteSlug ?? null}
              busy={busy}
              taken={slugTaken}
              prefix="/s/"
              onChange={(siteSlug) => slugMutation.mutate(siteSlug)}
            />

            <ShareExpiryControls
              expiresAt={share.expiresAt}
              expired={share.expired}
              busy={busy}
              invalid={expiryInvalid}
              onChange={(expiresAt) => expiryMutation.mutate(expiresAt)}
            />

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

            {share.passwordProtected ? null : (
              <ShareQrCode key={`qr-${share.token}`} url={shareUrl} hint={t("sharing.qrCodeNotebookHint")} />
            )}
          </div>

          {location.pathname !== sitePath ? (
            <Collapsible key={`site-settings-${share.token}`}>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="outline" className="group w-full justify-between">
                  <span className="flex items-center gap-2">
                    <Settings2 className="h-4 w-4" />
                    {t("notebookSite.advancedSettings")}
                  </span>
                  <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent forceMount className="pt-4 data-[state=closed]:hidden">
                <NotebookSiteSettings
                  key={`${share.token}-${share.passwordProtected}`}
                  notebookId={notebookId}
                  share={share}
                  showSlug={false}
                  onSaved={(data) => { queryClient.setQueryData(queryKey, data); void invalidate(); }}
                />
              </CollapsibleContent>
            </Collapsible>
          ) : null}
        </>
      ) : !query.isError ? (
        <div className="space-y-3">
          <p className="text-xs leading-5 text-slate-600">{t(inherited ? "sharing.notebookInheritedOnlyHint" : "sharing.notebookScopeHint")}</p>
          <ShareAddressLengthControl
            value={codeLength}
            disabled={busy}
            onChange={setCodeLength}
          />
          <ShareDialogSettingSwitch
            icon={trackViews ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            label={t("sharing.trackViews")}
            hint={t("sharing.trackViewsHint")}
            checked={trackViews}
            disabled={busy}
            onCheckedChange={setTrackViews}
          />
          <Button
            className={`w-full ${SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}`}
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

      {location.pathname !== "/settings" && activeTab === "public" ? (
        <div className="pt-1 text-center">
          <Link
            to="/settings?tab=sharing"
            onClick={() => onOpenChange(false)}
            className="inline-flex items-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            {t("sharing.viewAll")}
          </Link>
        </div>
      ) : null}
    </ShareDialogFrame>
  );
};
