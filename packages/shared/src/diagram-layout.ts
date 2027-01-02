import { flowchartNodePresentation } from "./diagram-node-presentation";
export { compactFlowchartNodeSize, flowchartNodePresentation } from "./diagram-node-presentation";
import { DIAGRAM_READABLE_MIN_SCALE, FLOWCHART_LAYOUT_SPACING } from "./diagram-flowchart-style";
export {
  DIAGRAM_READABLE_MIN_SCALE,
  FLOWCHART_EDGE_ROUTER,
  FLOWCHART_LABEL_FONT,
  FLOWCHART_LAYOUT_SPACING,
  flowchartEdgeIsStraight,
  flowchartEdgePorts,
  flowchartFitsReadableViewport,
} from "./diagram-flowchart-style";
import {
  mindMapNodePresentation,
  mindMapNodeRole,
} from "./diagram-mindmap-style";
export { compactMindMapNodeSize } from "./diagram-mindmap-style";
import {
  architectureNodeSizeForLabel,
  computeArchitectureLayout,
  finalizeArchitectureLayout,
  layoutDagreGraph,
} from "./diagram-architecture-layout";
export {
  ARCHITECTURE_BOUNDARY_MIN_HEIGHT,
  ARCHITECTURE_BOUNDARY_MIN_WIDTH,
  ARCHITECTURE_COMPONENT_MIN_HEIGHT,
  ARCHITECTURE_COMPONENT_MIN_WIDTH,
  alignArchitectureNodes,
  architectureNodeHeight,
  clampArchitectureBoundaryRect,
  clampNodeInsideArchitectureBoundary,
  compactArchitectureNodeSize,
  distributeArchitectureNodes,
  findArchitectureContainingBoundary,
  type DiagramNodeAlign,
  type DiagramNodeDistribute,
} from "./diagram-architecture-layout";
import { computeMindMapLayout } from "./diagram-mindmap-layout";
import {
  ARCHITECTURE_DIAGRAM_SCHEMA_VERSION,
  DIAGRAM_DEFAULT_THEME,
  DIAGRAM_SCHEMA_VERSION,
  createDefaultDiagramDocument,
  type ArchitectureResourceIcon,
  type DiagramDocument,
  type DiagramEdgeKind,
  type DiagramKind,
  type DiagramNode,
  type DiagramNodeShape,
  type DiagramStructure,
  type DiagramTheme,
} from "./diagram";

export type DiagramLayoutPositions = Record<string, { x: number; y: number }>;

export type DiagramLayoutNodeGeometry = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type DiagramLayoutViewport = {
  anchor: "root" | "leftmost" | "center";
  maxScale: number;
  minScale?: number;
};

export type DiagramLayoutResult = {
  nodes: Record<string, DiagramLayoutNodeGeometry>;
  nodeOrder: string[];
  viewport: DiagramLayoutViewport;
};

export type DiagramLayoutOptions = {
  insertedNodeId?: string;
  insertAfterNodeId?: string;
  direction?: "left-to-right" | "top-to-bottom";
};

export type DiagramIrNodeType =
  | "topic"
  | "process"
  | "decision"
  | "start"
  | "end"
  | "terminator"
  | "client"
  | "frontend"
  | "service"
  | "database"
  | "storage"
  | "queue"
  | "security"
  | "external"
  | "boundary";

// Product semantics for mind maps, flowcharts, and architecture diagrams.
// AntV Infographic syntax is a separate, renderer-native document format.
export type DiagramIr = {
  kind: DiagramKind;
  theme?: DiagramTheme;
  structure?: DiagramStructure;
  layout?: { direction?: "left-to-right" | "top-to-bottom" };
  nodes: Array<{
    id: string;
    label: string;
    type?: DiagramIrNodeType;
    customWidth?: number;
    parentId?: string;
    resourceIcon?: ArchitectureResourceIcon;
  }>;
  edges?: Array<{
    source: string;
    target: string;
    label?: string;
    type?: DiagramEdgeKind;
    bidirectional?: boolean;
  }>;
};

const FLOWCHART_DETACHED_GAP = 56;
const FLOWCHART_DETACHED_ROW_GAP = 24;
const FLOWCHART_DETACHED_ROW_WIDTH = 960;

const computeDagreLayout = (
  document: DiagramDocument,
  options: DiagramLayoutOptions,
  excludeBoundaries: boolean,
  spacing: { rank: number; node: number } = { rank: 96, node: 40 },
): DiagramLayoutPositions => {
  const layoutNodes = excludeBoundaries
    ? document.nodes.filter((node) => node.shape !== "boundary")
    : document.nodes;
  const positions = layoutDagreGraph(
    layoutNodes,
    document.edges,
    options.direction === "top-to-bottom" ? "top-to-bottom" : "left-to-right",
    spacing,
  );
  for (const node of document.nodes) {
    if (node.shape === "boundary" && !positions[node.id]) positions[node.id] = { x: node.x, y: node.y };
  }
  return positions;
};

