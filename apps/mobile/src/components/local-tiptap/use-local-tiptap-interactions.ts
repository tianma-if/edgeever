import type { Editor } from "@tiptap/react";
import type { DiagramDocument } from "@edgeever/shared";
import {
  VIEWER_TAP_MAX_MOVE_PX,
  executeMobileBlockAction,
  filterMobileSlashCommands,
  getMobileSlashTrigger,
  isInteractiveViewerBodyTarget,
  isViewerTapWithinThreshold,
  resolveViewerBodyCursorTarget,
  type MobileEditorLocale,
  type MobileSlashCommandId,
  type MobileSlashTrigger,
} from "@edgeever/shared/mobile-editor";
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import {
  resolveMobileAiSelectionTriggerPosition,
  type MobileAiSelectionTriggerPosition,
} from "../../lib/mobile-ai-selection";
import {
  areMobileOutlineItemsEqual,
  findActiveMobileOutlineItem,
  type MobileOutlineItem,
} from "../../lib/mobile-outline";
import { attachMobileReaderScroll } from "../../lib/mobile-reader-scroll";
import type { DOMValue } from "./types";

export const getEditorScrollContainer = (editor: Editor) =>
  editor.view.dom.closest<HTMLElement>(".edgeever-editor-scroll");

export const updateEditorKeyboardInset = (editor: Editor) => {
  const scrollContainer = getEditorScrollContainer(editor);
  if (!scrollContainer) {
    return;
  }
  const visualViewport = window.visualViewport;
  const visibleBottom = visualViewport
    ? visualViewport.offsetTop + visualViewport.height
    : window.innerHeight;
  const keyboardInset = Math.max(0, window.innerHeight - visibleBottom);
  scrollContainer.style.setProperty("--edgeever-keyboard-inset", `${Math.round(keyboardInset)}px`);
};

export const scrollEditorPositionIntoView = (
  editor: Editor,
  position: number,
  options: { behavior?: ScrollBehavior; center?: boolean } = {},
) => {
  const scrollContainer = getEditorScrollContainer(editor);
  if (!scrollContainer) {
    return;
  }
  try {
    const containerRect = scrollContainer.getBoundingClientRect();
    const positionRect = editor.view.coordsAtPos(position);
    const visualViewport = window.visualViewport;
    const visibleTop = Math.max(containerRect.top, visualViewport?.offsetTop ?? containerRect.top);
    const visibleBottom = Math.min(
      containerRect.bottom,
      visualViewport ? visualViewport.offsetTop + visualViewport.height : containerRect.bottom,
    );
    const padding = 24;
    const isAbove = positionRect.top < visibleTop + padding;
    const isBelow = positionRect.bottom > visibleBottom - padding;
    if (!isAbove && !isBelow) {
      return;
    }
    const targetTop = options.center
      ? scrollContainer.scrollTop + positionRect.top - visibleTop
        - (visibleBottom - visibleTop - Math.max(positionRect.bottom - positionRect.top, 1)) / 2
      : scrollContainer.scrollTop + (isAbove
        ? positionRect.top - visibleTop - padding
        : positionRect.bottom - visibleBottom + padding);
    scrollContainer.scrollTo({
      behavior: options.behavior ?? "auto",
      top: Math.max(0, targetTop),
    });
  } catch {
    // The selection can disappear while content is being replaced. The next
    // selection/viewport update will retry with a valid document position.
  }
};

