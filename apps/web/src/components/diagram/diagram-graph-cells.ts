import { Dom, type Graph, type Node } from "@antv/x6";
import {
  ARCHITECTURE_DIAGRAM_SCHEMA_VERSION,
  ARCHITECTURE_EDGE_LABEL_FONT_SIZE,
  ARCHITECTURE_EDGE_LABEL_LINE_HEIGHT,
  ARCHITECTURE_LABEL_FONT,
  ARCHITECTURE_NODE_FONT_SIZE,
  ARCHITECTURE_NODE_FONT_WEIGHT,
  ARCHITECTURE_NODE_LINE_HEIGHT,
  DIAGRAM_SCHEMA_VERSION,
  FLOWCHART_EDGE_LABEL_FONT_SIZE,
  FLOWCHART_EDGE_LABEL_LINE_HEIGHT,
  FLOWCHART_EDGE_ROUTER,
  FLOWCHART_LABEL_FONT,
  MIND_MAP_CONNECTOR_NAME,
  MIND_MAP_EDGE_LABEL_FONT_SIZE,
  MIND_MAP_EDGE_LABEL_LINE_HEIGHT,
  architectureEdgePorts,
  architectureEdgeRouter,
  architectureEdgeTerminals,
  architectureEdgeVisual,
  architectureIconOffset,
  architectureNodeVisual,
  architectureTerminalAnchor,
  flowchartEdgeIsStraight,
  flowchartEdgePorts,
  flowchartNodeVisual,
  isArchitectureNodeShape,
  mindMapEdgeLineAttrs,
  mindMapEdgeVisual,
  mindMapNodeImageBox,
  mindMapNodePresentation,
  mindMapNodeRole,
  mindMapTopicMarkup,
  resolveArchitectureSurface,
  resolveDiagramStructure,
  resolveFlowchartSurface,
  resolveMindMapNodeStyle,
  type DiagramDocument,
  type DiagramEdgeKind,
  type DiagramNodeShape,
  type DiagramStructure,
  type DiagramSummary,
  type DiagramTheme,
} from "@edgeever/shared";
import {
  architectureNodeHeight,
  compactArchitectureNodeSize,
  compactFlowchartNodeSize,
  flowchartNodePresentation,
} from "@/lib/diagram-layout";
import { resolveDiagramPalette, type DiagramAppearance } from "@/lib/diagram-theme";
import type { EdgeData, FlowPort, NodeData, NodeEditorState } from "./diagram-types";
import {
  FLOW_PORT_DOT_RADIUS,
  FLOW_PORT_HIT_RADIUS,
  isConnectableDiagram,
  resolveDiagramNodeImageHref,
  usesOrthogonalDiagramEdges,
} from "./diagram-viewport";

export const nodeAttrs = (
  shape: DiagramNodeShape,
  theme: DiagramTheme,
  appearance: DiagramAppearance,
  isRootTopic = false,
) => {
  const palette = resolveDiagramPalette(theme, appearance);
  const isTerminator = shape === "terminator";
  const isAccent = isRootTopic || isTerminator;
  return {
    body: {
      fill: isAccent ? palette.topicFill : palette.nodeFill,
      stroke: isAccent ? palette.topicStroke : palette.nodeStroke,
      strokeWidth: isAccent ? 1.5 : 1,
      rx: isTerminator ? 24 : 11,
      ry: isTerminator ? 24 : 11,
      ...(shape === "decision" ? { refPoints: "0,10 10,0 20,10 10,20" } : {}),
    },
    label: {
      fill: isAccent ? palette.topicText : palette.nodeText,
      fontSize: shape === "topic" ? 14 : 13,
      fontWeight: isAccent ? 650 : 500,
    },
  };
};

