import { attachDiagramScroll } from "./diagram-scroll";
import type { DiagramDocument, DiagramKind } from "./diagram";
import { DIAGRAM_READABLE_MIN_SCALE } from "./diagram-flowchart-style";

type ReaderBox = { x: number; y: number; width: number; height: number };
type ReaderNode = {
  getBBox?: () => ReaderBox;
};

type ReaderGraph = {
  resize: (width: number, height: number) => unknown;
  scale: () => { sx: number; sy: number };
  zoomTo: (scale: number, options?: { center?: { x: number; y: number }; minScale?: number; maxScale?: number }) => unknown;
  zoomToFit: (options: { maxScale: number; padding: number }) => unknown;
  centerContent: () => unknown;
  translate: { (): { tx: number; ty: number }; (x: number, y: number): unknown };
  on: (event: string, callback: (args?: { node?: ReaderNode }) => void) => unknown;
  off: (event: string, callback: (args?: { node?: ReaderNode }) => void) => unknown;
  disablePanning?: () => unknown;
  enablePanning?: () => unknown;
};

export const DIAGRAM_READER_MIN_SCALE = DIAGRAM_READABLE_MIN_SCALE;
export const DIAGRAM_READER_MAX_SCALE = 2.5;
export const DIAGRAM_READER_FIT_PADDING = 28;

export const diagramReaderOpeningMode = (fitScale: number, minScale = DIAGRAM_READER_MIN_SCALE) => (
  fitScale + 1e-6 >= minScale ? "fit" : "read"
);

export const diagramReaderFocusNode = (diagram: DiagramDocument) => {
  if (!diagram.nodes.length) return undefined;
  if (diagram.kind === "flowchart") {
    const incoming = new Set(diagram.edges.map((edge) => edge.target));
    return diagram.nodes.find((node) => !incoming.has(node.id)) ?? diagram.nodes[0];
  }
  if (diagram.kind === "architecture") {
    const content = diagram.nodes.filter((node) => node.shape !== "boundary");
    return [...(content.length ? content : diagram.nodes)]
      .sort((left, right) => left.x - right.x || left.y - right.y || left.id.localeCompare(right.id))[0];
  }
  return diagram.nodes.find((node) => !node.parentId) ?? diagram.nodes[0];
};

export const diagramReaderFocusTranslate = (
  node: ReaderBox,
  viewport: { width: number; height: number },
  kind: DiagramKind,
  scale = 1,
) => {
  const cx = node.x + node.width / 2;
  const cy = kind === "flowchart" ? node.y : node.y + node.height / 2;
  return {
    tx: viewport.width / 2 - cx * scale,
    ty: (kind === "flowchart" ? 32 : viewport.height / 2) - cy * scale,
  };
};

export const diagramReaderPinchScale = (
  startScale: number,
  startDistance: number,
  currentDistance: number,
  minScale = 0.1,
  maxScale = DIAGRAM_READER_MAX_SCALE,
) => {
  if (startDistance < 8) return startScale;
  return Math.min(maxScale, Math.max(minScale, startScale * (currentDistance / startDistance)));
};

const touchDistance = (left: Touch, right: Touch) => Math.hypot(left.clientX - right.clientX, left.clientY - right.clientY);

const touchCenter = (left: Touch, right: Touch, bounds: DOMRect) => ({
  x: (left.clientX + right.clientX) / 2 - bounds.left,
  y: (left.clientY + right.clientY) / 2 - bounds.top,
});

export type DiagramReaderMode = "fit" | "read" | "manual";
export type DiagramReaderState = { mode: DiagramReaderMode; scale: number; clipped: boolean };
export const DIAGRAM_READER_SIGNIFICANT_RESIZE_MIN_PX = 72;

