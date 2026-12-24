import { useCallback, type Dispatch, type DragEvent as ReactDragEvent, type MutableRefObject, type PointerEvent as ReactPointerEvent, type SetStateAction } from "react";
import type { Graph, Node, Transform } from "@antv/x6";
import {
  MIND_MAP_HORIZONTAL_GAP,
  MIND_MAP_VERTICAL_GAP,
  architectureNodeVisual,
  resolveDiagramTheme,
  resolveFlowchartTheme,
  type ArchitectureResourceIcon,
  type DiagramDocument,
  type DiagramNodeShape,
  type DiagramStructure,
  type DiagramTheme,
} from "@edgeever/shared";
import { diagramEditorSnapshot } from "@/lib/diagram-editor-snapshot";
import {
  clampArchitectureBoundaryRect,
  clampNodeInsideArchitectureBoundary,
  compactArchitectureNodeSize,
  compactFlowchartNodeSize,
  computeDiagramLayout,
  computeDiagramLayoutResult,
} from "@/lib/diagram-layout";
import { resolveDiagramPalette, type DiagramAppearance } from "@/lib/diagram-theme";
import {
  formatMindMapOutline,
  type MindMapOutlineDraft,
  type MindMapOutlineError,
  type projectMindMapOutline,
} from "@/lib/mind-map-outline";
import {
  ARCHITECTURE_LIBRARY_ITEMS,
  architectureLibraryDragIcon,
  architectureNodeLabel,
  architectureResourceIcon,
  inferArchitectureResourceIcon,
  isArchitectureLibraryDrag,
} from "./architecture-library";
import {
  applyOrthogonalEdgePorts,
  diagramEdgeLabel,
  edgeMetadata,
  graphToDocument,
  nodeMetadata,
  refreshNodeLabel,
} from "./diagram-graph-cells";
import {
  applyGraphPalette,
  applyMindMapHierarchy,
  removeGraphSelection,
} from "./diagram-graph-operations";
import type {
  ArchitectureLibraryItem,
  EdgeData,
  FlowQuickCreateState,
  MindMapInsertRelation,
  NodeData,
} from "./diagram-types";
import {
  clampArchitectureDropClientPoint,
  createId,
  diagramClientToLocalPoint,
  ensureDiagramPaperContainsNodes,
  fitDiagramContent,
  oppositeFlowPort,
  removeFlowDraftEdge,
  revealDiagramNode,
  suspendScrollerAutoResize,
  usesOrthogonalDiagramEdges,
} from "./diagram-viewport";

type OutlinePendingBulk = (Extract<ReturnType<typeof projectMindMapOutline>, { ok: true }> & { removedCount: number }) | null;

type UseDiagramGraphActionsOptions = {
  document: DiagramDocument | null;
  readOnly: boolean;
  theme: DiagramTheme;
  structure: DiagramStructure;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  pendingArchitectureItem: ArchitectureLibraryItem | null;
  flowQuickCreate: FlowQuickCreateState | null;
  outlineMode: boolean;
  graphRef: MutableRefObject<Graph | null>;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  canvasSurfaceRef: MutableRefObject<HTMLDivElement | null>;
  scrollerResumeTimerRef: MutableRefObject<number | null>;
  insertNodeRef: MutableRefObject<(relation: MindMapInsertRelation, baseNodeId?: string) => void>;
  titleRef: MutableRefObject<string>;
  themeRef: MutableRefObject<DiagramTheme>;
  structureRef: MutableRefObject<DiagramStructure>;
  appearanceRef: MutableRefObject<DiagramAppearance>;
  savedSnapshotRef: MutableRefObject<string>;
  flowQuickCreateRef: MutableRefObject<FlowQuickCreateState | null>;
  beginNodeEdit: (node: Node) => void;
  dismissFlowQuickCreate: () => void;
  setTheme: Dispatch<SetStateAction<DiagramTheme>>;
  setStructure: Dispatch<SetStateAction<DiagramStructure>>;
  setPendingArchitectureItem: Dispatch<SetStateAction<ArchitectureLibraryItem | null>>;
  setFlowQuickCreate: Dispatch<SetStateAction<FlowQuickCreateState | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeLabel: Dispatch<SetStateAction<string>>;
  setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
  setSelectedEdgeLabel: Dispatch<SetStateAction<string>>;
  setHasSelection: Dispatch<SetStateAction<boolean>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setHistoryState: Dispatch<SetStateAction<{ undo: boolean; redo: boolean }>>;
  setNodeParentRevision: Dispatch<SetStateAction<number>>;
  setOutlineDraft: Dispatch<SetStateAction<MindMapOutlineDraft | null>>;
  setOutlineError: Dispatch<SetStateAction<MindMapOutlineError | null>>;
  setOutlinePendingBulk: Dispatch<SetStateAction<OutlinePendingBulk>>;
  t: (key: string) => string;
};