export const nodeEditorState = (
  graph: Graph,
  node: Node,
  theme: DiagramTheme,
  appearance: DiagramAppearance,
  host?: HTMLElement | null,
): NodeEditorState => {
  const data = node.getData<NodeData>();
  const bbox = node.getBBox();
  const topLeft = graph.localToClient({ x: bbox.x, y: bbox.y });
  const bottomRight = graph.localToClient({ x: bbox.x + bbox.width, y: bbox.y + bbox.height });
  const origin = (host ?? graph.container).getBoundingClientRect();
  const isRootTopic = data?.shape === "topic" && !data.parentId;
  const mindNodes = graph.getNodes().map((item) => ({
    id: item.id,
    parentId: item.getData<NodeData>()?.parentId,
    ...item.getPosition(),
    ...item.getSize(),
  }));
  const mindRole = data?.shape === "topic" ? mindMapNodeRole(mindNodes, node.id) : null;
  const mindImageBox = mindRole ? mindMapNodeImageBox(data) : null;
  const mindPresentation = mindRole
    ? mindMapNodePresentation(data?.label ?? "", mindRole, undefined, data)
    : null;
  const mindStyle = mindRole
    ? resolveMindMapNodeStyle(
      mindNodes,
      node.id,
      resolveDiagramPalette(theme, appearance),
      theme,
      appearance,
      { ...node.getSize(), imageRect: mindPresentation?.imageRect, labelOffsetY: mindPresentation?.labelOffsetY },
      undefined,
      data?.imageResourceId ? resolveDiagramNodeImageHref(data.imageResourceId) : undefined,
    )
    : null;
  const flowchartStyle = !mindRole && (data?.shape === "process" || data?.shape === "decision" || data?.shape === "terminator")
    ? flowchartNodeVisual(data.shape, appearance, node.getSize(), theme)
    : null;
  const architectureStyle = !mindRole && !flowchartStyle && data?.shape && isArchitectureNodeShape(data.shape)
    ? architectureNodeVisual(data.shape, appearance, node.getSize(), data.resourceIcon)
    : null;
  const attrs = mindStyle
    ? mindStyle.visual
    : flowchartStyle ?? architectureStyle ?? nodeAttrs(data?.shape ?? "process", theme, appearance, isRootTopic);
  const scaleX = graph.scale().sx;
  const scaleY = graph.scale().sy;
  const boxTop = topLeft.y - origin.top;
  const boxHeight = Math.max(1, bottomRight.y - topLeft.y);
  const imageBottomOffset = mindImageBox && mindPresentation?.imageRect
    ? (mindPresentation.imageRect.y + mindPresentation.imageRect.height) * scaleY
    : 0;
  const editorTop = imageBottomOffset > 0 ? boxTop + imageBottomOffset : boxTop;
  const editorHeight = imageBottomOffset > 0 ? Math.max(28, boxHeight - imageBottomOffset) : boxHeight;
  return {
    nodeId: node.id,
    originalValue: data?.label ?? "",
    value: data?.label ?? "",
    allowEmpty: Boolean(mindRole && data?.imageResourceId),
    shape: data?.shape ?? "process",
    left: topLeft.x - origin.left,
    top: editorTop,
    width: Math.max(1, bottomRight.x - topLeft.x),
    height: editorHeight,
    fontSize: (mindRole ? attrs.label.fontSize : data?.shape === "topic" ? 14 : 13) * scaleX,
    color: String(attrs.label.fill),
    background: String(attrs.body.fill === "transparent"
      ? (architectureStyle ? resolveArchitectureSurface(appearance).canvas : resolveDiagramPalette(theme, appearance).canvas)
      : attrs.body.fill),
    borderColor: String(attrs.body.stroke),
  };
};

// Reuse X6's measured text wrapping so on-screen labels and SVG/PNG exports agree.
export const diagramNodePresentation = (
  node: DiagramDocument["nodes"][number],
  kind: DiagramDocument["kind"],
  allNodes: Array<{ id: string; parentId?: string }> = [node],
  structure?: DiagramStructure,
) => {
  if (kind === "flowchart") return flowchartNodePresentation(node.shape, node.label);
  if (kind === "mind-map") {
    return mindMapNodePresentation(node.label, mindMapNodeRole(allNodes, node.id), structure, {
      imageResourceId: node.imageResourceId,
      imageWidth: node.imageWidth,
      imageHeight: node.imageHeight,
      imageDisplaySize: node.imageDisplaySize,
    });
  }
  const size = kind === "architecture"
    ? compactArchitectureNodeSize(node.shape, node)
    : compactFlowchartNodeSize(node.shape);
  if (node.shape === "boundary") return { ...size, text: node.label };
  const fontSize = kind === "architecture" ? ARCHITECTURE_NODE_FONT_SIZE : 13;
  const lineHeight = kind === "architecture" ? ARCHITECTURE_NODE_LINE_HEIGHT : 18;
  const textWidth = kind === "architecture" ? Math.max(40, size.width - 66) : size.width - 24;
  const text = Dom.breakText(node.label, { width: textWidth, height: 10000 }, {
    fontSize, "font-size": fontSize, "font-weight": kind === "architecture" ? ARCHITECTURE_NODE_FONT_WEIGHT : !node.parentId ? 650 : 500,
    lineHeight,
  });
  const lineCount = text.split("\n").length;
  return {
    ...size,
    height: kind === "architecture"
      ? architectureNodeHeight(node.shape, lineCount, node.height)
      : Math.max(size.height, lineCount * lineHeight + 16),
    text,
  };
};

