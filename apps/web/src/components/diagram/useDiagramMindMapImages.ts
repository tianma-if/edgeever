import { useCallback, useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Graph } from "@antv/x6";
import {
  initialMindMapImageDisplaySize,
  isValidMindMapWidth,
  mindMapImageNaturalSize,
  resolveResourceUploadMimeType,
  type DiagramDocument,
  type DiagramStructure,
  type DiagramTheme,
  type MemoDetail,
} from "@edgeever/shared";
import type { DiagramImage } from "@/components/DiagramImagePreview";
import { diagramEditorSnapshot } from "@/lib/diagram-editor-snapshot";
import type { DiagramAppearance } from "@/lib/diagram-theme";
import type { EdgeEverRepository } from "@/lib/repository";
import type { NodeData, NodeEditorState } from "./diagram-types";
import { graphToDocument, refreshNodeLabel } from "./diagram-graph-cells";
import { applyMindMapHierarchy, relayoutMindMapNodes } from "./diagram-graph-operations";
import {
  SUPPORTED_NODE_IMAGE_MIME_TYPES,
  measureImageFileDimensions,
  revealDiagramNode,
  suspendScrollerAutoResize,
} from "./diagram-viewport";

type UseDiagramMindMapImagesOptions = {
  documentKind?: DiagramDocument["kind"];
  readOnly: boolean;
  repository: EdgeEverRepository;
  selectedNodeId: string | null;
  uploadingNodeImage: boolean;
  imagePreview: DiagramImage | null;
  graphRef: MutableRefObject<Graph | null>;
  memoRef: MutableRefObject<MemoDetail>;
  titleRef: MutableRefObject<string>;
  themeRef: MutableRefObject<DiagramTheme>;
  structureRef: MutableRefObject<DiagramStructure>;
  appearanceRef: MutableRefObject<DiagramAppearance>;
  savedSnapshotRef: MutableRefObject<string>;
  scrollerResumeTimerRef: MutableRefObject<number | null>;
  resizeUndoGraphRef: MutableRefObject<Graph | null>;
  nodeEditorRef: MutableRefObject<NodeEditorState | null>;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setUploadingNodeImage: Dispatch<SetStateAction<boolean>>;
  setNodeImageRevision: Dispatch<SetStateAction<number>>;
  setSelectedNodeLabel: Dispatch<SetStateAction<string>>;
  setHistoryState: Dispatch<SetStateAction<{ undo: boolean; redo: boolean }>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setDirtyVersion: Dispatch<SetStateAction<number>>;
  t: (key: string) => string;
};

