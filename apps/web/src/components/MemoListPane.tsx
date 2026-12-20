import type { WebNotesOptions } from "./WebCategories";
import { getNotebookPath } from "@/hooks/useWebWorkspaceLayout";
import { cn } from "@/lib/utils";
import { WebNotesHeader, WebNotesTable, useWebListScroll, useWebGridFields } from "./memo-list/WebNotesList";
import {
  lazy,
  Suspense,
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
  type MouseEvent,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTranslation } from "react-i18next";
import { FilePlus2, FileUp, RotateCcw } from "lucide-react";
import type {
  MemoSummary, NoteCreateKind, TableField,
  Notebook,
  SharedWithMeMemoSummary,
  SharedWithMeNotebook,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { copyTextToClipboard } from "@/lib/clipboard";
import { isLocalMemoId } from "@/lib/local-mirror";
import {
  estimateMemoListItemSize,
  MEMO_LIST_MOBILE_ITEM_GAP_PX,
  MEMO_LIST_VIRTUAL_OVERSCAN,
} from "@/lib/memo-list-virtual";
import { preopenNotePrintWindow } from "@/lib/note-print-window";
import { publishImageErrorMessage } from "@/lib/publish-image-host";
import {
  getMemoFilterOptions,
  getMemoSortOptions,
  getNotebookMoveOptions,
  readCompactMemoDescriptionPreference,
  readMemoListDensityPreference,
  writeCompactMemoDescriptionPreference,
  writeMemoListDensityPreference,
  type MemoContextMenuState,
  type MemoDocumentAction,
  type MemoFilterMode,
  type MemoListDensity,
  type MemoSortMode,
  type MemoWeChatCopyResult,
} from "@/lib/app-helpers";
import { ClipboardCopyNotice } from "./ClipboardCopyNotice";
import { MemoCard } from "./MemoCard";
import { MemoListContextMenu } from "./memo-list/MemoListContextMenu";
import { MemoListHeader } from "./memo-list/MemoListHeader";
import {
  getSelectionCountLabel,
  MemoSelectionActionBar,
  MobileSelectionActionBar,
} from "./memo-list/MemoSelectionActionBar";
import { useMemoListEffects } from "./memo-list/useMemoListEffects";

export { MemoSelectionActionBar };

const WeChatCopyProgress = lazy(() =>
  import("./WeChatCopyProgress").then((module) => ({
    default: module.WeChatCopyProgress,
  })),
);

const isDesktopViewport = () => window.matchMedia("(min-width: 1024px)").matches;

const MobileListActionsSheet = lazy(() =>
  import("./MemoListMobileSheets").then((module) => ({
    default: module.MobileListActionsSheet,
  })),
);
const MobileMoveSheet = lazy(() =>
  import("./MemoListMobileSheets").then((module) => ({
    default: module.MobileMoveSheet,
  })),
);
const MobileSelectionMoreSheet = lazy(() =>
  import("./MemoListMobileSheets").then((module) => ({
    default: module.MobileSelectionMoreSheet,
  })),
);

export const MemoListPane = (props: {
  webNotes?: WebNotesOptions;
  isLoading: boolean;
  isRefreshing: boolean;
  isError: boolean;
  multiSelectKeyDown: boolean;
  sharedNotebooks?: SharedWithMeNotebook[];
  selectedSharedNotebookId?: string | null;
  onSelectSharedNotebook?: (notebookId: string | null) => void;
  isOnline?: boolean;
  notebooks: Notebook[];
  notebook: Notebook | null;
  selectedTag: string | null;
  memos: MemoSummary[];
  totalMemoCount: number;
  hasMoreMemos: boolean;
  isLoadingMoreMemos: boolean;
  selectedMemoId: string | null;
  selectedMemoIds: Set<string>;
  selectionMode: boolean;
  isCreating: boolean;
  canCreateMemo: boolean;
  isPinning: boolean;
  isMoving: boolean;
  isMerging: boolean;
  isExporting: boolean;
  isDeleting: boolean;
  view: string;
  search: string;
  searchFocusToken: number;
  mobileSearchActive: boolean;
  filterMode: MemoFilterMode;
  sortMode: MemoSortMode;
  onFilterModeChange: (filterMode: MemoFilterMode) => void;
  hideRowPages?: boolean;
  onHideRowPagesChange?: (hidden: boolean) => void;
  onSortModeChange: (sortMode: MemoSortMode) => void;
  onLoadMoreMemos: () => void;
  onOpenMemo: (memoId: string) => void;
  onPrefetchMemo?: (memoId: string) => void;
  onDeleteMemo: (memoId: string) => void;
  onRestoreMemo: (memoId: string) => void;
  onTogglePinMemo: (memo: MemoSummary) => void;
  onDuplicateMemo: (memo: MemoSummary) => void;
  onMoveMemo: (memoId: string, notebookId: string) => void;
  onRequestDocumentAction: (memoId: string, action: MemoDocumentAction, printWindow?: Window | null) => void;
  onCopyMemoToWeChat: (memoId: string) => Promise<MemoWeChatCopyResult>;
  onMoveSelectedMemos: (notebookId: string) => void;
  onPinSelectedMemos: (pinned: boolean) => void;
  onExportSelectedMemos: () => void;
  onDeleteSelectedMemos: () => void;
  onEmptyTrash: () => void;
  onMerge: () => void;
  onEnterSelectionMode: () => void;
  onClearSelection: () => void;
  onToggleMemo: (memoId: string, rangeIds?: string[]) => void;
  onReplaceSelection: (memoIds: string[]) => void;
  onSearch: (query: string) => void;
  onCancelMobileSearch: () => void;
  onOpenNotebookPicker: () => void;
  onOpenTags: () => void;
  onOpenAssets: () => void;
  onOpenTrash: () => void;
  onBackFromTrash: () => void;
  onClearTag: () => void;
  onSyncMemos: () => void;
  onCreateMemo: (kind?: NoteCreateKind) => void;
  onImportMarkdownFiles: (files: File[]) => void;
  isSyncingMemos: boolean;
  canSyncMemos: boolean;
  mobileListActionsOpen: boolean;
  setMobileListActionsOpen: (open: boolean) => void;
  mobileMoveOpen: boolean;
  setMobileMoveOpen: (open: boolean) => void;
  mobileMoreOpen: boolean;
  setMobileMoreOpen: (open: boolean) => void;
  desktopFilterOpen: boolean;
  setDesktopFilterOpen: (open: boolean) => void;
  desktopSortOpen: boolean;
  setDesktopSortOpen: (open: boolean) => void;
  desktopActionsOpen: boolean;
  setDesktopActionsOpen: (open: boolean) => void;
  onRetry: () => void;
}) => {
  const {
    webNotes,
    notebooks,
    notebook,
    selectedTag,
    memos,
    totalMemoCount,
    hasMoreMemos,
    isLoadingMoreMemos,
    selectedMemoId,
    selectedMemoIds,
    selectionMode,
    isCreating,
    canCreateMemo,
    isPinning,
    isMoving,
    isMerging,
    isExporting,
    isDeleting,
    view,
    search,
    searchFocusToken,
    mobileSearchActive,
    filterMode,
    sortMode,
    onFilterModeChange,
    hideRowPages,
    onHideRowPagesChange,
    onSortModeChange,
    onLoadMoreMemos,
    onOpenMemo,
    onPrefetchMemo,
    onDeleteMemo,
    onRestoreMemo,
    onTogglePinMemo,
    onMoveMemo,
    onRequestDocumentAction,
    onCopyMemoToWeChat,
    onMoveSelectedMemos,
    onPinSelectedMemos,
    onExportSelectedMemos,
    onDeleteSelectedMemos,
    onEmptyTrash,
    onMerge,
    onDuplicateMemo,
    onEnterSelectionMode,
    onClearSelection,
    onToggleMemo,
    onReplaceSelection,
    onSearch,
    onCancelMobileSearch,
    onOpenNotebookPicker,
    onOpenTags,
    onOpenAssets,
    onOpenTrash,
    onBackFromTrash,
    onClearTag,
    onSyncMemos,
    onCreateMemo,
    onImportMarkdownFiles,
    isSyncingMemos,
    canSyncMemos,
    mobileListActionsOpen,
    setMobileListActionsOpen,
    mobileMoveOpen,
    setMobileMoveOpen,
    mobileMoreOpen,
    setMobileMoreOpen,
    setDesktopFilterOpen,
    setDesktopSortOpen,
    setDesktopActionsOpen,
    isLoading,
    isRefreshing,
    isError,
    onRetry,
    multiSelectKeyDown,
    sharedNotebooks = [],
    selectedSharedNotebookId = null,
    onSelectSharedNotebook,
    isOnline = true,
  } = props;
  const { t } = useTranslation();
  const [memoContextMenu, setMemoContextMenu] = useState<MemoContextMenuState | null>(null);
  const [listDensity, setListDensity] = useState<MemoListDensity>(() => readMemoListDensityPreference());
  const [showCompactDescription, setShowCompactDescription] = useState(readCompactMemoDescriptionPreference);
  const [lastSelectedMemoId, setLastSelectedMemoId] = useState<string | null>(null);
  const [moveTargetNotebookId, setMoveTargetNotebookId] = useState("");
  const [memoIdCopyNotice, setMemoIdCopyNotice] = useState<{ status: "copied" | "error"; id: string } | null>(null);
  const [wechatCopyNotice, setWechatCopyNotice] = useState<"copied" | "error" | null>(null);
  const [wechatCopyError, setWechatCopyError] = useState<string | null>(null);
  const [wechatCopyPending, setWechatCopyPending] = useState(false);
  const wechatCopyPendingRef = useRef(false);
  const wechatCopyNoticeTimerRef = useRef<number | null>(null);
  const [fileDragActive, setFileDragActive] = useState(false);

  const homeGrid = webNotes && !notebook ? webNotes : undefined;
  const { homeFields, homeIcons } = useWebGridFields();
  const visitTimes = useMemo(() => new Map(homeGrid?.visits.map(visit => [visit.id, visit.at])), [homeGrid?.visits]);
  const filterOptions = useMemo(() => getMemoFilterOptions(t), [t]);
  const filterOptionValues = useMemo(() => filterOptions.map((option) => option.value), [filterOptions]);
  const memoSortOptions = useMemo(() => getMemoSortOptions(t), [t]);
  const mobileFilterOptions = useMemo(
    () =>
      filterOptions.filter(
        (option): option is { value: Exclude<MemoFilterMode, "all">; label: string } =>
          option.value !== "all",
      ),
    [filterOptions],
  );
  const visibleMemoIds = useMemo(() => memos.map((memo) => memo.id), [memos]);
  const selectedIndex = selectedMemoId ? visibleMemoIds.indexOf(selectedMemoId) : -1;
  const moveNotebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const moveNotebookIds = useMemo(() => moveNotebookOptions.map((option) => option.id), [moveNotebookOptions]);
  const selectedMemosInList = useMemo(() => memos.filter((memo) => selectedMemoIds.has(memo.id)), [memos, selectedMemoIds]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const listRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => {
    if (wechatCopyNoticeTimerRef.current !== null) {
      window.clearTimeout(wechatCopyNoticeTimerRef.current);
    }
  }, []);

  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [listScrollElement, setListScrollElement] = useState<HTMLDivElement | null>(null);
  const [isDesktopList, setIsDesktopList] = useState(isDesktopViewport);
  const setListScrollNode = useCallback((node: HTMLDivElement | null) => {
    listScrollRef.current = node;
    setListScrollElement(node);
  }, []);
  const memoListVirtualizer = useVirtualizer({
    count: memos.length,
    // A Web list can restore its scroll position during layout.
    useFlushSync: !webNotes,
    // A hidden list has zero-height DOM rows. Preserve their sizes until the editor closes.
    useCachedMeasurements: webNotes?.visible === false,
    getScrollElement: () => listScrollElement,
    estimateSize: () => webNotes ? 45 : estimateMemoListItemSize(listDensity, isDesktopList, showCompactDescription),
    overscan: MEMO_LIST_VIRTUAL_OVERSCAN,
    gap: webNotes || isDesktopList ? 0 : MEMO_LIST_MOBILE_ITEM_GAP_PX,
    getItemKey: (index) => memos[index]?.id ?? index,
  });

  const canEnterSelectionMode = view !== "shared" && visibleMemoIds.length > 0;
  const selectedVisibleMemoCount = visibleMemoIds.filter((memoId) => selectedMemoIds.has(memoId)).length;
  const allVisibleMemosSelected = visibleMemoIds.length > 0 && selectedVisibleMemoCount === visibleMemoIds.length;
  const canToggleVisibleMemoSelection = visibleMemoIds.length > 0;
  const visibleSelectionToggleLabel = allVisibleMemosSelected
    ? t("memoList.selectedListNone")
    : t("memoList.selectedListAll");

  const activeSharedNotebook = view === "shared" && selectedSharedNotebookId
    ? sharedNotebooks.find((item) => item.id === selectedSharedNotebookId) ?? null
    : null;
  const listTitle = view === "shared"
    ? activeSharedNotebook?.name ?? t("notebookPane.sharedWithMe")
    : view === "trash"
      ? t("memoList.trash")
      : selectedTag
        ? `#${selectedTag}`
        : notebook?.name ?? t("memoList.allMemos");
  const listContextLabel = view === "shared"
    ? activeSharedNotebook
      ? t("sharing.sharedWithMeOwner", { owner: activeSharedNotebook.owner.displayName || activeSharedNotebook.owner.username })
      : t("sharing.internalReadOnlyBadge")
    : view === "trash"
      ? t("memoList.deletedMemos")
      : selectedTag
        ? t("memoList.tagFilter")
        : notebook
          ? t("memoList.currentNotebook")
          : t("memoList.allNotebooks");
  const visibleCount = `${memos.length}${memos.length !== totalMemoCount ? ` / ${totalMemoCount}` : ""}`;
  const listCountLabel = view === "trash"
    ? t("memoList.deletedCount", { count: visibleCount })
    : t("memoList.memoCount", { count: visibleCount });
  const selectionCountLabel = getSelectionCountLabel(selectedMemoIds.size, t);

  const selectionMoveTitle =
    selectedMemoIds.size === 0
      ? t("workspace.selection.chooseMemo")
      : view === "trash"
        ? t("workspace.selection.trashCannotMove")
        : notebooks.length === 0
          ? t("workspace.selection.noMovableNotebook")
          : isMoving
            ? t("workspace.selection.moving")
            : t("workspace.selection.move");
  const selectionDeleteTitle =
    selectedMemoIds.size === 0
      ? t("workspace.selection.chooseMemo")
      : isDeleting
        ? t("workspace.selection.deleting")
        : view === "trash"
          ? t("workspace.selection.permanentDelete")
          : t("workspace.selection.delete");
  const selectionMergeTitle =
    selectedMemoIds.size < 2
      ? t("workspace.selection.needTwoMemos")
      : view === "trash"
        ? t("workspace.selection.trashCannotMerge")
        : isMerging
          ? t("workspace.selection.merging")
          : t("workspace.selection.merge");
  const selectionExportTitle =
    selectedMemoIds.size === 0
      ? t("workspace.selection.chooseMemo")
      : view === "trash"
        ? t("workspace.selection.trashCannotExport")
        : isExporting
          ? t("workspace.selection.exporting")
          : t("workspace.selection.exportHint");
  const allSelectedMemosPinned = selectedMemosInList.length > 0 && selectedMemosInList.every((memo) => memo.isPinned);
  const selectedPinTarget = !allSelectedMemosPinned;
  const selectionPinLabel = allSelectedMemosPinned ? t("workspace.selection.unpin") : t("workspace.selection.pin");
  const selectionPinTitle =
    selectedMemoIds.size === 0
      ? t("workspace.selection.chooseMemo")
      : view === "trash"
        ? t("workspace.selection.trashCannotPin")
        : isPinning
          ? t("workspace.selection.updatingPin")
          : selectionPinLabel;
  const selectionToggleTitle = canToggleVisibleMemoSelection
    ? visibleSelectionToggleLabel
    : t("memoList.noSelectableInList");
  const searchActive = Boolean(search.trim());
  const hasListConstraint = searchActive || filterMode !== "all" || Boolean(selectedTag);
  const activeFilterLabel = filterOptions.find((option) => option.value === filterMode)?.label ?? t("options.memoFilter.all");
  const activeSortLabel = memoSortOptions.find((option) => option.value === sortMode)?.label ?? t("options.memoSort.updatedDesc");
  const activeListDensityLabel = listDensity === "compact" ? t("memoList.compactList") : t("memoList.previewList");
  const syncMemosTitle = !canSyncMemos
    ? t("memoList.manualSyncOffline")
    : isSyncingMemos
      ? t("memoList.manualSyncing")
      : t("memoList.manualSync");

  const clearContextMenu = useCallback(() => setMemoContextMenu(null), []);

  const requestContextDocumentAction = (action: MemoDocumentAction) => {
    if (!memoContextMenu) return;
    const { memo } = memoContextMenu;
    const printWindow = action === "export-pdf" ? preopenNotePrintWindow() : undefined;
    setMemoContextMenu(null);
    onRequestDocumentAction(memo.id, action, printWindow);
  };

  const handleCopyContextMemoId = async () => {
    const memo = memoContextMenu?.memo;
    if (!memo || isLocalMemoId(memo.id)) return;
    setMemoContextMenu(null);
    const copied = await copyTextToClipboard(memo.id);
    setMemoIdCopyNotice({ status: copied ? "copied" : "error", id: memo.id });
    window.setTimeout(() => setMemoIdCopyNotice(null), copied ? 2200 : 3000);
  };

  const handleCopyContextMemoToWeChat = async () => {
    const memo = memoContextMenu?.memo;
    if (!memo || memo.diagramKind || memo.structuredTable || memo.infographic || memo.poster || memo.whiteboard || wechatCopyPendingRef.current) {
      return;
    }
    setMemoContextMenu(null);
    wechatCopyPendingRef.current = true;
    if (wechatCopyNoticeTimerRef.current !== null) {
      window.clearTimeout(wechatCopyNoticeTimerRef.current);
    }
    setWechatCopyNotice(null);
    setWechatCopyError(null);
    setWechatCopyPending(true);
    try {
      const result = await onCopyMemoToWeChat(memo.id);
      if (result === "editor") return;
      setWechatCopyNotice(result);
      wechatCopyNoticeTimerRef.current = window.setTimeout(
        () => setWechatCopyNotice(null),
        result === "copied" ? 2200 : 2600,
      );
    } catch (error) {
      setWechatCopyError(publishImageErrorMessage(error));
      setWechatCopyNotice("error");
      wechatCopyNoticeTimerRef.current = window.setTimeout(() => setWechatCopyNotice(null), 8000);
    } finally {
      wechatCopyPendingRef.current = false;
      setWechatCopyPending(false);
    }
  };

  const handleToggleMemo = (memoId: string, event?: MouseEvent<HTMLElement>) => {
    const currentIndex = visibleMemoIds.indexOf(memoId);
    const anchorIndex = lastSelectedMemoId ? visibleMemoIds.indexOf(lastSelectedMemoId) : -1;
    if (event?.shiftKey && currentIndex >= 0 && anchorIndex >= 0) {
      const start = Math.min(currentIndex, anchorIndex);
      const end = Math.max(currentIndex, anchorIndex);
      onToggleMemo(memoId, visibleMemoIds.slice(start, end + 1));
    } else if (webNotes && selectedMemoIds.size === 1 && selectedMemoIds.has(memoId)) {
      onClearSelection();
      setLastSelectedMemoId(null);
      return;
    } else {
      onToggleMemo(memoId);
    }
    setLastSelectedMemoId(memoId);
  };

  const handleSelectAllVisibleMemos = () => {
    if (visibleMemoIds.length === 0) return;
    onReplaceSelection(visibleMemoIds);
    setLastSelectedMemoId(visibleMemoIds.at(-1) ?? visibleMemoIds[0]);
  };

  const {
    handleFileDragEnter,
    handleFileDragOver,
    handleFileDragLeave,
    handleFileDrop,
    handleListKeyDown,
  } = useMemoListEffects({
    webVisible: webNotes?.visible,
    view,
    notebookId: notebook?.id,
    search,
    searchFocusToken,
    mobileSearchActive,
    filterMode,
    filterOptionValues,
    sortMode,
    hideRowPages,
    listDensity,
    isDesktopList,
    setIsDesktopList,
    showCompactDescription,
    hasMoreMemos,
    isLoadingMoreMemos,
    onLoadMoreMemos,
    selectionMode,
    selectedMemoId,
    selectedIndex,
    selectedMemoIds,
    visibleMemoIds,
    lastSelectedMemoId,
    setLastSelectedMemoId,
    moveTargetNotebookId,
    setMoveTargetNotebookId,
    moveNotebookIds,
    canCreateMemo,
    fileDragActive,
    setFileDragActive,
    searchInputRef,
    mobileSearchInputRef,
    listRootRef,
    listScrollRef,
    memoListVirtualizer,
    onFilterModeChange,
    onClearSelection,
    onReplaceSelection,
    onDeleteMemo,
    onDeleteSelectedMemos,
    onSelectAllVisibleMemos: handleSelectAllVisibleMemos,
    onImportMarkdownFiles,
    onClearContextMenu: clearContextMenu,
    setDesktopActionsOpen,
    setDesktopFilterOpen,
    setDesktopSortOpen,
    setMobileListActionsOpen,
    setMobileMoveOpen,
    setMobileMoreOpen,
  });

  const handleClearVisibleMemos = () => {
    const nextSelectedMemoIds = Array.from(selectedMemoIds).filter((memoId) => !visibleMemoIds.includes(memoId));
    onReplaceSelection(nextSelectedMemoIds);
    setLastSelectedMemoId(null);
  };

  const openMemoContextMenuAt = (memo: MemoSummary, clientX: number, clientY: number) => {
    setMemoContextMenu({ memo, x: clientX, y: clientY });
  };

  const handleOpenMemoContextMenu = (memo: MemoSummary, event: MouseEvent<HTMLElement>) => {
    openMemoContextMenuAt(memo, event.clientX, event.clientY);
  };

  const handleOpenSelectionContextMenu = (memo: MemoSummary, event: MouseEvent<HTMLElement>) => {
    if (!isDesktopViewport()) return;
    if (!selectedMemoIds.has(memo.id)) handleToggleMemo(memo.id, event);
    event.preventDefault();
    setMemoContextMenu(null);
  };

  const handleOpenSelectionKeyboardContextMenu = (memo: MemoSummary) => {
    if (!isDesktopViewport()) return;
    if (!selectedMemoIds.has(memo.id)) handleToggleMemo(memo.id);
    setMemoContextMenu(null);
  };

  const handleOpenMemoKeyboardContextMenu = (memo: MemoSummary, target: HTMLElement) => {
    if (!webNotes && !isDesktopViewport()) return;
    const rect = target.getBoundingClientRect();
    openMemoContextMenuAt(
      memo,
      rect.left + Math.min(rect.width, 224),
      rect.top + Math.min(rect.height, 96),
    );
  };

  const focusSearchInput = () => {
    if (mobileSearchActive && !isDesktopViewport()) {
      mobileSearchInputRef.current?.focus();
      return;
    }
    searchInputRef.current?.focus();
  };

  const handleClearSearch = () => {
    onClearSelection();
    onSearch("");
    focusSearchInput();
  };

  const handleSearchChange = (value: string) => {
    if (value !== search) onClearSelection();
    onSearch(value);
  };

  const handleResetListConstraints = () => {
    onClearSelection();
    onFilterModeChange("all");
    onSearch("");
    if (selectedTag) onClearTag();
    focusSearchInput();
  };

  const handleFilterModeChange = (value: MemoFilterMode) => {
    onClearSelection();
    onFilterModeChange(value);
  };

  const handleCompactDescriptionChange = (show: boolean) => {
    setShowCompactDescription(show);
    writeCompactMemoDescriptionPreference(show);
  };

  const handleListDensityChange = (value: MemoListDensity) => {
    setListDensity(value);
    writeMemoListDensityPreference(value);
  };

  const onScroll = useWebListScroll(props, listScrollRef);
  const renderMemo = (memo: MemoSummary, index: number, fields?: TableField[]) => (
    <MemoCard
      grid={fields ? { fields, index, measure: memoListVirtualizer.measureElement, visitedAt: visitTimes.get(memo.id) } : undefined}
      notebookPath={webNotes ? getNotebookPath(notebooks, memo.notebookId).map(item => item.name).join(" / ") : undefined}
      memo={memo}
      selected={memo.id === selectedMemoId}
      checked={selectedMemoIds.has(memo.id)}
      dragMemoIds={selectedMemoIds.has(memo.id) ? Array.from(selectedMemoIds) : [memo.id]}
      isLast={index === memos.length - 1}
      isTrashView={view === "trash"}
      readOnlyShared={view === "shared"}
      sharedOwnerLabel={
        view === "shared" && "owner" in memo
          ? ((memo as SharedWithMeMemoSummary).owner.displayName || (memo as SharedWithMeMemoSummary).owner.username)
          : null
      }
      selectionMode={selectionMode}
      listDensity={listDensity}
      showCompactDescription={showCompactDescription}
      sortMode={view === "trash" ? "updated-desc" : sortMode}
      multiSelectKeyDown={multiSelectKeyDown}
      onOpen={() => onOpenMemo(memo.id)}
      onPrefetch={onPrefetchMemo ? () => onPrefetchMemo(memo.id) : undefined}
      onRestore={() => onRestoreMemo(memo.id)}
      onDelete={() => onDeleteMemo(memo.id)}
      onOpenContextMenu={(event) => handleOpenMemoContextMenu(memo, event)}
      onOpenSelectionContextMenu={(event) => handleOpenSelectionContextMenu(memo, event)}
      onOpenSelectionKeyboardContextMenu={() => handleOpenSelectionKeyboardContextMenu(memo)}
      onOpenKeyboardContextMenu={(target) => handleOpenMemoKeyboardContextMenu(memo, target)}
      onToggle={(event) => handleToggleMemo(memo.id, event)}
    />
  );
  return (
    <div
      ref={listRootRef}
      data-web-notes={webNotes ? notebook?.id ?? "all" : undefined}
      className={cn("relative flex h-full min-h-0 flex-col outline-none", homeGrid ? "bg-card px-4 sm:px-[5.35%] sm:pt-3" : webNotes && "bg-[var(--workspace-editor)] px-4 sm:px-[5%]")}
      tabIndex={0}
      onKeyDown={handleListKeyDown}
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      {fileDragActive && (
        <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-lg border-2 border-dashed border-slate-400 bg-slate-50/95 p-6 text-center shadow-lg backdrop-blur-sm">
          <div>
            <FileUp className="mx-auto h-8 w-8 text-slate-700" />
            <div className="mt-3 text-sm font-semibold text-slate-950">{t("memoList.dropMarkdownTitle")}</div>
            <div className="mt-1 text-xs text-slate-600">{t("memoList.dropMarkdownDescription")}</div>
          </div>
        </div>
      )}

      {webNotes ? (
        <WebNotesHeader list={props} {...{ homeFields, moveNotebookOptions, selectionPinLabel, selectedPinTarget,
          listTitle, selectionCountLabel, searchInputRef, filterOptions, memoSortOptions, activeFilterLabel, activeSortLabel,
          visibleSelectionToggleLabel, canToggleVisibleMemoSelection, allVisibleMemosSelected,
          handleSearchChange, handleFilterModeChange, handleSelectAllVisibleMemos }} />
      ) : (
      <MemoListHeader
        view={view}
        selectedTag={selectedTag}
        listTitle={listTitle}
        listContextLabel={listContextLabel}
        listCountLabel={listCountLabel}
        totalMemoCount={totalMemoCount}
        selectionMode={selectionMode}
        selectionCountLabel={selectionCountLabel}
        canEnterSelectionMode={canEnterSelectionMode}
        canToggleVisibleMemoSelection={canToggleVisibleMemoSelection}
        allVisibleMemosSelected={allVisibleMemosSelected}
        visibleSelectionToggleLabel={visibleSelectionToggleLabel}
        search={search}
        searchActive={searchActive}
        searchFocused={searchFocused}
        mobileSearchActive={mobileSearchActive}
        searchInputRef={searchInputRef}
        mobileSearchInputRef={mobileSearchInputRef}
        filterMode={filterMode}
        sortMode={sortMode}
        listDensity={listDensity}
        showCompactDescription={showCompactDescription}
        hideRowPages={hideRowPages}
        filterOptions={filterOptions}
        mobileFilterOptions={mobileFilterOptions}
        memoSortOptions={memoSortOptions}
        activeFilterLabel={activeFilterLabel}
        activeSortLabel={activeSortLabel}
        activeListDensityLabel={activeListDensityLabel}
        hasListConstraint={hasListConstraint}
        canSyncMemos={canSyncMemos}
        isSyncingMemos={isSyncingMemos}
        syncMemosTitle={syncMemosTitle}
        mobileListActionsOpen={mobileListActionsOpen}
        mobileMoreOpen={mobileMoreOpen}
        sharedNotebooks={sharedNotebooks}
        selectedSharedNotebookId={selectedSharedNotebookId}
        onSelectSharedNotebook={onSelectSharedNotebook}
        onSetSearchFocused={setSearchFocused}
        onSearchChange={handleSearchChange}
        onClearSearch={handleClearSearch}
        onCancelMobileSearch={onCancelMobileSearch}
        onResetListConstraints={handleResetListConstraints}
        onOpenNotebookPicker={onOpenNotebookPicker}
        onBackFromTrash={onBackFromTrash}
        onClearTag={onClearTag}
        onEnterSelectionMode={onEnterSelectionMode}
        onClearSelection={onClearSelection}
        onSelectAllVisibleMemos={handleSelectAllVisibleMemos}
        onClearVisibleMemos={handleClearVisibleMemos}
        onFilterModeChange={handleFilterModeChange}
        onSortModeChange={onSortModeChange}
        onListDensityChange={handleListDensityChange}
        onCompactDescriptionChange={handleCompactDescriptionChange}
        onHideRowPagesChange={onHideRowPagesChange}
        onSyncMemos={onSyncMemos}
        onEmptyTrash={onEmptyTrash}
        onOpenMobileMore={() => setMobileMoreOpen(true)}
        onOpenMobileListActions={() => setMobileListActionsOpen(true)}
      />)}

      <div
        ref={setListScrollNode}
        data-web-list-scroll={webNotes ? "" : undefined}
        onScroll={onScroll}
        className={webNotes ? cn("relative min-h-[min(25%,9rem)] flex-1 overflow-auto", !homeGrid && "pb-16") : "relative min-h-0 flex-1 overflow-y-auto p-3 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:px-2 lg:py-2 lg:pb-3 lg:[scrollbar-gutter:stable_both-edges]"}
      >
        {view === "shared" && !isOnline ? (
          <div className="rounded-md border border-dashed border-amber-300 bg-amber-50 px-4 py-9 text-center text-xs leading-5 text-amber-900">
            {t("sharing.sharedWithMeOffline")}
          </div>
        ) : isLoading || (isRefreshing && memos.length === 0) ? (
          <div className="px-2 py-4 text-sm text-slate-500">{t("memoList.fetchingLatest")}</div>
        ) : isError && memos.length === 0 ? (
          <div className="rounded-md border border-dashed border-amber-300 bg-amber-50 px-4 py-9 text-center">
            <div className="text-sm font-semibold text-amber-950">{t("memoList.fetchEmptyTitle")}</div>
            <div className="mx-auto mt-2 max-w-[280px] text-xs leading-5 text-amber-800">
              {t("memoList.fetchEmptyDescription")}
            </div>
            <Button className="mt-4 justify-center" size="sm" variant="soft" onClick={onRetry}>
              <RotateCcw className="h-4 w-4" />
              {t("memoList.retry")}
            </Button>
          </div>
        ) : homeGrid ? (
          <WebNotesTable {...{ homeGrid, homeIcons, homeFields, totalMemoCount, memos, hasListConstraint, memoListVirtualizer, renderMemo }}
            selection={<input type="checkbox" className="ml-1 block h-4 w-4" aria-label={visibleSelectionToggleLabel}
              disabled={!canToggleVisibleMemoSelection} checked={allVisibleMemosSelected} onChange={allVisibleMemosSelected ? onClearSelection : handleSelectAllVisibleMemos} />} />
        ) : memos.length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-300 bg-card px-4 py-9 text-center">
            <div className="text-sm font-semibold text-slate-800">
              {view === "trash"
                ? t("memoList.trashEmptyTitle")
                : view === "shared"
                  ? t("notebookPane.sharedWithMe")
                  : t("memoList.emptyTitle")}
            </div>
            <div className="mx-auto mt-2 max-w-[260px] text-xs leading-5 text-slate-500">
              {view === "trash"
                ? t("memoList.trashEmptyDescription")
                : view === "shared"
                  ? t("sharing.sharedWithMeEmpty")
                  : t("memoList.emptyDescription")}
            </div>
            {canCreateMemo && view !== "trash" && view !== "shared" && (
              <Button className="mt-4 justify-center" size="sm" variant="solid" onClick={() => onCreateMemo()} disabled={isCreating}>
                <FilePlus2 className="h-4 w-4" />
                {t("memoList.newMemo")}
              </Button>
            )}
          </div>
        ) : (
          <div className="lg:overflow-hidden">
            <div className="relative w-full" style={{ height: `${memoListVirtualizer.getTotalSize()}px` }}>
              {memoListVirtualizer.getVirtualItems().map((virtualRow) => {
                const memo = memos[virtualRow.index];
                if (!memo) return null;

                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={(element) => memoListVirtualizer.measureElement(element)}
                    className="absolute left-0 top-0 w-full"
                    style={{ transform: `translateY(${virtualRow.start}px)` }}
                  >
                    {renderMemo(memo, virtualRow.index)}
                  </div>
                );
              })}
            </div>
            {isLoadingMoreMemos && (
              <div className="mt-4 border-t border-slate-100 px-4 py-3 text-center text-xs font-medium text-slate-500 lg:mt-0">
                {t("memoList.loadingMore")}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Keep the virtual trigger in the document viewport so fixed coordinates
          are not offset by the memo pane's backdrop-filter containing block. */}
      <MemoListContextMenu
        onRemoveRecent={webNotes?.visited ? id => webNotes.removeVisits([id]) : undefined}
        memoContextMenu={memoContextMenu}
        view={view}
        isPinning={isPinning}
        canCreateMemo={canCreateMemo}
        moveNotebookOptions={moveNotebookOptions}
        onClose={() => setMemoContextMenu(null)}
        onOpenMemo={onOpenMemo}
        onToggleMemo={(memoId) => handleToggleMemo(memoId)}
        onTogglePinMemo={onTogglePinMemo}
        onCopyMemoId={() => void handleCopyContextMemoId()}
        onRestoreMemo={onRestoreMemo}
        onDeleteMemo={onDeleteMemo}
        onMoveMemo={onMoveMemo}
        onDuplicateMemo={onDuplicateMemo}
        onRequestDocumentAction={requestContextDocumentAction}
        onCopyToWeChat={() => void handleCopyContextMemoToWeChat()}
      />

      {memoIdCopyNotice && (
        <ClipboardCopyNotice status={memoIdCopyNotice.status}>
          {t(memoIdCopyNotice.status === "copied" ? "editor.noteIdCopied" : "editor.noteIdCopyFailed", { id: memoIdCopyNotice.id })}
        </ClipboardCopyNotice>
      )}

      {wechatCopyPending && (
        <Suspense fallback={null}>
          <WeChatCopyProgress />
        </Suspense>
      )}

      {wechatCopyNotice && (
        <ClipboardCopyNotice status={wechatCopyNotice}>
          {wechatCopyNotice === "error" && wechatCopyError ? wechatCopyError : t(wechatCopyNotice === "copied" ? "editor.copiedToWeChatNotice" : "editor.copyToWeChatFailed")}
        </ClipboardCopyNotice>
      )}

      {!webNotes && selectionMode && (
        <MobileSelectionActionBar
          canDelete={selectedMemoIds.size > 0 && !isDeleting}
          canMove={selectedMemoIds.size > 0 && view !== "trash" && notebooks.length > 0 && !isMoving}
          deleteTitle={selectionDeleteTitle}
          isTrashView={view === "trash"}
          moveTitle={selectionMoveTitle}
          onDelete={onDeleteSelectedMemos}
          onOpenMore={() => setMobileMoreOpen(true)}
          onOpenMove={() => setMobileMoveOpen(true)}
        />
      )}

      {mobileListActionsOpen && (
        <Suspense fallback={null}>
          <MobileListActionsSheet
            canSelectMemos={canEnterSelectionMode}
            isSelectionMode={selectionMode}
            listDescription={listCountLabel}
            showCompactDescription={showCompactDescription}
            onCompactDescriptionChange={handleCompactDescriptionChange}
            listDensity={listDensity}
            listTitle={listTitle}
            sortMode={sortMode}
            view={view}
            onClose={() => setMobileListActionsOpen(false)}
            onEmptyTrash={() => {
              setMobileListActionsOpen(false);
              onEmptyTrash();
            }}
            onEnterSelectionMode={() => {
              setMobileListActionsOpen(false);
              onEnterSelectionMode();
            }}
            onOpenAssets={() => {
              setMobileListActionsOpen(false);
              onOpenAssets();
            }}
            onOpenTags={() => {
              setMobileListActionsOpen(false);
              onOpenTags();
            }}
            onOpenTrash={() => {
              setMobileListActionsOpen(false);
              onOpenTrash();
            }}
            onListDensityChange={(value) => {
              handleListDensityChange(value);
            }}
            onSortModeChange={(value) => {
              onSortModeChange(value);
            }}
          />
        </Suspense>
      )}

      {mobileMoveOpen && (
        <Suspense fallback={null}>
          <MobileMoveSheet
            isMoving={isMoving}
            notebooks={notebooks}
            selectedCount={selectedMemoIds.size}
            selectedNotebookId={moveTargetNotebookId}
            onClose={() => setMobileMoveOpen(false)}
            onMove={(notebookId) => {
              setMoveTargetNotebookId(notebookId);
              onMoveSelectedMemos(notebookId);
              setMobileMoveOpen(false);
            }}
          />
        </Suspense>
      )}

      {mobileMoreOpen && (
        <Suspense fallback={null}>
          <MobileSelectionMoreSheet
            canExport={selectedMemoIds.size > 0 && view !== "trash" && !isExporting}
            canMerge={selectedMemoIds.size >= 2 && view !== "trash" && !isMerging}
            canPin={selectedMemoIds.size > 0 && view !== "trash" && !isPinning}
            canToggleVisibleSelection={canToggleVisibleMemoSelection}
            exportTitle={selectionExportTitle}
            mergeTitle={selectionMergeTitle}
            pinLabel={selectionPinLabel}
            pinTitle={selectionPinTitle}
            selectedCount={selectedMemoIds.size}
            selectionToggleLabel={visibleSelectionToggleLabel}
            selectionToggleTitle={selectionToggleTitle}
            onToggleVisibleSelection={() => {
              setMobileMoreOpen(false);
              if (allVisibleMemosSelected) {
                handleClearVisibleMemos();
                return;
              }
              handleSelectAllVisibleMemos();
            }}
            onClearSelection={() => {
              setMobileMoreOpen(false);
              onClearSelection();
            }}
            onClose={() => setMobileMoreOpen(false)}
            onMerge={() => {
              setMobileMoreOpen(false);
              onMerge();
            }}
            onExport={() => {
              setMobileMoreOpen(false);
              onExportSelectedMemos();
            }}
            onPin={() => {
              setMobileMoreOpen(false);
              onPinSelectedMemos(selectedPinTarget);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