export const refreshNodeLabel = (node: Node, label: string, structure?: DiagramStructure) => {
  const data = node.getData<NodeData>();
  const shape = data?.shape ?? "process";
  if (shape === "boundary") {
    node.attr("label/text", label);
    return;
  }
  const kind = shape === "topic" ? "mind-map" : isArchitectureNodeShape(shape) ? "architecture" : "flowchart";
  const graphNodes = kind === "mind-map" ? node.model?.getNodes() : undefined;
  const allNodes = graphNodes?.map((item) => ({
    id: item.id,
    parentId: item.getData<NodeData>()?.parentId,
  }));
  const presentation = diagramNodePresentation({ id: node.id, ...node.getPosition(), ...node.getSize(), ...data, shape, label }, kind, allNodes, structure);
  const currentSize = node.getSize();
  if (currentSize.width !== presentation.width || currentSize.height !== presentation.height) {
    node.resize(presentation.width, presentation.height);
  }
  node.attr("label/text", presentation.text);
  if (kind === "architecture") {
    const bodyVisual = architectureNodeVisual(shape, "light", { width: presentation.width, height: presentation.height }, data?.resourceIcon, data?.color).body;
    node.attr("body/rx", bodyVisual.rx);
    node.attr("body/ry", bodyVisual.ry);
    const iconY = architectureIconOffset(presentation.height);
    node.attr("iconFrame/y", iconY);
    for (const selector of Object.keys(node.getAttrs()).filter((name) => name.startsWith("architectureIcon"))) {
      node.attr(`${selector}/transform`, `translate(15 ${iconY + 5})`);
    }
  }
};

export const flowPortGroup = (
  position: FlowPort,
  palette: ReturnType<typeof resolveDiagramPalette>,
) => ({
  position,
  markup: [
    { tagName: "circle", selector: "hitArea", className: "edgeever-flow-port-hit-area" },
    { tagName: "circle", selector: "circle", className: "edgeever-flow-port-dot" },
  ],
  attrs: {
    hitArea: {
      r: FLOW_PORT_HIT_RADIUS,
      magnet: true,
      fill: "transparent",
      stroke: "transparent",
      pointerEvents: "all",
    },
    circle: {
      r: FLOW_PORT_DOT_RADIUS,
      stroke: palette.topicStroke,
      fill: palette.canvas,
      strokeWidth: 2,
      pointerEvents: "none",
    },
  },
});

