import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { isPointWithinHoverSafeZone } from "@/lib/editor-outline";

const HOVER_OPEN_DELAY_MS = 100;
const HOVER_CLOSE_DELAY_MS = 220;
const POPOVER_EXIT_MS = 180;
const COLLAPSE_HOVER_SUPPRESS_MS = 350;
const POPOVER_SAFE_ZONE_PADDING = { top: 12, right: 24, bottom: 12, left: 12 } as const;
export const RAIL_SAFE_ZONE_PADDING = { top: 8, right: 16, bottom: 8, left: 0 } as const;

export function useOutlineHoverPreview({
  collapsed,
  hasItems,
}: {
  collapsed: boolean;
  hasItems: boolean;
}) {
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

  const handleRailPointerLeave = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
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
  }, [scheduleHoverClose]);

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
    if (!hasItems) {
      closeHoverPreview({ immediate: true });
    }
  }, [hasItems, closeHoverPreview]);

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

  return {
    hoverPreviewOpen,
    popoverMounted,
    popoverVisible,
    railFocused,
    setRailFocused,
    popoverRef,
    railRef,
    previewNavRef,
    clearPendingOpenGuard,
    closeHoverPreview,
    scheduleHoverOpen,
    scheduleHoverClose,
    handleRailPointerLeave,
  };
}
