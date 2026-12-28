import { type Edge, type Graph, type Node, type Scroller } from "@antv/x6";
import {
  defaultDiagramResourceUrl,
  diagramReaderFocusNode,
  flowchartFitsReadableViewport,
  resolveArchitectureSurface,
  resolveFlowchartSurface,
  type DiagramDocument,
  type DiagramTheme,
  type MemoDetail,
  type MemoEditSession,
} from "@edgeever/shared";
import { createClientUuid } from "@/lib/client-id";
import { toDesktopResourceUrl } from "@/lib/desktop-resources";
import {
  compactArchitectureNodeSize,
  getDiagramLayoutViewport,
  type DiagramLayoutViewport,
} from "@/lib/diagram-layout";
import { applyDiagramScrollerFitOptions, isUsableDiagramBounds } from "@/lib/diagram-scroller-fit";
import { resolveDiagramPalette, type DiagramAppearance } from "@/lib/diagram-theme";
import type { ArchitectureLibraryItem, FlowPort } from "./diagram-types";

export const FLOW_ACTIVE_NODE_CLASS = "edgeever-flow-node-active";
export const FLOW_PORT_HIT_RADIUS = 14;
export const FLOW_PORT_DOT_RADIUS = 7;
export const FLOW_QUICK_CREATE_WIDTH = 330;
export const FLOW_QUICK_CREATE_HEIGHT = 132;
export const SCROLLER_AUTORESIZE_SETTLE_MS = 250;
export const ARCHITECTURE_DROP_VIEWPORT_PADDING = 12;

export const SUPPORTED_NODE_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);

export const createId = (prefix: string) => `${prefix}-${createClientUuid()}`;
export const isConnectableDiagram = (kind: DiagramDocument["kind"]) => kind !== "mind-map";
export const usesOrthogonalDiagramEdges = (kind: DiagramDocument["kind"]) =>
  kind === "flowchart" || kind === "architecture";

export const oppositeFlowPort = (port?: FlowPort): FlowPort | undefined => port ? ({
  top: "bottom",
  right: "left",
  bottom: "top",
  left: "right",
} as const)[port] : undefined;

export const removeFlowDraftEdge = (graph: Graph, edge: Edge, restoreHistory: boolean) => {
  if (graph.isHistoryEnabled()) graph.disableHistory();
  graph.removeCell(edge);
  if (restoreHistory) graph.enableHistory();
};

export const setFlowNodePortsActive = (graph: Graph, node: Node, active: boolean) => {
  const apply = () => {
    const view = graph.findViewByCell(node);
    if (!view) return false;
    if (active) view.addClass(FLOW_ACTIVE_NODE_CLASS);
    else view.removeClass(FLOW_ACTIVE_NODE_CLASS);
    view.container.querySelectorAll<SVGElement>(".x6-port-body").forEach((port) => {
      port.style.setProperty("opacity", active ? "1" : "0", "important");
      port.style.setProperty("pointer-events", active ? "auto" : "none", "important");
      const dot = port.querySelector<SVGElement>(".edgeever-flow-port-dot") ?? port;
      if (active) {
        dot.style.setProperty("fill", "var(--brand-green)", "important");
        dot.style.setProperty("stroke", "var(--workspace-editor)", "important");
        dot.style.setProperty("stroke-width", "2px", "important");
        dot.style.setProperty("filter", "drop-shadow(0 1px 3px rgb(var(--brand-green-rgb) / 0.3))");
      } else {
        dot.style.removeProperty("fill");
        dot.style.removeProperty("stroke");
        dot.style.removeProperty("stroke-width");
        dot.style.removeProperty("filter");
      }
    });
    return true;
  };
  if (!apply()) window.requestAnimationFrame(apply);
};

export const setOnlyFlowNodePortsActive = (graph: Graph, activeNode?: Node) => {
  graph.getNodes().forEach((node) => setFlowNodePortsActive(graph, node, node.id === activeNode?.id));
};

export const setFlowConnectingPortsVisible = (graph: Graph, sourceNodeId?: string | null) => {
  graph.getNodes().forEach((node) => {
    if (sourceNodeId && node.id === sourceNodeId) return;
    const view = graph.findViewByCell(node);
    if (!view) return;
    view.container.querySelectorAll<SVGElement>(".x6-port-body").forEach((port) => {
      port.style.setProperty("opacity", "1", "important");
      port.style.setProperty("pointer-events", "auto", "important");
    });
  });
};

