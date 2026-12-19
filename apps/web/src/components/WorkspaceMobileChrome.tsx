import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Component,
  FileText,
  GitFork,
  Globe,
  Home,
  MoreHorizontal,
  PenTool,
  PieChart,
  Plus,
  Search,
  Table2,
  UserRound,
  Workflow,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreateMemoTypeItems } from "./CreateMemoTypeItems";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ClipboardCopyNotice } from "./ClipboardCopyNotice";
import { cn } from "@/lib/utils";
import { buildNotebookActions } from "@/lib/notebook-actions";
import { useDeployedUpdateNotice } from "@/hooks/useDeployedUpdateNotice";
import { api, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import type { NoteCreateKind, Notebook } from "@edgeever/shared";
import type { MobileBottomNavItem, NotebookNode } from "@/lib/app-helpers";
import {
  buildNotebookTree,
  filterNotebookTree,
  getExpandableNotebookIds,
  getNotebookAncestorIds,
} from "@/lib/app-helpers";

const ShareNotebookDialog = lazy(() => import("./dialogs/ShareNotebookDialog").then((module) => ({ default: module.ShareNotebookDialog })));

const MobileBottomNavButton = ({
  active = false,
  icon,
  label,
  notice = false,
  onClick,
}: {
  active?: boolean;
  icon: ReactNode;
  label: string;
  notice?: boolean;
  onClick: () => void;
}) => (
  <button
    className={cn(
      "relative mx-auto flex h-12 w-20 flex-col items-center justify-center gap-0.5 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/25",
      active
        ? "font-bold text-slate-950 [&_svg]:text-slate-950"
        : "text-slate-500 hover:bg-slate-100 hover:text-slate-950"
    )}
    type="button"
    aria-current={active ? "page" : undefined}
    aria-label={label}
    onClick={onClick}
  >
    {active ? <span aria-hidden="true" className="absolute top-0 h-0.5 w-5 rounded-full bg-slate-950" /> : null}
    <span className="relative">
      {icon}
      {notice ? <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-card" /> : null}
    </span>
    <span>{label}</span>
  </button>
);

export const MobileBottomNav = ({
  activeItem,
  canCreateMemo,
  isCreating,
  onCreateMemo,
  onHome,
  onOpenSettings,
}: {
  activeItem: MobileBottomNavItem;
  canCreateMemo: boolean;
  isCreating: boolean;
  onCreateMemo: (kind?: NoteCreateKind) => void;
  onHome: () => void;
  onOpenSettings: () => void;
}) => {
  const { t } = useTranslation();
  const { unseen: deployedUpdateUnseen } = useDeployedUpdateNotice();
  const createMemoLabel = !canCreateMemo ? t("nav.createDisabled") : isCreating ? t("nav.creating") : t("nav.createMemo");

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-card/95 px-5 pb-[max(0.125rem,env(safe-area-inset-bottom))] pt-0 shadow-[0_-10px_30px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden"
      aria-label={t("nav.mobileMain")}
    >
      <div className="relative grid h-mobile-bottom-nav grid-cols-3 items-center">
        <MobileBottomNavButton active={activeItem === "home"} icon={<Home className="h-5 w-5" />} label={t("nav.home")} onClick={onHome} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex h-mobile-touch flex-col items-center justify-center gap-0.5 rounded-md text-xs font-medium text-emerald-700 transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:cursor-not-allowed disabled:opacity-50"
              type="button"
              aria-label={createMemoLabel}
              disabled={!canCreateMemo || isCreating}
            >
              <Plus className="h-5 w-5" />
              <span>{t("nav.createMemo")}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" side="top" sideOffset={8} className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 overflow-y-auto">
            <CreateMemoTypeItems onCreateMemo={onCreateMemo} />
          </DropdownMenuContent>
        </DropdownMenu>
        <MobileBottomNavButton active={activeItem === "settings"} icon={<UserRound className="h-5 w-5" />} label={t("nav.mine")} notice={deployedUpdateUnseen} onClick={onOpenSettings} />
      </div>
    </nav>
  );
};

export const MobileNotebookPicker = ({
  currentLabel,
  notebooks,
  selectedNotebookId,
  userId,
  onClose,
  onSelectAll,
  onSelect,
  onCreateNotebook,
  onRenameNotebook,
  onImportMarkdown,
  onEditNotebookAppearance,
  onToggleAllNotes,
  onDeleteNotebook,
}: {
  currentLabel?: string;
  notebooks: Notebook[];
  selectedNotebookId: string | null;
  userId?: string | null;
  onClose: () => void;
  onSelectAll: () => void;
  onSelect: (notebookId: string) => void;
  onCreateNotebook: (parentId?: string | null) => void;
  onRenameNotebook: (notebook: Notebook) => void;
  onImportMarkdown: (notebookId: string) => void;
  onEditNotebookAppearance: (notebook: Notebook) => void;
  onToggleAllNotes: (notebook: Notebook) => void;
  onDeleteNotebook: (notebook: Notebook) => void;
}) => {
  const { t } = useTranslation();
  const listRef = useRef<HTMLDivElement | null>(null);
  const [notebookSearch, setNotebookSearch] = useState("");
  const [shareNotebook, setShareNotebook] = useState<{ id: string; name: string } | null>(null);
  const [idCopyNotice, setIdCopyNotice] = useState<{ id: string; status: "copied" | "error" } | null>(null);
  // Row menus live in the drawer, where opening one trigger does not dismiss the others, so the
  // drawer keeps a single open row instead of letting stale menus stack up.
  const [actionsNotebookId, setActionsNotebookId] = useState<string | null>(null);
  useEffect(() => {
    setActionsNotebookId(null);
  }, [notebookSearch]);
  const notebookSharesQuery = useQuery({
    queryKey: ["notebook-shares", getConfiguredDesktopApiBaseUrl(), userId],
    queryFn: () => api.listNotebookShares(),
    retry: false,
    refetchOnMount: "always",
  });
  const sharedNotebookIds = useMemo(
    () => new Set(notebookSharesQuery.data?.shares.map((share) => share.notebookId) ?? []),
    [notebookSharesQuery.data],
  );
  const tree = useMemo(() => buildNotebookTree(notebooks), [notebooks]);
  const filteredTree = useMemo(() => filterNotebookTree(tree, notebookSearch), [notebookSearch, tree]);
  const selectedAncestorIds = useMemo(
    () => (selectedNotebookId ? getNotebookAncestorIds(tree, selectedNotebookId) : []),
    [selectedNotebookId, tree]
  );
  const expandableNotebookIds = useMemo(() => getExpandableNotebookIds(tree), [tree]);
  const [expandedNotebookIds, setExpandedNotebookIds] = useState<Set<string>>(() => new Set(selectedAncestorIds));
  const allSelected = !currentLabel && selectedNotebookId === null;
  const selectedNotebookName =
    currentLabel ?? (allSelected ? t("mobileNotebookPicker.allMemos") : notebooks.find((item) => item.id === selectedNotebookId)?.name ?? t("mobileNotebookPicker.notebookFallback"));
  const searchQuery = notebookSearch.trim();
  const searchActive = Boolean(searchQuery);
  const allNotebookBranchesExpanded =
    expandableNotebookIds.length > 0 && expandableNotebookIds.every((notebookId) => expandedNotebookIds.has(notebookId));
  const shareNotebookInherited = shareNotebook
    ? getNotebookAncestorIds(tree, shareNotebook.id)
      .filter((notebookId) => notebookId !== shareNotebook.id)
      .some((notebookId) => sharedNotebookIds.has(notebookId))
    : false;

  useEffect(() => {
    if (!idCopyNotice) {
      return;
    }

    const timer = window.setTimeout(() => setIdCopyNotice(null), idCopyNotice.status === "copied" ? 2200 : 3000);
    return () => window.clearTimeout(timer);
  }, [idCopyNotice]);

  const handleCopyNotebookId = async (id: string) => {
    const copied = await copyTextToClipboard(id).catch(() => false);
    setIdCopyNotice({ id, status: copied ? "copied" : "error" });
  };

  useEffect(() => {
    if (selectedAncestorIds.length === 0) {
      return;
    }
    setExpandedNotebookIds((current) => {
      const next = new Set(current);
      for (const notebookId of selectedAncestorIds) {
        next.add(notebookId);
      }
      return next;
    });
  }, [selectedAncestorIds]);

  useEffect(() => {
    if (searchActive) {
      return;
    }
    window.setTimeout(() => {
      const listNode = listRef.current;
      const targetNotebookId = selectedNotebookId ?? "__all__";
      const selectedNode = listNode?.querySelector<HTMLElement>(`[data-mobile-notebook-id="${CSS.escape(targetNotebookId)}"]`);
      if (!listNode || !selectedNode) {
        return;
      }
      const listRect = listNode.getBoundingClientRect();
      const itemRect = selectedNode.getBoundingClientRect();
      listNode.scrollTop += itemRect.top - listRect.top - (listNode.clientHeight - itemRect.height) / 2;
    }, 0);
  }, [searchActive, selectedNotebookId]);

  const handleToggleNotebookExpanded = (notebookId: string) => {
    setExpandedNotebookIds((current) => {
      const next = new Set(current);
      if (next.has(notebookId)) {
        next.delete(notebookId);
      } else {
        next.add(notebookId);
      }
      return next;
    });
  };

  const handleToggleAllNotebookBranches = () => {
    setExpandedNotebookIds(allNotebookBranchesExpanded ? new Set() : new Set(expandableNotebookIds));
  };

  return (
    <>
    <Drawer open={true} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DrawerContent className="inset-x-0 max-h-[82dvh] overflow-hidden border-x-0 border-b-0 pb-[env(safe-area-inset-bottom)] lg:hidden">
        <header className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
          <DrawerHeader className="min-w-0 p-0">
            <DrawerTitle className="text-base">{t("mobileNotebookPicker.title")}</DrawerTitle>
            <DrawerDescription className="truncate">{t("mobileNotebookPicker.current", { name: selectedNotebookName })}</DrawerDescription>
          </DrawerHeader>
          <Button size="icon" variant="ghost" title={t("common.close")} aria-label={t("common.close")} onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </header>
        <div className="border-b border-slate-100 px-4 py-2">
          <div className="flex h-9 items-center gap-2 rounded-md bg-slate-100 px-3 text-sm text-slate-500">
            <Search className="h-4 w-4" />
            <input
              className="min-w-0 flex-1 bg-transparent text-slate-900 outline-none placeholder:text-slate-400"
              value={notebookSearch}
              placeholder={t("mobileNotebookPicker.searchPlaceholder")}
              aria-label={t("mobileNotebookPicker.searchPlaceholder")}
              onChange={(event) => setNotebookSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && notebookSearch) {
                  event.preventDefault();
                  setNotebookSearch("");
                }
              }}
            />
            {notebookSearch && (
              <button
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-card hover:text-slate-700"
                type="button"
                title={t("mobileNotebookPicker.clearSearch")}
                aria-label={t("mobileNotebookPicker.clearSearch")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setNotebookSearch("")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <TooltipProvider delayDuration={0}>
          <div ref={listRef} className="max-h-[calc(82dvh_-_8.25rem_-_env(safe-area-inset-bottom))] overflow-y-auto p-2">
            <button
              className={cn(
                "mb-1 flex h-12 w-full items-center gap-3 rounded-md px-3 text-left text-sm transition",
                allSelected ? "bg-slate-100 font-semibold text-slate-950" : "text-slate-800 hover:bg-slate-50"
              )}
              type="button"
              data-mobile-notebook-id="__all__"
              aria-label={allSelected ? t("mobileNotebookPicker.currentAll") : t("mobileNotebookPicker.switchAll")}
              aria-current={allSelected ? "page" : undefined}
              onClick={onSelectAll}
            >
              <span className="min-w-0 flex-1 truncate text-base">{t("mobileNotebookPicker.allMemos")}</span>
            </button>
            {filteredTree.length > 0 ? (
              <>
                <div className="mb-1 flex h-8 items-center justify-between px-3 text-xs font-semibold text-slate-400">
                  <span>{searchActive ? t("mobileNotebookPicker.matchedNotebooks") : t("mobileNotebookPicker.notebooks")}</span>
                  {!searchActive && expandableNotebookIds.length > 0 && (
                    <button
                      className="rounded-md px-2 py-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                      type="button"
                      aria-label={allNotebookBranchesExpanded ? t("mobileNotebookPicker.collapseAllAria") : t("mobileNotebookPicker.expandAllAria")}
                      aria-pressed={allNotebookBranchesExpanded}
                      onClick={handleToggleAllNotebookBranches}
                    >
                      {allNotebookBranchesExpanded ? t("mobileNotebookPicker.collapseAll") : t("mobileNotebookPicker.expandAll")}
                    </button>
                  )}
                </div>
                {filteredTree.map((node) => (
                  <MobileNotebookPickerItem
                    key={node.id}
                    node={node}
                    depth={0}
                    expandedNotebookIds={expandedNotebookIds}
                    searchActive={searchActive}
                    selectedNotebookId={selectedNotebookId}
                    sharedNotebookIds={sharedNotebookIds}
                    inheritedPublic={false}
                    onSelect={onSelect}
                    onToggleExpanded={handleToggleNotebookExpanded}
                    onShare={setShareNotebook}
                    onClose={onClose}
                    onCreateNotebook={onCreateNotebook}
                    onRenameNotebook={onRenameNotebook}
                    onImportMarkdown={onImportMarkdown}
                    onEditNotebookAppearance={onEditNotebookAppearance}
                    onToggleAllNotes={onToggleAllNotes}
                    onDeleteNotebook={onDeleteNotebook}
                    onCopyNotebookId={handleCopyNotebookId}
                    actionsNotebookId={actionsNotebookId}
                    onActionsNotebookIdChange={setActionsNotebookId}
                  />
                ))}
              </>
            ) : (
              <div className="px-3 py-8 text-center">
                <div className="text-sm font-medium text-slate-700">
                  {searchQuery ? t("mobileNotebookPicker.noSearchResult", { query: searchQuery }) : t("mobileNotebookPicker.noNotebook")}
                </div>
                {searchQuery && (
                  <button
                    className="mt-3 text-sm font-semibold text-slate-600"
                    type="button"
                    onClick={() => setNotebookSearch("")}
                  >
                    {t("mobileNotebookPicker.showAll")}
                  </button>
                )}
              </div>
            )}
          </div>
        </TooltipProvider>
      </DrawerContent>
    </Drawer>
    {shareNotebook ? (
      <Suspense fallback={null}>
        <ShareNotebookDialog
          notebookId={shareNotebook.id}
          notebookName={shareNotebook.name}
          inherited={shareNotebookInherited}
          open
          onOpenChange={(open) => { if (!open) setShareNotebook(null); }}
        />
      </Suspense>
    ) : null}
    {idCopyNotice ? (
      <ClipboardCopyNotice status={idCopyNotice.status}>
        {t(idCopyNotice.status === "copied" ? "notebookTree.idCopied" : "notebookTree.idCopyFailed", { id: idCopyNotice.id })}
      </ClipboardCopyNotice>
    ) : null}
    </>
  );
};

const MobileNotebookPickerItem = ({
  node,
  depth,
  expandedNotebookIds,
  searchActive,
  selectedNotebookId,
  sharedNotebookIds,
  inheritedPublic,
  onSelect,
  onToggleExpanded,
  onShare,
  onClose,
  onCreateNotebook,
  onRenameNotebook,
  onImportMarkdown,
  onEditNotebookAppearance,
  onToggleAllNotes,
  onDeleteNotebook,
  onCopyNotebookId,
  actionsNotebookId,
  onActionsNotebookIdChange,
}: {
  node: NotebookNode;
  depth: number;
  expandedNotebookIds: Set<string>;
  searchActive: boolean;
  selectedNotebookId: string | null;
  sharedNotebookIds: ReadonlySet<string>;
  inheritedPublic: boolean;
  onSelect: (notebookId: string) => void;
  onToggleExpanded: (notebookId: string) => void;
  onShare: (notebook: { id: string; name: string }) => void;
  onClose: () => void;
  onCreateNotebook: (parentId?: string | null) => void;
  onRenameNotebook: (notebook: Notebook) => void;
  onImportMarkdown: (notebookId: string) => void;
  onEditNotebookAppearance: (notebook: Notebook) => void;
  onToggleAllNotes: (notebook: Notebook) => void;
  onDeleteNotebook: (notebook: Notebook) => void;
  onCopyNotebookId: (notebookId: string) => void;
  actionsNotebookId: string | null;
  onActionsNotebookIdChange: (notebookId: string | null) => void;
}) => {
  const { t } = useTranslation();
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);
  const actionsContentRef = useRef<HTMLDivElement>(null);
  const actionsOpen = actionsNotebookId === node.id;
  const selected = node.id === selectedNotebookId;
  const hasChildren = node.children.length > 0;
  const expanded = searchActive || expandedNotebookIds.has(node.id);
  const publicNotebook = inheritedPublic || sharedNotebookIds.has(node.id);
  const notebookActions = buildNotebookActions({
    node,
    t,
    onCreateNotebook,
    onImportMarkdown,
    onRenameNotebook,
    onCopyNotebookId,
    onEditNotebookAppearance,
    onToggleAllNotes,
    onShare: () => onShare({ id: node.id, name: node.name }),
    onDeleteNotebook,
  });
  const runAndClose = (action: () => void) => {
    onClose();
    action();
  };
  useEffect(() => {
    if (!actionsOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (actionsTriggerRef.current?.contains(target) || actionsContentRef.current?.contains(target)) return;
      onActionsNotebookIdChange(null);
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [actionsOpen, onActionsNotebookIdChange]);

  return (
    <div>
      <div
        data-mobile-notebook-id={node.id}
        className={cn(
          "flex h-12 w-full items-center gap-3 rounded-md px-3 text-left text-sm transition",
          selected
            ? "bg-slate-100 font-semibold text-black dark:text-slate-950"
            : "text-slate-800 hover:bg-slate-50"
        )}
        style={{ paddingLeft: `${12 + depth * 18}px` }}
      >
        {hasChildren ? (
          <button
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition",
              selected ? "text-slate-950" : "text-slate-400",
              searchActive ? "cursor-default" : selected ? "hover:bg-slate-100" : "hover:bg-slate-100 hover:text-slate-700"
            )}
            type="button"
            disabled={searchActive}
            aria-label={expanded ? t("mobileNotebookPicker.collapse", { name: node.name }) : t("mobileNotebookPicker.expand", { name: node.name })}
            aria-expanded={expanded}
            onClick={(event) => {
              event.stopPropagation();
              onToggleExpanded(node.id);
            }}
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        ) : (
          <span className="h-8 w-8 shrink-0" aria-hidden="true" />
        )}
        <button
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          type="button"
          aria-label={selected ? t("mobileNotebookPicker.currentNotebook", { name: node.name }) : t("mobileNotebookPicker.switchToNotebook", { name: node.name })}
          aria-current={selected ? "page" : undefined}
          onClick={() => onSelect(node.id)}
        >
          <span className="min-w-0 flex-1 truncate text-base">{node.name}</span>
          {publicNotebook ? (
            <Globe
              className={cn("h-4 w-4 shrink-0", selected ? "text-slate-600" : "text-slate-400")}
              role="img"
              aria-label={t("sharing.notebookPublic")}
            />
          ) : null}
        </button>
        <DropdownMenu open={actionsOpen} onOpenChange={(open) => onActionsNotebookIdChange(open ? node.id : null)}>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button
                  ref={actionsTriggerRef}
                  className="edgeever-coarse-target flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  type="button"
                  aria-label={t("notebookTree.actionsAria", { name: node.name })}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>{t("notebookTree.actions")}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            ref={actionsContentRef}
            align="end"
            collisionPadding={12}
            sideOffset={8}
            className="z-[70] max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-56 overflow-x-hidden overflow-y-auto border-border text-foreground"
          >
            <DropdownMenuLabel className="truncate px-3 py-2 text-xs font-semibold text-muted-foreground">
              {t("notebookTree.actions")}
            </DropdownMenuLabel>
            {notebookActions.map((item) => (
              <Fragment key={item.id}>
                {item.separatorBefore ? <DropdownMenuSeparator className="bg-border" /> : null}
                {item.disabled && item.hint ? (
                  <DropdownMenuItem disabled className="h-auto items-start gap-3 px-3 py-2 text-sm">
                    <item.icon className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="flex min-w-0 flex-col">
                      <span>{item.label}</span>
                      <span className="text-xs leading-4 text-muted-foreground">{item.hint}</span>
                    </span>
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    className={cn(
                      "h-11 gap-3 px-3 text-sm",
                      item.danger
                        && "text-rose-600 focus:bg-rose-50 focus:text-rose-700 dark:text-rose-400 dark:focus:bg-rose-950/40 dark:focus:text-rose-300"
                    )}
                    disabled={item.disabled}
                    onSelect={() => {
                      onActionsNotebookIdChange(null);
                      if (item.id === "copy-id" || item.id === "share") {
                        item.onSelect();
                        return;
                      }

                      runAndClose(item.onSelect);
                    }}
                  >
                    <item.icon className={cn("h-4 w-4 shrink-0", !item.danger && "text-muted-foreground")} />
                    {item.label}
                  </DropdownMenuItem>
                )}
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {hasChildren && expanded ? (
        <div className="mt-1 border-l border-slate-100 pl-1">
          {node.children.map((child) => (
            <MobileNotebookPickerItem
              key={child.id}
              node={child}
              depth={depth + 1}
              expandedNotebookIds={expandedNotebookIds}
              searchActive={searchActive}
              selectedNotebookId={selectedNotebookId}
              sharedNotebookIds={sharedNotebookIds}
              inheritedPublic={publicNotebook}
              onSelect={onSelect}
              onToggleExpanded={onToggleExpanded}
              onShare={onShare}
              onClose={onClose}
              onCreateNotebook={onCreateNotebook}
              onRenameNotebook={onRenameNotebook}
              onImportMarkdown={onImportMarkdown}
              onEditNotebookAppearance={onEditNotebookAppearance}
              onToggleAllNotes={onToggleAllNotes}
              onDeleteNotebook={onDeleteNotebook}
              onCopyNotebookId={onCopyNotebookId}
              actionsNotebookId={actionsNotebookId}
              onActionsNotebookIdChange={onActionsNotebookIdChange}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
};