export function useLocalTiptapViewportSelection({
  editor,
  isViewer,
  onAiRequestRef,
}: {
  editor: Editor | null;
  isViewer: boolean;
  onAiRequestRef: MutableRefObject<((requestJson: string) => Promise<void>) | undefined>;
}) {
  const [aiSelectionTrigger, setAiSelectionTrigger] = useState<MobileAiSelectionTriggerPosition | null>(null);

  useEffect(() => {
    if (!editor || editor.isDestroyed || isViewer) {
      return;
    }

    let scrollFrame = 0;
    let triggerFrame = 0;
    let settledScrollTimer: number | null = null;
    const scrollContainer = getEditorScrollContainer(editor);
    const updateAiSelectionTrigger = () => {
      if (!onAiRequestRef.current || editor.isDestroyed) {
        setAiSelectionTrigger(null);
        return;
      }
      const { empty, from, to } = editor.state.selection;
      if (empty || from >= to || !editor.state.doc.textBetween(from, to, " ").trim()) {
        setAiSelectionTrigger(null);
        return;
      }
      const shell = editor.view.dom.closest<HTMLElement>(".edgeever-editor-shell");
      if (!shell || !scrollContainer) {
        setAiSelectionTrigger(null);
        return;
      }
      try {
        const shellRect = shell.getBoundingClientRect();
        const containerRect = scrollContainer.getBoundingClientRect();
        const viewport = window.visualViewport;
        const next = resolveMobileAiSelectionTriggerPosition({
          selectionStart: editor.view.coordsAtPos(from),
          selectionEnd: editor.view.coordsAtPos(to),
          shell: shellRect,
          visibleBounds: {
            top: Math.max(containerRect.top, viewport?.offsetTop ?? containerRect.top),
            bottom: Math.min(
              containerRect.bottom,
              viewport ? viewport.offsetTop + viewport.height : containerRect.bottom,
            ),
          },
        });
        setAiSelectionTrigger((current) => (current?.left === next.left && current.top === next.top ? current : next));
      } catch {
        setAiSelectionTrigger(null);
      }
    };
    const scheduleAiSelectionTriggerUpdate = () => {
      window.cancelAnimationFrame(triggerFrame);
      triggerFrame = window.requestAnimationFrame(updateAiSelectionTrigger);
    };
    const ensureSelectionVisible = () => {
      updateEditorKeyboardInset(editor);
      scheduleAiSelectionTriggerUpdate();
      window.cancelAnimationFrame(scrollFrame);
      scrollFrame = window.requestAnimationFrame(() => {
        if (!editor.isDestroyed && editor.isFocused) {
          scrollEditorPositionIntoView(editor, editor.state.selection.head);
        }
      });
      if (settledScrollTimer !== null) {
        window.clearTimeout(settledScrollTimer);
      }
      // Android IMEs animate the visible viewport after focus. Recheck once the
      // animation settles so the last line stays above the keyboard.
      settledScrollTimer = window.setTimeout(() => {
        settledScrollTimer = null;
        if (!editor.isDestroyed && editor.isFocused) {
          updateEditorKeyboardInset(editor);
          scrollEditorPositionIntoView(editor, editor.state.selection.head);
        }
      }, 180);
    };

    const handleSelectionUpdate = () => {
      scheduleAiSelectionTriggerUpdate();
      if (editor.isFocused) {
        ensureSelectionVisible();
      }
    };
    const visualViewport = window.visualViewport;
    window.addEventListener("resize", ensureSelectionVisible);
    visualViewport?.addEventListener("resize", ensureSelectionVisible);
    visualViewport?.addEventListener("scroll", ensureSelectionVisible);
    scrollContainer?.addEventListener("scroll", scheduleAiSelectionTriggerUpdate, { passive: true });
    editor.on("focus", ensureSelectionVisible);
    editor.on("selectionUpdate", handleSelectionUpdate);
    updateEditorKeyboardInset(editor);
    scheduleAiSelectionTriggerUpdate();

    return () => {
      window.cancelAnimationFrame(scrollFrame);
      window.cancelAnimationFrame(triggerFrame);
      if (settledScrollTimer !== null) {
        window.clearTimeout(settledScrollTimer);
      }
      window.removeEventListener("resize", ensureSelectionVisible);
      visualViewport?.removeEventListener("resize", ensureSelectionVisible);
      visualViewport?.removeEventListener("scroll", ensureSelectionVisible);
      scrollContainer?.removeEventListener("scroll", scheduleAiSelectionTriggerUpdate);
      editor.off("focus", ensureSelectionVisible);
      editor.off("selectionUpdate", handleSelectionUpdate);
    };
  }, [editor, isViewer, onAiRequestRef]);

  return aiSelectionTrigger;
}