/** Union of every node box, used to tell whether the current view hides part of the diagram. */
export const diagramReaderContentBox = (diagram: DiagramDocument): ReaderBox | undefined => {
  if (!diagram.nodes.length) return undefined;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const node of diagram.nodes) {
    left = Math.min(left, node.x);
    top = Math.min(top, node.y);
    right = Math.max(right, node.x + node.width);
    bottom = Math.max(bottom, node.y + node.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
};

export const isSignificantDiagramResize = (
  previousWidth: number,
  previousHeight: number,
  nextWidth: number,
  nextHeight: number,
) => {
  if (previousWidth <= 0 || previousHeight <= 0) return true;
  return Math.abs(nextWidth - previousWidth) >= Math.max(DIAGRAM_READER_SIGNIFICANT_RESIZE_MIN_PX, previousWidth * 0.12)
    || Math.abs(nextHeight - previousHeight) >= Math.max(DIAGRAM_READER_SIGNIFICANT_RESIZE_MIN_PX, previousHeight * 0.12);
};

/** Touch pan / pinch / tap-to-focus for Android and iOS WebViews. No document writes. */
export const attachDiagramReader = (
  graph: ReaderGraph, container: HTMLElement, diagram: DiagramDocument,
  _locale: string, _dark: boolean,
  onImagePreview?: (resourceId: string, label: string) => void,
) => {
  const detachScroll = attachDiagramScroll(container, graph);
  const host = container.parentElement;
  host?.classList.add("edgeever-diagram-reader-host");
  const listeners = new Set<(state: DiagramReaderState) => void>();
  const initialFocus = diagramReaderFocusNode(diagram);
  let focusBox: ReaderBox | undefined = initialFocus
    ? { x: initialFocus.x, y: initialFocus.y, width: initialFocus.width, height: initialFocus.height }
    : undefined;
  let mode: DiagramReaderMode = "fit";
  let modeScale = 1;
  let applyingView = false;
  let width = 0;
  let height = 0;
  let lastNotified = "";
  const contentBox = diagramReaderContentBox(diagram);
  const isClipped = () => {
    if (!contentBox || width <= 0 || height <= 0) return false;
    const scale = graph.scale().sx;
    const offset = graph.translate();
    const tolerance = 1;
    return contentBox.x * scale + offset.tx < -tolerance
      || contentBox.y * scale + offset.ty < -tolerance
      || (contentBox.x + contentBox.width) * scale + offset.tx > width + tolerance
      || (contentBox.y + contentBox.height) * scale + offset.ty > height + tolerance;
  };
  const state = (): DiagramReaderState => ({ mode, scale: graph.scale().sx, clipped: isClipped() });
  const notify = () => {
    const next = state();
    const key = `${next.mode}:${next.scale.toFixed(4)}:${next.clipped}`;
    container.dataset.scale = `${Math.round(next.scale * 100)}`;
    if (key === lastNotified) return;
    lastNotified = key;
    listeners.forEach((listener) => listener(next));
  };
  const applyView = (action: () => void) => {
    applyingView = true;
    try {
      action();
    } finally {
      applyingView = false;
    }
  };
  const fit = () => {
    applyView(() => {
      graph.zoomToFit({ maxScale: 1, padding: DIAGRAM_READER_FIT_PADDING });
      graph.centerContent();
      modeScale = graph.scale().sx;
    });
    mode = "fit";
    notify();
  };
  const focusOn = (node: ReaderBox, scale = 1) => {
    graph.zoomTo(scale);
    const next = diagramReaderFocusTranslate(node, { width, height }, diagram.kind, scale);
    graph.translate(next.tx, next.ty);
  };
  const read = (node = focusBox) => {
    if (!node) {
      fit();
      return;
    }
    focusBox = node;
    applyView(() => focusOn(node, 1));
    mode = "read";
    modeScale = 1;
    notify();
  };
  const update = () => {
    if (!applyingView && mode !== "manual" && Math.abs(graph.scale().sx - modeScale) > 0.01) {
      mode = "manual";
    }
    notify();
  };
  graph.on("scale", update);
  const previewImage = (target: EventTarget | null | undefined) => {
    if (!onImagePreview || diagram.kind !== "mind-map" || !(target instanceof Element)
      || !target.matches("image[data-mind-map-image]")) return false;
    const id = target.closest("[data-cell-id]")?.getAttribute("data-cell-id");
    const node = diagram.nodes.find((item) => item.id === id);
    if (!node?.imageResourceId) return false;
    onImagePreview(node.imageResourceId, node.label);
    return true;
  };
  const onImageKeyDown = (event: KeyboardEvent) => {
    if ((event.key === "Enter" || event.key === " ") && previewImage(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  // Assistive technology may activate an SVG button without pointer events.
  const onImageActivate = (event: MouseEvent) => {
    if (event.detail === 0 && previewImage(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  let skipClick = false;
  const onNodeFocus = (args?: { node?: ReaderNode; e?: { target?: EventTarget | null; preventDefault: () => void } }) => {
    // X6 already suppresses clicks after a drag. A pinch can end without a move.
    if (skipClick) return;
    if (previewImage(args?.e?.target)) {
      args?.e?.preventDefault();
      return;
    }
    const box = args?.node?.getBBox?.();
    if (!box) return;
    const scale = Math.max(1, graph.scale().sx);
    focusBox = box;
    applyView(() => focusOn(box, scale));
    mode = "read";
    modeScale = scale;
    notify();
  };
  graph.on("node:click", onNodeFocus);
  let pinch: { distance: number; scale: number } | null = null;
  const onTouchStart = (event: TouchEvent) => {
    skipClick = event.touches.length > 1;
    if (event.touches.length === 2) {
      pinch = { distance: touchDistance(event.touches[0], event.touches[1]), scale: graph.scale().sx };
      graph.disablePanning?.();
    }
  };
  const onTouchMove = (event: TouchEvent) => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    event.stopPropagation();
    const scale = diagramReaderPinchScale(pinch.scale, pinch.distance, touchDistance(event.touches[0], event.touches[1]));
    mode = "manual";
    graph.zoomTo(scale, { center: touchCenter(event.touches[0], event.touches[1], container.getBoundingClientRect()) });
  };
  const onTouchEnd = (event: TouchEvent) => {
    if (event.type === "touchcancel") skipClick = true;
    if (event.touches.length < 2) {
      pinch = null;
      graph.enablePanning?.();
    }
  };
  const resetClick = () => { skipClick = false; };
  container.addEventListener("mousedown", resetClick);
  container.addEventListener("keydown", onImageKeyDown);
  container.addEventListener("click", onImageActivate);
  container.addEventListener("touchstart", onTouchStart, { passive: true });
  container.addEventListener("touchmove", onTouchMove, { capture: true, passive: false });
  container.addEventListener("touchend", onTouchEnd);
  container.addEventListener("touchcancel", onTouchEnd);
  return {
    resize(nextWidth: number, nextHeight: number) {
      if (nextWidth === width && nextHeight === height) return;
      const first = width === 0 || height === 0;
      const previousWidth = width;
      const previousHeight = height;
      const previous = graph.translate();
      const previousScale = graph.scale().sx;
      const center = first
        ? null
        : {
            x: (previousWidth / 2 - previous.tx) / previousScale,
            y: (previousHeight / 2 - previous.ty) / previousScale,
          };
      width = nextWidth; height = nextHeight;
      graph.resize(width, height);
      if (first) {
        fit();
        if (diagramReaderOpeningMode(graph.scale().sx) === "read") read();
      } else if (isSignificantDiagramResize(previousWidth, previousHeight, width, height)) {
        if (mode === "fit") {
          fit();
        } else if (mode === "read") {
          read();
        } else if (center) {
          applyView(() => {
            graph.zoomTo(previousScale);
            graph.translate(
              width / 2 - center.x * previousScale,
              height / 2 - center.y * previousScale,
            );
          });
          notify();
        } else {
          fit();
        }
      } else {
        graph.translate(
          previous.tx + (nextWidth - previousWidth) / 2,
          previous.ty + (nextHeight - previousHeight) / 2,
        );
        notify();
      }
    },
    subscribe(listener: (next: DiagramReaderState) => void) {
      listeners.add(listener);
      listener(state());
      return () => { listeners.delete(listener); };
    },
    getState: state,
    fit,
    read: () => read(),
    setMode(nextMode: DiagramReaderMode) {
      if (nextMode === "fit") fit();
      else if (nextMode === "read") read();
      else {
        mode = "manual";
        notify();
      }
    },
    zoomBy(factor: number) {
      if (width <= 0 || height <= 0) return;
      const currentScale = graph.scale().sx;
      const nextScale = Math.min(DIAGRAM_READER_MAX_SCALE, Math.max(0.1, currentScale * factor));
      if (Math.abs(nextScale - currentScale) < 1e-6) return;
      const offset = graph.translate();
      const center = {
        x: (width / 2 - offset.tx) / currentScale,
        y: (height / 2 - offset.ty) / currentScale,
      };
      applyView(() => {
        graph.zoomTo(nextScale);
        graph.translate(
          width / 2 - center.x * nextScale,
          height / 2 - center.y * nextScale,
        );
      });
      mode = "manual";
      notify();
    },
    dispose() {
      detachScroll();
      graph.off("scale", update);
      graph.off("node:click", onNodeFocus);
      container.removeEventListener("mousedown", resetClick);
      container.removeEventListener("keydown", onImageKeyDown);
      container.removeEventListener("click", onImageActivate);
      container.removeEventListener("touchstart", onTouchStart);
      container.removeEventListener("touchmove", onTouchMove, true);
      container.removeEventListener("touchend", onTouchEnd);
      container.removeEventListener("touchcancel", onTouchEnd);
      graph.enablePanning?.();
      host?.classList.remove("edgeever-diagram-reader-host");
      listeners.clear();
      delete container.dataset.scale;
    },
  };
};
