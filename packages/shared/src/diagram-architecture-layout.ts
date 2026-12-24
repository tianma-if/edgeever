import { graphlib, layout as runDagreLayout } from "@dagrejs/dagre";
import type { DiagramDocument, DiagramNodeShape } from "./diagram";
import { visualTextUnits } from "./diagram-node-presentation";
import type { DiagramLayoutOptions, DiagramLayoutPositions } from "./diagram-layout";

const FLOWCHART_DETACHED_GAP = 56;
const FLOWCHART_DETACHED_ROW_GAP = 24;
const FLOWCHART_DETACHED_ROW_WIDTH = 960;
const ARCHITECTURE_LAYOUT_ROW_WIDTH = 1480;
const ARCHITECTURE_LAYOUT_TARGET_RATIO = 1.35;
const ARCHITECTURE_GROUP_HORIZONTAL_GAP = 72;
const ARCHITECTURE_GROUP_VERTICAL_GAP = 88;
const ARCHITECTURE_GROUP_PAD_X = 36;
const ARCHITECTURE_GROUP_PAD_Y = 56;
const ARCHITECTURE_LAYOUT_SPACING = { rank: 96, node: 40 };
const ARCHITECTURE_META_SPACING = { rank: 128, node: 56 };
const ARCHITECTURE_ORIGIN = 32;

export const ARCHITECTURE_COMPONENT_MIN_WIDTH = 120;
export const ARCHITECTURE_COMPONENT_MIN_HEIGHT = 48;
export const ARCHITECTURE_BOUNDARY_MIN_WIDTH = 200;
export const ARCHITECTURE_BOUNDARY_MIN_HEIGHT = 140;

export const compactArchitectureNodeSize = (
  shape: DiagramNodeShape,
  authored?: { width: number; height: number },
) => {
  if (shape === "boundary") {
    return authored && Number.isFinite(authored.width) && Number.isFinite(authored.height) && authored.width > 0 && authored.height > 0
      ? {
        width: Math.max(ARCHITECTURE_BOUNDARY_MIN_WIDTH, Math.round(authored.width)),
        height: Math.max(ARCHITECTURE_BOUNDARY_MIN_HEIGHT, Math.round(authored.height)),
      }
      : { width: 560, height: 320 };
  }
  const defaults = shape === "database"
    ? { width: 150, height: 72 }
    : shape === "queue"
      ? { width: 156, height: 60 }
      : shape === "security"
        ? { width: 148, height: 60 }
        : { width: 156, height: 56 };
  if (authored && Number.isFinite(authored.width) && Number.isFinite(authored.height) && authored.width > 0 && authored.height > 0) {
    return {
      width: Math.max(ARCHITECTURE_COMPONENT_MIN_WIDTH, Math.round(authored.width)),
      height: Math.max(ARCHITECTURE_COMPONENT_MIN_HEIGHT, Math.round(authored.height)),
    };
  }
  return defaults;
};

export const architectureNodeHeight = (
  shape: DiagramNodeShape,
  lineCount: number,
  authoredHeight?: number,
) => {
  if (authoredHeight !== undefined && Number.isFinite(authoredHeight) && authoredHeight > 0) {
    const requiredTextHeight = lineCount <= 1
      ? ARCHITECTURE_COMPONENT_MIN_HEIGHT
      : lineCount === 2
        ? 60
        : lineCount * 17 + 20;
    return Math.max(ARCHITECTURE_COMPONENT_MIN_HEIGHT, Math.round(authoredHeight), requiredTextHeight);
  }
  const baseHeight = compactArchitectureNodeSize(shape).height;
  return Math.max(baseHeight, lineCount <= 1 ? 56 : lineCount === 2 ? 60 : lineCount * 17 + 20);
};

