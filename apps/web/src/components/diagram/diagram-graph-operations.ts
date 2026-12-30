import type { Graph } from "@antv/x6";
import {
  MIND_MAP_CONNECTOR_NAME,
  architectureEdgeVisual,
  architectureNodeVisual,
  flowchartNodeVisual,
  mindMapBranchSides,
  mindMapEdgeLineAttrs,
  mindMapEdgeTerminal,
  mindMapEdgeVisual,
  mindMapNodePresentation,
  mindMapNodeRole,
  mindMapSiblingSpan,
  mindMapTopicMarkup,
  resolveArchitectureSurface,
  resolveFlowchartSurface,
  resolveMindMapNodeStyle,
  type DiagramDocument,
  type DiagramStructure,
  type DiagramTheme,
} from "@edgeever/shared";
import { computeDiagramLayoutResult } from "@/lib/diagram-layout";
import { resolveDiagramPalette, type DiagramAppearance } from "@/lib/diagram-theme";
import type { EdgeData, NodeData } from "./diagram-types";
import {
  diagramEdgeLabel,
  edgeMetadata,
  graphToDocument,
  nodeAttrs,
  nodeMetadata,
  refreshNodeLabel,
} from "./diagram-graph-cells";
import {
  applyDiagramSurface,
  ensureDiagramPaperContainsNodes,
  getDiagramScroller,
  resolveDiagramNodeImageHref,
} from "./diagram-viewport";

export const applyMindMapHierarchy = (
  graph: Graph,
  theme: DiagramTheme,
  appearance: DiagramAppearance,
  structure?: DiagramStructure,
) => {
  const palette = resolveDiagramPalette(theme, appearance);
  const nodes = graph.getNodes().map((node) => ({
    id: node.id,
    parentId: node.getData<NodeData>()?.parentId,
    ...node.getPosition(),
    ...node.getSize(),
  }));
  for (const node of graph.getNodes()) {
    const data = node.getData<NodeData>();
    const size = node.getSize();
    const role = mindMapNodeRole(nodes, node.id);
    const presentation = mindMapNodePresentation(data?.label ?? "", role, structure, data);
    const imageHref = data?.imageResourceId ? resolveDiagramNodeImageHref(data.imageResourceId) : undefined;
    const { visual } = resolveMindMapNodeStyle(
      nodes,
      node.id,
      palette,
      theme,
      appearance,
      { ...size, imageRect: presentation.imageRect, labelOffsetY: presentation.labelOffsetY },
      structure,
      imageHref,
    );
    node.setMarkup(mindMapTopicMarkup(structure, role, Boolean(imageHref)));
    node.attr("body", visual.body);
    node.attr("underline", visual.underline);
    if (visual.nodeImage) node.attr("nodeImage", visual.nodeImage);
    else node.removeAttrByPath("nodeImage");
    // A pasted branch gets its final font and line breaks only after its parent is in the graph.
    if (data?.customWidth && node.attr("label/text") !== presentation.text) {
      node.attr("label/text", presentation.text);
    }
    node.attr("label/fill", visual.label.fill);
    node.attr("label/fontSize", visual.label.fontSize);
    node.attr("label/fontWeight", visual.label.fontWeight);
    node.attr("label/fontFamily", visual.label.fontFamily);
    node.attr("label/lineHeight", visual.label.lineHeight);
    node.attr("label/refX", visual.label.refX ?? "50%");
    node.attr("label/refY", visual.label.refY);
    node.attr("label/textAnchor", visual.label.textAnchor);
    node.attr("label/textVerticalAnchor", visual.label.textVerticalAnchor);
  }
  for (const edge of graph.getEdges()) {
    const sourceId = edge.getSourceCellId();
    const targetId = edge.getTargetCellId();
    const source = nodes.find((node) => node.id === sourceId);
    const target = nodes.find((node) => node.id === targetId);
    if (!source || !target) continue;
    const sourceRole = mindMapNodeRole(nodes, source.id);
    const targetStyle = resolveMindMapNodeStyle(nodes, target.id, palette, theme, appearance, target, structure);
    const visual = mindMapEdgeVisual(sourceRole, palette, targetStyle.tint);
    const sides = mindMapBranchSides(source, target, structure);
    const sourceTerminal = mindMapEdgeTerminal(source, sourceRole, sides.source, structure);
    const targetTerminal = mindMapEdgeTerminal(target, targetStyle.role, sides.target, structure);
    const braceSpan = structure === "brace" ? mindMapSiblingSpan(nodes, sourceId) : null;
    const line = mindMapEdgeLineAttrs(structure, visual.stroke);
    edge.setSource({ cell: sourceId, ...sourceTerminal });
    edge.setTarget({ cell: targetId, ...targetTerminal });
    edge.setConnector(MIND_MAP_CONNECTOR_NAME, {
      sourceWidth: visual.sourceWidth,
      targetWidth: visual.targetWidth,
      structure,
      ...(braceSpan ? { braceTop: braceSpan.top, braceBottom: braceSpan.bottom } : {}),
    });
    edge.attr("line/stroke", visual.stroke);
    edge.attr("line/fill", line.fill);
    edge.attr("line/strokeWidth", line.strokeWidth);
    edge.attr("line/strokeLinejoin", line.strokeLinejoin);
    edge.attr("line/strokeLinecap", line.strokeLinecap);
    edge.attr("line/targetMarker", null);
    edge.attr("line/sourceMarker", null);
  }
};

