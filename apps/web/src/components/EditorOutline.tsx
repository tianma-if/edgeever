import { useCallback, useEffect, useMemo, useRef, useState, type Ref, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Transaction } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ListTree, Pin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { buildOutlineRailBars, buildOutlineTree, findActiveOutlineItem, isPointWithinHoverSafeZone, normalizeWheelDelta, type OutlineItem, type OutlineTreeItem } from "@/lib/editor-outline";
import { mapCollapsedOutlinePositions, readOutlineSnapshot, restoreOutlinePositions, writeOutlineSnapshot, type OutlineSnapshot } from "@/lib/editor-outline-state";
import { cn } from "@/lib/utils";
import { EDITOR_OUTLINE_WIDTH } from "@/lib/workspace-ui";

type EditorOutlineProps = {
  editor: Editor | null;
  memoId: string;
  editingMemoIdRef: RefObject<string | null>;
  scrollContainer: HTMLDivElement | null;
  // Non-scrolling slot at the editor pane's top-right. The collapsed rail and
  // hover popover portal here so they stay put while the note scrolls.
  collapsedAnchor: HTMLElement | null;
  collapsed: boolean;
  shortcutLabel: string;
  onCollapsedChange: (collapsed: boolean) => void;
  contentRef?: Ref<HTMLElement>;
};

const OUTLINE_INDENT = 12;
const HOVER_OPEN_DELAY_MS = 100;
const HOVER_CLOSE_DELAY_MS = 220;
const POPOVER_EXIT_MS = 180;
const COLLAPSE_HOVER_SUPPRESS_MS = 350;
const POPOVER_SAFE_ZONE_PADDING = { top: 12, right: 24, bottom: 12, left: 12 } as const;
const RAIL_SAFE_ZONE_PADDING = { top: 8, right: 16, bottom: 8, left: 0 } as const;
const RAIL_BAR_WIDTH_CLASSES = ["w-4", "w-3", "w-2"] as const;

const stripLeadingEmoji = (str: string): string => {
  const leadingEmojiRegex = /^(?:(?:[\u0030-\u0039#*]\uFE0F?\u20E3|\p{Extended_Pictographic}|[\u2460-\u24FF\u2600-\u27BF\u2B00-\u2BFF])[\uFE00-\uFE0F\u200D]*\s*)+/u;
  return str.replace(leadingEmojiRegex, "").trim() || str;
};

const getOutlineItems = (editor: Editor): OutlineItem[] => {
  const items: OutlineItem[] = [];

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "heading") {
      return;
    }

    const text = node.textContent.trim();
    // Keep empty headings in the identity snapshot: clearing a title before
    // retyping it must not discard its folding choice.
    items.push({ level: Number(node.attrs.level) || 1, pos, text });
  });

  return items;
};

const sameOutlineItems = (left: OutlineItem[], right: OutlineItem[]) =>
  left.length === right.length && left.every((item, index) => {
    const other = right[index];
    return other?.level === item.level && other.pos === item.pos && other.text === item.text;
  });

const resolveHeadingDomElement = (editor: Editor, pos: number): HTMLElement | null => {
  const domNode = editor.view.nodeDOM(pos);
  if (domNode instanceof HTMLElement) {
    return domNode;
  }
  try {
    const domAtPos = editor.view.domAtPos(pos);
    if (domAtPos.node instanceof HTMLElement) {
      return domAtPos.node;
    }
    if (domAtPos.node.parentElement instanceof HTMLElement) {
      return domAtPos.node.parentElement;
    }
  } catch {
    // ignore DOM resolution error
  }
  return null;
};

const expandClosedDetailsAncestors = (element: HTMLElement) => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.matches('[data-type="details"]:not(.is-open)')) {
      parent.querySelector<HTMLButtonElement>(":scope > button")?.click();
    }
  }
};

const scrollToOutlineHeading = (
  editor: Editor,
  item: OutlineItem,
  options: { focus?: boolean } = {},
) => {
  const domElement = resolveHeadingDomElement(editor, item.pos);
  if (domElement) {
    expandClosedDetailsAncestors(domElement);
  }

  if (options.focus !== false) {
    try {
      const maxPos = editor.state.doc.content.size;
      const targetPos = Math.min(item.pos + 1, maxPos);
      editor.commands.setTextSelection(targetPos);
      if (editor.view.dom instanceof HTMLElement) {
        editor.view.dom.focus({ preventScroll: true });
      }
    } catch {
      // ignore selection positioning error
    }
  }

  const targetElement = domElement?.isConnected ? domElement : resolveHeadingDomElement(editor, item.pos);
  if (targetElement) {
    const prefersReducedMotion = typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    targetElement.scrollIntoView({ behavior: prefersReducedMotion ? "instant" : "smooth", block: "start" });
  }
};

