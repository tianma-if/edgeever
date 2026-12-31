import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { Export, Graph, History, Keyboard, Scroller, Selection, Transform, type Cell, type Edge, type Node } from "@antv/x6";
import {
  FLOWCHART_EDGE_ROUTER,
  MIND_MAP_CONNECTOR_NAME,
  architectureEdgeRouter,
  type DiagramDocument,
  type DiagramStructure,
  type DiagramTheme,
} from "@edgeever/shared";
import type { DiagramImage } from "@/components/DiagramImagePreview";
import { focusArchitectureRelations } from "@/lib/architecture-relations";
import { diagramEditorSnapshot } from "@/lib/diagram-editor-snapshot";
import {
  ARCHITECTURE_BOUNDARY_MIN_HEIGHT,
  ARCHITECTURE_BOUNDARY_MIN_WIDTH,
  ARCHITECTURE_COMPONENT_MIN_HEIGHT,
  ARCHITECTURE_COMPONENT_MIN_WIDTH,
  clampArchitectureBoundaryRect,
  compactFlowchartNodeSize,
  findArchitectureContainingBoundary,
} from "@/lib/diagram-layout";
import { diagramCanvasIsReady } from "@/lib/diagram-scroller-fit";
import type { DiagramAppearance } from "@/lib/diagram-theme";
import { DIAGRAM_ZOOM_SCALE_MAX, DIAGRAM_ZOOM_SCALE_MIN } from "@/lib/diagram-zoom";
import { bindDiagramClipboard, copyDiagramSelection, pasteDiagramSelection } from "./diagram-clipboard";
import { inferArchitectureResourceIcon } from "./architecture-library";
import {
  applyOrthogonalEdgePorts,
  edgeMetadata,
  graphToDocument,
  graphSummaries,
  nodeMetadata,
  refreshNodeLabel,
} from "./diagram-graph-cells";
import {
  applyGraphPalette,
  applyMindMapHierarchy,
  removeGraphSelection,
  repairGraphSummaries,
  relayoutMindMapNodes,
} from "./diagram-graph-operations";
import type {
  FlowPointerDragState,
  FlowPort,
  FlowQuickCreateState,
  MindMapInsertRelation,
  NodeData,
  NodeEditorState,
} from "./diagram-types";
import {
  FLOW_QUICK_CREATE_HEIGHT,
  FLOW_QUICK_CREATE_WIDTH,
  SCROLLER_AUTORESIZE_SETTLE_MS,
  bindDiagramScrollerFit,
  centerDiagramContent,
  createId,
  ensureDiagramPaperContainsNodes,
  fitDiagramContent,
  getDiagramScroller,
  isConnectableDiagram,
  revealDiagramNode,
  resolveDiagramNodeImageHref,
  setFlowConnectingPortsVisible,
  setFlowNodePortsActive,
  setOnlyFlowNodePortsActive,
  usesOrthogonalDiagramEdges,
  zoomDiagram,
} from "./diagram-viewport";

type UseDiagramGraphLifecycleOptions = {
  document: DiagramDocument | null;
  documentTheme: DiagramTheme;
  documentStructure: DiagramStructure;
  editorInstanceMemoKey: string | null;
  graphReloadVersion: number;
  readOnly: boolean;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  canvasSurfaceRef: MutableRefObject<HTMLDivElement | null>;
  scrollerResumeTimerRef: MutableRefObject<number | null>;
  graphRef: MutableRefObject<Graph | null>;
  insertNodeRef: MutableRefObject<(relation: MindMapInsertRelation, baseNodeId?: string) => void>;
  openFlowQuickCreateRef: MutableRefObject<(node: Node) => void>;
  titleRef: MutableRefObject<string>;
  themeRef: MutableRefObject<DiagramTheme>;
  structureRef: MutableRefObject<DiagramStructure>;
  appearanceRef: MutableRefObject<DiagramAppearance>;
  savedSnapshotRef: MutableRefObject<string>;
  viewOnlyRef: MutableRefObject<boolean>;
  spacePanActiveRef: MutableRefObject<boolean>;
  resizeUndoGraphRef: MutableRefObject<Graph | null>;
  singleTouchRef: MutableRefObject<boolean>;
  flowQuickCreateRef: MutableRefObject<FlowQuickCreateState | null>;
  flowPointerDragRef: MutableRefObject<FlowPointerDragState | null>;
  nodeEditorRef: MutableRefObject<NodeEditorState | null>;
  beginNodeEdit: (node: Node) => void;
  dismissFlowQuickCreate: () => void;
  setZoomPercent: Dispatch<SetStateAction<number>>;
  setHistoryState: Dispatch<SetStateAction<{ undo: boolean; redo: boolean }>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setDirtyVersion: Dispatch<SetStateAction<number>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedNodeLabel: Dispatch<SetStateAction<string>>;
  setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
  setSelectedEdgeLabel: Dispatch<SetStateAction<string>>;
  setHasSelection: Dispatch<SetStateAction<boolean>>;
  setNodeParentRevision: Dispatch<SetStateAction<number>>;
  setImagePreview: Dispatch<SetStateAction<DiagramImage | null>>;
  setFlowQuickCreate: Dispatch<SetStateAction<FlowQuickCreateState | null>>;
  t: (key: string) => string;
};