export const useDiagramGraphActions = ({
  document,
  readOnly,
  theme,
  structure,
  selectedNodeId,
  selectedEdgeId,
  pendingArchitectureItem,
  flowQuickCreate,
  outlineMode,
  graphRef,
  containerRef,
  canvasSurfaceRef,
  scrollerResumeTimerRef,
  insertNodeRef,
  titleRef,
  themeRef,
  structureRef,
  appearanceRef,
  savedSnapshotRef,
  flowQuickCreateRef,
  beginNodeEdit,
  dismissFlowQuickCreate,
  setTheme,
  setStructure,
  setPendingArchitectureItem,
  setFlowQuickCreate,
  setSelectedNodeId,
  setSelectedNodeLabel,
  setSelectedEdgeId,
  setSelectedEdgeLabel,
  setHasSelection,
  setDirty,
  setHistoryState,
  setNodeParentRevision,
  setOutlineDraft,
  setOutlineError,
  setOutlinePendingBulk,
  t,
}: UseDiagramGraphActionsOptions) => {
  const addNode = useCallback((
    shape: DiagramNodeShape = "process",
    options: {
      relation?: MindMapInsertRelation;
      baseNodeId?: string;
      beginEditing?: boolean;
      label?: string;
      position?: { x: number; y: number };
      resourceIcon?: ArchitectureResourceIcon;
    } = {},
  ) => {
    const graph = graphRef.current;
    if (!graph || !document || readOnly) return;
    const isMindMap = document.kind === "mind-map";
    const settleScroller = suspendScrollerAutoResize(
      graph,
      scrollerResumeTimerRef,
      () => graphRef.current === graph,
      { restoreAnchor: !isMindMap },
    );
    const baseNodeId = options.baseNodeId ?? selectedNodeId;
    const selected = baseNodeId
      ? graph.getCellById(baseNodeId) as Node | undefined
      : isMindMap
        ? graph.getNodes()[0]
        : undefined;
    const selectedPosition = selected?.isNode() ? selected.getPosition() : { x: 120, y: 120 };
    const selectedSize = selected?.isNode() ? selected.getSize() : { width: 140, height: 52 };
    const isArchitecture = document.kind === "architecture";
    const selectedData = selected?.isNode() ? selected.getData<NodeData>() : undefined;
    const requestedSibling = isMindMap && options.relation === "sibling" && Boolean(selectedData?.parentId);
    const parent = requestedSibling
      ? graph.getCellById(selectedData?.parentId ?? "") as Node | undefined
      : selected;
    const siblings = requestedSibling
      ? graph.getNodes().filter((node) => node.getData<NodeData>()?.parentId === selectedData?.parentId)
      : [];
    const childNodes = isMindMap && selected?.isNode()
      ? graph.getNodes().filter((node) => node.getData<NodeData>()?.parentId === selected.id)
      : [];
    const authoredSize = isArchitecture
      ? compactArchitectureNodeSize(shape)
      : { width: shape === "decision" ? 132 : 140, height: shape === "decision" ? 84 : 52 };
    const dropBoundary = isArchitecture && shape !== "boundary" && options.position
      ? graph.getNodes()
        .filter((node) => node.getData<NodeData>()?.shape === "boundary")
        .filter((node) => {
          const bounds = node.getBBox();
          return options.position!.x >= bounds.x
            && options.position!.x <= bounds.x + bounds.width
            && options.position!.y >= bounds.y
            && options.position!.y <= bounds.y + bounds.height;
        })
        .sort((left, right) => {
          const leftBounds = left.getBBox();
          const rightBounds = right.getBBox();
          return leftBounds.width * leftBounds.height - rightBounds.width * rightBounds.height;
        })[0]
      : undefined;
    const requestedPosition = options.position
      ? {
          x: options.position.x - authoredSize.width / 2,
          y: options.position.y - authoredSize.height / 2,
        }
      : undefined;
    if (requestedPosition && dropBoundary) {
      const bounds = dropBoundary.getBBox();
      const horizontalPadding = 18;
      const topPadding = 40;
      const bottomPadding = 18;
      requestedPosition.x = Math.min(
        Math.max(requestedPosition.x, bounds.x + horizontalPadding),
        Math.max(bounds.x + horizontalPadding, bounds.x + bounds.width - authoredSize.width - horizontalPadding),
      );
      requestedPosition.y = Math.min(
        Math.max(requestedPosition.y, bounds.y + topPadding),
        Math.max(bounds.y + topPadding, bounds.y + bounds.height - authoredSize.height - bottomPadding),
      );
    }
    const nextPosition = requestedPosition ?? (requestedSibling
      ? {
          x: selectedPosition.x,
          y: Math.max(selectedPosition.y, ...siblings.map((node) => node.getPosition().y))
            + selectedSize.height + (isMindMap ? MIND_MAP_VERTICAL_GAP : 16),
        }
      : {
          x: selectedPosition.x + selectedSize.width + (isMindMap ? MIND_MAP_HORIZONTAL_GAP : 110),
          y: childNodes.length > 0
            ? Math.max(...childNodes.map((node) => node.getPosition().y))
              + selectedSize.height + (isMindMap ? MIND_MAP_VERTICAL_GAP : 16)
            : selectedPosition.y,
        });
    const id = createId(isMindMap ? "topic" : "node");
    const architectureParentId = isArchitecture && shape !== "boundary"
      ? dropBoundary?.id ?? (options.position ? undefined : selectedData?.shape === "boundary" ? selected?.id : selectedData?.parentId)
      : undefined;
    graph.startBatch("add");
    const node = graph.addNode(nodeMetadata({
      id,
      label: options.label ?? (isMindMap ? t("diagram.newTopic") : isArchitecture ? architectureNodeLabel(shape, t) : t("diagram.newStep")),
      x: nextPosition.x,
      y: nextPosition.y,
      width: authoredSize.width,
      height: authoredSize.height,
      shape: isMindMap ? "topic" : shape,
      ...(isMindMap && parent?.isNode() ? { parentId: parent.id } : {}),
      ...(architectureParentId ? { parentId: architectureParentId } : {}),
      ...(isArchitecture && options.resourceIcon ? { resourceIcon: options.resourceIcon } : {}),
    }, themeRef.current, document.kind, appearanceRef.current, structureRef.current));
    if (architectureParentId) {
      const architectureParent = graph.getCellById(architectureParentId);
      if (architectureParent?.isNode()) architectureParent.addChild(node);
    }
    if (isMindMap && parent?.isNode()) {
      graph.addEdge(edgeMetadata(
        { id: createId("branch"), source: parent.id, target: id },
        document.kind,
        themeRef.current,
        appearanceRef.current,
        structureRef.current,
      ));
    }
    if (isMindMap) {
      const positions = computeDiagramLayout(
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
        requestedSibling && selected?.isNode()
          ? { insertedNodeId: id, insertAfterNodeId: selected.id }
          : {},
      );
      for (const graphNode of graph.getNodes()) {
        const position = positions[graphNode.id];
        if (position) graphNode.position(position.x, position.y);
      }
      applyMindMapHierarchy(graph, themeRef.current, appearanceRef.current, structureRef.current);
    }
    graph.stopBatch("add");
    settleScroller();
    if (isMindMap) revealDiagramNode(graph, node);
    graph.cleanSelection();
    graph.select(node);
    setSelectedNodeId(id);
    setSelectedNodeLabel(node.getData<NodeData>().label);
    setSelectedEdgeId(null);
    setSelectedEdgeLabel("");
    setHasSelection(true);
    setDirty(true);
    setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    if (options.beginEditing) {
      requestAnimationFrame(() => {
        if (isMindMap) revealDiagramNode(graph, node);
        beginNodeEdit(node);
      });
    }
  }, [
    appearanceRef,
    beginNodeEdit,
    document,
    graphRef,
    readOnly,
    scrollerResumeTimerRef,
    selectedNodeId,
    setDirty,
    setHasSelection,
    setHistoryState,
    setSelectedEdgeId,
    setSelectedEdgeLabel,
    setSelectedNodeId,
    setSelectedNodeLabel,
    structureRef,
    t,
    themeRef,
  ]);

  const placeArchitectureItem = useCallback((
    item: ArchitectureLibraryItem,
    position: { x: number; y: number },
  ) => {
    addNode(item.shape, {
      label: t(item.labelKey),
      position,
      resourceIcon: architectureResourceIcon(item),
    });
    setPendingArchitectureItem(null);
    requestAnimationFrame(() => containerRef.current?.focus({ preventScroll: true }));
  }, [addNode, containerRef, setPendingArchitectureItem, t]);

  const handleArchitectureDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (document?.kind !== "architecture" || readOnly || !isArchitectureLibraryDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleArchitectureDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (document?.kind !== "architecture" || readOnly || !isArchitectureLibraryDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const resourceIcon = architectureLibraryDragIcon(event);
    const item = ARCHITECTURE_LIBRARY_ITEMS.find((candidate) => architectureResourceIcon(candidate) === resourceIcon);
    const graph = graphRef.current;
    if (!item || !graph) return;
    const dropPoint = clampArchitectureDropClientPoint(
      graph,
      canvasSurfaceRef.current,
      item,
      { x: event.clientX, y: event.clientY },
    );
    placeArchitectureItem(item, diagramClientToLocalPoint(graph, dropPoint));
  };

  const handlePendingArchitecturePlacement = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pendingArchitectureItem || document?.kind !== "architecture" || readOnly || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".x6-node, .x6-edge, input, textarea, [role='dialog']")) return;
    const graph = graphRef.current;
    if (!graph) return;
    event.preventDefault();
    event.stopPropagation();
    const placementPoint = clampArchitectureDropClientPoint(
      graph,
      canvasSurfaceRef.current,
      pendingArchitectureItem,
      { x: event.clientX, y: event.clientY },
    );
    placeArchitectureItem(pendingArchitectureItem, diagramClientToLocalPoint(graph, placementPoint));
  };

  insertNodeRef.current = (relation, baseNodeId) => {
    addNode("topic", { relation, baseNodeId, beginEditing: true });
  };

  const updateSelectedLabel = (label: string) => {
    setSelectedNodeLabel(label);
    const node = selectedNodeId ? graphRef.current?.getCellById(selectedNodeId) : null;
    if (!node?.isNode() || readOnly) return;
    const data = node.getData<NodeData>();
    const isArchitecture = document?.kind === "architecture";
    let nextResourceIcon = data?.resourceIcon;
    if (isArchitecture) {
      const inferred = inferArchitectureResourceIcon(label, t);
      if (inferred && inferred !== data?.resourceIcon) {
        nextResourceIcon = inferred;
      }
    }
    node.setData({ ...data, label, ...(nextResourceIcon ? { resourceIcon: nextResourceIcon } : {}) });
    refreshNodeLabel(node, label);
    if (isArchitecture && nextResourceIcon && nextResourceIcon !== data?.resourceIcon) {
      const shape = data?.shape ?? "service";
      const visual = architectureNodeVisual(shape, appearanceRef.current, node.getSize(), nextResourceIcon);
      node.setMarkup(visual.markup);
      node.replaceAttrs({
        body: visual.body,
        label: { ...visual.label, text: node.attr("label/text") ?? label },
        ...visual.attrs,
      });
    }
  };

  const updateSelectedResourceIcon = (resourceIcon: ArchitectureResourceIcon) => {
    const node = selectedNodeId ? graphRef.current?.getCellById(selectedNodeId) : null;
    if (!node?.isNode() || readOnly || document?.kind !== "architecture") return;
    const data = node.getData<NodeData>() ?? { label: "", shape: "service" };
    node.setData({ ...data, resourceIcon });
    const visual = architectureNodeVisual(data.shape, appearanceRef.current, node.getSize(), resourceIcon);
    node.setMarkup(visual.markup);
    node.replaceAttrs({
      body: visual.body,
      label: { ...visual.label, text: node.attr("label/text") ?? data.label },
      ...visual.attrs,
    });
  };

  const assignSelectedParentBoundary = (boundaryId: string | null) => {
    const graph = graphRef.current;
    const node = selectedNodeId ? graph?.getCellById(selectedNodeId) : null;
    if (!graph || !node?.isNode() || readOnly || document?.kind !== "architecture") return;
    const data = node.getData<NodeData>();
    if (!data || data.shape === "boundary") return;
    const currentParentId = node.getParentId() || data.parentId;
    if (boundaryId === null) {
      if (!currentParentId) return;
      const parent = node.getParent() ?? graph.getCellById(currentParentId);
      graph.startBatch("assign-boundary");
      if (parent?.isNode() && node.getParent()?.id === parent.id) {
        parent.unembed(node, { ui: true });
      }
      const { parentId: _prev, ...restData } = node.getData<NodeData>() ?? data;
      node.replaceData(restData);
      graph.stopBatch("assign-boundary");
      applyOrthogonalEdgePorts(graph, "architecture");
      setNodeParentRevision((current) => current + 1);
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, "architecture", themeRef.current, structureRef.current),
      ));
      setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
      return;
    }
    const targetBoundary = graph.getCellById(boundaryId);
    if (!targetBoundary?.isNode() || targetBoundary.getData<NodeData>()?.shape !== "boundary") return;
    const existingChildren = graph.getNodes()
      .filter((candidate) => candidate.id !== node.id && (candidate.getParentId() || candidate.getData<NodeData>()?.parentId) === boundaryId)
      .map((child) => ({ ...child.getPosition(), ...child.getSize() }));
    const nodeBox = { ...node.getPosition(), ...node.getSize() };
    const boundaryBox = { ...targetBoundary.getPosition(), ...targetBoundary.getSize() };
    const placed = clampNodeInsideArchitectureBoundary(nodeBox, boundaryBox, existingChildren);
    graph.startBatch("assign-boundary");
    if (placed.node.x !== nodeBox.x || placed.node.y !== nodeBox.y) {
      node.position(placed.node.x, placed.node.y);
    }
    if (
      placed.boundary.x !== boundaryBox.x
      || placed.boundary.y !== boundaryBox.y
      || placed.boundary.width !== boundaryBox.width
      || placed.boundary.height !== boundaryBox.height
    ) {
      targetBoundary.prop({
        position: { x: placed.boundary.x, y: placed.boundary.y },
        size: { width: placed.boundary.width, height: placed.boundary.height },
      });
    }
    if (node.getParentId() !== boundaryId) {
      targetBoundary.insertChild(node, undefined, { ui: true });
    }
    const latestData = node.getData<NodeData>() ?? data;
    if (latestData.parentId !== boundaryId) {
      node.setData({ ...latestData, parentId: boundaryId });
    }
    const updatedBoundaryBox = { ...targetBoundary.getPosition(), ...targetBoundary.getSize() };
    const allChildren = graph.getNodes()
      .filter((candidate) => (candidate.getParentId() || candidate.getData<NodeData>()?.parentId) === boundaryId)
      .map((child) => ({ ...child.getPosition(), ...child.getSize() }));
    const wrapped = clampArchitectureBoundaryRect(updatedBoundaryBox, allChildren);
    if (
      wrapped.x !== updatedBoundaryBox.x
      || wrapped.y !== updatedBoundaryBox.y
      || wrapped.width !== updatedBoundaryBox.width
      || wrapped.height !== updatedBoundaryBox.height
    ) {
      targetBoundary.prop({
        position: { x: wrapped.x, y: wrapped.y },
        size: { width: wrapped.width, height: wrapped.height },
      });
    }
    graph.stopBatch("assign-boundary");
    applyOrthogonalEdgePorts(graph, "architecture");
    ensureDiagramPaperContainsNodes(graph);
    setNodeParentRevision((current) => current + 1);
    setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
      titleRef.current,
      graphToDocument(graph, "architecture", themeRef.current, structureRef.current),
    ));
    setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
  };

  const updateSelectedEdgeLabel = (label: string) => {
    setSelectedEdgeLabel(label);
    const edge = selectedEdgeId ? graphRef.current?.getCellById(selectedEdgeId) : null;
    if (!edge?.isEdge() || readOnly) return;
    if (!label) {
      edge.setLabels([]);
      return;
    }
    const palette = resolveDiagramPalette(themeRef.current, appearanceRef.current);
    const edgeKind = edge.getData<EdgeData>()?.kind;
    edge.setLabels([diagramEdgeLabel(label, palette, document?.kind ?? "flowchart", appearanceRef.current, themeRef.current, edgeKind)]);
  };

  const createConnectedFlowNode = (shape: DiagramNodeShape) => {
    const graph = graphRef.current;
    const pending = flowQuickCreate;
    if (!graph || !document || document.kind !== "flowchart" || !pending || readOnly) return;
    const settleScroller = suspendScrollerAutoResize(graph, scrollerResumeTimerRef, () => graphRef.current === graph);
    if (!graph.getCellById(pending.sourceNodeId)?.isNode()) {
      dismissFlowQuickCreate();
      return;
    }
    const size = compactFlowchartNodeSize(shape);
    const id = createId("node");
    const label = shape === "decision"
      ? t("diagram.newDecision")
      : shape === "terminator"
        ? t("diagram.newTerminator")
        : t("diagram.newStep");
    const draftEdge = graph.getCellById(pending.draftEdgeId);
    if (draftEdge?.isEdge()) removeFlowDraftEdge(graph, draftEdge, pending.restoreHistory);
    if (pending.restoreHistory) graph.enableHistory();
    flowQuickCreateRef.current = null;
    setFlowQuickCreate(null);
    graph.startBatch("quick-create");
    const node = graph.addNode(nodeMetadata({
      id,
      label,
      x: Math.round(Math.max(0, pending.x - size.width / 2)),
      y: Math.round(Math.max(0, pending.y - size.height / 2)),
      width: size.width,
      height: size.height,
      shape,
    }, themeRef.current, document.kind, appearanceRef.current, structureRef.current));
    graph.addEdge({
      ...edgeMetadata(
        { id: createId("edge"), source: pending.sourceNodeId, target: id },
        document.kind,
        themeRef.current,
        appearanceRef.current,
      ),
      source: { cell: pending.sourceNodeId, ...(pending.sourcePort ? { port: pending.sourcePort } : {}) },
      target: { cell: id, ...(oppositeFlowPort(pending.sourcePort) ? { port: oppositeFlowPort(pending.sourcePort) } : {}) },
    });
    graph.stopBatch("quick-create");
    applyOrthogonalEdgePorts(graph, document.kind);
    settleScroller();
    graph.cleanSelection();
    graph.select(node);
    setSelectedNodeId(id);
    setSelectedNodeLabel(label);
    setHasSelection(true);
    setDirty(true);
    setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    requestAnimationFrame(() => beginNodeEdit(node));
  };

  const removeSelected = () => {
    const graph = graphRef.current;
    if (!graph || readOnly) return;
    if (!removeGraphSelection(graph)) return;
    setSelectedNodeId(null);
    setSelectedNodeLabel("");
    setSelectedEdgeId(null);
    setSelectedEdgeLabel("");
    setHasSelection(false);
    if (document) {
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
      ));
    }
    setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
  };

  const runHistoryAction = (action: "undo" | "redo") => {
    const graph = graphRef.current;
    if (!graph || readOnly) return;
    if (action === "undo") graph.undo();
    else graph.redo();
    applyGraphPalette(
      graph,
      themeRef.current,
      document?.kind ?? "flowchart",
      appearanceRef.current,
      structureRef.current,
    );
    graph.cleanSelection();
    setSelectedNodeId(null);
    setSelectedNodeLabel("");
    setSelectedEdgeId(null);
    setSelectedEdgeLabel("");
    setHasSelection(false);
    setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    if (outlineMode && document?.kind === "mind-map") {
      setOutlineDraft(formatMindMapOutline(graphToDocument(graph, "mind-map", themeRef.current, structureRef.current)));
      setOutlineError(null);
      setOutlinePendingBulk(null);
    }
    if (document) {
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
      ));
    }
  };

  const applyAutoLayout = () => {
    const graph = graphRef.current;
    if (!graph || !document || readOnly || graph.getNodes().length === 0) return;
    graph.getPlugin<Transform>("transform")?.clearWidgets();
    const layout = computeDiagramLayoutResult(graphToDocument(graph, document.kind, themeRef.current, structureRef.current));
    graph.startBatch("layout");
    let changed = false;
    for (const nodeId of layout.nodeOrder) {
      const node = graph.getCellById(nodeId);
      const geometry = layout.nodes[nodeId];
      if (!node?.isNode()) continue;
      if (!geometry) continue;
      const currentPosition = node.getPosition();
      const currentSize = node.getSize();
      if (currentPosition.x !== geometry.x || currentPosition.y !== geometry.y) {
        changed = true;
        node.position(geometry.x, geometry.y);
      }
      if (currentSize.width !== geometry.width || currentSize.height !== geometry.height) {
        changed = true;
        node.resize(geometry.width, geometry.height);
      }
    }
    if (usesOrthogonalDiagramEdges(document.kind)) applyOrthogonalEdgePorts(graph, document.kind);
    if (document.kind === "mind-map") applyMindMapHierarchy(graph, themeRef.current, appearanceRef.current, structureRef.current);
    graph.stopBatch("layout");
    ensureDiagramPaperContainsNodes(graph);
    fitDiagramContent(graph, document, containerRef.current, 40, layout.viewport);
    if (changed) {
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
      ));
      setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    }
  };

  const applyTheme = (nextTheme: DiagramTheme) => {
    const graph = graphRef.current;
    const nextResolvedTheme = document?.kind === "flowchart"
      ? resolveFlowchartTheme(nextTheme)
      : resolveDiagramTheme(nextTheme);
    if (nextResolvedTheme === theme) return;
    themeRef.current = nextResolvedTheme;
    setTheme(nextResolvedTheme);
    if (!graph || readOnly) return;
    applyGraphPalette(
      graph,
      nextResolvedTheme,
      document?.kind ?? "flowchart",
      appearanceRef.current,
      structureRef.current,
    );
    setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
      titleRef.current,
      graphToDocument(graph, document?.kind ?? "flowchart", nextResolvedTheme, structureRef.current),
    ));
  };

  const applyStructure = (nextStructure: DiagramStructure) => {
    const graph = graphRef.current;
    if (nextStructure === structure) return;
    structureRef.current = nextStructure;
    setStructure(nextStructure);
    if (!graph || readOnly || document?.kind !== "mind-map") return;
    applyGraphPalette(graph, themeRef.current, "mind-map", appearanceRef.current, nextStructure);
    applyAutoLayout();
    setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
      titleRef.current,
      graphToDocument(graph, "mind-map", themeRef.current, nextStructure),
    ));
  };

  return {
    addNode,
    handleArchitectureDragOver,
    handleArchitectureDrop,
    handlePendingArchitecturePlacement,
    updateSelectedLabel,
    updateSelectedResourceIcon,
    assignSelectedParentBoundary,
    updateSelectedEdgeLabel,
    createConnectedFlowNode,
    removeSelected,
    runHistoryAction,
    applyAutoLayout,
    applyTheme,
    applyStructure,
  };
};