export const nodeMetadata = (
  node: DiagramDocument["nodes"][number] & { summary?: DiagramSummary },
  theme: DiagramTheme,
  kind: DiagramDocument["kind"],
  appearance: DiagramAppearance,
  structure?: DiagramStructure,
) => {
  const isDecision = node.shape === "decision";
  const isRootTopic = node.shape === "topic" && !node.parentId;
  const palette = resolveDiagramPalette(theme, appearance);
  const mindPresentation = kind === "mind-map"
    ? mindMapNodePresentation(node.label, mindMapNodeRole([node], node.id), structure, node)
    : null;
  const presentation = mindPresentation ?? diagramNodePresentation(node, kind, [node], structure);
  const size = { width: presentation.width, height: presentation.height };
  const imageHref = kind === "mind-map" && node.imageResourceId
    ? resolveDiagramNodeImageHref(node.imageResourceId)
    : undefined;
  const mindStyle = kind === "mind-map"
    ? resolveMindMapNodeStyle(
      [node],
      node.id,
      palette,
      theme,
      appearance,
      { ...size, imageRect: mindPresentation?.imageRect, labelOffsetY: mindPresentation?.labelOffsetY },
      structure,
      imageHref,
    )
    : null;
  const flowchartStyle = kind === "flowchart" ? flowchartNodeVisual(node.shape, appearance, size, theme) : null;
  const architectureStyle = kind === "architecture"
    ? architectureNodeVisual(node.shape, appearance, size, node.resourceIcon, node.color)
    : null;
  const visualAttrs = mindStyle
    ? mindStyle.visual
    : flowchartStyle ?? architectureStyle ?? nodeAttrs(node.shape, theme, appearance, isRootTopic);
  const hasPorts = isConnectableDiagram(kind) && node.shape !== "boundary";
  const flowchartSurface = kind === "flowchart" ? resolveFlowchartSurface(appearance, theme) : null;
  const architectureSurface = kind === "architecture" ? resolveArchitectureSurface(appearance) : null;
  const portPalette = flowchartSurface
    ? { ...palette, canvas: flowchartSurface.canvas, topicStroke: flowchartSurface.terminator.stroke }
    : architectureSurface
      ? { ...palette, canvas: architectureSurface.canvas, topicStroke: architectureSurface.nodes.service.stroke }
      : palette;
  return {
    id: node.id,
    shape: isDecision ? "polygon" : "rect",
    x: node.x,
    y: node.y,
    width: size.width,
    height: size.height,
    zIndex: node.shape === "boundary" ? 0 : 2,
    data: {
      label: node.label,
      shape: node.shape,
      ...(node.summary ? { summary: node.summary } : {}),
      ...(node.parentId ? { parentId: node.parentId } : {}),
      ...(node.groupId ? { groupId: node.groupId } : {}),
      ...(node.color ? { color: node.color } : {}),
      ...(node.resourceIcon ? { resourceIcon: node.resourceIcon } : {}),
      ...(node.imageResourceId ? {
        imageResourceId: node.imageResourceId,
        ...(node.imageWidth ? { imageWidth: node.imageWidth } : {}),
        ...(node.imageHeight ? { imageHeight: node.imageHeight } : {}),
        ...(node.imageDisplaySize ? { imageDisplaySize: node.imageDisplaySize } : {}),
      } : {}),
    } satisfies NodeData,
    ...(architectureStyle ? { markup: architectureStyle.markup } : mindStyle ? { markup: mindMapTopicMarkup(structure, mindStyle.role, Boolean(imageHref)) } : {}),
    attrs: {
      body: visualAttrs.body,
      ...(mindStyle ? { underline: mindStyle.visual.underline, ...(mindStyle.visual.nodeImage ? { nodeImage: mindStyle.visual.nodeImage } : {}) } : {}),
      label: {
        ...visualAttrs.label,
        text: presentation.text,
        lineHeight: mindStyle?.visual.label.lineHeight ?? flowchartStyle?.label.lineHeight ?? architectureStyle?.label.lineHeight ?? 18,
      },
      ...architectureStyle?.attrs,
    },
    ...(hasPorts ? { ports: {
      groups: {
        top: flowPortGroup("top", portPalette),
        right: flowPortGroup("right", portPalette),
        bottom: flowPortGroup("bottom", portPalette),
        left: flowPortGroup("left", portPalette),
      },
      items: ["top", "right", "bottom", "left"].map((group) => ({ id: group, group })),
    } } : {}),
  };
};

export const diagramEdgeLabel = (
  text: string,
  palette: ReturnType<typeof resolveDiagramPalette>,
  kind: DiagramDocument["kind"],
  appearance: DiagramAppearance = "light",
  theme?: DiagramTheme,
  edgeKind?: DiagramEdgeKind,
) => {
  void theme;
  if (kind === "architecture") {
    const edgePaint = edgeKind ? resolveArchitectureSurface(appearance).edges[edgeKind] : undefined;
    return {
      position: { distance: 0.5, offset: { x: 0, y: -14 } },
      attrs: {
        label: {
          text,
          fill: appearance === "dark" ? "#E2E8F0" : "#334155",
          fontSize: ARCHITECTURE_EDGE_LABEL_FONT_SIZE,
          fontWeight: 500,
          fontFamily: ARCHITECTURE_LABEL_FONT,
          lineHeight: ARCHITECTURE_EDGE_LABEL_LINE_HEIGHT,
          textWrap: { width: 140, height: 512 },
        },
        body: {
          ref: "label",
          refWidth: 1,
          refHeight: 1,
          refWidth2: 14,
          refHeight2: 6,
          refX: -7,
          refY: -3,
          fill: appearance === "dark" ? "rgba(15, 23, 42, 0.92)" : "rgba(255, 255, 255, 0.96)",
          stroke: edgePaint?.stroke ?? (appearance === "dark" ? "rgba(148, 163, 184, 0.3)" : "rgba(203, 213, 225, 0.8)"),
          strokeWidth: 1,
          rx: 6,
          ry: 6,
          style: { filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.05))" },
        },
      },
    };
  }
  if (kind === "flowchart") {
    return {
      position: { distance: 0.5, offset: 0 },
      attrs: {
        label: {
          text,
          fill: appearance === "dark" ? "#E2E8F0" : "#475569",
          fontSize: FLOWCHART_EDGE_LABEL_FONT_SIZE,
          fontWeight: 500,
          fontFamily: FLOWCHART_LABEL_FONT,
          lineHeight: FLOWCHART_EDGE_LABEL_LINE_HEIGHT,
          textWrap: { width: 140, height: 512 },
        },
        body: {
          ref: "label",
          refWidth: 1,
          refHeight: 1,
          refWidth2: 14,
          refHeight2: 6,
          refX: -7,
          refY: -3,
          fill: appearance === "dark" ? "rgba(24, 28, 34, 0.94)" : "rgba(255, 255, 255, 0.95)",
          stroke: appearance === "dark" ? "rgba(148, 163, 184, 0.28)" : "rgba(100, 116, 139, 0.24)",
          strokeWidth: 1,
          rx: 6,
          ry: 6,
          style: { filter: "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.06))" },
        },
      },
    };
  }
  return {
    position: { distance: 0.5, offset: 0 },
    attrs: {
      label: {
        text,
        fill: palette.nodeText,
        fontSize: MIND_MAP_EDGE_LABEL_FONT_SIZE,
        lineHeight: MIND_MAP_EDGE_LABEL_LINE_HEIGHT,
        textWrap: { width: 140, height: 512 },
      },
      body: { ref: "label", refWidth: 1, refHeight: 1, refWidth2: 12, refHeight2: 8, refX: -6, refY: -4,
        fill: palette.canvas,
        stroke: palette.nodeStroke, strokeWidth: 1, rx: 4, ry: 4 },
    },
  };
};

