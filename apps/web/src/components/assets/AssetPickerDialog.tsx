import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  File,
  Folder,
  Image as ImageIcon,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ResourceListItem } from "@edgeever/shared";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import { Button, DARK_ACTION_SURFACE_CLASS_NAME } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatBytes } from "@/lib/format-bytes";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";
import { AssetFolderTreeSelect } from "./AssetFolderTreeSelect";

type AssetPickerTab = "all" | "image" | "document" | "other";

export const AssetPickerDialog = ({
  open,
  repository,
  readOnly = false,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  repository: EdgeEverRepository;
  readOnly?: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (resources: ResourceListItem[]) => void | Promise<void>;
}) => {
  const { t } = useTranslation();
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [tab, setTab] = useState<AssetPickerTab>("all");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [selected, setSelected] = useState<Map<string, ResourceListItem>>(() => new Map());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const treeQuery = useQuery({
    queryKey: ["asset-picker-folders"],
    queryFn: () => repository.listResourceFolderTree(),
    enabled: open,
    retry: false,
  });
  const folders = treeQuery.data?.folders ?? [];
  const rootFolder = folders[0] ?? null;

  useEffect(() => {
    if (!open) return;
    setCurrentFolderId(rootFolder?.id ?? null);
    setTab("all");
    setSearch("");
    setSelected(new Map());
    setSubmitError(null);
  }, [open, rootFolder?.id]);

  const folderQuery = useInfiniteQuery({
    queryKey: ["asset-picker-folder", currentFolderId, deferredSearch],
    queryFn: ({ pageParam }) => repository.listResourceFolderItems(currentFolderId!, {
      query: deferredSearch || null,
      cursor: pageParam as string | null,
      limit: 60,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: open && tab === "all" && Boolean(currentFolderId),
    retry: false,
  });
  const libraryQuery = useInfiniteQuery({
    queryKey: ["asset-picker-library", tab, deferredSearch],
    queryFn: ({ pageParam }) => repository.listAssetLibrary({
      category: tab === "all" ? null : tab,
      query: deferredSearch || null,
      cursor: pageParam as string | null,
      limit: 60,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: open && tab !== "all",
    retry: false,
  });

  const activeQuery = tab === "all" ? folderQuery : libraryQuery;
  const resources = useMemo(() => tab === "all"
    ? folderQuery.data?.pages.flatMap((page) => page.resources) ?? []
    : libraryQuery.data?.pages.flatMap((page) => page.resources) ?? [], [folderQuery.data, libraryQuery.data, tab]);
  const currentFolders = tab === "all" ? folderQuery.data?.pages[0]?.folders ?? [] : [];
  const breadcrumb = tab === "all" ? folderQuery.data?.pages[0]?.breadcrumb ?? [] : [];
  const selectedResources = [...selected.values()];

  const toggle = (resource: ResourceListItem) => {
    setSubmitError(null);
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(resource.id)) next.delete(resource.id);
      else next.set(resource.id, resource);
      return next;
    });
  };

  const submit = async () => {
    if (selectedResources.length === 0 || submitting || readOnly) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSelect(selectedResources);
      onOpenChange(false);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : t("assets.picker.insertFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!submitting) onOpenChange(nextOpen); }}>
      <DialogContent className="flex max-h-[88dvh] max-w-5xl flex-col gap-0 overflow-hidden p-0" aria-describedby={undefined}>
        <DialogHeader className="border-b border-slate-200 px-5 py-4 text-left">
          <DialogTitle>{t("assets.picker.title")}</DialogTitle>
          <DialogDescription>{t("assets.picker.description")}</DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[13rem_minmax(0,1fr)]">
          <aside className="hidden min-h-0 border-r border-slate-200 bg-slate-50/60 p-3 md:block">
            {treeQuery.isLoading ? (
              <Loader2 className="mx-auto mt-5 h-4 w-4 animate-spin text-slate-400" />
            ) : (
              <AssetFolderTreeSelect
                folders={folders}
                value={currentFolderId}
                ariaLabel={t("assets.picker.folders")}
                onChange={(folderId) => {
                  setTab("all");
                  setCurrentFolderId(folderId);
                }}
                className="max-h-full border-0 bg-transparent"
              />
            )}
          </aside>

          <section className="flex min-h-0 flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-0.5" role="tablist" aria-label={t("assets.picker.categories")}>
                {(["all", "image", "document", "other"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={tab === item}
                    className={cn(
                      "h-8 shrink-0 rounded px-2.5 text-xs font-medium transition-colors",
                      tab === item ? "bg-card text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-950",
                    )}
                    onClick={() => setTab(item)}
                  >
                    {t(`assets.filters.${item}`)}
                  </button>
                ))}
              </div>
              <div className="relative min-w-40 flex-1">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("assets.picker.search")}
                  className="h-9 pl-8 pr-8 text-xs"
                />
                {search ? (
                  <button
                    type="button"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label={t("common.clear")}
                    onClick={() => setSearch("")}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>

            {tab === "all" && breadcrumb.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
                {breadcrumb.map((item, index) => (
                  <span key={item.id} className="flex items-center gap-1">
                    {index > 0 ? <span aria-hidden="true">/</span> : null}
                    <button
                      type="button"
                      className="rounded px-1 py-0.5 hover:bg-slate-100 hover:text-slate-900"
                      onClick={() => setCurrentFolderId(item.id)}
                    >
                      {item.name}
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {activeQuery.isLoading ? (
                <div className="flex min-h-44 items-center justify-center" role="status">
                  <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                </div>
              ) : activeQuery.isError ? (
                <div className="flex min-h-44 flex-col items-center justify-center gap-3 text-center">
                  <p className="text-xs text-rose-600">{t("assets.picker.loadFailed")}</p>
                  <Button size="sm" variant="outline" onClick={() => void activeQuery.refetch()}>{t("common.retry")}</Button>
                </div>
              ) : currentFolders.length === 0 && resources.length === 0 ? (
                <div className="flex min-h-44 flex-col items-center justify-center text-center text-slate-500">
                  <File className="h-8 w-8 text-slate-300" />
                  <p className="mt-2 text-xs">{t("assets.picker.empty")}</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {currentFolders.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      className="flex min-h-11 w-full items-center gap-3 rounded-md px-2.5 py-2 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                      onClick={() => setCurrentFolderId(folder.id)}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700">
                        <Folder className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-900">{folder.name}</span>
                      <ChevronLeft className="h-4 w-4 rotate-180 text-slate-400" />
                    </button>
                  ))}
                  {resources.map((resource) => {
                    const checked = selected.has(resource.id);
                    return (
                      <button
                        key={resource.id}
                        type="button"
                        aria-pressed={checked}
                        className={cn(
                          "flex min-h-12 w-full items-center gap-3 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                          checked ? "border-slate-900 bg-slate-50" : "border-transparent hover:bg-slate-50",
                        )}
                        onClick={() => toggle(resource)}
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-100 bg-slate-50">
                          {resource.kind === "image" ? (
                            <img src={resource.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                          ) : (
                            <AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} className="h-4 w-4 text-slate-600" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-slate-900">{resource.filename || resource.id}</span>
                          <span className="mt-0.5 block truncate text-xs text-slate-500">
                            {formatBytes(resource.byteSize)}
                            {resource.folderPath?.length ? ` · ${resource.folderPath.map((item) => item.name).join(" / ")}` : ""}
                          </span>
                        </span>
                        <span className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded border",
                          checked ? "border-primary bg-primary text-primary-foreground" : "border-slate-300 bg-card text-transparent",
                          checked && DARK_ACTION_SURFACE_CLASS_NAME,
                        )}>
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    );
                  })}
                  {activeQuery.hasNextPage ? (
                    <div className="flex justify-center py-3">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={activeQuery.isFetchingNextPage}
                        onClick={() => void activeQuery.fetchNextPage()}
                      >
                        {activeQuery.isFetchingNextPage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        {t("assets.loadMore")}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </section>
        </div>

        {submitError ? <p className="border-t border-rose-100 bg-rose-50 px-5 py-2 text-xs text-rose-700" role="alert">{submitError}</p> : null}
        <DialogFooter className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 sm:flex-row">
          <span className="text-xs text-slate-500">{t("assets.picker.selected", { count: selectedResources.length })}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>{t("common.cancel")}</Button>
            <Button variant="solid" onClick={() => void submit()} disabled={selectedResources.length === 0 || submitting || readOnly}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
              {t("assets.picker.insert", { count: selectedResources.length })}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
