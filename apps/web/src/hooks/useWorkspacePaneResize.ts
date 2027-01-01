import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import {
  DEFAULT_MEMO_LIST_WIDTH_PX,
  DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX,
  getEditorPaneWidths,
  MAX_MEMO_LIST_WIDTH_PX,
  MAX_NOTEBOOK_SIDEBAR_WIDTH_PX,
  MIN_MEMO_LIST_WIDTH_PX,
  MIN_NOTEBOOK_SIDEBAR_WIDTH_PX,
} from "@/lib/app-helpers";
import { getCollapsedSidebarWidthPx, useMacTitleBarState } from "@/lib/mac-titlebar";
import { isDesktopViewport } from "@/lib/workspace-shell";

type UseWorkspacePaneResizeOptions = {
  viewportWidth: number;
  rightView: string;
  desktopNotebookSidebarCollapsed: boolean;
  notebookSidebarWidth: number;
  memoListWidth: number;
  setNotebookSidebarWidth: (width: number) => void;
  setMemoListWidth: (width: number) => void;
  resetMemoListWidth: () => void;
};

export const useWorkspacePaneResize = ({
  viewportWidth,
  rightView,
  desktopNotebookSidebarCollapsed,
  notebookSidebarWidth,
  memoListWidth,
  setNotebookSidebarWidth,
  setMemoListWidth,
  resetMemoListWidth,
}: UseWorkspacePaneResizeOptions) => {
  const macTitleBarState = useMacTitleBarState();
  const collapsedSidebarWidth = getCollapsedSidebarWidthPx(macTitleBarState);
  const editorPaneWidths = getEditorPaneWidths(
    viewportWidth,
    desktopNotebookSidebarCollapsed ? collapsedSidebarWidth : notebookSidebarWidth,
    memoListWidth,
  );

  const updateMemoListWidth = (width: number) => {
    setMemoListWidth(Math.min(width, editorPaneWidths.maximum));
  };

  const handleResetMemoListWidth = () => {
    resetMemoListWidth();
  };

  const handleMemoListResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDesktopViewport()) {
      return;
    }

    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    const startX = event.clientX;
    const startWidth = editorPaneWidths.list;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      updateMemoListWidth(startWidth + moveEvent.clientX - startX);
    };

    const handlePointerUp = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  };

  const handleNotebookSidebarResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDesktopViewport() || desktopNotebookSidebarCollapsed) {
      return;
    }

    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    const startX = event.clientX;
    const startWidth = rightView === "editor" ? editorPaneWidths.sidebar : notebookSidebarWidth;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      setNotebookSidebarWidth(startWidth + moveEvent.clientX - startX);
    };

    const handlePointerUp = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
  };

  const handleNotebookSidebarResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!isDesktopViewport() || desktopNotebookSidebarCollapsed) {
      return;
    }

    const step = event.shiftKey ? 48 : 16;
    const displayedWidth = rightView === "editor" ? editorPaneWidths.sidebar : notebookSidebarWidth;
    let nextWidth: number | null = null;

    if (event.key === "ArrowLeft") {
      nextWidth = displayedWidth - step;
    } else if (event.key === "ArrowRight") {
      nextWidth = displayedWidth + step;
    } else if (event.key === "Home") {
      nextWidth = MIN_NOTEBOOK_SIDEBAR_WIDTH_PX;
    } else if (event.key === "End") {
      nextWidth = MAX_NOTEBOOK_SIDEBAR_WIDTH_PX;
    } else if (event.key === "Enter" || event.key === " ") {
      nextWidth = DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX;
    }

    if (nextWidth === null) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    setNotebookSidebarWidth(nextWidth);
  };

  const handleMemoListResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!isDesktopViewport()) {
      return;
    }

    const step = event.shiftKey ? 48 : 16;
    let nextWidth: number | null = null;

    if (event.key === "ArrowLeft") {
      nextWidth = editorPaneWidths.list - step;
    } else if (event.key === "ArrowRight") {
      nextWidth = editorPaneWidths.list + step;
    } else if (event.key === "Home") {
      nextWidth = MIN_MEMO_LIST_WIDTH_PX;
    } else if (event.key === "End") {
      nextWidth = MAX_MEMO_LIST_WIDTH_PX;
    } else if (event.key === "Enter" || event.key === " ") {
      nextWidth = DEFAULT_MEMO_LIST_WIDTH_PX;
    }

    if (nextWidth === null) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    updateMemoListWidth(nextWidth);
  };

  return {
    editorPaneWidths,
    handleResetMemoListWidth,
    handleMemoListResizePointerDown,
    handleMemoListResizeKeyDown,
    handleNotebookSidebarResizePointerDown,
    handleNotebookSidebarResizeKeyDown,
  };
};
