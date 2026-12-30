import { publicSharePlainText } from "@edgeever/shared/public-share-markdown";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Eye, FileCode2, Globe, LoaderCircle, Share2, Trash2, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  memoSharePathSegment,
  publicNoteRawSharePath,
  publicNoteSharePath,
  type AuthSession,
} from "@edgeever/shared";
import { InternalShareSection } from "./InternalShareSection";
import { ShareExpiryControls } from "./ShareExpiryControls";
import { SharePasswordControls } from "./SharePasswordControls";
import { ShareSlugControls } from "./ShareSlugControls";
import { ShareQrCode } from "./ShareQrCode";
import { SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME, SHARE_DIALOG_WIDTH_CLASS_NAME } from "./share-dialog-layout";
import { api, ApiRequestError, getConfiguredDesktopApiBaseUrl, getWorkspaceSession } from "@/lib/api";
import { handleCloudBillingLinkClick } from "@/lib/cloud-billing-handoff";
import { isMobileAppShell, resolveBillingLink } from "@/lib/cloud-tier";
import { copyTextToClipboard } from "@/lib/clipboard";
import { MemoNotebookSites } from "../MemoNotebookSites";

import { memoShareQueryKey } from "@/lib/memo-share-query";

const getPublicShareBaseUrl = (originOverride?: string | null) =>
  originOverride?.trim()
  || getConfiguredDesktopApiBaseUrl()
  || (typeof window !== "undefined" ? window.location.origin : "");

export const getPublicShareUrl = (segment: string, originOverride?: string | null) =>
  `${getPublicShareBaseUrl(originOverride).replace(/\/$/, "")}${publicNoteSharePath(segment)}`;

export const getPublicRawShareUrl = (segment: string, originOverride?: string | null) =>
  `${getPublicShareBaseUrl(originOverride).replace(/\/$/, "")}${publicNoteRawSharePath(segment)}`;

export { memoShareQueryKey } from "@/lib/memo-share-query";

