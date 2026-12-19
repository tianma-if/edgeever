import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  Download,
  FileAudio,
  FileText,
  FileVideo,
  Folder,
  Image as ImageIcon,
  LoaderCircle,
  Paperclip,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import type {
  ResourceFolder,
  ResourceFolderItemsResponse,
  ResourceListItem,
  ShareManagementAssetSelection,
  ShareManagementRecord,
} from "@edgeever/shared";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { formatBytes } from "./share-management-utils";

type NodeMeta = {
  id: string;
  parentId: string | null;
  name: string;
  fileCount: number;
  depth: number;
};

type SelectionState = "include" | "exclude";

const SelectionCheckbox = ({
  checked,
  indeterminate,
  label,
  onChange,
}: {
  checked: boolean;
  indeterminate: boolean;
  label: string;
  onChange: () => void;
}) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      className="esm-checkbox"
      type="checkbox"
      checked={checked}
      aria-label={label}
      onChange={onChange}
    />
  );
};

const FileIcon = ({ resource }: { resource: ResourceListItem }) => {
  const mime = resource.mimeType?.toLowerCase() ?? "";
  const name = resource.filename?.toLowerCase() ?? "";
  if (mime.startsWith("image/")) return <ImageIcon className="esm-icon esm-icon-xs" />;
  if (mime.startsWith("audio/")) return <FileAudio className="esm-icon esm-icon-xs" />;
  if (mime.startsWith("video/")) return <FileVideo className="esm-icon esm-icon-xs" />;
  if (mime.startsWith("text/") || /\.(?:md|txt|csv|json|xml|html?)$/.test(name)) {
    return <FileText className="esm-icon esm-icon-xs" />;
  }
  return <Paperclip className="esm-icon esm-icon-xs" />;
};

const flattenPages = (pages: ResourceFolderItemsResponse[] | undefined) => {
  const folders: ResourceFolder[] = [];
  const resources: ResourceListItem[] = [];
  const seenFolders = new Set<string>();
  const seenResources = new Set<string>();
  for (const page of pages ?? []) {
    for (const folder of page.folders) {
      if (seenFolders.has(folder.id)) continue;
      seenFolders.add(folder.id);
      folders.push(folder);
    }
    for (const resource of page.resources) {
      if (seenResources.has(resource.id)) continue;
      seenResources.add(resource.id);
      resources.push(resource);
    }
  }
  return { folders, resources };
};

const useFolderItems = (folderId: string | null, enabled: boolean) => useInfiniteQuery({
  queryKey: ["share-management-folder-selection", folderId],
  queryFn: ({ pageParam }) => api.listSharedWithMeAssetFolderItems(folderId!, {
    cursor: pageParam,
    limit: 100,
    includeRecursiveCounts: true,
  }),
  initialPageParam: null as string | null,
  getNextPageParam: (page) => page.nextCursor,
  enabled: Boolean(folderId && enabled),
  retry: false,
});