const placeDetachedFlowchartNodes = (
  document: DiagramDocument,
  positions: DiagramLayoutPositions,
) => {
  const nodeIds = new Set(document.nodes.map((node) => node.id));
  const connectedIds = new Set<string>();
  for (const edge of document.edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    connectedIds.add(edge.source);
    connectedIds.add(edge.target);
  }
  const connected = document.nodes.filter((node) => connectedIds.has(node.id));
  const detached = document.nodes
    .filter((node) => !connectedIds.has(node.id))
    .sort((left, right) => left.y - right.y || left.x - right.x || left.id.localeCompare(right.id));
  if (connected.length === 0 || detached.length === 0) return positions;

  const contentLeft = Math.min(...connected.map((node) => positions[node.id].x));
  const contentBottom = Math.max(...connected.map((node) => positions[node.id].y + node.height));
  let cursorX = contentLeft;
  let cursorY = contentBottom + FLOWCHART_DETACHED_GAP;
  let rowHeight = 0;
  for (const node of detached) {
    if (cursorX > contentLeft && cursorX + node.width > contentLeft + FLOWCHART_DETACHED_ROW_WIDTH) {
      cursorX = contentLeft;
      cursorY += rowHeight + FLOWCHART_DETACHED_ROW_GAP;
      rowHeight = 0;
    }
    positions[node.id] = { x: cursorX, y: cursorY };
    cursorX += node.width + 40;
    rowHeight = Math.max(rowHeight, node.height);
  }
  return positions;
};

const alignFlowchartSpine = (
  document: DiagramDocument,
  positions: DiagramLayoutPositions,
  direction: "left-to-right" | "top-to-bottom",
) => {
  const topToBottom = direction !== "left-to-right";
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const node of document.nodes) {
    incoming.set(node.id, []);
    outgoing.set(node.id, []);
  }
  for (const edge of document.edges) {
    if (!positions[edge.source] || !positions[edge.target]) continue;
    outgoing.get(edge.source)?.push(edge.target);
    incoming.get(edge.target)?.push(edge.source);
  }
  const isBackEdge = (source: string, target: string) => {
    const from = positions[source];
    const to = positions[target];
    return topToBottom ? from.y > to.y + 8 : from.x > to.x + 8;
  };
  const sizeById = new Map(document.nodes.map((node) => [node.id, node]));
  const ordered = [...document.nodes].sort((left, right) => {
    const leftPosition = positions[left.id];
    const rightPosition = positions[right.id];
    return topToBottom
      ? leftPosition.y - rightPosition.y || leftPosition.x - rightPosition.x
      : leftPosition.x - rightPosition.x || leftPosition.y - rightPosition.y;
  });
  const boxesOverlap = (
    left: { x: number; y: number; width: number; height: number },
    right: { x: number; y: number; width: number; height: number },
  ) => left.x < right.x + right.width && left.x + left.width > right.x
    && left.y < right.y + right.height && left.y + left.height > right.y;

  for (const node of ordered) {
    const successors = (outgoing.get(node.id) ?? []).filter((target) => !isBackEdge(node.id, target));
    if (successors.length !== 1) continue;
    const targetId = successors[0];
    const predecessors = (incoming.get(targetId) ?? []).filter((source) => !isBackEdge(source, targetId));
    if (predecessors.length !== 1 || predecessors[0] !== node.id) continue;
    const source = sizeById.get(node.id);
    const target = sizeById.get(targetId);
    if (!source || !target) continue;
    const from = positions[node.id];
    const current = positions[targetId];
    const next = topToBottom
      ? { x: Math.round(from.x + source.width / 2 - target.width / 2), y: current.y }
      : { x: current.x, y: Math.round(from.y + source.height / 2 - target.height / 2) };
    const nextBox = { ...next, width: target.width, height: target.height };
    const overlaps = document.nodes.some((other) => {
      if (other.id === node.id || other.id === targetId) return false;
      const otherPosition = positions[other.id];
      return boxesOverlap(nextBox, { ...otherPosition, width: other.width, height: other.height });
    });
    if (!overlaps) positions[targetId] = next;
  }
  return positions;
};

