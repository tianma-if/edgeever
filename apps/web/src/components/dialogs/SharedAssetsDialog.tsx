import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Download, File, Folder, LoaderCircle, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { isPdfAttachment, type SharedWithMeAsset } from "@edgeever/shared";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toDesktopResourceUrl } from "@/lib/desktop-resources";
import { formatBytes } from "@/lib/format-bytes";
import { cn } from "@/lib/utils";

export const SharedAssetsDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { t } = useTranslation();
  const [activeShare, setActiveShare] = useState<SharedWithMeAsset | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setActiveShare(null);
      setFolderId(null);
    }
  }, [open]);

  const assetsQuery = useInfiniteQuery({
    queryKey: ["shared-with-me-assets"],
    queryFn: ({ pageParam }) => api.listSharedWithMeAssets({
      cursor: pageParam as string | null,
      limit: 60,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: open && !folderId,
    retry: false,
  });
  const folderQuery = useInfiniteQuery({
    queryKey: ["shared-with-me-asset-folder", folderId],
    queryFn: ({ pageParam }) => api.listSharedWithMeAssetFolderItems(folderId!, {
      cursor: pageParam as string | null,
      limit: 60,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: open && Boolean(folderId),
    retry: false,
  });

  const assets = useMemo(
    () => assetsQuery.data?.pages.flatMap((page) => page.assets) ?? [],
    [assetsQuery.data?.pages],
  );
  const rootFolderId = activeShare?.folderId ?? null;
  const firstFolderPage = folderQuery.data?.pages[0];
  const folders = firstFolderPage?.folders ?? [];
  const resources = useMemo(
    () => folderQuery.data?.pages.flatMap((page) => page.resources) ?? [],
    [folderQuery.data?.pages],
  );
  const breadcrumb = firstFolderPage?.breadcrumb ?? [];
  const currentBreadcrumbIndex = breadcrumb.findIndex((item) => item.id === folderId);
  const rootBreadcrumbIndex = rootFolderId
    ? breadcrumb.findIndex((item) => item.id === rootFolderId)
    : -1;
  const visibleBreadcrumb = rootBreadcrumbIndex >= 0 ? breadcrumb.slice(rootBreadcrumbIndex) : breadcrumb;
  const parentFolderId = currentBreadcrumbIndex > rootBreadcrumbIndex
    ? breadcrumb[currentBreadcrumbIndex - 1]?.id ?? null
    : null;

  const openAsset = (asset: SharedWithMeAsset) => {
    if (asset.folderId) {
      setActiveShare(asset);
      setFolderId(asset.folderId);
      return;
    }
    if (asset.resource) window.open(toDesktopResourceUrl(asset.resource.url), "_blank", "noopener,noreferrer");
  };

  const goBack = () => {
    if (folderId && parentFolderId && folderId !== rootFolderId) {
      setFolderId(parentFolderId);
      return;
    }
    setFolderId(null);
    setActiveShare(null);
  };

  const owner = activeShare
    ? activeShare.owner.displayName || activeShare.owner.username
    : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-3xl gap-0 overflow-hidden p-0" aria-describedby={undefined}>
        <DialogHeader className="border-b border-slate-200 px-5 py-4 text-left">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <Users className="h-5 w-5 text-slate-700" />
            {folderId ? activeShare?.name : t("nav.sharedWithMe")}
          </DialogTitle>
          {folderId && activeShare ? (
            <p className="text-xs text-slate-500">
              {t("sharing.sharedWithMeOwner", { owner })} · {t("sharing.internalReadOnlyBadge")}
            </p>
          ) : null}
        </DialogHeader>

        {folderId ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-2.5">
              <Button type="button" size="sm" variant="ghost" onClick={goBack}>
                <ArrowLeft className="h-3.5 w-3.5" />
                {t("common.back")}
              </Button>
              <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-xs text-slate-500" aria-label={t("assets.breadcrumb")}>
                {visibleBreadcrumb.map((item, index) => (
                  <span key={item.id} className="flex shrink-0 items-center gap-1">
                    {index > 0 ? <ChevronRight className="h-3 w-3 text-slate-300" /> : null}
                    <button
                      type="button"
                      className={cn("max-w-40 truncate rounded px-1.5 py-1 hover:bg-slate-100 hover:text-slate-900", item.id === folderId && "font-semibold text-slate-900")}
                      onClick={() => setFolderId(item.id)}
                    >
                      {item.name}
                    </button>
                  </span>
                ))}
              </nav>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {folderQuery.isLoading ? (
                <div className="flex min-h-64 items-center justify-center text-slate-500" role="status">
                  <LoaderCircle className="h-5 w-5 animate-spin" />
                </div>
              ) : folderQuery.isError ? (
                <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
                  <File className="h-8 w-8 text-rose-400" />
                  <p className="text-sm text-slate-600">{t("assets.loadFailed")}</p>
                  <Button size="sm" variant="outline" onClick={() => void folderQuery.refetch()}>{t("common.retry")}</Button>
                </div>
              ) : folders.length === 0 && resources.length === 0 ? (
                <div className="flex min-h-64 flex-col items-center justify-center px-5 text-center text-slate-500">
                  <Folder className="h-9 w-9 text-slate-300" />
                  <p className="mt-3 text-sm font-medium">{t("assets.empty")}</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {folders.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
                      onClick={() => setFolderId(folder.id)}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700">
                        <Folder className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{folder.name}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  ))}
                  {resources.map((resource) => (
                    <div key={resource.id} className="flex items-center gap-3 px-4 py-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-100 bg-slate-50">
                        {resource.kind === "image" && !isPdfAttachment(resource.mimeType, resource.filename) ? (
                          <img src={toDesktopResourceUrl(resource.url)} alt="" className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          <AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} className="h-5 w-5 text-slate-600" />
                        )}
                      </span>
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => window.open(toDesktopResourceUrl(resource.url), "_blank", "noopener,noreferrer")}>
                        <span className="block truncate text-sm font-medium text-slate-900">{resource.filename || resource.id}</span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">
                          {formatBytes(resource.byteSize)} · {resource.mimeType || resource.assetCategory}
                        </span>
                      </button>
                      <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label={resource.filename || resource.id} onClick={() => window.open(toDesktopResourceUrl(resource.url), "_blank", "noopener,noreferrer")}>
                        <Download className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {folderQuery.hasNextPage ? (
                <div className="flex justify-center border-t border-slate-100 p-4">
                  <Button size="sm" variant="outline" disabled={folderQuery.isFetchingNextPage} onClick={() => void folderQuery.fetchNextPage()}>
                    {folderQuery.isFetchingNextPage ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
                    {t("assets.loadMore")}
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            {assetsQuery.isLoading ? (
              <div className="flex min-h-64 items-center justify-center text-slate-500" role="status">
                <LoaderCircle className="h-5 w-5 animate-spin" />
              </div>
            ) : assetsQuery.isError ? (
              <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
                <File className="h-8 w-8 text-rose-400" />
                <p className="text-sm text-slate-600">{t("assets.loadFailed")}</p>
                <Button size="sm" variant="outline" onClick={() => void assetsQuery.refetch()}>{t("common.retry")}</Button>
              </div>
            ) : assets.length === 0 ? (
              <div className="flex min-h-64 flex-col items-center justify-center px-5 text-center text-slate-500">
                <Users className="h-9 w-9 text-slate-300" />
                <p className="mt-3 text-sm font-medium">{t("assets.empty")}</p>
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-100">
                  {assets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
                      onClick={() => openAsset(asset)}
                    >
                      <span className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-md",
                        asset.targetType === "folder" ? "bg-amber-50 text-amber-700" : "border border-slate-100 bg-slate-50 text-slate-600",
                      )}>
                        {asset.targetType === "folder" ? <Folder className="h-5 w-5" /> : <AttachmentFileIcon mimeType={asset.resource?.mimeType ?? null} filename={asset.name} className="h-5 w-5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">{asset.name}</span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">
                          {t("sharing.sharedWithMeOwner", { owner: asset.owner.displayName || asset.owner.username })}
                          {asset.path.length > 0 ? ` · ${asset.path.map((item) => item.name).join(" / ")}` : ""}
                        </span>
                      </span>
                      {asset.targetType === "folder" ? <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" /> : <Download className="h-4 w-4 shrink-0 text-slate-400" />}
                    </button>
                  ))}
                </div>
                {assetsQuery.hasNextPage ? (
                  <div className="flex justify-center border-t border-slate-100 p-4">
                    <Button size="sm" variant="outline" disabled={assetsQuery.isFetchingNextPage} onClick={() => void assetsQuery.fetchNextPage()}>
                      {assetsQuery.isFetchingNextPage ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
                      {t("assets.loadMore")}
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
