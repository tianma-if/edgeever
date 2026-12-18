import type { Graph } from "@antv/x6";
import {
  mindMapImageNaturalSize,
  mindMapNodeImageBox,
  resizedMindMapImageDisplaySize,
  sizedMindMapImageBox,
  type MindMapNodeImage,
} from "@edgeever/shared";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Point = { x: number; y: number };
type Box = { left: number; top: number; width: number; height: number };
type Drag = { pointerId: number; start: Point; initial: number };

export function MindMapImageResizeHandle({
  graph, nodeId, image, surface, label, clientToLocal, onCommit,
}: {
  graph: Graph;
  nodeId: string;
  image: MindMapNodeImage;
  surface: HTMLElement;
  label: string;
  clientToLocal: (graph: Graph, point: Point) => Point;
  onCommit: (size: number) => void;
}) {
  const [anchor, setAnchor] = useState<Box | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const drag = useRef<Drag | null>(null);
  const natural = mindMapImageNaturalSize(image);
  const box = mindMapNodeImageBox(image);
  const resource = image.imageResourceId;
  const authoredSize = image.imageDisplaySize;
  const nodeWidth = box?.width;
  const nodeHeight = box?.height;

  useLayoutEffect(() => {
    let frame = 0;
    const update = () => {
      const cell = graph.getCellById(nodeId);
      const element = cell && graph.findViewByCell(cell)?.container.querySelector("image[data-mind-map-image]");
      if (!element) {
        setAnchor(null);
        return;
      }
      const outer = surface.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      const next = { left: rect.left - outer.left, top: rect.top - outer.top, width: rect.width, height: rect.height };
      const x = next.left + next.width;
      const y = next.top + next.height;
      // The handle must not escape the canvas when its node scrolls away.
      const visible = rect.width > 0 && rect.height > 0 && x >= 0 && y >= 0 && x <= outer.width && y <= outer.height;
      setAnchor((previous) => !visible && !drag.current ? null
        : previous?.left === next.left && previous.top === next.top
          && previous.width === next.width && previous.height === next.height ? previous : next);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    graph.on("scale", schedule);
    graph.on("translate", schedule);
    graph.on("model:updated", schedule);
    surface.addEventListener("scroll", schedule, true);
    const observer = new ResizeObserver(schedule);
    observer.observe(surface);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      graph.off("scale", schedule);
      graph.off("translate", schedule);
      graph.off("model:updated", schedule);
      surface.removeEventListener("scroll", schedule, true);
    };
  }, [graph, nodeId, surface, resource, authoredSize, nodeWidth, nodeHeight]);

  if (!natural || !box || !anchor) return null;
  const initial = Math.round(Math.max(box.width, box.height));
  const localPoint = (event: PointerEvent<HTMLButtonElement>) => clientToLocal(graph, { x: event.clientX, y: event.clientY });
  const calculate = (event: PointerEvent<HTMLButtonElement>, active: Drag) => {
    const current = localPoint(event);
    return resizedMindMapImageDisplaySize(natural, active.initial, current.x - active.start.x, current.y - active.start.y);
  };
  const cancel = () => {
    drag.current = null;
    setPreview(null);
  };
  const proposed = preview === null ? null : sizedMindMapImageBox(natural, preview);
  const width = proposed ? proposed.width * (anchor.width / box.width) : anchor.width;
  const height = proposed ? proposed.height * (anchor.height / box.height) : anchor.height;

  return (
    <>
      {proposed ? (
        <div aria-hidden="true" className="pointer-events-none absolute z-20 rounded border-2 border-blue-500 bg-blue-400/10"
          style={{ left: anchor.left, top: anchor.top, width, height }} />
      ) : null}
      <Tooltip open={tooltipOpen} onOpenChange={(open) => {
        if (!open || !drag.current) setTooltipOpen(open);
      }}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-keyshortcuts="ArrowUp ArrowRight ArrowDown ArrowLeft"
            data-mind-map-image-resize-handle
            className="absolute z-20 flex size-6 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize touch-none select-none items-center justify-center rounded focus-visible:outline-2 focus-visible:outline-blue-500"
            style={{ left: anchor.left + width, top: anchor.top + height }}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0 || drag.current) return;
              event.stopPropagation();
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { pointerId: event.pointerId, start: localPoint(event), initial };
              setTooltipOpen(false);
              event.currentTarget.focus({ preventScroll: true });
            }}
            onPointerMove={(event) => {
              const active = drag.current;
              if (!active || active.pointerId !== event.pointerId) return;
              event.stopPropagation();
              const size = calculate(event, active);
              setPreview(size === active.initial ? null : size);
            }}
            onPointerUp={(event) => {
              const active = drag.current;
              if (!active || active.pointerId !== event.pointerId) return;
              event.stopPropagation();
              const size = calculate(event, active);
              cancel();
              if (size !== active.initial) onCommit(size);
            }}
            onPointerCancel={(event) => { if (event.pointerId === drag.current?.pointerId) cancel(); }}
            onLostPointerCapture={(event) => { if (event.pointerId === drag.current?.pointerId) cancel(); }}
            onClick={(event) => { event.stopPropagation(); }}
            onDoubleClick={(event) => { event.stopPropagation(); }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && drag.current) {
                event.preventDefault();
                event.stopPropagation();
                cancel();
                return;
              }
              const direction = event.key === "ArrowUp" || event.key === "ArrowRight" ? 1
                : event.key === "ArrowDown" || event.key === "ArrowLeft" ? -1 : 0;
              if (!direction || drag.current) return;
              event.preventDefault();
              event.stopPropagation();
              const step = sizedMindMapImageBox(natural, direction * (event.shiftKey ? 24 : 8));
              const size = resizedMindMapImageDisplaySize(natural, initial, step.width, step.height);
              if (size !== initial) onCommit(size);
            }}
          >
            <span aria-hidden="true" className="size-2.5 rounded-sm border border-white bg-blue-600 shadow-sm" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </>
  );
}
