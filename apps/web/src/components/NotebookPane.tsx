import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Search, Inbox, SquarePen, ChevronLeft,
  ChevronDown,
  Plus,
  LayoutGrid,
  LayoutList,
  LayoutTemplate,
  BookPlus,
  ArrowDownWideNarrow,
  Notebook as NotebookIcon,
  Tag,
  Paperclip,
  Trash2,
  CircleUserRound,
  Download,
  RotateCcw,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreateMemoTypeItems } from "./CreateMemoTypeItems";
import { ClipboardCopyNotice } from "./ClipboardCopyNotice";
import { SidebarStarMilestoneCard } from "./SidebarStarMilestoneCard";
import { copyTextToClipboard } from "@/lib/clipboard";
import { NotebookTreeItem } from "./NotebookTreeItem";
import { api, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useShowDescendantNotesPreference } from "@/lib/descendant-notes-preference";
import type { Notebook, AuthUser, NoteCreateKind } from "@edgeever/shared";
import type { NotebookDropPosition, NotebookSortMode } from "@/lib/app-helpers";
import type { SyncQueueSummary } from "@/lib/sync-queue";
import {
  buildNotebookTree,
  getNotebookSortOptions,
  getNotebookSortComparator,
  hasEdgeEverDragData,
  readNotebookSectionCollapsedPreference,
  readNotebookTreeCollapsedIdsPreference,
  readNotebookSortPreference,
  writeNotebookSectionCollapsedPreference,
  writeNotebookTreeCollapsedIdsPreference,
  writeNotebookSortPreference,
} from "@/lib/app-helpers";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import { ClientDownloadLinks } from "./ClientDownloadLinks";
import { DesktopUpdateNotice } from "./DesktopUpdateNotice";
import { useDeployedUpdateNotice } from "@/hooks/useDeployedUpdateNotice";
import { PluginToolbarMenu } from "./plugins/PluginToolbarMenu";
import {
  SidebarCollapseButton,
  SidebarNavButton,
  SidebarRailButton,
  SidebarSectionLabel,
  SidebarShortcutButton,
  SidebarTrashShortcut,
  renderPluginSidebarIcon,
} from "./notebook-pane/SidebarPrimitives";
import { SyncStatusBar } from "./notebook-pane/SyncStatusBar";

const NOTEBOOK_DRAG_SCROLL_EDGE_PX = 56;
const NOTEBOOK_DRAG_SCROLL_MAX_STEP_PX = 18;

