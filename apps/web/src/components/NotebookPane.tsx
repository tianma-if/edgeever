import { orderEntries, pluginEntryId, type SidebarPreference } from "@/lib/sidebar-preference";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronsDownUp,
  ChevronsUpDown,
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
import { NotebookSearch } from "./NotebookSearch";
import { NotebookTreeItem } from "./NotebookTreeItem";
import { api, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useShowDescendantNotesPreference } from "@/lib/descendant-notes-preference";
import type { Notebook, AuthUser, CloudInstanceInfo, NoteCreateKind, TagSummary } from "@edgeever/shared";
import type { NotebookDropPosition, NotebookSortMode } from "@/lib/app-helpers";
import type { SyncQueueSummary } from "@/lib/sync-queue";
import {
  buildNotebookTree,
  getExpandableNotebookIds,
  getNotebookAncestorIds,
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
import { usePinnedTagsSection } from "@/lib/pinned-tags";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import { ClientDownloadLinks } from "./ClientDownloadLinks";
import { resolveAvatarInitials, resolveSafeAvatarUrl } from "@/lib/avatar";
import { handleCloudBillingLinkClick } from "@/lib/cloud-billing-handoff";
import {
  computeTrialDaysRemaining,
  formatCloudPromoEndDate,
  getCloudTierBadgeClassName,
  isMobileAppShell,
  resolveActiveCloudPromo,
  resolveBillingLink,
  resolveCloudTierKind,
} from "@/lib/cloud-tier";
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
import { PinnedTagList } from "./notebook-pane/PinnedTagList";
import { PinnedGroupDropLine, hasPinnedGroupDragData, usePinnedGroupDrag } from "./notebook-pane/pinned-group-drag";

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
  pinnedTags,
  onLoadTags,
  selectedTag,
  onSelectTag,
  onTogglePinnedTag,
  onMovePinnedTag,
  onOpenAssets,
  onOpenTemplates,
  onOpenImport,
  sidebar,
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
  cloud = null,
  cloudReadOnly = false,
  onResetDemo,
  isResettingDemo = false,
  collapsed = false,
  onToggleCollapsed,
  collapseShortcutLabel,
}: {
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
  onMoveNotebook: (notebookId: string, targetNotebookId: string, position: NotebookDropPosition, options?: { fromSortMode?: NotebookSortMode }) => void;
  onMoveMemos: (memoIds: string[], targetNotebookId: string) => void;
  onBackToList: () => void;
  isPluginPanelActive?: boolean;
  onOpenSharedWithMe?: () => void;
  showSharedWithMe?: boolean;
  onOpenTags: () => void;
  pinnedTags: string[];
  onLoadTags: () => Promise<{ tags: TagSummary[] }>;
  selectedTag: string | null;
  onSelectTag: (tag: string) => void;
  onTogglePinnedTag: (tag: string) => void;
  onMovePinnedTag: (tag: string, targetTag: string, position: "before" | "after") => void;
  onOpenAssets: () => void;
  onOpenTemplates: () => void;
  onOpenImport?: () => void;
  sidebar: SidebarPreference;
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
  cloud?: CloudInstanceInfo | null;
  cloudReadOnly?: boolean;
  onResetDemo?: () => void;
  isResettingDemo?: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  collapseShortcutLabel?: string;
}) => {
  const { t, i18n } = useTranslation();
  const pluginSnapshot = useSyncExternalStore(pluginHost.subscribe, pluginHost.getSnapshot, pluginHost.getSnapshot);
  const showDescendantNotes = useShowDescendantNotesPreference();
  const { unseen: deployedUpdateUnseen } = useDeployedUpdateNotice();
  // Temporarily keep template actions out of the primary workspace navigation.
  const showTemplateEntry = true;
  const profileAvatarUrl = resolveSafeAvatarUrl(user?.avatarUrl);
  const profileAvatarInitials = resolveAvatarInitials(user, 1);
  const [profileAvatarFailed, setProfileAvatarFailed] = useState(false);

  useEffect(() => {
    setProfileAvatarFailed(false);
  }, [profileAvatarUrl]);

  const profileIcon = profileAvatarUrl && !profileAvatarFailed ? (
    <img
      src={profileAvatarUrl}
      alt={user?.displayName || user?.username || t("notebookPane.profile")}
      referrerPolicy="no-referrer"
      data-profile-avatar="true"
      className="h-[18px] w-[18px] max-w-none shrink-0 rounded-full object-cover ring-1 ring-slate-900/10 dark:ring-white/15"
      onError={() => setProfileAvatarFailed(true)}
    />
  ) : profileAvatarInitials ? (
    <span
      data-profile-avatar-initials="true"
      aria-hidden="true"
      className="flex h-[18px] w-[18px] shrink-0 select-none items-center justify-center rounded-full bg-gradient-to-b from-[#f1f3f6] to-[#e4e8ee] text-[10px] font-semibold leading-none text-[#2a3037] ring-1 ring-slate-900/10 dark:from-[#3d444d] dark:to-[#2a3037] dark:text-[#eceff3] dark:ring-white/15"
    >
      {profileAvatarInitials}
    </span>
  ) : (
    <CircleUserRound className="h-4 w-4" />
  );
  const cloudTier = resolveCloudTierKind(cloud);
  const desktopClient = typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable === true;
  const sidebarBillingLink = isMobileAppShell() ? null : resolveBillingLink(cloud?.billingUrl, desktopClient);
  const trialDaysRemaining = cloudTier === "trial" ? computeTrialDaysRemaining(cloud?.trialEndsAt) : null;
  const showSidebarTrialLink =
    (cloudTier === "trial" || cloudTier === "free" || cloudReadOnly) && Boolean(sidebarBillingLink);
  const trialEndingSoon = cloudReadOnly || (trialDaysRemaining !== null && trialDaysRemaining <= 3);
  const sidebarBillingStatusLabel = cloudReadOnly
    ? t("accountInfo.cloudReadOnly")
    : cloudTier === "trial"
      ? (trialDaysRemaining !== null
        ? t("accountInfo.cloudTrialDaysLeft", { days: trialDaysRemaining })
        : t("accountInfo.cloudTrial"))
      : t("accountInfo.cloudPlans.free");
  const activeCloudPromo = showSidebarTrialLink ? resolveActiveCloudPromo(cloud?.promo) : null;
  const promoCampaignLabel = activeCloudPromo
    ? t(`accountInfo.cloudPromo.campaigns.${activeCloudPromo.campaign}`)
    : null;
  const promoDiscountLabel = activeCloudPromo
    ? t("accountInfo.cloudPromo.discountBadge", { percent: activeCloudPromo.discountPercent })
    : null;
  const promoEndDateLabel = activeCloudPromo
    ? formatCloudPromoEndDate(activeCloudPromo.endsAt, i18n.language)
    : null;
  const promoTooltip = activeCloudPromo && promoCampaignLabel && promoDiscountLabel
    ? promoEndDateLabel
      ? `${promoCampaignLabel} · ${promoDiscountLabel} · ${t("accountInfo.cloudPromo.until", { date: promoEndDateLabel })}`
      : `${promoCampaignLabel} · ${promoDiscountLabel}`
    : undefined;
  const cloudBadgeLabel = cloudTier === "trial"
    ? t("accountInfo.cloudTierBadge.trial")
    : cloudTier === "free"
      ? t("accountInfo.cloudTierBadge.free")
      : cloudTier === "ultra"
        ? t("accountInfo.cloudPlans.ultra")
        : cloudTier === "pro"
          ? t("accountInfo.cloudPlans.pro")
          : "Cloud";
  const scrolledNotebookId = useRef<string | null>(null);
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
    const currentSortMode = notebookSortMode;
    setNotebookSortMode("custom");
    onMoveNotebook(notebookId, targetNotebookId, position, { fromSortMode: currentSortMode });
  }, [notebookSortMode, onMoveNotebook]);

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
    if (!hasEdgeEverDragData(event.dataTransfer) && !hasPinnedGroupDragData(event.dataTransfer)) {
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
  const pinnedTagsSection = usePinnedTagsSection();
  const pinnedGroupDrag = usePinnedGroupDrag(pinnedTagsSection, stopNotebookDragAutoScroll);
  const tagsQuery = useQuery({
    queryKey: ["tags"],
    queryFn: onLoadTags,
    networkMode: "offlineFirst",
    enabled: pinnedTags.length > 0 && !pinnedTagsSection.collapsed && !collapsed,
  });
  const sharedNotebookIds = useMemo(() => new Set(notebookSharesQuery.data?.shares.map(share => share.notebookId) ?? []), [notebookSharesQuery.data]);
  const tree = useMemo(() => buildNotebookTree(notebooks, getNotebookSortComparator(notebookSortMode)), [notebooks, notebookSortMode]);
  const branchIds = useMemo(() => getExpandableNotebookIds(tree), [tree]);
  const allCollapsed = branchIds.every(id => collapsedNotebookIds.has(id));
  const toggleBranchesLabel = t(allCollapsed ? "mobileNotebookPicker.expandAllAria" : "mobileNotebookPicker.collapseAllAria");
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
    if (scrolledNotebookId.current === selectedNotebookId) return;
    scrolledNotebookId.current = null;
    if (!selectedNotebookId || collapsed || notebookSectionCollapsed || isLoading) return;

    const ancestors = getNotebookAncestorIds(tree, selectedNotebookId);
    const closed = ancestors.filter((id) => id !== selectedNotebookId && collapsedNotebookIds.has(id));
    if (closed.length > 0) {
      setCollapsedNotebookIds((current) => {
        const next = new Set(current);
        for (const id of closed) next.delete(id);
        return next;
      });
      return;
    }

    const selectedNode = notebookScrollRef.current?.querySelector<HTMLElement>(
      `[data-notebook-id="${CSS.escape(selectedNotebookId)}"]`
    );
    if (!selectedNode) return;

    let observer: ResizeObserver | undefined;
    const scroll = () => {
      if (!selectedNode.getClientRects().length) {
        observer ??= new ResizeObserver(scroll);
        observer.observe(selectedNode);
        return;
      }
      observer?.disconnect();
      selectedNode.scrollIntoView({ block: "nearest" });
      scrolledNotebookId.current = selectedNotebookId;
    };
    const timer = window.setTimeout(scroll, 0);
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
    };
  }, [selectedNotebookId, tree, collapsedNotebookIds, collapsed, notebookSectionCollapsed, isLoading]);

  const activePinnedTag = !isPluginPanelActive && view === "notebook" && selectedTag !== null && pinnedTags.includes(selectedTag)
    ? selectedTag
    : null;
  // The collapsed rail has no pinned tags, so "All notes" stays highlighted there.
  const pinnedTagHighlighted = activePinnedTag !== null && !collapsed;

  const pinnedTagList = (
    <PinnedTagList
      tags={pinnedTags}
      tagSummaries={tagsQuery.data?.tags}
      activeTag={activePinnedTag}
      section={pinnedTagsSection}
      onSelectTag={onSelectTag}
      onUnpinTag={onTogglePinnedTag}
      onMoveTag={onMovePinnedTag}
    />
  );

  const visible = ({ id }: { id: string }) => !sidebar.hidden.includes(id);
  const navigation = orderEntries([
    {
      id: "all",
      active: !isPluginPanelActive && view === "notebook" && selectedNotebookId === null && !pinnedTagHighlighted,
      icon: <LayoutList className="h-4 w-4" />,
      label: t("notebookPane.allMemos"),
      onClick: onBackToList,
    },
    ...pluginSnapshot.sidebarItems.map(item => ({
      id: pluginEntryId(item),
      active: item.active,
      icon: renderPluginSidebarIcon(item.icon),
      label: item.label,
      badge: item.badge ?? undefined,
      badgeTone: item.badgeTone,
      notice: item.badgeTone === "danger" && (item.badge ?? 0) > 0,
      onClick: () => {
        void pluginHost.runSidebarItem(item.pluginId, item.id).catch((error) => {
          console.error("Plugin sidebar item failed", error);
        });
      },
    })),
    ...(showSharedWithMe && onOpenSharedWithMe ? [{
      id: "shared",
      active: !isPluginPanelActive && view === "shared",
      icon: <Users className="h-4 w-4" />,
      label: t("notebookPane.sharedWithMe"),
      onClick: onOpenSharedWithMe,
    }] : []),
  ], sidebar.navigation).filter(visible);

  const shortcuts = orderEntries([
    { id: "tags", icon: <Tag className="h-4 w-4" />, label: t("mobileSheets.tags"), onClick: onOpenTags },
    { id: "assets", icon: <Paperclip className="h-4 w-4" />, label: t("mobileSheets.assets"), onClick: onOpenAssets },
    { id: "templates", icon: <LayoutTemplate className="h-4 w-4" />, label: t("nav.templates"), onClick: onOpenTemplates },
    { id: "plugins" },
    { id: "trash", icon: <Trash2 className="h-4 w-4" />, label: t("notebookPane.trash"), onClick: onOpenTrash },
  ] as const, sidebar.shortcuts).filter(visible);

  const renderShortcuts = (rail: boolean) => shortcuts.map(entry => {
    if (entry.id === "plugins") {
      return (
        <PluginToolbarMenu
          key={entry.id}
          host={pluginHost}
          onManage={onOpenPluginManager}
          align="start"
          side={rail ? "right" : undefined}
          tooltipSide={rail ? "right" : undefined}
          className={rail ? "h-9 w-9 text-slate-600" : "h-8 w-full rounded-md px-0 text-slate-600 hover:bg-slate-50 hover:text-slate-950"}
        />
      );
    }
    if (rail) return <SidebarRailButton key={entry.id} active={entry.id === "trash" && view === "trash"} icon={entry.icon} label={entry.label} onClick={entry.onClick} />;
    if (entry.id === "trash") return <SidebarTrashShortcut key={entry.id} active={view === "trash"} onOpenTrash={onOpenTrash} onEmptyTrash={onEmptyTrash} />;
    return <SidebarShortcutButton key={entry.id} icon={entry.icon} label={entry.label} onClick={entry.onClick} />;
  });

  const secondaryEntries = shortcuts.length > 0 && (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <nav className="grid shrink-0 grid-cols-2 gap-0.5 border-b border-slate-100 px-2 py-1 sm:grid-cols-3 lg:grid-cols-5" aria-label={t("notebookPane.secondaryEntries")}>
        {renderShortcuts(false)}
      </nav>
    </TooltipProvider>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" data-notebook-sidebar-collapsed={collapsed ? "true" : "false"}>
      <div className={cn("flex min-h-0 flex-1 flex-col", collapsed && "hidden")}>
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

      {secondaryEntries}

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

      <div className="hidden shrink-0 px-3 pb-1.5 pt-1 lg:block">
        <div className="edgeever-create-memo-split flex overflow-hidden rounded-xl border border-slate-200/90 bg-card shadow-[0_4px_12px_rgba(15,23,42,0.05)] transition-shadow duration-200 hover:shadow-[0_6px_16px_rgba(15,23,42,0.08)]">
          <button
            className="group flex h-10 max-w-[calc(100%-2.25rem)] shrink-0 items-center gap-2 px-2 text-left transition-colors duration-150 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            type="button"
            aria-label={t("notebookPane.newMemo")}
            onClick={() => onCreateMemo()}
            disabled={!canCreateMemo || isCreatingMemo}
          >
            <span className="edgeever-create-memo-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-full shadow-[0_4px_10px_rgb(var(--edgeever-theme-create-memo-button-rgb,var(--brand-green-rgb))/0.22)] transition-transform duration-150 group-hover:scale-[1.03] group-focus-visible:ring-2 group-focus-visible:ring-slate-900/20 group-focus-visible:ring-offset-2">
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
      </div>

      <div
        ref={notebookScrollRef}
        className="flex-1 overflow-y-auto px-3 py-4 lg:pt-0"
        onDragEnd={() => {
          stopNotebookDragAutoScroll();
          pinnedGroupDrag.clear();
        }}
        onDragOverCapture={pinnedGroupDrag.onDragOverCapture}
        onDropCapture={pinnedGroupDrag.onDropCapture}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            stopNotebookDragAutoScroll();
            pinnedGroupDrag.clear();
          }
        }}
        onDragOver={handleNotebookScrollDragOver}
        onDrop={stopNotebookDragAutoScroll}
      >
        <nav className="mb-1 space-y-1" aria-label={t("notebookPane.entries")}>
          {navigation.map(({ id, ...props }) => <SidebarNavButton key={id} {...props} />)}
          {(demoMode || (import.meta.env.DEV && typeof __EDGEEVER_DEVELOPMENT_PROFILE__ !== "undefined" && __EDGEEVER_DEVELOPMENT_PROFILE__ === "local")) && onResetDemo && (
            <SidebarNavButton
              tone="warning"
              icon={<RotateCcw className={cn("h-4 w-4 text-amber-600", isResettingDemo && "animate-spin")} />}
              label={isResettingDemo ? t("demo.resetting") : t("demo.resetButton")}
              onClick={onResetDemo}
            />
          )}
        </nav>

        {!pinnedTagsSection.belowNotebooks && pinnedTagList}
        <PinnedGroupDropLine markerRef={pinnedGroupDrag.notebooksStartRef} visible={pinnedGroupDrag.lineAbove} />

        <div className="group mb-2 flex flex-wrap items-center justify-between gap-x-1 [&>:first-child]:basis-24">
          <SidebarSectionLabel
            icon={<NotebookIcon className="h-4 w-4" />}
            label={t("notebookPane.notebooks")}
            collapsed={notebookSectionCollapsed}
            collapsible={!isLoading && tree.length > 0}
            onToggle={handleToggleNotebookSection}
            toggleLabel={t(notebookSectionCollapsed ? "notebookPane.expandNotebooks" : "notebookPane.collapseNotebooks")}
          />
          <div className="ml-auto flex items-center opacity-100 transition-opacity duration-200 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
            {!isLoading && !notebookSectionCollapsed && branchIds.length > 0 && (
              <TooltipProvider delayDuration={0}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={toggleBranchesLabel}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2"
                      onClick={() => setCollapsedNotebookIds(new Set(allCollapsed ? [] : branchIds))}
                    >
                      {allCollapsed ? <ChevronsUpDown className="h-3.5 w-3.5" /> : <ChevronsDownUp className="h-3.5 w-3.5" />}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{toggleBranchesLabel}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            <NotebookSearch notebooks={notebooks} onSelect={(id) => {
              setNotebookSectionCollapsed(false);
              const ancestors = new Set(getNotebookAncestorIds(tree, id));
              setCollapsedNotebookIds(current => new Set([...current].filter(key => !ancestors.has(key))));
              onSelect(id);
            }} />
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
                collapsedNotebookIds={collapsedNotebookIds}
                onOpenChange={handleNotebookOpenChange}
                expandSiblingsRequest={expandSiblingsRequest}
                onExpandSiblings={handleExpandNotebookSiblings}
                sharedNotebookIds={sharedNotebookIds}
                showDescendantNotes={showDescendantNotes}
              />
            ))}
          </div>
        )}

        <PinnedGroupDropLine markerRef={pinnedGroupDrag.notebooksEndRef} visible={pinnedGroupDrag.lineBelow} />
        {pinnedTagsSection.belowNotebooks && pinnedTagList}
      </div>
      </div>

      {collapsed && onToggleCollapsed ? (
        <TooltipProvider delayDuration={0} skipDelayDuration={0}>
          <div className="flex min-h-0 flex-1 flex-col items-center px-1.5 pt-4" data-notebook-sidebar-rail>
            <div className="flex shrink-0 flex-col items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="edgeever-create-memo-icon flex h-8 w-8 items-center justify-center rounded-full shadow-[0_3px_8px_rgb(var(--edgeever-theme-create-memo-button-rgb,var(--brand-green-rgb))/0.24)] transition-transform duration-150 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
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
              {navigation.map(({ id, ...props }) => <SidebarRailButton key={id} {...props} />)}
              <SidebarRailButton
                active={!isPluginPanelActive && view === "notebook" && selectedNotebookId !== null}
                icon={<NotebookIcon className="h-4 w-4" />}
                label={t("notebookPane.notebooks")}
                onClick={onToggleCollapsed}
              />
              {renderShortcuts(true)}
              <div className="mt-auto flex flex-col items-center gap-1 border-t border-slate-200/80 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
                <SidebarRailButton
                  icon={profileIcon}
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
          {showSidebarTrialLink && sidebarBillingLink && (
            <a
              href={sidebarBillingLink.href}
              target={sidebarBillingLink.openInNewTab ? "_blank" : undefined}
              rel={sidebarBillingLink.openInNewTab ? "noopener noreferrer" : undefined}
              onClick={(event) => handleCloudBillingLinkClick(event, sidebarBillingLink)}
              title={promoTooltip}
              data-cloud-trial-entry="true"
              data-cloud-readonly-entry={cloudReadOnly ? "true" : undefined}
              data-cloud-promo-active={activeCloudPromo ? "true" : undefined}
              className={cn(
                "group w-full rounded-lg border px-2.5 text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70",
                activeCloudPromo
                  ? "flex flex-col gap-1 border-slate-300/95 bg-slate-50/95 py-2 hover:border-slate-400 hover:bg-slate-100/90"
                  : cn(
                    "flex h-8 items-center justify-between gap-2",
                    trialEndingSoon
                      ? "border-slate-300 bg-slate-100/90 hover:border-slate-400 hover:bg-slate-100"
                      : "border-slate-200/90 bg-card/85 hover:border-slate-300 hover:bg-card",
                  ),
              )}
            >
              {activeCloudPromo && promoCampaignLabel && promoDiscountLabel ? (
                <>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="min-w-0 truncate font-medium text-foreground">
                      {promoCampaignLabel}
                    </span>
                    <span
                      data-cloud-promo-badge="true"
                      className="inline-flex shrink-0 items-center rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground"
                    >
                      {promoDiscountLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] leading-4">
                    <span className="min-w-0 truncate text-slate-500">
                      {sidebarBillingStatusLabel}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-slate-900 underline decoration-slate-900/45 underline-offset-[3px] transition-colors group-hover:decoration-slate-900">
                      <span>{t("accountInfo.cloudTrialBuy")}</span>
                      {sidebarBillingLink.openInNewTab ? (
                        <ArrowUpRight className="h-3 w-3 shrink-0 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                      ) : (
                        <ArrowRight className="h-3 w-3 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
                      )}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <span className="min-w-0 truncate text-slate-600">
                    {sidebarBillingStatusLabel}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-slate-900 underline decoration-slate-900/45 underline-offset-[3px] transition-colors group-hover:decoration-slate-900">
                    <span>{t("accountInfo.cloudTrialBuy")}</span>
                    {sidebarBillingLink.openInNewTab ? (
                      <ArrowUpRight className="h-3 w-3 shrink-0 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="h-3 w-3 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
                    )}
                  </span>
                </>
              )}
            </a>
          )}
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
                {profileIcon}
                {deployedUpdateUnseen ? <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-[var(--workspace-sidebar)]" /> : null}
              </span>
              <span className="min-w-0 flex-1 truncate">{t("notebookPane.profile")}</span>
              {cloud && cloudTier && !showSidebarTrialLink ? (
                <span
                  data-cloud-badge="true"
                  data-cloud-tier={cloudTier}
                  title={cloudTier === "cloud" ? cloud.name : `${cloud.name} · ${cloudBadgeLabel}`}
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-none",
                    getCloudTierBadgeClassName(cloudTier),
                  )}
                >
                  {cloudBadgeLabel}
                </span>
              ) : null}
            </button>
            <DesktopUpdateNotice />
            {onToggleCollapsed ? (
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
