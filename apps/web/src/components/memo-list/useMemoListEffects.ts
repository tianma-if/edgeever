import {
  useEffect,
  useRef,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import type { Virtualizer } from "@tanstack/react-virtual";
import type { MemoFilterMode, MemoListDensity, MemoSortMode } from "@/lib/app-helpers";
import { resolveSelectionMoveTargetNotebookId } from "@/lib/app-helpers";

const isDesktopViewport = () => window.matchMedia("(min-width: 1024px)").matches;

export type UseMemoListEffectsOptions = {
  view: string;
  notebookId?: string;
  search: string;
  searchFocusToken: number;
  mobileSearchActive: boolean;
  filterMode: MemoFilterMode;
  filterOptionValues: MemoFilterMode[];
  sortMode: MemoSortMode;
  hideRowPages?: boolean;
  listDensity: MemoListDensity;
  isDesktopList: boolean;
  setIsDesktopList: (isDesktop: boolean) => void;
  showCompactDescription: boolean;
  hasMoreMemos: boolean;
  webVisible?: boolean;
  isLoadingMoreMemos: boolean;
  onLoadMoreMemos: () => void;
  selectionMode: boolean;
  selectedMemoId: string | null;
  selectedIndex: number;
  selectedMemoIds: Set<string>;
  visibleMemoIds: string[];
  lastSelectedMemoId: string | null;
  setLastSelectedMemoId: (id: string | null) => void;
  moveTargetNotebookId: string;
  setMoveTargetNotebookId: (id: string) => void;
  moveNotebookIds: string[];
  canCreateMemo: boolean;
  fileDragActive: boolean;
  setFileDragActive: (active: boolean) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  mobileSearchInputRef: RefObject<HTMLInputElement | null>;
  listRootRef: RefObject<HTMLDivElement | null>;
  listScrollRef: RefObject<HTMLDivElement | null>;
  memoListVirtualizer: Virtualizer<HTMLDivElement, Element>;
  onFilterModeChange: (filterMode: MemoFilterMode) => void;
  onClearSelection: () => void;
  onReplaceSelection: (memoIds: string[]) => void;
  onDeleteMemo: (memoId: string) => void;
  onDeleteSelectedMemos: () => void;
  onSelectAllVisibleMemos: () => void;
  onImportMarkdownFiles: (files: File[]) => void;
  onClearContextMenu: () => void;
  setDesktopActionsOpen: (open: boolean) => void;
  setDesktopFilterOpen: (open: boolean) => void;
  setDesktopSortOpen: (open: boolean) => void;
  setMobileListActionsOpen: (open: boolean) => void;
  setMobileMoveOpen: (open: boolean) => void;
  setMobileMoreOpen: (open: boolean) => void;
};

export function useMemoListEffects({
  view,
  notebookId,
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
  webVisible, isLoadingMoreMemos,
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
  onSelectAllVisibleMemos,
  onImportMarkdownFiles,
  onClearContextMenu,
  setDesktopActionsOpen,
  setDesktopFilterOpen,
  setDesktopSortOpen,
  setMobileListActionsOpen,
  setMobileMoveOpen,
  setMobileMoreOpen,
}: UseMemoListEffectsOptions) {
  const previousSelectionModeRef = useRef(selectionMode);
  const skipSelectedMemoAutoScrollRef = useRef(false);

  useEffect(() => {
    const nextTargetId = resolveSelectionMoveTargetNotebookId(
      moveTargetNotebookId,
      moveNotebookIds,
      notebookId,
    );
    if (nextTargetId !== moveTargetNotebookId) {
      setMoveTargetNotebookId(nextTargetId);
    }
  }, [moveNotebookIds, moveTargetNotebookId, notebookId, setMoveTargetNotebookId]);

  useEffect(() => {
    if (searchFocusToken === 0) return;
    if (mobileSearchActive && !isDesktopViewport()) {
      mobileSearchInputRef.current?.focus();
      return;
    }
    searchInputRef.current?.focus();
  }, [mobileSearchActive, mobileSearchInputRef, searchFocusToken, searchInputRef]);

  useEffect(() => {
    if (!filterOptionValues.includes(filterMode)) {
      onFilterModeChange("all");
    }
  }, [filterMode, filterOptionValues, onFilterModeChange]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktopList(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [setIsDesktopList]);

  useEffect(() => {
    memoListVirtualizer.measure();
  }, [isDesktopList, listDensity, showCompactDescription, memoListVirtualizer]);

  useEffect(() => {
    if (webVisible === false || !hasMoreMemos || isLoadingMoreMemos) return;
    const scrollContainer = listScrollRef.current;
    if (!scrollContainer) return;
    const handleScroll = () => {
      const remaining =
        scrollContainer.scrollHeight -
        scrollContainer.scrollTop -
        scrollContainer.clientHeight;
      if (remaining < 480) onLoadMoreMemos();
    };
    handleScroll();
    scrollContainer.addEventListener("scroll", handleScroll, { passive: true });
    return () => scrollContainer.removeEventListener("scroll", handleScroll);
  }, [webVisible, hasMoreMemos, isLoadingMoreMemos, listScrollRef, onLoadMoreMemos]);

  useEffect(() => {
    const scrollContainer = listScrollRef.current;
    if (!scrollContainer) return;
    if (webVisible !== undefined) return;
    skipSelectedMemoAutoScrollRef.current = true;
    scrollContainer.scrollTo({ top: 0, behavior: "auto" });
    const resetSkipTimer = window.setTimeout(() => {
      skipSelectedMemoAutoScrollRef.current = false;
    }, 0);
    return () => window.clearTimeout(resetSkipTimer);
  }, [webVisible, filterMode, hideRowPages, listScrollRef, notebookId, search, sortMode, view]);

  useEffect(() => {
    if (!selectionMode || selectedMemoIds.size === 0) return;
    const visibleMemoIdSet = new Set(visibleMemoIds);
    const nextSelectedMemoIds = Array.from(selectedMemoIds).filter((memoId) =>
      visibleMemoIdSet.has(memoId),
    );
    if (nextSelectedMemoIds.length === selectedMemoIds.size) return;
    if (nextSelectedMemoIds.length === 0) {
      onClearSelection();
      return;
    }
    onReplaceSelection(nextSelectedMemoIds);
  }, [onClearSelection, onReplaceSelection, selectedMemoIds, selectionMode, visibleMemoIds]);

  useEffect(() => {
    if (webVisible !== undefined || !selectedMemoId || selectedIndex < 0 || !isDesktopViewport()) return;
    if (skipSelectedMemoAutoScrollRef.current) {
      skipSelectedMemoAutoScrollRef.current = false;
      return;
    }
    if (!listScrollRef.current) return;
    memoListVirtualizer.scrollToIndex(selectedIndex, { align: "auto" });
  }, [webVisible, listScrollRef, memoListVirtualizer, selectedMemoId, selectedIndex]);

  useEffect(() => {
    const wasSelectionMode = previousSelectionModeRef.current;
    previousSelectionModeRef.current = selectionMode;
    if (webVisible !== undefined || !wasSelectionMode || selectionMode || !isDesktopViewport()) return;

    const activeElement = document.activeElement;
    const listRoot = listRootRef.current;
    const shouldRestoreFocus =
      !activeElement ||
      activeElement === document.body ||
      (activeElement instanceof HTMLElement && Boolean(listRoot?.contains(activeElement)));
    if (!shouldRestoreFocus) return;

    const memoIdToFocus = lastSelectedMemoId ?? selectedMemoId ?? visibleMemoIds[0];
    if (!memoIdToFocus) return;

    const focusIndex = visibleMemoIds.indexOf(memoIdToFocus);
    if (focusIndex >= 0) {
      memoListVirtualizer.scrollToIndex(focusIndex, { align: "auto" });
    }
    window.setTimeout(() => {
      const scrollContainer = listScrollRef.current;
      if (!scrollContainer) return;
      const escapedMemoId = CSS.escape(memoIdToFocus);
      const memoButton = scrollContainer.querySelector<HTMLButtonElement>(
        `[data-memo-id="${escapedMemoId}"] button`,
      );
      memoButton?.focus({ preventScroll: true });
    }, 0);
  }, [
    lastSelectedMemoId,
    listRootRef,
    listScrollRef,
    memoListVirtualizer,
    selectedMemoId,
    selectionMode,
    visibleMemoIds,
  ]);

  useEffect(() => {
    if (!selectionMode) {
      setMobileMoveOpen(false);
      setMobileMoreOpen(false);
      return;
    }
    setDesktopActionsOpen(false);
    setDesktopFilterOpen(false);
    setDesktopSortOpen(false);
    onClearContextMenu();
    setMobileListActionsOpen(false);
    setMobileMoveOpen(false);
    setMobileMoreOpen(false);
  }, [
    onClearContextMenu,
    selectionMode,
    setDesktopActionsOpen,
    setDesktopFilterOpen,
    setDesktopSortOpen,
    setMobileListActionsOpen,
    setMobileMoreOpen,
    setMobileMoveOpen,
  ]);

  const hasFileDrag = (event: ReactDragEvent<HTMLDivElement>) =>
    Array.from(event.dataTransfer.types).includes("Files");

  const handleFileDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!canCreateMemo || view === "trash" || !hasFileDrag(event)) return;
    event.preventDefault();
    setFileDragActive(true);
  };

  const handleFileDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!canCreateMemo || view === "trash" || !hasFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!fileDragActive) setFileDragActive(true);
  };

  const handleFileDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }
    setFileDragActive(false);
  };

  const handleFileDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!canCreateMemo || view === "trash" || !hasFileDrag(event)) return;
    event.preventDefault();
    setFileDragActive(false);
    onImportMarkdownFiles(Array.from(event.dataTransfer.files));
  };

  const handleListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!isDesktopViewport() && !(webVisible && event.key === "Escape")) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest("input, textarea, select, [contenteditable='true']") && !(webVisible && target.matches("input[type=checkbox]"))) return;

    if (event.key === "Escape" && selectionMode) {
      event.preventDefault();
      event.stopPropagation();
      onClearContextMenu();
      onClearSelection();
      setLastSelectedMemoId(null);
      return;
    }

    if (
      !event.altKey &&
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === "a"
    ) {
      if (visibleMemoIds.length === 0) return;
      event.preventDefault();
      onClearContextMenu();
      onSelectAllVisibleMemos();
      return;
    }

    const isDeleteSelectedShortcut =
      !event.altKey &&
      (event.key === "Delete" ||
        ((event.ctrlKey || event.metaKey) && event.key === "Backspace"));

    if (isDeleteSelectedShortcut) {
      if (selectionMode && selectedMemoIds.size > 0) {
        event.preventDefault();
        onClearContextMenu();
        onDeleteSelectedMemos();
        return;
      }
      if (!selectedMemoId || !visibleMemoIds.includes(selectedMemoId)) return;
      event.preventDefault();
      onClearContextMenu();
      onDeleteMemo(selectedMemoId);
    }
  };

  return {
    handleFileDragEnter,
    handleFileDragOver,
    handleFileDragLeave,
    handleFileDrop,
    handleListKeyDown,
  };
}
