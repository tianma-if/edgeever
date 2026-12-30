import { DIAGRAM_DEFAULT_THEME, type DiagramDocument } from "@edgeever/shared";

// Ordinary node dimensions are computed by the renderer, including font metrics.
// Topics store authored width separately from computed dimensions. Display changes must not create edits.
// Mind maps and flowcharts materialize the plain default. Architecture keeps the
// previous materialized theme so opening one does not write a color scheme.
export const diagramEditorSnapshot = (title: string, document: DiagramDocument) => JSON.stringify({
  title,
  document: {
    schemaVersion: document.schemaVersion,
    kind: document.kind,
    theme: document.theme ?? (document.kind === "architecture" ? "brand" : DIAGRAM_DEFAULT_THEME),
    structure: document.kind === "mind-map" ? document.structure ?? "map" : undefined,
    nodes: document.nodes.map((node) => ({
      id: node.id, label: node.label, x: node.x, y: node.y, shape: node.shape,
      parentId: node.parentId, resourceIcon: node.resourceIcon,
      imageResourceId: node.imageResourceId, imageWidth: node.imageWidth, imageHeight: node.imageHeight,
      imageDisplaySize: node.imageDisplaySize,
      customWidth: node.customWidth,
      ...(node.shape === "boundary" ? { width: node.width, height: node.height } : {}),
    })),
    edges: document.edges.map((edge) => ({
      id: edge.id, source: edge.source, target: edge.target,
      label: edge.label, kind: edge.kind, bidirectional: edge.bidirectional,
    })),
  },
});
