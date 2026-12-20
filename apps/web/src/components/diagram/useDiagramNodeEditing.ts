import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Graph, Node } from "@antv/x6";
import type { DiagramStructure, DiagramTheme } from "@edgeever/shared";
import type { DiagramAppearance } from "@/lib/diagram-theme";
import { nodeEditorState, refreshNodeLabel } from "./diagram-graph-cells";
import { applyMindMapHierarchy, relayoutMindMapNodes } from "./diagram-graph-operations";
import type { ArchitectureLibraryItem, NodeData, NodeEditorState } from "./diagram-types";

type UseDiagramNodeEditingOptions = {
  readOnly: boolean;
  pendingArchitectureItem: ArchitectureLibraryItem | null;
  setPendingArchitectureItem: Dispatch<SetStateAction<ArchitectureLibraryItem | null>>;
  graphRef: MutableRefObject<Graph | null>;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  canvasSurfaceRef: MutableRefObject<HTMLDivElement | null>;
  themeRef: MutableRefObject<DiagramTheme>;
  structureRef: MutableRefObject<DiagramStructure>;
  appearanceRef: MutableRefObject<DiagramAppearance>;
  setSelectedNodeLabel: Dispatch<SetStateAction<string>>;
};

export const useDiagramNodeEditing = ({
  readOnly,
  pendingArchitectureItem,
  setPendingArchitectureItem,
  graphRef,
  containerRef,
  canvasSurfaceRef,
  themeRef,
  structureRef,
  appearanceRef,
  setSelectedNodeLabel,
}: UseDiagramNodeEditingOptions) => {
  const [spacePanActive, setSpacePanActive] = useState(false);
  const [shiftSelectActive, setShiftSelectActive] = useState(false);
  const spacePanActiveRef = useRef(false);
  spacePanActiveRef.current = spacePanActive;
  const [nodeEditor, setNodeEditor] = useState<NodeEditorState | null>(null);
  const nodeEditorRef = useRef<NodeEditorState | null>(null);

  useEffect(() => {
    const isTextInput = (target: EventTarget | null) => target instanceof HTMLElement
      && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    const handleCanvasKeyDown = (event: KeyboardEvent) => {
      if (isTextInput(event.target)) return;
      if (event.key === "Shift") setShiftSelectActive(true);
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.code !== "Space" || !(event.target instanceof globalThis.Node) || !containerRef.current?.contains(event.target)) return;
      event.preventDefault();
      setSpacePanActive(true);
    };
    const handleCanvasKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Shift") setShiftSelectActive(false);
      if (event.code === "Space") setSpacePanActive(false);
    };
    const releaseTemporaryPan = () => {
      setShiftSelectActive(false);
      setSpacePanActive(false);
    };
    window.addEventListener("keydown", handleCanvasKeyDown);
    window.addEventListener("keyup", handleCanvasKeyUp);
    window.addEventListener("blur", releaseTemporaryPan);
    return () => {
      window.removeEventListener("keydown", handleCanvasKeyDown);
      window.removeEventListener("keyup", handleCanvasKeyUp);
      window.removeEventListener("blur", releaseTemporaryPan);
    };
  }, [containerRef]);

  useEffect(() => {
    if (!pendingArchitectureItem) return;
    const cancelPlacement = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPendingArchitectureItem(null);
    };
    window.addEventListener("keydown", cancelPlacement);
    return () => window.removeEventListener("keydown", cancelPlacement);
  }, [pendingArchitectureItem, setPendingArchitectureItem]);

  const beginNodeEdit = useCallback((node: Node) => {
    const graph = graphRef.current;
    if (!graph || readOnly) return;
    const nextEditor = nodeEditorState(graph, node, themeRef.current, appearanceRef.current, canvasSurfaceRef.current);
    nodeEditorRef.current = nextEditor;
    setNodeEditor(nextEditor);
  }, [appearanceRef, canvasSurfaceRef, graphRef, readOnly, themeRef]);

  const finishNodeEdit = useCallback((cancel = false) => {
    const graph = graphRef.current;
    const current = nodeEditorRef.current;
    nodeEditorRef.current = null;
    setNodeEditor(null);
    if (!graph || !current) return null;
    const cell = graph.getCellById(current.nodeId);
    if (!cell?.isNode()) return null;
    if (!cancel) {
      const label = current.allowEmpty ? current.value.trim() : (current.value.trim() || current.originalValue);
      if (label !== current.originalValue) {
        const previousSize = cell.getSize();
        graph.startBatch("edit-label");
        cell.setData({ ...cell.getData<NodeData>(), label });
        refreshNodeLabel(cell, label, structureRef.current);
        if (cell.getData<NodeData>()?.shape === "topic") {
          const nextSize = cell.getSize();
          if (nextSize.width !== previousSize.width || nextSize.height !== previousSize.height) {
            relayoutMindMapNodes(graph, themeRef.current, structureRef.current);
          }
          applyMindMapHierarchy(graph, themeRef.current, appearanceRef.current, structureRef.current);
        }
        graph.stopBatch("edit-label");
        setSelectedNodeLabel(label);
      }
    }
    containerRef.current?.focus({ preventScroll: true });
    return cell;
  }, [appearanceRef, containerRef, graphRef, setSelectedNodeLabel, structureRef, themeRef]);

  return {
    spacePanActive,
    shiftSelectActive,
    spacePanActiveRef,
    nodeEditor,
    setNodeEditor,
    nodeEditorRef,
    beginNodeEdit,
    finishNodeEdit,
  };
};
