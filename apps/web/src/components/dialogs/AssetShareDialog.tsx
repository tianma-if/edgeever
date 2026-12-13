import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  Folder,
  Globe,
  LoaderCircle,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ASSET_SHARE_CODE_DEFAULT_LENGTH,
  ASSET_SHARE_CODE_MAX_LENGTH,
  ASSET_SHARE_CODE_MIN_LENGTH,
  normalizeAssetShareCodeLength,
  type AssetShare,
  type AuthSession,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { EdgeEverRepository } from "@/lib/repository";
import { ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { BulkAssetSharePreview } from "./BulkAssetSharePreview";
import { BulkInternalShareSection } from "./BulkInternalShareSection";
import { SharePasswordControls } from "./SharePasswordControls";
import { ShareExpiryControls } from "./ShareExpiryControls";
import { ShareQrCode } from "./ShareQrCode";
import { ShareSlugControls } from "./ShareSlugControls";
import { SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME, SHARE_DIALOG_WIDTH_CLASS_NAME } from "./share-dialog-layout";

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
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const demoMode = queryClient.getQueryData<AuthSession>(["auth", "session"])?.demoMode === true;
  const [activeTab, setActiveTab] = useState<"public" | "internal">("public");
  const [batchView, setBatchView] = useState<"overview" | "manage">("overview");
  const [activeTargetKey, setActiveTargetKey] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [rawCopyState, setRawCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [batchCopyState, setBatchCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [batchShares, setBatchShares] = useState<Record<string, AssetShare>>({});
  const [codeLength, setCodeLength] = useState(ASSET_SHARE_CODE_DEFAULT_LENGTH);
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
    mutationFn: (input: { passwordProtected?: boolean; password?: string; code?: string | null; expiresAt?: string | null }) =>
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
    createAllMutation.reset();
    updateMutation.reset();
    revokeMutation.reset();
  }, [open, targetSignature]);

  const shareUrl = share ? getPublicAssetShareUrl(share) : "";
  const rawContentUrl = share && targetResourceId ? getPublicAssetResourceContentUrl(share) : "";
  const rawContentAvailable = Boolean(
    targetResourceId && activeTarget?.textResource && !effectiveShare?.passwordProtected,
  );
  const hasCopyablePassword = Boolean(effectiveShare?.passwordProtected && effectiveShare.password);
  const busy = sharesQuery.isFetching || shareDetailQuery.isFetching || createAllMutation.isPending
    || updateMutation.isPending || revokeMutation.isPending;
  const codeTaken = updateMutation.error instanceof ApiRequestError && updateMutation.error.code === "asset_share_code_taken";
  const error = sharesQuery.error || shareDetailQuery.error || createAllMutation.error
    || (codeTaken ? null : updateMutation.error) || revokeMutation.error;
  const locale = i18n.resolvedLanguage || i18n.language;
  const formatViewedAt = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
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
      ? `${shareUrl} ${t("sharing.passwordPrefix")}${effectiveShare?.password}`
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
        ? `${getPublicAssetShareUrl(preparedShare)} ${t("sharing.passwordPrefix")}${preparedShare.password}`
        : getPublicAssetShareUrl(preparedShare)
    )).join("\n"));
    setBatchCopyState(copied ? "copied" : "error");
    if (copied) window.setTimeout(() => setBatchCopyState("idle"), 2500);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${SHARE_DIALOG_WIDTH_CLASS_NAME} max-h-[85dvh] overflow-y-auto`} aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            {activeTab === "internal" ? <Users className="h-5 w-5 text-slate-700" /> : share ? <Globe className="h-5 w-5 text-slate-700" /> : <Share2 className="h-5 w-5 text-slate-700" />}
            {!isBatch && activeTarget?.folderId ? <Folder className="h-4 w-4 text-slate-500" /> : null}
            <span className="truncate">{isBatch ? t("assets.share.batchTitle") : activeTarget?.name || t("assets.share.title")}</span>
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

        {showPublicOverview ? (
          <div className="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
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
              <div className="space-y-1.5 rounded-md border border-slate-200 bg-card px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="asset-share-code-length" className="text-xs font-medium text-slate-800">
                    {t("assets.share.codeLength")}
                  </label>
                  <span className="shrink-0 text-xs font-medium tabular-nums text-slate-600">
                    {t("assets.share.codeLengthValue", { length: codeLength })}
                  </span>
                </div>
                <input
                  id="asset-share-code-length"
                  type="range"
                  min={ASSET_SHARE_CODE_MIN_LENGTH}
                  max={ASSET_SHARE_CODE_MAX_LENGTH}
                  step={1}
                  value={codeLength}
                  aria-label={t("assets.share.codeLength")}
                  aria-valuetext={t("assets.share.codeLengthValue", { length: codeLength })}
                  onChange={(event) => setCodeLength(normalizeAssetShareCodeLength(event.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-emerald-600"
                />
                <div className="flex justify-between text-[10px] tabular-nums text-slate-400" aria-hidden="true">
                  <span>{ASSET_SHARE_CODE_MIN_LENGTH}</span>
                  <span>{ASSET_SHARE_CODE_MAX_LENGTH}</span>
                </div>
                <p className="text-[11px] leading-4 text-slate-500">{t("assets.share.codeLengthHint")}</p>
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
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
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
          <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input value={shareUrl} readOnly aria-label={t("sharing.linkLabel")} className="min-w-0 font-mono text-xs" />
              <Button
                variant={copyState === "copied" ? "solid" : copyState === "error" ? "danger" : "outline"}
                className={`shrink-0 ${copyState === "copied" ? SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME : ""}`}
                onClick={() => void copyLink()}
              >
                {copyState === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {t(copyState === "copied"
                  ? "sharing.copied"
                  : copyState === "error"
                    ? "sharing.copyFailed"
                    : hasCopyablePassword
                      ? "sharing.copyLinkAndPassword"
                      : "sharing.copy")}
              </Button>
            </div>

            {targetResourceId ? (
              <ShareSlugControls
                slug={share.code}
                busy={busy}
                taken={codeTaken}
                prefix="/share/asset/"
                validation="asset"
                resetLabelKey="sharing.assetCodeRegenerate"
                onChange={(code) => updateMutation.mutate({ code })}
              />
            ) : null}

            <SharePasswordControls
              passwordProtected={share.passwordProtected}
              password={effectiveShare?.password ?? ""}
              busy={busy}
              shareUrl={shareUrl}
              hideCopyBoth
              allowCustomPassword
              onChange={(enabled, password) => updateMutation.mutateAsync({
                passwordProtected: enabled,
                ...(password ? { password } : {}),
              }).then(() => undefined)}
            />
            <ShareExpiryControls
              expiresAt={share.expiresAt}
              expired={share.expired}
              busy={busy}
              invalid={false}
              onChange={(expiresAt) => updateMutation.mutate({ expiresAt })}
            />
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <Eye className="h-3.5 w-3.5" />
              {share.viewCount > 0
                ? [t("sharing.viewsCount", { count: share.viewCount }), share.lastViewedAt ? t("sharing.viewsLast", { date: formatViewedAt(share.lastViewedAt) }) : null]
                  .filter(Boolean).join(" · ")
                : t("sharing.viewsNone")}
            </p>
            {rawContentAvailable ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-slate-600">
                  <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-medium">{t("assets.share.rawLabel")}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant={rawCopyState === "copied" ? "solid" : rawCopyState === "error" ? "danger" : "outline"}
                  aria-live="polite"
                  className="h-7 shrink-0 px-2.5 text-xs"
                  onClick={() => void copyRawContent()}
                >
                  {rawCopyState === "copied" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {t(rawCopyState === "copied"
                    ? "sharing.copied"
                    : rawCopyState === "error"
                      ? "sharing.copyFailed"
                      : "assets.share.copyRaw")}
                </Button>
              </div>
            ) : null}
            {!share.passwordProtected ? <ShareQrCode url={shareUrl} hint={t("sharing.qrCodeHint")} /> : null}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <Button variant="danger" disabled={busy} onClick={() => revokeMutation.mutate()}>
                <Trash2 className="h-4 w-4" />{t("sharing.revoke")}
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                {rawContentAvailable ? (
                  <Button variant="outline" onClick={() => window.open(rawContentUrl, "_blank", "noopener,noreferrer")}>
                    <FileCode2 className="h-4 w-4" />{t("assets.share.openRaw")}
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}>
                  <ExternalLink className="h-4 w-4" />{t("sharing.open")}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
        {error ? <p className="text-xs leading-5 text-rose-600" role="alert">{error instanceof Error ? error.message : t("sharing.error")}</p> : null}
      </DialogContent>
    </Dialog>
  );
};