export const useDiagramGraphLifecycle = ({
  document,
  documentTheme,
  documentStructure,
  editorInstanceMemoKey,
  graphReloadVersion,
  readOnly,
  containerRef,
  canvasSurfaceRef,
  scrollerResumeTimerRef,
  graphRef,
  insertNodeRef,
  openFlowQuickCreateRef,
  titleRef,
  themeRef,
  structureRef,
  appearanceRef,
  savedSnapshotRef,
  viewOnlyRef,
  spacePanActiveRef,
  resizeUndoGraphRef,
  singleTouchRef,
  flowQuickCreateRef,
  flowPointerDragRef,
  nodeEditorRef,
  beginNodeEdit,
  dismissFlowQuickCreate,
  setZoomPercent,
  setHistoryState,
  setDirty,
  setDirtyVersion,
  setSelectedNodeId,
  setSelectedNodeIds,
  setSelectedNodeLabel,
  setSelectedEdgeId,
  setSelectedEdgeLabel,
  setHasSelection,
  setNodeParentRevision,
  setImagePreview,
  setFlowQuickCreate,
  t,
}: UseDiagramGraphLifecycleOptions) => {
  useEffect(() => {
    if (!containerRef.current || !document) return;
    const appearance = appearanceRef.current;
    let graph!: Graph;
    graph = new Graph({
      container: containerRef.current,
      autoResize: true,
      async: true,
      grid: document.kind === "architecture" ? {
        size: 20,
        visible: true,
        type: "dot",
        args: {
          color: appearance === "dark" ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.08)",
          thickness: 1.2,
        },
      } : false,
      panning: false,
      mousewheel: { enabled: true, modifiers: ["ctrl", "meta"], minScale: DIAGRAM_ZOOM_SCALE_MIN, maxScale: DIAGRAM_ZOOM_SCALE_MAX },
      interacting: () => !readOnly && !spacePanActiveRef.current,
      embedding: document.kind === "architecture" && !readOnly ? {
        enabled: true,
        frontOnly: false,
        findParent({ node }) {
          const shape = node.getData<NodeData>()?.shape;
          if (!shape || shape === "boundary") return [];
          const box = node.getBBox();
          const candidates = this.getNodes()
            .filter((candidate) => candidate.id !== node.id && candidate.getData<NodeData>()?.shape === "boundary")
            .map((candidate) => ({ candidate, ...candidate.getBBox() }));
          const match = findArchitectureContainingBoundary(box, candidates.map(({ candidate, x, y, width, height }) => ({
            id: candidate.id,
            x,
            y,
            width,
            height,
          })));
          return match ? [this.getCellById(match.id)] : [];
        },
        validate: ({ child, parent }) => {
          const childShape = child.getData<NodeData>()?.shape;
          const parentShape = parent.getData<NodeData>()?.shape;
          return Boolean(childShape && childShape !== "boundary" && parentShape === "boundary" && child.id !== parent.id);
        },
      } : false,
      highlighting: document.kind === "architecture" ? {
        embedding: {
          name: "stroke",
          args: {
            padding: 4,
            attrs: {
              stroke: "#2563eb",
              "stroke-width": 2.5,
              "stroke-dasharray": "6 4",
            },
          },
        },
      } : undefined,
      connecting: {
        // The port's transparent hit area is larger than the visible node.
        // Connect to its center so arrowheads reach the node border.
        connectionPoint: document.kind === "architecture" ? "anchor" : "boundary",
        allowBlank: document.kind === "flowchart",
        allowLoop: false,
        allowNode: false,
        allowEdge: false,
        allowPort: isConnectableDiagram(document.kind),
        allowMulti: false,
        highlight: isConnectableDiagram(document.kind),
        snap: { radius: 24 },
        router: document.kind === "architecture"
          ? architectureEdgeRouter("", "", [])
          : usesOrthogonalDiagramEdges(document.kind) ? FLOWCHART_EDGE_ROUTER : "normal",
        connector: document.kind === "mind-map" ? MIND_MAP_CONNECTOR_NAME : "rounded",
        validateConnection: ({ sourceCell, targetCell, sourcePort, targetPort }) => {
          if (!isConnectableDiagram(document.kind) || !sourceCell || !sourcePort) return false;
          if (!targetCell) return true;
          return Boolean(targetPort && sourceCell.id !== targetCell.id);
        },
        createEdge: (): Edge => {
          dismissFlowQuickCreate();
          if (isConnectableDiagram(document.kind)) {
            setFlowConnectingPortsVisible(graph, flowPointerDragRef.current?.sourceNodeId);
          }
          const restoreHistory = graph.isHistoryEnabled();
          if (restoreHistory) graph.disableHistory();
          return graph.createEdge({
            ...edgeMetadata(
              { id: createId("edge"), source: "", target: "" },
              document.kind,
              themeRef.current,
              appearanceRef.current,
            ),
            data: { quickConnectDraft: true, restoreHistory },
          });
        },
      },
    });
    graph.use(new Scroller({
      enabled: true,
      autoResize: true,
      padding: 32,
      pannable: { enabled: true, eventTypes: ["leftMouseDown", "rightMouseDown"] },
      className: "edgeever-diagram-scroller",
    }));
    bindDiagramScrollerFit(graph);
    graphRef.current = graph;
    graph.use(new History({
      enabled: !readOnly,
      // A resized mind map keeps its undo history after autosave until closed.
      ...(document.kind === "mind-map" ? { stackSize: 64 } : {}),
    }));
    graph.use(new Export());
    graph.use(new Keyboard({
      enabled: !readOnly,
      global: false,
      guard: (event) => {
        const target = event.target;
        return !(target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)));
      },
    }));
    graph.use(new Selection({
      enabled: true,
      multiple: true,
      multipleSelectionModifiers: ["ctrl", "meta", "shift"],
      rubberband: true,
      modifiers: "shift",
      movable: !readOnly,
      // Let X6 topics receive both clicks for editing and node move events for summary repair.
      pointerEvents: document.kind === "mind-map" ? "none" : "auto",
      showNodeSelectionBox: true,
      showEdgeSelectionBox: true,
    }));
    const transformPlugin = document.kind === "architecture" && !readOnly
      ? new Transform({
        rotating: false,
        resizing: {
          enabled: true,
          orthogonal: (node) => node.getData<NodeData>()?.shape === "boundary",
          minWidth: (node) => (node.getData<NodeData>()?.shape === "boundary"
            ? ARCHITECTURE_BOUNDARY_MIN_WIDTH
            : ARCHITECTURE_COMPONENT_MIN_WIDTH),
          minHeight: (node) => (node.getData<NodeData>()?.shape === "boundary"
            ? ARCHITECTURE_BOUNDARY_MIN_HEIGHT
            : ARCHITECTURE_COMPONENT_MIN_HEIGHT),
          maxWidth: 2400,
          maxHeight: 2400,
          allowReverse: false,
          autoScroll: true,
        },
      })
      : null;
    if (transformPlugin) graph.use(transformPlugin);
    let relationHover: { type: "node" | "edge"; id: string } | null = null;
    let relationSelection: { type: "node" | "edge"; id: string } | null = null;
    const refreshRelationFocus = () => {
      if (document.kind === "architecture") {
        focusArchitectureRelations(graph, containerRef.current, relationHover ?? relationSelection);
      }
    };
    if (document.kind === "architecture") {
      graph.on("render:done", refreshRelationFocus);
    }
    const summaries = new Map(document.summaries?.map(item => [item.summaryNodeId, item]));
    graph.addNodes(document.nodes.map((node) => {
      const inferredResourceIcon = document.kind === "architecture" && !node.resourceIcon
        ? inferArchitectureResourceIcon(node.label, t)
        : undefined;
      return nodeMetadata({
        ...node,
        summary: summaries.get(node.id),
        ...(inferredResourceIcon ? { resourceIcon: inferredResourceIcon } : {}),
      }, documentTheme, document.kind, appearance, documentStructure);
    }));
    if (document.kind === "architecture") {
      for (const node of graph.getNodes()) {
        const parentId = node.getData<NodeData>()?.parentId;
        const parent = parentId ? graph.getCellById(parentId) : null;
        if (parent?.isNode()) parent.addChild(node);
      }
    }
    graph.addEdges(document.edges.map((edge) => edgeMetadata(edge, document.kind, documentTheme, appearance, documentStructure)));
    if (usesOrthogonalDiagramEdges(document.kind)) applyOrthogonalEdgePorts(graph, document.kind);
    if (document.kind === "architecture") {
      graph.on("node:mouseenter", ({ node }: { node: Node }) => {
        if (node.getData<NodeData>()?.shape === "boundary") return;
        relationHover = { type: "node", id: node.id };
        refreshRelationFocus();
      });
      graph.on("node:mouseleave", ({ node }: { node: Node }) => {
        if (relationHover?.type === "node" && relationHover.id === node.id) relationHover = null;
        refreshRelationFocus();
      });
      graph.on("edge:mouseenter", ({ edge }: { edge: Edge }) => {
        relationHover = { type: "edge", id: edge.id };
        refreshRelationFocus();
      });
      graph.on("edge:mouseleave", ({ edge }: { edge: Edge }) => {
        if (relationHover?.type === "edge" && relationHover.id === edge.id) relationHover = null;
        refreshRelationFocus();
      });
    }
    applyGraphPalette(graph, documentTheme, document.kind, appearance, documentStructure);
    graph.on("scale", () => setZoomPercent(Math.round(graph.scale().sx * 100)));
    graph.cleanHistory();
    const scroller = getDiagramScroller(graph);
    scroller?.disableAutoResize();
    const settleLoadedViewport = () => {
      if (graphRef.current !== graph) return false;
      if (!diagramCanvasIsReady(canvasSurfaceRef.current)) return false;
      ensureDiagramPaperContainsNodes(graph);
      fitDiagramContent(graph, document, containerRef.current, 32);
      return true;
    };
    settleLoadedViewport();
    graph.once("render:done", settleLoadedViewport);
    const loadFitFrame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => settleLoadedViewport());
    });
    const canvasSurface = canvasSurfaceRef.current;
    let loadFitObserver: ResizeObserver | null = null;
    if (canvasSurface) {
      loadFitObserver = new ResizeObserver(() => {
        if (settleLoadedViewport()) loadFitObserver?.disconnect();
      });
      loadFitObserver.observe(canvasSurface);
    }
    const loadFitTimer = window.setTimeout(() => {
      if (graphRef.current !== graph) return;
      loadFitObserver?.disconnect();
      scroller?.enableAutoResize();
      scroller?.updateScroller();
      settleLoadedViewport();
    }, SCROLLER_AUTORESIZE_SETTLE_MS);

    const updateHistory = () => setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    const refreshArchitecturePorts = () => {
      if (document.kind !== "architecture") return;
      const historyEnabled = graph.isHistoryEnabled();
      if (historyEnabled) graph.disableHistory();
      try {
        applyOrthogonalEdgePorts(graph, document.kind);
      } finally {
        if (historyEnabled) graph.enableHistory();
      }
    };
    const markDirty = () => {
      if (viewOnlyRef.current) return;
      if (!readOnly) {
        const currentDocument = graphToDocument(graph, document.kind, themeRef.current, structureRef.current);
        const hasChanges = savedSnapshotRef.current !== diagramEditorSnapshot(titleRef.current, currentDocument);
        setDirty(hasChanges);
        if (hasChanges) setDirtyVersion((current) => current + 1);
      }
      updateHistory();
    };
    const clearSelectionAfterHistory = () => {
      transformPlugin?.clearWidgets();
      relationSelection = null;
      relationHover = null;
      refreshRelationFocus();
      refreshArchitecturePorts();
      applyGraphPalette(graph, themeRef.current, document.kind, appearanceRef.current, structureRef.current);
      graph.cleanSelection();
      if (isConnectableDiagram(document.kind)) setOnlyFlowNodePortsActive(graph);
      setSelectedNodeId(null);
      setSelectedNodeIds([]);
      setSelectedNodeLabel("");
      setSelectedEdgeId(null);
      setSelectedEdgeLabel("");
      setHasSelection(false);
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
      ));
    };
    graph.on("model:updated", markDirty);
    graph.on("history:change", updateHistory);
    graph.on("history:undo", clearSelectionAfterHistory);
    graph.on("history:redo", clearSelectionAfterHistory);
    if (transformPlugin) {
      const syncBoundaryContainment = (node: Node) => {
        if (node.getData<NodeData>()?.shape !== "boundary") return;
        const children = graph.getNodes().filter((candidate) => (
          (candidate.getParentId() ?? candidate.getData<NodeData>()?.parentId) === node.id
        ));
        if (children.length === 0) return;
        const current = { ...node.getPosition(), ...node.getSize() };
        const clamped = clampArchitectureBoundaryRect(
          current,
          children.map((child) => ({ ...child.getPosition(), ...child.getSize() })),
        );
        if (
          clamped.x !== current.x
          || clamped.y !== current.y
          || clamped.width !== current.width
          || clamped.height !== current.height
        ) {
          node.prop({
            position: { x: clamped.x, y: clamped.y },
            size: { width: clamped.width, height: clamped.height },
          });
        }
      };
      const syncResizedArchitectureNode = (node: Node) => {
        const data = node.getData<NodeData>();
        if (data?.shape === "boundary") {
          syncBoundaryContainment(node);
          return;
        }
        const historyEnabled = graph.isHistoryEnabled();
        if (historyEnabled) graph.disableHistory();
        try {
          refreshNodeLabel(node, data?.label ?? "", structureRef.current);
          refreshArchitecturePorts();
        } finally {
          if (historyEnabled) graph.enableHistory();
        }
      };
      graph.on("node:resizing", ({ node }: { node: Node }) => {
        syncResizedArchitectureNode(node);
      });
      graph.on("node:resized", ({ node }: { node: Node }) => {
        syncResizedArchitectureNode(node);
        ensureDiagramPaperContainsNodes(graph);
        markDirty();
      });
      graph.on("selection:changed", ({ selected }) => {
        const selectedNodes = selected.filter((cell): cell is Node => cell.isNode());
        setSelectedNodeIds(selectedNodes.map((node) => node.id));
        if (selectedNodes.length !== 1) transformPlugin.clearWidgets();
      });
    } else {
      graph.on("selection:changed", ({ selected }) => {
        const selectedNodes = selected.filter((cell): cell is Node => cell.isNode());
        setSelectedNodeIds(selectedNodes.map((node) => node.id));
      });
    }
    if (document.kind === "architecture") {
      let translatingGroup = false;
      graph.on("node:change:position", ({ node, options }) => {
        if (readOnly || translatingGroup || !options?.ui || options?.translateBy !== node.id) return;
        if (!graph.isSelected(node)) return;
        const selectedNodes = graph.getSelectedCells().filter((cell): cell is Node => cell.isNode());
        if (selectedNodes.length < 2) return;
        const current = node.getPosition();
        const previous = node.previous("position") as { x: number; y: number } | undefined;
        if (!previous) return;
        const dx = current.x - previous.x;
        const dy = current.y - previous.y;
        if (dx === 0 && dy === 0) return;
        const selectedIds = new Set(selectedNodes.map((item) => item.id));
        translatingGroup = true;
        try {
          for (const item of selectedNodes) {
            if (item.id === node.id) continue;
            const parentId = item.getParentId() || item.getData<NodeData>()?.parentId;
            if (parentId && selectedIds.has(parentId)) continue;
            item.translate(dx, dy);
          }
        } finally {
          translatingGroup = false;
        }
      });
      graph.on("node:change:parent", ({ node }: { node: Node }) => {
        const data = node.getData<NodeData>();
        if (!data || data.shape === "boundary") return;
        const nextParentId = node.getParentId() || undefined;
        if (data.parentId === nextParentId) return;
        const historyEnabled = graph.isHistoryEnabled();
        if (historyEnabled) graph.disableHistory();
        try {
          const { parentId: _previousParentId, ...restData } = data;
          node.replaceData(nextParentId ? { ...restData, parentId: nextParentId } : restData);
        } finally {
          if (historyEnabled) graph.enableHistory();
        }
        setNodeParentRevision((current) => current + 1);
      });
      graph.on("node:embedded", ({ currentParent }: { currentParent?: Cell | null }) => {
        if (currentParent?.isNode()) {
          const children = graph.getNodes().filter((candidate) => candidate.getParentId() === currentParent.id);
          if (children.length > 0) {
            const current = { ...currentParent.getPosition(), ...currentParent.getSize() };
            const clamped = clampArchitectureBoundaryRect(
              current,
              children.map((child) => ({ ...child.getPosition(), ...child.getSize() })),
            );
            if (
              clamped.x !== current.x
              || clamped.y !== current.y
              || clamped.width !== current.width
              || clamped.height !== current.height
            ) {
              currentParent.prop({
                position: { x: clamped.x, y: clamped.y },
                size: { width: clamped.width, height: clamped.height },
              });
            }
          }
        }
        refreshArchitecturePorts();
      });
    }
    graph.on("node:selected", ({ node }: { node: Node }) => {
      if (isConnectableDiagram(document.kind)) setFlowNodePortsActive(graph, node, true);
    });
    graph.on("node:unselected", ({ node }: { node: Node }) => {
      if (isConnectableDiagram(document.kind)) setFlowNodePortsActive(graph, node, false);
    });
    const previewThumbnail = (node: Node, target: EventTarget | null) => {
      const data = node.getData<NodeData>();
      if (document.kind !== "mind-map" || !data?.imageResourceId || !(target instanceof Element)
        || !target.matches("image[data-mind-map-image]")) return false;
      setImagePreview({ src: resolveDiagramNodeImageHref(data.imageResourceId), alt: data.label });
      return true;
    };
    graph.on("node:click", ({ node, e }) => {
      const data = node.getData<NodeData>();
      if (
        document.kind === "architecture"
        && data?.groupId
        && !e.shiftKey
        && !e.ctrlKey
        && !e.metaKey
      ) {
        const groupMembers = graph.getNodes().filter((candidate) => candidate.getData<NodeData>()?.groupId === data.groupId);
        if (groupMembers.length > 1) {
          graph.cleanSelection();
          graph.select(groupMembers);
        }
      }
      const selectedNodes = graph.getSelectedCells().filter((cell): cell is Node => cell.isNode());
      const activeIds = selectedNodes.length > 0 ? selectedNodes.map((cell) => cell.id) : [node.id];
      setSelectedNodeIds(activeIds);
      relationSelection = document.kind === "architecture" && data?.shape !== "boundary"
        ? { type: "node", id: node.id }
        : null;
      refreshRelationFocus();
      dismissFlowQuickCreate();
      if (isConnectableDiagram(document.kind)) setOnlyFlowNodePortsActive(graph, node);
      containerRef.current?.focus({ preventScroll: true });
      setSelectedNodeId(activeIds.length === 1 ? node.id : null);
      setSelectedNodeLabel(activeIds.length === 1 ? (data?.label ?? "") : "");
      setSelectedEdgeId(null);
      setSelectedEdgeLabel("");
      setHasSelection(true);
      if (transformPlugin && activeIds.length > 1) {
        transformPlugin.clearWidgets();
      }
      // Keep the toolbar selection in sync even when X6 emits a tap as a click.
      const eventType = e.originalEvent?.type;
      if ((readOnly && eventType === "mouseup") || (singleTouchRef.current && eventType === "touchend")) {
        // Suppress the compatibility mouse click after a tap; it can hit the
        // newly opened overlay or clear the selection behind it.
        if (previewThumbnail(node, e.target)) e.preventDefault();
      }
    });
    graph.on("node:dblclick", ({ node, e }) => {
      if (!previewThumbnail(node, e.target)) beginNodeEdit(node);
    });
    const mindMapView = () => ({
      theme: themeRef.current, appearance: appearanceRef.current, structure: structureRef.current,
    });
    const beforeMove = () => !readOnly && document.kind === "mind-map" && graphSummaries(graph).length
      ? graphToDocument(graph, "mind-map", themeRef.current, structureRef.current) : null;
    let dragStart: DiagramDocument | null = null;
    graph.on("node:move", () => { dragStart = beforeMove(); });
    // X6 ends its mouse history batch after cell:mouseup, before node:moved.
    graph.on("cell:mouseup", () => {
      if (!dragStart) return;
      repairGraphSummaries(graph, dragStart, mindMapView());
      dragStart = null;
      setNodeParentRevision(value => value + 1);
    });
    graph.on("node:mouseup", () => {
      if (document.kind === "architecture") {
        refreshArchitecturePorts();
        return;
      }
      if (document.kind !== "mind-map") return;
      const historyEnabled = graph.isHistoryEnabled();
      if (historyEnabled) graph.disableHistory();
      try {
        applyMindMapHierarchy(graph, themeRef.current, appearanceRef.current, structureRef.current);
      } finally {
        if (historyEnabled) graph.enableHistory();
      }
    });
    graph.on("edge:click", ({ edge }: { edge: Edge }) => {
      transformPlugin?.clearWidgets();
      relationSelection = { type: "edge", id: edge.id };
      refreshRelationFocus();
      dismissFlowQuickCreate();
      if (isConnectableDiagram(document.kind)) setOnlyFlowNodePortsActive(graph);
      setSelectedNodeId(null);
      setSelectedNodeIds([]);
      setSelectedNodeLabel("");
      setSelectedEdgeId(edge.id);
      setSelectedEdgeLabel(String(edge.getLabels()[0]?.attrs?.label?.text ?? ""));
      setHasSelection(true);
    });
    graph.on("blank:click", () => {
      relationSelection = null;
      relationHover = null;
      refreshRelationFocus();
      dismissFlowQuickCreate();
      if (isConnectableDiagram(document.kind)) setOnlyFlowNodePortsActive(graph);
      setSelectedNodeId(null);
      setSelectedNodeIds([]);
      setSelectedNodeLabel("");
      setSelectedEdgeId(null);
      setSelectedEdgeLabel("");
      setHasSelection(false);
    });
    graph.on("edge:removed", ({ edge }: { edge: Edge }) => {
      if (relationSelection?.type === "edge" && relationSelection.id === edge.id) relationSelection = null;
      if (relationHover?.type === "edge" && relationHover.id === edge.id) relationHover = null;
      refreshRelationFocus();
      const draft = edge.getData<{ quickConnectDraft?: boolean; restoreHistory?: boolean }>();
      if (flowQuickCreateRef.current?.draftEdgeId === edge.id) {
        flowQuickCreateRef.current = null;
        setFlowQuickCreate(null);
      }
      if (draft?.quickConnectDraft && draft.restoreHistory) graph.enableHistory();
    });
    graph.on("node:removed", ({ node }: { node: Node }) => {
      if (relationSelection?.type === "node" && relationSelection.id === node.id) relationSelection = null;
      if (relationHover?.type === "node" && relationHover.id === node.id) relationHover = null;
      refreshRelationFocus();
    });
    let edgeConnectHandledSeq = 0;
    const restoreSelectedFlowPorts = () => {
      if (!isConnectableDiagram(document.kind)) return;
      const selectedNode = graph.getSelectedCells().find((cell): cell is Node => cell.isNode());
      setOnlyFlowNodePortsActive(graph, selectedNode);
    };
    const showFlowQuickCreate = (
      edge: Edge,
      sourceNodeId: string,
      sourcePort: FlowPort | undefined,
      point: { x: number; y: number },
      restoreHistory: boolean,
    ) => {
      if (!containerRef.current) return;
      const containerRect = containerRef.current.getBoundingClientRect();
      const overlayPoint = containerRect.width > 0 && containerRect.height > 0
        ? (() => {
          const client = graph.localToClient(point);
          return { x: client.x - containerRect.left, y: client.y - containerRect.top };
        })()
        : graph.localToGraph(point);
      const nextQuickCreate: FlowQuickCreateState = {
        draftEdgeId: edge.id,
        restoreHistory,
        sourceNodeId,
        sourcePort,
        x: point.x,
        y: point.y,
        left: Math.max(12, Math.min(overlayPoint.x + 12, containerRef.current.clientWidth - FLOW_QUICK_CREATE_WIDTH - 12)),
        top: Math.max(12, Math.min(overlayPoint.y + 12, containerRef.current.clientHeight - FLOW_QUICK_CREATE_HEIGHT - 12)),
      };
      flowQuickCreateRef.current = nextQuickCreate;
      setFlowQuickCreate(nextQuickCreate);
      if (restoreHistory) graph.enableHistory();
    };
    const openFlowQuickCreate = (sourceNode: Node) => {
      dismissFlowQuickCreate();
      const sourceBounds = sourceNode.getBBox();
      const nextSize = compactFlowchartNodeSize("process");
      const sourcePort: FlowPort = "right";
      const point = {
        x: sourceBounds.x + sourceBounds.width + 96 + nextSize.width / 2,
        y: sourceBounds.y + sourceBounds.height / 2,
      };
      const restoreHistory = graph.isHistoryEnabled();
      if (restoreHistory) graph.disableHistory();
      const draftEdge = graph.addEdge({
        ...edgeMetadata(
          { id: createId("edge"), source: sourceNode.id, target: "" },
          document.kind,
          themeRef.current,
          appearanceRef.current,
        ),
        source: { cell: sourceNode.id, port: sourcePort },
        target: point,
        data: { quickConnectDraft: true, restoreHistory },
      });
      showFlowQuickCreate(draftEdge, sourceNode.id, sourcePort, point, restoreHistory);
    };
    openFlowQuickCreateRef.current = openFlowQuickCreate;
    graph.on("edge:connected", ({ edge, isNew, type, currentCell, currentPort, currentPoint }) => {
      if (!isConnectableDiagram(document.kind) || !isNew || type !== "target") return;
      edgeConnectHandledSeq += 1;
      const sourceNodeId = edge.getSourceCellId();
      const source = edge.getSource();
      const draft = edge.getData<{ restoreHistory?: boolean }>();
      const removeDraft = () => {
        graph.removeCell(edge);
        if (draft?.restoreHistory) graph.enableHistory();
      };
      if (!sourceNodeId) {
        removeDraft();
        restoreSelectedFlowPorts();
        return;
      }
      if (currentCell?.isNode()) {
        removeDraft();
        graph.startBatch("connect");
        graph.addEdge({
          ...edgeMetadata(
            { id: edge.id, source: sourceNodeId, target: currentCell.id },
            document.kind,
            themeRef.current,
            appearanceRef.current,
          ),
          source,
          target: { cell: currentCell.id, ...(currentPort ? { port: currentPort } : {}) },
        });
        graph.stopBatch("connect");
        if (usesOrthogonalDiagramEdges(document.kind)) applyOrthogonalEdgePorts(graph, document.kind);
        restoreSelectedFlowPorts();
        return;
      }
      restoreSelectedFlowPorts();
      if (!currentPoint || !containerRef.current) {
        removeDraft();
        return;
      }
      showFlowQuickCreate(
        edge,
        sourceNodeId,
        "port" in source && typeof source.port === "string" ? source.port as FlowPort : undefined,
        currentPoint,
        Boolean(draft?.restoreHistory),
      );
    });
    const handleFlowPointerDown = (event: PointerEvent) => {
      if (document.kind !== "flowchart" || readOnly || event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      const port = target?.closest(".x6-port-body");
      const node = target?.closest(".x6-node");
      const sourcePort = port?.getAttribute("port") as FlowPort | null;
      const sourceNodeId = node?.getAttribute("data-cell-id");
      if (!sourcePort || !sourceNodeId) return;
      flowPointerDragRef.current = {
        sourceNodeId,
        sourcePort,
        startClientX: event.clientX,
        startClientY: event.clientY,
      };
    };
    const handleFlowPointerUp = (event: PointerEvent) => {
      const pointerDrag = flowPointerDragRef.current;
      flowPointerDragRef.current = null;
      if (!pointerDrag) {
        if (isConnectableDiagram(document.kind) && !readOnly) {
          window.setTimeout(() => {
            if (graphRef.current === graph && !flowQuickCreateRef.current) restoreSelectedFlowPorts();
          }, 0);
        }
        return;
      }
      if (document.kind !== "flowchart" || readOnly) return;
      const seqAtPointerUp = edgeConnectHandledSeq;
      if (Math.hypot(event.clientX - pointerDrag.startClientX, event.clientY - pointerDrag.startClientY) < 8) {
        window.setTimeout(() => {
          if (graphRef.current === graph) restoreSelectedFlowPorts();
        }, 0);
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".x6-port-body") || target?.closest(".x6-node")) {
        window.setTimeout(() => {
          if (graphRef.current === graph && !flowQuickCreateRef.current) restoreSelectedFlowPorts();
        }, 0);
        return;
      }
      const container = containerRef.current;
      if (!container) return;
      const bounds = container.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
        window.setTimeout(() => {
          if (graphRef.current === graph && !flowQuickCreateRef.current) restoreSelectedFlowPorts();
        }, 0);
        return;
      }
      const clientPoint = { x: event.clientX, y: event.clientY };
      window.setTimeout(() => {
        if (graphRef.current !== graph) return;
        restoreSelectedFlowPorts();
        if (edgeConnectHandledSeq !== seqAtPointerUp || flowQuickCreateRef.current) return;
        const point = graph.clientToLocal(clientPoint);
        const existingDraft = graph.getEdges().find((candidate) => candidate.getData<{ quickConnectDraft?: boolean }>()?.quickConnectDraft);
        const restoreHistory = existingDraft
          ? Boolean(existingDraft.getData<{ restoreHistory?: boolean }>()?.restoreHistory)
          : graph.isHistoryEnabled();
        if (!existingDraft && restoreHistory) graph.disableHistory();
        const draftEdge = existingDraft ?? graph.addEdge({
          ...edgeMetadata(
            { id: createId("edge"), source: pointerDrag.sourceNodeId, target: "" },
            document.kind,
            themeRef.current,
            appearanceRef.current,
          ),
          source: { cell: pointerDrag.sourceNodeId, port: pointerDrag.sourcePort },
          target: point,
          data: { quickConnectDraft: true, restoreHistory },
        });
        showFlowQuickCreate(draftEdge, pointerDrag.sourceNodeId, pointerDrag.sourcePort, point, restoreHistory);
      }, 0);
    };
    const containerElement = containerRef.current;
    containerElement.addEventListener("pointerdown", handleFlowPointerDown, true);
    window.addEventListener("pointerup", handleFlowPointerUp, true);
    graph.bindKey(["backspace", "delete"], (event) => {
      event.preventDefault();
      if (!removeGraphSelection(graph, document.kind === "mind-map" ? mindMapView() : undefined)) return;
      setSelectedNodeId(null);
      setSelectedNodeIds([]);
      setSelectedNodeLabel("");
      setSelectedEdgeId(null);
      setSelectedEdgeLabel("");
      setHasSelection(false);
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
      ));
      setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    });
    graph.bindKey("enter", (event) => {
      event.preventDefault();
      const selected = graph.getSelectedCells().find((cell) => cell.isNode());
      if (document.kind === "mind-map") {
        insertNodeRef.current("sibling", selected?.id);
      } else if (selected?.isNode()) {
        beginNodeEdit(selected);
      }
    });
    graph.bindKey("tab", (event) => {
      event.preventDefault();
      const selected = graph.getSelectedCells().find((cell) => cell.isNode());
      if (document.kind === "mind-map") {
        insertNodeRef.current("child", selected?.id);
      } else if (document.kind === "flowchart" && selected?.isNode()) {
        openFlowQuickCreate(selected);
      }
    });
    const readGraph = () => graphToDocument(graph, document.kind, themeRef.current, structureRef.current);
    const selectedIds = () => graph.getSelectedCells().filter(cell => cell.isNode()).map(cell => cell.id);
    const copySelection = () => copyDiagramSelection(readGraph(), selectedIds());
    let lastPasteRoots: string[] = [];
    let destinationId: string | undefined;
    const pasteSelection = (
      snapshot: NonNullable<ReturnType<typeof copySelection>>,
      offset: number,
      batch: "paste" | "duplicate",
    ) => {
      const selected = selectedIds();
      const current = readGraph();
      // Repeating Paste on the just-created branch should add siblings, not deepen the tree.
      if (offset === 24 || selected.length !== lastPasteRoots.length || selected.some(id => !lastPasteRoots.includes(id))) {
        destinationId = selected.length === 1 && !snapshot.nodes.some(node => node.id === selected[0]) ? selected[0] : undefined;
      }
      if (destinationId && !graph.getCellById(destinationId)) destinationId = undefined;
      const copied = pasteDiagramSelection(snapshot, current, offset, destinationId);
      lastPasteRoots = copied.roots;
      const theme = themeRef.current;
      const appearance = appearanceRef.current;
      const structure = structureRef.current;
      if (batch === "paste") graph.startBatch("paste");
      else graph.startBatch("duplicate");
      try {
        graph.addNodes(copied.nodes.map(node => nodeMetadata(node, theme, document.kind, appearance, structure)));
        if (document.kind === "architecture") {
          for (const node of copied.nodes) {
            const parent = node.parentId ? graph.getCellById(node.parentId) : null;
            if (parent?.isNode()) parent.addChild(graph.getCellById(node.id));
          }
        }
        graph.addEdges(copied.edges.map(edge => edgeMetadata(edge, document.kind, theme, appearance, structure)));
        if (document.kind === "mind-map") {
          relayoutMindMapNodes(graph, theme, structure, true);
          applyMindMapHierarchy(graph, theme, appearance, structure);
        } else if (usesOrthogonalDiagramEdges(document.kind)) {
          applyOrthogonalEdgePorts(graph, document.kind);
        }
      } finally {
        graph.stopBatch(batch);
      }
      graph.cleanSelection();
      const ids = document.kind === "mind-map" ? copied.roots : copied.nodes.map(node => node.id);
      const nodes = ids.map(id => graph.getCellById(id)).filter((cell): cell is Node => cell.isNode());
      nodes.forEach(node => graph.select(node));
      const single = nodes.length === 1 ? nodes[0] : null;
      setSelectedNodeIds(ids);
      setSelectedNodeId(single?.id ?? null);
      setSelectedNodeLabel(single?.getData<NodeData>()?.label ?? "");
      setSelectedEdgeId(null);
      setSelectedEdgeLabel("");
      setHasSelection(nodes.length > 0);
      ensureDiagramPaperContainsNodes(graph);
      if (single && document.kind === "mind-map") revealDiagramNode(graph, single);
      markDirty();
    };
    const unbindClipboard = bindDiagramClipboard(
      // X6 focuses the outer scroller after mouseup, not the nested graph container.
      scroller?.container ?? containerElement,
      () => !readOnly && !viewOnlyRef.current && !nodeEditorRef.current && !flowQuickCreateRef.current,
      copySelection,
      (snapshot, offset) => pasteSelection(snapshot, offset, "paste"),
    );
    if (isConnectableDiagram(document.kind)) {
      graph.bindKey(["meta+d", "ctrl+d"], (event) => {
        event.preventDefault();
        const snapshot = copySelection();
        if (snapshot) pasteSelection(snapshot, 24, "duplicate");
      });
    }
    const nudgeSelection = (event: KeyboardEvent) => {
      const selectedNodes = graph.getSelectedCells().filter((cell): cell is Node => cell.isNode());
      if (selectedNodes.length === 0) return;
      event.preventDefault();
      const distance = event.shiftKey ? 10 : 1;
      const movement = {
        ArrowUp: { dx: 0, dy: -distance },
        ArrowDown: { dx: 0, dy: distance },
        ArrowLeft: { dx: -distance, dy: 0 },
        ArrowRight: { dx: distance, dy: 0 },
      }[event.key];
      if (!movement) return;
      const before = beforeMove();
      graph.startBatch("nudge");
      selectedNodes.forEach((node) => node.translate(movement.dx, movement.dy));
      if (before) repairGraphSummaries(graph, before, mindMapView());
      graph.stopBatch("nudge");
    };
    graph.bindKey(["up", "down", "left", "right", "shift+up", "shift+down", "shift+left", "shift+right"], nudgeSelection);
    graph.bindKey("0", (event) => {
      event.preventDefault();
      fitDiagramContent(graph, document, containerRef.current);
    });
    graph.bindKey("1", (event) => {
      event.preventDefault();
      ensureDiagramPaperContainsNodes(graph);
      zoomDiagram(graph, 1, true);
      ensureDiagramPaperContainsNodes(graph);
      centerDiagramContent(graph);
    });
    graph.bindKey("esc", (event) => {
      if (!flowQuickCreateRef.current) return;
      event.preventDefault();
      dismissFlowQuickCreate();
    });
    graph.bindKey(["meta+z", "ctrl+z"], (event) => {
      event.preventDefault();
      graph.undo();
      applyGraphPalette(graph, themeRef.current, document.kind, appearanceRef.current, structureRef.current);
      graph.cleanSelection();
      setSelectedNodeId(null);
      setSelectedNodeIds([]);
      setSelectedNodeLabel("");
      setSelectedEdgeId(null);
      setSelectedEdgeLabel("");
      setHasSelection(false);
      setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
      ));
    });
    graph.bindKey(["meta+shift+z", "ctrl+shift+z", "ctrl+y"], (event) => {
      event.preventDefault();
      graph.redo();
      applyGraphPalette(graph, themeRef.current, document.kind, appearanceRef.current, structureRef.current);
      graph.cleanSelection();
      setSelectedNodeId(null);
      setSelectedNodeIds([]);
      setSelectedNodeLabel("");
      setSelectedEdgeId(null);
      setSelectedEdgeLabel("");
      setHasSelection(false);
      setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
      ));
    });
    return () => {
      unbindClipboard();
      if (containerElement) delete containerElement.dataset.relationsFocused;
      containerElement?.removeEventListener("pointerdown", handleFlowPointerDown, true);
      window.removeEventListener("pointerup", handleFlowPointerUp, true);
      flowPointerDragRef.current = null;
      openFlowQuickCreateRef.current = () => undefined;
      nodeEditorRef.current = null;
      loadFitObserver?.disconnect();
      window.clearTimeout(loadFitTimer);
      window.cancelAnimationFrame(loadFitFrame);
      if (scrollerResumeTimerRef.current !== null) {
        window.clearTimeout(scrollerResumeTimerRef.current);
        scrollerResumeTimerRef.current = null;
      }
      graphRef.current = null;
      if (resizeUndoGraphRef.current === graph) resizeUndoGraphRef.current = null;
      graph.dispose();
    };
  }, [beginNodeEdit, dismissFlowQuickCreate, graphReloadVersion, editorInstanceMemoKey, readOnly]);
};
