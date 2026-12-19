import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, FileText, Folder, FolderPlus, LoaderCircle, NotebookText, Paperclip, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Notebook, ResourceFolderTreeItem, ShareManagementRecord } from "@edgeever/shared";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { findRootResourceFolderId, useCreateSubfolder } from "@/lib/use-create-subfolder";

type TreeOption = {
  value: string;
  label: string;
  path: string[];
  depth: number;
  kind: "folder" | "notebook";
};

const MAX_TREE_INDENT = 4;
const TREE_INDENT_STEP = 16;

const formatFullPath = (path: string[]) => path.join(" / ");
const formatPathSummary = (path: string[]) => (
  path.length <= 4 ? formatFullPath(path) : [path[0], "…", ...path.slice(-3)].join(" / ")
);

const flattenNotebooks = (notebooks: Notebook[]): TreeOption[] => {
  const byParent = new Map<string | null, Notebook[]>();
  for (const notebook of notebooks) {
    const siblings = byParent.get(notebook.parentId) ?? [];
    siblings.push(notebook);
    byParent.set(notebook.parentId, siblings);
  }
  for (const siblings of byParent.values()) siblings.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const result: TreeOption[] = [];
  const visit = (parentId: string | null, depth: number, ancestors: string[]) => {
    for (const notebook of byParent.get(parentId) ?? []) {
      const path = [...ancestors, notebook.name];
      result.push({ value: notebook.id, label: notebook.name, path, depth, kind: "notebook" });
      visit(notebook.id, depth + 1, path);
    }
  };
  visit(null, 0, []);
  return result;
};

const flattenFolders = (folders: ResourceFolderTreeItem[], rootLabel: string): TreeOption[] => {
  const result: TreeOption[] = [];
  const visit = (items: ResourceFolderTreeItem[], depth: number, ancestors: string[]) => {
    for (const folder of items) {
      if (folder.parentId === null) {
        visit(folder.children, depth, ancestors);
        continue;
      }
      const path = [...ancestors, folder.name];
      result.push({
        value: folder.id,
        label: folder.name,
        path: [rootLabel, ...path],
        depth: depth + 1,
        kind: "folder",
      });
      visit(folder.children, depth + 1, path);
    }
  };
  visit(folders, 0, []);
  return result;
};