export const clampArchitectureBoundaryRect = (
  boundary: { x: number; y: number; width: number; height: number },
  children: Array<{ x: number; y: number; width: number; height: number }>,
  padding = { horizontal: 18, top: 40, bottom: 18 },
) => {
  const minWidth = children.length > 0 ? 260 : ARCHITECTURE_BOUNDARY_MIN_WIDTH;
  const minHeight = children.length > 0 ? 180 : ARCHITECTURE_BOUNDARY_MIN_HEIGHT;
  let left = Math.round(boundary.x);
  let top = Math.round(boundary.y);
  let right = Math.round(boundary.x + Math.max(minWidth, boundary.width));
  let bottom = Math.round(boundary.y + Math.max(minHeight, boundary.height));
  if (children.length > 0) {
    const minChildLeft = Math.min(...children.map((child) => child.x)) - padding.horizontal;
    const minChildTop = Math.min(...children.map((child) => child.y)) - padding.top;
    const maxChildRight = Math.max(...children.map((child) => child.x + child.width)) + padding.horizontal;
    const maxChildBottom = Math.max(...children.map((child) => child.y + child.height)) + padding.bottom;
    left = Math.min(left, Math.round(minChildLeft));
    top = Math.min(top, Math.round(minChildTop));
    right = Math.max(right, Math.round(maxChildRight));
    bottom = Math.max(bottom, Math.round(maxChildBottom));
  }
  return {
    x: left,
    y: top,
    width: Math.max(minWidth, right - left),
    height: Math.max(minHeight, bottom - top),
  };
};

export const findArchitectureContainingBoundary = <T extends { id: string; x: number; y: number; width: number; height: number }>(
  node: { x: number; y: number; width: number; height: number },
  boundaries: T[],
): T | undefined => {
  const centerX = node.x + node.width / 2;
  const centerY = node.y + node.height / 2;
  return boundaries
    .filter((boundary) => (
      centerX >= boundary.x
      && centerX <= boundary.x + boundary.width
      && centerY >= boundary.y
      && centerY <= boundary.y + boundary.height
    ))
    .sort((left, right) => left.width * left.height - right.width * right.height)[0];
};

export const clampNodeInsideArchitectureBoundary = (
  node: { x: number; y: number; width: number; height: number },
  boundary: { x: number; y: number; width: number; height: number },
  existingChildren: Array<{ x: number; y: number; width: number; height: number }> = [],
  padding = { horizontal: 18, top: 40, bottom: 18 },
) => {
  const maxX = Math.max(boundary.x + padding.horizontal, boundary.x + boundary.width - node.width - padding.horizontal);
  const maxY = Math.max(boundary.y + padding.top, boundary.y + boundary.height - node.height - padding.bottom);
  const nextNode = {
    x: Math.round(Math.min(Math.max(node.x, boundary.x + padding.horizontal), maxX)),
    y: Math.round(Math.min(Math.max(node.y, boundary.y + padding.top), maxY)),
    width: node.width,
    height: node.height,
  };
  const nextBoundary = clampArchitectureBoundaryRect(boundary, [...existingChildren, nextNode], padding);
  return { node: { x: nextNode.x, y: nextNode.y }, boundary: nextBoundary };
};

export type DiagramNodeAlign = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type DiagramNodeDistribute = "horizontal" | "vertical";

export const alignArchitectureNodes = (
  nodes: Array<{ id: string; x: number; y: number; width: number; height: number }>,
  align: DiagramNodeAlign,
): Record<string, { x: number; y: number }> => {
  if (nodes.length < 2) return {};
  const minX = Math.min(...nodes.map((node) => node.x));
  const maxRight = Math.max(...nodes.map((node) => node.x + node.width));
  const centerX = (minX + maxRight) / 2;
  const minY = Math.min(...nodes.map((node) => node.y));
  const maxBottom = Math.max(...nodes.map((node) => node.y + node.height));
  const centerY = (minY + maxBottom) / 2;
  return Object.fromEntries(nodes.map((node) => {
    let x = node.x;
    let y = node.y;
    if (align === "left") x = minX;
    else if (align === "center") x = Math.round(centerX - node.width / 2);
    else if (align === "right") x = maxRight - node.width;
    else if (align === "top") y = minY;
    else if (align === "middle") y = Math.round(centerY - node.height / 2);
    else if (align === "bottom") y = maxBottom - node.height;
    return [node.id, { x, y }];
  }));
};

