import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Clock3, Eye, EyeOff, FileText, Folder, LoaderCircle, LockKeyhole, Share2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AuthSession, ManagedAssetShare } from "@edgeever/shared";
import { AssetShareDialog, getPublicAssetShareUrl, type AssetShareTarget } from "@/components/dialogs/AssetShareDialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { ShareManagementActions } from "./ShareManagementActions";
import { formatShareDate } from "./share-management-utils";

export const AssetShareManagement = ({ userId }: { userId: string | null }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const demoMode = queryClient.getQueryData<AuthSession>(["auth", "session"])?.demoMode === true;
  const [managed, setManaged] = useState<AssetShareTarget | null>(null);
  const [copyResult, setCopyResult] = useState<{ shareId: string; success: boolean } | null>(null);
  const query = useInfiniteQuery({
    queryKey: ["asset-shares", "settings", userId],
    queryFn: ({ pageParam }) => api.listAssetShares(pageParam, 50),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset ?? undefined,
    retry: false,
    refetchOnMount: "always",
    enabled: !demoMode,
  });
  const shares = query.data?.pages.flatMap((page) => page.shares) ?? [];

  const shareUrl = (share: ManagedAssetShare) => {
    const url = getPublicAssetShareUrl(share);
    return share.passwordProtected && share.password
      ? `${url} ${t("sharing.passwordPrefix")}${share.password}`
      : url;
  };

  const copyLink = async (share: ManagedAssetShare) => {
    setCopyResult({ shareId: share.id, success: await copyTextToClipboard(shareUrl(share)) });
  };

  return (
    <section aria-labelledby="asset-shares-heading" className="border-t border-slate-100">
      <div className="flex min-h-14 items-center gap-2 px-4 py-3">
        <Share2 className="h-4 w-4 text-slate-500" />
        <h3 id="asset-shares-heading" className="text-xs font-medium text-slate-700">
          {t("sharing.assetManagementTitle")}
        </h3>
      </div>
      {demoMode ? (
        <p className="px-4 pb-4 text-xs leading-5 text-slate-500">{t("sharing.demoDisabled")}</p>
      ) : query.isPending ? (
        <div className="flex min-h-24 items-center justify-center text-slate-500" role="status">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <span className="sr-only">{t("sharing.managementLoading")}</span>
        </div>
      ) : query.isError ? (
        <div className="space-y-3 px-4 pb-4">
          <p className="text-xs leading-5 text-rose-600" role="alert">{t("sharing.managementLoadFailed")}</p>
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>{t("sharing.retry")}</Button>
        </div>
      ) : shares.length === 0 ? (
        <p className="px-4 pb-4 text-xs leading-5 text-slate-500">{t("sharing.assetManagementEmpty")}</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {shares.map((share) => {
            const target: AssetShareTarget = {
              resourceId: share.resourceId ?? undefined,
              folderId: share.folderId ?? undefined,
              name: share.name,
              textResource: share.resource?.editable === true,
            };
            return (
              <div key={share.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="flex max-w-full items-center gap-2 text-left text-xs font-medium text-slate-900 hover:text-emerald-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    onClick={() => setManaged(target)}
                  >
                    {share.targetType === "folder"
                      ? <Folder className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      : <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />}
                    <span className="truncate">{share.name}</span>
                  </button>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    {share.path.length > 0 ? <span className="truncate">{share.path.map((item) => item.name).join(" / ")}</span> : null}
                    {share.path.length > 0 ? <span aria-hidden="true">·</span> : null}
                    <span>{t("sharing.sharedOn", { date: formatShareDate(share.createdAt, t) })}</span>
                    {share.passwordProtected ? (
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <LockKeyhole className="h-3 w-3" />{t("sharing.passwordProtected")}
                      </span>
                    ) : null}
                    {share.expiresAt ? (
                      <span className={`inline-flex items-center gap-1 ${share.expired ? "text-rose-600" : "text-slate-600"}`}>
                        <Clock3 className="h-3 w-3" />
                        {share.expired ? t("sharing.expiredBadge") : t("sharing.expiresOn", { date: formatShareDate(share.expiresAt, t) })}
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-1">
                      {share.trackViews ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      {share.trackViews
                        ? t("sharing.viewsCount", { count: share.viewCount })
                        : t("sharing.viewsCountUntracked")}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock3 className="h-3 w-3" />
                      {share.trackViews
                        ? t("sharing.viewsLast", {
                            date: share.lastViewedAt ? formatShareDate(share.lastViewedAt, t) : "-",
                          })
                        : t("sharing.viewsTimeUntracked")}
                    </span>
                  </p>
                </div>
                <ShareManagementActions
                  onCopy={() => void copyLink(share)}
                  copyLabel={copyResult?.shareId === share.id
                    ? t(copyResult.success ? "sharing.copied" : "sharing.copyFailed")
                    : undefined}
                  onOpen={() => window.open(getPublicAssetShareUrl(share), "_blank", "noopener,noreferrer")}
                  onManage={() => setManaged(target)}
                />
              </div>
            );
          })}
          {query.hasNextPage ? (
            <div className="flex justify-center p-4">
              <Button size="sm" variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                {query.isFetchingNextPage ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
                {t("sharing.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      <AssetShareDialog
        repository={api}
        target={managed}
        open={Boolean(managed)}
        onOpenChange={(open) => { if (!open) setManaged(null); }}
      />
    </section>
  );
};