export const applyMindMapOutlineDocument = (
  graph: Graph,
  nextDocument: DiagramDocument,
  structureChanged: boolean,
  theme: DiagramTheme,
  appearance: DiagramAppearance,
  structure: DiagramStructure,
) => {
  const nextNodeIds = new Set(nextDocument.nodes.map((node) => node.id));
  const nextEdgeIds = new Set(nextDocument.edges.map((edge) => edge.id));
  const changedNodeIds = new Set<string>();
  graph.cleanSelection();
  graph.startBatch("outline");
  try {
    for (const edge of graph.getEdges()) {
      if (!nextEdgeIds.has(edge.id)) edge.remove();
    }
    for (const node of graph.getNodes()) {
      if (!nextNodeIds.has(node.id)) node.remove();
    }
    for (const nextNode of nextDocument.nodes) {
      const current = graph.getCellById(nextNode.id);
      if (!current?.isNode()) {
        graph.addNode(nodeMetadata(nextNode, theme, "mind-map", appearance, structure));
        changedNodeIds.add(nextNode.id);
        continue;
      }
      const data = current.getData<NodeData>();
      if (data?.label !== nextNode.label || data?.parentId !== nextNode.parentId) {
        current.setData({ ...data, label: nextNode.label, parentId: nextNode.parentId });
        changedNodeIds.add(nextNode.id);
      }
    }
    for (const nextEdge of nextDocument.edges) {
      const current = graph.getCellById(nextEdge.id);
      if (!current?.isEdge()) {
        graph.addEdge(edgeMetadata(nextEdge, "mind-map", theme, appearance, structure));
        continue;
      }
      if (current.getSourceCellId() !== nextEdge.source) current.setSource({ cell: nextEdge.source });
      if (current.getTargetCellId() !== nextEdge.target) current.setTarget({ cell: nextEdge.target });
    }
    for (const [index, nextNode] of nextDocument.nodes.entries()) {
      const current = graph.getCellById(nextNode.id);
      if (!current?.isNode()) continue;
      if (structureChanged) current.position(current.getPosition().x, index * 80);
      if (structureChanged || changedNodeIds.has(nextNode.id)) {
        refreshNodeLabel(current, nextNode.label, structure);
      }
    }
    if (structureChanged) {
      const layout = computeDiagramLayoutResult(graphToDocument(graph, "mind-map", theme, structure));
      for (const nodeId of layout.nodeOrder) {
        const node = graph.getCellById(nodeId);
        const geometry = layout.nodes[nodeId];
        if (!node?.isNode() || !geometry) continue;
        node.position(geometry.x, geometry.y);
        node.resize(geometry.width, geometry.height);
      }
    }
    if (structureChanged || changedNodeIds.size > 0) applyMindMapHierarchy(graph, theme, appearance, structure);
  } finally {
    graph.stopBatch("outline");
  }
};

export const removeGraphSelection = (graph: Graph) => {
  const selected = graph.getSelectedCells();
  if (selected.length === 0) return false;
  const removalIds = new Set(selected.map((cell) => cell.id));
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const node of graph.getNodes()) {
      const parentId = node.getData<NodeData>()?.parentId;
      if (parentId && removalIds.has(parentId) && !removalIds.has(node.id)) {
        removalIds.add(node.id);
        expanded = true;
      }
    }
  }
  const cells = [...removalIds].map((id) => graph.getCellById(id)).filter((cell) => Boolean(cell));
  graph.startBatch("remove");
  for (const cell of cells) {
    if (cell.isNode()) graph.removeConnectedEdges(cell);
  }
  graph.removeCells(cells);
  graph.stopBatch("remove");
  return true;
};

