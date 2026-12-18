import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Folder,
  Globe,
  LoaderCircle,
  LockKeyhole,
  Share2,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ASSET_SHARE_CODE_DEFAULT_LENGTH,
  type AssetShare,
  type AuthSession,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { ShareRevokeConfirmDialog } from "./ConfirmDialogs";
import type { EdgeEverRepository } from "@/lib/repository";
import { ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { BulkAssetSharePreview } from "./BulkAssetSharePreview";
import { BulkInternalShareSection } from "./BulkInternalShareSection";
import { SharePasswordControls } from "./SharePasswordControls";
import { ShareExpiryControls } from "./ShareExpiryControls";
import { ShareDialogCard, ShareDialogCurrentLink, ShareDialogFrame, ShareDialogSettingSwitch, ShareDialogViewStats } from "./ShareDialogFrame";
import { ShareQrCode } from "./ShareQrCode";
import { ShareAddressLengthControl, ShareSlugControls } from "./ShareSlugControls";
import { SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME } from "./share-dialog-layout";
import { cn } from "@/lib/utils";

export type AssetShareTarget = {
  resourceId?: string;
  folderId?: string;
  name: string;
  textResource?: boolean;
};

export type AssetShareRepository = Pick<
  EdgeEverRepository,
  | "listAssetShares"
  | "getAssetShare"
  | "createAssetShare"
  | "updateAssetShare"
  | "revokeAssetShare"
  | "listResourceFolderItems"
>;

type AssetShareList = Awaited<ReturnType<AssetShareRepository["listAssetShares"]>>;

export const getAssetShareTargetKey = (target: AssetShareTarget) =>
  target.resourceId ? `resource:${target.resourceId}` : `folder:${target.folderId}`;

const getPublicAssetShareBaseUrl = () =>
  getConfiguredDesktopApiBaseUrl() || (typeof window !== "undefined" ? window.location.origin : "");

export const getPublicAssetShareUrl = (share: Pick<AssetShare, "code">) =>
  `${getPublicAssetShareBaseUrl().replace(/\/$/, "")}/share/asset/${encodeURIComponent(share.code)}`;

export const getPublicAssetResourceContentUrl = (
  share: Pick<AssetShare, "code">,
) => `${getPublicAssetShareBaseUrl().replace(/\/$/, "")}/share/asset/${encodeURIComponent(share.code)}/raw`;

const createTargetInput = (target: AssetShareTarget) =>
  target.resourceId ? { resourceId: target.resourceId } : { folderId: target.folderId };

export const AssetShareDialog = ({
  repository,
  target,
  targets,
  open,
  onOpenChange,
}: {
  repository: AssetShareRepository;
  target?: AssetShareTarget | null;
  targets?: AssetShareTarget[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const demoMode = queryClient.getQueryData<AuthSession>(["auth", "session"])?.demoMode === true;
  const [activeTab, setActiveTab] = useState<"public" | "internal">("public");
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false);
  const [batchView, setBatchView] = useState<"overview" | "manage">("overview");
  const [activeTargetKey, setActiveTargetKey] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [rawCopyState, setRawCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [batchCopyState, setBatchCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [batchShares, setBatchShares] = useState<Record<string, AssetShare>>({});
  const [codeLength, setCodeLength] = useState(ASSET_SHARE_CODE_DEFAULT_LENGTH);
  const [trackViews, setTrackViews] = useState(false);
  const resolvedTargets = useMemo(
    () => targets?.length ? targets : target ? [target] : [],
    [target, targets],
  );
  const targetSignature = resolvedTargets.map(getAssetShareTargetKey).join("|");
  const isBatch = Boolean(targets?.length) || resolvedTargets.length > 1;
  const selectedTargetKey = resolvedTargets.some((item) => getAssetShareTargetKey(item) === activeTargetKey)
    ? activeTargetKey
    : resolvedTargets[0] ? getAssetShareTargetKey(resolvedTargets[0]) : "";
  const activeTarget = resolvedTargets.find((item) => getAssetShareTargetKey(item) === selectedTargetKey) ?? null;
  const targetResourceId = activeTarget?.resourceId ?? null;
  const targetFolderId = activeTarget?.folderId ?? null;
  const queryKey = ["asset-shares", targetResourceId, targetFolderId];
  const sharesQuery = useQuery({
    queryKey,
    queryFn: () => repository.listAssetShares(0, 100),
    enabled: open && activeTab === "public" && Boolean(activeTarget) && !demoMode,
    retry: false,
    refetchOnMount: "always",
  });
  const listedShare = sharesQuery.data?.shares.find((item) => (
    targetResourceId ? item.resourceId === targetResourceId : item.folderId === targetFolderId
  )) ?? null;
  const share = batchShares[selectedTargetKey] ?? listedShare;
  const shareDetailQuery = useQuery({
    queryKey: ["asset-share", share?.id],
    queryFn: () => repository.getAssetShare(share!.id),
    enabled: open && activeTab === "public" && Boolean(share?.passwordProtected) && !demoMode,
    retry: false,
    refetchOnMount: "always",
  });
  const effectiveShare = share && shareDetailQuery.data?.share
    ? { ...share, ...shareDetailQuery.data.share }
    : share;
  const createAllMutation = useMutation({
    mutationFn: async () => {
      const prepared: Record<string, AssetShare> = {};
      for (const item of resolvedTargets) {
        const key = getAssetShareTargetKey(item);
        let created = (await repository.createAssetShare({
          ...createTargetInput(item),
          codeLength,
          trackViews,
        })).share;
        if (created.passwordProtected) {
          created = (await repository.getAssetShare(created.id)).share;
        }
        prepared[key] = created;
      }
      return prepared;
    },
    onSuccess: (prepared) => {
      setBatchShares((current) => ({ ...current, ...prepared }));
      setBatchView("manage");
      for (const preparedShare of Object.values(prepared)) {
        queryClient.setQueryData(["asset-share", preparedShare.id], { share: preparedShare });
      }
      void queryClient.invalidateQueries({ queryKey: ["asset-shares"] });
    },
  });
  const updateMutation = useMutation({
    mutationFn: (input: { passwordProtected?: boolean; password?: string; code?: string | null; expiresAt?: string | null; trackViews?: boolean }) =>
      repository.updateAssetShare(share!.id, input),
    onSuccess: ({ share: updated }, input) => {
      setBatchShares((current) => ({ ...current, [selectedTargetKey]: updated }));
      queryClient.setQueryData<{ share: AssetShare } | undefined>(["asset-share", updated.id], (current) => {
        const passwordChanged = input.passwordProtected === true || input.password !== undefined;
        const password = updated.passwordProtected
          ? updated.password ?? (passwordChanged ? undefined : current?.share.password)
          : undefined;
        return { share: updated.passwordProtected && password ? { ...updated, password } : updated };
      });
      void queryClient.invalidateQueries({ queryKey: ["asset-shares"] });
    },
  });
  const revokeMutation = useMutation({
    mutationFn: () => repository.revokeAssetShare(share!.id),
    onSuccess: () => {
      const revokedShareId = share!.id;
      setBatchShares((current) => {
        const next = { ...current };
        delete next[selectedTargetKey];
        return next;
      });
      queryClient.setQueryData<AssetShareList>(queryKey, (current) => current ? {
        ...current,
        shares: current.shares.filter((item) => item.id !== revokedShareId),
      } : current);
      queryClient.removeQueries({ queryKey: ["asset-share", revokedShareId] });
      void queryClient.invalidateQueries({ queryKey: ["asset-shares"] });
      if (!isBatch) onOpenChange(false);
    },
  });
  useEffect(() => {
    setCopyState("idle");
    setRawCopyState("idle");
    setBatchCopyState("idle");
    setActiveTab("public");
    setBatchView("overview");
    setActiveTargetKey(resolvedTargets[0] ? getAssetShareTargetKey(resolvedTargets[0]) : "");
    setBatchShares({});
    setCodeLength(ASSET_SHARE_CODE_DEFAULT_LENGTH);
    setTrackViews(false);
    setRevokeConfirmOpen(false);
    createAllMutation.reset();
    updateMutation.reset();
    revokeMutation.reset();
  }, [open, targetSignature]);

  const shareUrl = share ? getPublicAssetShareUrl(share) : "";
  const rawContentUrl = share && targetResourceId ? getPublicAssetResourceContentUrl(share) : "";
  const rawContentAvailable = Boolean(targetResourceId);
  const rawContentIsText = Boolean(activeTarget?.textResource);
  const hasCopyablePassword = Boolean(effectiveShare?.passwordProtected && effectiveShare.password);
  const busy = sharesQuery.isFetching || shareDetailQuery.isFetching || createAllMutation.isPending
    || updateMutation.isPending || revokeMutation.isPending;
  const codeTaken = updateMutation.error instanceof ApiRequestError && updateMutation.error.code === "asset_share_code_taken";
  const expiryInvalid = updateMutation.error instanceof ApiRequestError && updateMutation.error.code === "share_expiry_invalid";
  const error = sharesQuery.error || shareDetailQuery.error || createAllMutation.error
    || (codeTaken || expiryInvalid ? null : updateMutation.error) || revokeMutation.error;
  const shareTrackViews = effectiveShare?.trackViews === true;
  const preparedShares = resolvedTargets
    .map((item) => {
      const key = getAssetShareTargetKey(item);
      const existing = sharesQuery.data?.shares.find((candidate) => (
        item.resourceId ? candidate.resourceId === item.resourceId : candidate.folderId === item.folderId
      ));
      return { target: item, share: batchShares[key] ?? existing };
    })
    .filter((item): item is { target: AssetShareTarget; share: AssetShare } => Boolean(item.share));
  const allPrepared = preparedShares.length === resolvedTargets.length;
  const preparedShareKeys = new Set(preparedShares.map(({ target }) => getAssetShareTargetKey(target)));
  const showPublicOverview = activeTab === "public"
    && !demoMode
    && (isBatch ? batchView === "overview" : sharesQuery.isSuccess && !share);

  const copyLink = async () => {
    if (!shareUrl) return;
    const copied = await copyTextToClipboard(hasCopyablePassword
      ? `${t("sharing.linkPrefix")}${shareUrl} ${t("sharing.passwordPrefix")}${effectiveShare?.password}`
      : shareUrl);
    setCopyState(copied ? "copied" : "error");
    if (copied) window.setTimeout(() => setCopyState("idle"), 2500);
  };

  const copyRawContent = async () => {
    if (!rawContentUrl) return;
    const copied = await copyTextToClipboard(rawContentUrl);
    setRawCopyState(copied ? "copied" : "error");
    if (copied) window.setTimeout(() => setRawCopyState("idle"), 2500);
  };

  const copyAll = async () => {
    if (!allPrepared) return;
    const copyableShares: AssetShare[] = [];
    for (const { share: preparedShare } of preparedShares) {
      let resolvedShare = preparedShare;
      if (resolvedShare.passwordProtected && !resolvedShare.password) {
        try {
          resolvedShare = (await repository.getAssetShare(resolvedShare.id)).share;
        } catch {
          setBatchCopyState("error");
          return;
        }
        if (!resolvedShare.password) {
          setBatchCopyState("error");
          return;
        }
      }
      copyableShares.push(resolvedShare);
    }
    const copied = await copyTextToClipboard(copyableShares.map((preparedShare) => (
      preparedShare.passwordProtected && preparedShare.password
        ? `${t("sharing.linkPrefix")}${getPublicAssetShareUrl(preparedShare)} ${t("sharing.passwordPrefix")}${preparedShare.password}`
        : getPublicAssetShareUrl(preparedShare)
    )).join("\n"));
    setBatchCopyState(copied ? "copied" : "error");
    if (copied) window.setTimeout(() => setBatchCopyState("idle"), 2500);
  };

  const title = activeTab === "internal"
    ? t("sharing.internalTitle")
    : isBatch ? t("assets.share.batchTitle") : activeTarget?.name || t("assets.share.title");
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
      publicIcon={share ? <Globe className="h-5 w-5 text-slate-700" /> : <Share2 className="h-5 w-5 text-slate-700" />}
      tabLabel={t("sharing.title")}
      footer={footer}
    >

        {showPublicOverview ? (
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-card p-3.5">
            <p className="truncate text-xs text-slate-600">
              <span className="font-medium text-slate-800">
                {t("assets.selectedCount", { count: resolvedTargets.length })}
              </span>
              <span className="px-1.5 text-slate-400" aria-hidden="true">·</span>
              <span>
                {allPrepared
                  ? t("assets.share.batchReady", { count: preparedShares.length })
                  : t("assets.share.batchPending", { count: resolvedTargets.length - preparedShares.length })}
              </span>
            </p>
            <BulkAssetSharePreview repository={repository} targets={resolvedTargets} showTitle={false} />
            {!allPrepared ? (
              <div className="space-y-3">
                <ShareAddressLengthControl
                  value={codeLength}
                  disabled={busy || demoMode}
                  onChange={setCodeLength}
                />
                <ShareDialogSettingSwitch
                  icon={trackViews ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                  label={t("sharing.trackViews")}
                  hint={t("sharing.trackViewsHint")}
                  checked={trackViews}
                  disabled={busy || demoMode}
                  onCheckedChange={setTrackViews}
                />
              </div>
            ) : null}
            <Button
              size="sm"
              variant="solid"
              className={`w-full ${SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}`}
              disabled={busy || demoMode}
              onClick={() => {
                if (allPrepared) setBatchView("manage");
                else createAllMutation.mutate();
              }}
            >
              {createAllMutation.isPending
                ? <LoaderCircle className="h-4 w-4 animate-spin" />
                : allPrepared ? <Eye className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
              {t(allPrepared
                ? "sharing.manage"
                : isBatch ? "assets.share.batchCreateAll" : "assets.share.create")}
            </Button>
          </div>
        ) : null}

        {isBatch && activeTab === "public" && batchView === "manage" ? (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setBatchView("overview")}>
                <ArrowLeft className="h-4 w-4" />
                {t("common.back")}
              </Button>
              <Button
                size="sm"
                variant={batchCopyState === "copied" ? "solid" : batchCopyState === "error" ? "danger" : "outline"}
                className={`shrink-0 ${batchCopyState === "copied" ? SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME : ""}`}
                onClick={() => void copyAll()}
              >
                {batchCopyState === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {t(batchCopyState === "copied"
                  ? "sharing.copied"
                  : batchCopyState === "error"
                    ? "sharing.copyFailed"
                    : "assets.share.batchCopyAll")}
              </Button>
            </div>
            <div className="max-h-44 overflow-y-auto rounded-md border border-slate-200 bg-card">
              {resolvedTargets.map((item) => {
                const key = getAssetShareTargetKey(item);
                const selected = key === selectedTargetKey;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActiveTargetKey(key)}
                    className={`flex w-full items-center gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs last:border-b-0 ${selected ? "bg-slate-100 text-slate-900" : "text-slate-600 hover:bg-slate-50"}`}
                  >
                    {item.folderId ? <Folder className="h-3.5 w-3.5 shrink-0 text-amber-600" /> : <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />}
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {preparedShareKeys.has(key) ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {activeTab === "internal" ? (
          <BulkInternalShareSection
            key={targetSignature}
            repository={repository}
            targets={resolvedTargets.map((item) => ({
              key: getAssetShareTargetKey(item),
              kind: item.resourceId ? "resource" : "folder",
              targetId: item.resourceId ?? item.folderId ?? "",
              name: item.name,
            }))}
            enabled={open && activeTab === "internal"}
          />
        ) : demoMode ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600" role="status">
            {t("sharing.demoDisabled")}
          </p>
        ) : showPublicOverview || (isBatch && batchView === "manage") ? null : sharesQuery.isLoading ? (
          <div className="flex min-h-24 items-center justify-center text-slate-500" role="status">
            <LoaderCircle className="h-5 w-5 animate-spin" />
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
                  {share.expired
                    ? t("sharing.expiredBadge")
                    : share.passwordProtected
                      ? t("sharing.passwordProtected")
                      : t("sharing.active")}
                </span>
              )}
            >
              <ShareDialogCurrentLink
                url={shareUrl}
                copyState={copyState}
                copyLabel={t(hasCopyablePassword ? "sharing.copyLinkAndPassword" : "sharing.copy")}
                copiedLabel={t("sharing.copied")}
                copyFailedLabel={t("sharing.copyFailed")}
                onCopy={() => void copyLink()}
                onOpen={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}
                openLabel={t("sharing.open")}
              />
              {rawContentAvailable ? (
                <ShareDialogCurrentLink
                  url={rawContentUrl}
                  label={t(rawContentIsText ? "sharing.rawTextLinkLabel" : "sharing.rawFileLinkLabel")}
                  copyState={rawCopyState}
                  copyLabel={t("assets.share.copyRaw")}
                  copiedLabel={t("sharing.copied")}
                  copyFailedLabel={t("sharing.copyFailed")}
                  onCopy={() => void copyRawContent()}
                  onOpen={() => window.open(rawContentUrl, "_blank", "noopener,noreferrer")}
                  openLabel={t(rawContentIsText ? "sharing.openRawText" : "sharing.openRawFile")}
                  emphasis="secondary"
                />
              ) : null}
            </ShareDialogCard>

            <ShareDialogCard
              title={t("sharing.accessControlTitle")}
              icon={<LockKeyhole className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />}
            >
              <ShareSlugControls
                slug={share.code}
                busy={busy}
                taken={codeTaken}
                prefix="/share/asset/"
                resetLabelKey="sharing.assetCodeRegenerate"
                onChange={(code) => updateMutation.mutate({ code })}
              />
              <div className="h-px bg-slate-100" />
              <SharePasswordControls
                passwordProtected={share.passwordProtected}
                password={effectiveShare?.password ?? ""}
                busy={busy}
                onChange={(enabled, password) => updateMutation.mutateAsync({
                  passwordProtected: enabled,
                  ...(password ? { password } : {}),
                }).then(() => undefined)}
              />
              <div className="h-px bg-slate-100" />
              <ShareExpiryControls
                expiresAt={share.expiresAt}
                expired={share.expired}
                busy={busy}
                invalid={expiryInvalid}
                onChange={(expiresAt) => updateMutation.mutate({ expiresAt })}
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
                onCheckedChange={(enabled) => updateMutation.mutate({ trackViews: enabled })}
              />
              <ShareDialogViewStats
                trackViews={shareTrackViews}
                viewCount={effectiveShare?.viewCount ?? share.viewCount}
                lastViewedAt={effectiveShare?.lastViewedAt ?? share.lastViewedAt}
              />
            </ShareDialogCard>

            {!share.passwordProtected ? <ShareQrCode url={shareUrl} hint={t("sharing.qrCodeHint")} /> : null}
          </div>
        ) : null}
        {error ? <p className="text-xs leading-5 text-rose-600" role="alert">{error instanceof Error ? error.message : t("sharing.error")}</p> : null}
    </ShareDialogFrame>
    {revokeConfirmOpen ? (
      <ShareRevokeConfirmDialog
        isWorking={revokeMutation.isPending}
        error={revokeMutation.error?.message}
        onCancel={() => { if (!revokeMutation.isPending) setRevokeConfirmOpen(false); }}
        onConfirm={() => revokeMutation.mutate(undefined, {
          onSuccess: () => setRevokeConfirmOpen(false),
        })}
      />
    ) : null}
    </>
  );
};
