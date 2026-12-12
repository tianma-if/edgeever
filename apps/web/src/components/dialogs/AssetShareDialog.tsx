import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Eye, FileCode2, Folder, Globe, LoaderCircle, Share2, Trash2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AssetShare, AuthSession } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { EdgeEverRepository } from "@/lib/repository";
import { ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { InternalShareSection } from "./InternalShareSection";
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

type AssetShareRepository = Pick<
  EdgeEverRepository,
  "listAssetShares" | "getAssetShare" | "createAssetShare" | "updateAssetShare" | "revokeAssetShare"
>;

const getPublicAssetShareBaseUrl = () =>
  getConfiguredDesktopApiBaseUrl() || (typeof window !== "undefined" ? window.location.origin : "");

export const getPublicAssetShareUrl = (share: Pick<AssetShare, "token" | "slug">) =>
  `${getPublicAssetShareBaseUrl().replace(/\/$/, "")}/share/asset/${encodeURIComponent(share.slug ?? share.token)}`;

export const getPublicAssetResourceContentUrl = (
  share: Pick<AssetShare, "token" | "slug">,
  resourceId: string,
) => `${getPublicAssetShareBaseUrl().replace(/\/$/, "")}/api/public/asset-shares/${encodeURIComponent(share.slug ?? share.token)}/resources/${encodeURIComponent(resourceId)}/content`;

export const AssetShareDialog = ({
  repository,
  target,
  open,
  onOpenChange,
}: {
  repository: AssetShareRepository;
  target: AssetShareTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const demoMode = queryClient.getQueryData<AuthSession>(["auth", "session"])?.demoMode === true;
  const [activeTab, setActiveTab] = useState<"public" | "internal">("public");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [rawCopyState, setRawCopyState] = useState<"idle" | "copied" | "error">("idle");
  const targetResourceId = target?.resourceId ?? null;
  const targetFolderId = target?.folderId ?? null;
  const queryKey = ["asset-shares", targetResourceId, targetFolderId];
  const sharesQuery = useQuery({
    queryKey,
    queryFn: () => repository.listAssetShares(0, 100),
    enabled: open && activeTab === "public" && Boolean(target) && !demoMode,
    retry: false,
    refetchOnMount: "always",
  });
  const share = sharesQuery.data?.shares.find((item) => (
    targetResourceId ? item.resourceId === targetResourceId : item.folderId === targetFolderId
  )) ?? null;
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
  const createMutation = useMutation({
    mutationFn: () => {
      if (targetResourceId) return repository.createAssetShare({ resourceId: targetResourceId });
      if (targetFolderId) return repository.createAssetShare({ folderId: targetFolderId });
      throw new Error("An asset share target is required.");
    },
    onSuccess: ({ share: updated }) => {
      queryClient.setQueryData<{ share: AssetShare } | undefined>(["asset-share", updated.id], (current) => {
        const password = updated.password ?? current?.share.password;
        return { share: updated.passwordProtected && password ? { ...updated, password } : updated };
      });
      void queryClient.invalidateQueries({ queryKey: ["asset-shares"] });
    },
  });
  const updateMutation = useMutation({
    mutationFn: (input: { passwordProtected?: boolean; password?: string; slug?: string | null; expiresAt?: string | null }) =>
      repository.updateAssetShare(share!.id, input),
    onSuccess: ({ share: updated }, input) => {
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
      void queryClient.invalidateQueries({ queryKey: ["asset-shares"] });
      onOpenChange(false);
    },
  });

  useEffect(() => {
    setCopyState("idle");
    setRawCopyState("idle");
    setActiveTab("public");
    createMutation.reset();
    updateMutation.reset();
    revokeMutation.reset();
  }, [open, targetResourceId, targetFolderId]);

  const shareUrl = share ? getPublicAssetShareUrl(share) : "";
  const rawContentUrl = share && targetResourceId ? getPublicAssetResourceContentUrl(share, targetResourceId) : "";
  const rawContentAvailable = Boolean(targetResourceId && target?.textResource && !share?.passwordProtected);
  const hasCopyablePassword = Boolean(effectiveShare?.passwordProtected && effectiveShare.password);
  const busy = sharesQuery.isFetching || shareDetailQuery.isFetching || createMutation.isPending || updateMutation.isPending || revokeMutation.isPending;
  const slugTaken = updateMutation.error instanceof ApiRequestError && updateMutation.error.code === "share_slug_taken";
  const error = sharesQuery.error || shareDetailQuery.error || createMutation.error || (slugTaken ? null : updateMutation.error) || revokeMutation.error;
  const locale = i18n.resolvedLanguage || i18n.language;
  const formatViewedAt = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${SHARE_DIALOG_WIDTH_CLASS_NAME} max-h-[85dvh] overflow-y-auto`} aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            {activeTab === "internal" ? <Users className="h-5 w-5 text-slate-700" /> : share ? <Globe className="h-5 w-5 text-slate-700" /> : <Share2 className="h-5 w-5 text-slate-700" />}
            {target?.folderId ? <Folder className="h-4 w-4 text-slate-500" /> : null}
            <span className="truncate">{target?.name || t("assets.share.title")}</span>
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
          target ? (
            <InternalShareSection
              kind={targetResourceId ? "resource" : "folder"}
              targetId={targetResourceId ?? targetFolderId ?? ""}
              enabled={open && activeTab === "internal"}
            />
          ) : null
        ) : demoMode ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600" role="status">
            {t("sharing.demoDisabled")}
          </p>
        ) : sharesQuery.isLoading ? (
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
                slug={share.slug}
                busy={busy}
                taken={slugTaken}
                prefix="/share/asset/"
                onChange={(slug) => updateMutation.mutate({ slug })}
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
        ) : (
          <div className="space-y-3">
            <p className="text-xs leading-5 text-slate-500">{t("assets.share.description")}</p>
            <Button className={`w-full ${SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}`} variant="solid" disabled={busy} onClick={() => createMutation.mutate()}>
              {createMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              {t("assets.share.create")}
            </Button>
          </div>
        )}
        {error ? <p className="text-xs leading-5 text-rose-600" role="alert">{error instanceof Error ? error.message : t("sharing.error")}</p> : null}
      </DialogContent>
    </Dialog>
  );
};