export function useLocalTiptapViewerGestures({
  editor,
  isViewer,
  isViewerRef,
  onDoublePressRef,
  onReaderScrollRef,
  onTapPressRef,
  tapToEditRef,
  visualDiagram,
}: {
  editor: Editor | null;
  isViewer: boolean;
  isViewerRef: MutableRefObject<boolean>;
  onDoublePressRef: MutableRefObject<((targetJson?: string) => Promise<void>) | undefined>;
  onReaderScrollRef: MutableRefObject<((collapsed: boolean) => Promise<void>) | undefined>;
  onTapPressRef: MutableRefObject<((targetJson?: string) => Promise<void>) | undefined>;
  tapToEditRef: MutableRefObject<boolean>;
  visualDiagram: DiagramDocument | null;
}) {
  useEffect(() => {
    if (!editor || !isViewer) return;
    const scrollContainer = document.querySelector<HTMLElement>(".edgeever-editor-scroll");
    if (!scrollContainer) return;

    const detachScroll = attachMobileReaderScroll(scrollContainer, (collapsed) => {
      void onReaderScrollRef.current?.(collapsed);
    });

    if (visualDiagram) {
      return detachScroll;
    }

    let touchGesture: {
      startX: number;
      startY: number;
      startTime: number;
      moved: boolean;
      multiTouch: boolean;
    } | null = null;

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        touchGesture = { startX: 0, startY: 0, startTime: Date.now(), moved: true, multiTouch: true };
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      touchGesture = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        moved: false,
        multiTouch: false,
      };
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!touchGesture) return;
      if (event.touches.length > 1) {
        touchGesture.multiTouch = true;
        touchGesture.moved = true;
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      if (Math.hypot(touch.clientX - touchGesture.startX, touch.clientY - touchGesture.startY) > VIEWER_TAP_MAX_MOVE_PX) {
        touchGesture.moved = true;
      }
    };

    const handleTouchCancel = () => {
      touchGesture = null;
    };

    const handleClick = (event: MouseEvent) => {
      const gesture = touchGesture;
      touchGesture = null;
      if (!isViewerRef.current || !tapToEditRef.current || !onTapPressRef.current || event.defaultPrevented) {
        return;
      }
      if (gesture) {
        const validTap = !gesture.moved
          && !gesture.multiTouch
          && isViewerTapWithinThreshold({
            startX: gesture.startX,
            startY: gesture.startY,
            endX: event.clientX,
            endY: event.clientY,
            durationMs: Date.now() - gesture.startTime,
          });
        if (!validTap) return;
      }
      if (isInteractiveViewerBodyTarget(event.target)) {
        return;
      }
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().length > 0) {
        return;
      }
      const target = resolveViewerBodyCursorTarget(editor, {
        clientX: event.clientX,
        clientY: event.clientY,
        scrollContainer,
      });
      event.preventDefault();
      event.stopPropagation();
      void onTapPressRef.current(JSON.stringify(target));
    };

    const handleDoubleClick = (event: MouseEvent) => {
      if (!isViewerRef.current || tapToEditRef.current || !onDoublePressRef.current || event.defaultPrevented) {
        return;
      }
      if (isInteractiveViewerBodyTarget(event.target)) {
        return;
      }
      const target = resolveViewerBodyCursorTarget(editor, {
        clientX: event.clientX,
        clientY: event.clientY,
        scrollContainer,
      });
      event.preventDefault();
      event.stopPropagation();
      void onDoublePressRef.current(JSON.stringify(target));
    };

    scrollContainer.addEventListener("touchstart", handleTouchStart, { passive: true });
    scrollContainer.addEventListener("touchmove", handleTouchMove, { passive: true });
    scrollContainer.addEventListener("touchcancel", handleTouchCancel, { passive: true });
    scrollContainer.addEventListener("click", handleClick);
    scrollContainer.addEventListener("dblclick", handleDoubleClick);

    return () => {
      detachScroll();
      scrollContainer.removeEventListener("touchstart", handleTouchStart);
      scrollContainer.removeEventListener("touchmove", handleTouchMove);
      scrollContainer.removeEventListener("touchcancel", handleTouchCancel);
      scrollContainer.removeEventListener("click", handleClick);
      scrollContainer.removeEventListener("dblclick", handleDoubleClick);
    };
  }, [editor, isViewer, isViewerRef, onDoublePressRef, onReaderScrollRef, onTapPressRef, tapToEditRef, visualDiagram]);
}