export const distributeArchitectureNodes = (
  nodes: Array<{ id: string; x: number; y: number; width: number; height: number }>,
  axis: DiagramNodeDistribute,
): Record<string, { x: number; y: number }> => {
  if (nodes.length < 3) return {};
  const sorted = [...nodes].sort((left, right) => (
    axis === "horizontal"
      ? left.x - right.x || left.y - right.y || left.id.localeCompare(right.id)
      : left.y - right.y || left.x - right.x || left.id.localeCompare(right.id)
  ));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = axis === "horizontal"
    ? last.x + last.width - first.x
    : last.y + last.height - first.y;
  const totalSize = sorted.reduce((sum, node) => sum + (axis === "horizontal" ? node.width : node.height), 0);
  const gap = (span - totalSize) / (sorted.length - 1);
  let cursor = axis === "horizontal" ? first.x : first.y;
  const positions: Record<string, { x: number; y: number }> = {};
  for (const node of sorted) {
    if (axis === "horizontal") {
      positions[node.id] = { x: Math.round(cursor), y: node.y };
      cursor += node.width + gap;
    } else {
      positions[node.id] = { x: node.x, y: Math.round(cursor) };
      cursor += node.height + gap;
    }
  }
  return positions;
};

export const architectureNodeSizeForLabel = (shape: DiagramNodeShape, label: string) => {
  const { width } = compactArchitectureNodeSize(shape);
  if (shape === "boundary") return compactArchitectureNodeSize(shape);
  // Reserve space during semantic layout before the browser measures the final wrapping.
  const capacity = (width - 66) / 12;
  const lineCount = label.split("\n").reduce(
    (count, paragraph) => count + Math.max(1, Math.ceil(visualTextUnits(paragraph) / capacity)),
    0,
  );
  return { width, height: architectureNodeHeight(shape, lineCount) };
};

export const layoutDagreGraph = (
  nodes: Array<{ id: string; width: number; height: number }>,
  edges: Array<{ source: string; target: string }>,
  direction: "left-to-right" | "top-to-bottom",
  spacing: { rank: number; node: number } = { rank: 96, node: 40 },
  margin = { x: 32, y: 32 },
): DiagramLayoutPositions => {
  if (nodes.length === 0) return {};
  const layoutGraph = new graphlib.Graph();
  layoutGraph.setGraph({
    rankdir: direction === "top-to-bottom" ? "TB" : "LR",
    ranksep: spacing.rank,
    nodesep: spacing.node,
    marginx: margin.x,
    marginy: margin.y,
  });
  layoutGraph.setDefaultEdgeLabel(() => ({}));
  const layoutNodeIds = new Set(nodes.map((node) => node.id));
  for (const node of nodes) layoutGraph.setNode(node.id, { width: node.width, height: node.height });
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    if (layoutNodeIds.has(edge.source) && layoutNodeIds.has(edge.target)) layoutGraph.setEdge(edge.source, edge.target);
  }
  runDagreLayout(layoutGraph);
  return Object.fromEntries(nodes.flatMap((node) => {
    const position = layoutGraph.node(node.id) as { x: number; y: number } | undefined;
    if (!position) return [];
    return [[node.id, {
      x: Math.round(position.x - node.width / 2),
      y: Math.round(position.y - node.height / 2),
    }]];
  }));
};

const architectureTopLevelBoundaryId = (
  nodeId: string,
  nodeById: Map<string, DiagramDocument["nodes"][number]>,
) => {
  let current = nodeById.get(nodeId);
  let boundaryId: string | undefined;
  const visited = new Set<string>();
  while (current?.parentId && !visited.has(current.parentId)) {
    visited.add(current.parentId);
    const parent = nodeById.get(current.parentId);
    if (!parent) break;
    if (parent.shape === "boundary") boundaryId = parent.id;
    current = parent;
  }
  return boundaryId;
};

const layoutArchitectureGraph = (
  nodes: Array<{ id: string; width: number; height: number }>,
  edges: Array<{ source: string; target: string }>,
  direction: "left-to-right" | "top-to-bottom",
  spacing: { rank: number; node: number },
  margin: { x: number; y: number },
  maxWidth = ARCHITECTURE_LAYOUT_ROW_WIDTH,
): DiagramLayoutPositions => {
  const positions = layoutDagreGraph(nodes, edges, direction, spacing, margin);
  if (direction === "top-to-bottom" || nodes.length < 2) return positions;
  const width = (candidate: DiagramLayoutPositions) => Math.max(...nodes.map((node) => candidate[node.id].x + node.width))
    - Math.min(...nodes.map((node) => candidate[node.id].x));
  if (width(positions) <= maxWidth) return positions;
  const vertical = layoutDagreGraph(nodes, edges, "top-to-bottom", spacing, margin);
  return width(vertical) < width(positions) ? vertical : positions;
};

