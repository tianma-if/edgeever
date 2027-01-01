import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { DeferredToolLoading } from "./DeferredToolLoading";

import {
  Paperclip,
  HardDrive,
  ExternalLink,
  ChevronLeft,
  Search,
  Grid,
  List,
  X,
  Loader2,
  Trash2,
  CheckSquare,
  Check,
  AlertCircle,
  Download,
  Eye,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { formatDateTime } from "@/lib/utils";
import {
  WORKSPACE_PAGE_BACK_BUTTON_CLASSNAME,
  WORKSPACE_PAGE_HEADER_DESKTOP_CLASSNAME,
  WORKSPACE_PAGE_TITLE_CLASSNAME,
} from "@/lib/workspace-ui";
import type { EdgeEverRepository } from "@/lib/repository";
import { isPdfAttachment, type ResourceListItem } from "@edgeever/shared";

import { PdfThumbnail } from "@/components/pdf/PdfThumbnail";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { ExecutionCenterButton } from "@/components/execution/ExecutionCenterButton";

import { formatBytes } from "@/lib/format-bytes";
import { downloadAssetFile, downloadAssetSelection } from "@/lib/asset-download";
import { isEditableTextResource, MAX_EDITABLE_TEXT_BYTES } from "@/lib/editable-text-resource";
import type { AssetTextMode } from "./AssetTextEditor";
import { AssetItemActions } from "./AssetItemActions";
import { AssetRenameDialog } from "./AssetRenameDialog";
import {
  areAllFilteredResourcesSelected,
  deleteSelectedResources,
  reconcileSelectedResourceIds,
  toggleSelectAllFilteredResources,
  toggleSelectedResourceId,
} from "@/lib/assets-selection";
import { RESOURCES_REFRESHED_EVENT, summarizeResources, type ResourceListResult } from "@/lib/resource-summary-cache";

const PdfViewer = lazy(() => import("@/components/pdf/PdfViewer").then((module) => ({ default: module.PdfViewer })));
const AssetLightbox = lazy(() => import("./AssetLightbox").then((module) => ({ default: module.AssetLightbox })));
const AssetTextEditor = lazy(() => import("./AssetTextEditor").then((module) => ({ default: module.AssetTextEditor })));

export { formatBytes } from "@/lib/format-bytes";

const DOCUMENT_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "text/markdown",
  "application/json",
  "application/xml",
  "image/svg+xml",
  "text/html",
  "text/css",
  "text/javascript",
]);

interface AssetsPaneProps {
  onClose: () => void;
  repository: EdgeEverRepository;
  onOpenExecutionCenter: () => void;
}