export const diagramCanvasColor = (
  kind: DiagramDocument["kind"],
  theme: DiagramTheme,
  appearance: DiagramAppearance,
) => (kind === "flowchart"
  ? resolveFlowchartSurface(appearance, theme).canvas
  : kind === "architecture"
    ? resolveArchitectureSurface(appearance).canvas
    : resolveDiagramPalette(theme, appearance).canvas);

export const getDiagramScroller = (graph: Graph) => graph.getPlugin("scroller") as Scroller | undefined;

export const applyDiagramSurface = (
  graph: Graph,
  theme: DiagramTheme,
  appearance: DiagramAppearance,
  kind?: DiagramDocument["kind"],
) => {
  const color = diagramCanvasColor(kind ?? "mind-map", theme, appearance);
  graph.drawBackground({ color });
  getDiagramScroller(graph)?.container.style.setProperty("--edgeever-diagram-canvas", color);
  if (kind === "architecture" || kind === "flowchart") {
    graph.drawGrid({
      type: "dot",
      args: {
        color: appearance === "dark" ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.08)",
        thickness: 1.2,
      },
    });
    graph.showGrid();
  } else {
    graph.clearGrid();
  }
};

export const resolveDiagramNodeImageHref = (resourceId: string) =>
  toDesktopResourceUrl(defaultDiagramResourceUrl(resourceId));

export const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === "string") resolve(reader.result);
    else reject(new Error("Invalid image data URL"));
  };
  reader.onerror = () => reject(reader.error ?? new Error("Failed to read image blob"));
  reader.readAsDataURL(blob);
});