export const NotebookPane = ({
  notebooks,
  isLoading,
  user,
  view,
  selectedNotebookId,
  onSelect,
  onCreateNotebook,
  onRenameNotebook,
  onImportMarkdown,
  onEditNotebookAppearance,
  onToggleAllNotes,
  onDeleteNotebook,
  onMoveNotebook,
  onMoveMemos,
  onBackToList,
  isPluginPanelActive = false,
  onOpenSharedWithMe,
  showSharedWithMe = false,
  onOpenTags,
  onOpenAssets,
  onOpenTemplates,
  onOpenImport,
  pluginHost,
  onOpenPluginManager,
  onOpenTrash,
  onEmptyTrash,
  onOpenSettings,
  onCreateMemo,
  canCreateMemo,
  isCreatingMemo,
  syncSummary,
  isOnline,
  isSyncingQueuedChanges,
  onSyncQueuedChanges,
  onDiscardConflicts,
  demoMode = false,
  onResetDemo,
  isResettingDemo = false,
  collapsed = false,
  onToggleCollapsed,
  collapseShortcutLabel,
  treeNavigation,
}: {
  treeNavigation?: {
    inboxId: string | null;
    onSearch: () => void;
    searchShortcut: string;
    onCollapse: () => void;
    expandedNotebookIds: ReadonlySet<string>;
    onOpenChange: (notebookId: string, open: boolean) => void;
    renderMemos: (notebookId: string, depth: number) => ReactNode;
    onCreateMemo: (notebookId: string) => void;
  };
  notebooks: Notebook[];
  isLoading: boolean;
  user: AuthUser | null;
  view: string;
  selectedNotebookId: string | null;
  onSelect: (notebookId: string) => void;
  onCreateNotebook: (parentId?: string | null) => void;
  onRenameNotebook: (notebook: Notebook) => void;
  onImportMarkdown: (notebookId: string) => void;
  onEditNotebookAppearance: (notebook: Notebook) => void;
  onToggleAllNotes: (notebook: Notebook) => void;
  onDeleteNotebook: (notebook: Notebook) => void;
  onMoveNotebook: (notebookId: string, targetNotebookId: string, position: NotebookDropPosition) => void;
  onMoveMemos: (memoIds: string[], targetNotebookId: string) => void;
  onBackToList: () => void;
  isPluginPanelActive?: boolean;
  onOpenSharedWithMe?: () => void;
  showSharedWithMe?: boolean;
  onOpenTags: () => void;
  onOpenAssets: () => void;
  onOpenTemplates: () => void;
  onOpenImport?: () => void;
  pluginHost: EdgeEverPluginHost;
  onOpenPluginManager: () => void;
  onOpenTrash: () => void;
  onEmptyTrash: () => void;
  onOpenSettings: () => void;
  onCreateMemo: (kind?: NoteCreateKind) => void;
  canCreateMemo: boolean;
  isCreatingMemo: boolean;
  syncSummary: SyncQueueSummary;
  isOnline: boolean;
  isSyncingQueuedChanges: boolean;
  onSyncQueuedChanges: () => void;
  onDiscardConflicts: () => void;
  imageCompressionEnabled: boolean;
  onImageCompressionChange: (enabled: boolean) => void;
  authRequired: boolean;
  onLogout: () => void;
  isLoggingOut: boolean;
  demoMode?: boolean;
  onResetDemo?: () => void;
  isResettingDemo?: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  collapseShortcutLabel?: string;
}) => {
  const { t } = useTranslation();
  const pluginSnapshot = useSyncExternalStore(pluginHost.subscribe, pluginHost.getSnapshot, pluginHost.getSnapshot);
  const showDescendantNotes = useShowDescendantNotesPreference();
  const { unseen: deployedUpdateUnseen } = useDeployedUpdateNotice();
  // Temporarily keep template actions out of the primary workspace navigation.
  const showTemplateEntry = true;
  const notebookScrollRef = useRef<HTMLDivElement | null>(null);
  const notebookDragScrollFrameRef = useRef<number | null>(null);
  const [expandSiblingsRequest, setExpandSiblingsRequest] = useState<{ parentId: string | null; token: number } | null>(null);
  const [notebookSortMode, setNotebookSortMode] = useState<NotebookSortMode>(readNotebookSortPreference);
  const [collapsedNotebookIds, setCollapsedNotebookIds] = useState<Set<string>>(readNotebookTreeCollapsedIdsPreference);
  const [notebookSectionCollapsed, setNotebookSectionCollapsed] = useState(readNotebookSectionCollapsedPreference);

  const [idCopyNotice, setIdCopyNotice] = useState<{ id: string; status: "copied" | "error" } | null>(null);

  const handleCopyNotebookId = async (id: string) => {
    const copied = await copyTextToClipboard(id).catch(() => false);
    setIdCopyNotice({ id, status: copied ? "copied" : "error" });
  };

  useEffect(() => {
    if (!idCopyNotice) return;
    const timer = window.setTimeout(() => setIdCopyNotice(null), idCopyNotice.status === "copied" ? 2200 : 3000);
    return () => window.clearTimeout(timer);
  }, [idCopyNotice]);

  const handleMoveNotebook = useCallback((notebookId: string, targetNotebookId: string, position: NotebookDropPosition) => {
    setNotebookSortMode("custom");
    onMoveNotebook(notebookId, targetNotebookId, position);
  }, [onMoveNotebook]);

  const stopNotebookDragAutoScroll = useCallback(() => {
    if (notebookDragScrollFrameRef.current === null) {
      return;
    }

    window.cancelAnimationFrame(notebookDragScrollFrameRef.current);
    notebookDragScrollFrameRef.current = null;
  }, []);

  useEffect(() => () => stopNotebookDragAutoScroll(), [stopNotebookDragAutoScroll]);

  const handleExpandNotebookSiblings = useCallback((parentId: string | null) => {
    setExpandSiblingsRequest((current: { parentId: string | null; token: number } | null) => ({ parentId, token: (current?.token ?? 0) + 1 }));
  }, []);

  const handleNotebookScrollDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!hasEdgeEverDragData(event.dataTransfer)) {
      stopNotebookDragAutoScroll();
      return;
    }

    const scrollContainer = notebookScrollRef.current;

    if (!scrollContainer) {
      return;
    }

    const rect = scrollContainer.getBoundingClientRect();
    const distanceToTop = event.clientY - rect.top;
    const distanceToBottom = rect.bottom - event.clientY;
    const topPressure = Math.max(0, NOTEBOOK_DRAG_SCROLL_EDGE_PX - distanceToTop);
    const bottomPressure = Math.max(0, NOTEBOOK_DRAG_SCROLL_EDGE_PX - distanceToBottom);
    const direction = bottomPressure > 0 ? 1 : topPressure > 0 ? -1 : 0;

    if (direction === 0) {
      stopNotebookDragAutoScroll();
      return;
    }

    event.preventDefault();

    const pressure = Math.max(topPressure, bottomPressure) / NOTEBOOK_DRAG_SCROLL_EDGE_PX;
    const scrollStep = Math.max(4, Math.ceil(pressure * NOTEBOOK_DRAG_SCROLL_MAX_STEP_PX)) * direction;
    const tick = () => {
      scrollContainer.scrollTop += scrollStep;
      notebookDragScrollFrameRef.current = window.requestAnimationFrame(tick);
    };

    if (notebookDragScrollFrameRef.current !== null) {
      return;
    }

    notebookDragScrollFrameRef.current = window.requestAnimationFrame(tick);
  };

  const notebookSortOptions = useMemo(() => getNotebookSortOptions(t), [t]);
  const notebookSharesQuery = useQuery({
    queryKey: ["notebook-shares", getConfiguredDesktopApiBaseUrl(), user?.id],
    queryFn: () => api.listNotebookShares(),
    enabled: isOnline,
    retry: false,
    refetchOnMount: "always",
  });
  const sharedNotebookIds = useMemo(() => new Set(notebookSharesQuery.data?.shares.map(share => share.notebookId) ?? []), [notebookSharesQuery.data]);
  const tree = useMemo(() => buildNotebookTree(notebooks, getNotebookSortComparator(notebookSortMode)), [notebooks, notebookSortMode]);
  const visibleCollapsedIds = treeNavigation
    ? new Set(notebooks.filter(notebook => !treeNavigation.expandedNotebookIds.has(notebook.id)).map(notebook => notebook.id))
    : collapsedNotebookIds;
  const activeNotebookSortLabel = notebookSortOptions.find((option) => option.value === notebookSortMode)?.label ?? t("options.notebookSort.nameAsc");

  useEffect(() => {
    writeNotebookSortPreference(notebookSortMode);
  }, [notebookSortMode]);

  useEffect(() => {
    writeNotebookTreeCollapsedIdsPreference(collapsedNotebookIds);
  }, [collapsedNotebookIds]);

  useEffect(() => {
    writeNotebookSectionCollapsedPreference(notebookSectionCollapsed);
  }, [notebookSectionCollapsed]);

  const handleCreateRootNotebook = useCallback(() => {
    setNotebookSectionCollapsed(false);
    onCreateNotebook(null);
  }, [onCreateNotebook]);

  const handleToggleNotebookSection = useCallback(() => {
    setNotebookSectionCollapsed((collapsed) => !collapsed);
  }, []);

  const handleNotebookOpenChange = useCallback((notebookId: string, open: boolean) => {
    setCollapsedNotebookIds((current) => {
      if (current.has(notebookId) === !open) {
        return current;
      }

      const next = new Set(current);
      if (open) {
        next.delete(notebookId);
      } else {
        next.add(notebookId);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!selectedNotebookId) {
      return;
    }

    window.setTimeout(() => {
      const selectedNode = notebookScrollRef.current?.querySelector<HTMLElement>(
        `[data-notebook-id="${CSS.escape(selectedNotebookId)}"]`
      );

      selectedNode?.scrollIntoView({ block: "nearest" });
    }, 0);
  }, [selectedNotebookId, tree]);

  const inbox = treeNavigation && notebooks.find(notebook => notebook.id === treeNavigation.inboxId);
  const secondaryEntries = (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <nav className={cn("grid shrink-0 gap-0.5 px-2 py-1", treeNavigation ? "grid-cols-5 border-t border-[var(--workspace-divider)]" : "grid-cols-2 border-b border-slate-100 sm:grid-cols-3 lg:grid-cols-5")} aria-label={t("notebookPane.secondaryEntries")}>
        <SidebarShortcutButton icon={<Tag className="h-4 w-4" />} label={t("mobileSheets.tags")} onClick={onOpenTags} />
        <SidebarShortcutButton icon={<Paperclip className="h-4 w-4" />} label={t("mobileSheets.assets")} onClick={onOpenAssets} />
        {showTemplateEntry && <SidebarShortcutButton icon={<LayoutTemplate className="h-4 w-4" />} label={t("nav.templates")} onClick={onOpenTemplates} />}
        <PluginToolbarMenu
          host={pluginHost}
          onManage={onOpenPluginManager}
          align="start"
          className="h-8 w-full rounded-md px-0 text-slate-600 hover:bg-slate-50 hover:text-slate-950"
        />
        <SidebarTrashShortcut active={view === "trash"} onOpenTrash={onOpenTrash} onEmptyTrash={onEmptyTrash} />
      </nav>
    </TooltipProvider>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" data-notebook-sidebar-collapsed={collapsed ? "true" : "false"}>
      <div className={cn("flex min-h-0 flex-1 flex-col", collapsed && "hidden")}>
      {treeNavigation ? (
        <header className="shrink-0 px-2 pb-2 pt-[env(safe-area-inset-top)]">
          <div className="flex h-10 items-center text-slate-600">
            <SidebarCollapseButton collapsed={false} onToggle={treeNavigation.onCollapse} shortcutLabel={collapseShortcutLabel} />
            <span className="min-w-0 flex-1 truncate px-1 text-xs font-semibold text-slate-900">EdgeEver</span>
            {inbox && (
              <Tooltip><TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={inbox.name} onClick={() => onSelect(inbox.id)}>
                  <Inbox className="h-4 w-4" />
                </Button>
              </TooltipTrigger><TooltipContent>{inbox.name}</TooltipContent></Tooltip>
            )}
            <Tooltip><TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t("notebookPane.newMemo")}
                disabled={!canCreateMemo || isCreatingMemo} onClick={() => onCreateMemo()}>
                <SquarePen className="h-4 w-4" />
              </Button>
            </TooltipTrigger><TooltipContent>{t("notebookPane.newMemo")}</TooltipContent></Tooltip>
            <DropdownMenu>
              <Tooltip><TooltipTrigger asChild><DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-5" aria-label={t("diagram.createType")} disabled={!canCreateMemo || isCreatingMemo}>
                  <ChevronDown className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger></TooltipTrigger><TooltipContent>{t("diagram.createType")}</TooltipContent></Tooltip>
              <DropdownMenuContent align="end" className="w-60">
                <CreateMemoTypeItems onCreateMemo={onCreateMemo} onOpenTemplates={showTemplateEntry ? onOpenTemplates : undefined} onOpenImport={onOpenImport} />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <button type="button" aria-label={t("webTree.search")} onClick={treeNavigation.onSearch}
            className="flex h-8 w-full items-center gap-2 rounded-lg border border-[var(--workspace-divider)] px-2 text-xs text-slate-500 hover:bg-workspace-hover">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">{t("webTree.search")}</span>
            <kbd className="shrink-0 text-[10px]">{treeNavigation.searchShortcut}</kbd>
          </button>
        </header>
      ) : (
      <header className="flex h-[calc(4rem+env(safe-area-inset-top))] shrink-0 items-end justify-between border-b border-slate-200 px-4 pb-3 pt-[env(safe-area-inset-top)] lg:hidden">
        <div>
          <div className="text-base font-semibold tracking-normal">{t("notebookPane.notebooks")}</div>
          <div className="text-xs text-slate-500">{user?.username ?? t("notebookPane.workspaceFallback")}</div>
        </div>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" title={t("notebookPane.backToList")} aria-label={t("notebookPane.backToList")} onClick={onBackToList}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" title={t("notebookPane.newNotebook")} aria-label={t("notebookPane.newNotebook")} onClick={handleCreateRootNotebook}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </header>
      )}

      {!treeNavigation && secondaryEntries}

      {window.edgeeverDesktop?.isAvailable && (
        <div className="px-3 pt-1">
          <SyncStatusBar
            summary={syncSummary}
            isOnline={isOnline}
            isSyncing={isSyncingQueuedChanges}
            onSyncNow={onSyncQueuedChanges}
            onDiscardConflicts={onDiscardConflicts}
            notebooks={notebooks}
          />
        </div>
      )}

      {!treeNavigation && <div className="hidden shrink-0 px-3 pb-1.5 pt-1 lg:block">
        <div className="edgeever-create-memo-split flex overflow-hidden rounded-xl border border-slate-200/90 bg-card shadow-[0_4px_12px_rgba(15,23,42,0.05)] transition-shadow duration-200 hover:shadow-[0_6px_16px_rgba(15,23,42,0.08)]">
          <button
            className="group flex h-10 max-w-[calc(100%-2.25rem)] shrink-0 items-center gap-2 px-2 text-left transition-colors duration-150 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            type="button"
            aria-label={t("notebookPane.newMemo")}
            onClick={() => onCreateMemo()}
            disabled={!canCreateMemo || isCreatingMemo}
          >
            <span className="edgeever-create-memo-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white shadow-[0_4px_10px_rgb(var(--brand-green-rgb)/0.22)] transition-transform duration-150 group-hover:scale-[1.03] group-focus-visible:ring-2 group-focus-visible:ring-slate-900/20 group-focus-visible:ring-offset-2">
              <Plus className="h-4 w-4" />
            </span>
            <span className="whitespace-nowrap text-xs font-semibold text-slate-950">{t("notebookPane.newMemo")}</span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="group relative flex h-10 min-w-9 flex-1 items-center justify-center gap-0.5 px-1.5 text-xs font-medium text-slate-600 transition-colors before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-[var(--workspace-divider)] hover:bg-workspace-hover hover:text-slate-950 focus-visible:bg-workspace-hover focus-visible:text-slate-950 focus-visible:outline-none data-[state=open]:bg-workspace-selection data-[state=open]:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
                type="button"
                aria-label={t("diagram.createType")}
                disabled={!canCreateMemo || isCreatingMemo}
              >
                <span className="edgeever-create-memo-split__more-label min-w-0 truncate">{t("diagram.moreTypes")}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={8} className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 overflow-y-auto">
              <CreateMemoTypeItems
                onCreateMemo={onCreateMemo}
                onOpenTemplates={showTemplateEntry ? onOpenTemplates : undefined}
                onOpenImport={onOpenImport}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>}

      <div
        ref={notebookScrollRef}
        className="flex-1 overflow-y-auto px-3 py-4 lg:pt-0"
        onDragEnd={stopNotebookDragAutoScroll}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            stopNotebookDragAutoScroll();
          }
        }}
        onDragOver={handleNotebookScrollDragOver}
        onDrop={stopNotebookDragAutoScroll}
      >
        <nav className="mb-1 space-y-1" aria-label={t("notebookPane.entries")}>
          <SidebarNavButton
            active={!isPluginPanelActive && view === "notebook" && selectedNotebookId === null}
            icon={<LayoutList className="h-4 w-4" />}
            label={t("notebookPane.allMemos")}
            onClick={onBackToList}
          />
          {pluginSnapshot.sidebarItems.map((item) => (
            <SidebarNavButton
              key={`${item.pluginId}:${item.id}`}
              active={item.active}
              icon={renderPluginSidebarIcon(item.icon)}
              label={item.label}
              badge={item.badge ?? undefined}
              badgeTone={item.badgeTone}
              onClick={() => {
                void pluginHost.runSidebarItem(item.pluginId, item.id).catch((error) => {
                  console.error("Plugin sidebar item failed", error);
                });
              }}
            />
          ))}
          {showSharedWithMe && onOpenSharedWithMe ? (
            <SidebarNavButton
              active={!isPluginPanelActive && view === "shared"}
              icon={<Users className="h-4 w-4" />}
              label={t("notebookPane.sharedWithMe")}
              onClick={onOpenSharedWithMe}
            />
          ) : null}
          {(demoMode || (import.meta.env.DEV && typeof __EDGEEVER_DEVELOPMENT_PROFILE__ !== "undefined" && __EDGEEVER_DEVELOPMENT_PROFILE__ === "local")) && onResetDemo && (
            <SidebarNavButton
              tone="warning"
              icon={<RotateCcw className={cn("h-4 w-4 text-amber-600", isResettingDemo && "animate-spin")} />}
              label={isResettingDemo ? t("demo.resetting") : t("demo.resetButton")}
              onClick={onResetDemo}
            />
          )}
        </nav>

        <div className="group mb-2 flex items-center justify-between gap-2">
          <SidebarSectionLabel
            icon={<NotebookIcon className="h-4 w-4" />}
            label={t("notebookPane.notebooks")}
            collapsed={notebookSectionCollapsed}
            collapsible={!isLoading && tree.length > 0}
            onToggle={handleToggleNotebookSection}
            toggleLabel={t(notebookSectionCollapsed ? "notebookPane.expandNotebooks" : "notebookPane.collapseNotebooks")}
          />
          <div className="flex items-center gap-1 opacity-100 transition-opacity duration-200 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
            <button
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors duration-200 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70"
              type="button"
              title={t("notebookPane.newNotebook")}
              aria-label={t("notebookPane.newNotebook")}
              onClick={handleCreateRootNotebook}
            >
              <BookPlus className="h-3.5 w-3.5" />
            </button>
            <DropdownMenu>
              <TooltipProvider delayDuration={0} skipDelayDuration={0}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button
                        className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors duration-200 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70"
                        type="button"
                        aria-label={t("notebookPane.sortTitle", { label: activeNotebookSortLabel })}
                      >
                        <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t("notebookPane.sortTitle", { label: activeNotebookSortLabel })}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <DropdownMenuContent align="end" className="w-36">
                {notebookSortOptions.map((option) => (
                  <DropdownMenuCheckboxItem
                    key={option.value}
                    checked={notebookSortMode === option.value}
                    onSelect={() => setNotebookSortMode(option.value)}
                  >
                    {option.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {notebookSectionCollapsed ? null : isLoading ? (
          <div className="mb-4 px-2 py-3 text-sm text-slate-500">{t("notebookPane.loading")}</div>
        ) : (
          <div className="mb-4 space-y-1" data-notebook-tree>
            {tree.map((node) => (
              <NotebookTreeItem
                key={node.id}
                node={node}
                depth={0}
                selectedNotebookId={isPluginPanelActive ? null : selectedNotebookId}
                onSelect={onSelect}
                onCreateNotebook={onCreateNotebook}
                onCopyNotebookId={handleCopyNotebookId}
                onRenameNotebook={onRenameNotebook}
                onImportMarkdown={onImportMarkdown}
                onEditNotebookAppearance={onEditNotebookAppearance}
                onToggleAllNotes={onToggleAllNotes}
                onDeleteNotebook={onDeleteNotebook}
                onMoveNotebook={handleMoveNotebook}
                onMoveMemos={onMoveMemos}
                onDragScroll={handleNotebookScrollDragOver}
                collapsedNotebookIds={visibleCollapsedIds}
                onOpenChange={treeNavigation?.onOpenChange ?? handleNotebookOpenChange}
                expandSiblingsRequest={expandSiblingsRequest}
                onExpandSiblings={handleExpandNotebookSiblings}
                sharedNotebookIds={sharedNotebookIds}
                showDescendantNotes={treeNavigation ? false : showDescendantNotes}
                renderMemos={treeNavigation?.renderMemos}
                onCreateMemo={treeNavigation?.onCreateMemo}
              />
            ))}
          </div>
        )}

      </div>
      {treeNavigation && secondaryEntries}
      </div>

      {collapsed && onToggleCollapsed ? (
        <TooltipProvider delayDuration={0} skipDelayDuration={0}>
          <div className="flex min-h-0 flex-1 flex-col items-center px-1.5 pt-4" data-notebook-sidebar-rail>
            <div className="flex shrink-0 flex-col items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="edgeever-create-memo-icon flex h-8 w-8 items-center justify-center rounded-full text-white shadow-[0_3px_8px_rgb(var(--brand-green-rgb)/0.24)] transition-transform duration-150 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label={t("notebookPane.newMemo")}
                    onClick={() => onCreateMemo()}
                    disabled={!canCreateMemo || isCreatingMemo}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">{t("notebookPane.newMemo")}</TooltipContent>
              </Tooltip>
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:cursor-not-allowed disabled:opacity-50"
                        aria-label={t("diagram.createType")}
                        disabled={!canCreateMemo || isCreatingMemo}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="right">{t("diagram.createType")}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="start" side="right" sideOffset={8} className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 overflow-y-auto">
                  <CreateMemoTypeItems
                    onCreateMemo={onCreateMemo}
                    onOpenTemplates={showTemplateEntry ? onOpenTemplates : undefined}
                    onOpenImport={onOpenImport}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <nav className="mt-3 flex min-h-0 flex-1 flex-col items-center gap-1" aria-label={t("notebookPane.entries")}>
              <SidebarRailButton
                active={!isPluginPanelActive && view === "notebook" && selectedNotebookId === null}
                icon={<LayoutList className="h-4 w-4" />}
                label={t("notebookPane.allMemos")}
                onClick={onBackToList}
              />
              {pluginSnapshot.sidebarItems.map((item) => (
                <SidebarRailButton
                  key={`${item.pluginId}:${item.id}`}
                  active={item.active}
                  icon={renderPluginSidebarIcon(item.icon)}
                  label={item.label}
                  notice={item.badgeTone === "danger" && (item.badge ?? 0) > 0}
                  onClick={() => {
                    void pluginHost.runSidebarItem(item.pluginId, item.id).catch((error) => {
                      console.error("Plugin sidebar item failed", error);
                    });
                  }}
                />
              ))}
              {showSharedWithMe && onOpenSharedWithMe ? (
                <SidebarRailButton
                  active={!isPluginPanelActive && view === "shared"}
                  icon={<Users className="h-4 w-4" />}
                  label={t("notebookPane.sharedWithMe")}
                  onClick={onOpenSharedWithMe}
                />
              ) : null}
              <SidebarRailButton
                active={!isPluginPanelActive && view === "notebook" && selectedNotebookId !== null}
                icon={<NotebookIcon className="h-4 w-4" />}
                label={t("notebookPane.notebooks")}
                onClick={onToggleCollapsed}
              />
              <SidebarRailButton icon={<Tag className="h-4 w-4" />} label={t("mobileSheets.tags")} onClick={onOpenTags} />
              <SidebarRailButton icon={<Paperclip className="h-4 w-4" />} label={t("mobileSheets.assets")} onClick={onOpenAssets} />
              {showTemplateEntry ? (
                <SidebarRailButton icon={<LayoutTemplate className="h-4 w-4" />} label={t("nav.templates")} onClick={onOpenTemplates} />
              ) : null}
              <PluginToolbarMenu
                host={pluginHost}
                onManage={onOpenPluginManager}
                align="start"
                side="right"
                tooltipSide="right"
                className="h-9 w-9 text-slate-600"
              />
              <div className="mt-auto flex flex-col items-center gap-1 border-t border-slate-200/80 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
                <SidebarRailButton
                  active={view === "trash"}
                  icon={<Trash2 className="h-4 w-4" />}
                  label={t("notebookPane.trash")}
                  onClick={onOpenTrash}
                />
                <SidebarRailButton
                  icon={<CircleUserRound className="h-4 w-4" />}
                  label={t("notebookPane.profile")}
                  notice={deployedUpdateUnseen}
                  onClick={onOpenSettings}
                />
                <SidebarCollapseButton collapsed onToggle={onToggleCollapsed} className="h-9 w-9" tooltipSide="right" shortcutLabel={collapseShortcutLabel} />
              </div>
            </nav>
          </div>
        </TooltipProvider>
      ) : (
      <>
      <SidebarStarMilestoneCard
        notebooks={notebooks}
        isLoading={isLoading}
        demoMode={demoMode}
        collapsed={collapsed}
      />
      <footer className="edgeever-workspace-sidebar-footer border-t border-[var(--workspace-divider)] px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
        <div className="space-y-1">
          {!window.edgeeverDesktop?.isAvailable && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="flex h-9 w-full items-center gap-3 rounded-md px-3 text-left text-xs font-medium leading-5 text-slate-700 transition-colors duration-200 hover:bg-workspace-hover hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 data-[state=open]:bg-workspace-hover data-[state=open]:text-slate-950"
                  type="button"
                  aria-label={t("pwa.sidebarDownloadsTitle") || "下载 EdgeEver 客户端与浏览器插件"}
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    <Download className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{t("pwa.clientsAndExtensions")}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                sideOffset={6}
                className="w-64 rounded-lg border border-slate-200 bg-card p-1.5 shadow-xl  "
              >
                <ClientDownloadLinks />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <div className="flex items-center gap-1">
            <button
              onClick={onOpenSettings}
              className="flex h-9 min-w-0 flex-1 items-center gap-3 rounded-md px-3 text-left text-xs font-medium leading-5 text-slate-700 transition-colors duration-200 hover:bg-workspace-hover hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70"
              type="button"
              aria-label={t("notebookPane.profile")}
            >
              <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                <CircleUserRound className="h-4 w-4" />
                {deployedUpdateUnseen ? <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-[var(--workspace-sidebar)]" /> : null}
              </span>
              <span className="min-w-0 flex-1 truncate">{t("notebookPane.profile")}</span>
            </button>
            <DesktopUpdateNotice />
            {!treeNavigation && onToggleCollapsed ? (
              <SidebarCollapseButton collapsed={collapsed} onToggle={onToggleCollapsed} className="hidden lg:inline-flex" shortcutLabel={collapseShortcutLabel} />
            ) : null}
          </div>
        </div>
      </footer>
      </>
      )}
      {idCopyNotice && (
        <ClipboardCopyNotice status={idCopyNotice.status}>
          {t(idCopyNotice.status === "copied" ? "notebookTree.idCopied" : "notebookTree.idCopyFailed", { id: idCopyNotice.id })}
        </ClipboardCopyNotice>
      )}
    </div>
  );
};