const TreeSelect = ({
  value,
  options,
  rootOption,
  onChange,
  placeholder,
  searchPlaceholder,
  emptyLabel,
  noMatchLabel,
  ariaLabel,
  disabled = false,
}: {
  value: string;
  options: TreeOption[];
  rootOption?: TreeOption;
  onChange: (value: string) => void;
  placeholder: string;
  searchPlaceholder: string;
  emptyLabel: string;
  noMatchLabel: string;
  ariaLabel: string;
  disabled?: boolean;
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const allOptions = useMemo(() => (rootOption ? [rootOption, ...options] : options), [options, rootOption]);
  const selected = allOptions.find((option) => option.value === value) ?? null;
  const filteredOptions = useMemo(() => {
    if (!normalizedQuery) return allOptions;
    return allOptions.filter((option) => formatFullPath(option.path).toLocaleLowerCase().includes(normalizedQuery));
  }, [allOptions, normalizedQuery]);
  const visibleRoot = rootOption && filteredOptions.includes(rootOption) ? rootOption : null;
  const visibleOptions = rootOption ? filteredOptions.filter((option) => option !== rootOption) : filteredOptions;
  const summary = selected ? formatPathSummary(selected.path) : placeholder;
  const fullPath = selected ? formatFullPath(selected.path) : placeholder;

  const renderOption = (option: TreeOption) => {
    const isSelected = option.value === value;
    const indentDepth = normalizedQuery ? 0 : Math.min(option.depth, MAX_TREE_INDENT);
    return (
      <Tooltip key={option.value || "__root__"}>
        <TooltipTrigger asChild>
          <DropdownMenuItem
            className="min-h-[30px] gap-1.5 px-2 py-1.5 text-[11px] leading-[1.45] focus:bg-slate-100 focus:text-slate-900"
            style={{ paddingLeft: `${8 + indentDepth * TREE_INDENT_STEP}px` }}
            onSelect={() => {
              onChange(option.value);
              setQuery("");
            }}
          >
            {option.kind === "folder" ? (
              <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            ) : (
              <NotebookText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 truncate">
              {option.label}
              {normalizedQuery && option !== rootOption && option.path.length > 1 ? (
                <span className="text-[10px] text-slate-400"> · {formatFullPath(option.path.slice(0, -1))}</span>
              ) : null}
            </span>
            {isSelected ? <Check className="h-3.5 w-3.5 shrink-0 text-blue-700" aria-hidden="true" /> : null}
          </DropdownMenuItem>
        </TooltipTrigger>
        <TooltipContent side="right" align="center" className="max-w-xs whitespace-normal break-words">
          {formatFullPath(option.path)}
        </TooltipContent>
      </Tooltip>
    );
  };

  return (
    <DropdownMenu open={menuOpen} onOpenChange={(next) => {
      setMenuOpen(next);
      if (!next) setQuery("");
    }}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="esm-dialog-select esm-transfer-tree-trigger"
              aria-label={ariaLabel}
              disabled={disabled}
            >
              <span>{summary}</span>
              <ChevronDown aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" align="start" className="max-w-xs whitespace-normal break-words">
          {fullPath}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        sideOffset={4}
        collisionPadding={12}
        className="flex max-h-[min(18rem,var(--radix-dropdown-menu-content-available-height))] w-[var(--radix-dropdown-menu-trigger-width)] flex-col bg-popover p-0 text-[11px] text-popover-foreground"
      >
        <div className="flex-none border-b border-slate-200 bg-popover p-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              className="h-[30px] w-full rounded-md border border-slate-300 bg-transparent pl-7 pr-2 text-[11px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-400/20"
              value={query}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              autoFocus
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape") event.stopPropagation();
              }}
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1">
          {visibleRoot ? (
            <>
              {renderOption(visibleRoot)}
              {visibleOptions.length > 0 ? <DropdownMenuSeparator className="my-1 bg-slate-100" /> : null}
            </>
          ) : null}
          {visibleOptions.map((option) => renderOption(option))}
          {filteredOptions.length === 0 ? (
            <div className="px-3 py-5 text-center text-[10px] text-slate-400">
              {normalizedQuery ? noMatchLabel : emptyLabel}
            </div>
          ) : null}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const ShareManagementTransferDialog = ({
  records,
  open,
  onOpenChange,
  onConfirm,
}: {
  records: ShareManagementRecord[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (target: { targetNotebookId?: string | null; targetFolderId?: string | null }) => Promise<void>;
}) => {
  const { t } = useTranslation();
  const [targetNotebookId, setTargetNotebookId] = useState("");
  const [targetFolderId, setTargetFolderId] = useState("");
  const [working, setWorking] = useState(false);
  const needsNotebook = records.some((record) => record.kind === "note" || record.kind === "notebook");
  const needsFolder = records.some((record) => record.kind === "asset");

  const notebooksQuery = useQuery({
    queryKey: ["share-management-transfer-notebooks"],
    queryFn: () => api.listNotebooks(),
    enabled: open && needsNotebook,
    retry: false,
  });
  const foldersQuery = useQuery({
    queryKey: ["share-management-transfer-folders"],
    queryFn: () => api.listResourceFolderTree(),
    enabled: open && needsFolder,
    retry: false,
  });
  const notebookOptions = useMemo(() => flattenNotebooks(notebooksQuery.data?.notebooks ?? []), [notebooksQuery.data?.notebooks]);
  const rootFolderLabel = t("shareManagement.transfer.rootFolder");
  const rootFolderOption = useMemo<TreeOption>(() => ({
    value: "",
    label: rootFolderLabel,
    path: [rootFolderLabel],
    depth: 0,
    kind: "folder",
  }), [rootFolderLabel]);
  const folderOptions = useMemo(
    () => flattenFolders(foldersQuery.data?.folders ?? [], rootFolderLabel),
    [foldersQuery.data?.folders, rootFolderLabel]
  );
  const rootFolderId = useMemo(
    () => findRootResourceFolderId(foldersQuery.data?.folders ?? []),
    [foldersQuery.data?.folders],
  );
  const createFolderParentId = targetFolderId || rootFolderId;
  const createSubfolder = useCreateSubfolder({
    parentId: createFolderParentId,
    onCreate: async ({ parentId, name }) => {
      const { folder } = await api.createResourceFolder({ name, parentId });
      await foldersQuery.refetch();
      return folder.id;
    },
    onCreated: setTargetFolderId,
    formatError: (error) => (
      error instanceof Error && error.message.trim() ? error.message : t("shareManagement.transfer.createFolderFailed")
    ),
  });

  useEffect(() => {
    if (!open) return;
    setTargetNotebookId((current) => current || notebookOptions[0]?.value || "");
    setTargetFolderId("");
    setWorking(false);
  }, [notebookOptions, open]);

  useEffect(() => {
    if (open) return;
    createSubfolder.reset();
  }, [createSubfolder.reset, open]);

  const submit = async () => {
    if (needsNotebook && !targetNotebookId) return;
    setWorking(true);
    try {
      await onConfirm({
        targetNotebookId: needsNotebook ? targetNotebookId : null,
        targetFolderId: needsFolder ? targetFolderId || null : null,
      });
      onOpenChange(false);
    } finally {
      setWorking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!working) onOpenChange(next); }}>
      <DialogContent className="esm-dialog esm-management-dialog esm-transfer-dialog" showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader className="esm-dialog-header">
          <div className="esm-dialog-heading">
            <DialogTitle className="esm-dialog-title">{t("shareManagement.transfer.title")}</DialogTitle>
            <DialogDescription className="esm-dialog-subtitle">
              {t("shareManagement.transfer.description", { count: records.length })}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <button type="button" className="esm-button icon-only subtle" aria-label={t("shareManagement.transfer.close")}>
              <X className="esm-icon" />
            </button>
          </DialogClose>
        </DialogHeader>
        <div className="esm-transfer-body">
          {needsNotebook ? (
            <div className="esm-transfer-section esm-dialog-field">
              <span className="esm-dialog-field-label"><NotebookText className="esm-icon esm-icon-xs" />{t("shareManagement.transfer.targetNotebook")}</span>
              {notebooksQuery.isPending ? (
                <span className="esm-dialog-section-copy flex min-h-[34px] items-center gap-2"><LoaderCircle className="esm-icon esm-icon-xs esm-spin" />{t("shareManagement.transfer.loadingNotebooks")}</span>
              ) : (
                <TreeSelect
                  value={targetNotebookId}
                  options={notebookOptions}
                  onChange={setTargetNotebookId}
                  placeholder={t("shareManagement.transfer.notebookPlaceholder")}
                  searchPlaceholder={t("shareManagement.transfer.notebookSearchPlaceholder")}
                  emptyLabel={notebooksQuery.isError ? t("shareManagement.transfer.notebooksLoadFailed") : t("shareManagement.transfer.noNotebooks")}
                  noMatchLabel={t("shareManagement.transfer.noNotebookMatch")}
                  ariaLabel={t("shareManagement.transfer.targetNotebook")}
                />
              )}
              <span className="esm-dialog-section-copy flex items-center gap-1.5"><FileText className="esm-icon esm-icon-xs" />{t("shareManagement.transfer.notebookHint")}</span>
            </div>
          ) : null}
          {needsFolder ? (
            <div className="esm-transfer-section esm-dialog-field">
              <span className="esm-dialog-field-label"><Folder className="esm-icon esm-icon-xs" />{t("shareManagement.transfer.targetFolder")}</span>
              {foldersQuery.isPending ? (
                <span className="esm-dialog-section-copy flex min-h-[34px] items-center gap-2"><LoaderCircle className="esm-icon esm-icon-xs esm-spin" />{t("shareManagement.transfer.loadingFolders")}</span>
              ) : (
                <TreeSelect
                  value={targetFolderId}
                  options={folderOptions}
                  rootOption={rootFolderOption}
                  onChange={setTargetFolderId}
                  placeholder={t("shareManagement.transfer.folderPlaceholder")}
                  searchPlaceholder={t("shareManagement.transfer.folderSearchPlaceholder")}
                  emptyLabel={t("shareManagement.transfer.foldersLoadFailed")}
                  noMatchLabel={t("shareManagement.transfer.noFolderMatch")}
                  ariaLabel={t("shareManagement.transfer.targetFolder")}
                />
              )}
              {foldersQuery.isPending || foldersQuery.isError ? null : createSubfolder.creating ? (
                <div className="esm-transfer-create">
                  <input
                    className="esm-dialog-input"
                    value={createSubfolder.name}
                    maxLength={160}
                    disabled={createSubfolder.busy}
                    placeholder={t("shareManagement.transfer.folderNamePlaceholder")}
                    aria-label={t("shareManagement.transfer.folderNameLabel")}
                    autoFocus
                    onChange={(event) => createSubfolder.setName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") { event.preventDefault(); void createSubfolder.submit(); }
                      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); createSubfolder.cancel(); }
                    }}
                  />
                  <div className="esm-transfer-create-actions">
                    <button
                      type="button"
                      className="esm-button primary"
                      disabled={!createSubfolder.name.trim() || createSubfolder.busy || !createFolderParentId}
                      onClick={() => void createSubfolder.submit()}
                    >
                      {createSubfolder.busy ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
                      {t("shareManagement.transfer.create")}
                    </button>
                    <button
                      type="button"
                      className="esm-button"
                      disabled={createSubfolder.busy}
                      onClick={createSubfolder.cancel}
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                  <p className="esm-dialog-section-copy">{t("shareManagement.transfer.createFolderHint")}</p>
                  {createSubfolder.error ? <p className="esm-share-dialog-error" role="alert">{createSubfolder.error}</p> : null}
                </div>
              ) : (
                <button
                  type="button"
                  className="esm-button subtle esm-transfer-create-trigger"
                  onClick={createSubfolder.open}
                >
                  <FolderPlus className="esm-icon esm-icon-xs" />{t("shareManagement.transfer.newSubfolder")}
                </button>
              )}
              <span className="esm-dialog-section-copy flex items-center gap-1.5"><Paperclip className="esm-icon esm-icon-xs" />{t("shareManagement.transfer.folderHint")}</span>
            </div>
          ) : null}
        </div>
        <footer className="esm-dialog-footer esm-footer-fill">
          <button type="button" className="esm-button" disabled={working} onClick={() => onOpenChange(false)}>{t("common.cancel")}</button>
          <button
            type="button"
            className="esm-button primary"
            disabled={working || (needsNotebook && !targetNotebookId) || (needsNotebook && notebooksQuery.isError) || (needsFolder && foldersQuery.isError)}
            onClick={() => void submit()}
          >
            {working ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
            {t("shareManagement.transfer.confirm")}
          </button>
        </footer>
      </DialogContent>
    </Dialog>
  );
};