export const edgeMetadata = (
  edge: DiagramDocument["edges"][number],
  kind: DiagramDocument["kind"],
  theme: DiagramTheme,
  appearance: DiagramAppearance,
  structure?: DiagramStructure,
) => {
  const palette = resolveDiagramPalette(theme, appearance);
  const edgeKind = edge.kind ?? (kind === "architecture" ? "dependency" : undefined);
  const mindEdge = kind === "mind-map" ? mindMapEdgeVisual("primary", palette) : null;
  const flowchartSurface = kind === "flowchart" ? resolveFlowchartSurface(appearance, theme) : null;
  const architectureEdge = kind === "architecture"
    ? architectureEdgeVisual(edgeKind, appearance, edge.bidirectional)
    : null;
  const edgeStroke = architectureEdge?.stroke ?? mindEdge?.stroke ?? flowchartSurface?.edge ?? palette.flowEdge;
  const mindLine = mindEdge ? mindMapEdgeLineAttrs(structure, edgeStroke) : null;
  return {
    id: edge.id,
    source: { cell: edge.source },
    target: { cell: edge.target },
    router: kind === "architecture"
      ? architectureEdgeRouter(edge.source, edge.target, [])
      : usesOrthogonalDiagramEdges(kind) ? FLOWCHART_EDGE_ROUTER : undefined,
    connector: kind === "mind-map"
      ? { name: MIND_MAP_CONNECTOR_NAME, args: { sourceWidth: mindEdge?.sourceWidth, targetWidth: mindEdge?.targetWidth, structure } }
      : { name: "rounded", args: { radius: 10 } },
    data: { ...(edgeKind ? { kind: edgeKind } : {}), ...(edge.bidirectional ? { bidirectional: true } : {}) } satisfies EdgeData,
    attrs: {
      line: {
        stroke: edgeStroke,
        strokeWidth: architectureEdge?.strokeWidth ?? mindLine?.strokeWidth ?? 1.5,
        strokeDasharray: architectureEdge?.strokeDasharray,
        sourceMarker: architectureEdge
          ? architectureEdge.sourceMarker
          : edge.bidirectional ? { name: "block", width: 7, height: 5 } : null,
        targetMarker: kind === "mind-map" ? null : architectureEdge?.targetMarker ?? { name: "block", width: 7, height: 5 },
        ...(mindLine ?? { fill: "none" }),
      },
    },
    labels: edge.label ? [diagramEdgeLabel(edge.label, palette, kind, appearance, theme, edgeKind)] : undefined,
  };
};

