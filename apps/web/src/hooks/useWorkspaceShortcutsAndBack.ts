import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Notebook } from "@edgeever/shared";
import {
  canToggleNotebookSidebar,
  getSearchShortcutScope,
  getShortcutActionForEvent,
  isCanvasTarget,
  isTextEntryTarget,
  type AppNoticeDialogState,
  type MemoDeleteConfirmation,
  type MemoView,
  type NotebookNameDialogState,
  type Pane,
  type ShortcutSettings,
} from "@/lib/app-helpers";
import { useBrowserBackLayer } from "@/lib/app-hooks";
import { createFocusFullscreen } from "@/lib/focus-fullscreen";
import { isDesktopViewport, runWorkspaceViewTransition } from "@/lib/workspace-shell";
import type { WorkspaceRightView } from "./useWorkspaceRouteSync";

type UseWorkspaceShortcutsAndBackParams = {
  isDesktop: boolean;
  desktopFocusModeActive: boolean;
  setDesktopFocusMode: (enabled: boolean) => void;
  notebookSidebarCollapsed: boolean;
  setNotebookSidebarCollapsed: (collapsed: boolean) => void;
  shortcutSettings: ShortcutSettings;
  visibleActivePane: Pane;
  rightView: WorkspaceRightView;
  memoView: MemoView;
  selectedMemoId: string | null;
  previousMemoId: string | null;
  nextMemoId: string | null;
  canCreateMemo: boolean;
  workspaceBackTargetActive: boolean;
  memoSelectionModeActive: boolean;
  appNoticeDialog: AppNoticeDialogState | null;
  pendingCatalogTrustPluginIds: string[];
  notebookDeleteConfirmation: Notebook | null;
  notebookNameDialog: NotebookNameDialogState | null;
  memoDeleteConfirmation: MemoDeleteConfirmation | null;
  emptyTrashConfirmationOpen: boolean;
  mobileNotebookPickerOpen: boolean;
  mobileListActionsOpen: boolean;
  mobileMoveOpen: boolean;
  mobileMoreOpen: boolean;
  mobileSearchActive: boolean;
  templatesOpen: boolean;
  quickSwitcherOpen: boolean;
  isDeletingNotebook: boolean;
  isSavingNotebookName: boolean;
  isDeletingMemo: boolean;
  isEmptyingTrash: boolean;
  isCreatingNotebook: boolean;
  isCreatingMemo: boolean;
  setAppNoticeDialog: Dispatch<SetStateAction<AppNoticeDialogState | null>>;
  setPendingCatalogTrustPluginIds: Dispatch<SetStateAction<string[]>>;
  setNotebookDeleteConfirmation: Dispatch<SetStateAction<Notebook | null>>;
  setNotebookNameDialog: Dispatch<SetStateAction<NotebookNameDialogState | null>>;
  setMemoDeleteConfirmation: Dispatch<SetStateAction<MemoDeleteConfirmation | null>>;
  setEmptyTrashConfirmationOpen: Dispatch<SetStateAction<boolean>>;
  setMobileNotebookPickerOpen: Dispatch<SetStateAction<boolean>>;
  setMobileListActionsOpen: Dispatch<SetStateAction<boolean>>;
  setMobileMoveOpen: Dispatch<SetStateAction<boolean>>;
  setMobileMoreOpen: Dispatch<SetStateAction<boolean>>;
  setQuickSwitcherOpen: Dispatch<SetStateAction<boolean>>;
  setQuickSwitcherQuery: Dispatch<SetStateAction<string>>;
  setActivePane: Dispatch<SetStateAction<Pane>>;
  setSelectedMemoId: Dispatch<SetStateAction<string | null>>;
  setCreatedMemoEditId: Dispatch<SetStateAction<string | null>>;
  setNoteAiAssistantOpenToken: Dispatch<SetStateAction<number>>;
  setNoteSaveAndSyncToken: Dispatch<SetStateAction<number>>;
  setNoteReadingProtectionToggleToken: Dispatch<SetStateAction<number>>;
  setNoteReaderModeToggleToken: Dispatch<SetStateAction<number>>;
  setNoteEditorModeToggleToken: Dispatch<SetStateAction<number>>;
  setNoteOutlineToggleToken: Dispatch<SetStateAction<number>>;
  setNoteTitleFocusToken: Dispatch<SetStateAction<number>>;
  setNoteBodyFocusToken: Dispatch<SetStateAction<number>>;
  setNoteSearchFocusToken: Dispatch<SetStateAction<number>>;
  setNoteReplaceFocusToken: Dispatch<SetStateAction<number>>;
  clearMemoSelection: () => void;
  clearPendingCreatedMemo: () => void;
  handleCancelMobileSearch: () => void;
  handleCloseTemplates: () => void;
  handleCloseSettings: () => void;
  handleClosePluginMarketplace: () => void;
  handleCloseExecutionCenter: () => void;
  handleCloseAssets: () => void;
  handleMobileSearch: () => void;
  handleGlobalSearch: () => void;
  handleCreateNotebook: (parentId?: string | null) => void;
  handleCreateMemo: () => void;
};