const computeFlowchartLayout = (document: DiagramDocument, options: DiagramLayoutOptions) => {
  const direction = options.direction ?? "top-to-bottom";
  const positions = computeDagreLayout(document, { ...options, direction }, false, FLOWCHART_LAYOUT_SPACING);
  alignFlowchartSpine(document, positions, direction);
  return placeDetachedFlowchartNodes(document, positions);
};

const irNodeShape = (kind: DiagramKind, type: DiagramIrNodeType | undefined): DiagramNodeShape => {
  if (kind === "mind-map") return "topic";
  if (kind === "flowchart") return type === "decision" ? "decision" : type === "start" || type === "end" || type === "terminator" ? "terminator" : "process";
  return (type ?? "service") as DiagramNodeShape;
};

export type DiagramLayoutStrategy = {
  kind: DiagramKind;
  layout: (document: DiagramDocument, options: DiagramLayoutOptions) => DiagramLayoutPositions;
  finalize?: (document: DiagramDocument) => void;
  viewport: DiagramLayoutViewport;
};

const DIAGRAM_LAYOUT_STRATEGIES: Record<DiagramKind, DiagramLayoutStrategy> = {
  "mind-map": {
    kind: "mind-map",
    layout: computeMindMapLayout,
    viewport: { anchor: "root", maxScale: 1, minScale: DIAGRAM_READABLE_MIN_SCALE },
  },
  flowchart: {
    kind: "flowchart",
    layout: computeFlowchartLayout,
    viewport: { anchor: "center", maxScale: 1, minScale: DIAGRAM_READABLE_MIN_SCALE },
  },
  architecture: {
    kind: "architecture",
    layout: computeArchitectureLayout,
    finalize: finalizeArchitectureLayout,
    viewport: { anchor: "leftmost", maxScale: 1, minScale: DIAGRAM_READABLE_MIN_SCALE },
  },
};

export const getDiagramLayoutViewport = (kind: DiagramKind): DiagramLayoutViewport => ({
  ...DIAGRAM_LAYOUT_STRATEGIES[kind].viewport,
});

export const computeDiagramLayoutResult = (
  document: DiagramDocument,
  options: DiagramLayoutOptions = {},
): DiagramLayoutResult => {
  const strategy = DIAGRAM_LAYOUT_STRATEGIES[document.kind];
  const layoutDocument: DiagramDocument = {
    ...document,
    nodes: document.nodes.map((node) => {
      if (document.kind === "mind-map" && (node.imageResourceId || node.customWidth)) {
        const size = mindMapNodePresentation(node.label, mindMapNodeRole(document.nodes, node.id), document.structure, node);
        if (node.customWidth) return { ...node, width: size.width, height: size.height };
        return { ...node, width: Math.max(node.width, size.width), height: Math.max(node.height, size.height) };
      }
      if (document.kind !== "flowchart") return { ...node };
      const size = flowchartNodePresentation(node.shape, node.label);
      return { ...node, width: size.width, height: size.height };
    }),
    edges: document.edges.map((edge) => ({ ...edge })),
  };
  const positions = strategy.layout(layoutDocument, options);
  for (const node of layoutDocument.nodes) {
    const position = positions[node.id];
    if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      node.x = position.x;
      node.y = position.y;
    }
  }
  strategy.finalize?.(layoutDocument);
  const nodeById = new Map(layoutDocument.nodes.map((node) => [node.id, node]));
  const nodeDepth = (nodeId: string) => {
    let depth = 0;
    let current = nodeById.get(nodeId);
    const visited = new Set<string>();
    while (current?.parentId && !visited.has(current.parentId)) {
      visited.add(current.parentId);
      const parent = nodeById.get(current.parentId);
      if (!parent) break;
      depth += 1;
      current = parent;
    }
    return depth;
  };
  return {
    nodes: Object.fromEntries(layoutDocument.nodes.map((node) => [node.id, {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    }])),
    nodeOrder: layoutDocument.nodes
      .map((node) => node.id)
      .sort((left, right) => nodeDepth(left) - nodeDepth(right)),
    viewport: getDiagramLayoutViewport(document.kind),
  };
};

export const computeDiagramLayout = (
  document: DiagramDocument,
  options: DiagramLayoutOptions = {},
): DiagramLayoutPositions => DIAGRAM_LAYOUT_STRATEGIES[document.kind].layout(document, options);

