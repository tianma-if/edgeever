import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertCircle, AlertTriangle, Check, CheckSquare, ChevronDown, ChevronLeft, ChevronRight, Download, ExternalLink, FilePlus2,
  Folder, FolderOpen, FolderPlus, Grid, HardDrive, List, Loader2, MoveRight, Paperclip, PencilLine,
  RotateCcw, Search, Share2, SlidersHorizontal, TextCursorInput, Trash2, Upload, Users, X,
} from "lucide-react";
import {
  MAX_EDITABLE_TEXT_BYTES, isPdfAttachment, type AssetCategory, type Resource,
  type ResolvedNoteProse, type ResourceFolder, type ResourceFolderTreeItem, type ResourceListItem,
  type ResourceStorageSummary,
} from "@edgeever/shared";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import { DeferredToolLoading } from "@/components/DeferredToolLoading";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { ExecutionCenterButton } from "@/components/execution/ExecutionCenterButton";
import { PdfThumbnail } from "@/components/pdf/PdfThumbnail";
import { Button, DARK_BRAND_SURFACE_CLASS_NAME } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatBytes } from "@/lib/format-bytes";
import { isKnownEmptyFolderDeleteError } from "@/lib/asset-errors";
import { buildAssetArchiveFilename, buildSelectionArchiveFilename, downloadAssetArchive, downloadAssetFile } from "@/lib/asset-download";
import {
  createAssetUploadItems,
  resetFailedAssetUploadItems,
  runAssetUploadBatch,
  type AssetUploadItem,
} from "@/lib/asset-upload-batch";
import { isResourceInUseError, parseResourceInUseError, type ResourceInUseDetails } from "@/lib/asset-delete-references";
import type { EdgeEverRepository } from "@/lib/repository";
import { RESOURCES_REFRESHED_EVENT, type ResourceListResult } from "@/lib/resource-summary-cache";
import { cn, formatDateTime } from "@/lib/utils";
import { findRootResourceFolderId, useCreateSubfolder } from "@/lib/use-create-subfolder";
import { WORKSPACE_PAGE_TITLE_CLASSNAME } from "@/lib/workspace-ui";
import { AssetFolderTreeSelect, collectAssetFolderDescendantIds, flattenAssetFolderTree } from "./assets/AssetFolderTreeSelect";
import "./assets/assets-pane.css";
import { AssetShareDialog, type AssetShareTarget } from "./dialogs/AssetShareDialog";
import { BulkAssetShareDialog } from "./dialogs/BulkAssetShareDialog";

const AssetLightbox = lazy(() => import("./AssetLightbox").then((module) => ({ default: module.AssetLightbox })));
const AssetTextEditor = lazy(() => import("./AssetTextEditor").then((module) => ({ default: module.AssetTextEditor })));
const PdfViewer = lazy(() => import("@/components/pdf/PdfViewer").then((module) => ({ default: module.PdfViewer })));
const ShareManagementCard = lazy(() => import("./settings/ShareManagementCard").then((module) => ({ default: module.ShareManagementCard })));

type AssetTab = "all" | AssetCategory;
type LayoutMode = "grid" | "list";

const ASSETS_LAYOUT_STORAGE_KEY = "assets_layout_mode";
const ASSETS_NARROW_VIEWPORT_QUERY = "(max-width: 1023px)";
const ASSET_SEARCH_HIT_LIMIT = 50;

const readStoredLayoutMode = (): LayoutMode | null => {
  try {
    const stored = localStorage.getItem(ASSETS_LAYOUT_STORAGE_KEY);
    return stored === "grid" || stored === "list" ? stored : null;
  } catch {
    return null;
  }
};

// Without an explicit choice, narrow screens read better as a list and wide screens as a grid.
const resolveLayoutMode = (): LayoutMode => {
  const stored = readStoredLayoutMode();
  if (stored) return stored;
  try {
    return window.matchMedia(ASSETS_NARROW_VIEWPORT_QUERY).matches ? "list" : "grid";
  } catch {
    return "grid";
  }
};

type AssetEntry =
  | { type: "folder"; folder: ResourceFolder }
  | { type: "resource"; resource: ResourceListItem };
type NameDialogState =
  | { mode: "create-folder"; parentId: string }
  | { mode: "rename-folder"; folder: ResourceFolder }
  | { mode: "rename-resource"; resource: ResourceListItem };
type TextDocumentState = {
  resource: ResourceListItem;
  mode: "preview" | "edit";
};
type ResourceDeleteBlock = {
  entry: Extract<AssetEntry, { type: "resource" }>;
  details: ResourceInUseDetails;
};
type BlockedResourceDeleteState = {
  blocks: ResourceDeleteBlock[];
  otherFailureCount: number;
};

