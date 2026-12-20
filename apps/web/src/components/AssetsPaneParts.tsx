import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  MoveRight,
  PencilLine,
  Share2,
  TextCursorInput,
  Trash2,
} from "lucide-react";
import { isPdfAttachment, type ResourceFolderTreeItem, type ResourceListItem } from "@edgeever/shared";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import { PdfThumbnail } from "@/components/pdf/PdfThumbnail";
import { Button, DARK_ACTION_SURFACE_CLASS_NAME } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatBytes } from "@/lib/format-bytes";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn, formatDateTime } from "@/lib/utils";
import { findRootResourceFolderId, useCreateSubfolder } from "@/lib/use-create-subfolder";
import { AssetFolderTreeSelect, collectAssetFolderDescendantIds, flattenAssetFolderTree } from "./assets/AssetFolderTreeSelect";
import {
  type AssetEntry,
  type NameDialogState,
  type ResourceDeleteBlock,
} from "./assets-pane-model";

type AssetSearchFolderItem = { id: string; name: string };

const joinAssetSearchPath = (parentPath: string, name: string) =>
  parentPath ? `${parentPath} / ${name}` : name;

export const AssetSearchRow = ({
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

export const AssetSearchFolderRow = ({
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

export const AssetNameDialog = ({ title, description, initialName, submitLabel, busy, error, onCancel, onSubmit }: {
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

export const SelectionActionButton = ({ label, title, disabled = false, danger = false, hideLabelOnNarrow = true, onClick, children }: {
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

export const AssetListItem = ({ entry, selected, selectionMode, onToggle, onOpen, onSelect, onDownload, onEdit, onRename, onShare, onMove, onDelete, downloadDisabled }: {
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
          <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded border", selected ? "border-primary bg-primary text-primary-foreground" : "border-slate-300 bg-card text-transparent", selected && DARK_ACTION_SURFACE_CLASS_NAME)}>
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

export const getNameDialogCopy = (t: (key: string, options?: Record<string, unknown>) => string, dialog: NameDialogState) => {
  if (dialog.mode === "create-folder") {
    return { title: t("assets.newFolder"), description: t("assets.newFolderDescription"), initialName: "" };
  }
  if (dialog.mode === "rename-folder") {
    return { title: t("assets.renameFolder"), description: t("assets.renameFolderDescription"), initialName: dialog.folder.name };
  }
  return { title: t("assets.renameFile"), description: t("assets.renameFileDescription"), initialName: dialog.resource.filename || dialog.resource.id };
};

export { formatBytes } from "@/lib/format-bytes";

export const ToolbarIconButton = ({ title, active = false, disabled = false, onClick, children }: {
  title: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode;
}) => (
  <ButtonTooltip title={title}>
    <button type="button" disabled={disabled} aria-label={title} aria-pressed={active}
      className={cn("assets-toolbar-icon edgeever-touch-hit relative flex h-8 w-8 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-35", active && "bg-card text-slate-950 shadow-sm")}
      onClick={onClick}>{children}</button>
  </ButtonTooltip>
);

export const AssetGridItem = ({ entry, selected, selectionMode, onToggle, onOpen, onSelect, onDownload, onEdit, onRename, onShare, onMove, onDelete, downloadDisabled }: {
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
              selected ? "border-primary bg-primary text-primary-foreground" : "border-slate-300 bg-card text-transparent",
              selected && DARK_ACTION_SURFACE_CLASS_NAME,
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

export const ResourceDeleteBlockedDialog = ({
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

export const NewTextDialog = ({ busy, error, onCancel, onSubmit }: {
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

export const MoveEntriesDialog = ({ folders, selectedEntries, busy, error, onCancel, onMove, onCreateFolder }: {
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
