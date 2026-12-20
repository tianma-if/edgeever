import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react";
import { autoUpdate } from "@floating-ui/react-dom";
import type { Editor } from "@tiptap/react";
import type { MemoDetail } from "@edgeever/shared";
import { nextTitleStatusClearance } from "@/components/MemoEditorChromeDensity";
import { readAiSidebarWidth } from "@/components/ai-sidebar/AiSidebar";
import { applyHeadingLevelShortcut } from "@/lib/editor-shortcuts";
import {
  DEFAULT_FOCUS_ZOOM,
  FOCUS_ZOOM_INDICATOR_DURATION_MS,
  isFocusZoomResetShortcut,
  isFocusZoomWheelGesture,
  stepFocusZoom,
} from "@/lib/focus-mode-zoom";
import { isEditorReady } from "./editor-pane-helpers";

type UseEditorLayoutAndFocusZoomParams = {
  editor: Editor | null;
  editorRef: MutableRefObject<Editor | null>;
  editorScrollContainerRef: MutableRefObject<HTMLDivElement | null>;
  headingShortcutSurfaceRef: MutableRefObject<{ markdown: boolean; plainText: boolean }>;
  shouldBypassHeadingZeroForFocusZoomRef: MutableRefObject<() => boolean>;
  desktopFocusMode: boolean;
  aiAssistantOpen: boolean;
  isLoading: boolean;
  memo: MemoDetail | null;
  effectiveReadOnly: boolean;
  hydratedEditorMemoId: string | null;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  characterCount: number;
  hasUnsavedChanges: boolean;
  saveState: string;
};