const layoutArchitectureMetaGraph = (
  nodes: Array<{ id: string; width: number; height: number }>,
  edges: Array<{ source: string; target: string }>,
  direction: "left-to-right" | "top-to-bottom",
  margin: { x: number; y: number },
): DiagramLayoutPositions => {
  const vertical = layoutDagreGraph(nodes, edges, "top-to-bottom", ARCHITECTURE_META_SPACING, margin);
  if (direction === "top-to-bottom" || nodes.length === 0) return vertical;
  const horizontal = layoutDagreGraph(nodes, edges, "left-to-right", ARCHITECTURE_META_SPACING, margin);
  const size = (positions: DiagramLayoutPositions) => ({
    width: Math.max(...nodes.map((node) => positions[node.id].x + node.width))
      - Math.min(...nodes.map((node) => positions[node.id].x)),
    height: Math.max(...nodes.map((node) => positions[node.id].y + node.height))
      - Math.min(...nodes.map((node) => positions[node.id].y)),
  });
  if (size(horizontal).width <= ARCHITECTURE_LAYOUT_ROW_WIDTH) return horizontal;
  if (nodes.length < 3) return vertical;

  const wrapped: DiagramLayoutPositions = {};
  let x = margin.x;
  let y = margin.y;
  let rowHeight = 0;
  for (const node of [...nodes].sort((left, right) => (
    horizontal[left.id].x - horizontal[right.id].x
    || horizontal[left.id].y - horizontal[right.id].y
    || left.id.localeCompare(right.id)
  ))) {
    if (x > margin.x && x + node.width > margin.x + ARCHITECTURE_LAYOUT_ROW_WIDTH) {
      x = margin.x;
      y += rowHeight + ARCHITECTURE_GROUP_VERTICAL_GAP;
      rowHeight = 0;
    }
    wrapped[node.id] = { x, y };
    x += node.width + ARCHITECTURE_GROUP_HORIZONTAL_GAP;
    rowHeight = Math.max(rowHeight, node.height);
  }
  const fitCost = (positions: DiagramLayoutPositions) => {
    const bounds = size(positions);
    const targetHeight = ARCHITECTURE_LAYOUT_ROW_WIDTH / ARCHITECTURE_LAYOUT_TARGET_RATIO;
    const overflow = Math.max(bounds.width / ARCHITECTURE_LAYOUT_ROW_WIDTH, bounds.height / targetHeight);
    const aspectError = Math.abs(Math.log((bounds.width / bounds.height) / ARCHITECTURE_LAYOUT_TARGET_RATIO));
    return overflow + aspectError * 0.2;
  };
  return fitCost(wrapped) < fitCost(vertical) ? wrapped : vertical;
};

const wrapArchitectureGroups = (
  document: DiagramDocument,
  positions: DiagramLayoutPositions,
) => {
  const nodeById = new Map(document.nodes.map((node) => [node.id, node]));
  const topLevelBoundaries = document.nodes.filter((node) => (
    node.shape === "boundary" && (!node.parentId || nodeById.get(node.parentId)?.shape !== "boundary")
  ));
  if (topLevelBoundaries.length < 2) return positions;

  const groups = topLevelBoundaries.flatMap((boundary) => {
    const members = document.nodes.filter((node) => (
      node.shape !== "boundary"
      && architectureTopLevelBoundaryId(node.id, nodeById) === boundary.id
      && positions[node.id]
    ));
    if (members.length === 0) return [];
    const left = Math.min(...members.map((node) => positions[node.id].x));
    const top = Math.min(...members.map((node) => positions[node.id].y));
    const right = Math.max(...members.map((node) => positions[node.id].x + node.width));
    const bottom = Math.max(...members.map((node) => positions[node.id].y + node.height));
    return [{
      boundary,
      members: document.nodes.filter((node) => (
        node.id === boundary.id || architectureTopLevelBoundaryId(node.id, nodeById) === boundary.id
      )),
      left,
      top,
      width: Math.max(260, right - left + ARCHITECTURE_GROUP_PAD_X * 2),
      height: Math.max(180, bottom - top + ARCHITECTURE_GROUP_PAD_Y + ARCHITECTURE_GROUP_PAD_X),
    }];
  }).sort((left, right) => left.left - right.left || left.top - right.top || left.boundary.id.localeCompare(right.boundary.id));
  if (groups.length < 2) return positions;

  const contentLeft = Math.min(...groups.map((group) => group.left - ARCHITECTURE_GROUP_PAD_X));
  const contentRight = Math.max(...groups.map((group) => group.left - ARCHITECTURE_GROUP_PAD_X + group.width));
  if (contentRight - contentLeft <= ARCHITECTURE_LAYOUT_ROW_WIDTH) return positions;

  let cursorX = ARCHITECTURE_ORIGIN;
  let cursorY = ARCHITECTURE_ORIGIN;
  let rowHeight = 0;
  for (const group of groups) {
    if (cursorX > ARCHITECTURE_ORIGIN && cursorX + group.width > ARCHITECTURE_ORIGIN + ARCHITECTURE_LAYOUT_ROW_WIDTH) {
      cursorX = ARCHITECTURE_ORIGIN;
      cursorY += rowHeight + ARCHITECTURE_GROUP_VERTICAL_GAP;
      rowHeight = 0;
    }
    const deltaX = cursorX + ARCHITECTURE_GROUP_PAD_X - group.left;
    const deltaY = cursorY + ARCHITECTURE_GROUP_PAD_Y - group.top;
    for (const node of group.members) {
      const position = positions[node.id] ?? { x: node.x, y: node.y };
      positions[node.id] = { x: position.x + deltaX, y: position.y + deltaY };
    }
    cursorX += group.width + ARCHITECTURE_GROUP_HORIZONTAL_GAP;
    rowHeight = Math.max(rowHeight, group.height);
  }
  return positions;
};