export const EditorOutline = ({ editor, memoId, editingMemoIdRef, scrollContainer, collapsedAnchor, collapsed, shortcutLabel, onCollapsedChange, contentRef }: EditorOutlineProps) => {
  const { t } = useTranslation();
  const [items, setItems] = useState<OutlineItem[]>([]);
  const [activePos, setActivePos] = useState<number | null>(null);
  const [collapsedPositions, setCollapsedPositions] = useState<Set<number>>(() => new Set());
  const [hoverPreviewOpen, setHoverPreviewOpen] = useState(false);
  const [popoverMounted, setPopoverMounted] = useState(false);
  const [popoverVisible, setPopoverVisible] = useState(false);
  const [railFocused, setRailFocused] = useState(false);
  const hoverPreviewOpenRef = useRef(false);
  hoverPreviewOpenRef.current = hoverPreviewOpen;
  const popoverMountedRef = useRef(false);
  popoverMountedRef.current = popoverMounted;
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingOpenGuardCleanupRef = useRef<(() => void) | null>(null);
  const enterFrameRef = useRef<number | null>(null);
  const enterFrame2Ref = useRef<number | null>(null);
  const suppressHoverUntilRef = useRef(0);
  const suppressExitReopenRef = useRef(false);
  const wasCollapsedRef = useRef(collapsed);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLButtonElement | null>(null);
  const previewNavRef = useRef<HTMLElement | null>(null);
  const scrollTrackingPausedUntilRef = useRef(0);
  const outlineRef = useRef<HTMLElement>(null);
  const tree = useMemo(() => buildOutlineTree(items), [items]);
  const railBars = useMemo(() => buildOutlineRailBars(tree, activePos), [tree, activePos]);

  const clearPendingOpenGuard = useCallback(() => {
    if (pendingOpenGuardCleanupRef.current) {
      pendingOpenGuardCleanupRef.current();
      pendingOpenGuardCleanupRef.current = null;
    }
  }, []);

  const clearHoverTimers = useCallback(() => {
    clearPendingOpenGuard();
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (unmountTimerRef.current) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    if (enterFrameRef.current !== null) {
      cancelAnimationFrame(enterFrameRef.current);
      enterFrameRef.current = null;
    }
    if (enterFrame2Ref.current !== null) {
      cancelAnimationFrame(enterFrame2Ref.current);
      enterFrame2Ref.current = null;
    }
  }, [clearPendingOpenGuard]);

  const openHoverPreview = useCallback(() => {
    clearHoverTimers();
    suppressExitReopenRef.current = false;
    setHoverPreviewOpen(true);
    if (popoverMountedRef.current) {
      setPopoverVisible(true);
      return;
    }
    setPopoverMounted(true);
    setPopoverVisible(false);
    enterFrameRef.current = requestAnimationFrame(() => {
      enterFrameRef.current = null;
      enterFrame2Ref.current = requestAnimationFrame(() => {
        enterFrame2Ref.current = null;
        if (hoverPreviewOpenRef.current) {
          setPopoverVisible(true);
        }
      });
    });
  }, [clearHoverTimers]);

  const closeHoverPreview = useCallback((options?: { immediate?: boolean; suppressReopen?: boolean }) => {
    clearHoverTimers();
    suppressExitReopenRef.current = Boolean(options?.suppressReopen);
    setHoverPreviewOpen(false);
    setPopoverVisible(false);
    if (options?.immediate || !popoverMountedRef.current) {
      suppressExitReopenRef.current = false;
      setPopoverMounted(false);
      return;
    }
    unmountTimerRef.current = setTimeout(() => {
      unmountTimerRef.current = null;
      suppressExitReopenRef.current = false;
      if (!hoverPreviewOpenRef.current) {
        setPopoverMounted(false);
      }
    }, POPOVER_EXIT_MS);
  }, [clearHoverTimers]);

  const scheduleHoverOpen = useCallback((pointerType: string) => {
    if (!collapsed || pointerType === "touch") return;
    if (Date.now() < suppressHoverUntilRef.current) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (unmountTimerRef.current) {
      if (suppressExitReopenRef.current) return;
      // Catching the popover mid-exit should smoothly reverse it back open immediately.
      openHoverPreview();
      return;
    }
    if (hoverPreviewOpenRef.current || openTimerRef.current) return;
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      openHoverPreview();
    }, HOVER_OPEN_DELAY_MS);
  }, [collapsed, openHoverPreview]);

  const scheduleHoverClose = useCallback((pointerType: string) => {
    if (pointerType === "touch") return;
    clearPendingOpenGuard();
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (!hoverPreviewOpenRef.current || closeTimerRef.current) return;
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      closeHoverPreview();
    }, HOVER_CLOSE_DELAY_MS);
  }, [clearPendingOpenGuard, closeHoverPreview]);

  useEffect(() => {
    if (!wasCollapsedRef.current && collapsed) {
      suppressHoverUntilRef.current = Date.now() + COLLAPSE_HOVER_SUPPRESS_MS;
    }
    wasCollapsedRef.current = collapsed;
    clearHoverTimers();
    setHoverPreviewOpen(false);
    setPopoverVisible(false);
    setPopoverMounted(false);
    setRailFocused(false);
  }, [collapsed, clearHoverTimers]);

  useEffect(() => clearHoverTimers, [clearHoverTimers]);

  useEffect(() => {
    if (items.length === 0) {
      closeHoverPreview({ immediate: true });
    }
  }, [items.length, closeHoverPreview]);

  useEffect(() => {
    if (!hoverPreviewOpen || !popoverMounted) return;

    const nav = previewNavRef.current;
    const activeRow = nav?.querySelector<HTMLElement>('[aria-current="location"]');
    if (nav && activeRow) {
      const navRect = nav.getBoundingClientRect();
      const rowRect = activeRow.getBoundingClientRect();
      if (rowRect.top < navRect.top || rowRect.bottom > navRect.bottom) {
        nav.scrollTop += (rowRect.top - navRect.top) - (nav.clientHeight - rowRect.height) / 2;
      }
    }
  }, [hoverPreviewOpen, popoverMounted]);

  useEffect(() => {
    if (!popoverMounted) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeHoverPreview({ suppressReopen: true });
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && popoverRef.current?.contains(target)) {
        return;
      }
      closeHoverPreview({ suppressReopen: true });
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const target = event.target;
      const insidePopover = target instanceof Node && Boolean(popoverRef.current?.contains(target));
      const insideTooltip = target instanceof Element && Boolean(target.closest("[data-radix-popper-content-wrapper]"));
      const popoverRect = popoverRef.current?.getBoundingClientRect();
      const insideSafeZone = popoverRect
        ? isPointWithinHoverSafeZone(
          { x: event.clientX, y: event.clientY },
          popoverRect,
          POPOVER_SAFE_ZONE_PADDING,
        )
        : false;
      const railRect = railRef.current?.getBoundingClientRect();
      const insideRail = railRect
        ? isPointWithinHoverSafeZone(
          { x: event.clientX, y: event.clientY },
          railRect,
          RAIL_SAFE_ZONE_PADDING,
        )
        : false;

      if (insidePopover || insideTooltip || insideSafeZone || insideRail) {
        if (closeTimerRef.current) {
          clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
        }
        if (!hoverPreviewOpenRef.current && !suppressExitReopenRef.current && Date.now() >= suppressHoverUntilRef.current) {
          openHoverPreview();
        }
        return;
      }
      suppressExitReopenRef.current = false;
      scheduleHoverClose(event.pointerType);
    };

    const handleWindowLeave = () => {
      scheduleHoverClose("mouse");
    };

    const handleWindowBlur = () => {
      closeHoverPreview({ immediate: true });
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.documentElement.addEventListener("mouseleave", handleWindowLeave);
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointermove", handlePointerMove);
      document.documentElement.removeEventListener("mouseleave", handleWindowLeave);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [popoverMounted, openHoverPreview, closeHoverPreview, scheduleHoverClose]);

  const snapshotRef = useRef<OutlineSnapshot>({ items: [], collapsed: [] });
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      writeOutlineSnapshot(memoId, snapshotRef.current);
      saveTimerRef.current = null;
    }, 250);
  }, [memoId]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || editingMemoIdRef.current !== memoId) return;
    const initialItems = getOutlineItems(editor);
    const initialCollapsed = restoreOutlinePositions(readOutlineSnapshot(memoId), initialItems);
    snapshotRef.current = { items: initialItems, collapsed: [...initialCollapsed] };
    setItems(initialItems.filter((item) => item.text));
    setCollapsedPositions(initialCollapsed);

    const refresh = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged || editingMemoIdRef.current !== memoId || editor.isDestroyed) return;
      const nextItems = getOutlineItems(editor);
      const previous = snapshotRef.current;
      // Draft hydration, source-mode edits and remote refreshes may replace the
      // entire document. Transaction positions cannot identify headings then.
      const replacesDocument = transaction.mapping.maps.some((map) => {
        let replaces = false;
        map.forEach((from, to) => { if (from === 0 && to >= transaction.before.content.size) replaces = true; });
        return replaces;
      });
      const nextCollapsed = replacesDocument
        ? restoreOutlinePositions(previous, nextItems)
        : mapCollapsedOutlinePositions(new Set(previous.collapsed), transaction.mapping, nextItems);
      snapshotRef.current = { items: nextItems, collapsed: [...nextCollapsed] };
      const visibleItems = nextItems.filter((item) => item.text);
      setItems((current) => sameOutlineItems(current, visibleItems) ? current : visibleItems);
      setCollapsedPositions(nextCollapsed);
      save();
    };
    const flush = () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      writeOutlineSnapshot(memoId, snapshotRef.current);
    };
    editor.on("transaction", refresh);
    window.addEventListener("pagehide", flush);
    return () => {
      editor.off("transaction", refresh);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [editor, memoId, editingMemoIdRef, save]);

  const changeCollapsedPositions = (next: Set<number>) => {
    snapshotRef.current = { ...snapshotRef.current, collapsed: [...next] };
    setCollapsedPositions(next);
    writeOutlineSnapshot(memoId, snapshotRef.current);
  };

  const updateActiveItem = useCallback(() => {
    if (!editor || editor.isDestroyed || items.length === 0) {
      setActivePos(null);
      return;
    }

    const selectionPos = editor.state.selection.from;
    const activeItem = items.reduce<OutlineItem | null>((current, item) => (
      item.pos <= selectionPos ? item : current
    ), null);

    const nextActivePos = activeItem?.pos ?? items[0]?.pos ?? null;
    setActivePos((currentActivePos) => (currentActivePos === nextActivePos ? currentActivePos : nextActivePos));
  }, [editor, items]);

  useEffect(() => {
    if (!editor) {
      return;
    }

    editor.on("selectionUpdate", updateActiveItem);
    return () => {
      editor.off("selectionUpdate", updateActiveItem);
    };
  }, [editor, updateActiveItem]);

  useEffect(() => {
    updateActiveItem();
  }, [updateActiveItem]);

  useEffect(() => {
    if (activePos === null || (collapsed && !hoverPreviewOpen)) return;
    const outline = collapsed ? previewNavRef.current : outlineRef.current;
    const item = outline?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!outline || !item) return;

    const outlineRect = outline.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < outlineRect.top) outline.scrollTop -= outlineRect.top - itemRect.top;
    else if (itemRect.bottom > outlineRect.bottom) outline.scrollTop += itemRect.bottom - outlineRect.bottom;
  }, [activePos, collapsed, hoverPreviewOpen, items]);

  useEffect(() => {
    if (!scrollContainer || items.length === 0) {
      return;
    }

    const headingElements: Array<HTMLElement | null> = Array.from({ length: items.length }, () => null);
    const getHeadingTop = (item: OutlineItem, index: number): number | null => {
      let element = headingElements[index];
      if (!element || !element.isConnected) {
        const domNode = editor && !editor.isDestroyed ? editor.view.nodeDOM(item.pos) : null;
        element = domNode instanceof HTMLElement ? domNode : null;
        headingElements[index] = element;
      }
      if (!element || element.getClientRects().length === 0) {
        return null;
      }
      return element.getBoundingClientRect().top;
    };

    let frameId: number | null = null;
    const updateFromScroll = () => {
      frameId = null;
      if (Date.now() < scrollTrackingPausedUntilRef.current) {
        return;
      }

      const threshold = scrollContainer.getBoundingClientRect().top + 96;
      const activeItem = findActiveOutlineItem(items, getHeadingTop, threshold);

      if (activeItem) {
        const nextActivePos = activeItem.pos;
        setActivePos((currentActivePos) => (currentActivePos === nextActivePos ? currentActivePos : nextActivePos));
      }
    };

    const scheduleUpdateFromScroll = () => {
      if (frameId !== null) return;
      frameId = requestAnimationFrame(updateFromScroll);
    };

    scrollContainer.addEventListener("scroll", scheduleUpdateFromScroll, { passive: true });
    updateFromScroll();
    return () => {
      scrollContainer.removeEventListener("scroll", scheduleUpdateFromScroll);
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [editor, items, scrollContainer]);

  const jumpToHeading = (item: OutlineItem) => {
    if (!editor || editor.isDestroyed) {
      return;
    }

    // Keep the clicked heading active while smooth scrolling. Without this
    // guard, intermediate scroll positions can briefly reactivate an earlier
    // heading and make two rows appear selected (active + hovered).
    scrollTrackingPausedUntilRef.current = Date.now() + 800;
    setActivePos(item.pos);
    scrollToOutlineHeading(editor, item, { focus: true });
  };

  const toggleItem = (pos: number) => {
    const next = new Set(snapshotRef.current.collapsed);
    if (next.has(pos)) next.delete(pos);
    else next.add(pos);
    changeCollapsedPositions(next);
  };

  const parentPositions = useMemo(() => {
    const positions: number[] = [];
    const visit = (nodes: OutlineTreeItem[]) => nodes.forEach((node) => {
      if (node.children.length) positions.push(node.pos);
      visit(node.children);
    });
    visit(tree);
    return positions;
  }, [tree]);

  const renderItems = (treeItems: OutlineTreeItem[], depth = 0) => (
    <ol className={cn("space-y-0.5", depth > 0 && "py-0.5")}>
      {treeItems.map((item) => {
        const isActive = activePos === item.pos;
        const hasChildren = item.children.length > 0;
        const itemCollapsed = collapsedPositions.has(item.pos);
        const displayText = stripLeadingEmoji(item.text);
        const toggleLabel = t(itemCollapsed ? "editor.expandOutlineHeading" : "editor.collapseOutlineHeading", { name: item.text });

        return (
          <li key={item.pos}>
            <div
              className={cn(
                "relative group flex min-h-8 items-center rounded-[6px] pr-2 text-[12px] leading-5 transition-colors duration-150",
                isActive
                  ? "bg-slate-100 text-slate-900"
                  : "text-slate-700 hover:bg-slate-50/70 hover:text-slate-900"
              )}
              style={{ paddingLeft: depth * OUTLINE_INDENT }}
            >
              {hasChildren ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                      onClick={() => toggleItem(item.pos)}
                      aria-label={toggleLabel}
                      aria-expanded={!itemCollapsed}
                    >
                      {itemCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">{toggleLabel}</TooltipContent>
                </Tooltip>
              ) : (
                <span className="h-7 w-6 shrink-0" aria-hidden="true" />
              )}

              <button
                type="button"
                className="min-w-0 flex-1 truncate py-1 text-left font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                onClick={() => jumpToHeading(item)}
                aria-current={isActive ? "location" : undefined}
              >
                {displayText}
              </button>
            </div>

            {hasChildren && !itemCollapsed && (
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 border-l border-slate-200/90"
                  style={{ left: `calc(${depth * OUTLINE_INDENT}px + 0.75rem)` }}
                />
                {renderItems(item.children, depth + 1)}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );

  if (items.length === 0) {
    return null;
  }

  const outlineToggleLabel = `${t(collapsed ? "editor.showOutline" : "editor.hideOutline")} (${shortcutLabel})`;

  const handlePinOutline = () => {
    closeHoverPreview({ immediate: true });
    onCollapsedChange(false);
  };

  const renderBulkFoldControls = () => (
    parentPositions.length > 0 ? (
      <div className="flex shrink-0 items-center gap-0.5">
        {([
          ["editor.collapseAllOutline", ChevronsDownUp, true],
          ["editor.expandAllOutline", ChevronsUpDown, false],
        ] as const).map(([label, Icon, collapseAll]) => (
          <Tooltip key={label}>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:opacity-40"
                aria-label={t(label)}
                disabled={collapseAll ? parentPositions.every((pos) => collapsedPositions.has(pos)) : collapsedPositions.size === 0}
                onClick={() => changeCollapsedPositions(new Set(collapseAll ? parentPositions : []))}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{t(label)}</TooltipContent>
          </Tooltip>
        ))}
      </div>
    ) : null
  );

  const outline = (
    <TooltipProvider delayDuration={350} skipDelayDuration={100}>
      {collapsed ? (
        <aside
          className="pointer-events-none relative flex h-full max-h-full select-none flex-col items-end before:min-h-0 before:flex-1 before:content-[''] after:min-h-0 after:flex-[2.5] after:content-['']"
          aria-label={t("editor.outline")}
          data-editor-outline="collapsed"
          data-editor-outline-preview={hoverPreviewOpen ? "open" : "closed"}
        >
          <Tooltip open={railFocused && !hoverPreviewOpen}>
            <TooltipTrigger asChild>
              <button
                ref={railRef}
                type="button"
                className={cn(
                  "group flex max-h-full min-h-48 flex-col items-end justify-center gap-3 overflow-hidden rounded-xl py-4 pl-0.5 pr-2.5 transition-[opacity,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 motion-reduce:transition-none",
                  popoverVisible
                    ? "pointer-events-none translate-x-1 opacity-0"
                    : "pointer-events-auto translate-x-0 opacity-100"
                )}
                onPointerEnter={(event) => {
                  clearPendingOpenGuard();
                  scheduleHoverOpen(event.pointerType);
                }}
                onPointerMove={(event) => {
                  clearPendingOpenGuard();
                  scheduleHoverOpen(event.pointerType);
                }}
                onPointerLeave={(event) => {
                  if (hoverPreviewOpenRef.current) return;
                  if (event.pointerType !== "touch" && openTimerRef.current) {
                    const railRect = railRef.current?.getBoundingClientRect();
                    const insideRightBridge = railRect
                      ? isPointWithinHoverSafeZone(
                        { x: event.clientX, y: event.clientY },
                        railRect,
                        RAIL_SAFE_ZONE_PADDING,
                      )
                      : false;
                    if (insideRightBridge) {
                      if (!pendingOpenGuardCleanupRef.current) {
                        const cancelIfOutside = (moveEvent: PointerEvent) => {
                          const currentRailRect = railRef.current?.getBoundingClientRect();
                          if (
                            !currentRailRect
                            || !isPointWithinHoverSafeZone(
                              { x: moveEvent.clientX, y: moveEvent.clientY },
                              currentRailRect,
                              RAIL_SAFE_ZONE_PADDING,
                            )
                          ) {
                            scheduleHoverClose(moveEvent.pointerType);
                          }
                        };
                        const cancelPendingOpen = () => {
                          scheduleHoverClose("mouse");
                        };
                        document.addEventListener("pointermove", cancelIfOutside, { passive: true });
                        document.addEventListener("pointerdown", cancelPendingOpen, true);
                        document.documentElement.addEventListener("mouseleave", cancelPendingOpen);
                        window.addEventListener("blur", cancelPendingOpen);
                        pendingOpenGuardCleanupRef.current = () => {
                          document.removeEventListener("pointermove", cancelIfOutside);
                          document.removeEventListener("pointerdown", cancelPendingOpen, true);
                          document.documentElement.removeEventListener("mouseleave", cancelPendingOpen);
                          window.removeEventListener("blur", cancelPendingOpen);
                        };
                      }
                      return;
                    }
                  }
                  scheduleHoverClose(event.pointerType);
                }}
                onFocus={(event) => setRailFocused(event.currentTarget.matches(":focus-visible"))}
                onBlur={() => setRailFocused(false)}
                onWheel={(event) => {
                  if (!scrollContainer || popoverVisible) return;
                  const deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, scrollContainer.clientHeight);
                  const deltaX = normalizeWheelDelta(event.deltaX, event.deltaMode, scrollContainer.clientWidth);
                  if (deltaY !== 0) scrollContainer.scrollTop += deltaY;
                  if (deltaX !== 0) scrollContainer.scrollLeft += deltaX;
                }}
                onClick={handlePinOutline}
                aria-expanded={false}
                aria-hidden={popoverVisible || undefined}
                tabIndex={popoverVisible ? -1 : undefined}
                aria-label={outlineToggleLabel}
                data-editor-outline-rail=""
              >
                {railBars.map((bar) => (
                  <span
                    key={bar.key}
                    aria-hidden="true"
                    data-active={bar.active ? "true" : undefined}
                    className={cn(
                      "block h-[2px] shrink-0 rounded-full transition-[background-color,transform] duration-150",
                      RAIL_BAR_WIDTH_CLASSES[bar.depth] ?? "w-2",
                      bar.active
                        ? "bg-slate-900"
                        : "bg-slate-300/85 group-hover:bg-slate-400"
                    )}
                  />
                ))}
              </button>
            </TooltipTrigger>
            <TooltipContent side="left">{outlineToggleLabel}</TooltipContent>
          </Tooltip>

          {popoverMounted && (
            <div className="pointer-events-none absolute inset-y-0 right-3 flex flex-col items-end before:min-h-0 before:flex-1 before:content-[''] after:min-h-0 after:flex-[2.5] after:content-['']">
              <div
                ref={popoverRef}
                className={cn(
                  "flex min-h-0 max-h-full flex-col overflow-hidden rounded-xl border border-border/90 bg-popover/95 p-3 shadow-[0_12px_36px_rgba(15,23,42,0.14),0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur-md",
                  "origin-right transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] motion-reduce:transition-none motion-reduce:transform-none",
                  popoverVisible
                    ? "pointer-events-auto translate-x-0 scale-100 opacity-100"
                    : "pointer-events-none translate-x-2.5 scale-[0.97] opacity-0",
                )}
                style={{ width: EDITOR_OUTLINE_WIDTH }}
                data-editor-outline-popover=""
                data-state={popoverVisible ? "open" : "closed"}
                onPointerEnter={(event) => scheduleHoverOpen(event.pointerType)}
                onPointerMove={(event) => scheduleHoverOpen(event.pointerType)}
                onPointerLeave={(event) => scheduleHoverClose(event.pointerType)}
              >
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="group flex items-center gap-1.5 rounded-sm text-left text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                        onClick={handlePinOutline}
                        aria-expanded={false}
                        aria-label={outlineToggleLabel}
                      >
                        <span>{t("editor.outline")}</span>
                        <Pin className="h-3 w-3 text-slate-400 transition-colors group-hover:text-slate-600" aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left">{outlineToggleLabel}</TooltipContent>
                  </Tooltip>
                  {renderBulkFoldControls()}
                </div>

                <nav
                  ref={previewNavRef}
                  className="min-h-0 flex-1 overflow-y-auto pr-1"
                  aria-label={t("editor.outline")}
                >
                  {renderItems(tree)}
                </nav>
              </div>
            </div>
          )}
        </aside>
      ) : (
        <aside
          ref={outlineRef}
          className="sticky top-6 h-fit max-h-[calc(100vh-8rem)] shrink-0 select-none overflow-x-hidden overflow-y-auto pt-2 pb-16"
          style={{ width: EDITOR_OUTLINE_WIDTH }}
          aria-label={t("editor.outline")}
          data-editor-outline="expanded"
        >
          <div className="mb-3 flex justify-between px-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="group flex items-center gap-1.5 rounded-sm text-left text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                  onClick={() => onCollapsedChange(true)}
                  aria-expanded={true}
                  aria-label={outlineToggleLabel}
                >
                  <span>{t("editor.outline")}</span>
                  <ChevronDown className="h-3 w-3 text-slate-400 transition-transform duration-200 group-hover:text-slate-600" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left">{outlineToggleLabel}</TooltipContent>
            </Tooltip>
            {renderBulkFoldControls()}
          </div>

          <nav ref={contentRef} className="pr-2" aria-label={t("editor.outline")}>
            {renderItems(tree)}
          </nav>
        </aside>
      )}
    </TooltipProvider>
  );

  // Absolute inside the note scroller is tied to the document top, so the
  // button scrolls away. The anchor sits on the pane and does not scroll.
  if (collapsed) {
    return collapsedAnchor ? createPortal(outline, collapsedAnchor) : null;
  }

  return outline;
};

type EditorOutlineDrawerProps = {
  editor: Editor | null;
  memoId: string;
  editingMemoIdRef: RefObject<string | null>;
  scrollContainer: HTMLDivElement | null;
};

export const EditorOutlineDrawer = ({
  editor,
  memoId,
  editingMemoIdRef,
  scrollContainer,
}: EditorOutlineDrawerProps) => {
  const { t } = useTranslation();
  const [items, setItems] = useState<OutlineItem[]>([]);
  const [activePos, setActivePos] = useState<number | null>(null);
  const [collapsedPositions, setCollapsedPositions] = useState<Set<number>>(() => new Set());
  const [open, setOpen] = useState(false);
  const drawerNavRef = useRef<HTMLElement | null>(null);
  const pendingJumpRef = useRef<OutlineItem | null>(null);
  const scrollTrackingPausedUntilRef = useRef(0);
  const snapshotRef = useRef<OutlineSnapshot>({ items: [], collapsed: [] });
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tree = useMemo(() => buildOutlineTree(items), [items]);

  const save = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      writeOutlineSnapshot(memoId, snapshotRef.current);
      saveTimerRef.current = null;
    }, 250);
  }, [memoId]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || editingMemoIdRef.current !== memoId) return;
    const initialItems = getOutlineItems(editor);
    const initialCollapsed = restoreOutlinePositions(readOutlineSnapshot(memoId), initialItems);
    snapshotRef.current = { items: initialItems, collapsed: [...initialCollapsed] };
    setItems(initialItems.filter((item) => item.text));
    setCollapsedPositions(initialCollapsed);

    const refresh = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged || editingMemoIdRef.current !== memoId || editor.isDestroyed) return;
      const nextItems = getOutlineItems(editor);
      const previous = snapshotRef.current;
      const replacesDocument = transaction.mapping.maps.some((map) => {
        let replaces = false;
        map.forEach((from, to) => { if (from === 0 && to >= transaction.before.content.size) replaces = true; });
        return replaces;
      });
      const nextCollapsed = replacesDocument
        ? restoreOutlinePositions(previous, nextItems)
        : mapCollapsedOutlinePositions(new Set(previous.collapsed), transaction.mapping, nextItems);
      snapshotRef.current = { items: nextItems, collapsed: [...nextCollapsed] };
      const visibleItems = nextItems.filter((item) => item.text);
      setItems((current) => sameOutlineItems(current, visibleItems) ? current : visibleItems);
      setCollapsedPositions(nextCollapsed);
      save();
    };
    const flush = () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      writeOutlineSnapshot(memoId, snapshotRef.current);
    };
    editor.on("transaction", refresh);
    window.addEventListener("pagehide", flush);
    return () => {
      editor.off("transaction", refresh);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [editor, memoId, editingMemoIdRef, save]);

  useEffect(() => {
    if (!scrollContainer || items.length === 0) {
      setActivePos(null);
      return;
    }

    const headingElements: Array<HTMLElement | null> = Array.from({ length: items.length }, () => null);
    const getHeadingTop = (item: OutlineItem, index: number): number | null => {
      let element = headingElements[index];
      if (!element || !element.isConnected) {
        const domNode = editor && !editor.isDestroyed ? editor.view.nodeDOM(item.pos) : null;
        element = domNode instanceof HTMLElement ? domNode : null;
        headingElements[index] = element;
      }
      if (!element || element.getClientRects().length === 0) {
        return null;
      }
      return element.getBoundingClientRect().top;
    };

    let frameId: number | null = null;
    const updateFromScroll = () => {
      frameId = null;
      if (Date.now() < scrollTrackingPausedUntilRef.current) return;
      const threshold = scrollContainer.getBoundingClientRect().top + 96;
      const activeItem = findActiveOutlineItem(items, getHeadingTop, threshold) ?? items[0] ?? null;
      const nextActivePos = activeItem?.pos ?? null;
      setActivePos((current) => (current === nextActivePos ? current : nextActivePos));
    };

    const scheduleUpdateFromScroll = () => {
      if (frameId !== null) return;
      frameId = requestAnimationFrame(updateFromScroll);
    };

    scrollContainer.addEventListener("scroll", scheduleUpdateFromScroll, { passive: true });
    updateFromScroll();
    return () => {
      scrollContainer.removeEventListener("scroll", scheduleUpdateFromScroll);
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [editor, items, scrollContainer]);

  useEffect(() => {
    if (!open || activePos === null) return;
    const frameId = requestAnimationFrame(() => {
      const nav = drawerNavRef.current;
      const item = nav?.querySelector<HTMLElement>('[aria-current="location"]');
      if (!nav || !item) return;
      const navRect = nav.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      if (itemRect.top < navRect.top) nav.scrollTop -= navRect.top - itemRect.top;
      else if (itemRect.bottom > navRect.bottom) nav.scrollTop += itemRect.bottom - navRect.bottom;
    });
    return () => cancelAnimationFrame(frameId);
  }, [open, activePos]);

  const changeCollapsedPositions = (next: Set<number>) => {
    snapshotRef.current = { ...snapshotRef.current, collapsed: [...next] };
    setCollapsedPositions(next);
    writeOutlineSnapshot(memoId, snapshotRef.current);
  };

  const toggleItem = (pos: number) => {
    const next = new Set(snapshotRef.current.collapsed);
    if (next.has(pos)) next.delete(pos);
    else next.add(pos);
    changeCollapsedPositions(next);
  };

  const parentPositions = useMemo(() => {
    const positions: number[] = [];
    const visit = (nodes: OutlineTreeItem[]) => nodes.forEach((node) => {
      if (node.children.length) positions.push(node.pos);
      visit(node.children);
    });
    visit(tree);
    return positions;
  }, [tree]);

  if (items.length === 0) {
    return null;
  }

  const executePendingJump = (item: OutlineItem) => {
    if (!editor || editor.isDestroyed) return;
    scrollTrackingPausedUntilRef.current = Date.now() + 800;
    setActivePos(item.pos);
    // Avoid grabbing focus in mobile read-only mode so the virtual keyboard stays closed.
    scrollToOutlineHeading(editor, item, { focus: editor.isEditable });
  };

  const renderItems = (treeItems: OutlineTreeItem[], depth = 0) => (
    <ol className={cn("space-y-0.5", depth > 0 && "py-0.5")}>
      {treeItems.map((item) => {
        const isActive = activePos === item.pos;
        const hasChildren = item.children.length > 0;
        const itemCollapsed = collapsedPositions.has(item.pos);
        const displayText = stripLeadingEmoji(item.text);
        const toggleLabel = t(itemCollapsed ? "editor.expandOutlineHeading" : "editor.collapseOutlineHeading", { name: item.text });

        return (
          <li key={item.pos}>
            <div
              className={cn(
                "relative flex min-h-9 items-center rounded-md pr-2 text-sm leading-5 transition-colors duration-150",
                isActive
                  ? "bg-slate-100 text-slate-950"
                  : "text-slate-700 hover:bg-slate-50 hover:text-slate-950",
              )}
              style={{ paddingLeft: depth * OUTLINE_INDENT }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  className="flex h-8 w-7 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                  onClick={() => toggleItem(item.pos)}
                  aria-label={toggleLabel}
                  aria-expanded={!itemCollapsed}
                >
                  {itemCollapsed ? (
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span className="h-8 w-7 shrink-0" aria-hidden="true" />
              )}

              <button
                type="button"
                className="min-w-0 flex-1 py-1.5 text-left font-medium wrap-anywhere focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                onClick={() => {
                  pendingJumpRef.current = item;
                  setOpen(false);
                }}
                aria-current={isActive ? "location" : undefined}
              >
                {displayText}
              </button>
            </div>

            {hasChildren && !itemCollapsed && (
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 border-l border-slate-200/90"
                  style={{ left: `calc(${depth * OUTLINE_INDENT}px + 0.875rem)` }}
                />
                {renderItems(item.children, depth + 1)}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );

  return (
    <Drawer open={open} onOpenChange={setOpen} shouldScaleBackground={false}>
      <IconTooltip label={t("editor.outline")}>
        <DrawerTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-slate-500 hover:text-slate-950"
            aria-label={t("editor.outline")}
            data-editor-outline-trigger="drawer"
          >
            <ListTree className="h-4 w-4" aria-hidden="true" />
          </Button>
        </DrawerTrigger>
      </IconTooltip>
      <DrawerContent
        data-editor-outline="drawer"
        onCloseAutoFocus={(event) => {
          const target = pendingJumpRef.current;
          pendingJumpRef.current = null;
          if (!target) return;
          event.preventDefault();
          // Mobile Safari restores the pre-drawer scroll position on close.
          requestAnimationFrame(() => executePendingJump(target));
        }}
      >
        <DrawerHeader className="flex flex-row items-center justify-between gap-2 pb-2 text-left">
          <DrawerTitle>{t("editor.outline")}</DrawerTitle>
          {parentPositions.length > 0 ? (
            <TooltipProvider delayDuration={350} skipDelayDuration={100}>
              <div className="flex shrink-0 items-center gap-0.5">
                {([
                  ["editor.collapseAllOutline", ChevronsDownUp, true],
                  ["editor.expandAllOutline", ChevronsUpDown, false],
                ] as const).map(([label, Icon, collapseAll]) => (
                  <Tooltip key={label}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:opacity-40"
                        aria-label={t(label)}
                        disabled={collapseAll ? parentPositions.every((pos) => collapsedPositions.has(pos)) : collapsedPositions.size === 0}
                        onClick={() => changeCollapsedPositions(new Set(collapseAll ? parentPositions : []))}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{t(label)}</TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </TooltipProvider>
          ) : null}
        </DrawerHeader>
        <nav
          ref={drawerNavRef}
          className="max-h-[65dvh] overflow-y-auto px-4 pb-6 select-none"
          aria-label={t("editor.outline")}
        >
          {renderItems(tree)}
        </nav>
      </DrawerContent>
    </Drawer>
  );
};
