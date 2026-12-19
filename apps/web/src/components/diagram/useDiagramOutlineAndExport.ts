import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { Graph } from "@antv/x6";
import type { DiagramDocument, DiagramStructure, DiagramTheme } from "@edgeever/shared";
import { diagramEditorSnapshot } from "@/lib/diagram-editor-snapshot";
import type { DiagramAppearance } from "@/lib/diagram-theme";
import {
  formatMindMapOutline,
  projectMindMapOutline,
  updateMindMapOutlineDraft,
  type MindMapOutlineDraft,
  type MindMapOutlineError,
} from "@/lib/mind-map-outline";
import type { EdgeEverRepository } from "@/lib/repository";
import { graphToDocument } from "./diagram-graph-cells";
import { applyMindMapOutlineDocument } from "./diagram-graph-operations";
import type { NodeData } from "./diagram-types";
import {
  blobToDataUrl,
  createId,
  diagramCanvasColor,
  ensureDiagramPaperContainsNodes,
  fitDiagramContent,
  prepareExportSvg,
  resolveDiagramNodeImageHref,
} from "./diagram-viewport";

export type OutlinePendingBulk = (Extract<ReturnType<typeof projectMindMapOutline>, { ok: true }> & { removedCount: number }) | null;

type UseDiagramOutlineAndExportOptions = {
  document: DiagramDocument | null;
  title: string;
  readOnly: boolean;
  repository: EdgeEverRepository;
  outlineDraft: MindMapOutlineDraft | null;
  outlineError: MindMapOutlineError | null;
  outlinePendingBulk: OutlinePendingBulk;
  graphRef: MutableRefObject<Graph | null>;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  titleRef: MutableRefObject<string>;
  themeRef: MutableRefObject<DiagramTheme>;
  structureRef: MutableRefObject<DiagramStructure>;
  appearanceRef: MutableRefObject<DiagramAppearance>;
  savedSnapshotRef: MutableRefObject<string>;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setOutlineMode: Dispatch<SetStateAction<boolean>>;
  setOutlineDraft: Dispatch<SetStateAction<MindMapOutlineDraft | null>>;
  setOutlineError: Dispatch<SetStateAction<MindMapOutlineError | null>>;
  setOutlinePendingBulk: Dispatch<SetStateAction<OutlinePendingBulk>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeLabel: Dispatch<SetStateAction<string>>;
  setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
  setSelectedEdgeLabel: Dispatch<SetStateAction<string>>;
  setHasSelection: Dispatch<SetStateAction<boolean>>;
  setHistoryState: Dispatch<SetStateAction<{ undo: boolean; redo: boolean }>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setDirtyVersion: Dispatch<SetStateAction<number>>;
  t: (key: string) => string;
};

