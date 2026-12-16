import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { DETAILS_RAIL_CLASS } from "@edgeever/shared";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export type DetailsRailTooltipAnchor = {
  left: number;
  top: number;
  width: number;
  height: number;
};

const TOOLTIP_ANCHOR_HEIGHT = 24;
const RAIL_EDGE_INSET = 8;

/**
 * Anchors the tooltip inside the visible slice of a potentially tall collapse
 * rail instead of centering on off-screen bounds.
 */
export const computeDetailsRailTooltipAnchor = (
  rect: { left: number; top: number; bottom: number; width: number; height: number },
  pointerY: number | null,
  viewportHeight: number,
): DetailsRailTooltipAnchor | null => {
  if (rect.width <= 0 || rect.height <= 0 || viewportHeight <= 0) return null;
  const visibleTop = Math.max(rect.top, 0);
  const visibleBottom = Math.min(rect.bottom, viewportHeight);
  if (visibleBottom <= visibleTop) return null;

  const minCenter = Math.min(visibleBottom, visibleTop + RAIL_EDGE_INSET);
  const maxCenter = Math.max(minCenter, visibleBottom - RAIL_EDGE_INSET);
  const targetY = pointerY !== null
    ? Math.min(Math.max(pointerY, minCenter), maxCenter)
    : (visibleTop + visibleBottom) / 2;

  return {
    left: rect.left,
    top: Math.max(0, Math.min(viewportHeight - TOOLTIP_ANCHOR_HEIGHT, targetY - TOOLTIP_ANCHOR_HEIGHT / 2)),
    width: rect.width,
    height: TOOLTIP_ANCHOR_HEIGHT,
  };
};

const findDetailsRail = (target: EventTarget | null): HTMLButtonElement | null => {
  if (!(target instanceof Element)) return null;
  const rail = target.closest(`button.${DETAILS_RAIL_CLASS}`);
  return rail instanceof HTMLButtonElement && !rail.hidden ? rail : null;
};

export const DetailsRailTooltip = ({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeRailRef = useRef<HTMLButtonElement | null>(null);
  const [anchor, setAnchor] = useState<DetailsRailTooltipAnchor | null>(null);

  const clearAnchor = useCallback(() => {
    activeRailRef.current = null;
    setAnchor(null);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const showForRail = (rail: HTMLButtonElement, pointerY: number | null) => {
      rail.setAttribute("aria-label", label);
      activeRailRef.current = rail;
      setAnchor(computeDetailsRailTooltipAnchor(
        rail.getBoundingClientRect(),
        pointerY,
        window.innerHeight,
      ));
    };

    const handlePointerOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const rail = findDetailsRail(event.target);
      if (!rail) return;
      showForRail(rail, event.clientY);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const rail = findDetailsRail(event.target);
      if (!rail || rail !== activeRailRef.current) return;
      setAnchor(computeDetailsRailTooltipAnchor(
        rail.getBoundingClientRect(),
        event.clientY,
        window.innerHeight,
      ));
    };

    const handlePointerOut = (event: PointerEvent) => {
      const rail = findDetailsRail(event.target);
      if (!rail) return;
      if (event.relatedTarget instanceof Node && rail.contains(event.relatedTarget)) return;
      clearAnchor();
    };

    const handleFocusIn = (event: FocusEvent) => {
      const rail = findDetailsRail(event.target);
      if (!rail) return;
      showForRail(rail, null);
    };

    const handleFocusOut = (event: FocusEvent) => {
      const rail = findDetailsRail(event.target);
      if (!rail) return;
      if (event.relatedTarget instanceof Node && rail.contains(event.relatedTarget)) return;
      clearAnchor();
    };

    const handleClick = (event: MouseEvent) => {
      if (findDetailsRail(event.target)) {
        clearAnchor();
      }
    };

    container.addEventListener("pointerover", handlePointerOver);
    container.addEventListener("pointermove", handlePointerMove);
    container.addEventListener("pointerout", handlePointerOut);
    container.addEventListener("focusin", handleFocusIn);
    container.addEventListener("focusout", handleFocusOut);
    container.addEventListener("click", handleClick, true);
    window.addEventListener("scroll", clearAnchor, true);

    return () => {
      container.removeEventListener("pointerover", handlePointerOver);
      container.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerout", handlePointerOut);
      container.removeEventListener("focusin", handleFocusIn);
      container.removeEventListener("focusout", handleFocusOut);
      container.removeEventListener("click", handleClick, true);
      window.removeEventListener("scroll", clearAnchor, true);
    };
  }, [clearAnchor, label]);

  return (
    <div ref={containerRef}>
      {children}
      <TooltipProvider delayDuration={0} skipDelayDuration={0}>
        <Tooltip open={Boolean(anchor)}>
          <TooltipTrigger asChild>
            <span
              aria-hidden="true"
              style={anchor
                ? {
                    position: "fixed",
                    left: anchor.left,
                    top: anchor.top,
                    width: anchor.width,
                    height: anchor.height,
                    pointerEvents: "none",
                  }
                : { display: "none" }}
            />
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            {label}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
};
