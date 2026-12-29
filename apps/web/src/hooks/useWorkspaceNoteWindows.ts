import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { MemoDetail } from "@edgeever/shared";
import type { AppNoticeDialogState } from "@/lib/app-helpers";
import {
  canOpenNoteWindows,
  noteWindowSyncUpdate,
  useDetachedMemoIds,
  type NoteWindowSyncCompletedDetail,
} from "@/lib/desktop-note-windows";

type UseWorkspaceNoteWindowsOptions = {
  selectedMemo: MemoDetail | null;
  selectedMemoId: string | null;
  canOpenSelectedMemo: boolean;
  pendingEditorSaveRef: MutableRefObject<(() => Promise<boolean>) | null>;
  queryClient: QueryClient;
  runQueuedSync: () => Promise<unknown>;
  setAppNoticeDialog: (dialog: AppNoticeDialogState | null) => void;
  t: TFunction;
};

export const useWorkspaceNoteWindows = ({
  selectedMemo,
  selectedMemoId,
  canOpenSelectedMemo,
  pendingEditorSaveRef,
  queryClient,
  runQueuedSync,
  setAppNoticeDialog,
  t,
}: UseWorkspaceNoteWindowsOptions) => {
  const [detachedMemoIds, setDetachedMemoIds] = useDetachedMemoIds();
  const selectedMemoDetached = Boolean(selectedMemo && detachedMemoIds.has(selectedMemo.id));
  const noteWindowsAvailable = canOpenNoteWindows();

  const focusDetachedMemo = useCallback((memoId: string) => {
    if (!detachedMemoIds.has(memoId)) return false;
    void window.edgeeverDesktop?.focusNoteWindow?.(memoId);
    return true;
  }, [detachedMemoIds]);

  const returnDetachedMemo = useCallback((memoId: string) => {
    setDetachedMemoIds((current) => {
      if (!current.has(memoId)) return current;
      const next = new Set(current);
      next.delete(memoId);
      return next;
    });
    void queryClient.invalidateQueries({ queryKey: ["memo", memoId] });
  }, [queryClient, setDetachedMemoIds]);

  // Sync runs only here. Pass each result on to the note windows so their
  // editors see acknowledgements, remote changes and conflicts as this one does.
  const detachedMemoIdsRef = useRef(detachedMemoIds);
  detachedMemoIdsRef.current = detachedMemoIds;
  const forwardSyncToNoteWindows = useCallback((detail: NoteWindowSyncCompletedDetail | null) => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.sendNoteWindowSync) return;
    for (const memoId of detachedMemoIdsRef.current) {
      bridge.sendNoteWindowSync(memoId, noteWindowSyncUpdate(detail, memoId));
    }
  }, []);

  useEffect(() => {
    if (!noteWindowsAvailable) return;
    const handleSyncCompleted = (event: Event) => {
      forwardSyncToNoteWindows((event as CustomEvent<NoteWindowSyncCompletedDetail>).detail ?? null);
    };
    window.addEventListener("edgeever:sync-completed", handleSyncCompleted);
    return () => window.removeEventListener("edgeever:sync-completed", handleSyncCompleted);
  }, [forwardSyncToNoteWindows, noteWindowsAvailable]);

  // Moving a note hands its pending edits over first: the editor saves, and
  // only then does the note leave this window. A failed save keeps it here.
  const handleOpenMemoInNewWindow = useCallback(async (memoId: string) => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.openNoteWindow) return;
    if (focusDetachedMemo(memoId)) return;
    if (selectedMemo?.id === memoId && pendingEditorSaveRef.current && !await pendingEditorSaveRef.current()) {
      setAppNoticeDialog({ title: t("editor.openInNewWindow"), description: t("editor.openInNewWindowSaveFailed") });
      return;
    }
    // The main process reports which notes have windows, so this window
    // follows its list instead of guessing from the call's result.
    try {
      await bridge.openNoteWindow(memoId);
    } catch (error) {
      // The window could not show the note and was closed: the note and its
      // editor come back here, reloaded from what was saved before the move.
      console.error("Failed to open the note window", error);
      returnDetachedMemo(memoId);
      const message = String(error instanceof Error ? error.message : error);
      // Closed before it was ready, by the user or on quit: nothing to report.
      if (message.includes("note-window-failed:closed")) return;
      setAppNoticeDialog({
        title: t("editor.openInNewWindow"),
        description: message.includes("note-window-failed:note-unavailable")
          ? t("editor.noteWindowUnavailable")
          : t("editor.openInNewWindowFailed"),
      });
    }
  }, [focusDetachedMemo, pendingEditorSaveRef, returnDetachedMemo, selectedMemo?.id, setAppNoticeDialog, t]);

  const previousSelectedMemoIdRef = useRef(selectedMemoId);
  useEffect(() => {
    if (previousSelectedMemoIdRef.current === selectedMemoId) return;
    previousSelectedMemoIdRef.current = selectedMemoId;
    // Selecting a moved note (for example with the previous/next shortcuts)
    // brings its window forward instead of showing it here as well.
    if (selectedMemoId && document.hasFocus()) focusDetachedMemo(selectedMemoId);
  }, [focusDetachedMemo, selectedMemoId]);

  const noteWindowCommandRef = useRef<(command: string) => boolean>(() => false);
  noteWindowCommandRef.current = (command) => {
    if (command === "open-memo-window") {
      if (selectedMemo && canOpenSelectedMemo && noteWindowsAvailable) {
        void handleOpenMemoInNewWindow(selectedMemo.id);
      }
      return true;
    }
    if (command.startsWith("note-window-saved:")) {
      const memoId = command.slice("note-window-saved:".length);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memo", memoId] }),
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
        queryClient.invalidateQueries({ queryKey: ["tags"] }),
      ]);
      void runQueuedSync();
      return true;
    }
    if (command.startsWith("note-window-failed:")) {
      returnDetachedMemo(command.slice("note-window-failed:".length));
      setAppNoticeDialog({ title: t("editor.openInNewWindow"), description: t("editor.noteWindowStopped") });
      return true;
    }
    return false;
  };

  return {
    selectedMemoDetached,
    noteWindowsAvailable,
    focusDetachedMemo,
    forwardSyncToNoteWindows,
    handleOpenMemoInNewWindow,
    noteWindowCommandRef,
  };
};