export const relayoutMindMapNodes = (
  graph: Graph,
  theme: DiagramTheme,
  structure: DiagramStructure,
  resize = false,
) => {
  const layout = computeDiagramLayoutResult(graphToDocument(graph, "mind-map", theme, structure));
  for (const nodeId of layout.nodeOrder) {
    const targetCell = graph.getCellById(nodeId);
    const geometry = layout.nodes[nodeId];
    if (!targetCell?.isNode() || !geometry) continue;
    const currentPosition = targetCell.getPosition();
    if (currentPosition.x !== geometry.x || currentPosition.y !== geometry.y) {
      targetCell.position(geometry.x, geometry.y);
    }
    if (resize) {
      const currentSize = targetCell.getSize();
      if (currentSize.width !== geometry.width || currentSize.height !== geometry.height) {
        targetCell.resize(geometry.width, geometry.height);
      }
    }
  }
};

export const applyGraphPalette = (
  graph: Graph,
  theme: DiagramTheme,
  kind: DiagramDocument["kind"],
  appearance: DiagramAppearance,
  structure?: DiagramStructure,
) => {
  const palette = resolveDiagramPalette(theme, appearance);
  const scroller = getDiagramScroller(graph);
  scroller?.disableAutoResize();
  const historyEnabled = graph.isHistoryEnabled();
  if (historyEnabled) graph.disableHistory();
  try {
    for (const node of graph.getNodes()) {
      const data = node.getData<NodeData>();
      const shape = data?.shape ?? "process";
      refreshNodeLabel(node, data?.label ?? "", structure);
      const flowchartStyle = kind === "flowchart" ? flowchartNodeVisual(shape, appearance, node.getSize(), theme) : null;
      const architectureStyle = kind === "architecture"
        ? architectureNodeVisual(shape, appearance, node.getSize(), data?.resourceIcon, data?.color)
        : null;
      const attrs = flowchartStyle
        ?? (architectureStyle ? { body: architectureStyle.body, label: architectureStyle.label } : null)
        ?? nodeAttrs(shape, theme, appearance, shape === "topic" && !data?.parentId);
      node.attr("body", attrs.body);
      node.attr("label", { ...attrs.label, text: node.attr("label/text") ?? data?.label ?? "" });
      if (architectureStyle) {
        for (const [selector, selectorAttrs] of Object.entries(architectureStyle.attrs)) {
          node.attr(selector, selectorAttrs as Record<string, string | number | undefined>);
        }
      }
      const flowchartSurface = kind === "flowchart" ? resolveFlowchartSurface(appearance, theme) : null;
      const architectureSurface = kind === "architecture" ? resolveArchitectureSurface(appearance) : null;
      for (const port of node.getPorts()) {
        if (!port.id) continue;
        node.portProp(port.id, "attrs/circle", {
          stroke: flowchartSurface?.terminator.stroke ?? architectureSurface?.nodes.service.stroke ?? palette.topicStroke,
          fill: flowchartSurface?.canvas ?? architectureSurface?.canvas ?? palette.canvas,
        });
      }
    }
    const flowchartSurface = kind === "flowchart" ? resolveFlowchartSurface(appearance, theme) : null;
    for (const edge of graph.getEdges()) {
      const edgeKind = edge.getData<EdgeData>()?.kind;
      const architectureEdge = kind === "architecture"
        ? architectureEdgeVisual(edgeKind, appearance, edge.getData<EdgeData>()?.bidirectional)
        : null;
      edge.attr("line/stroke", architectureEdge?.stroke ?? (kind === "mind-map" ? palette.mindMapEdge : flowchartSurface?.edge ?? palette.flowEdge));
      if (architectureEdge) {
        edge.attr("line/strokeWidth", architectureEdge.strokeWidth);
        edge.attr("line/strokeDasharray", architectureEdge.strokeDasharray);
        edge.attr("line/sourceMarker", architectureEdge.sourceMarker);
        edge.attr("line/targetMarker", architectureEdge.targetMarker);
      }
      if (kind !== "mind-map") edge.attr("line/fill", "none");
      if (edge.getLabels().length > 0) {
        edge.setLabels(edge.getLabels().map((label) => diagramEdgeLabel(String(label.attrs?.label?.text ?? ""), palette, kind, appearance, theme, edgeKind)));
      }
    }
    if (kind === "mind-map") applyMindMapHierarchy(graph, theme, appearance, structure);
    applyDiagramSurface(graph, theme, appearance, kind);
  } finally {
    if (historyEnabled) graph.enableHistory();
    scroller?.enableAutoResize();
    ensureDiagramPaperContainsNodes(graph);
  }
};
