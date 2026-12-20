import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertCircle, AlertTriangle, Check, CheckSquare, ChevronLeft, ChevronRight, Download, FilePlus2,
  FolderPlus, Grid, HardDrive, List, Loader2, MoveRight, Paperclip, RotateCcw, Search, Share2,
  SlidersHorizontal, Trash2, Upload, Users, X,
} from "lucide-react";
import { isPdfAttachment, type ResolvedNoteProse, type ResourceListItem } from "@edgeever/shared";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import { DeferredToolLoading } from "@/components/DeferredToolLoading";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { ExecutionCenterButton } from "@/components/execution/ExecutionCenterButton";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatBytes } from "@/lib/format-bytes";
import { buildAssetArchiveFilename, buildSelectionArchiveFilename, downloadAssetArchive, downloadAssetFile } from "@/lib/asset-download";
import {
  createAssetUploadItems,
  resetFailedAssetUploadItems,
  runAssetUploadBatch,
  type AssetUploadItem,
} from "@/lib/asset-upload-batch";
import { isResourceInUseError, parseResourceInUseError } from "@/lib/asset-delete-references";
import type { EdgeEverRepository } from "@/lib/repository";
import { RESOURCES_REFRESHED_EVENT, type ResourceListResult } from "@/lib/resource-summary-cache";
import { cn } from "@/lib/utils";
import { WORKSPACE_PAGE_TITLE_CLASSNAME } from "@/lib/workspace-ui";
import { flattenAssetFolderTree } from "./assets/AssetFolderTreeSelect";
import "./assets/assets-pane.css";
import { AssetShareDialog, type AssetShareTarget } from "./dialogs/AssetShareDialog";
import { BulkAssetShareDialog } from "./dialogs/BulkAssetShareDialog";
import {
  ASSET_SEARCH_HIT_LIMIT,
  ASSETS_LAYOUT_STORAGE_KEY,
  ASSETS_NARROW_VIEWPORT_QUERY,
  canEditResource,
  countAssetUploadItems,
  EMPTY_SUMMARY,
  entryKey,
  getUploadErrorMessage,
  readStoredLayoutMode,
  resolveLayoutMode,
  toResourceListItem,
  type AssetEntry,
  type AssetTab,
  type BlockedResourceDeleteState,
  type LayoutMode,
  type NameDialogState,
  type ResourceDeleteBlock,
  type TextDocumentState,
} from "./assets-pane-model";
import {
  AssetGridItem,
  AssetListItem,
  AssetNameDialog,
  AssetSearchFolderRow,
  AssetSearchRow,
  getNameDialogCopy,
  MoveEntriesDialog,
  NewTextDialog,
  ResourceDeleteBlockedDialog,
  SelectionActionButton,
  ToolbarIconButton,
} from "./AssetsPaneParts";

export { formatBytes };

const AssetLightbox = lazy(() => import("./AssetLightbox").then((module) => ({ default: module.AssetLightbox })));
const AssetTextEditor = lazy(() => import("./AssetTextEditor").then((module) => ({ default: module.AssetTextEditor })));
const PdfViewer = lazy(() => import("@/components/pdf/PdfViewer").then((module) => ({ default: module.PdfViewer })));
const ShareManagementCard = lazy(() => import("./settings/ShareManagementCard").then((module) => ({ default: module.ShareManagementCard })));

interface AssetsPaneProps {
  onClose: () => void;
  repository: EdgeEverRepository;
  onOpenExecutionCenter: () => void;
  noteProse: ResolvedNoteProse;
  onOpenMemo: (memoId: string, notebookId: string) => void;
  userId: string | null;
  refreshWorkspaceAfterChange: () => Promise<void>;
}

