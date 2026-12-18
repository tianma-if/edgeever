import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Eye,
  EyeOff,
  Globe,
  LoaderCircle,
  LockKeyhole,
  Share2,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ShareRevokeConfirmDialog } from "./ConfirmDialogs";
import {
  memoSharePathSegment,
  PUBLIC_NOTE_SHARE_PREFIX,
  publicNoteSharePath,
  SHARE_ADDRESS_DEFAULT_LENGTH,
  type AuthSession,
} from "@edgeever/shared";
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
import { api, ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { MemoNotebookSites } from "../MemoNotebookSites";

import { memoShareQueryKey } from "@/lib/memo-share-query";

export const getPublicShareUrl = (segment: string) => {
  const baseUrl = getConfiguredDesktopApiBaseUrl() || (typeof window !== "undefined" ? window.location.origin : "");
  return `${baseUrl.replace(/\/$/, "")}${publicNoteSharePath(segment)}`;
};

export { memoShareQueryKey } from "@/lib/memo-share-query";

export const ShareMemoDialog = ({
  memoId,
  open,
  onOpenChange,
  initialTab = "public",
}: {
  memoId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: "public" | "internal";
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const demoMode = queryClient.getQueryData<AuthSession>(["auth", "session"])?.demoMode === true;
  const [activeTab, setActiveTab] = useState<"public" | "internal">(initialTab);
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [copyTarget, setCopyTarget] = useState<"link" | "markdown">("link");
  const [codeLength, setCodeLength] = useState(SHARE_ADDRESS_DEFAULT_LENGTH);
  const [trackViews, setTrackViews] = useState(false);
  const copyResetTimerRef = useRef<number | null>(null);
  const queryKey = memoShareQueryKey(memoId);
  const shareQuery = useQuery({
    queryKey,
    queryFn: () => api.getMemoShare(memoId),
    enabled: open && activeTab === "public" && !demoMode,
    retry: false,
    gcTime: 0,
    refetchOnMount: "always",
  });
  const invalidateShares = () => void queryClient.invalidateQueries({ queryKey: ["memo-shares"] });
  const createMutation = useMutation({
    mutationFn: () => api.createMemoShare(memoId, { codeLength, trackViews }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      invalidateShares();
    },
  });
  const trackingMutation = useMutation({
    mutationFn: (enabled: boolean) => api.updateMemoShare(memoId, { trackViews: enabled }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      invalidateShares();
    },
  });
  const passwordMutation = useMutation({
    mutationFn: ({ passwordProtected, password }: { passwordProtected: boolean; password?: string }) =>
      api.updateMemoShare(memoId, { passwordProtected, ...(password ? { password } : {}) }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      invalidateShares();
    },
  });
  const presentationMutation = useMutation({
    mutationFn: (settings: { showUpdatedAt?: boolean; showBranding?: boolean }) => api.updateMemoShare(memoId, settings),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      invalidateShares();
    },
  });
  const slugMutation = useMutation({
    mutationFn: (slug: string | null) => api.updateMemoShare(memoId, { slug }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      invalidateShares();
    },
  });
  const expiryMutation = useMutation({
    mutationFn: (expiresAt: string | null) => api.updateMemoShare(memoId, { expiresAt }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      invalidateShares();
    },
  });
  const revokeMutation = useMutation({
    mutationFn: (targetMemoId: string) => api.revokeMemoShare(targetMemoId),
    onSuccess: (_, targetMemoId) => {
      queryClient.setQueryData(memoShareQueryKey(targetMemoId), { share: null });
      invalidateShares();
    },
  });
  useEffect(() => {
    createMutation.reset();
    trackingMutation.reset();
    passwordMutation.reset();
    presentationMutation.reset();
    slugMutation.reset();
    expiryMutation.reset();
    revokeMutation.reset();
    setCopyState("idle");
    setCopyTarget("link");
    setCodeLength(SHARE_ADDRESS_DEFAULT_LENGTH);
    setTrackViews(false);
    setActiveTab(initialTab);
    setRevokeConfirmOpen(false);
  }, [memoId, open, initialTab]);
  useEffect(() => () => {
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
  }, []);

  const share = shareQuery.data?.share ?? null;
  const revealedPassword = share?.passwordProtected ? share.password ?? "" : "";
  const hasPassword = Boolean(share?.passwordProtected && revealedPassword);
  const shareUrl = share ? getPublicShareUrl(memoSharePathSegment(share)) : "";
  const markdownUrl = shareUrl ? `${shareUrl}.md` : "";
  const isWorking = shareQuery.isLoading || createMutation.isPending || trackingMutation.isPending || passwordMutation.isPending || presentationMutation.isPending || slugMutation.isPending || expiryMutation.isPending || revokeMutation.isPending;
  const slugTaken = slugMutation.error instanceof ApiRequestError && slugMutation.error.code === "share_slug_taken";
  const expiryInvalid = expiryMutation.error instanceof ApiRequestError && expiryMutation.error.code === "share_expiry_invalid";
  const error = shareQuery.error || createMutation.error || trackingMutation.error || passwordMutation.error || presentationMutation.error || (slugTaken ? null : slugMutation.error) || (expiryInvalid ? null : expiryMutation.error) || revokeMutation.error;
  const shareTrackViews = share?.trackViews === true;

  const markCopied = (target: "link" | "markdown", copied: boolean) => {
    setCopyTarget(target);
    setCopyState(copied ? "copied" : "error");
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopyState("idle");
      copyResetTimerRef.current = null;
    }, 3000);
  };

  const copyValue = async (target: "link" | "markdown", value: string) => {
    markCopied(target, await copyTextToClipboard(value));
  };

  const copyLinkValue = () => {
    if (!shareUrl) return;
    return copyValue(
      "link",
      hasPassword
        ? `${t("sharing.linkPrefix")}${shareUrl} ${t("sharing.passwordPrefix")}${revealedPassword}`
        : shareUrl,
    );
  };

  const title = activeTab === "internal"
    ? t("sharing.internalTitle")
    : share ? t("sharing.manage") : t("sharing.title");
  const statusLabel = share?.expired
    ? t("sharing.expiredBadge")
    : share?.passwordProtected
      ? t("sharing.passwordProtected")
      : t("sharing.active");
  const footer = share && activeTab === "public" ? (
    <Button
      variant="danger"
      disabled={isWorking}
      onClick={() => setRevokeConfirmOpen(true)}
    >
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
      publicIcon={share ? <Globe className="h-5 w-5 text-slate-700" /> : <Share2 className="h-5 w-5 text-slate-700" />}
      tabLabel={t("sharing.title")}
      footer={footer}
    >
      {activeTab === "internal" ? (
        <InternalShareSection kind="memo" targetId={memoId} enabled={open && activeTab === "internal"} />
      ) : demoMode ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600" role="status">
          {t("sharing.demoDisabled")}
        </p>
      ) : (
        <>
          <MemoNotebookSites key={memoId} memoId={memoId} />
          {shareQuery.isLoading ? (
            <div className="flex min-h-20 items-center justify-center text-slate-500" role="status">
              <LoaderCircle className="h-5 w-5 animate-spin" aria-label={t("sharing.publicLoading")} />
            </div>
          ) : share ? (
            <div className="space-y-3">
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
                  copyState={copyTarget === "link" ? copyState : "idle"}
                  copyLabel={t(hasPassword ? "sharing.copyLinkAndPassword" : "sharing.copy")}
                  copiedLabel={t("sharing.copied")}
                  copyFailedLabel={t("sharing.copyFailed")}
                  onCopy={() => void copyLinkValue()}
                  onOpen={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}
                  openLabel={t("sharing.open")}
                />

                {share.passwordProtected ? null : (
                  <ShareDialogCurrentLink
                    url={markdownUrl}
                    label={t("sharing.rawTextLinkLabel")}
                    help={t("sharing.markdownHint")}
                    copyState={copyTarget === "markdown" ? copyState : "idle"}
                    copyLabel={t("sharing.copyMarkdownLink")}
                    copiedLabel={t("sharing.copied")}
                    copyFailedLabel={t("sharing.copyFailed")}
                    onCopy={() => void copyValue("markdown", markdownUrl)}
                    onOpen={() => window.open(markdownUrl, "_blank", "noopener,noreferrer")}
                    openLabel={t("sharing.openRawText")}
                    emphasis="secondary"
                  />
                )}
              </ShareDialogCard>

              <ShareDialogCard
                title={t("sharing.accessControlTitle")}
                icon={<LockKeyhole className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />}
              >
                <ShareSlugControls
                  slug={share.slug ?? null}
                  busy={isWorking}
                  taken={slugTaken}
                  prefix={PUBLIC_NOTE_SHARE_PREFIX}
                  onChange={(slug) => slugMutation.mutate(slug)}
                />
                <div className="h-px bg-slate-100" />
                <SharePasswordControls
                  passwordProtected={share.passwordProtected}
                  password={revealedPassword}
                  busy={isWorking}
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
                  expiresAt={share.expiresAt ?? null}
                  expired={share.expired === true}
                  busy={isWorking}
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
                  disabled={isWorking}
                  onCheckedChange={(enabled) => trackingMutation.mutate(enabled)}
                />
                <ShareDialogViewStats
                  trackViews={shareTrackViews}
                  viewCount={share.viewCount ?? 0}
                  lastViewedAt={share.lastViewedAt}
                />
                <div className="h-px bg-slate-100" />
                <ShareDialogSettingSwitch
                  label={t("sharing.showUpdatedAt")}
                  checked={share.showUpdatedAt !== false}
                  disabled={isWorking}
                  onCheckedChange={(enabled) => presentationMutation.mutate({ showUpdatedAt: enabled })}
                />
                <ShareDialogSettingSwitch
                  label={t("sharing.showBranding")}
                  checked={share.showBranding !== false}
                  disabled={isWorking}
                  onCheckedChange={(enabled) => presentationMutation.mutate({ showBranding: enabled })}
                />
              </ShareDialogCard>

              {share.passwordProtected ? null : (
                <ShareQrCode key={`qr-${share.token}`} url={shareUrl} hint={t("sharing.qrCodeHint")} />
              )}
            </div>
          ) : !shareQuery.isError ? (
            <div className="space-y-3">
              <p className="text-xs leading-5 text-slate-600">{t("sharing.description")}</p>
              <ShareAddressLengthControl
                value={codeLength}
                disabled={isWorking}
                onChange={setCodeLength}
              />
              <ShareDialogCard bodyClassName="px-3.5 py-3">
                <ShareDialogSettingSwitch
                  icon={trackViews ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                  label={t("sharing.trackViews")}
                  hint={t("sharing.trackViewsHint")}
                  checked={trackViews}
                  disabled={isWorking}
                  onCheckedChange={setTrackViews}
                />
              </ShareDialogCard>
              <Button
                className={`h-10 w-full ${SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}`}
                variant="solid"
                type="button"
                disabled={isWorking}
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
                {t("sharing.create")}
              </Button>
            </div>
          ) : null}
          {error ? (
            <div className="space-y-2 text-xs leading-5 text-rose-600" role="alert">
              <p>{t("sharing.error")}</p>
              {shareQuery.isError ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isWorking}
                  onClick={() => void shareQuery.refetch()}
                >
                  {t("sharing.retry")}
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </ShareDialogFrame>
    {revokeConfirmOpen ? (
      <ShareRevokeConfirmDialog
        isWorking={revokeMutation.isPending}
        error={revokeMutation.error?.message}
        onCancel={() => { if (!revokeMutation.isPending) setRevokeConfirmOpen(false); }}
        onConfirm={() => revokeMutation.mutate(memoId, {
          onSuccess: () => {
            setRevokeConfirmOpen(false);
            onOpenChange(false);
          },
        })}
      />
    ) : null}
    </>
  );
};