export function useLocalTiptapOutline({
  editor,
  isViewer,
  onOutlineChangeRef,
  visualDiagram,
}: {
  editor: Editor | null;
  isViewer: boolean;
  onOutlineChangeRef: MutableRefObject<((payloadJson: string) => Promise<void>) | undefined>;
  visualDiagram: DiagramDocument | null;
}) {
  const outlineItemsRef = useRef<MobileOutlineItem[]>([]);
  const outlineActivePosRef = useRef<number | null>(null);
  const outlineScrollPausedUntilRef = useRef(0);

  const scrollToHeading = useCallback((posValue: DOMValue) => {
    if (!editor || editor.isDestroyed) {
      return;
    }
    const pos = typeof posValue === "number" ? posValue : Number(posValue);
    if (!Number.isFinite(pos) || pos < 0) {
      return;
    }

    const resolveHeadingEl = (): HTMLElement | null => {
      const domNode = editor.view.nodeDOM(pos);
      if (domNode instanceof HTMLElement) return domNode;
      try {
        const domAtPos = editor.view.domAtPos(pos);
        if (domAtPos.node instanceof HTMLElement) return domAtPos.node;
        if (domAtPos.node.parentElement instanceof HTMLElement) return domAtPos.node.parentElement;
      } catch {
        // ignore DOM resolution errors
      }
      return null;
    };

    const headingEl = resolveHeadingEl();
    if (!headingEl) return;

    for (let parent = headingEl.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches('[data-type="details"]:not(.is-open)')) {
        parent.querySelector<HTMLButtonElement>(":scope > button")?.click();
      }
    }

    outlineScrollPausedUntilRef.current = Date.now() + 800;
    outlineActivePosRef.current = pos;
    void onOutlineChangeRef.current?.(JSON.stringify({ items: outlineItemsRef.current, activePos: pos }));

    window.requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      const targetEl = headingEl.isConnected ? headingEl : resolveHeadingEl();
      if (!targetEl) return;
      const scrollContainer = document.querySelector<HTMLElement>(".edgeever-editor-scroll") ?? getEditorScrollContainer(editor);
      if (scrollContainer) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const headingRect = targetEl.getBoundingClientRect();
        const targetTop = Math.max(0, scrollContainer.scrollTop + headingRect.top - containerRect.top - 16);
        scrollContainer.scrollTo({ top: targetTop, behavior: "smooth" });
      } else {
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }, [editor, onOutlineChangeRef]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || !isViewer || visualDiagram) {
      if (outlineItemsRef.current.length > 0 || outlineActivePosRef.current !== null) {
        outlineItemsRef.current = [];
        outlineActivePosRef.current = null;
        void onOutlineChangeRef.current?.(JSON.stringify({ items: [], activePos: null }));
      }
      return;
    }

    const collectItems = (): MobileOutlineItem[] => {
      const next: MobileOutlineItem[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name !== "heading") return;
        const text = node.textContent.trim();
        if (!text) return;
        next.push({ level: Number(node.attrs.level) || 1, pos, text });
      });
      return next;
    };

    const scrollContainer = document.querySelector<HTMLElement>(".edgeever-editor-scroll") ?? getEditorScrollContainer(editor);
    let headingElements: Array<HTMLElement | null> = [];
    let frameId: number | null = null;

    const computeActivePos = (items: readonly MobileOutlineItem[]): number | null => {
      if (items.length === 0) return null;
      if (!scrollContainer) return items[0]?.pos ?? null;
      const threshold = scrollContainer.getBoundingClientRect().top + 96;
      const active = findActiveMobileOutlineItem(
        items,
        (item, index) => {
          let element = headingElements[index];
          if (!element || !element.isConnected) {
            const domNode = editor.view.nodeDOM(item.pos);
            element = domNode instanceof HTMLElement ? domNode : null;
            headingElements[index] = element;
          }
          if (!element || element.getClientRects().length === 0) return null;
          return element.getBoundingClientRect().top;
        },
        threshold,
      );
      return active?.pos ?? items[0]?.pos ?? null;
    };

    const syncOutline = (forceEmit = false) => {
      if (editor.isDestroyed) return;
      const nextItems = collectItems();
      const itemsChanged = !areMobileOutlineItemsEqual(outlineItemsRef.current, nextItems);
      if (itemsChanged) {
        outlineItemsRef.current = nextItems;
        headingElements = Array.from({ length: nextItems.length }, () => null);
      }
      const nextActivePos = Date.now() < outlineScrollPausedUntilRef.current && !itemsChanged
        ? outlineActivePosRef.current
        : computeActivePos(nextItems);
      const activeChanged = outlineActivePosRef.current !== nextActivePos;
      if (itemsChanged || activeChanged || forceEmit) {
        outlineActivePosRef.current = nextActivePos;
        void onOutlineChangeRef.current?.(JSON.stringify({ items: nextItems, activePos: nextActivePos }));
      }
    };

    const handleScroll = () => {
      if (frameId !== null) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        if (editor.isDestroyed || Date.now() < outlineScrollPausedUntilRef.current) return;
        const items = outlineItemsRef.current;
        if (items.length === 0) return;
        const nextActivePos = computeActivePos(items);
        if (nextActivePos !== outlineActivePosRef.current) {
          outlineActivePosRef.current = nextActivePos;
          void onOutlineChangeRef.current?.(JSON.stringify({ items, activePos: nextActivePos }));
        }
      });
    };

    const handleUpdate = () => syncOutline(false);
    syncOutline(true);
    editor.on("update", handleUpdate);
    scrollContainer?.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      editor.off("update", handleUpdate);
      scrollContainer?.removeEventListener("scroll", handleScroll);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, [editor, isViewer, onOutlineChangeRef, visualDiagram]);

  return { scrollToHeading };
}