export const applyOrthogonalEdgePorts = (graph: Graph, kind: DiagramDocument["kind"]) => {
  const boundaryIds = kind === "architecture"
    ? graph.getNodes().filter((node) => node.getData<NodeData>()?.shape === "boundary").map((node) => node.id)
    : [];
  const architectureTerminals = kind === "architecture"
    ? architectureEdgeTerminals(
      graph.getNodes().filter((node) => !boundaryIds.includes(node.id)).map((node) => ({
        id: node.id, ...node.getPosition(), ...node.getSize(),
      })),
      graph.getEdges().map((edge) => ({ id: edge.id, source: edge.getSourceCellId(), target: edge.getTargetCellId() })),
    )
    : null;
  for (const edge of graph.getEdges()) {
    const source = edge.getSourceNode();
    const target = edge.getTargetNode();
    if (!source || !target) continue;
    const sourceBox = { ...source.getPosition(), ...source.getSize() };
    const targetBox = { ...target.getPosition(), ...target.getSize() };
    const ports = kind === "architecture"
      ? architectureEdgePorts(sourceBox, targetBox)
      : flowchartEdgePorts(sourceBox, targetBox);
    const terminal = architectureTerminals?.get(edge.id);
    edge.setSource(terminal
      ? { cell: source.id, anchor: architectureTerminalAnchor(terminal.source) }
      : { cell: source.id, port: ports.source });
    edge.setTarget(terminal
      ? { cell: target.id, anchor: architectureTerminalAnchor(terminal.target) }
      : { cell: target.id, port: ports.target });
    edge.setRouter(kind === "architecture"
      ? architectureEdgeRouter(source.id, target.id, boundaryIds, ports)
      : flowchartEdgeIsStraight(sourceBox, targetBox) ? { name: "normal" } : FLOWCHART_EDGE_ROUTER);
  }
};

/** Store each relation on its X6 topic so undo and redo restore both in one batch. */
export const graphSummaries = (graph: Graph) => {
  const summaries: DiagramSummary[] = [];
  for (const node of graph.getNodes()) {
    const summary = node.getData<NodeData>()?.summary;
    if (summary) summaries.push(summary);
  }
  return summaries;
};

const summaryFields = (graph: Graph) => {
  const summaries = graphSummaries(graph);
  return summaries.length ? { summaries } : {};
};

export const graphToDocument = (
  graph: Graph,
  kind: DiagramDocument["kind"],
  theme: DiagramTheme,
  structure?: DiagramStructure,
): DiagramDocument => ({
  schemaVersion: kind === "architecture" ? ARCHITECTURE_DIAGRAM_SCHEMA_VERSION : DIAGRAM_SCHEMA_VERSION,
  kind,
  theme,
  ...(kind === "mind-map" ? { structure: resolveDiagramStructure(structure) } : {}),
  ...(kind === "mind-map" ? summaryFields(graph) : {}),
  nodes: graph.getNodes().map((node) => {
    const data = node.getData<NodeData>();
    const position = node.getPosition();
    const size = node.getSize();
    const parentId = node.getParentId() || data?.parentId;
    return {
      id: node.id,
      label: data?.label ?? String(node.attr("label/text") ?? ""),
      x: Math.round(position.x),
      y: Math.round(position.y),
      width: Math.round(size.width),
      height: Math.round(size.height),
      shape: data?.shape ?? "process",
      ...(parentId && graph.getCellById(parentId)?.isNode() ? { parentId } : {}),
      ...(data?.groupId ? { groupId: data.groupId } : {}),
      ...(data?.color ? { color: data.color } : {}),
      ...(data?.resourceIcon ? { resourceIcon: data.resourceIcon } : {}),
      ...(kind === "mind-map" && data?.imageResourceId ? {
        imageResourceId: data.imageResourceId,
        ...(data.imageWidth ? { imageWidth: data.imageWidth } : {}),
        ...(data.imageHeight ? { imageHeight: data.imageHeight } : {}),
        ...(data.imageDisplaySize ? { imageDisplaySize: data.imageDisplaySize } : {}),
      } : {}),
    };
  }),
  edges: graph.getEdges().flatMap((edge) => {
    const source = edge.getSourceCellId();
    const target = edge.getTargetCellId();
    if (!source || !target) return [];
    const label = edge.getLabels()[0]?.attrs?.label?.text;
    const data = edge.getData<EdgeData>();
    if (data?.syntheticSummary) return [];
    return [{
      id: edge.id,
      source,
      target,
      ...(typeof label === "string" && label ? { label } : {}),
      ...(data?.kind ? { kind: data.kind } : {}),
      ...(data?.bidirectional ? { bidirectional: true } : {}),
    }];
  }),
});