export function useEditorLayoutAndFocusZoom({
  editor,
  editorRef,
  editorScrollContainerRef,
  headingShortcutSurfaceRef,
  shouldBypassHeadingZeroForFocusZoomRef,
  desktopFocusMode,
  aiAssistantOpen,
  isLoading,
  memo,
  effectiveReadOnly,
  hydratedEditorMemoId,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  characterCount,
  hasUnsavedChanges,
  saveState,
}: UseEditorLayoutAndFocusZoomParams) {
  const [focusZoom, setFocusZoom] = useState(DEFAULT_FOCUS_ZOOM);
  const [focusZoomVisible, setFocusZoomVisible] = useState(false);
  const focusZoomRef = useRef(focusZoom);
  focusZoomRef.current = focusZoom;
  const desktopFocusModeRef = useRef(Boolean(desktopFocusMode));
  desktopFocusModeRef.current = Boolean(desktopFocusMode);
  const focusZoomHideTimerRef = useRef<number | null>(null);

  shouldBypassHeadingZeroForFocusZoomRef.current = () =>
    desktopFocusModeRef.current && focusZoomRef.current !== DEFAULT_FOCUS_ZOOM;

  const showFocusZoomIndicator = useCallback(() => {
    setFocusZoomVisible(true);
    if (focusZoomHideTimerRef.current !== null) {
      window.clearTimeout(focusZoomHideTimerRef.current);
    }
    focusZoomHideTimerRef.current = window.setTimeout(() => {
      focusZoomHideTimerRef.current = null;
      setFocusZoomVisible(false);
    }, FOCUS_ZOOM_INDICATOR_DURATION_MS);
  }, []);

  const editorColumnRef = useRef<HTMLDivElement>(null);
  // Projected editor-column width. While the sidebar is opening, its width is
  // still animating, so reserve it immediately or the outline and the 6rem
  // gutters keep crushing the article for the whole slide.
  const [editorColumnWidth, setEditorColumnWidth] = useState(0);
  useLayoutEffect(() => {
    const node = editorColumnRef.current;
    if (!node) return;
    const update = () => {
      const column = node.getBoundingClientRect().width;
      const parent = node.parentElement?.getBoundingClientRect().width ?? column;
      const projected = aiAssistantOpen ? Math.max(0, parent - readAiSidebarWidth()) : column;
      setEditorColumnWidth((current) => (Math.abs(current - projected) < 0.5 ? current : projected));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [aiAssistantOpen, isLoading, memo?.id]);

  const [editorScrollContainer, setEditorScrollContainer] = useState<HTMLDivElement | null>(null);
  const [collapsedOutlineAnchor, setCollapsedOutlineAnchor] = useState<HTMLDivElement | null>(null);
  const [outlineContent, setOutlineContent] = useState<HTMLElement | null>(null);
  const [aiLauncher, setAiLauncher] = useState<HTMLButtonElement | null>(null);
  const [editorScrollbarGutter, setEditorScrollbarGutter] = useState(0);
  const [headerTitleSlot, setHeaderTitleSlot] = useState<HTMLDivElement | null>(null);
  const [headerStatusCluster, setHeaderStatusCluster] = useState<HTMLDivElement | null>(null);
  const [titleStatusClearancePx, setTitleStatusClearancePx] = useState(0);

  const setEditorScrollContainerRef = useCallback((element: HTMLDivElement | null) => {
    editorScrollContainerRef.current = element;
    setEditorScrollContainer(element);
  }, [editorScrollContainerRef]);

  useLayoutEffect(() => {
    if (!outlineContent || !aiLauncher) return;
    const container = aiLauncher.offsetParent;
    if (!(container instanceof HTMLElement)) return;
    // Follow the visible content edge, excluding the outline's scrollbar and
    // inner padding, without polling every animation frame during scroll/idle.
    let lastRight: string | null = null;
    const syncRight = () => {
      const contentRight = outlineContent.getBoundingClientRect().right
        - Number.parseFloat(getComputedStyle(outlineContent).paddingRight || "0");
      const nextRight = `${Math.round((container.getBoundingClientRect().right - contentRight) * 100) / 100}px`;
      if (nextRight !== lastRight) {
        lastRight = nextRight;
        aiLauncher.style.right = nextRight;
      }
    };
    const stopAutoUpdate = autoUpdate(outlineContent, aiLauncher, syncRight, {
      ancestorScroll: false,
      ancestorResize: true,
      elementResize: true,
      layoutShift: false,
    });
    const containerObserver = new ResizeObserver(syncRight);
    containerObserver.observe(container);
    const scrollElement = editorScrollContainer;
    scrollElement?.addEventListener("transitionend", syncRight);
    return () => {
      stopAutoUpdate();
      containerObserver.disconnect();
      scrollElement?.removeEventListener("transitionend", syncRight);
    };
  }, [outlineContent, aiLauncher, editorScrollContainer]);

  useLayoutEffect(() => {
    if (!outlineContent) aiLauncher?.style.removeProperty("right");
  }, [outlineContent, aiLauncher]);

  useLayoutEffect(() => {
    const element = editorScrollContainer;
    if (!element) return;
    const measure = () => {
      const reserved = element.offsetWidth - element.clientWidth;
      setEditorScrollbarGutter(reserved > 1 ? reserved / 2 : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [editorScrollContainer]);

  useLayoutEffect(() => {
    const title = headerTitleSlot;
    const status = headerStatusCluster;
    if (!title || !status) return;
    let frame = 0;
    const measure = () => {
      const titleRect = title.getBoundingClientRect();
      const statusRect = status.getBoundingClientRect();
      if (titleRect.width < 1 || statusRect.width < 1) return;
      const paddingRight = Number.parseFloat(getComputedStyle(title).paddingRight) || 0;
      const inputRight = titleRect.right - paddingRight;
      setTitleStatusClearancePx((current) => nextTitleStatusClearance(current, inputRight, statusRect.left));
    };
    measure();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(title);
    observer.observe(status);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [characterCount, hasUnsavedChanges, headerStatusCluster, headerTitleSlot, saveState]);

  useEffect(() => {
    if (!isEditorReady(editor)) {
      window.edgeeverDesktop?.setRichTextHeadingShortcutActive?.(false);
      return;
    }

    const syncHeadingShortcutTarget = () => {
      const surface = headingShortcutSurfaceRef.current;
      const active = (
        editor.isEditable
        && editor.isFocused
        && !surface.markdown
        && !surface.plainText
      ) || (desktopFocusModeRef.current && focusZoomRef.current !== DEFAULT_FOCUS_ZOOM);
      window.edgeeverDesktop?.setRichTextHeadingShortcutActive?.(active);
    };
    editor.on("focus", syncHeadingShortcutTarget);
    editor.on("blur", syncHeadingShortcutTarget);
    syncHeadingShortcutTarget();
    return () => {
      editor.off("focus", syncHeadingShortcutTarget);
      editor.off("blur", syncHeadingShortcutTarget);
      window.edgeeverDesktop?.setRichTextHeadingShortcutActive?.(false);
    };
  }, [
    desktopFocusMode,
    editor,
    effectiveReadOnly,
    focusZoom,
    headingShortcutSurfaceRef,
    hydratedEditorMemoId,
    memo,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  ]);

  useEffect(() => {
    const unsubscribe = window.edgeeverDesktop?.onHeadingShortcut?.((level) => {
      if (level !== 0) return;
      if (desktopFocusModeRef.current && focusZoomRef.current !== DEFAULT_FOCUS_ZOOM) {
        focusZoomRef.current = DEFAULT_FOCUS_ZOOM;
        setFocusZoom(DEFAULT_FOCUS_ZOOM);
        showFocusZoomIndicator();
        return;
      }
      const surface = headingShortcutSurfaceRef.current;
      if (surface.markdown || surface.plainText) return;
      const current = editorRef.current;
      if (!current || current.isDestroyed || !current.isEditable || !current.isFocused) return;
      let editorView;
      try {
        editorView = current.view;
      } catch {
        return;
      }
      if (!editorView.editable) return;
      applyHeadingLevelShortcut(current.state, editorView.dispatch, 0);
    });
    return () => unsubscribe?.();
  }, [editorRef, headingShortcutSurfaceRef, showFocusZoomIndicator]);

  useEffect(() => {
    if (!desktopFocusMode) {
      if (focusZoomHideTimerRef.current !== null) {
        window.clearTimeout(focusZoomHideTimerRef.current);
        focusZoomHideTimerRef.current = null;
      }
      focusZoomRef.current = DEFAULT_FOCUS_ZOOM;
      setFocusZoom(DEFAULT_FOCUS_ZOOM);
      setFocusZoomVisible(false);
      return;
    }

    const handleFocusZoomKeyDown = (event: KeyboardEvent) => {
      if (!isFocusZoomResetShortcut(event)) return;
      const activeEditor = editorRef.current;
      const surface = headingShortcutSurfaceRef.current;
      const richTextFocused = Boolean(
        activeEditor
        && !activeEditor.isDestroyed
        && activeEditor.isEditable
        && activeEditor.isFocused
        && !surface.markdown
        && !surface.plainText
      );
      if (focusZoomRef.current === DEFAULT_FOCUS_ZOOM && richTextFocused) return;
      event.preventDefault();
      focusZoomRef.current = DEFAULT_FOCUS_ZOOM;
      setFocusZoom(DEFAULT_FOCUS_ZOOM);
      showFocusZoomIndicator();
    };

    window.addEventListener("keydown", handleFocusZoomKeyDown);
    return () => {
      window.removeEventListener("keydown", handleFocusZoomKeyDown);
    };
  }, [desktopFocusMode, editorRef, headingShortcutSurfaceRef, showFocusZoomIndicator]);

  useEffect(() => {
    if (!desktopFocusMode || !editorScrollContainer) return;
    const handleFocusZoomWheel = (event: WheelEvent) => {
      if (!isFocusZoomWheelGesture(event)) return;
      event.preventDefault();
      const nextZoom = stepFocusZoom(focusZoomRef.current, event.deltaY);
      focusZoomRef.current = nextZoom;
      setFocusZoom(nextZoom);
      showFocusZoomIndicator();
    };
    editorScrollContainer.addEventListener("wheel", handleFocusZoomWheel, { passive: false });
    return () => {
      editorScrollContainer.removeEventListener("wheel", handleFocusZoomWheel);
    };
  }, [desktopFocusMode, editorScrollContainer, showFocusZoomIndicator]);

  useEffect(() => () => {
    if (focusZoomHideTimerRef.current !== null) {
      window.clearTimeout(focusZoomHideTimerRef.current);
      focusZoomHideTimerRef.current = null;
    }
  }, []);

  return {
    focusZoom,
    focusZoomVisible,
    editorColumnRef,
    editorColumnWidth,
    editorScrollContainer,
    setEditorScrollContainerRef,
    collapsedOutlineAnchor,
    setCollapsedOutlineAnchor,
    setOutlineContent,
    setAiLauncher,
    editorScrollbarGutter,
    setHeaderTitleSlot,
    setHeaderStatusCluster,
    titleStatusClearancePx,
  };
}