export function useLocalTiptapSlashMenu({
  editor,
  insertImage,
  isViewer,
  locale,
  shellRef,
}: {
  editor: Editor | null;
  insertImage: () => Promise<void>;
  isViewer: boolean;
  locale: MobileEditorLocale;
  shellRef: RefObject<HTMLDivElement | null>;
}) {
  const [slashMenu, setSlashMenu] = useState<{ trigger: MobileSlashTrigger; top: number; placeAbove: boolean } | null>(null);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const dismissedSlashFromRef = useRef<number | null>(null);

  const slashItems = useMemo(
    () => (slashMenu ? filterMobileSlashCommands(slashMenu.trigger.query, locale) : []),
    [locale, slashMenu],
  );
  const slashMenuRef = useRef(slashMenu);
  slashMenuRef.current = slashMenu;
  const slashItemsRef = useRef(slashItems);
  slashItemsRef.current = slashItems;
  const slashSelectedIndexRef = useRef(slashSelectedIndex);
  slashSelectedIndexRef.current = slashSelectedIndex;
  const insertImageRef = useRef(insertImage);
  insertImageRef.current = insertImage;

  const runSlashCommand = useCallback((commandId: MobileSlashCommandId, overrideTrigger?: MobileSlashTrigger) => {
    const activeTrigger = overrideTrigger ?? slashMenuRef.current?.trigger;
    if (!editor || editor.isDestroyed || !activeTrigger) return;
    dismissedSlashFromRef.current = null;
    setSlashMenu(null);
    editor.chain().focus().deleteRange({ from: activeTrigger.from, to: activeTrigger.to }).run();
    if (commandId === "image") {
      void insertImageRef.current();
      return;
    }
    executeMobileBlockAction(editor, commandId);
  }, [editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || isViewer) {
      setSlashMenu(null);
      return;
    }

    const syncSlashMenu = () => {
      const trigger = getMobileSlashTrigger(editor.state);
      if (!trigger) {
        dismissedSlashFromRef.current = null;
        setSlashMenu(null);
        return;
      }
      if (dismissedSlashFromRef.current === trigger.from) {
        setSlashMenu(null);
        return;
      }
      const shellEl = shellRef.current;
      let top = 56;
      let placeAbove = false;
      if (shellEl) {
        try {
          const shellRect = shellEl.getBoundingClientRect();
          const coords = editor.view.coordsAtPos(trigger.to);
          const spaceBelow = shellRect.bottom - coords.bottom;
          const spaceAbove = coords.top - shellRect.top;
          if (spaceBelow < 210 && spaceAbove > spaceBelow) {
            placeAbove = true;
            top = Math.max(48, coords.top - shellRect.top - 8);
          } else {
            top = Math.min(Math.max(48, coords.bottom - shellRect.top + 6), Math.max(48, shellRect.height - 64));
          }
        } catch {
          top = 56;
        }
      }
      setSlashSelectedIndex(0);
      setSlashMenu({ trigger, top, placeAbove });
    };

    const handleDomKeyDown = (event: KeyboardEvent) => {
      const activeMenu = slashMenuRef.current;
      if (!activeMenu) return;
      const items = slashItemsRef.current;
      if (event.key === "Escape") {
        event.preventDefault();
        dismissedSlashFromRef.current = activeMenu.trigger.from;
        setSlashMenu(null);
        return;
      }
      if (items.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSlashSelectedIndex((index) => (index + 1) % items.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setSlashSelectedIndex((index) => (index - 1 + items.length) % items.length);
      } else if (event.key === "Enter") {
        event.preventDefault();
        const chosen = items[Math.min(slashSelectedIndexRef.current, items.length - 1)];
        if (chosen) {
          runSlashCommand(chosen.id, activeMenu.trigger);
        }
      }
    };

    const dom = editor.view.dom;
    syncSlashMenu();
    editor.on("selectionUpdate", syncSlashMenu);
    editor.on("transaction", syncSlashMenu);
    dom.addEventListener("keydown", handleDomKeyDown, true);
    return () => {
      editor.off("selectionUpdate", syncSlashMenu);
      editor.off("transaction", syncSlashMenu);
      dom.removeEventListener("keydown", handleDomKeyDown, true);
    };
  }, [editor, isViewer, runSlashCommand, shellRef]);

  return { slashMenu, slashItems, slashSelectedIndex, runSlashCommand };
}