export const useDiagramOutlineAndExport = ({
  document,
  title,
  readOnly,
  repository,
  outlineDraft,
  outlineError,
  outlinePendingBulk,
  graphRef,
  containerRef,
  titleRef,
  themeRef,
  structureRef,
  appearanceRef,
  savedSnapshotRef,
  setSaveError,
  setOutlineMode,
  setOutlineDraft,
  setOutlineError,
  setOutlinePendingBulk,
  setSelectedNodeId,
  setSelectedNodeLabel,
  setSelectedEdgeId,
  setSelectedEdgeLabel,
  setHasSelection,
  setHistoryState,
  setDirty,
  setDirtyVersion,
  t,
}: UseDiagramOutlineAndExportOptions) => {
  const exportDiagram = async (format: "png" | "svg") => {
    const graph = graphRef.current;
    if (!graph || !document) return;
    const fallbackName = document.kind === "mind-map" ? t("diagram.mindMap") : document.kind === "architecture" ? t("diagram.architecture") : t("diagram.flowchart");
    const fileName = (title.trim() || fallbackName).replace(/[\\/:*?"<>|]/g, "-").slice(0, 80);
    setSaveError(null);
    try {
      const embeddedImageUrls = new Map<string, string>();
      const imageResourceIds = [...new Set(
        graph.getNodes()
          .map((node) => node.getData<NodeData>()?.imageResourceId)
          .filter((id): id is string => Boolean(id)),
      )];
      if (imageResourceIds.length > 0) {
        await Promise.all(imageResourceIds.map(async (resourceId) => {
          try {
            const blob = await repository.readResource(resourceId);
            const dataUrl = await blobToDataUrl(blob);
            embeddedImageUrls.set(resolveDiagramNodeImageHref(resourceId), dataUrl);
          } catch {
            // Keep existing href if a single resource cannot be read offline.
          }
        }));
      }
      const canvas = diagramCanvasColor(document.kind, themeRef.current, appearanceRef.current);
      const beforeSerialize = prepareExportSvg(canvas, embeddedImageUrls);
      const viewBox = graph.getCellsBBox(graph.getCells()) ?? undefined;
      if (format === "png") {
        graph.exportPNG(fileName, { backgroundColor: canvas, padding: 32, ratio: 2, copyStyles: false, beforeSerialize, viewBox });
      } else {
        graph.exportSVG(fileName, { preserveDimensions: true, copyStyles: false, beforeSerialize, viewBox });
      }
    } catch {
      setSaveError(t("diagram.exportError"));
    }
  };

  const openMindMapOutline = () => {
    const graph = graphRef.current;
    if (!graph || document?.kind !== "mind-map") return;
    const draft = formatMindMapOutline(graphToDocument(graph, "mind-map", themeRef.current, structureRef.current));
    if (!draft) return;
    setOutlineDraft(draft);
    setOutlineError(null);
    setOutlinePendingBulk(null);
    setOutlineMode(true);
  };

  const commitMindMapOutline = (result: Extract<ReturnType<typeof projectMindMapOutline>, { ok: true }>) => {
    const graph = graphRef.current;
    if (!graph || document?.kind !== "mind-map" || readOnly) return;
    const currentDocument = graphToDocument(graph, "mind-map", themeRef.current, structureRef.current);
    const oldNodes = new Map(currentDocument.nodes.map((node) => [node.id, node]));
    const oldEdges = new Map(currentDocument.edges.map((edge) => [edge.id, edge]));
    const hasGraphChanges = result.structureChanged
      || result.document.nodes.some((node) => node.label !== oldNodes.get(node.id)?.label)
      || result.document.edges.length !== currentDocument.edges.length
      || result.document.edges.some((edge) => {
        const old = oldEdges.get(edge.id);
        return !old || old.source !== edge.source || old.target !== edge.target;
      });
    if (hasGraphChanges) {
      applyMindMapOutlineDocument(
        graph,
        result.document,
        result.structureChanged,
        themeRef.current,
        appearanceRef.current,
        structureRef.current,
      );
    }
    setOutlineDraft(result.draft);
    setOutlineError(null);
    setOutlinePendingBulk(null);
    setSelectedNodeId(null);
    setSelectedNodeLabel("");
    setSelectedEdgeId(null);
    setSelectedEdgeLabel("");
    setHasSelection(false);
    setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
    setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
      titleRef.current,
      graphToDocument(graph, "mind-map", themeRef.current, structureRef.current),
    ));
    if (hasGraphChanges) setDirtyVersion((current) => current + 1);
  };

  const updateMindMapOutline = (text: string) => {
    const graph = graphRef.current;
    if (!graph || !outlineDraft || document?.kind !== "mind-map" || readOnly) return;
    const draft = updateMindMapOutlineDraft(outlineDraft, text);
    const currentDocument = graphToDocument(graph, "mind-map", themeRef.current, structureRef.current);
    const result = projectMindMapOutline(currentDocument, draft, () => createId("topic"));
    if (!result.ok) {
      setOutlineDraft(draft);
      setOutlineError(result.error);
      setOutlinePendingBulk(null);
      return;
    }
    const nextIds = new Set(result.document.nodes.map((node) => node.id));
    const removedCount = currentDocument.nodes.filter((node) => !nextIds.has(node.id)).length;
    if (removedCount >= 3 && removedCount >= Math.ceil(currentDocument.nodes.length * 0.3)) {
      setOutlineDraft({ ...result.draft, lastValidText: draft.lastValidText, lastValidLineIds: draft.lastValidLineIds });
      setOutlineError(null);
      setOutlinePendingBulk({ ...result, removedCount });
      return;
    }
    commitMindMapOutline(result);
  };

  const restoreMindMapOutline = () => {
    const graph = graphRef.current;
    if (!graph || document?.kind !== "mind-map") return;
    setOutlineDraft(formatMindMapOutline(graphToDocument(graph, "mind-map", themeRef.current, structureRef.current)));
    setOutlineError(null);
    setOutlinePendingBulk(null);
  };

  const closeMindMapOutline = () => {
    if (outlineError || outlinePendingBulk) return;
    setOutlineMode(false);
    setOutlineDraft(null);
    const graph = graphRef.current;
    if (!graph) return;
    requestAnimationFrame(() => {
      if (graphRef.current !== graph) return;
      ensureDiagramPaperContainsNodes(graph);
      fitDiagramContent(graph, graphToDocument(graph, "mind-map", themeRef.current, structureRef.current), containerRef.current);
    });
  };

  return {
    exportDiagram,
    openMindMapOutline,
    commitMindMapOutline,
    updateMindMapOutline,
    restoreMindMapOutline,
    closeMindMapOutline,
  };
};