export const ShareMemoDialog = ({
  markdown,
  memoId,
  open,
  onOpenChange,
  initialTab = "public",
}: {
  markdown?: string;
  memoId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: "public" | "internal";
}) => {
  const { t, i18n } = useTranslation();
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
  const [copyTarget, setCopyTarget] = useState<"link" | "password" | "both" | "markdown" | "text">("link");
  const copyResetTimerRef = useRef<number | null>(null);
  const dialogContentRef = useRef<HTMLDivElement>(null);
  const autoCreateMemoRef = useRef<string | null>(null);
  const queryKey = memoShareQueryKey(memoId);
  const shareQuery = useQuery({
    queryKey,
    queryFn: () => api.getMemoShare(memoId),
    enabled: open && activeTab === "public" && !demoMode && !publicSharingDisabled,
    retry: false,
    gcTime: 0,
    refetchOnMount: "always",
  });
  const createMutation = useMutation({
    mutationFn: () => api.createMemoShare(memoId),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void queryClient.invalidateQueries({ queryKey: ["memo-shares"] });
    },
  });
  const passwordMutation = useMutation({
    mutationFn: ({ passwordProtected, password }: { passwordProtected: boolean; password?: string }) =>
      api.updateMemoShare(memoId, { passwordProtected, ...(password ? { password } : {}) }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void queryClient.invalidateQueries({ queryKey: ["memo-shares"] });
    },
  });
  const presentationMutation = useMutation({
    mutationFn: (settings: { showUpdatedAt?: boolean; showBranding?: boolean }) => api.updateMemoShare(memoId, settings),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void queryClient.invalidateQueries({ queryKey: ["memo-shares"] });
    },
  });
  const slugMutation = useMutation({
    mutationFn: (slug: string | null) => api.updateMemoShare(memoId, { slug }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void queryClient.invalidateQueries({ queryKey: ["memo-shares"] });
    },
  });
  const expiryMutation = useMutation({
    mutationFn: (expiresAt: string | null) => api.updateMemoShare(memoId, { expiresAt }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void queryClient.invalidateQueries({ queryKey: ["memo-shares"] });
    },
  });
  const revokeMutation = useMutation({
    mutationFn: (targetMemoId: string) => api.revokeMemoShare(targetMemoId),
    onSuccess: (_, targetMemoId) => {
      queryClient.setQueryData(memoShareQueryKey(targetMemoId), { share: null });
      void queryClient.invalidateQueries({ queryKey: ["memo-shares"] });
    },
  });
  useEffect(() => {
    createMutation.reset();
    passwordMutation.reset();
    presentationMutation.reset();
    slugMutation.reset();
    expiryMutation.reset();
    revokeMutation.reset();
    setCopyState("idle");
    setCopyTarget("link");
    setActiveTab(initialTab);
  }, [memoId, open, initialTab]);
  useEffect(() => () => {
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
  }, []);

  const share = shareQuery.data?.share ?? null;
  // Only create after a fresh lookup, once per opening. A failed request stays
  // available for explicit retry instead of looping or recreating a revoked link.
  const shouldAutoCreate = open && !demoMode && !publicSharingDisabled && activeTab === "public" && shareQuery.isSuccess && shareQuery.isFetchedAfterMount
    && !shareQuery.isFetching && !share && autoCreateMemoRef.current !== memoId;
  const { mutate: createShare } = createMutation;
  useEffect(() => {
    if (!open) {
      autoCreateMemoRef.current = null;
      return;
    }
    if (shouldAutoCreate) {
      autoCreateMemoRef.current = memoId;
      createShare();
    }
  }, [open, memoId, shouldAutoCreate, createShare]);

  const revealedPassword = share?.passwordProtected ? share.password ?? "" : "";

  const shareSegment = share ? memoSharePathSegment(share) : "";
  const shareUrl = shareSegment ? getPublicShareUrl(shareSegment, publicShareOrigin) : "";
  const rawUrl = shareSegment ? getPublicRawShareUrl(shareSegment, publicShareOrigin) : "";
  const isWorking = shareQuery.isLoading || createMutation.isPending || passwordMutation.isPending || presentationMutation.isPending || slugMutation.isPending || expiryMutation.isPending || revokeMutation.isPending;
  const slugTaken = slugMutation.error instanceof ApiRequestError && slugMutation.error.code === "share_slug_taken";
  const expiryInvalid = expiryMutation.error instanceof ApiRequestError && expiryMutation.error.code === "share_expiry_invalid";
  const error = shareQuery.error || createMutation.error || passwordMutation.error || presentationMutation.error || (slugTaken ? null : slugMutation.error) || (expiryInvalid ? null : expiryMutation.error) || revokeMutation.error;
  const formatViewedAt = (value: string) =>
    new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  const markCopied = (target: "link" | "password" | "both" | "markdown" | "text", copied: boolean) => {
    setCopyTarget(target);
    setCopyState(copied ? "copied" : "error");
    if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopyState("idle");
      copyResetTimerRef.current = null;
    }, 3000);
  };

  const copyValue = async (target: "link" | "password" | "both" | "markdown" | "text", value: string) => {
    markCopied(target, await copyTextToClipboard(value));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogContentRef}
        aria-describedby={undefined}
        className={`${SHARE_DIALOG_WIDTH_CLASS_NAME} max-h-[85dvh] space-y-4 overflow-y-auto`}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          dialogContentRef.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="space-y-1.5 text-left">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            {activeTab === "internal" ? <Users className="h-5 w-5 text-slate-700" /> : share ? <Globe className="h-5 w-5 text-slate-700" /> : <Share2 className="h-5 w-5 text-slate-700" />}
            {t(activeTab === "internal" ? "sharing.internalTitle" : share ? "sharing.manage" : "sharing.title")}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label={t("sharing.title")}>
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
          <InternalShareSection kind="memo" targetId={memoId} enabled={open && activeTab === "internal"} />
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
        <MemoNotebookSites key={memoId} memoId={memoId} />
        <h2 className="text-sm font-semibold">{t("sharing.individual")}</h2>
        {shareQuery.isLoading || (!share && (shouldAutoCreate || createMutation.isPending)) ? (
          <div className="flex min-h-20 items-center justify-center text-slate-500" role="status">
            <LoaderCircle className="h-5 w-5 animate-spin" aria-label={t("sharing.publicLoading")} />
          </div>
        ) : share ? (
          <div className="space-y-3.5">
            {/* SharePasswordControls renders t("sharing.passwordToggle") */}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input value={shareUrl} readOnly aria-label={t("sharing.linkLabel")} className="min-w-0 font-mono text-xs" />
              <Button
                variant={copyState === "copied" && copyTarget === "link" ? "solid" : copyState === "error" && copyTarget === "link" ? "danger" : "outline"}
                className={`min-w-28 shrink-0 self-end sm:self-auto ${copyState === "copied" && copyTarget === "link" ? SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME : ""}`}
                aria-live="polite"
                onClick={() =>
                  void copyValue(
                    "link",
                    share.passwordProtected && revealedPassword
                      ? `${shareUrl}\n${t("sharing.passwordPrefix")}${revealedPassword}`
                      : shareUrl,
                  )
                }
              >
                {copyState === "copied" && copyTarget === "link" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {t(
                  copyState === "copied" && copyTarget === "link"
                    ? "sharing.copied"
                    : copyState === "error" && copyTarget === "link"
                      ? "sharing.copyFailed"
                      : share.passwordProtected && revealedPassword
                        ? "sharing.copyLinkAndPassword"
                        : "sharing.copy",
                )}
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
              <span className="flex min-w-0 items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <FileCode2 className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="font-medium">{t("sharing.markdownRawLabel")}</span>
                <span className="truncate text-[11px] text-slate-400">
                  · {share.passwordProtected
                    ? t("sharing.markdownPasswordProtectedHint")
                    : t("sharing.markdownHint")}
                </span>
              </span>
              <Button
                type="button"
                variant={copyState === "copied" && copyTarget === "markdown" ? "solid" : copyState === "error" && copyTarget === "markdown" ? "danger" : "outline"}
                size="sm"
                className={`h-7 px-2.5 text-xs shrink-0 ${copyState === "copied" && copyTarget === "markdown" ? SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME : ""}`}
                disabled={Boolean(share.passwordProtected)}
                onClick={() => void copyValue("markdown", rawUrl)}
              >
                {copyState === "copied" && copyTarget === "markdown" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {t(
                  copyState === "copied" && copyTarget === "markdown"
                    ? "sharing.copied"
                    : copyState === "error" && copyTarget === "markdown"
                      ? "sharing.copyFailed"
                      : "sharing.copyMarkdownLink",
                )}
              </Button>
            </div>

            {!share.passwordProtected && markdown && publicSharePlainText(markdown) !== null && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => void copyValue("text", rawUrl + "?format=text")}
                >
                  <Copy className="h-3.5 w-3.5" />
                  {t(copyTarget !== "text" || copyState === "idle" ? "sharing.copyTextLink"
                    : copyState === "copied" ? "sharing.copied" : "sharing.copyFailed")}
                </Button>
              </div>
            )}

            <ShareSlugControls
              slug={share.slug ?? null}
              busy={isWorking}
              taken={slugTaken}
              onChange={(slug) => slugMutation.mutate(slug)}
            />

            <SharePasswordControls
              passwordProtected={share.passwordProtected}
              password={revealedPassword}
              busy={isWorking}
              shareUrl={shareUrl}
              hideCopyBoth={true}
              allowCustomPassword={true}
              onChange={(enabled, password) => {
                const payload = { passwordProtected: enabled, password };
                if (password !== undefined) {
                  return passwordMutation.mutateAsync(payload).then(() => undefined);
                }
                passwordMutation.mutate(payload);
              }}
            />

            <ShareExpiryControls
              expiresAt={share.expiresAt ?? null}
              expired={share.expired === true}
              busy={isWorking}
              invalid={expiryInvalid}
              onChange={(expiresAt) => expiryMutation.mutate(expiresAt)}
            />

            {share.viewCount !== undefined ? (
              <p className="flex items-center gap-1.5 text-xs leading-5 text-slate-500">
                <Eye className="h-3.5 w-3.5 shrink-0" />
                {share.viewCount > 0
                  ? [
                      t("sharing.viewsCount", { count: share.viewCount }),
                      share.lastViewedAt ? t("sharing.viewsLast", { date: formatViewedAt(share.lastViewedAt) }) : null,
                    ].filter(Boolean).join(" · ")
                  : t("sharing.viewsNone")}
              </p>
            ) : null}

            <div className="space-y-3 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="share-show-updated-at" className="text-xs font-normal leading-5 text-slate-600">{t("sharing.showUpdatedAt")}</label>
                <Switch
                  id="share-show-updated-at"
                  aria-label={t("sharing.showUpdatedAt")}
                  checked={share.showUpdatedAt !== false}
                  disabled={isWorking}
                  onCheckedChange={(enabled) => presentationMutation.mutate({ showUpdatedAt: enabled })}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="share-show-branding" className="text-xs font-normal leading-5 text-slate-600">{t("sharing.showBranding")}</label>
                <Switch
                  id="share-show-branding"
                  aria-label={t("sharing.showBranding")}
                  checked={share.showBranding !== false}
                  disabled={isWorking}
                  onCheckedChange={(enabled) => presentationMutation.mutate({ showBranding: enabled })}
                />
              </div>
            </div>

            {share.passwordProtected ? null : (
              <ShareQrCode key={`qr-${share.token}`} url={shareUrl} hint={t("sharing.qrCodeHint")} />
            )}

            <p className="text-[11px] leading-4 text-slate-500">
              {t("sharing.publicContentPolicyNotice")}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button variant="danger" disabled={isWorking} onClick={() => revokeMutation.mutate(memoId, { onSuccess: () => onOpenChange(false) })}>
                <Trash2 className="h-4 w-4" />
                {t("sharing.revoke")}
              </Button>
              <div className="ml-auto flex items-center gap-2">
                {!share.passwordProtected ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => window.open(rawUrl, "_blank", "noopener,noreferrer")}
                  >
                    <FileCode2 className="h-4 w-4" />
                    {t("sharing.openMarkdown")}
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}>
                  <ExternalLink className="h-4 w-4" />
                  {t("sharing.open")}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <Button
            className={`w-full ${SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}`}
            variant="solid"
            disabled={isWorking}
            onClick={() => {
              if (shareQuery.isError) void shareQuery.refetch();
              else createMutation.mutate();
            }}
          >
            {createMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
            {t("sharing.retry")}
          </Button>
        )}
        {error ? <p className="text-xs leading-5 text-rose-600" role="alert">{t("sharing.error")}</p> : null}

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