export const compileDiagramIr = (
  ir: DiagramIr,
  existingNodes?: ReadonlyMap<string, DiagramNode>,
): DiagramDocument => {
  const nodes = ir.nodes.map((node, index) => {
    const shape = irNodeShape(ir.kind, node.type);
    // MCP cannot author attachments. Keep existing images in the sizing pass when editing a topic.
    const previous = ir.kind === "mind-map" ? existingNodes?.get(node.id) : undefined;
    const sizing = {
      ...(ir.kind === "mind-map" && node.customWidth !== undefined ? { customWidth: node.customWidth } : {}),
      ...(previous?.imageResourceId ? {
        imageResourceId: previous.imageResourceId,
        imageWidth: previous.imageWidth,
        imageHeight: previous.imageHeight,
        imageDisplaySize: previous.imageDisplaySize,
      } : {}),
    };
    const size = ir.kind === "mind-map"
      ? mindMapNodePresentation(node.label, mindMapNodeRole(ir.nodes, node.id), ir.structure, sizing)
      : ir.kind === "architecture"
        ? architectureNodeSizeForLabel(shape, node.label)
        : flowchartNodePresentation(shape, node.label);
    return {
      id: node.id,
      label: node.label,
      x: 72,
      y: 64 + index * 80,
      width: size.width,
      height: size.height,
      shape,
      ...sizing,
      ...(node.parentId ? { parentId: node.parentId } : {}),
      ...(node.resourceIcon ? { resourceIcon: node.resourceIcon } : {}),
    };
  });
  const edges = (ir.edges ?? []).map((edge, index) => ({
    id: `edge-${index + 1}`,
    source: edge.source,
    target: edge.target,
    ...(edge.label ? { label: edge.label } : {}),
    ...(edge.type ? { kind: edge.type } : {}),
    ...(edge.bidirectional !== undefined ? { bidirectional: edge.bidirectional } : {}),
  }));
  if (ir.kind === "mind-map") {
    const pairs = new Set(edges.map((edge) => `${edge.source}\0${edge.target}`));
    for (const node of nodes) {
      if (!node.parentId || pairs.has(`${node.parentId}\0${node.id}`)) continue;
      edges.push({ id: `edge-${edges.length + 1}`, source: node.parentId, target: node.id });
    }
  }
  const document: DiagramDocument = {
    schemaVersion: ir.kind === "architecture" ? ARCHITECTURE_DIAGRAM_SCHEMA_VERSION : DIAGRAM_SCHEMA_VERSION,
    kind: ir.kind,
    ...(ir.theme
      ? { theme: ir.theme }
      : ir.kind === "architecture"
        ? {}
        : { theme: DIAGRAM_DEFAULT_THEME }),
    ...(ir.kind === "mind-map" && ir.structure ? { structure: ir.structure } : {}),
    nodes,
    edges,
  };
  const layout = computeDiagramLayoutResult(document, {
    direction: ir.layout?.direction ?? (ir.kind === "flowchart" ? "top-to-bottom" : "left-to-right"),
  });
  for (const node of document.nodes) {
    const geometry = layout.nodes[node.id];
    if (geometry) Object.assign(node, geometry);
  }
  return document;
};

// Starter documents carry node sizes chosen for their default labels. When a
// translated label needs more room than the label it replaces, size every node
// for its label and lay the document out again, as compileDiagramIr does.
export const fitDefaultDiagramLabels = (document: DiagramDocument): DiagramDocument => {
  const labelSize = (node: DiagramNode, nodes: DiagramNode[]) => document.kind === "mind-map"
    ? mindMapNodePresentation(node.label, mindMapNodeRole(nodes, node.id), document.structure, node)
    : document.kind === "architecture"
      ? architectureNodeSizeForLabel(node.shape, node.label)
      : flowchartNodePresentation(node.shape, node.label);
  const defaults = createDefaultDiagramDocument(document.kind);
  const defaultNodes = new Map(defaults.nodes.map((node) => [node.id, node]));
  const needsRoom = document.nodes.some((node) => {
    const defaultNode = defaultNodes.get(node.id);
    if (!defaultNode) return false;
    const size = labelSize(node, document.nodes);
    const defaultSize = labelSize(defaultNode, defaults.nodes);
    return size.width > defaultSize.width || size.height > defaultSize.height;
  });
  if (!needsRoom) return document;
  const fitted: DiagramDocument = {
    ...document,
    nodes: document.nodes.map((node) => {
      const size = labelSize(node, document.nodes);
      return { ...node, width: Math.max(node.width, size.width), height: Math.max(node.height, size.height) };
    }),
    edges: document.edges.map((edge) => ({ ...edge })),
  };
  const layout = computeDiagramLayoutResult(fitted, {
    direction: document.kind === "flowchart" ? "top-to-bottom" : "left-to-right",
  });
  for (const node of fitted.nodes) {
    const geometry = layout.nodes[node.id];
    if (geometry) Object.assign(node, geometry);
  }
  return fitted;
};