const entryKey = (entry: AssetEntry) => `${entry.type}:${entry.type === "folder" ? entry.folder.id : entry.resource.id}`;
const EMPTY_SUMMARY: ResourceStorageSummary = {
  totalCount: 0, totalBytes: 0, imageCount: 0, attachmentCount: 0, documentCount: 0, otherCount: 0,
};
const canEditResource = (resource: ResourceListItem) => resource.editable && resource.byteSize <= MAX_EDITABLE_TEXT_BYTES;
const countAssetUploadItems = (items: AssetUploadItem[]) => {
  const counts: Record<AssetUploadItem["status"], number> = {
    queued: 0, uploading: 0, succeeded: 0, failed: 0, skipped: 0,
  };
  for (const item of items) counts[item.status] += 1;
  return counts;
};
const getUploadErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message.trim() || null;
  if (typeof error === "string") return error.trim() || null;
  return null;
};
const toResourceListItem = (resource: Resource): ResourceListItem => ({
  ...resource, memoTitle: null, memoExcerpt: null, memoDeleted: false,
});

type AssetSearchFolderItem = { id: string; name: string };

const joinAssetSearchPath = (parentPath: string, name: string) =>
  parentPath ? `${parentPath} / ${name}` : name;

const AssetSearchRow = ({
  title,
  parentPath,
  depth,
  icon,
  primaryLabel,
  enterFolderLabel,
  expanded,
  busy = false,
  onPrimary,
  onEnterFolder,
}: {
  title: string;
  parentPath: string;
  depth: number;
  icon: ReactNode;
  primaryLabel: string;
  enterFolderLabel: string;
  expanded?: boolean;
  busy?: boolean;
  onPrimary: () => void;
  onEnterFolder?: () => void;
}) => (
  <div
    className="flex min-h-14 items-center gap-1 py-2 pr-3 transition-colors hover:bg-slate-50"
    style={{ paddingLeft: `${12 + Math.min(depth, 8) * 20}px` }}
  >
    <button
      type="button"
      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
      aria-label={primaryLabel}
      aria-busy={busy || undefined}
      aria-expanded={expanded}
      onClick={onPrimary}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate text-sm font-medium text-slate-800">{title}</span>
          {busy ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-slate-400" aria-hidden="true" /> : null}
        </span>
        <span className="block truncate text-xs text-slate-400">{parentPath}</span>
      </span>
    </button>
    {onEnterFolder ? (
      <ButtonTooltip title={enterFolderLabel}>
        <button
          type="button"
          className="edgeever-touch-hit relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70"
          aria-label={enterFolderLabel}
          onClick={onEnterFolder}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </ButtonTooltip>
    ) : null}
  </div>
);

const AssetSearchFolderRow = ({
  folder,
  parentPath,
  relativePath,
  depth,
  repository,
  openingResourceId,
  onOpenFolder,
  onOpenResource,
}: {
  folder: AssetSearchFolderItem;
  parentPath: string;
  relativePath?: string;
  depth: number;
  repository: EdgeEverRepository;
  openingResourceId: string | null;
  onOpenFolder: (folderId: string) => void;
  onOpenResource: (resource: ResourceListItem, scope: ResourceListItem[]) => void;
}) => {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const childrenQuery = useInfiniteQuery({
    queryKey: ["asset-search-folder-children", folder.id],
    queryFn: ({ pageParam }) => repository.listResourceFolderItems(folder.id, {
      cursor: pageParam as string | null,
      limit: 60,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: expanded,
    retry: false,
  });
  const childFolders = childrenQuery.data?.pages.flatMap((page) => page.folders) ?? [];
  const childResources = childrenQuery.data?.pages.flatMap((page) => page.resources) ?? [];
  const folderPath = joinAssetSearchPath(parentPath, folder.name);
  const rowPath = relativePath ?? folderPath;
  const indent = { paddingLeft: `${12 + Math.min(depth + 1, 8) * 20}px` };

  return (
    <>
      <AssetSearchRow
        title={folder.name}
        parentPath={parentPath}
        depth={depth}
        icon={expanded
          ? <FolderOpen className="h-8 w-8 shrink-0 text-amber-500" aria-hidden="true" />
          : <Folder className="h-8 w-8 shrink-0 text-amber-500" aria-hidden="true" />}
        primaryLabel={t(expanded ? "assets.searchHitCollapseFolderAria" : "assets.searchHitExpandFolderAria", { path: rowPath })}
        enterFolderLabel={t("assets.searchHitEnterFolderAria", { path: rowPath })}
        expanded={expanded}
        onPrimary={() => setExpanded((value) => !value)}
        onEnterFolder={() => onOpenFolder(folder.id)}
      />
      {expanded ? (
        childrenQuery.isPending ? (
          <div className="flex min-h-12 items-center gap-2 py-2 pr-3 text-xs text-slate-500" style={indent} role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            {t("assets.loading")}
          </div>
        ) : childrenQuery.isError ? (
          <div className="flex min-h-12 items-center gap-3 py-2 pr-3 text-xs text-slate-500" style={indent} role="alert">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
            <span>{t("assets.loadFailed")}</span>
            <Button size="sm" variant="outline" onClick={() => void childrenQuery.refetch()}>{t("common.retry")}</Button>
          </div>
        ) : childFolders.length === 0 && childResources.length === 0 ? (
          <div className="flex min-h-12 items-center py-2 pr-3 text-xs text-slate-400" style={indent}>
            {t("assets.searchHitFolderEmpty")}
          </div>
        ) : (
          <>
            {childFolders.map((child) => (
              <AssetSearchFolderRow
                key={`folder:${child.id}`}
                folder={child}
                parentPath={folderPath}
                depth={depth + 1}
                repository={repository}
                openingResourceId={openingResourceId}
                onOpenFolder={onOpenFolder}
                onOpenResource={onOpenResource}
              />
            ))}
            {childResources.map((resource) => (
              <AssetSearchRow
                key={`resource:${resource.id}`}
                title={resource.filename || resource.id}
                parentPath={folderPath}
                depth={depth + 1}
                icon={<AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} />}
                primaryLabel={t("assets.searchHitPreviewFileAria", { path: joinAssetSearchPath(folderPath, resource.filename || resource.id) })}
                enterFolderLabel={t("assets.searchHitEnterFileFolderAria", { path: resource.filename || resource.id })}
                busy={openingResourceId === resource.id}
                onPrimary={() => onOpenResource(resource, childResources)}
                onEnterFolder={() => onOpenFolder(resource.folderId)}
              />
            ))}
            {childrenQuery.hasNextPage ? (
              <div className="flex py-2 pr-3" style={indent}>
                <Button size="sm" variant="outline" disabled={childrenQuery.isFetchingNextPage} onClick={() => void childrenQuery.fetchNextPage()}>
                  {childrenQuery.isFetchingNextPage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  {t("assets.loadMore")}
                </Button>
              </div>
            ) : null}
          </>
        )
      ) : null}
    </>
  );
};

const AssetNameDialog = ({ title, description, initialName, submitLabel, busy, error, onCancel, onSubmit }: {
  title: string; description: string; initialName: string; submitLabel: string; busy: boolean;
  error: string | null; onCancel: () => void; onSubmit: (name: string) => void;
}) => {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const trimmed = name.trim();
  useEffect(() => setName(initialName), [initialName]);
  useEffect(() => {
    const timer = window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 40);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
      <DialogContent className="max-w-md gap-0 overflow-hidden p-0" aria-describedby={undefined} showCloseButton={false}>
        <form onSubmit={(event) => { event.preventDefault(); if (trimmed && !busy) onSubmit(trimmed); }}>
          <DialogHeader className="border-b border-slate-200 px-5 py-4 text-left">
            <DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="px-5 py-5">
            <label htmlFor="asset-entry-name" className="text-xs font-medium text-slate-700">{t("assets.nameLabel")}</label>
            <Input id="asset-entry-name" ref={inputRef} value={name} maxLength={160} disabled={busy} className="mt-2 h-10 text-sm" onChange={(event) => setName(event.target.value)} />
            {error ? <p className="mt-2 text-xs leading-5 text-rose-600" role="alert">{error}</p> : null}
          </div>
          <DialogFooter className="flex flex-row items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 sm:space-x-0">
            <Button type="button" variant="outline" className="flex-1 sm:flex-none" disabled={busy} onClick={onCancel}>{t("common.cancel")}</Button>
            <Button type="submit" variant="solid" className="flex-1 sm:flex-none" disabled={!trimmed || busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{busy ? t("common.saving") : submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

type AssetEntryAction = {
  id: string;
  label: string;
  ariaLabel: string;
  icon: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

const buildAssetEntryActions = ({
  entry,
  name,
  t,
  onSelect,
  onDownload,
  downloadDisabled,
  onEdit,
  onShare,
  onRename,
  onMove,
  onDelete,
}: {
  entry: AssetEntry;
  name: string;
  t: (key: string, options?: Record<string, unknown>) => string;
  onSelect: () => void;
  onDownload: () => void;
  downloadDisabled: boolean;
  onEdit?: () => void;
  onShare: () => void;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
}): AssetEntryAction[] => [
  {
    id: "select",
    label: t("assets.select"),
    ariaLabel: t("assets.selectAria", { filename: name }),
    icon: <CheckSquare className="h-3.5 w-3.5" />,
    onClick: onSelect,
  },
  {
    id: "download",
    label: t("assets.download"),
    ariaLabel: entry.type === "folder"
      ? t("assets.downloadFolder", { name })
      : t("assets.downloadFile", { filename: name }),
    icon: <Download className="h-3.5 w-3.5" />,
    disabled: downloadDisabled,
    onClick: onDownload,
  },
  ...(onEdit ? [{
    id: "edit",
    label: t("common.edit"),
    ariaLabel: t("assets.editFile", { filename: name }),
    icon: <PencilLine className="h-3.5 w-3.5" />,
    onClick: onEdit,
  }] : []),
  {
    id: "share",
    label: t("assets.share.action"),
    ariaLabel: t("assets.share.action"),
    icon: <Share2 className="h-3.5 w-3.5" />,
    onClick: onShare,
  },
  {
    id: "rename",
    label: t("common.rename"),
    ariaLabel: t("assets.rename", { filename: name }),
    icon: <TextCursorInput className="h-3.5 w-3.5" />,
    onClick: onRename,
  },
  {
    id: "move",
    label: t("assets.move.action"),
    ariaLabel: t("assets.move.action"),
    icon: <MoveRight className="h-3.5 w-3.5" />,
    onClick: onMove,
  },
  {
    id: "delete",
    label: t("common.delete"),
    ariaLabel: t("assets.deleteAria", { filename: name }),
    icon: <Trash2 className="h-3.5 w-3.5" />,
    danger: true,
    onClick: onDelete,
  },
];

const EntryActionPanel = ({
  actions,
  onClose,
  compact = false,
}: {
  actions: AssetEntryAction[];
  onClose: () => void;
  compact?: boolean;
}) => (
  <div
    className={cn(
      "assets-entry-panel min-w-0 items-stretch border-t border-slate-100 px-1.5 pb-1.5 pt-1",
      compact ? "flex-wrap gap-y-0.5" : "justify-between gap-1",
    )}
  >
    {actions.map((action) => (
      <button
        key={action.id}
        type="button"
        className={cn(
          "flex min-h-12 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-0 bg-transparent px-0.5 text-[11px] font-medium leading-tight text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 active:bg-slate-100 disabled:pointer-events-none disabled:bg-transparent disabled:text-slate-300",
          /* Grid cards are narrow, so a seventh action needs a fourth column to avoid a lone orphan row. */
          compact ? (actions.length > 6 ? "basis-1/4 grow-0 shrink-0" : "basis-1/3 grow-0 shrink-0") : "flex-1 basis-0",
          action.danger && "text-rose-700 hover:bg-rose-50 hover:text-rose-700",
        )}
        disabled={action.disabled}
        aria-label={action.ariaLabel}
        onClick={() => {
          action.onClick();
          onClose();
        }}
      >
        <span className={cn("shrink-0 text-slate-500", action.danger && "text-rose-600")}>{action.icon}</span>
        <span className="min-w-0 truncate">{action.label}</span>
      </button>
    ))}
  </div>
);

const EntryActionToggle = ({
  name,
  open,
  onToggle,
  placement = "inline",
}: {
  name: string;
  open: boolean;
  onToggle: () => void;
  placement?: "inline" | "overlay";
}) => {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={cn(
        "assets-entry-toggle edgeever-touch-hit h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70",
        placement === "overlay"
          ? "absolute right-1.5 top-1.5 z-10 text-slate-600 drop-shadow-[0_1px_2px_rgba(255,255,255,0.9)] hover:text-slate-900 dark:drop-shadow-[0_1px_2px_rgba(15,23,42,0.9)]"
          : "relative text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:bg-slate-100",
      )}
      aria-label={`${name} ${t("mobileSheets.more")}`}
      aria-expanded={open}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <ChevronDown className={cn("h-4 w-4 transition-transform duration-150", open && "rotate-180")} aria-hidden="true" />
    </button>
  );
};

const SelectionActionButton = ({ label, title, disabled = false, danger = false, hideLabelOnNarrow = true, onClick, children }: {
  label: string;
  title?: string;
  disabled?: boolean;
  danger?: boolean;
  hideLabelOnNarrow?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) => (
  <ButtonTooltip title={title ?? label}>
    <button
      type="button"
      aria-label={title ?? label}
      disabled={disabled}
      className={cn(
        "edgeever-touch-hit relative flex h-8 items-center justify-center gap-1.5 rounded px-2 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-40",
        hideLabelOnNarrow ? "min-w-8 flex-1" : "assets-selection-action-fixed",
        danger
          ? "text-rose-600 hover:bg-rose-50"
          : "text-slate-500 hover:bg-slate-100 hover:text-slate-900",
      )}
      onClick={onClick}
    >
      {children}
      <span className={cn("whitespace-nowrap", hideLabelOnNarrow && "assets-selection-action-label")}>{label}</span>
    </button>
  </ButtonTooltip>
);

const EntryDesktopActions = ({
  actions,
  overlay = false,
  onOpen,
  openLabel,
  openAriaLabel,
}: {
  actions: AssetEntryAction[];
  overlay?: boolean;
  onOpen?: () => void;
  openLabel?: string;
  openAriaLabel?: string;
}) => (
  <div
    className={cn(
      "assets-entry-desktop-actions items-center",
      overlay
        ? "pointer-events-none absolute right-1.5 top-1.5 z-10 rounded-md bg-card/90 p-0.5 opacity-0 shadow-sm backdrop-blur transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
        : "shrink-0 gap-1",
    )}
  >
    <div className={cn(
      "flex items-center gap-0.5",
      !overlay && "opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100",
    )}>
      {actions.map((action) => (
        <ButtonTooltip key={action.id} title={action.label}>
          <Button
            /* Grid overlays sit on cards as narrow as ~13rem, so they use the smaller icon step. */
            size={overlay ? "icon-xs" : "icon-sm"}
            variant="ghost"
            disabled={action.disabled}
            aria-label={action.ariaLabel}
            className={cn(action.danger && "hover:bg-rose-50 hover:text-rose-600")}
            onClick={(event) => {
              event.stopPropagation();
              action.onClick();
            }}
          >
            {action.icon}
          </Button>
        </ButtonTooltip>
      ))}
    </div>
    {onOpen && openLabel && openAriaLabel ? (
      <ButtonTooltip title={openLabel}>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={openAriaLabel}
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </Button>
      </ButtonTooltip>
    ) : null}
  </div>
);

function useEntryActionsPanel<T extends HTMLElement>(selectionMode: boolean) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const rootRef = useRef<T | null>(null);
  useEffect(() => {
    if (selectionMode) setActionsOpen(false);
  }, [selectionMode]);
  useEffect(() => {
    if (!actionsOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setActionsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [actionsOpen]);
  return { actionsOpen, setActionsOpen, rootRef };
}

const AssetListItem = ({ entry, selected, selectionMode, onToggle, onOpen, onSelect, onDownload, onEdit, onRename, onShare, onMove, onDelete, downloadDisabled }: {
  entry: AssetEntry; selected: boolean; selectionMode: boolean; onToggle: () => void; onOpen: () => void;
  onSelect: () => void; onDownload: () => void; onEdit?: () => void; onRename: () => void; onShare: () => void;
  onMove: () => void; onDelete: () => void; downloadDisabled: boolean;
}) => {
  const { t } = useTranslation();
  const isFolder = entry.type === "folder";
  const resource = entry.type === "resource" ? entry.resource : null;
  const name = isFolder ? entry.folder.name : resource?.filename || resource?.id || "";
  const metaText = isFolder ? t("assets.folder") : [formatBytes(resource?.byteSize ?? 0), resource?.mimeType || resource?.assetCategory,
    resource?.createdAt ? formatDateTime(resource.createdAt) : null,
    resource?.folderPath?.map((item) => item.name).join(" / "),
    resource?.memoTitle ? t("assets.fromMemo", { source: resource.memoTitle }) : null,
  ].filter(Boolean).join(" · ");
  const thumbnail = isFolder ? <Folder className="h-5 w-5 fill-amber-50 text-amber-700" /> : resource?.kind === "image" ? (
    <img src={resource.url} alt="" className="h-full w-full object-cover" loading="lazy" />
  ) : resource ? <AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} className="h-5 w-5 text-slate-600" /> : null;
  const actions = buildAssetEntryActions({
    entry, name, t, onSelect, onDownload, downloadDisabled, onEdit, onShare, onRename, onMove, onDelete,
  });
  const { actionsOpen, setActionsOpen, rootRef } = useEntryActionsPanel<HTMLDivElement>(selectionMode);

  if (selectionMode) {
    return (
      <div ref={rootRef} className={cn("border-b border-slate-100 last:border-b-0", selected && "bg-slate-50")}>
        <button
          type="button"
          role="checkbox"
          aria-label={t("assets.selectAria", { filename: name })}
          aria-checked={selected}
          className="flex min-h-16 w-full min-w-0 items-center gap-3 px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
          onClick={onToggle}
        >
          <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded border", selected ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-card text-transparent", selected && DARK_BRAND_SURFACE_CLASS_NAME)}>
            <Check className="h-3.5 w-3.5" />
          </span>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-100 bg-slate-50">
            {thumbnail}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-slate-900">{name}</span>
            <span className="mt-1 block truncate text-[11px] text-slate-500">{metaText}</span>
          </span>
        </button>
      </div>
    );
  }

  return (
    <div ref={rootRef} className={cn("group border-b border-slate-100 last:border-b-0", selected && "bg-slate-50")}>
      <div className="flex min-h-16 items-center gap-3 px-3 py-2.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          aria-label={isFolder ? t("assets.openFolder", { name }) : t("assets.downloadOpen")}
          onClick={onOpen}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-100 bg-slate-50">
            {thumbnail}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-slate-900">{name}</span>
            <span className="mt-1 block truncate text-[11px] text-slate-500">{metaText}</span>
          </span>
        </button>
        <EntryDesktopActions
          actions={actions}
          onOpen={onOpen}
          openLabel={isFolder ? t("assets.openFolderAction") : t("assets.openInNewWindow")}
          openAriaLabel={isFolder ? t("assets.openFolder", { name }) : t("assets.openInNewWindow")}
        />
        <EntryActionToggle name={name} open={actionsOpen} onToggle={() => setActionsOpen((open) => !open)} />
      </div>
      {actionsOpen ? <EntryActionPanel actions={actions} onClose={() => setActionsOpen(false)} /> : null}
    </div>
  );
};

const getNameDialogCopy = (t: (key: string, options?: Record<string, unknown>) => string, dialog: NameDialogState) => {
  if (dialog.mode === "create-folder") {
    return { title: t("assets.newFolder"), description: t("assets.newFolderDescription"), initialName: "" };
  }
  if (dialog.mode === "rename-folder") {
    return { title: t("assets.renameFolder"), description: t("assets.renameFolderDescription"), initialName: dialog.folder.name };
  }
  return { title: t("assets.renameFile"), description: t("assets.renameFileDescription"), initialName: dialog.resource.filename || dialog.resource.id };
};

export { formatBytes } from "@/lib/format-bytes";

const ToolbarIconButton = ({ title, active = false, disabled = false, onClick, children }: {
  title: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode;
}) => (
  <ButtonTooltip title={title}>
    <button type="button" disabled={disabled} aria-label={title} aria-pressed={active}
      className={cn("assets-toolbar-icon edgeever-touch-hit relative flex h-8 w-8 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-35", active && "bg-card text-slate-950 shadow-sm")}
      onClick={onClick}>{children}</button>
  </ButtonTooltip>
);

const AssetGridItem = ({ entry, selected, selectionMode, onToggle, onOpen, onSelect, onDownload, onEdit, onRename, onShare, onMove, onDelete, downloadDisabled }: {
  entry: AssetEntry; selected: boolean; selectionMode: boolean; onToggle: () => void; onOpen: () => void;
  onSelect: () => void; onDownload: () => void; onEdit?: () => void; onRename: () => void; onShare: () => void;
  onMove: () => void; onDelete: () => void; downloadDisabled: boolean;
}) => {
  const { t } = useTranslation();
  const isFolder = entry.type === "folder";
  const resource = entry.type === "resource" ? entry.resource : null;
  const name = isFolder ? entry.folder.name : resource?.filename || resource?.id || "";
  const metaText = isFolder
    ? t("assets.folder")
    : [formatBytes(resource?.byteSize ?? 0), resource?.folderPath?.at(-1)?.name].filter(Boolean).join(" · ");
  const thumbnail = isFolder ? (
    <span className="flex flex-col items-center gap-2 text-amber-700">
      <Folder className="h-12 w-12 fill-amber-50" strokeWidth={1.4} />
      <span className="text-xs font-medium text-slate-600">{t("assets.folder")}</span>
    </span>
  ) : resource?.kind === "image" ? (
    <img src={resource.url} alt={resource.filename || ""} className="h-full w-full object-cover" loading="lazy" />
  ) : resource && isPdfAttachment(resource.mimeType, resource.filename) ? (
    <PdfThumbnail url={resource.url} label={resource.filename || resource.id} byteSize={resource.byteSize} className="p-2" />
  ) : resource ? (
    <span className="flex flex-col items-center gap-2 p-3 text-center">
      <AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} className="h-11 w-11 text-slate-700" />
      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">
        {(resource.filename || "").split(".").pop() || t("assets.file")}
      </span>
    </span>
  ) : null;
  const actions = buildAssetEntryActions({
    entry, name, t, onSelect, onDownload, downloadDisabled, onEdit, onShare, onRename, onMove, onDelete,
  });
  const { actionsOpen, setActionsOpen, rootRef } = useEntryActionsPanel<HTMLElement>(selectionMode);

  if (selectionMode) {
    return (
      <article
        ref={rootRef}
        className={cn(
          "flex min-w-0 flex-col rounded-lg border transition-colors",
          selected ? "border-slate-900 bg-card ring-2 ring-slate-900/10" : "border-transparent bg-transparent hover:border-slate-200 hover:bg-card",
        )}
      >
        <button
          type="button"
          role="checkbox"
          aria-label={t("assets.selectAria", { filename: name })}
          aria-checked={selected}
          className="flex h-full w-full min-w-0 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
          onClick={onToggle}
        >
          <span className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden border-b border-slate-100 bg-slate-50">
            {thumbnail}
          </span>
          <span className="flex min-w-0 items-start gap-2 px-3 py-2.5">
            <span className={cn(
              "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border",
              selected ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-card text-transparent",
              selected && DARK_BRAND_SURFACE_CLASS_NAME,
            )}>
              <Check className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium text-slate-900">{name}</span>
              <span className="mt-1 block truncate text-[11px] text-slate-500">{metaText}</span>
            </span>
          </span>
        </button>
      </article>
    );
  }

  return (
    <article
      ref={rootRef}
      className={cn(
        "group relative flex min-w-0 flex-col rounded-lg border transition-colors",
        selected
          ? "border-slate-900 bg-card ring-2 ring-slate-900/10"
          : actionsOpen
            ? "border-slate-200 bg-card"
            : "border-transparent bg-transparent hover:border-slate-200 hover:bg-card",
      )}
    >
      <EntryDesktopActions actions={actions} overlay />
      <EntryActionToggle name={name} open={actionsOpen} onToggle={() => setActionsOpen((open) => !open)} placement="overlay" />
      <button
        type="button"
        className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-t-lg border-b border-slate-100 bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
        aria-label={isFolder ? t("assets.openFolder", { name }) : t("assets.downloadOpen")}
        onClick={onOpen}
      >
        {thumbnail}
      </button>
      <div className="flex min-w-0 items-center gap-2 px-3 py-2.5">
        <button
          type="button"
          className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          aria-label={isFolder ? t("assets.openFolder", { name }) : t("assets.downloadOpen")}
          onClick={onOpen}
        >
          <ButtonTooltip title={name}><span className="block truncate text-xs font-medium text-slate-900">{name}</span></ButtonTooltip>
          <span className="mt-1 block truncate text-[11px] text-slate-500">{metaText}</span>
        </button>
      </div>
      {actionsOpen ? (
        <div className="overflow-hidden rounded-b-lg">
          <EntryActionPanel actions={actions} onClose={() => setActionsOpen(false)} compact />
        </div>
      ) : null}
    </article>
  );
};

const ResourceDeleteBlockedDialog = ({
  blocks,
  otherFailureCount,
  onClose,
  onOpenMemo,
}: {
  blocks: ResourceDeleteBlock[];
  otherFailureCount: number;
  onClose: () => void;
  onOpenMemo: (memoId: string, notebookId: string) => void;
}) => {
  const { t } = useTranslation();
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl gap-0 overflow-hidden p-0" aria-describedby={undefined}>
        <DialogHeader className="flex flex-row items-start gap-4 border-b border-slate-200 px-5 py-5 text-left">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-700">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{t("assets.deleteBlockedTitle")}</DialogTitle>
            <DialogDescription className="mt-1 text-sm leading-5 text-slate-500">
              {t("assets.deleteBlockedDescription")}
            </DialogDescription>
          </div>
        </DialogHeader>
        <div className="max-h-[min(52vh,28rem)] overflow-y-auto px-5 py-1">
          {blocks.map(({ entry, details }) => {
            const resource = entry.resource;
            const filename = resource.filename || resource.id;
            return (
              <section key={resource.id} className="border-b border-slate-100 py-4 last:border-b-0">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50">
                    <AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} className="h-4 w-4 text-slate-600" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{filename}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {t("assets.deleteBlockedNoteCount", { count: details.memoReferences.length })}
                    </p>
                  </div>
                </div>
                <div className="mt-3 space-y-1.5 pl-12">
                  {details.memoReferences.map((memo) => (
                    <button
                      key={memo.id}
                      type="button"
                      className="group flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-md border border-slate-200 bg-card px-3 py-2 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                      onClick={() => onOpenMemo(memo.id, memo.notebookId)}
                    >
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-800">
                        {memo.title?.trim() || t("assets.unnamedMemo")}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-500 group-hover:text-slate-800">
                        {t("assets.openReferencedNote")}
                        <ExternalLink className="h-3 w-3" />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
          {otherFailureCount > 0 ? (
            <p className="border-t border-slate-100 py-3 text-xs leading-5 text-slate-500">
              {t("assets.deleteBlockedOtherFailures", { count: otherFailureCount })}
            </p>
          ) : null}
        </div>
        <DialogFooter className="border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <Button variant="solid" onClick={onClose}>{t("common.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const NewTextDialog = ({ busy, error, onCancel, onSubmit }: {
  busy: boolean; error: string | null; onCancel: () => void;
  onSubmit: (filename: string) => void;
}) => {
  const { t } = useTranslation();
  const [filename, setFilename] = useState(() => t("assets.newText.defaultName"));
  const invalid = !filename.trim();
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden p-0" aria-describedby={undefined} showCloseButton={false}>
        <form onSubmit={(event) => {
          event.preventDefault();
          if (busy || invalid) return;
          onSubmit(filename.trim());
        }}>
          <DialogHeader className="border-b border-slate-200 px-5 py-4 text-left">
            <DialogTitle>{t("assets.newText.title")}</DialogTitle>
            <DialogDescription>{t("assets.newText.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 px-5 py-4">
            <div>
              <label htmlFor="new-asset-text-name" className="text-xs font-medium text-slate-700">{t("assets.nameLabel")}</label>
              <Input id="new-asset-text-name" value={filename} maxLength={160} disabled={busy} autoFocus className="mt-2 h-10 text-sm" onChange={(event) => setFilename(event.target.value)} />
            </div>
            {error ? <p className="text-xs leading-5 text-rose-600" role="alert">{error}</p> : null}
          </div>
          <DialogFooter className="flex flex-row items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 sm:space-x-0">
            <Button type="button" variant="outline" className="flex-1 sm:flex-none" disabled={busy} onClick={onCancel}>{t("common.cancel")}</Button>
            <Button type="submit" variant="solid" className="flex-1 sm:flex-none" disabled={invalid || busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePlus2 className="h-4 w-4" />}{busy ? t("common.saving") : t("assets.newText.create")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const MoveEntriesDialog = ({ folders, selectedEntries, busy, error, onCancel, onMove, onCreateFolder }: {
  folders: ResourceFolderTreeItem[]; selectedEntries: AssetEntry[]; busy: boolean; error: string | null;
  onCancel: () => void; onMove: (targetFolderId: string) => void;
  onCreateFolder: (input: { parentId: string; name: string }) => Promise<string>;
}) => {
  const { t } = useTranslation();
  const [targetFolderId, setTargetFolderId] = useState<string | null>(null);
  const rootFolderId = useMemo(
    () => findRootResourceFolderId(folders),
    [folders],
  );
  const createParentId = targetFolderId ?? rootFolderId;
  const createSubfolder = useCreateSubfolder({
    parentId: createParentId,
    onCreate: onCreateFolder,
    onCreated: setTargetFolderId,
  });
  const disabledIds = useMemo(() => {
    const ids = new Set<string>();
    const rowsById = new Map(flattenAssetFolderTree(folders).map(({ folder }) => [folder.id, folder]));
    selectedEntries.forEach((entry) => {
      if (entry.type !== "folder") return;
      const treeItem = rowsById.get(entry.folder.id);
      if (treeItem) collectAssetFolderDescendantIds([treeItem]).forEach((id) => ids.add(id));
    });
    return ids;
  }, [folders, selectedEntries]);

  const openCreateFolder = () => {
    if (!targetFolderId && rootFolderId) setTargetFolderId(rootFolderId);
    createSubfolder.open();
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden p-0" aria-describedby={undefined}>
        <DialogHeader className="border-b border-slate-200 px-5 py-4 text-left">
          <DialogTitle>{t("assets.move.title", { count: selectedEntries.length })}</DialogTitle>
          <DialogDescription>{t("assets.move.description")}</DialogDescription>
        </DialogHeader>
        <div className="px-5 py-4">
          <AssetFolderTreeSelect folders={folders} value={targetFolderId} disabledIds={disabledIds} ariaLabel={t("assets.move.target")} onChange={setTargetFolderId} />
          {createSubfolder.creating ? (
            <div className="mt-3 grid gap-1.5">
              <div className="flex items-center gap-2">
                <Input
                  autoFocus
                  value={createSubfolder.name}
                  maxLength={160}
                  disabled={createSubfolder.busy}
                  placeholder={t("assets.newFolder")}
                  aria-label={t("assets.nameLabel")}
                  className="h-9 text-xs"
                  onChange={(event) => createSubfolder.setName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); void createSubfolder.submit(); }
                    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); createSubfolder.cancel(); }
                  }}
                />
                <Button variant="solid" size="sm" disabled={!createSubfolder.name.trim() || createSubfolder.busy || !createParentId} onClick={() => void createSubfolder.submit()}>
                  {createSubfolder.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {t("common.save")}
                </Button>
                <Button variant="outline" size="sm" disabled={createSubfolder.busy} onClick={createSubfolder.cancel}>{t("common.cancel")}</Button>
              </div>
              <p className="text-[11px] leading-4 text-slate-500">{t("assets.newFolderDescription")}</p>
              {createSubfolder.error ? <p className="text-xs leading-5 text-rose-600" role="alert">{createSubfolder.error}</p> : null}
            </div>
          ) : (
            <Button variant="ghost" size="sm" className="mt-2 h-8 gap-1.5 px-2 text-xs" disabled={busy || !rootFolderId} onClick={openCreateFolder}>
              <FolderPlus className="h-4 w-4" />{t("assets.newFolder")}
            </Button>
          )}
          {error ? <p className="mt-2 text-xs leading-5 text-rose-600" role="alert">{error}</p> : null}
        </div>
        <DialogFooter className="border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <Button variant="outline" disabled={busy} onClick={onCancel}>{t("common.cancel")}</Button>
          <Button variant="solid" disabled={!targetFolderId || busy} onClick={() => targetFolderId && onMove(targetFolderId)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoveRight className="h-4 w-4" />}
            {busy ? t("common.processing") : t("assets.move.action")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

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
    : isKnownEmptyFolderDeleteError(deleteMutation.error)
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
                  <Check className="h-4 w-4 shrink-0 text-emerald-600" />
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
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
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
                              : item.status === "succeeded" ? "text-emerald-700"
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
            <div role="status" className={cn("mx-auto mt-3 flex w-full max-w-6xl items-start gap-2 rounded-md border px-3 py-2 text-xs", feedback.tone === "error" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700")}>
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
