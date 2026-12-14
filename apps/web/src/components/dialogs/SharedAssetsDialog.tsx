import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Download, File, Folder, LoaderCircle, Search, SearchX, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { isPdfAttachment, type SharedWithMeAsset } from "@edgeever/shared";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SharedAssetsDateRangeFilter } from "@/components/dialogs/SharedAssetsDateRangeFilter";
import { api } from "@/lib/api";
import { toDesktopResourceUrl } from "@/lib/desktop-resources";
import { formatBytes } from "@/lib/format-bytes";
import { formatSharedAssetTimestamp, getSharedAssetDateRangeParams } from "@/lib/shared-assets-filter";
import { cn } from "@/lib/utils";

export const SharedAssetsDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [folderSearch, setFolderSearch] = useState("");
  const [debouncedFolderSearch, setDebouncedFolderSearch] = useState("");
  const [sharedFrom, setSharedFrom] = useState("");
  const [sharedTo, setSharedTo] = useState("");
  const [activeShare, setActiveShare] = useState<SharedWithMeAsset | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setDebouncedSearch("");
      setFolderSearch("");
      setDebouncedFolderSearch("");
      setSharedFrom("");
      setSharedTo("");
      setActiveShare(null);
      setFolderId(null);
    }
  }, [open]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedFolderSearch(folderSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [folderSearch]);

  const dateRange = useMemo(
    () => getSharedAssetDateRangeParams(sharedFrom, sharedTo),
    [sharedFrom, sharedTo],
  );
  const hasFilters = Boolean(debouncedSearch || sharedFrom || sharedTo);
  const assetsQuery = useInfiniteQuery({
    queryKey: ["shared-with-me-assets", debouncedSearch, dateRange.sharedFrom, dateRange.sharedTo],
    queryFn: ({ pageParam, signal }) => api.listSharedWithMeAssets({
      cursor: pageParam as string | null,
      limit: 60,
      query: debouncedSearch || null,
      sharedFrom: dateRange.sharedFrom,
      sharedTo: dateRange.sharedTo,
      signal,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: open && !folderId,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const folderQuery = useInfiniteQuery({
    queryKey: ["shared-with-me-asset-folder", folderId, debouncedFolderSearch],
    queryFn: ({ pageParam, signal }) => api.listSharedWithMeAssetFolderItems(folderId!, {
      cursor: pageParam as string | null,
      limit: 60,
      query: debouncedFolderSearch || null,
      signal,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: open && Boolean(folderId),
    retry: false,
    placeholderData: keepPreviousData,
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

  const navigateToFolder = (nextFolderId: string) => {
    setFolderSearch("");
    setDebouncedFolderSearch("");
    setFolderId(nextFolderId);
  };

  const openAsset = (asset: SharedWithMeAsset) => {
    if (asset.folderId) {
      setActiveShare(asset);
      navigateToFolder(asset.folderId);
      return;
    }
    if (asset.resource) window.open(toDesktopResourceUrl(asset.resource.url), "_blank", "noopener,noreferrer");
  };

  const goBack = () => {
    if (folderId && parentFolderId && folderId !== rootFolderId) {
      navigateToFolder(parentFolderId);
      return;
    }
    setFolderSearch("");
    setDebouncedFolderSearch("");
    setFolderId(null);
    setActiveShare(null);
  };

  const updateSharedFrom = (value: string) => {
    setSharedFrom(value);
    if (value && sharedTo && value > sharedTo) setSharedTo(value);
  };

  const updateSharedTo = (value: string) => {
    setSharedTo(value);
    if (value && sharedFrom && value < sharedFrom) setSharedFrom(value);
  };

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setSharedFrom("");
    setSharedTo("");
  };

  const clearSearch = () => {
    setSearch("");
    setDebouncedSearch("");
  };

  const clearFolderSearch = () => {
    setFolderSearch("");
    setDebouncedFolderSearch("");
  };

  const owner = activeShare
    ? activeShare.owner.displayName || activeShare.owner.username
    : "";
  const isFolderSearch = Boolean(folderSearch.trim());
  const folderItemsEmpty = isFolderSearch
    ? resources.length === 0
    : folders.length === 0 && resources.length === 0;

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
                      onClick={() => navigateToFolder(item.id)}
                    >
                      {item.name}
                    </button>
                  </span>
                ))}
              </nav>
            </div>

            <div className="shrink-0 border-b border-slate-100 px-4 py-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={folderSearch}
                  onChange={(event) => setFolderSearch(event.target.value)}
                  placeholder={t("sharing.sharedWithMeFolderSearchPlaceholder")}
                  aria-label={t("sharing.sharedWithMeFolderSearchPlaceholder")}
                  className="h-9 pl-9 pr-9"
                />
                {folderSearch ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2"
                    aria-label={t("assets.clearSearch")}
                    onClick={clearFolderSearch}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </div>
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
              ) : folderItemsEmpty ? (
                <div className="flex min-h-64 flex-col items-center justify-center px-5 text-center text-slate-500">
                  {isFolderSearch ? <SearchX className="h-9 w-9 text-slate-300" /> : <Folder className="h-9 w-9 text-slate-300" />}
                  <p className="mt-3 text-sm font-medium">{isFolderSearch ? t("assets.noMatches") : t("assets.empty")}</p>
                  {isFolderSearch ? (
                    <Button size="sm" variant="outline" className="mt-3" onClick={clearFolderSearch}>
                      {t("sharing.sharedWithMeClearFilters")}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {!isFolderSearch ? folders.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
                      onClick={() => navigateToFolder(folder.id)}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700">
                        <Folder className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{folder.name}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  )) : null}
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
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={folderQuery.isFetchingNextPage || folderQuery.isFetching}
                    onClick={() => void folderQuery.fetchNextPage()}
                  >
                    {folderQuery.isFetchingNextPage ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
                    {t("assets.loadMore")}
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="shrink-0 border-b border-slate-100 p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t("sharing.sharedWithMeSearchPlaceholder")}
                    aria-label={t("sharing.sharedWithMeSearchPlaceholder")}
                    className="h-9 pl-9 pr-9"
                  />
                  {search ? (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2"
                      aria-label={t("assets.clearSearch")}
                      onClick={clearSearch}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                </div>
                <div className="min-w-0 sm:w-[240px] sm:shrink-0">
                  <SharedAssetsDateRangeFilter
                    sharedFrom={sharedFrom}
                    sharedTo={sharedTo}
                    timeRangeLabel={t("sharing.sharedWithMeTimeRange")}
                    startDateLabel={t("sharing.sharedWithMeStartDate")}
                    endDateLabel={t("sharing.sharedWithMeEndDate")}
                    clearLabel={t("sharing.sharedWithMeClearTime")}
                    allLabel={t("sharing.sharedWithMeAllDates")}
                    doneLabel={t("sharing.sharedWithMeDone")}
                    onChangeFrom={updateSharedFrom}
                    onChangeTo={updateSharedTo}
                    onClear={() => {
                      setSharedFrom("");
                      setSharedTo("");
                    }}
                  />
                </div>
              </div>
            </div>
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
                  {hasFilters ? <SearchX className="h-9 w-9 text-slate-300" /> : <Users className="h-9 w-9 text-slate-300" />}
                  <p className="mt-3 text-sm font-medium">{hasFilters ? t("assets.noMatches") : t("assets.empty")}</p>
                  {hasFilters ? (
                    <Button size="sm" variant="outline" className="mt-3" onClick={clearFilters}>
                      {t("sharing.sharedWithMeClearFilters")}
                    </Button>
                  ) : null}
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
                          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                            <span className="truncate">{t("sharing.sharedWithMeOwner", { owner: asset.owner.displayName || asset.owner.username })}</span>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">{formatSharedAssetTimestamp(asset.sharedAt, i18n.resolvedLanguage || i18n.language)}</span>
                            {asset.path.length > 0 ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{asset.path.map((item) => item.name).join(" / ")}</span>
                              </>
                            ) : null}
                          </span>
                        </span>
                        {asset.targetType === "folder" ? <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" /> : <Download className="h-4 w-4 shrink-0 text-slate-400" />}
                      </button>
                    ))}
                  </div>
                  {assetsQuery.hasNextPage ? (
                    <div className="flex justify-center border-t border-slate-100 p-4">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={assetsQuery.isFetchingNextPage || assetsQuery.isFetching}
                        onClick={() => void assetsQuery.fetchNextPage()}
                      >
                        {assetsQuery.isFetchingNextPage ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
                        {t("assets.loadMore")}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