export const measureImageFileDimensions = async (file: File): Promise<{ width: number; height: number } | null> => {
  if (typeof URL === "undefined" || typeof Image === "undefined") return null;
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<{ width: number; height: number } | null>((resolve) => {
      const image = new Image();
      image.onload = () => {
        resolve(image.naturalWidth > 0 && image.naturalHeight > 0
          ? { width: image.naturalWidth, height: image.naturalHeight }
          : null);
      };
      image.onerror = () => resolve(null);
      image.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

export const prepareExportSvg = (
  background: string,
  embeddedImageUrls?: ReadonlyMap<string, string>,
) => (svg: SVGSVGElement) => {
  svg.querySelectorAll<SVGElement>(".x6-node, .x6-edge").forEach((element) => {
    element.removeAttribute("display");
    element.style.removeProperty("display");
  });
  svg.querySelectorAll(".x6-port").forEach((element) => element.remove());
  if (embeddedImageUrls && embeddedImageUrls.size > 0) {
    svg.querySelectorAll("image").forEach((element) => {
      const rawHref = element.getAttribute("href") ?? element.getAttribute("xlink:href") ?? "";
      const embedded = embeddedImageUrls.get(rawHref);
      if (!embedded) return;
      element.setAttribute("href", embedded);
      element.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", embedded);
    });
  }
  const viewBox = svg.getAttribute("viewBox")?.split(/\s+/).map(Number);
  if (!viewBox || viewBox.length !== 4 || viewBox.some((value) => !Number.isFinite(value))) return;
  const [x, y, width, height] = viewBox;
  const rect = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "rect");
  rect.setAttribute("x", String(x));
  rect.setAttribute("y", String(y));
  rect.setAttribute("width", String(width));
  rect.setAttribute("height", String(height));
  rect.setAttribute("fill", background);
  svg.insertBefore(rect, svg.firstChild);
};

export const createLocalEditSession = (memo: MemoDetail): MemoEditSession => ({
  id: `local-edit:${memo.id}`,
  memoId: memo.id,
  baseRevision: memo.revision,
  baseContentHash: memo.contentHash,
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
});

export const diagramNodeBounds = (graph: Graph) => {
  const nodes = graph.getNodes();
  if (nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const position = node.getPosition();
    const size = node.getSize();
    minX = Math.min(minX, position.x);
    minY = Math.min(minY, position.y);
    maxX = Math.max(maxX, position.x + size.width);
    maxY = Math.max(maxY, position.y + size.height);
  }
  const bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  return isUsableDiagramBounds(bounds) ? bounds : null;
};

export const bindDiagramScrollerFit = (graph: Graph) => {
  const current = graph.fitToContent as typeof graph.fitToContent & { edgeeverBound?: boolean };
  if (current.edgeeverBound) return;
  const original = current.bind(graph);
  const bound = ((
    gridWidth?: unknown,
    gridHeight?: number,
    padding?: unknown,
    options?: Record<string, unknown>,
  ) => {
    const bounds = diagramNodeBounds(graph);
    if (gridWidth && typeof gridWidth === "object") {
      return original(applyDiagramScrollerFitOptions({ ...(gridWidth as Record<string, unknown>) }, bounds));
    }
    return original(
      gridWidth as number | undefined,
      gridHeight,
      padding as number | undefined,
      applyDiagramScrollerFitOptions({ ...options }, bounds),
    );
  }) as typeof graph.fitToContent & { edgeeverBound?: boolean };
  bound.edgeeverBound = true;
  graph.fitToContent = bound;
};

export const ensureDiagramPaperContainsNodes = (graph: Graph) => {
  const bounds = diagramNodeBounds(graph);
  if (!bounds) return;
  graph.transform.fitToContent({
    allowNewOrigin: "any",
    padding: 48,
    gridWidth: 1,
    gridHeight: 1,
    contentArea: bounds,
  });
};

export const zoomDiagram = (graph: Graph, factor: number, absolute = false) => {
  const scroller = getDiagramScroller(graph);
  if (scroller) {
    if (absolute) scroller.zoomTo(factor);
    else scroller.zoom(factor);
    return;
  }
  if (absolute) graph.zoomTo(factor);
  else graph.zoom(factor);
};

export const fitDiagramRect = (
  graph: Graph,
  bounds: { x: number; y: number; width: number; height: number },
  options: { padding: number; maxScale: number },
) => {
  const scroller = getDiagramScroller(graph);
  if (scroller) scroller.zoomToRect(bounds, options);
  else graph.zoomToRect(bounds, options);
};

export const centerDiagramContent = (graph: Graph) => {
  const scroller = getDiagramScroller(graph);
  if (scroller) {
    scroller.centerContent();
    return;
  }
  graph.centerContent();
};

export const diagramClientToLocalPoint = (graph: Graph, point: { x: number; y: number }) => {
  const anchorNode = graph.getNodes().find((node) => node.isVisible());
  const anchorView = anchorNode ? graph.findViewByCell(anchorNode) : null;
  if (anchorNode && anchorView) {
    const clientBounds = anchorView.container.getBoundingClientRect();
    const localBounds = anchorNode.getBBox();
    if (clientBounds.width > 0 && clientBounds.height > 0) {
      return {
        x: localBounds.x + (point.x - clientBounds.left) * localBounds.width / clientBounds.width,
        y: localBounds.y + (point.y - clientBounds.top) * localBounds.height / clientBounds.height,
      };
    }
  }
  const scroller = getDiagramScroller(graph);
  if (!scroller) return graph.clientToLocal(point);
  const bounds = scroller.container.getBoundingClientRect();
  return scroller.clientToLocalPoint(point.x - bounds.left, point.y - bounds.top);
};

export const clampArchitectureDropClientPoint = (
  graph: Graph,
  surface: HTMLElement | null,
  item: ArchitectureLibraryItem,
  point: { x: number; y: number },
) => {
  if (!surface) return point;
  const bounds = surface.getBoundingClientRect();
  const size = compactArchitectureNodeSize(item.shape);
  const scale = graph.scale();
  const horizontalInset = size.width * scale.sx / 2 + ARCHITECTURE_DROP_VIEWPORT_PADDING;
  const verticalInset = size.height * scale.sy / 2 + ARCHITECTURE_DROP_VIEWPORT_PADDING;
  return {
    x: Math.min(
      Math.max(point.x, bounds.left + horizontalInset),
      Math.max(bounds.left + horizontalInset, bounds.right - horizontalInset),
    ),
    y: Math.min(
      Math.max(point.y, bounds.top + verticalInset),
      Math.max(bounds.top + verticalInset, bounds.bottom - verticalInset),
    ),
  };
};

// X6 Scroller autoResize is debounced 200ms and then calls fitToContent. Batch
// inserts must settle it synchronously so rendering and hit-testing share the
// same paper bounds. Preserve an existing rendered node as a pixel anchor:
// X6's center restoration uses paper coordinates and can drift when
// fitToContent changes a negative origin.
export const suspendScrollerAutoResize = (
  graph: Graph,
  timerRef: { current: number | null },
  isCurrent: () => boolean,
  options: { restoreAnchor?: boolean } = {},
) => {
  const scroller = getDiagramScroller(graph);
  if (!scroller) return () => undefined;
  const restoreAnchor = options.restoreAnchor !== false;
  const anchorView = restoreAnchor
    ? graph.getNodes()
      .map((node) => graph.findViewByCell(node))
      .find((view) => view?.container.isConnected)
    : undefined;
  const anchorBefore = anchorView?.container.getBoundingClientRect();
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    if (!isCurrent()) return;
    scroller.enableAutoResize();
    scroller.updateScroller();
    // Scroller.update() can retain the pre-insert paper size even though the
    // model already contains the new cell. Refit from model geometry before
    // restoring the viewport anchor so the new node and the existing diagram
    // cannot be clipped until the editor is reloaded.
    ensureDiagramPaperContainsNodes(graph);
    if (!restoreAnchor || !anchorView || !anchorBefore) return;
    const keepAnchor = () => {
      if (!isCurrent() || !anchorView || !anchorBefore) return;
      const anchorAfter = anchorView.container.getBoundingClientRect();
      const scroll = scroller.getScrollbarPosition();
      scroller.setScrollbarPosition(
        scroll.left + anchorAfter.left - anchorBefore.left,
        scroll.top + anchorAfter.top - anchorBefore.top,
      );
    };
    keepAnchor();
    requestAnimationFrame(keepAnchor);
  };
  scroller.disableAutoResize();
  if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  timerRef.current = window.setTimeout(settle, SCROLLER_AUTORESIZE_SETTLE_MS);
  return settle;
};

export const revealDiagramNode = (graph: Graph, node: Node) => {
  ensureDiagramPaperContainsNodes(graph);
  const box = node.getBBox();
  const scroller = getDiagramScroller(graph);
  if (scroller) scroller.centerPoint(box.x + box.width / 2, box.y + box.height / 2);
  else graph.centerCell(node);
};

export const diagramViewportSize = (graph: Graph, container: HTMLElement | null) => {
  const host = getDiagramScroller(graph)?.container ?? container;
  if (!host) return null;
  return { width: host.clientWidth, height: host.clientHeight };
};

export const readDiagramContent = (graph: Graph, document: DiagramDocument) => {
  const policy = getDiagramLayoutViewport(document.kind);
  const focus = diagramReaderFocusNode(document);
  const cell = focus ? graph.getCellById(focus.id) : null;
  ensureDiagramPaperContainsNodes(graph);
  zoomDiagram(graph, 1, true);
  ensureDiagramPaperContainsNodes(graph);
  if (!cell?.isNode()) {
    centerDiagramContent(graph);
    ensureDiagramPaperContainsNodes(graph);
    return;
  }
  const box = cell.getBBox();
  const scroller = getDiagramScroller(graph);
  if (document.kind === "flowchart") {
    if (scroller) scroller.positionPoint({ x: box.x + box.width / 2, y: box.y }, "50%", 48);
    else graph.centerPoint(box.x + box.width / 2, box.y);
  } else if (policy.anchor === "leftmost") {
    const bounds = diagramNodeBounds(graph);
    const origin = bounds ?? { x: box.x, y: box.y, width: box.width, height: box.height };
    if (scroller) scroller.positionPoint({ x: origin.x, y: origin.y }, 40, 48);
    else graph.centerPoint(origin.x + origin.width / 2, origin.y);
  } else if (scroller) {
    scroller.centerPoint(box.x + box.width / 2, box.y + box.height / 2);
  } else {
    graph.centerPoint(box.x + box.width / 2, box.y + box.height / 2);
  }
  ensureDiagramPaperContainsNodes(graph);
};

export const fitDiagramContent = (
  graph: Graph,
  document: DiagramDocument,
  container: HTMLElement | null,
  padding = 32,
  viewport?: DiagramLayoutViewport,
) => {
  const policy = viewport ?? getDiagramLayoutViewport(document.kind);
  const bounds = diagramNodeBounds(graph);
  if (!bounds) return;
  ensureDiagramPaperContainsNodes(graph);
  const size = diagramViewportSize(graph, container);
  const minScale = policy.minScale ?? 1;
  if (size && !flowchartFitsReadableViewport(bounds, size, padding, minScale, policy.maxScale)) {
    readDiagramContent(graph, document);
    return;
  }
  // Fit every node, including mind-map branches left of the root. Zooming to a
  // visible subset or to edge paths lets Scroller shrink the paper and clip.
  fitDiagramRect(graph, bounds, { padding, maxScale: policy.maxScale });
  ensureDiagramPaperContainsNodes(graph);
};