export function useWorkspaceShortcutsAndBack({
  isDesktop,
  desktopFocusModeActive,
  setDesktopFocusMode,
  notebookSidebarCollapsed,
  setNotebookSidebarCollapsed,
  shortcutSettings,
  visibleActivePane,
  rightView,
  memoView,
  selectedMemoId,
  previousMemoId,
  nextMemoId,
  canCreateMemo,
  workspaceBackTargetActive,
  memoSelectionModeActive,
  appNoticeDialog,
  pendingCatalogTrustPluginIds,
  notebookDeleteConfirmation,
  notebookNameDialog,
  memoDeleteConfirmation,
  emptyTrashConfirmationOpen,
  mobileNotebookPickerOpen,
  mobileListActionsOpen,
  mobileMoveOpen,
  mobileMoreOpen,
  mobileSearchActive,
  templatesOpen,
  quickSwitcherOpen,
  isDeletingNotebook,
  isSavingNotebookName,
  isDeletingMemo,
  isEmptyingTrash,
  isCreatingNotebook,
  isCreatingMemo,
  setAppNoticeDialog,
  setPendingCatalogTrustPluginIds,
  setNotebookDeleteConfirmation,
  setNotebookNameDialog,
  setMemoDeleteConfirmation,
  setEmptyTrashConfirmationOpen,
  setMobileNotebookPickerOpen,
  setMobileListActionsOpen,
  setMobileMoveOpen,
  setMobileMoreOpen,
  setQuickSwitcherOpen,
  setQuickSwitcherQuery,
  setActivePane,
  setSelectedMemoId,
  setCreatedMemoEditId,
  setNoteAiAssistantOpenToken,
  setNoteSaveAndSyncToken,
  setNoteReadingProtectionToggleToken,
  setNoteReaderModeToggleToken,
  setNoteEditorModeToggleToken,
  setNoteOutlineToggleToken,
  setNoteTitleFocusToken,
  setNoteBodyFocusToken,
  setNoteSearchFocusToken,
  setNoteReplaceFocusToken,
  clearMemoSelection,
  clearPendingCreatedMemo,
  handleCancelMobileSearch,
  handleCloseTemplates,
  handleCloseSettings,
  handleClosePluginMarketplace,
  handleCloseExecutionCenter,
  handleCloseAssets,
  handleMobileSearch,
  handleGlobalSearch,
  handleCreateNotebook,
  handleCreateMemo,
}: UseWorkspaceShortcutsAndBackParams) {
  const [multiSelectKeyDown, setMultiSelectKeyDown] = useState(false);

  useEffect(() => {
    const syncModifierFromPointer = (event: MouseEvent | PointerEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        setMultiSelectKeyDown((current) => (current ? false : current));
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMultiSelectKeyDown(false);
        return;
      }

      if (isTextEntryTarget(event.target) || isCanvasTarget(event.target)) {
        setMultiSelectKeyDown(false);
        return;
      }

      if (event.ctrlKey || event.metaKey || event.key === "Control" || event.key === "Meta") {
        setMultiSelectKeyDown(true);
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (isTextEntryTarget(event.target) || isCanvasTarget(event.target)) {
        setMultiSelectKeyDown(false);
        return;
      }
      setMultiSelectKeyDown(event.ctrlKey || event.metaKey);
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (isTextEntryTarget(event.target) || isCanvasTarget(event.target)) {
        setMultiSelectKeyDown(false);
      }
    };

    const handleBlur = () => setMultiSelectKeyDown(false);
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        setMultiSelectKeyDown(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("mousedown", syncModifierFromPointer, true);
    window.addEventListener("pointerdown", syncModifierFromPointer, true);
    window.addEventListener("focusin", handleFocusIn, true);
    window.addEventListener("focus", handleBlur);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("mousedown", syncModifierFromPointer, true);
      window.removeEventListener("pointerdown", syncModifierFromPointer, true);
      window.removeEventListener("focusin", handleFocusIn, true);
      window.removeEventListener("focus", handleBlur);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const focusFullscreenRef = useRef<ReturnType<typeof createFocusFullscreen> | null>(null);
  useEffect(() => {
    if (window.edgeeverDesktop?.isAvailable) return;
    const fullscreen = createFocusFullscreen(document, () => {
      runWorkspaceViewTransition(() => setDesktopFocusMode(false));
    });
    focusFullscreenRef.current = fullscreen;
    return () => {
      focusFullscreenRef.current = null;
      fullscreen.dispose();
    };
  }, [setDesktopFocusMode]);

  useEffect(() => {
    if (!desktopFocusModeActive) focusFullscreenRef.current?.setEnabled(false);
  }, [desktopFocusModeActive]);

  const updateDesktopFocusMode = useCallback((enabled: boolean) => {
    focusFullscreenRef.current?.setEnabled(enabled);
    runWorkspaceViewTransition(() => {
      setDesktopFocusMode(enabled);
    });
  }, [setDesktopFocusMode]);

  const toggleDesktopFocusMode = useCallback(() => {
    updateDesktopFocusMode(!desktopFocusModeActive);
  }, [desktopFocusModeActive, updateDesktopFocusMode]);

  const handleWorkspaceBackRequest = useCallback(() => {
    if (appNoticeDialog) {
      setAppNoticeDialog(null);
      return true;
    }

    if (pendingCatalogTrustPluginIds.length > 0) {
      setPendingCatalogTrustPluginIds([]);
      return true;
    }

    if (notebookDeleteConfirmation) {
      if (!isDeletingNotebook) {
        setNotebookDeleteConfirmation(null);
      }
      return true;
    }

    if (notebookNameDialog) {
      if (!isSavingNotebookName) {
        setNotebookNameDialog(null);
      }
      return true;
    }

    if (memoDeleteConfirmation) {
      if (!isDeletingMemo) {
        setMemoDeleteConfirmation(null);
      }
      return true;
    }

    if (emptyTrashConfirmationOpen) {
      if (!isEmptyingTrash) {
        setEmptyTrashConfirmationOpen(false);
      }
      return true;
    }

    if (mobileNotebookPickerOpen) {
      setMobileNotebookPickerOpen(false);
      return true;
    }

    if (mobileListActionsOpen) {
      setMobileListActionsOpen(false);
      return true;
    }

    if (mobileMoveOpen) {
      setMobileMoveOpen(false);
      return true;
    }

    if (mobileMoreOpen) {
      setMobileMoreOpen(false);
      return true;
    }

    if (mobileSearchActive) {
      handleCancelMobileSearch();
      return true;
    }

    if (templatesOpen) {
      handleCloseTemplates();
      return true;
    }

    if (desktopFocusModeActive) {
      updateDesktopFocusMode(false);
      return true;
    }

    if (rightView === "settings") {
      handleCloseSettings();
      return true;
    }

    if (rightView === "plugins") {
      handleClosePluginMarketplace();
      return true;
    }

    if (rightView === "execution-center") {
      handleCloseExecutionCenter();
      return true;
    }

    if (rightView === "tags") {
      handleCloseAssets();
      return true;
    }

    if (rightView === "assets" || rightView === "plugin-panel") {
      handleCloseAssets();
      return true;
    }

    if (memoSelectionModeActive) {
      clearMemoSelection();
      return true;
    }

    if (visibleActivePane === "editor" || visibleActivePane === "notebooks") {
      clearPendingCreatedMemo();
      setActivePane("memos");
      return true;
    }

    return false;
  }, [
    visibleActivePane,
    desktopFocusModeActive,
    appNoticeDialog,
    pendingCatalogTrustPluginIds,
    rightView,
    clearMemoSelection,
    clearPendingCreatedMemo,
    isSavingNotebookName,
    isDeletingMemo,
    isDeletingNotebook,
    emptyTrashConfirmationOpen,
    isEmptyingTrash,
    handleCloseAssets,
    handleCloseSettings,
    handleClosePluginMarketplace,
    handleCloseExecutionCenter,
    handleCloseTemplates,
    handleCancelMobileSearch,
    memoDeleteConfirmation,
    memoSelectionModeActive,
    mobileListActionsOpen,
    mobileNotebookPickerOpen,
    mobileMoveOpen,
    mobileMoreOpen,
    mobileSearchActive,
    notebookDeleteConfirmation,
    notebookNameDialog,
    setActivePane,
    setAppNoticeDialog,
    setEmptyTrashConfirmationOpen,
    setMemoDeleteConfirmation,
    setMobileListActionsOpen,
    setMobileMoreOpen,
    setMobileMoveOpen,
    setMobileNotebookPickerOpen,
    setNotebookDeleteConfirmation,
    setNotebookNameDialog,
    setPendingCatalogTrustPluginIds,
    templatesOpen,
    updateDesktopFocusMode,
  ]);

  useBrowserBackLayer(workspaceBackTargetActive, handleWorkspaceBackRequest);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isBackShortcut =
        event.key === "Escape" ||
        event.key === "BrowserBack" ||
        (!event.ctrlKey && !event.metaKey && event.altKey && event.key === "ArrowLeft");

      if (!isBackShortcut || event.defaultPrevented || isTextEntryTarget(event.target) || document.querySelector("[data-note-reader]")) {
        return;
      }

      if (!handleWorkspaceBackRequest()) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleWorkspaceBackRequest]);

  useEffect(() => {
    const handleWorkspaceShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }

      const action = getShortcutActionForEvent(event, shortcutSettings);
      if (!action) {
        return;
      }

      // The reader owns its keyboard surface, including portalled popovers.
      // Leave native Find available without opening search in the editor behind it.
      if (action !== "toggleReaderMode" && document.querySelector("[data-note-reader]")) {
        if (action !== "focusSearch") event.preventDefault();
        return;
      }

      if (action === "openQuickSwitcher") {
        event.preventDefault();
        if (event.repeat || event.isComposing) {
          return;
        }
        setQuickSwitcherQuery("");
        setQuickSwitcherOpen(true);
        return;
      }

      const targetElement = event.target instanceof Element ? event.target : null;
      const isEditorTextTarget = Boolean(targetElement?.closest(".ProseMirror, .edgeever-markdown-source-editor"));

      const transientLayerOpen = Boolean(
        appNoticeDialog ||
          pendingCatalogTrustPluginIds.length > 0 ||
          rightView !== "editor" ||
          memoDeleteConfirmation ||
          emptyTrashConfirmationOpen ||
          mobileNotebookPickerOpen ||
          notebookDeleteConfirmation ||
          notebookNameDialog ||
          templatesOpen ||
          quickSwitcherOpen,
      );

      if (
        action === "openAiAssistant"
        || action === "saveAndSync"
        || action === "toggleReadingProtection"
        || action === "toggleReaderMode"
        || action === "toggleEditorMode"
        || action === "toggleOutline"
        || action === "focusTitle"
        || action === "focusBody"
        || action === "openPreviousMemo"
        || action === "openNextMemo"
      ) {
        // These replace browser-level commands, so consume them throughout the
        // workspace even when the current editor cannot perform the action.
        event.preventDefault();

        if (event.repeat || event.isComposing || transientLayerOpen || !selectedMemoId || memoView === "trash") {
          return;
        }

        if (action === "openAiAssistant") {
          setNoteAiAssistantOpenToken((value) => value + 1);
        } else if (action === "saveAndSync") {
          setNoteSaveAndSyncToken((value) => value + 1);
        } else if (action === "toggleReadingProtection") {
          setNoteReadingProtectionToggleToken((value) => value + 1);
        } else if (action === "toggleReaderMode") {
          setNoteReaderModeToggleToken((value) => value + 1);
        } else if (action === "toggleEditorMode") {
          setNoteEditorModeToggleToken((value) => value + 1);
        } else if (action === "toggleOutline") {
          setNoteOutlineToggleToken((value) => value + 1);
        } else if (action === "focusTitle") {
          setNoteTitleFocusToken((value) => value + 1);
        } else if (action === "focusBody") {
          setNoteBodyFocusToken((value) => value + 1);
        } else {
          const targetMemoId = action === "openPreviousMemo" ? previousMemoId : nextMemoId;
          if (targetMemoId) {
            clearPendingCreatedMemo();
            setCreatedMemoEditId(null);
            setSelectedMemoId(targetMemoId);
          }
        }
        return;
      }

      if ((action === "focusSearch" || action === "focusReplace") && isTextEntryTarget(event.target) && !isEditorTextTarget
        && !(action === "focusSearch" && targetElement?.closest("[data-table-workspace]"))) {
        return;
      }

      if (transientLayerOpen) {
        return;
      }

      if (action === "toggleSidebar") {
        event.preventDefault();
        if (
          event.repeat
          || event.isComposing
          || !canToggleNotebookSidebar({ isDesktop, focusModeActive: desktopFocusModeActive })
        ) {
          return;
        }
        setNotebookSidebarCollapsed(!notebookSidebarCollapsed);
        return;
      }

      if (action === "focusSearch") {
        event.preventDefault();
        if (getSearchShortcutScope(selectedMemoId) === "memo-list") {
          clearMemoSelection();
          handleMobileSearch();
          return;
        }

        setNoteSearchFocusToken((value) => value + 1);
        return;
      }

      if (action === "focusGlobalSearch") {
        event.preventDefault();
        handleGlobalSearch();
        return;
      }

      if (action === "focusReplace") {
        if (!selectedMemoId || memoView === "trash" || !isDesktopViewport()) {
          return;
        }

        event.preventDefault();
        setNoteReplaceFocusToken((value) => value + 1);
        return;
      }

      event.preventDefault();

      if (action === "createNotebook") {
        if (!isCreatingNotebook) {
          handleCreateNotebook(null);
        }
        return;
      }

      if (action === "createMemo" && canCreateMemo && !isCreatingMemo) {
        handleCreateMemo();
      }
    };

    const handleEditorModeShortcutCapture = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const action = getShortcutActionForEvent(event, shortcutSettings);
      if (action !== "toggleEditorMode" && action !== "toggleReaderMode") return;
      // Consume the configured mode shortcut before either editor handles it
      // (CodeMirror otherwise uses Mod-/ to comment out the current line).
      handleWorkspaceShortcut(event);
      if (event.defaultPrevented) event.stopPropagation();
    };

    window.addEventListener("keydown", handleEditorModeShortcutCapture, true);
    window.addEventListener("keydown", handleWorkspaceShortcut);
    return () => {
      window.removeEventListener("keydown", handleEditorModeShortcutCapture, true);
      window.removeEventListener("keydown", handleWorkspaceShortcut);
    };
  }, [
    rightView,
    appNoticeDialog,
    pendingCatalogTrustPluginIds,
    canCreateMemo,
    clearPendingCreatedMemo,
    clearMemoSelection,
    isCreatingNotebook,
    isCreatingMemo,
    handleCreateNotebook,
    handleCreateMemo,
    handleGlobalSearch,
    handleMobileSearch,
    shortcutSettings,
    isDesktop,
    desktopFocusModeActive,
    notebookSidebarCollapsed,
    setNotebookSidebarCollapsed,
    emptyTrashConfirmationOpen,
    memoDeleteConfirmation,
    memoView,
    mobileNotebookPickerOpen,
    notebookDeleteConfirmation,
    notebookNameDialog,
    nextMemoId,
    previousMemoId,
    quickSwitcherOpen,
    selectedMemoId,
    setCreatedMemoEditId,
    setNoteAiAssistantOpenToken,
    setNoteBodyFocusToken,
    setNoteEditorModeToggleToken,
    setNoteOutlineToggleToken,
    setNoteReadingProtectionToggleToken,
    setNoteReaderModeToggleToken,
    setNoteReplaceFocusToken,
    setNoteSaveAndSyncToken,
    setNoteSearchFocusToken,
    setNoteTitleFocusToken,
    setQuickSwitcherOpen,
    setQuickSwitcherQuery,
    setSelectedMemoId,
    templatesOpen,
  ]);

  return {
    multiSelectKeyDown,
    toggleDesktopFocusMode,
  };
}