export const useDiagramMindMapImages = ({
  documentKind,
  readOnly,
  repository,
  selectedNodeId,
  uploadingNodeImage,
  imagePreview,
  graphRef,
  memoRef,
  titleRef,
  themeRef,
  structureRef,
  appearanceRef,
  savedSnapshotRef,
  scrollerResumeTimerRef,
  resizeUndoGraphRef,
  nodeEditorRef,
  setSaveError,
  setUploadingNodeImage,
  setNodeImageRevision,
  setSelectedNodeLabel,
  setHistoryState,
  setDirty,
  setDirtyVersion,
  t,
}: UseDiagramMindMapImagesOptions) => {
  const attachImageToMindMapNode = useCallback(async (nodeId: string, file: File) => {
    const graph = graphRef.current;
    const currentMemo = memoRef.current;
    if (!graph || !currentMemo || readOnly || documentKind !== "mind-map" || uploadingNodeImage) return;
    const cell = graph.getCellById(nodeId);
    if (!cell?.isNode()) return;
    const mimeType = resolveResourceUploadMimeType(file.name, file.type);
    if (!mimeType || !SUPPORTED_NODE_IMAGE_MIME_TYPES.has(mimeType)) {
      setSaveError(t("diagram.nodeImageUnsupported"));
      return;
    }
    setSaveError(null);
    setUploadingNodeImage(true);
    try {
      const [dimensions, uploaded] = await Promise.all([
        measureImageFileDimensions(file),
        repository.uploadMemoResource(currentMemo.id, file),
      ]);
      if (graphRef.current !== graph) return;
      const target = graph.getCellById(nodeId);
      if (!target?.isNode()) return;
      const data = target.getData<NodeData>() ?? { label: "", shape: "topic" as const };
      const imageWidth = dimensions?.width ?? uploaded.resource.width ?? undefined;
      const imageHeight = dimensions?.height ?? uploaded.resource.height ?? undefined;
      const naturalSize = { imageWidth, imageHeight };
      const imageDisplaySize = initialMindMapImageDisplaySize(naturalSize);
      const { imageWidth: _w, imageHeight: _h, imageDisplaySize: _d, ...restData } = data;
      const settleScroller = suspendScrollerAutoResize(graph, scrollerResumeTimerRef, () => graphRef.current === graph);
      graph.startBatch("node-image");
      target.replaceData({
        ...restData,
        imageResourceId: uploaded.resource.id,
        ...(imageDisplaySize ? { ...naturalSize, imageDisplaySize } : {}),
      } satisfies NodeData);
      refreshNodeLabel(target, data.label, structureRef.current);
      relayoutMindMapNodes(graph, themeRef.current, structureRef.current, true);
      applyMindMapHierarchy(graph, themeRef.current, appearanceRef.current, structureRef.current);
      graph.stopBatch("node-image");
      settleScroller();
      revealDiagramNode(graph, target);
      setNodeImageRevision((current) => current + 1);
      setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
      setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, "mind-map", themeRef.current, structureRef.current),
      ));
      setDirtyVersion((current) => current + 1);
    } catch {
      setSaveError(t("diagram.nodeImageUploadError"));
    } finally {
      setUploadingNodeImage(false);
    }
  }, [
    appearanceRef,
    documentKind,
    graphRef,
    memoRef,
    readOnly,
    repository,
    savedSnapshotRef,
    scrollerResumeTimerRef,
    setDirty,
    setDirtyVersion,
    setHistoryState,
    setNodeImageRevision,
    setSaveError,
    setUploadingNodeImage,
    structureRef,
    t,
    themeRef,
    titleRef,
    uploadingNodeImage,
  ]);

  const resizeMindMapNode = useCallback((
    nodeId: string,
    change: { customWidth: number | undefined } | { resourceId: string; size: number },
  ) => {
    const graph = graphRef.current;
    if (!graph || readOnly || documentKind !== "mind-map") return;
    const cell = graph.getCellById(nodeId);
    if (!cell?.isNode()) return;
    const data = cell.getData<NodeData>();
    if (!data) return;
    const next = { ...data };
    if ("customWidth" in change) {
      if (data.customWidth === change.customWidth) return;
      if (change.customWidth === undefined) delete next.customWidth;
      else if (isValidMindMapWidth(change.customWidth)) next.customWidth = change.customWidth;
      else return;
    } else {
      if (data.imageResourceId !== change.resourceId || !mindMapImageNaturalSize(data) || data.imageDisplaySize === change.size) return;
      next.imageDisplaySize = change.size;
    }
    const batch = "customWidth" in change ? "resize-node-width" : "resize-node-image";
    const settleScroller = suspendScrollerAutoResize(graph, scrollerResumeTimerRef, () => graphRef.current === graph);
    resizeUndoGraphRef.current = graph;
    graph.startBatch(batch);
    try {
      cell.replaceData(next);
      refreshNodeLabel(cell, data.label, structureRef.current);
      relayoutMindMapNodes(graph, themeRef.current, structureRef.current, true);
      applyMindMapHierarchy(graph, themeRef.current, appearanceRef.current, structureRef.current);
    } finally {
      graph.stopBatch(batch);
      settleScroller();
    }
    setNodeImageRevision((current) => current + 1);
    setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
      titleRef.current,
      graphToDocument(graph, "mind-map", themeRef.current, structureRef.current),
    ));
    setDirtyVersion((current) => current + 1);
  }, [
    appearanceRef,
    documentKind,
    graphRef,
    readOnly,
    resizeUndoGraphRef,
    savedSnapshotRef,
    scrollerResumeTimerRef,
    setDirty,
    setDirtyVersion,
    setHistoryState,
    setNodeImageRevision,
    structureRef,
    themeRef,
    titleRef,
  ]);

  const removeImageFromSelectedMindMapNode = useCallback(() => {
    const graph = graphRef.current;
    if (!graph || !selectedNodeId || readOnly || documentKind !== "mind-map") return;
    const target = graph.getCellById(selectedNodeId);
    if (!target?.isNode()) return;
    const data = target.getData<NodeData>();
    if (!data?.imageResourceId) return;
    const nextLabel = data.label.trim() ? data.label : t("diagram.newTopic");
    const { imageResourceId: _id, imageWidth: _w, imageHeight: _h, imageDisplaySize: _d, ...restData } = data;
    const settleScroller = suspendScrollerAutoResize(graph, scrollerResumeTimerRef, () => graphRef.current === graph);
    graph.startBatch("remove-node-image");
    target.replaceData({ ...restData, label: nextLabel } satisfies NodeData);
    refreshNodeLabel(target, nextLabel, structureRef.current);
    relayoutMindMapNodes(graph, themeRef.current, structureRef.current, true);
    applyMindMapHierarchy(graph, themeRef.current, appearanceRef.current, structureRef.current);
    graph.stopBatch("remove-node-image");
    settleScroller();
    setSelectedNodeLabel(nextLabel);
    setNodeImageRevision((current) => current + 1);
    setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
      titleRef.current,
      graphToDocument(graph, "mind-map", themeRef.current, structureRef.current),
    ));
    setDirtyVersion((current) => current + 1);
  }, [
    appearanceRef,
    documentKind,
    graphRef,
    readOnly,
    savedSnapshotRef,
    scrollerResumeTimerRef,
    selectedNodeId,
    setDirty,
    setDirtyVersion,
    setHistoryState,
    setNodeImageRevision,
    setSelectedNodeLabel,
    structureRef,
    t,
    themeRef,
    titleRef,
  ]);

  useEffect(() => {
    if (readOnly || imagePreview || documentKind !== "mind-map") return;
    const handlePaste = (event: ClipboardEvent) => {
      if (nodeEditorRef.current || !selectedNodeId) return;
      const activeElement = typeof window !== "undefined" ? window.document.activeElement : null;
      if (activeElement instanceof HTMLElement && (activeElement.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(activeElement.tagName))) {
        return;
      }
      const files = Array.from(event.clipboardData?.files ?? []);
      const itemFiles = Array.from(event.clipboardData?.items ?? [])
        .map((item) => (item.kind === "file" ? item.getAsFile() : null))
        .filter((file): file is File => Boolean(file));
      const imageFile = [...files, ...itemFiles].find((file) => {
        const mime = resolveResourceUploadMimeType(file.name, file.type);
        return Boolean(mime && SUPPORTED_NODE_IMAGE_MIME_TYPES.has(mime));
      });
      if (!imageFile) return;
      event.preventDefault();
      void attachImageToMindMapNode(selectedNodeId, imageFile);
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [attachImageToMindMapNode, documentKind, imagePreview, nodeEditorRef, readOnly, selectedNodeId]);

  return {
    attachImageToMindMapNode,
    resizeMindMapNode,
    removeImageFromSelectedMindMapNode,
  };
};