const placeUnpositionedArchitectureNodes = (
  document: DiagramDocument,
  positions: DiagramLayoutPositions,
) => {
  const nodeById = new Map(document.nodes.map((node) => [node.id, node]));
  const detached = document.nodes.filter((node) => (
    node.shape !== "boundary"
    && !positions[node.id]
    && !architectureTopLevelBoundaryId(node.id, nodeById)
  )).sort((left, right) => left.y - right.y || left.x - right.x || left.id.localeCompare(right.id));
  if (detached.length === 0) return positions;

  const placed = document.nodes.filter((node) => node.shape !== "boundary" && positions[node.id]);
  const contentLeft = placed.length > 0
    ? Math.min(...placed.map((node) => positions[node.id].x))
    : ARCHITECTURE_ORIGIN;
  const contentBottom = placed.length > 0
    ? Math.max(...placed.map((node) => positions[node.id].y + node.height))
    : ARCHITECTURE_ORIGIN;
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

const placeEmptyArchitectureBoundaries = (
  document: DiagramDocument,
  positions: DiagramLayoutPositions,
) => {
  const nodeById = new Map(document.nodes.map((node) => [node.id, node]));
  const empty = document.nodes.filter((node) => (
    node.shape === "boundary"
    && !node.parentId
    && !document.nodes.some((member) => (
      member.shape !== "boundary" && architectureTopLevelBoundaryId(member.id, nodeById) === node.id
    ))
  )).sort((left, right) => left.y - right.y || left.x - right.x || left.id.localeCompare(right.id));
  if (empty.length === 0) return positions;

  const emptyIds = new Set(empty.map((node) => node.id));
  const placed = document.nodes.filter((node) => (
    positions[node.id]
    && !emptyIds.has(node.id)
    && !empty.some((boundary) => architectureTopLevelBoundaryId(node.id, nodeById) === boundary.id)
  ));
  const contentBottom = placed.length > 0
    ? Math.max(...placed.map((node) => positions[node.id].y + node.height))
    : ARCHITECTURE_ORIGIN - ARCHITECTURE_GROUP_VERTICAL_GAP;
  let cursorX = ARCHITECTURE_ORIGIN;
  let cursorY = contentBottom + ARCHITECTURE_GROUP_VERTICAL_GAP;
  let rowHeight = 0;
  for (const boundary of empty) {
    if (cursorX > ARCHITECTURE_ORIGIN
      && cursorX + boundary.width > ARCHITECTURE_ORIGIN + ARCHITECTURE_LAYOUT_ROW_WIDTH) {
      cursorX = ARCHITECTURE_ORIGIN;
      cursorY += rowHeight + ARCHITECTURE_GROUP_VERTICAL_GAP;
      rowHeight = 0;
    }
    const deltaX = cursorX - positions[boundary.id].x;
    const deltaY = cursorY - positions[boundary.id].y;
    for (const node of document.nodes) {
      if (node.id !== boundary.id && architectureTopLevelBoundaryId(node.id, nodeById) !== boundary.id) continue;
      positions[node.id] = { x: positions[node.id].x + deltaX, y: positions[node.id].y + deltaY };
    }
    cursorX += boundary.width + ARCHITECTURE_GROUP_HORIZONTAL_GAP;
    rowHeight = Math.max(rowHeight, boundary.height);
  }
  return positions;
};

export const computeArchitectureLayout = (document: DiagramDocument, options: DiagramLayoutOptions) => {
  const direction = options.direction ?? "left-to-right";
  const nodeById = new Map(document.nodes.map((node) => [node.id, node]));
  const topLevelBoundaries = document.nodes.filter((node) => (
    node.shape === "boundary" && (!node.parentId || nodeById.get(node.parentId)?.shape !== "boundary")
  ));
  const groups = topLevelBoundaries.flatMap((boundary) => {
    const members = document.nodes.filter((node) => (
      node.shape !== "boundary" && architectureTopLevelBoundaryId(node.id, nodeById) === boundary.id
    ));
    return members.length > 0 ? [{ boundary, members }] : [];
  });
  if (groups.length === 0) {
    const positions = layoutArchitectureGraph(
      document.nodes.filter((node) => node.shape !== "boundary"),
      document.edges,
      direction,
      ARCHITECTURE_LAYOUT_SPACING,
      { x: 32, y: 32 },
    );
    for (const boundary of document.nodes.filter((node) => node.shape === "boundary")) {
      positions[boundary.id] = { x: boundary.x, y: boundary.y };
    }
    return placeEmptyArchitectureBoundaries(document, positions);
  }

  const innerByGroup = new Map<string, DiagramLayoutPositions>();
  const groupMetaNodes = groups.map((group) => {
    const memberIds = new Set(group.members.map((node) => node.id));
    const intraEdges = document.edges.filter((edge) => memberIds.has(edge.source) && memberIds.has(edge.target));
    const crossEdgeCount = document.edges.filter((edge) => (
      memberIds.has(edge.source) !== memberIds.has(edge.target)
    )).length;
    // Cross-boundary relations need separate vertical lanes beside their nodes.
    // Keep sparse groups compact while giving dense groups room for labels.
    const nodeGap = Math.min(112, ARCHITECTURE_LAYOUT_SPACING.node
      + Math.round(crossEdgeCount / group.members.length * 22));
    const inner = layoutArchitectureGraph(
      group.members,
      intraEdges,
      direction,
      { ...ARCHITECTURE_LAYOUT_SPACING, node: nodeGap },
      { x: 0, y: 0 },
      ARCHITECTURE_LAYOUT_ROW_WIDTH - ARCHITECTURE_GROUP_PAD_X * 2,
    );
    const left = Math.min(...group.members.map((node) => inner[node.id].x));
    const top = Math.min(...group.members.map((node) => inner[node.id].y));
    const normalized = Object.fromEntries(group.members.map((node) => [node.id, {
      x: inner[node.id].x - left,
      y: inner[node.id].y - top,
    }]));
    innerByGroup.set(group.boundary.id, normalized);
    const width = Math.max(...group.members.map((node) => normalized[node.id].x + node.width));
    const height = Math.max(...group.members.map((node) => normalized[node.id].y + node.height));
    return {
      id: group.boundary.id,
      width: Math.max(260, width + ARCHITECTURE_GROUP_PAD_X * 2),
      height: Math.max(180, height + ARCHITECTURE_GROUP_PAD_Y + ARCHITECTURE_GROUP_PAD_X),
    };
  });

  const connectedIds = new Set<string>();
  for (const edge of document.edges) {
    connectedIds.add(edge.source);
    connectedIds.add(edge.target);
  }
  const connectedFree = document.nodes.filter((node) => (
    node.shape !== "boundary"
    && !architectureTopLevelBoundaryId(node.id, nodeById)
    && connectedIds.has(node.id)
  ));
  const metaNodes = [
    ...groupMetaNodes,
    ...connectedFree.map((node) => ({ id: node.id, width: node.width, height: node.height })),
  ];
  const metaNodeIds = new Set(metaNodes.map((node) => node.id));
  const metaId = (nodeId: string) => {
    const groupId = architectureTopLevelBoundaryId(nodeId, nodeById);
    if (groupId && metaNodeIds.has(groupId)) return groupId;
    return metaNodeIds.has(nodeId) ? nodeId : undefined;
  };
  const seenMetaEdges = new Set<string>();
  const metaEdges: Array<{ source: string; target: string }> = [];
  for (const edge of document.edges) {
    const sourceId = metaId(edge.source);
    const targetId = metaId(edge.target);
    if (!sourceId || !targetId || sourceId === targetId) continue;
    const key = `${sourceId}\0${targetId}`;
    if (seenMetaEdges.has(key)) continue;
    seenMetaEdges.add(key);
    metaEdges.push({ source: sourceId, target: targetId });
  }

  const metaMargin = { x: ARCHITECTURE_ORIGIN, y: ARCHITECTURE_ORIGIN };
  const metaPositions = layoutArchitectureMetaGraph(
    metaNodes,
    metaEdges,
    direction,
    metaMargin,
  );
  const metaSizeById = new Map(metaNodes.map((node) => [node.id, { width: node.width, height: node.height }]));
  for (const group of groups) {
    if (group.members.length < 2) continue;
    const memberIds = new Set(group.members.map((node) => node.id));
    const intraConnectedIds = new Set<string>();
    for (const edge of document.edges) {
      if (memberIds.has(edge.source) && memberIds.has(edge.target)) {
        intraConnectedIds.add(edge.source);
        intraConnectedIds.add(edge.target);
      }
    }
    const barycenter = new Map<string, number>();
    for (const member of group.members) {
      const targetCoords: number[] = [];
      for (const edge of document.edges) {
        const otherId = edge.source === member.id
          ? edge.target
          : edge.target === member.id
            ? edge.source
            : undefined;
        if (!otherId || memberIds.has(otherId)) continue;
        const otherMeta = metaId(otherId);
        if (!otherMeta) continue;
        const pos = metaPositions[otherMeta];
        const sz = metaSizeById.get(otherMeta);
        if (!pos || !sz) continue;
        targetCoords.push(direction === "top-to-bottom" ? pos.x + sz.width / 2 : pos.y + sz.height / 2);
      }
      if (targetCoords.length > 0) {
        barycenter.set(member.id, targetCoords.reduce((sum, val) => sum + val, 0) / targetCoords.length);
      }
    }
    if (barycenter.size < 2) continue;
    const inner = innerByGroup.get(group.boundary.id)!;
    const rankBuckets = new Map<number, typeof group.members>();
    for (const member of group.members) {
      const primary = direction === "top-to-bottom" ? inner[member.id].y : inner[member.id].x;
      const key = Math.round(primary / 16);
      const bucket = rankBuckets.get(key) ?? [];
      bucket.push(member);
      rankBuckets.set(key, bucket);
    }
    let reordered = false;
    for (const bucket of rankBuckets.values()) {
      const freeInRank = bucket.filter((member) => !intraConnectedIds.has(member.id) && barycenter.has(member.id));
      if (freeInRank.length < 2) continue;
      const currentOrder = [...freeInRank].sort((left, right) => (
        direction === "top-to-bottom"
          ? inner[left.id].x - inner[right.id].x
          : inner[left.id].y - inner[right.id].y
      ));
      const desiredOrder = [...currentOrder].sort((left, right) => (
        barycenter.get(left.id)! - barycenter.get(right.id)!
        || currentOrder.indexOf(left) - currentOrder.indexOf(right)
      ));
      if (desiredOrder.every((member, index) => member.id === currentOrder[index].id)) continue;
      const slots = currentOrder.map((member) => ({
        start: direction === "top-to-bottom" ? inner[member.id].x : inner[member.id].y,
        size: direction === "top-to-bottom" ? member.width : member.height,
      }));
      const gaps = slots.slice(1).map((slot, index) => Math.max(0, slot.start - (slots[index].start + slots[index].size)));
      let cursor = slots[0].start;
      desiredOrder.forEach((member, index) => {
        if (direction === "top-to-bottom") {
          inner[member.id] = { x: cursor, y: inner[member.id].y };
          cursor += member.width + (gaps[index] ?? 0);
        } else {
          inner[member.id] = { x: inner[member.id].x, y: cursor };
          cursor += member.height + (gaps[index] ?? 0);
        }
      });
      reordered = true;
    }
    if (reordered) {
      const minLeft = Math.min(...group.members.map((node) => inner[node.id].x));
      const minTop = Math.min(...group.members.map((node) => inner[node.id].y));
      if (minLeft !== 0 || minTop !== 0) {
        for (const member of group.members) {
          inner[member.id] = { x: inner[member.id].x - minLeft, y: inner[member.id].y - minTop };
        }
      }
    }
  }

  const positions: DiagramLayoutPositions = Object.fromEntries(
    document.nodes.filter((node) => node.shape === "boundary").map((node) => [node.id, { x: node.x, y: node.y }]),
  );
  for (const group of groups) {
    const inner = innerByGroup.get(group.boundary.id)!;
    const origin = metaPositions[group.boundary.id];
    for (const member of group.members) {
      positions[member.id] = {
        x: origin.x + ARCHITECTURE_GROUP_PAD_X + inner[member.id].x,
        y: origin.y + ARCHITECTURE_GROUP_PAD_Y + inner[member.id].y,
      };
    }
  }
  for (const node of connectedFree) {
    const position = metaPositions[node.id];
    if (position) positions[node.id] = position;
  }

  wrapArchitectureGroups(document, positions);
  placeUnpositionedArchitectureNodes(document, positions);
  return placeEmptyArchitectureBoundaries(document, positions);
};

export const finalizeArchitectureLayout = (document: DiagramDocument) => {
  const nodeById = new Map(document.nodes.map((node) => [node.id, node]));
  const boundaryDepth = (nodeId: string) => {
    let depth = 0;
    let current = nodeById.get(nodeId);
    const visited = new Set<string>();
    while (current?.parentId && !visited.has(current.parentId)) {
      visited.add(current.parentId);
      depth += 1;
      current = nodeById.get(current.parentId);
    }
    return depth;
  };
  const boundaries = document.nodes
    .filter((node) => node.shape === "boundary")
    .sort((left, right) => boundaryDepth(right.id) - boundaryDepth(left.id));
  for (const boundary of boundaries) {
    const children = document.nodes.filter((node) => node.parentId === boundary.id);
    if (children.length === 0) continue;
    const left = Math.min(...children.map((node) => node.x)) - 36;
    const top = Math.min(...children.map((node) => node.y)) - 56;
    const right = Math.max(...children.map((node) => node.x + node.width)) + 36;
    const bottom = Math.max(...children.map((node) => node.y + node.height)) + 36;
    boundary.x = left;
    boundary.y = top;
    boundary.width = Math.max(260, right - left);
    boundary.height = Math.max(180, bottom - top);
  }

  const topLevelBoundaries = boundaries
    .filter((boundary) => !boundary.parentId)
    .sort((left, right) => left.y - right.y || left.x - right.x);
  const placed: typeof topLevelBoundaries = [];
  const shiftGroup = (boundaryId: string, deltaY: number) => {
    for (const node of document.nodes) {
      let current = node;
      const visited = new Set<string>();
      while (current.parentId && !visited.has(current.parentId)) {
        visited.add(current.parentId);
        if (current.parentId === boundaryId) {
          node.y += deltaY;
          break;
        }
        const parent = nodeById.get(current.parentId);
        if (!parent) break;
        current = parent;
      }
    }
    nodeById.get(boundaryId)!.y += deltaY;
  };
  for (const boundary of topLevelBoundaries) {
    const overlappingBottom = placed
      .filter((other) => boundary.x < other.x + other.width + 40 && boundary.x + boundary.width + 40 > other.x)
      .reduce((bottom, other) => Math.max(bottom, other.y + other.height), Number.NEGATIVE_INFINITY);
    if (Number.isFinite(overlappingBottom) && boundary.y < overlappingBottom + 40) {
      shiftGroup(boundary.id, overlappingBottom + 40 - boundary.y);
    }
    placed.push(boundary);
  }

  const minX = Math.min(...document.nodes.map((node) => node.x));
  const minY = Math.min(...document.nodes.map((node) => node.y));
  const deltaX = minX < ARCHITECTURE_ORIGIN ? ARCHITECTURE_ORIGIN - minX : 0;
  const deltaY = minY < ARCHITECTURE_ORIGIN ? ARCHITECTURE_ORIGIN - minY : 0;
  if (deltaX === 0 && deltaY === 0) return;
  for (const node of document.nodes) {
    node.x += deltaX;
    node.y += deltaY;
  }
};