export const AssetsPane = ({ onClose, repository, onOpenExecutionCenter }: AssetsPaneProps) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  // States
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<"all" | "image" | "document" | "other">("all");
  const [layoutMode, setLayoutMode] = useState<"grid" | "list">(() => {
    return (localStorage.getItem("assets_layout_mode") as "grid" | "list") || "grid";
  });
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [pdfPreview, setPdfPreview] = useState<ResourceListItem | null>(null);
  const [textEditorResource, setTextEditorResource] = useState<ResourceListItem | null>(null);
  const [textEditorMode, setTextEditorMode] = useState<AssetTextMode>("preview");
  const [deleteTarget, setDeleteTarget] = useState<ResourceListItem | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchDeleteConfirmOpen, setBatchDeleteConfirmOpen] = useState(false);
  const [batchDeleteFeedback, setBatchDeleteFeedback] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<ResourceListItem | null>(null);
  const [renameFilename, setRenameFilename] = useState("");
  const [downloadingResourceId, setDownloadingResourceId] = useState<string | null>(null);
  const [downloadingArchive, setDownloadingArchive] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);

  // Query resources
  const resourcesQuery = useQuery({
    queryKey: ["resources"],
    queryFn: () => repository.listResources(),
  });

  useEffect(() => {
    const handleResourcesRefreshed = (event: Event) => {
      const refreshed = (event as CustomEvent<ResourceListResult>).detail;
      if (!refreshed) return;
      queryClient.setQueryData(["resources"], refreshed);
    };
    window.addEventListener(RESOURCES_REFRESHED_EVENT, handleResourcesRefreshed);
    return () => window.removeEventListener(RESOURCES_REFRESHED_EVENT, handleResourcesRefreshed);
  }, [queryClient]);

  const resources = resourcesQuery.data?.resources ?? [];
  const summary = resourcesQuery.data?.summary ?? {
    totalCount: 0,
    totalBytes: 0,
    imageCount: 0,
    attachmentCount: 0,
  };

  const deleteMutation = useMutation({
    mutationFn: (resourceId: string) => repository.deleteResource(resourceId),
    onSuccess: async () => {
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["resources"] });
    },
  });

  const batchDeleteMutation = useMutation({
    mutationFn: (resourceIds: string[]) =>
      deleteSelectedResources({
        resourceIds,
        deleteResource: (resourceId) => repository.deleteResource(resourceId),
      }),
    onSuccess: async (result) => {
      if (result.deletedIds.length > 0) {
        await queryClient.invalidateQueries({ queryKey: ["resources"] });
      }
      if (result.failed.length === 0) {
        setBatchDeleteConfirmOpen(false);
        setBatchDeleteFeedback(null);
        setSelectedIds(new Set());
        setSelectionMode(false);
        return;
      }
      const failedSet = new Set(result.failed.map((item) => item.id));
      setSelectedIds(failedSet);
      if (result.deletedIds.length > 0) {
        setBatchDeleteConfirmOpen(false);
        setBatchDeleteFeedback(
          t("assets.batchDeletePartial", {
            deleted: result.deletedIds.length,
            failed: result.failed.length,
          }),
        );
      }
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ resourceId, filename }: { resourceId: string; filename: string }) =>
      repository.renameResource(resourceId, filename),
    onSuccess: async ({ resource }, { filename }) => {
      const nextFilename = resource.filename || filename;
      queryClient.setQueryData<ResourceListResult>(["resources"], (current) => {
        if (!current) return current;
        const resources = current.resources.map((item) => item.id === resource.id
          ? {
            ...item,
            ...resource,
            filename: nextFilename,
            memoTitle: item.memoTitle,
            memoExcerpt: item.memoExcerpt,
            memoDeleted: item.memoDeleted,
          }
          : item);
        return { resources, summary: summarizeResources(resources) };
      });
      setRenameTarget(null);
      setRenameFilename("");
      await queryClient.invalidateQueries({ queryKey: ["resources"] });
    },
  });

  const requestResourceDelete = (resource: ResourceListItem) => {
    deleteMutation.reset();
    setDeleteTarget(resource);
  };

  // Filter Logic
  const filteredResources = useMemo(() => {
    return resources.filter((resource) => {
      // 1. Kind/Type Filter
      const isDoc = DOCUMENT_MIME_TYPES.has(resource.mimeType || "") || resource.kind === "attachment";
      if (filterType === "image" && resource.kind !== "image") return false;
      if (filterType === "document" && (!isDoc || resource.kind === "image")) return false;
      if (filterType === "other" && (resource.kind === "image" || isDoc)) return false;

      // 2. Search Text Query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const filenameMatch = (resource.filename || "").toLowerCase().includes(query);
        const memoTitleMatch = (resource.memoTitle || "").toLowerCase().includes(query);
        const memoExcerptMatch = (resource.memoExcerpt || "").toLowerCase().includes(query);
        return filenameMatch || memoTitleMatch || memoExcerptMatch;
      }

      return true;
    });
  }, [resources, filterType, searchQuery]);

  useEffect(() => {
    setSelectedIds((current) => {
      const reconciled = reconcileSelectedResourceIds(current, filteredResources);
      return reconciled.size === current.size ? current : reconciled;
    });
  }, [filteredResources]);

  const downloadInProgress = downloadingResourceId !== null || downloadingArchive;

  const requestResourceRename = (resource: ResourceListItem) => {
    renameMutation.reset();
    setRenameTarget(resource);
    setRenameFilename(resource.filename || "");
  };

  const closeRenameDialog = () => {
    if (renameMutation.isPending) return;
    renameMutation.reset();
    setRenameTarget(null);
    setRenameFilename("");
  };

  const handleRenameSubmit = () => {
    if (!renameTarget || !renameFilename.trim() || renameMutation.isPending) return;
    renameMutation.mutate({ resourceId: renameTarget.id, filename: renameFilename.trim() });
  };

  const exitSelectionMode = useCallback(() => {
    if (batchDeleteMutation.isPending || downloadingArchive) return;
    setSelectionMode(false);
    setSelectedIds(new Set());
    setBatchDeleteConfirmOpen(false);
    setBatchDeleteFeedback(null);
    batchDeleteMutation.reset();
  }, [batchDeleteMutation, downloadingArchive]);

  useEffect(() => {
    if (!selectionMode || batchDeleteConfirmOpen || deleteTarget || renameTarget || lightboxIndex !== null || pdfPreview || textEditorResource) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        exitSelectionMode();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectionMode, batchDeleteConfirmOpen, deleteTarget, renameTarget, lightboxIndex, pdfPreview, textEditorResource, exitSelectionMode]);

  const selectedCount = selectedIds.size;
  const allFilteredSelected = areAllFilteredResourcesSelected(selectedIds, filteredResources);

  const toggleResourceSelection = (resourceId: string) => {
    setBatchDeleteFeedback(null);
    setSelectedIds((current) => toggleSelectedResourceId(current, resourceId));
  };

  const handleToggleSelectAll = () => {
    setBatchDeleteFeedback(null);
    setSelectedIds((current) => toggleSelectAllFilteredResources(current, filteredResources));
  };

  // Lightbox slides
  const imageResources = useMemo(() => {
    return filteredResources.filter((r) => r.kind === "image");
  }, [filteredResources]);

  const pdfResources = useMemo(
    () => filteredResources.filter((resource) => isPdfAttachment(resource.mimeType, resource.filename)),
    [filteredResources],
  );

  const slides = useMemo(() => {
    return imageResources.map((r) => ({
      src: r.url,
      alt: r.filename || "",
      title: r.filename || "",
    }));
  }, [imageResources]);

  const handleImageClick = (resourceId: string) => {
    const idx = imageResources.findIndex((r) => r.id === resourceId);
    if (idx !== -1) {
      setLightboxIndex(idx);
    }
  };

  const handleResourceOpen = (resource: ResourceListItem) => {
    if (resource.kind === "image") {
      handleImageClick(resource.id);
    } else if (isPdfAttachment(resource.mimeType, resource.filename)) {
      setPdfPreview(resource);
    } else if (
      isEditableTextResource(resource.mimeType, resource.filename) &&
      resource.byteSize <= MAX_EDITABLE_TEXT_BYTES
    ) {
      setTextEditorMode("preview");
      setTextEditorResource(resource);
    } else {
      window.open(resource.url, "_blank", "noopener,noreferrer");
    }
  };

  const handleResourceEdit = (resource: ResourceListItem) => {
    setTextEditorMode("edit");
    setTextEditorResource(resource);
  };

  const handleResourceDownload = async (resource: ResourceListItem) => {
    if (downloadInProgress) return;
    setDownloadingResourceId(resource.id);
    setDownloadFeedback(null);
    try {
      await downloadAssetFile(repository, resource);
    } catch {
      setDownloadFeedback(t("assets.downloadFailed"));
    } finally {
      setDownloadingResourceId(null);
    }
  };

  const handleDownloadSelected = async () => {
    if (downloadInProgress || selectedCount === 0) return;
    const selectedResources = filteredResources.filter((resource) => selectedIds.has(resource.id));
    if (selectedResources.length === 0) return;
    setDownloadingArchive(true);
    setDownloadFeedback(null);
    try {
      await downloadAssetSelection(repository, selectedResources);
    } catch {
      setDownloadFeedback(t("assets.downloadArchiveFailed"));
    } finally {
      setDownloadingArchive(false);
    }
  };

  const showAdjacentPdf = useCallback((direction: -1 | 1) => {
    setPdfPreview((current) => {
      if (!current || pdfResources.length === 0) return current;
      const currentIndex = pdfResources.findIndex((resource) => resource.id === current.id);
      if (currentIndex === -1) return pdfResources[0] ?? current;
      const nextIndex = (currentIndex + direction + pdfResources.length) % pdfResources.length;
      return pdfResources[nextIndex] ?? current;
    });
  }, [pdfResources]);
  const showPreviousPdf = useCallback(() => showAdjacentPdf(-1), [showAdjacentPdf]);
  const showNextPdf = useCallback(() => showAdjacentPdf(1), [showAdjacentPdf]);

  const getResourceOpenLabel = (resource: ResourceListItem) =>
    isPdfAttachment(resource.mimeType, resource.filename)
      ? t("assets.previewPdf", { filename: resource.filename || resource.id })
      : resource.kind === "image"
        ? t("assets.previewImage")
        : isEditableTextResource(resource.mimeType, resource.filename) &&
            resource.byteSize <= MAX_EDITABLE_TEXT_BYTES
          ? t("assets.previewText", { filename: resource.filename || resource.id })
          : t("assets.downloadOpen");

  const getResourceMemoSource = (resource: { memoDeleted: boolean; memoTitle: string | null; memoExcerpt: string | null; memoId: string }) =>
    resource.memoDeleted ? t("assets.deletedMemo") : resource.memoTitle || resource.memoExcerpt || resource.memoId;

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-card select-none outline-none">

      {/* Header */}
      <header data-mac-window-header="page" className={`flex h-[calc(4rem+env(safe-area-inset-top))] shrink-0 items-end justify-between gap-2 border-b border-slate-200 px-6 pb-3 pt-[env(safe-area-inset-top)] ${WORKSPACE_PAGE_HEADER_DESKTOP_CLASSNAME}`}>
        <div className="flex min-w-0 items-center gap-3 lg:gap-2">
          <ButtonTooltip title={t("common.back")}>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t("common.back")}
              onClick={onClose}
              className={`flex items-center justify-center ${WORKSPACE_PAGE_BACK_BUTTON_CLASSNAME}`}
            >
              <ChevronLeft className="h-5 w-5 text-slate-500 lg:h-4 lg:w-4" />
            </Button>
          </ButtonTooltip>
          <div className="min-w-0 lg:flex lg:items-center lg:gap-3">
            <h1 className={`flex shrink-0 items-center gap-2 ${WORKSPACE_PAGE_TITLE_CLASSNAME}`}>
              <Paperclip className="h-4 w-4 shrink-0 text-slate-900" />
              {t("assets.title")}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 lg:mt-0 lg:min-w-0 lg:flex-nowrap lg:overflow-hidden lg:whitespace-nowrap">
              <span className="inline-flex shrink-0 items-center gap-1">
                <HardDrive className="h-3 w-3" />
                {formatBytes(summary.totalBytes)}
              </span>
              <span className="shrink-0">•</span>
              <span className="shrink-0">{t("assets.fileCount", { count: summary.totalCount })}</span>
              <span className="shrink-0">•</span>
              <span className="shrink-0">{t("assets.imageCount", { count: summary.imageCount })}</span>
              {summary.totalCount > resources.length ? (
                <>
                  <span className="shrink-0">•</span>
                  <span className="truncate">{t("assets.showingRecentCount", { count: resources.length })}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>
        <ExecutionCenterButton onClick={onOpenExecutionCenter} />
      </header>

      {/* Toolbar (Filters, Search, Layout mode) */}
      <div className="shrink-0 border-b border-slate-100 bg-card p-4">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Category Filters */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            {(["all", "image", "document", "other"] as const).map((type) => (
              <button
                key={type}
                onClick={() => setFilterType(type)}
                className={`rounded-lg border border-transparent px-3 py-1.5 text-xs transition-colors ${
                  filterType === type
                    ? "bg-workspace-selection font-semibold text-slate-950"
                    : "font-medium text-slate-600 hover:bg-slate-100"
                }`}
              >
                {t(`assets.filters.${type}`)}
              </button>
            ))}
          </div>

          {/* Search & Layout Toggles */}
          <div className="flex min-w-0 items-center gap-2">
            {/* Search box */}
            <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder={t("assets.searchPlaceholder")}
                aria-label={t("assets.searchPlaceholder")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-8 text-xs text-slate-800 placeholder:text-slate-400 transition-colors focus:border-slate-400 focus:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-slate-400/30"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-650"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Multi-select & Layout switches */}
            <ButtonTooltip title={selectionMode ? t("assets.exitSelection") : t("assets.select")}>
              <button
                type="button"
                onClick={() => {
                  if (selectionMode) {
                    exitSelectionMode();
                  } else {
                    setBatchDeleteFeedback(null);
                    setSelectionMode(true);
                  }
                }}
                disabled={!selectionMode && filteredResources.length === 0}
                aria-label={selectionMode ? t("assets.exitSelection") : t("assets.select")}
                aria-pressed={selectionMode}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-40 ${
                  selectionMode
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {selectionMode ? t("assets.exitSelection") : t("assets.select")}
                </span>
              </button>
            </ButtonTooltip>

            <div className="flex h-9 shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50/50 p-0.5">
              <ButtonTooltip title={t("assets.gridView")}>
                <button
                  onClick={() => setLayoutMode("grid")}
                  aria-label={t("assets.gridView")}
                  aria-pressed={layoutMode === "grid"}
                  className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                    layoutMode === "grid" ? "bg-card text-slate-950 shadow-sm" : "text-slate-400 hover:text-slate-700"
                  }`}
                >
                  <Grid className="h-4 w-4" />
                </button>
              </ButtonTooltip>
              <ButtonTooltip title={t("assets.listView")}>
                <button
                  onClick={() => setLayoutMode("list")}
                  aria-label={t("assets.listView")}
                  aria-pressed={layoutMode === "list"}
                  className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                    layoutMode === "list" ? "bg-card text-slate-950 shadow-sm" : "text-slate-400 hover:text-slate-700"
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </ButtonTooltip>
            </div>
          </div>
        </div>
        {selectionMode ? (
          <div className="scrollbar-none mx-auto mt-3 flex w-full max-w-4xl flex-nowrap items-center justify-between gap-2 overflow-x-auto py-1">
            <div className="flex shrink-0 items-center gap-2">
              <ButtonTooltip title={allFilteredSelected ? t("assets.deselectAll") : t("assets.selectAll")}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 shrink-0 gap-1 px-2 text-xs sm:gap-1.5 sm:px-2.5"
                  disabled={filteredResources.length === 0 || batchDeleteMutation.isPending || downloadingArchive}
                  aria-label={allFilteredSelected ? t("assets.deselectAll") : t("assets.selectAll")}
                  aria-pressed={allFilteredSelected}
                  onClick={handleToggleSelectAll}
                >
                  {allFilteredSelected
                    ? <Check className="h-3.5 w-3.5 shrink-0" />
                    : <CheckSquare className="h-3.5 w-3.5 shrink-0" />}
                  {allFilteredSelected ? t("assets.deselectAll") : t("assets.selectAll")}
                </Button>
              </ButtonTooltip>
              <span className="shrink-0 whitespace-nowrap text-xs font-medium text-slate-600">
                {t("assets.selectedCount", { count: selectedCount })}
              </span>
            </div>
            <div className="flex max-w-sm min-w-0 flex-1 items-center gap-2 lg:max-w-none lg:flex-none">
              <ButtonTooltip title={t("assets.downloadSelected")}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 min-w-12 grow gap-1 whitespace-nowrap px-1.5 text-xs sm:gap-1.5 sm:px-2.5 lg:grow-0"
                  disabled={selectedCount === 0 || downloadInProgress || batchDeleteMutation.isPending}
                  aria-label={t("assets.downloadSelected")}
                  aria-busy={downloadingArchive}
                  onClick={() => void handleDownloadSelected()}
                >
                  {downloadingArchive
                    ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    : <Download className="h-3.5 w-3.5 shrink-0" />}
                  <span className="lg:hidden">{t("assets.downloadShort")}</span>
                  <span className="hidden lg:inline">{t("assets.downloadSelected")}</span>
                </Button>
              </ButtonTooltip>
              <ButtonTooltip title={t("assets.deleteSelected")}>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  className="h-9 min-w-12 grow gap-1 whitespace-nowrap px-1.5 text-xs sm:gap-1.5 sm:px-2.5 lg:grow-0"
                  disabled={selectedCount === 0 || batchDeleteMutation.isPending || downloadingArchive}
                  aria-label={t("assets.deleteSelected")}
                  onClick={() => {
                    batchDeleteMutation.reset();
                    setBatchDeleteConfirmOpen(true);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="lg:hidden">{t("common.delete")}</span>
                  <span className="hidden lg:inline">{t("assets.deleteSelected")}</span>
                </Button>
              </ButtonTooltip>
              <ButtonTooltip title={t("common.cancel")}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 min-w-12 grow gap-1 whitespace-nowrap px-1.5 text-xs sm:gap-1.5 sm:px-2.5 lg:grow-0"
                  disabled={batchDeleteMutation.isPending || downloadingArchive}
                  aria-label={t("common.cancel")}
                  onClick={exitSelectionMode}
                >
                  <X className="h-3.5 w-3.5 shrink-0" />
                  {t("common.cancel")}
                </Button>
              </ButtonTooltip>
            </div>
          </div>
        ) : null}
        {batchDeleteFeedback ? (
          <div
            role="status"
            className="mx-auto mt-3 flex w-full max-w-4xl items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {batchDeleteFeedback}
            </span>
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={() => setBatchDeleteFeedback(null)}
              className="rounded p-0.5 text-rose-600 hover:bg-rose-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
        {downloadFeedback ? (
          <div
            role="alert"
            className="mx-auto mt-3 flex w-full max-w-4xl items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {downloadFeedback}
            </span>
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={() => setDownloadFeedback(null)}
              className="rounded p-0.5 text-rose-600 hover:bg-rose-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto bg-workspace-canvas p-6">
        <div className="mx-auto max-w-4xl">
          {resourcesQuery.isLoading ? (
            <div className="flex flex-col items-center justify-center py-32 text-slate-400">
              <Loader2 className="mb-2 h-8 w-8 animate-spin text-slate-400" />
              <span className="text-xs font-medium">{t("assets.loading")}</span>
            </div>
          ) : filteredResources.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-card px-6 py-24 text-center">
              <Paperclip className="h-10 w-10 text-slate-350 mb-3 stroke-[1.5]" />
              <p className="text-sm font-semibold text-slate-500">
                {searchQuery || filterType !== "all" ? t("assets.noMatches") : t("assets.empty")}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {searchQuery || filterType !== "all"
                  ? t("assets.noMatchesDescription")
                  : t("assets.emptyDescription")}
              </p>
            </div>
          ) : layoutMode === "grid" ? (
            /* Grid View */
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {filteredResources.map((resource) => {
                const isSelected = selectedIds.has(resource.id);
                const canEditText = isEditableTextResource(resource.mimeType, resource.filename) &&
                  resource.byteSize <= MAX_EDITABLE_TEXT_BYTES;
                const canRename = !resource.id.startsWith("local_resource_");
                return (
                <div
                  key={resource.id}
                  className={`group relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-all duration-200 hover:shadow-md ${
                    selectionMode && isSelected
                      ? "border-slate-900 ring-2 ring-slate-900/15"
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  {selectionMode ? (
                    <span
                      aria-hidden="true"
                      className={`absolute left-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                        isSelected
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-300 bg-card/90 text-transparent"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <AssetItemActions
                      resource={resource}
                      variant="grid"
                      canRename={canRename}
                      canEditText={canEditText}
                      downloadInProgress={downloadInProgress}
                      downloading={downloadingResourceId === resource.id}
                      onEdit={() => handleResourceEdit(resource)}
                      onDownload={() => void handleResourceDownload(resource)}
                      onRename={() => requestResourceRename(resource)}
                      onDelete={() => requestResourceDelete(resource)}
                    />
                  )}
                  {/* Thumbnail area */}
                  <div
                    role={selectionMode ? "checkbox" : "button"}
                    aria-checked={selectionMode ? isSelected : undefined}
                    tabIndex={0}
                    aria-label={
                      selectionMode
                        ? t("assets.selectAria", { filename: resource.filename || resource.id })
                        : getResourceOpenLabel(resource)
                    }
                    onClick={() => (selectionMode ? toggleResourceSelection(resource.id) : handleResourceOpen(resource))}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        if (selectionMode) {
                          toggleResourceSelection(resource.id);
                        } else {
                          handleResourceOpen(resource);
                        }
                      }
                    }}
                    className="relative aspect-square w-full cursor-pointer overflow-hidden bg-slate-50 flex items-center justify-center border-b border-slate-100"
                  >
                    {resource.kind === "image" ? (
                      <img
                        src={resource.url}
                        alt={resource.filename || ""}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-103"
                        loading="lazy"
                      />
                    ) : isPdfAttachment(resource.mimeType, resource.filename) ? (
                      <PdfThumbnail
                        url={resource.url}
                        label={resource.filename || resource.id}
                        byteSize={resource.byteSize}
                        className="p-2"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 p-3 text-center">
                        <AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} className="text-slate-700" />
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-500">
                          {(resource.filename || "").split(".").pop() || "FILE"}
                        </span>
                      </div>
                    )}
                    {/* Hover detail overlay */}
                    {!selectionMode ? (
                      <div className="absolute inset-0 bg-slate-900/40 opacity-0 transition-opacity duration-200 group-hover:opacity-100 flex items-center justify-center">
                        <span className="rounded bg-card/90 px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow flex items-center gap-1">
                          {resource.kind === "image"
                            ? t("assets.previewImage")
                            : isPdfAttachment(resource.mimeType, resource.filename)
                              ? t("pdfViewer.fullscreen")
                              : canEditText
                                ? t("assets.previewText", { filename: resource.filename || resource.id })
                                : t("assets.downloadOpen")}
                          {resource.kind === "image" || isPdfAttachment(resource.mimeType, resource.filename) || canEditText
                            ? <Eye className="h-3 w-3" />
                            : <ExternalLink className="h-3 w-3" />}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  {/* Metadata area */}
                  <div className="flex flex-col p-3 min-w-0">
                    <ButtonTooltip title={resource.filename || resource.id}>
                      <span className="truncate text-sm font-semibold leading-snug text-slate-950">
                        {resource.filename || resource.id}
                      </span>
                    </ButtonTooltip>
                    <span className="mt-1 flex items-center justify-between text-xs font-medium text-slate-400">
                      <span>{formatBytes(resource.byteSize)}</span>
                      <span>{(resource.mimeType?.split("/")[1] || resource.kind).toUpperCase()}</span>
                    </span>
                    <ButtonTooltip title={
                      resource.memoDeleted
                        ? t("assets.deletedMemo")
                        : t("assets.fromMemo", { source: resource.memoTitle || resource.memoExcerpt || resource.memoId })
                    }>
                      <span className="mt-1.5 truncate border-t border-slate-100 pt-1 text-xs text-slate-500">
                        📄 {resource.memoDeleted ? t("assets.deletedMemo") : resource.memoTitle || resource.memoExcerpt || t("assets.unnamedMemo")}
                      </span>
                    </ButtonTooltip>
                  </div>
                </div>
                );
              })}
            </div>
          ) : (
            /* List View */
            <div className="flex flex-col gap-2.5">
              {filteredResources.map((resource) => {
                const isSelected = selectedIds.has(resource.id);
                const canEditText = isEditableTextResource(resource.mimeType, resource.filename) &&
                  resource.byteSize <= MAX_EDITABLE_TEXT_BYTES;
                const canRename = !resource.id.startsWith("local_resource_");
                return (
                <div
                  key={resource.id}
                  role={selectionMode ? "checkbox" : undefined}
                  aria-checked={selectionMode ? isSelected : undefined}
                  aria-label={selectionMode ? t("assets.selectAria", { filename: resource.filename || resource.id }) : undefined}
                  tabIndex={selectionMode ? 0 : undefined}
                  onClick={selectionMode ? () => toggleResourceSelection(resource.id) : undefined}
                  onKeyDown={selectionMode ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      toggleResourceSelection(resource.id);
                    }
                  } : undefined}
                  className={`group relative flex items-center gap-3.5 rounded-xl border bg-card p-3.5 text-left transition-all duration-200 hover:shadow-sm ${
                    selectionMode
                      ? `cursor-pointer ${isSelected ? "border-slate-900 ring-2 ring-slate-900/15" : "border-slate-200/80 hover:border-slate-300"}`
                      : "border-slate-200/80 hover:border-slate-300"
                  }`}
                >
                  {selectionMode ? (
                    <span
                      aria-hidden="true"
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                        isSelected
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-300 bg-card text-transparent"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  ) : null}
                  {/* Left Icon/Thumbnail */}
                  <div
                    role={selectionMode ? undefined : "button"}
                    tabIndex={selectionMode ? undefined : 0}
                    aria-label={selectionMode ? undefined : getResourceOpenLabel(resource)}
                    onClick={selectionMode ? undefined : () => handleResourceOpen(resource)}
                    onKeyDown={selectionMode ? undefined : (event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        handleResourceOpen(resource);
                      }
                    }}
                    className={`relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-slate-50/50 ${
                      selectionMode ? "" : "cursor-pointer"
                    }`}
                  >
                    {resource.kind === "image" ? (
                      <img
                        src={resource.url}
                        alt={resource.filename || ""}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        loading="lazy"
                      />
                    ) : isPdfAttachment(resource.mimeType, resource.filename) ? (
                      <PdfThumbnail
                        url={resource.url}
                        label={resource.filename || resource.id}
                        byteSize={resource.byteSize}
                        className="p-1"
                      />
                    ) : (
                      <AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} className="text-slate-700" />
                    )}
                  </div>

                  {/* Mid Info */}
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold leading-snug text-slate-950">
                      {resource.filename || resource.id}
                    </span>
                    <span className="mt-1 block truncate text-xs font-medium text-slate-400">
                      {formatBytes(resource.byteSize)} · {resource.mimeType?.split("/")[1] || resource.kind} ·{" "}
                      {formatDateTime(resource.createdAt)}
                    </span>
                    <span className="mt-1 block truncate text-xs text-slate-500">
                      {t("assets.sourceMemo", { source: getResourceMemoSource(resource) })}
                    </span>
                  </div>

                  {/* Right Actions */}
                  {!selectionMode ? (
                    <AssetItemActions
                      resource={resource}
                      variant="list"
                      canRename={canRename}
                      canEditText={canEditText}
                      downloadInProgress={downloadInProgress}
                      downloading={downloadingResourceId === resource.id}
                      onEdit={() => handleResourceEdit(resource)}
                      onDownload={() => void handleResourceDownload(resource)}
                      onRename={() => requestResourceRename(resource)}
                      onDelete={() => requestResourceDelete(resource)}
                    />
                  ) : null}
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Lightbox Viewer */}
      {lightboxIndex !== null && (
        <Suspense fallback={<DeferredToolLoading />}>
          <AssetLightbox
            index={lightboxIndex}
            slides={slides}
            open={lightboxIndex !== null}
            close={() => setLightboxIndex(null)}
          />
        </Suspense>
      )}
      {pdfPreview ? (
        <Suspense fallback={<DeferredToolLoading />}>
          <PdfViewer
            key={pdfPreview.id}
            url={pdfPreview.url}
            label={pdfPreview.filename || pdfPreview.id}
            filename={pdfPreview.filename || undefined}
            byteSize={pdfPreview.byteSize}
            fullscreen
            onRequestClose={() => setPdfPreview(null)}
            onPrevious={pdfResources.length > 1 ? showPreviousPdf : undefined}
            onNext={pdfResources.length > 1 ? showNextPdf : undefined}
          />
        </Suspense>
      ) : null}
      {textEditorResource ? (
        <Suspense fallback={<DeferredToolLoading />}>
          <AssetTextEditor
            key={textEditorResource.id}
            resource={textEditorResource}
            repository={repository}
            initialMode={textEditorMode}
            onClose={() => setTextEditorResource(null)}
            onSaved={(resource) => {
              setTextEditorResource((current) => current ? {
                ...current,
                ...resource,
                memoTitle: current.memoTitle,
                memoExcerpt: current.memoExcerpt,
                memoDeleted: current.memoDeleted,
              } : current);
              queryClient.setQueryData<ResourceListResult>(["resources"], (current) => {
                if (!current) return current;
                const resources = current.resources.map((item) => item.id === resource.id
                  ? {
                    ...item,
                    ...resource,
                    memoTitle: item.memoTitle,
                    memoExcerpt: item.memoExcerpt,
                    memoDeleted: item.memoDeleted,
                  }
                  : item);
                return { resources, summary: summarizeResources(resources) };
              });
              void queryClient.invalidateQueries({ queryKey: ["resources"] });
            }}
          />
        </Suspense>
      ) : null}
      {renameTarget ? (
        <AssetRenameDialog
          resource={renameTarget}
          filename={renameFilename}
          pending={renameMutation.isPending}
          error={renameMutation.error instanceof Error ? renameMutation.error.message : renameMutation.error ? t("assets.renameFailed") : null}
          onFilenameChange={setRenameFilename}
          onClose={closeRenameDialog}
          onSubmit={handleRenameSubmit}
        />
      ) : null}
      {deleteTarget ? (
        <AppConfirmDialog
          title={t("assets.deleteTitle")}
          description={t("assets.deleteDescription")}
          confirmLabel={t("common.delete")}
          error={deleteMutation.error instanceof Error ? deleteMutation.error.message : null}
          isWorking={deleteMutation.isPending}
          onCancel={() => {
            deleteMutation.reset();
            setDeleteTarget(null);
          }}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        />
      ) : null}
      {batchDeleteConfirmOpen ? (
        <AppConfirmDialog
          title={t("assets.batchDeleteTitle", { count: selectedCount })}
          description={t("assets.batchDeleteDescription", { count: selectedCount })}
          confirmLabel={t("assets.deleteSelected")}
          error={
            batchDeleteMutation.data?.failed.length
              ? t("assets.batchDeleteFailed", { failed: batchDeleteMutation.data.failed.length })
              : batchDeleteMutation.error instanceof Error
                ? batchDeleteMutation.error.message
                : null
          }
          isWorking={batchDeleteMutation.isPending}
          onCancel={() => {
            if (batchDeleteMutation.isPending) return;
            batchDeleteMutation.reset();
            setBatchDeleteConfirmOpen(false);
          }}
          onConfirm={() => batchDeleteMutation.mutate([...selectedIds])}
        />
      ) : null}
    </div>
  );
};