const FolderNode = ({
  folder,
  depth,
  stateFor,
  toggleNode,
  registerNodes,
}: {
  folder: ResourceFolder;
  depth: number;
  stateFor: (id: string) => { checked: boolean; indeterminate: boolean };
  toggleNode: (node: NodeMeta) => void;
  registerNodes: (nodes: NodeMeta[]) => void;
}) => {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const query = useFolderItems(folder.id, expanded);
  const children = useMemo(() => flattenPages(query.data?.pages), [query.data?.pages]);
  const node: NodeMeta = {
    id: folder.id,
    parentId: folder.parentId,
    name: folder.name,
    fileCount: folder.recursiveFileCount ?? 0,
    depth,
  };
  const state = stateFor(folder.id);

  useEffect(() => {
    registerNodes([node, ...children.folders.map((child) => ({
      id: child.id,
      parentId: child.parentId,
      name: child.name,
      fileCount: child.recursiveFileCount ?? 0,
      depth: depth + 1,
    })), ...children.resources.map((resource) => ({
      id: resource.id,
      parentId: resource.folderId,
      name: resource.filename || resource.id,
      fileCount: 1,
      depth: depth + 1,
    }))]);
  }, [children.folders, children.resources, depth, folder.id, folder.name, folder.parentId, folder.recursiveFileCount, registerNodes]);

  return (
    <div role="treeitem" aria-expanded={expanded}>
      <div className="esm-folder-picker-row" style={{ paddingLeft: `${12 + depth * 18}px` }}>
        <button
          type="button"
          className="esm-folder-picker-chevron"
          aria-label={expanded
            ? t("shareManagement.folderSelection.collapseAria", { name: folder.name })
            : t("shareManagement.folderSelection.expandAria", { name: folder.name })}
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          <ChevronRight className={cn("esm-icon esm-icon-xs", expanded && "rotate-90")} />
        </button>
        <SelectionCheckbox
          checked={state.checked}
          indeterminate={state.indeterminate}
          label={t("shareManagement.folderSelection.selectFolderAria", { name: folder.name })}
          onChange={() => toggleNode(node)}
        />
        <Folder className="esm-icon esm-icon-xs esm-folder-icon" />
        <span className="esm-folder-picker-name">{folder.name}</span>
        <span className="esm-folder-picker-summary">
          {t("shareManagement.folderSelection.summary", {
            folders: folder.recursiveFolderCount ?? 0,
            files: folder.recursiveFileCount ?? 0,
          })}
        </span>
      </div>
      {expanded ? (
        <div role="group">
          {query.isPending ? (
            <div className="esm-folder-picker-loading" style={{ paddingLeft: `${48 + depth * 18}px` }}>
              <LoaderCircle className="esm-icon esm-icon-xs esm-spin" />{t("common.loading")}
            </div>
          ) : query.isError ? (
            <div className="esm-folder-picker-loading error" style={{ paddingLeft: `${48 + depth * 18}px` }}>
              {t("shareManagement.folderSelection.loadFailed")}
            </div>
          ) : (
            <>
              {children.folders.map((child) => (
                <FolderNode
                  key={child.id}
                  folder={child}
                  depth={depth + 1}
                  stateFor={stateFor}
                  toggleNode={toggleNode}
                  registerNodes={registerNodes}
                />
              ))}
              {children.resources.map((resource) => {
                const resourceState = stateFor(resource.id);
                return (
                  <div
                    key={resource.id}
                    role="treeitem"
                    className="esm-folder-picker-row file"
                    style={{ paddingLeft: `${48 + depth * 18}px` }}
                  >
                    <SelectionCheckbox
                      checked={resourceState.checked}
                      indeterminate={resourceState.indeterminate}
                      label={t("shareManagement.folderSelection.selectFileAria", { name: resource.filename || resource.id })}
                      onChange={() => toggleNode({
                        id: resource.id,
                        parentId: resource.folderId,
                        name: resource.filename || resource.id,
                        fileCount: 1,
                        depth: depth + 1,
                      })}
                    />
                    <FileIcon resource={resource} />
                    <span className="esm-folder-picker-name">{resource.filename || resource.id}</span>
                    <span className="esm-folder-picker-summary">{formatBytes(resource.byteSize)}</span>
                  </div>
                );
              })}
              {query.hasNextPage ? (
                <button
                  type="button"
                  className="esm-folder-picker-load-more"
                  style={{ marginLeft: `${48 + depth * 18}px` }}
                  disabled={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
                  {t("sharing.loadMore")}
                </button>
              ) : null}
              {!query.hasNextPage && children.folders.length === 0 && children.resources.length === 0 ? (
                <div className="esm-folder-picker-loading" style={{ paddingLeft: `${48 + depth * 18}px` }}>{t("shareManagement.folderSelection.folderEmpty")}</div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
};

export const ShareManagementFolderSelectionDialog = ({
  record,
  open,
  onOpenChange,
  onDownload,
  onTransfer,
}: {
  record: ShareManagementRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDownload: (selection: ShareManagementAssetSelection) => Promise<void>;
  onTransfer: (selection: ShareManagementAssetSelection) => void;
}) => {
  const { t } = useTranslation();
  const [nodes, setNodes] = useState<Map<string, NodeMeta>>(() => new Map());
  const [overrides, setOverrides] = useState<Map<string, SelectionState>>(() => new Map());
  const [working, setWorking] = useState<"download" | null>(null);
  const folderId = record?.kind === "asset" && record.assetType === "folder" ? record.folderId : null;
  const rootQuery = useFolderItems(folderId, open && Boolean(record));
  const rootPage = rootQuery.data?.pages[0];
  const children = useMemo(() => flattenPages(rootQuery.data?.pages), [rootQuery.data?.pages]);
  const rootFolder = rootPage?.folder ?? null;

  const registerNodes = (items: NodeMeta[]) => {
    setNodes((current) => {
      let changed = false;
      const next = new Map(current);
      for (const item of items) {
        const previous = next.get(item.id);
        if (
          previous
          && previous.parentId === item.parentId
          && previous.fileCount === item.fileCount
          && previous.depth === item.depth
        ) continue;
        next.set(item.id, item);
        changed = true;
      }
      return changed ? next : current;
    });
  };

  useEffect(() => {
    setNodes(new Map());
    setOverrides(new Map());
    setWorking(null);
  }, [record?.id]);

  useEffect(() => {
    if (!rootFolder) return;
    registerNodes([{
      id: rootFolder.id,
      parentId: null,
      name: rootFolder.name,
      fileCount: rootFolder.recursiveFileCount ?? 0,
      depth: 0,
    }, ...children.folders.map((folder) => ({
      id: folder.id,
      parentId: folder.parentId,
      name: folder.name,
      fileCount: folder.recursiveFileCount ?? 0,
      depth: 1,
    })), ...children.resources.map((resource) => ({
      id: resource.id,
      parentId: resource.folderId,
      name: resource.filename || resource.id,
      fileCount: 1,
      depth: 1,
    }))]);
  }, [children.folders, children.resources, rootFolder]);

  const overrideAncestorIds = useMemo(() => {
    const result = new Set<string>();
    for (const id of overrides.keys()) {
      let parentId = nodes.get(id)?.parentId ?? null;
      while (parentId) {
        result.add(parentId);
        parentId = nodes.get(parentId)?.parentId ?? null;
      }
    }
    return result;
  }, [nodes, overrides]);

  const effectiveState = (id: string): SelectionState => {
    let cursor: string | null = id;
    while (cursor) {
      const override = overrides.get(cursor);
      if (override) return override;
      cursor = nodes.get(cursor)?.parentId ?? null;
    }
    return "include";
  };

  const stateFor = (id: string) => {
    const hasDescendantOverride = overrideAncestorIds.has(id);
    return {
      checked: !hasDescendantOverride && effectiveState(id) === "include",
      indeterminate: hasDescendantOverride,
    };
  };

  const clearDescendantOverrides = (next: Map<string, SelectionState>, id: string) => {
    for (const candidate of [...next.keys()]) {
      let parentId = nodes.get(candidate)?.parentId ?? null;
      while (parentId) {
        if (parentId === id) {
          next.delete(candidate);
          break;
        }
        parentId = nodes.get(parentId)?.parentId ?? null;
      }
    }
  };

  const toggleNode = (node: NodeMeta) => {
    setOverrides((current) => {
      const next = new Map(current);
      const currentState = stateFor(node.id);
      const selected = currentState.checked || currentState.indeterminate;
      clearDescendantOverrides(next, node.id);
      if (selected) {
        next.set(node.id, "exclude");
        return next;
      }
      let parentId = node.parentId;
      let inherited: SelectionState = "include";
      while (parentId) {
        const parentOverride = next.get(parentId);
        if (parentOverride) {
          inherited = parentOverride;
          break;
        }
        parentId = nodes.get(parentId)?.parentId ?? null;
      }
      if (inherited === "include") next.delete(node.id);
      else next.set(node.id, "include");
      return next;
    });
  };

  const selectedFileCount = useMemo(() => {
    const root = rootFolder ? nodes.get(rootFolder.id) : null;
    let total = root?.fileCount ?? 0;
    const ordered = [...overrides.entries()]
      .map(([id, state]) => ({ node: nodes.get(id), state }))
      .filter((item): item is { node: NodeMeta; state: SelectionState } => Boolean(item.node))
      .sort((left, right) => left.node.depth - right.node.depth);
    for (const item of ordered) {
      let parentId = item.node.parentId;
      let inherited: SelectionState = "include";
      while (parentId) {
        const parentOverride = overrides.get(parentId);
        if (parentOverride) {
          inherited = parentOverride;
          break;
        }
        parentId = nodes.get(parentId)?.parentId ?? null;
      }
      if (inherited === item.state) continue;
      total += (item.state === "include" ? 1 : -1) * item.node.fileCount;
    }
    return Math.max(0, total);
  }, [nodes, overrides, rootFolder]);

  const selection = useMemo<ShareManagementAssetSelection>(() => ({
    includeNodeIds: [...overrides.entries()].filter(([, state]) => state === "include").map(([id]) => id),
    excludeNodeIds: [...overrides.entries()].filter(([, state]) => state === "exclude").map(([id]) => id),
  }), [overrides]);

  const download = async () => {
    setWorking("download");
    try {
      await onDownload(selection);
      onOpenChange(false);
    } finally {
      setWorking(null);
    }
  };

  if (!record) return null;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!working) onOpenChange(next); }}>
      <DialogContent className="esm-dialog esm-folder-picker-dialog" showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader className="esm-dialog-header">
          <div className="esm-dialog-heading">
            <DialogTitle className="esm-dialog-title">{t("shareManagement.folderSelection.title")}</DialogTitle>
            <DialogDescription className="esm-dialog-subtitle">
              {t("shareManagement.folderSelection.description")}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <button type="button" className="esm-button icon-only subtle" aria-label={t("shareManagement.folderSelection.close")}>
              <X className="esm-icon" />
            </button>
          </DialogClose>
        </DialogHeader>
        <div className="esm-folder-picker-tree" role="tree" aria-label={t("shareManagement.folderSelection.title")}>
          {rootQuery.isPending ? (
            <div className="esm-folder-picker-loading"><LoaderCircle className="esm-icon esm-spin" />{t("shareManagement.folderSelection.loadingFolders")}</div>
          ) : rootQuery.isError || !rootFolder ? (
            <div className="esm-folder-picker-loading error">{t("shareManagement.folderSelection.loadFolderFailed")}</div>
          ) : (
            <>
              <div className="esm-folder-picker-row root">
                <Folder className="esm-icon esm-icon-xs esm-folder-icon" />
                <SelectionCheckbox
                  checked={stateFor(rootFolder.id).checked}
                  indeterminate={stateFor(rootFolder.id).indeterminate}
                  label={t("shareManagement.folderSelection.selectFolderAria", { name: rootFolder.name })}
                  onChange={() => toggleNode(nodes.get(rootFolder.id) ?? {
                    id: rootFolder.id,
                    parentId: null,
                    name: rootFolder.name,
                    fileCount: rootFolder.recursiveFileCount ?? 0,
                    depth: 0,
                  })}
                />
                <span className="esm-folder-picker-name">{record.title}</span>
                <span className="esm-folder-picker-summary">
                  {t("shareManagement.folderSelection.summary", {
                    folders: rootFolder.recursiveFolderCount ?? 0,
                    files: rootFolder.recursiveFileCount ?? 0,
                  })}
                </span>
              </div>
              <div role="group">
                {children.folders.map((folder) => (
                  <FolderNode
                    key={folder.id}
                    folder={folder}
                    depth={1}
                    stateFor={stateFor}
                    toggleNode={toggleNode}
                    registerNodes={registerNodes}
                  />
                ))}
                {children.resources.map((resource) => {
                  const state = stateFor(resource.id);
                  return (
                    <div
                      key={resource.id}
                      role="treeitem"
                      className="esm-folder-picker-row file"
                      style={{ paddingLeft: "48px" }}
                    >
                      <SelectionCheckbox
                        checked={state.checked}
                        indeterminate={state.indeterminate}
                        label={t("shareManagement.folderSelection.selectFileAria", { name: resource.filename || resource.id })}
                        onChange={() => toggleNode({
                          id: resource.id,
                          parentId: resource.folderId,
                          name: resource.filename || resource.id,
                          fileCount: 1,
                          depth: 1,
                        })}
                      />
                      <FileIcon resource={resource} />
                      <span className="esm-folder-picker-name">{resource.filename || resource.id}</span>
                      <span className="esm-folder-picker-summary">{formatBytes(resource.byteSize)}</span>
                    </div>
                  );
                })}
                {rootQuery.hasNextPage ? (
                  <button
                    type="button"
                    className="esm-folder-picker-load-more"
                    style={{ marginLeft: "48px" }}
                    disabled={rootQuery.isFetchingNextPage}
                    onClick={() => void rootQuery.fetchNextPage()}
                  >
                    {rootQuery.isFetchingNextPage ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
                    {t("sharing.loadMore")}
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
        <footer className="esm-dialog-footer esm-folder-picker-footer">
          <span className="esm-folder-selection-summary">
            <Trans
              i18nKey="shareManagement.folderSelection.selectedFiles"
              values={{ count: selectedFileCount }}
              components={{ strong: <strong /> }}
            />
          </span>
          <div className="esm-folder-picker-actions">
            <button type="button" className="esm-button" disabled={working !== null || selectedFileCount === 0} onClick={() => void download()}>
              {working === "download" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Download className="esm-icon esm-icon-xs" />}
              {t("shareManagement.folderSelection.downloadSelected")}
            </button>
            <button type="button" className="esm-button primary" disabled={working !== null || selectedFileCount === 0} onClick={() => {
              onTransfer(selection);
              onOpenChange(false);
            }}>
              <Paperclip className="esm-icon esm-icon-xs" />
              {t("shareManagement.folderSelection.transferSelected")}
            </button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
};
