import assert from "node:assert/strict";
import { Model, Node } from "@antv/x6";
import { diagramDocumentToX6Cells, parseDiagramDocument, serializeDiagramDocument } from "@edgeever/shared";
import { nodeMetadata, graphToDocument, refreshNodeLabel } from "./diagram-graph-cells";
import { applyMindMapHierarchy, relayoutMindMapNodes } from "./diagram-graph-operations";

function checkTopicLayout() {
  const model = new Model();
  const graph = {
    getNodes: () => model.getNodes(),
    getEdges: () => model.getEdges(),
    getCellById: id => model.getCell(id),
  };
  const label = "长段落".repeat(60);
  const topics = [
    { id: "r", label: "Root" },
    { id: "child", parentId: "r", label: "Child" },
    { id: "topic", parentId: "child", label, customWidth: 360 },
  ];
  for (const topic of topics) {
    const metadata = nodeMetadata({ ...topic, shape: "topic", x: 0, y: 0 }, "plain", "mind-map", "light", "map");
    model.addNode(new Node(metadata));
  }
  relayoutMindMapNodes(graph, "plain", "map", true);
  applyMindMapHierarchy(graph, "plain", "light", "map");
  const reopen = () => parseDiagramDocument(serializeDiagramDocument(graphToDocument(graph, "mind-map", "plain", "map")));
  const saved = reopen();
  assert.partialDeepStrictEqual(saved.nodes[2], { label, width: 360, customWidth: 360 });
  const cell = model.getCell("topic");
  const portable = diagramDocumentToX6Cells(saved, "light").nodes[2];
  assert.deepEqual(cell.attr("label/text"), portable.attrs.label.text);
  assert.deepEqual(cell.getSize(), { width: portable.width, height: portable.height });

  cell.replaceData({ label, parentId: "child", shape: "topic" });
  refreshNodeLabel(cell, label, "map");
  assert.equal(reopen().nodes[2].customWidth, undefined);
  assert.deepEqual(cell.getSize().width, 168);
}

checkTopicLayout();