export const AssetsPane = ({ onClose, repository, onOpenExecutionCenter, noteProse, onOpenMemo, userId, refreshWorkspaceAfterChange }: AssetsPaneProps) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<AssetTab>("all");
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(resolveLayoutMode);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedEntries, setSelectedEntries] = useState<Map<string, AssetEntry>>(() => new Map());
  const [nameDialog, setNameDialog] = useState<NameDialogState | null>(null);
  const [newTextOpen, setNewTextOpen] = useState(false);
  const [moveEntries, setMoveEntries] = useState<AssetEntry[] | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssetEntry | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [blockedDelete, setBlockedDelete] = useState<BlockedResourceDeleteState | null>(null);
  const [bulkShareOpen, setBulkShareOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<AssetShareTarget | null>(null);
  const [sharedAssetsOpen, setSharedAssetsOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [textDocument, setTextDocument] = useState<TextDocumentState | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxResources, setLightboxResources] = useState<ResourceListItem[]>([]);
  const [pdfPreview, setPdfPreview] = useState<ResourceListItem | null>(null);
  const [pdfPreviewResources, setPdfPreviewResources] = useState<ResourceListItem[]>([]);
  const [feedback, setFeedback] = useState<{ tone: "info" | "error"; message: string } | null>(null);
  const [uploadItems, setUploadItems] = useState<AssetUploadItem[]>([]);
  const [uploadBatchFolderId, setUploadBatchFolderId] = useState<string | null>(null);
  const [uploadBatchRunning, setUploadBatchRunning] = useState(false);
  const uploadBatchRunningRef = useRef(false);
  const [downloadPending, setDownloadPending] = useState(false);

  const applyLayoutMode = (mode: LayoutMode) => {
    setLayoutMode(mode);
    try {
      localStorage.setItem(ASSETS_LAYOUT_STORAGE_KEY, mode);
    } catch {
      // Keep the choice for this session when storage is unavailable.
    }
  };

  useEffect(() => {
    const media = window.matchMedia(ASSETS_NARROW_VIEWPORT_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      if (readStoredLayoutMode()) return;
      setLayoutMode(event.matches ? "list" : "grid");
    };
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, []);

  const treeQuery = useQuery({
    queryKey: ["asset-folder-tree"],
    queryFn: () => repository.listResourceFolderTree(),
    retry: false,
  });
  const folderTree = treeQuery.data?.folders ?? [];
  const rootFolder = folderTree[0] ?? null;
  const folderParentIds = useMemo(
    () => new Map(flattenAssetFolderTree(folderTree).map(({ folder }) => [folder.id, folder.parentId])),
    [folderTree],
  );

  useEffect(() => {
    if (!currentFolderId && rootFolder) setCurrentFolderId(rootFolder.id);
  }, [currentFolderId, rootFolder]);

  const summaryQuery = useQuery({
    queryKey: ["asset-library-summary"],
    queryFn: () => repository.listAssetLibrary({ limit: 1 }),
    retry: false,
  });
  const summary = summaryQuery.data?.summary ?? EMPTY_SUMMARY;

  const folderQuery = useInfiniteQuery({
    queryKey: ["asset-folder-items", currentFolderId, deferredSearch],
    queryFn: ({ pageParam }) => repository.listResourceFolderItems(currentFolderId!, {
      query: deferredSearch || null, cursor: pageParam as string | null, limit: 60,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: tab === "all" && Boolean(currentFolderId),
    retry: false,
  });
  const libraryQuery = useInfiniteQuery({
    queryKey: ["asset-library-items", tab, deferredSearch],
    queryFn: ({ pageParam }) => repository.listAssetLibrary({
      category: tab === "all" ? null : tab, query: deferredSearch || null,
      cursor: pageParam as string | null, limit: 60,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: tab !== "all",
    retry: false,
  });

  // Attachment search covers the whole current folder subtree, so hits replace
  // the plain listing while a search term is active.
  const searching = tab === "all" && deferredSearch.length > 0;
  const hitsQuery = useQuery({
    queryKey: ["asset-folder-search-hits", currentFolderId, deferredSearch],
    queryFn: () => repository.listAssetFolderSearchHits(currentFolderId!, {
      query: deferredSearch, limit: ASSET_SEARCH_HIT_LIMIT,
    }),
    enabled: searching && Boolean(currentFolderId),
    retry: false,
  });
  const searchHits = searching ? hitsQuery.data?.hits ?? [] : [];

  const firstFolderPage = folderQuery.data?.pages[0];
  const currentFolders = tab === "all" ? firstFolderPage?.folders ?? [] : [];
  const resources = tab === "all"
    ? folderQuery.data?.pages.flatMap((page) => page.resources) ?? []
    : libraryQuery.data?.pages.flatMap((page) => page.resources) ?? [];
  const entries = useMemo<AssetEntry[]>(() => [
    ...currentFolders.map((folder): AssetEntry => ({ type: "folder", folder })),
    ...resources.map((resource): AssetEntry => ({ type: "resource", resource })),
  ], [currentFolders, resources]);
  const breadcrumb = tab === "all" ? firstFolderPage?.breadcrumb ?? [] : [];
  const activeLoading = tab === "all" ? folderQuery.isLoading : libraryQuery.isLoading;
  const activeError = tab === "all" ? folderQuery.error : libraryQuery.error;
  const hasNextPage = tab === "all" ? folderQuery.hasNextPage : libraryQuery.hasNextPage;
  const fetchingNextPage = tab === "all" ? folderQuery.isFetchingNextPage : libraryQuery.isFetchingNextPage;
  const selected = [...selectedEntries.values()];
  const uploadBatchCounts = useMemo(() => countAssetUploadItems(uploadItems), [uploadItems]);
  const uploadBatchFinished = uploadBatchCounts.succeeded + uploadBatchCounts.failed + uploadBatchCounts.skipped;

  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["asset-folder-tree"] }),
      queryClient.invalidateQueries({ queryKey: ["asset-folder-items"] }),
      queryClient.invalidateQueries({ queryKey: ["asset-library-items"] }),
      queryClient.invalidateQueries({ queryKey: ["asset-library-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["resources"] }),
    ]);
  }, [queryClient]);

  useEffect(() => {
    const handleResourcesRefreshed = (event: Event) => {
      if ((event as CustomEvent<ResourceListResult>).detail) void refresh();
    };
    window.addEventListener(RESOURCES_REFRESHED_EVENT, handleResourcesRefreshed);
    return () => window.removeEventListener(RESOURCES_REFRESHED_EVENT, handleResourcesRefreshed);
  }, [refresh]);

  useEffect(() => {
    setSelectedEntries(new Map());
    setSelectionMode(false);
    setFeedback(null);
    setBlockedDelete(null);
  }, [currentFolderId, tab]);

  useEffect(() => {
    if (!selectionMode) setSelectedEntries(new Map());
  }, [selectionMode]);

  const nameMutation = useMutation({
    mutationFn: async ({ dialog, name }: { dialog: NameDialogState; name: string }) => {
      if (dialog.mode === "create-folder") return repository.createResourceFolder({ name, parentId: dialog.parentId });
      if (dialog.mode === "rename-folder") return repository.renameResourceFolder(dialog.folder.id, name);
      return repository.renameAssetFile(dialog.resource.id, name);
    },
    onSuccess: async () => {
      setNameDialog(null);
      setFeedback({ tone: "info", message: t("assets.renameSucceeded") });
      await refresh();
    },
  });
  const createFolderMutation = useMutation({
    mutationFn: ({ parentId, name }: { parentId: string; name: string }) => repository.createResourceFolder({ name, parentId }),
  });
  const createTextMutation = useMutation({
    mutationFn: (input: { filename: string }) => repository.createTextResource({
      folderId: currentFolderId!, filename: input.filename, content: "",
    }),
    onSuccess: async ({ resource }) => {
      setNewTextOpen(false);
      setTextDocument({ resource: toResourceListItem(resource), mode: "edit" });
      await refresh();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: async (entry: AssetEntry) => entry.type === "folder"
      ? repository.deleteResourceFolder(entry.folder.id)
      : repository.deleteAssetFile(entry.resource.id),
    onSuccess: async () => {
      setDeleteTarget(null);
      await refresh();
    },
  });
  const bulkDeleteMutation = useMutation({
    mutationFn: async (items: AssetEntry[]) => {
      const failed: Array<{ entry: AssetEntry; error: unknown }> = [];
      let deleted = 0;
      for (const entry of items) {
        try {
          if (entry.type === "folder") await repository.deleteResourceFolder(entry.folder.id);
          else await repository.deleteAssetFile(entry.resource.id);
          deleted += 1;
        } catch (error) {
          failed.push({ entry, error });
        }
      }
      return { deleted, failed };
    },
    onSuccess: async (result) => {
      setBulkDeleteOpen(false);
      if (result.failed.length === 0) {
        setSelectionMode(false);
        setSelectedEntries(new Map());
      } else {
        setSelectedEntries(new Map(result.failed.map(({ entry }) => [entryKey(entry), entry])));
        const blocked = result.failed.flatMap(({ entry, error }): ResourceDeleteBlock[] => {
          if (entry.type !== "resource") return [];
          const details = parseResourceInUseError(error);
          return details ? [{ entry, details }] : [];
        });
        if (blocked.length > 0) {
          setBlockedDelete({
            blocks: blocked,
            otherFailureCount: result.failed.length - blocked.length,
          });
        } else if (result.failed.some(({ error }) => isResourceInUseError(error))) {
          setFeedback({
            tone: "error",
            message: t("assets.deleteBlockedDescription"),
          });
        } else {
          setFeedback({
            tone: "error",
            message: t("assets.batchDeletePartial", { deleted: result.deleted, failed: result.failed.length }),
          });
        }
      }
      await refresh();
    },
  });
  const moveMutation = useMutation({
    mutationFn: (targetFolderId: string) => {
      const targets = moveEntries ?? [];
      return repository.moveAssetEntries({
        resourceIds: targets.filter((entry): entry is Extract<AssetEntry, { type: "resource" }> => entry.type === "resource").map((entry) => entry.resource.id),
        folderIds: targets.filter((entry): entry is Extract<AssetEntry, { type: "folder" }> => entry.type === "folder").map((entry) => entry.folder.id),
        targetFolderId,
      });
    },
    onSuccess: async () => {
      setMoveEntries(null);
      setSelectionMode(false);
      setSelectedEntries(new Map());
      setFeedback({ tone: "info", message: t("assets.move.succeeded") });
      await refresh();
    },
  });

  const toggleEntry = (entry: AssetEntry) => {
    setSelectedEntries((current) => {
      const next = new Map(current);
      const key = entryKey(entry);
      if (next.has(key)) next.delete(key);
      else next.set(key, entry);
      return next;
    });
  };
  const beginSelection = (entry: AssetEntry) => { setSelectedEntries((current) => new Map(current).set(entryKey(entry), entry)); setSelectionMode(true); };
  const allVisibleSelected = entries.length > 0 && entries.every((entry) => selectedEntries.has(entryKey(entry)));

  const runUploadBatch = async (items: AssetUploadItem[], folderId: string) => {
    uploadBatchRunningRef.current = true;
    setUploadBatchRunning(true);
    setFeedback(null);
    try {
      const result = await runAssetUploadBatch({
        items,
        folderId,
        uploadFolderResource: (targetFolderId, file, options) =>
          repository.uploadFolderResource(targetFolderId, file, options),
        onItemChange: (id, patch) => {
          setUploadItems((current) => current.map((item) => (
            item.id === id ? { ...item, ...patch } : item
          )));
        },
      });
      if (result.succeeded > 0) await refresh();
    } finally {
      uploadBatchRunningRef.current = false;
      setUploadBatchRunning(false);
    }
  };

  const uploadFiles = async (files: File[]) => {
    if (!currentFolderId || files.length === 0 || uploadBatchRunningRef.current) return;
    const folderId = currentFolderId;
    const items = createAssetUploadItems(files);
    setUploadBatchFolderId(folderId);
    setUploadItems(items);
    await runUploadBatch(items, folderId);
  };

  const retryFailedUploads = () => {
    if (uploadBatchRunningRef.current) return;
    const folderId = uploadBatchFolderId ?? currentFolderId;
    if (!folderId) return;
    const retried = resetFailedAssetUploadItems(uploadItems);
    if (!retried.some((item) => item.status === "queued")) return;
    setUploadItems(retried);
    void runUploadBatch(retried, folderId);
  };

  const dismissUploadBatch = () => {
    if (uploadBatchRunningRef.current) return;
    setUploadItems([]);
    setUploadBatchFolderId(null);
  };

  const openResource = (resource: ResourceListItem, scope: ResourceListItem[] = resources) => {
    const previewScope = scope.some((item) => item.id === resource.id) ? scope : [resource];
    if (resource.kind === "image") {
      const images = previewScope.filter((item) => item.kind === "image");
      const index = images.findIndex((item) => item.id === resource.id);
      if (index >= 0) {
        setLightboxResources(images);
        setLightboxIndex(index);
      }
      return;
    }
    if (isPdfAttachment(resource.mimeType, resource.filename)) {
      setPdfPreviewResources(previewScope.filter((item) => isPdfAttachment(item.mimeType, item.filename)));
      setPdfPreview(resource);
      return;
    }
    if (canEditResource(resource)) {
      setTextDocument({ resource, mode: "preview" });
      return;
    }
    window.open(resource.url, "_blank", "noopener,noreferrer");
  };

  const searchResourceMutation = useMutation({
    mutationFn: (resourceId: string) => repository.getResource(resourceId),
    onSuccess: ({ resource }) => {
      const item = toResourceListItem(resource);
      openResource(item, [item]);
    },
    onError: () => setFeedback({ tone: "error", message: t("assets.searchHitOpenFailed") }),
  });
  const openingSearchResourceId = searchResourceMutation.isPending ? searchResourceMutation.variables : null;

  const openSearchFolder = (folderId: string | null) => {
    if (!folderId) return;
    setTab("all");
    setSearch("");
    setCurrentFolderId(folderId);
  };

  const showAdjacentPdf = useCallback((direction: -1 | 1) => {
    setPdfPreview((current) => {
      if (!current || pdfPreviewResources.length === 0) return current;
      const index = pdfPreviewResources.findIndex((resource) => resource.id === current.id);
      return pdfPreviewResources[(Math.max(0, index) + direction + pdfPreviewResources.length) % pdfPreviewResources.length] ?? current;
    });
  }, [pdfPreviewResources]);

  const openFolder = (folderId: string) => {
    setTab("all");
    setCurrentFolderId(folderId);
  };

  const goBack = () => {
    const treeParentId = currentFolderId && folderParentIds.has(currentFolderId)
      ? folderParentIds.get(currentFolderId) ?? null
      : null;
    const fallbackParent = tab === "all" && breadcrumb.length > 1
      ? breadcrumb[breadcrumb.length - 2]?.id ?? null
      : null;
    const parentId = treeParentId ?? fallbackParent;
    if (parentId) setCurrentFolderId(parentId);
    else onClose();
  };

  const downloadEntry = async (entry: AssetEntry) => {
    if (downloadPending) return;
    setDownloadPending(true);
    setFeedback(null);
    try {
      if (entry.type === "resource") {
        await downloadAssetFile(repository, entry.resource);
      } else {
        await downloadAssetArchive(repository, [{ type: "folder", folder: entry.folder }], buildAssetArchiveFilename(entry.folder.name));
      }
    } catch {
      setFeedback({ tone: "error", message: t("assets.downloadFailed") });
    } finally {
      setDownloadPending(false);
    }
  };

  const downloadSelected = async () => {
    if (downloadPending || selected.length === 0) return;
    setDownloadPending(true);
    setFeedback(null);
    try {
      await downloadAssetArchive(repository, selected, buildSelectionArchiveFilename());
    } catch {
      setFeedback({ tone: "error", message: t("assets.downloadFailed") });
    } finally {
      setDownloadPending(false);
    }
  };

  const nameDialogCopy = nameDialog ? getNameDialogCopy(t, nameDialog) : null;
  const singleDeleteDetails = deleteTarget?.type === "resource"
    ? parseResourceInUseError(deleteMutation.error)
    : null;
  const singleDeleteErrorIsReference = isResourceInUseError(deleteMutation.error);
  const singleDeleteError = !deleteMutation.error
    ? null
    : singleDeleteErrorIsReference
      ? t("assets.deleteBlockedDescription")
      : t("assets.deleteFailed");
  const closeSingleDelete = () => {
    deleteMutation.reset();
    setDeleteTarget(null);
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-card outline-none select-none">
      <header className="flex h-[calc(4rem+env(safe-area-inset-top))] shrink-0 items-end justify-between border-b border-slate-200 px-4 pb-3 pt-[env(safe-area-inset-top)] sm:px-6 lg:h-16 lg:items-center lg:pb-0 lg:pt-0">
        <div className="flex min-w-0 items-center gap-3">
          <ButtonTooltip title={t("common.back")}>
            <Button size="icon" variant="ghost" aria-label={t("common.back")} className="h-9 w-9" onClick={goBack}>
              <ChevronLeft className="h-5 w-5 text-slate-500" />
            </Button>
          </ButtonTooltip>
          <div className="min-w-0">
            <h1 className={`flex items-center gap-2 ${WORKSPACE_PAGE_TITLE_CLASSNAME}`}>
              <Paperclip className="h-4 w-4 text-slate-900" />{t("assets.title")}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1"><HardDrive className="h-3 w-3" />{formatBytes(summary.totalBytes)}</span>
              <span aria-hidden="true">·</span><span>{t("assets.fileCount", { count: summary.totalCount })}</span>
              <span aria-hidden="true">·</span><span>{t("assets.imageCount", { count: summary.imageCount })}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ExecutionCenterButton onClick={onOpenExecutionCenter} />
        </div>
      </header>

      {/* The slate ramp inverts in dark mode (globals/theme-tokens.css), so these rows must not
          add `dark:` slate or rose overrides: that flips them back to light surfaces. */}
      <div data-testid="assets-toolbar" data-layout="upstream" className="assets-toolbar shrink-0 border-b border-slate-100 bg-card p-4">
        <div className="assets-toolbar-layout mx-auto w-full max-w-6xl">
          <div className="assets-toolbar-location">
            <div className="assets-toolbar-categories flex min-w-0 items-center">
              <div className="assets-category-tabs flex min-w-0 items-center gap-1 overflow-x-auto" role="tablist" aria-label={t("assets.categories")}>
                {(["all", "image", "document", "other"] as const).map((item) => (
                  <button key={item} type="button" role="tab" aria-selected={!sharedAssetsOpen && tab === item}
                    className={cn("edgeever-coarse-target shrink-0 rounded-lg border border-transparent px-3 py-1.5 text-xs transition-colors", !sharedAssetsOpen && tab === item ? "bg-workspace-selection font-semibold text-slate-950" : "font-medium text-slate-600 hover:bg-slate-100")}
                    onClick={() => setTab(item)}>{t(`assets.filters.${item}`)}</button>
                ))}
                <button
                  type="button"
                  role="tab"
                  aria-selected={sharedAssetsOpen}
                  aria-haspopup="dialog"
                  className={cn(
                    "edgeever-coarse-target shrink-0 rounded-lg border border-transparent px-3 py-1.5 text-xs transition-colors",
                    sharedAssetsOpen ? "bg-workspace-selection font-semibold text-slate-950" : "font-medium text-slate-600 hover:bg-slate-100",
                  )}
                  onClick={() => setSharedAssetsOpen(true)}
                >
                  {t("nav.sharedWithMe")}
                </button>
              </div>
            </div>
            <nav data-root={tab === "all" && breadcrumb.length <= 1 ? "true" : "false"} className="assets-toolbar-path flex min-w-0 items-center gap-1 text-xs text-slate-500" aria-label={t("assets.breadcrumb")}>
              {tab === "all" ? breadcrumb.map((item, index) => (
                <span key={item.id} className="flex shrink-0 items-center gap-1">
                  {index > 0 ? <ChevronRight className="h-3 w-3 text-slate-300" /> : null}
                  <button type="button" className={cn("max-w-48 truncate rounded px-1.5 py-1 hover:bg-slate-100 hover:text-slate-900", item.id === currentFolderId && "font-semibold text-slate-900")} onClick={() => setCurrentFolderId(item.id)}>{item.name}</button>
                </span>
              )) : (
                <span className="shrink-0 py-1">
                  {tab === "image" ? t("assets.globalCategory.image") : tab === "document" ? t("assets.globalCategory.document") : t("assets.globalCategory.other")}
                </span>
              )}
            </nav>
          </div>

          <div className="assets-toolbar-tools flex min-w-0 items-center gap-2">
            <div className="assets-toolbar-search-row relative min-w-0">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input type="text" placeholder={t("assets.searchPlaceholder")} aria-label={t("assets.searchPlaceholder")}
                value={search} onChange={(event) => setSearch(event.target.value)}
                className="assets-toolbar-search min-h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-8 text-xs text-slate-800 placeholder:text-slate-400 transition-colors focus:border-slate-400 focus:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-slate-400/30" />
              {search ? (
                <button type="button" className="assets-toolbar-search-clear absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={t("common.clear")} onClick={() => setSearch("")}><X className="h-3 w-3" /></button>
              ) : null}
              <span className="assets-toolbar-tools-toggle absolute right-1 top-1/2 -translate-y-1/2">
                <ButtonTooltip title={t("mobileSheets.more")}>
                  <button
                    type="button"
                    className={cn(
                      "edgeever-touch-hit relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70",
                      mobileToolsOpen && "bg-slate-100 text-slate-700",
                    )}
                    aria-label={t("mobileSheets.more")}
                    aria-expanded={mobileToolsOpen}
                    onClick={() => setMobileToolsOpen((open) => !open)}
                  >
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  </button>
                </ButtonTooltip>
              </span>
            </div>
            <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void uploadFiles(files);
            }} />
            <div className="assets-toolbar-actions min-w-0 shrink-0 items-center gap-2" data-open={mobileToolsOpen ? "true" : "false"}>
              <div className="assets-toolbar-group flex min-h-9 shrink-0 items-center divide-x divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/50 p-0.5">
                <ToolbarIconButton title={t("assets.newFolder")} disabled={!currentFolderId} onClick={() => { setMobileToolsOpen(false); setNameDialog({ mode: "create-folder", parentId: currentFolderId! }); }}><FolderPlus className="h-4 w-4" /></ToolbarIconButton>
                <ToolbarIconButton title={t("assets.newText.action")} disabled={!currentFolderId} onClick={() => { setMobileToolsOpen(false); setNewTextOpen(true); }}><FilePlus2 className="h-4 w-4" /></ToolbarIconButton>
                <ToolbarIconButton title={t("assets.upload")} disabled={!currentFolderId || uploadBatchRunning} onClick={() => { setMobileToolsOpen(false); fileInputRef.current?.click(); }}>
                  {uploadBatchRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                </ToolbarIconButton>
                {selectionMode ? null : (
                  <ButtonTooltip title={t("assets.select")}>
                    <button
                      type="button"
                      disabled={entries.length === 0}
                      aria-label={t("assets.select")}
                      className="assets-toolbar-select edgeever-touch-hit relative flex h-8 w-8 shrink-0 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-40"
                      onClick={() => {
                        setSelectionMode(true);
                        setMobileToolsOpen(false);
                      }}
                    >
                      <CheckSquare className="h-4 w-4" />
                    </button>
                  </ButtonTooltip>
                )}
              </div>
              <div className="assets-toolbar-group flex min-h-9 shrink-0 items-center divide-x divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/50 p-0.5">
                <ToolbarIconButton title={t("assets.gridView")} active={layoutMode === "grid"} onClick={() => applyLayoutMode("grid")}><Grid className="h-4 w-4" /></ToolbarIconButton>
                <ToolbarIconButton title={t("assets.listView")} active={layoutMode === "list"} onClick={() => applyLayoutMode("list")}><List className="h-4 w-4" /></ToolbarIconButton>
              </div>
            </div>
          </div>
        </div>
          {selectionMode ? (
            /* The bar lives inside the padded toolbar, so it inherits the same inset as the search field. */
            <div className="mx-auto mt-3 w-full max-w-6xl">
              <div className="flex w-full items-center divide-x divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-slate-50/50 p-0.5">
                <SelectionActionButton
                  label={allVisibleSelected ? t("assets.deselectAll") : t("assets.selectAll")}
                  hideLabelOnNarrow={false}
                  disabled={entries.length === 0}
                  onClick={() => setSelectedEntries(allVisibleSelected ? new Map() : new Map(entries.map((entry) => [entryKey(entry), entry])))}
                />
                <SelectionActionButton label={t("assets.move.action")} disabled={selected.length === 0} onClick={() => setMoveEntries(selected)}><MoveRight className="h-4 w-4" /></SelectionActionButton>
                <SelectionActionButton label={t("assets.share.action")} disabled={selected.length === 0} onClick={() => setBulkShareOpen(true)}><Share2 className="h-4 w-4" /></SelectionActionButton>
                <SelectionActionButton label={t("assets.download")} title={t("assets.downloadSelected", { count: selected.length })} disabled={selected.length === 0 || downloadPending} onClick={() => void downloadSelected()}>
                  {downloadPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                </SelectionActionButton>
                <SelectionActionButton label={t("common.delete")} title={t("assets.deleteSelected", { count: selected.length })} danger disabled={selected.length === 0} onClick={() => setBulkDeleteOpen(true)}><Trash2 className="h-4 w-4" /></SelectionActionButton>
                <SelectionActionButton label={t("common.cancel")} onClick={() => setSelectionMode(false)}><X className="h-4 w-4" /></SelectionActionButton>
                <span className="flex h-8 shrink-0 items-center whitespace-nowrap px-2 text-xs font-medium text-slate-500">{t("assets.selectedCount", { count: selected.length })}</span>
              </div>
            </div>
          ) : null}

          {uploadItems.length > 0 ? (
            <section className="mx-auto mt-3 w-full max-w-6xl overflow-hidden rounded-lg border border-slate-200 bg-workspace-canvas" aria-label={t("assets.upload")}>
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2">
                {uploadBatchRunning ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-600" />
                ) : uploadBatchCounts.failed > 0 ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                ) : uploadBatchCounts.succeeded > 0 ? (
                  <Check className="h-4 w-4 shrink-0 text-slate-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800" role="status" aria-live="polite">
                    {t("assets.uploadBatchProgress", { completed: uploadBatchFinished, total: uploadItems.length })}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {t("assets.uploadBatchResult", uploadBatchCounts)}
                  </p>
                </div>
                {uploadBatchCounts.failed > 0 ? (
                  <Button size="sm" variant="outline" disabled={uploadBatchRunning} onClick={retryFailedUploads}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t("assets.retryFailedUploads", { count: uploadBatchCounts.failed })}
                  </Button>
                ) : null}
                {!uploadBatchRunning ? (
                  <ButtonTooltip title={t("common.close")}>
                    <Button size="icon-sm" variant="ghost" aria-label={t("common.close")} onClick={dismissUploadBatch}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </ButtonTooltip>
                ) : null}
              </div>
              <div className="max-h-60 overflow-y-auto">
                {uploadItems.map((item) => {
                  const errorMessage = item.status === "failed" ? getUploadErrorMessage(item.error) : null;
                  const statusLabel = item.status === "uploading"
                    ? t("assets.uploadStatus.uploading", { percent: item.percent })
                    : t(`assets.uploadStatus.${item.status}`);
                  return (
                    <div key={item.id} className="flex items-start gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                        {item.status === "uploading" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" />
                        ) : item.status === "succeeded" ? (
                          <Check className="h-3.5 w-3.5 text-slate-600" />
                        ) : item.status === "failed" ? (
                          <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
                        ) : item.status === "skipped" ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        ) : (
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <span className="truncate text-xs font-medium text-slate-700">{item.file.name}</span>
                          <span className={cn(
                            "shrink-0 text-[11px] font-medium",
                            item.status === "failed" ? "text-rose-600"
                              : item.status === "succeeded" ? "text-slate-700"
                                : item.status === "skipped" ? "text-amber-700"
                                  : "text-slate-500",
                          )}>{statusLabel}</span>
                        </div>
                        {item.status === "uploading" ? (
                          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-sky-100" role="progressbar"
                            aria-label={item.file.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.percent}>
                            <div className="h-full rounded-full bg-sky-500 transition-[width] duration-200" style={{ width: `${item.percent}%` }} />
                          </div>
                        ) : null}
                        {errorMessage ? (
                          <p className="mt-1 max-h-8 overflow-hidden break-words text-[11px] leading-4 text-rose-600">{errorMessage}</p>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
          {feedback ? (
            <div role="status" className={cn("mx-auto mt-3 flex w-full max-w-6xl items-start gap-2 rounded-md border px-3 py-2 text-xs", feedback.tone === "error" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 bg-slate-50 text-slate-700")}>
              {feedback.tone === "error" ? <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
              <span className="min-w-0 flex-1">{feedback.message}</span>
              <button type="button" className="rounded p-0.5 hover:bg-black/5" aria-label={t("common.close")} onClick={() => setFeedback(null)}><X className="h-3.5 w-3.5" /></button>
            </div>
          ) : null}
      </div>

      <main className="flex-1 overflow-y-auto bg-workspace-canvas px-4 py-5 sm:px-6">
        <div className="assets-content mx-auto w-full max-w-6xl">
          {searching ? (
            hitsQuery.isPending ? (
              <div className="flex min-h-80 flex-col items-center justify-center text-slate-400" role="status">
                <Loader2 className="h-7 w-7 animate-spin" /><span className="mt-2 text-xs">{t("assets.loading")}</span>
              </div>
            ) : hitsQuery.isError ? (
              <div className="flex min-h-80 flex-col items-center justify-center gap-3 text-center">
                <AlertCircle className="h-8 w-8 text-rose-400" />
                <p className="text-sm font-medium text-slate-700">{t("assets.loadFailed")}</p>
                <Button size="sm" variant="outline" onClick={() => void hitsQuery.refetch()}>{t("common.retry")}</Button>
              </div>
            ) : searchHits.length === 0 ? (
              <div className="flex min-h-80 flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-200 bg-card px-6 py-20 text-center">
                <Paperclip className="h-9 w-9 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-600">{t("assets.noMatches")}</p>
                <p className="mt-1 max-w-md text-xs leading-5 text-slate-400">{t("assets.noMatchesDescription")}</p>
              </div>
            ) : (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>{t("assets.searchHitsCount", { count: searchHits.length })}</span>
                  {searchHits.length >= ASSET_SEARCH_HIT_LIMIT ? (
                    <span>{t("assets.searchHitsTruncated", { count: ASSET_SEARCH_HIT_LIMIT })}</span>
                  ) : null}
                </div>
                <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-card">
                  {searchHits.map((hit) => hit.targetType === "folder" ? (
                    <AssetSearchFolderRow
                      key={`folder:${hit.id}`}
                      folder={{ id: hit.id, name: hit.title }}
                      parentPath={hit.folderPath || t("assets.searchHitCurrentFolder")}
                      relativePath={hit.relativePath}
                      depth={0}
                      repository={repository}
                      openingResourceId={openingSearchResourceId}
                      onOpenFolder={openSearchFolder}
                      onOpenResource={openResource}
                    />
                  ) : (
                    <AssetSearchRow
                      key={`resource:${hit.id}`}
                      title={hit.title}
                      parentPath={hit.folderPath || t("assets.searchHitCurrentFolder")}
                      depth={0}
                      icon={<AttachmentFileIcon mimeType={hit.mimeType} filename={hit.title} />}
                      primaryLabel={t("assets.searchHitPreviewFileAria", { path: hit.relativePath })}
                      enterFolderLabel={t("assets.searchHitEnterFileFolderAria", { path: hit.relativePath })}
                      busy={openingSearchResourceId === hit.resourceId}
                      onPrimary={() => hit.resourceId && searchResourceMutation.mutate(hit.resourceId)}
                      onEnterFolder={hit.folderId ? () => openSearchFolder(hit.folderId) : undefined}
                    />
                  ))}
                </div>
              </div>
            )
          ) : treeQuery.isLoading || activeLoading ? (
            <div className="flex min-h-80 flex-col items-center justify-center text-slate-400" role="status">
              <Loader2 className="h-7 w-7 animate-spin" /><span className="mt-2 text-xs">{t("assets.loading")}</span>
            </div>
          ) : treeQuery.isError || activeError ? (
            <div className="flex min-h-80 flex-col items-center justify-center gap-3 text-center">
              <AlertCircle className="h-8 w-8 text-rose-400" />
              <p className="text-sm font-medium text-slate-700">{t("assets.loadFailed")}</p>
              <Button size="sm" variant="outline" onClick={() => void (tab === "all" ? folderQuery.refetch() : libraryQuery.refetch())}>{t("common.retry")}</Button>
            </div>
          ) : entries.length === 0 ? (
            <div className="flex min-h-80 flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-200 bg-card px-6 py-20 text-center">
              <Paperclip className="h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-600">{search ? t("assets.noMatches") : t("assets.empty")}</p>
              <p className="mt-1 max-w-md text-xs leading-5 text-slate-400">{search ? t("assets.noMatchesDescription") : t("assets.emptyDescription")}</p>
              {!search ? <Button className="mt-4" size="sm" variant="solid" disabled={!currentFolderId || uploadBatchRunning} onClick={() => fileInputRef.current?.click()}>{uploadBatchRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}{t("assets.upload")}</Button> : null}
            </div>
          ) : layoutMode === "grid" ? (
            <div className="assets-grid">
              {entries.map((entry) => (
                <AssetGridItem key={entryKey(entry)} entry={entry} selected={selectedEntries.has(entryKey(entry))} selectionMode={selectionMode}
                  onToggle={() => toggleEntry(entry)} onOpen={() => entry.type === "folder" ? openFolder(entry.folder.id) : openResource(entry.resource)}
                  onSelect={() => beginSelection(entry)}
                  onDownload={() => void downloadEntry(entry)} downloadDisabled={downloadPending}
                  onEdit={entry.type === "resource" && canEditResource(entry.resource) ? () => setTextDocument({ resource: entry.resource, mode: "edit" }) : undefined}
                  onRename={() => setNameDialog(entry.type === "folder" ? { mode: "rename-folder", folder: entry.folder } : { mode: "rename-resource", resource: entry.resource })}
                  onShare={() => setShareTarget(entry.type === "folder" ? { folderId: entry.folder.id, name: entry.folder.name } : { resourceId: entry.resource.id, name: entry.resource.filename || entry.resource.id, textResource: entry.resource.editable })}
                  onMove={() => setMoveEntries([entry])}
                  onDelete={() => { deleteMutation.reset(); setDeleteTarget(entry); }}
                />
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-card">
              {entries.map((entry) => (
                <AssetListItem key={entryKey(entry)} entry={entry} selected={selectedEntries.has(entryKey(entry))} selectionMode={selectionMode}
                  onToggle={() => toggleEntry(entry)} onOpen={() => entry.type === "folder" ? openFolder(entry.folder.id) : openResource(entry.resource)}
                  onSelect={() => beginSelection(entry)}
                  onDownload={() => void downloadEntry(entry)} downloadDisabled={downloadPending}
                  onEdit={entry.type === "resource" && canEditResource(entry.resource) ? () => setTextDocument({ resource: entry.resource, mode: "edit" }) : undefined}
                  onRename={() => setNameDialog(entry.type === "folder" ? { mode: "rename-folder", folder: entry.folder } : { mode: "rename-resource", resource: entry.resource })}
                  onShare={() => setShareTarget(entry.type === "folder" ? { folderId: entry.folder.id, name: entry.folder.name } : { resourceId: entry.resource.id, name: entry.resource.filename || entry.resource.id, textResource: entry.resource.editable })}
                  onMove={() => setMoveEntries([entry])}
                  onDelete={() => { deleteMutation.reset(); setDeleteTarget(entry); }}
                />
              ))}
            </div>
          )}
          {!searching && hasNextPage ? (
            <div className="mt-5 flex justify-center">
              <Button size="sm" variant="outline" disabled={fetchingNextPage} onClick={() => void (tab === "all" ? folderQuery.fetchNextPage() : libraryQuery.fetchNextPage())}>
                {fetchingNextPage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}{t("assets.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      </main>

      {nameDialog && nameDialogCopy ? (
        <AssetNameDialog title={nameDialogCopy.title} description={nameDialogCopy.description} initialName={nameDialogCopy.initialName}
          submitLabel={nameDialog.mode === "create-folder" ? t("assets.newFolder") : t("common.save")}
          busy={nameMutation.isPending} error={nameMutation.error instanceof Error ? nameMutation.error.message : null}
          onCancel={() => { nameMutation.reset(); setNameDialog(null); }}
          onSubmit={(name) => nameMutation.mutate({ dialog: nameDialog, name })} />
      ) : null}
      {newTextOpen ? <NewTextDialog busy={createTextMutation.isPending} error={createTextMutation.error instanceof Error ? createTextMutation.error.message : null}
        onCancel={() => { createTextMutation.reset(); setNewTextOpen(false); }} onSubmit={(filename) => createTextMutation.mutate({ filename })} /> : null}
      {moveEntries ? <MoveEntriesDialog folders={folderTree} selectedEntries={moveEntries} busy={moveMutation.isPending}
        error={moveMutation.error instanceof Error ? moveMutation.error.message : null}
        onCancel={() => { moveMutation.reset(); setMoveEntries(null); }} onMove={(targetFolderId) => moveMutation.mutate(targetFolderId)}
        onCreateFolder={async ({ parentId, name }) => {
          const { folder } = await createFolderMutation.mutateAsync({ parentId, name });
          await refresh();
          return folder.id;
        }} /> : null}
      {deleteTarget?.type === "resource" && singleDeleteDetails ? (
        <ResourceDeleteBlockedDialog
          blocks={[{ entry: deleteTarget, details: singleDeleteDetails }]}
          otherFailureCount={0}
          onClose={closeSingleDelete}
          onOpenMemo={(memoId, notebookId) => {
            closeSingleDelete();
            onOpenMemo(memoId, notebookId);
          }}
        />
      ) : deleteTarget ? (
        <AppConfirmDialog title={deleteTarget.type === "folder" ? t("assets.deleteFolderTitle") : t("assets.deleteTitle")}
          description={deleteTarget.type === "folder" ? t("assets.deleteFolderDescription") : t("assets.deleteDescription")}
          confirmLabel={t("common.delete")} isWorking={deleteMutation.isPending}
          error={singleDeleteError}
          onCancel={() => { deleteMutation.reset(); setDeleteTarget(null); }} onConfirm={() => deleteMutation.mutate(deleteTarget)} />
      ) : null}
      {blockedDelete ? (
        <ResourceDeleteBlockedDialog
          blocks={blockedDelete.blocks}
          otherFailureCount={blockedDelete.otherFailureCount}
          onClose={() => setBlockedDelete(null)}
          onOpenMemo={(memoId, notebookId) => {
            setBlockedDelete(null);
            onOpenMemo(memoId, notebookId);
          }}
        />
      ) : null}
      {bulkDeleteOpen ? (
        <AppConfirmDialog title={t("assets.batchDeleteTitle", { count: selected.length })}
          description={t("assets.batchDeleteDescription", { count: selected.length })}
          confirmLabel={t("assets.deleteSelected", { count: selected.length })} isWorking={bulkDeleteMutation.isPending}
          error={bulkDeleteMutation.error instanceof Error ? bulkDeleteMutation.error.message : null}
          onCancel={() => { bulkDeleteMutation.reset(); setBulkDeleteOpen(false); }} onConfirm={() => bulkDeleteMutation.mutate(selected)} />
      ) : null}
      {bulkShareOpen ? (
        <BulkAssetShareDialog repository={repository} onOpenChange={setBulkShareOpen} targets={selected.map((entry) => ({
          key: entryKey(entry),
          name: entry.type === "folder" ? entry.folder.name : entry.resource.filename || entry.resource.id,
          ...(entry.type === "folder"
            ? { folderId: entry.folder.id }
            : { resourceId: entry.resource.id, textResource: entry.resource.editable }),
        }))} />
      ) : null}
      {shareTarget ? <AssetShareDialog repository={repository} target={shareTarget} open onOpenChange={(open) => { if (!open) setShareTarget(null); }} /> : null}
      {sharedAssetsOpen ? (
        <Dialog open onOpenChange={setSharedAssetsOpen}>
          <DialogContent className="flex max-h-[86dvh] w-[min(96vw,1200px)] max-w-[1200px] flex-col gap-0 overflow-hidden p-0" aria-describedby={undefined}>
            <DialogHeader className="shrink-0 space-y-0 border-b border-slate-200 px-5 py-4 pr-12 text-left">
              <DialogTitle className="flex items-center gap-2 text-base font-semibold">
                <Users className="h-5 w-5 text-slate-700" />
                {t("nav.sharedWithMe")}
              </DialogTitle>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-4">
              <Suspense fallback={<DeferredToolLoading />}>
                <ShareManagementCard userId={userId} noteProse={noteProse} assetListOnly onWorkspaceChanged={refreshWorkspaceAfterChange} />
              </Suspense>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      {textDocument ? (
        <Suspense fallback={<DeferredToolLoading />}>
          <AssetTextEditor resource={textDocument.resource} repository={repository} initialMode={textDocument.mode}
            noteProse={noteProse}
            onClose={() => setTextDocument(null)}
            onSaved={(resource) => {
              setTextDocument((current) => current ? { ...current, resource: toResourceListItem(resource) } : current);
              void refresh();
            }} />
        </Suspense>
      ) : null}
      {lightboxIndex !== null ? (
        <Suspense fallback={<DeferredToolLoading />}>
          <AssetLightbox index={lightboxIndex} slides={lightboxResources.map((resource) => ({ src: resource.url, alt: resource.filename || "", title: resource.filename || "" }))} open close={() => setLightboxIndex(null)} />
        </Suspense>
      ) : null}
      {pdfPreview ? (
        <Suspense fallback={<DeferredToolLoading />}>
          <PdfViewer key={pdfPreview.id} url={pdfPreview.url} label={pdfPreview.filename || pdfPreview.id} filename={pdfPreview.filename || undefined}
            byteSize={pdfPreview.byteSize} fullscreen onRequestClose={() => setPdfPreview(null)}
            onPrevious={pdfPreviewResources.length > 1 ? () => showAdjacentPdf(-1) : undefined}
            onNext={pdfPreviewResources.length > 1 ? () => showAdjacentPdf(1) : undefined} />
        </Suspense>
      ) : null}
    </div>
  );
};
