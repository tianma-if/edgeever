import assert from "node:assert/strict";
import { Model, Node, Edge, History } from "@antv/x6";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { useDiagramGraphActions } from "./useDiagramGraphActions";
import { parseDiagramDocument, serializeDiagramDocument } from "@edgeever/shared";
import { nodeMetadata, edgeMetadata, graphToDocument } from "./diagram-graph-cells";
import {
  applyMindMapHierarchy, applyMindMapOutlineDocument, relayoutMindMapNodes, removeGraphSelection, updateGraphSummary,
} from "./diagram-graph-operations";

const view = { theme: "plain", appearance: "light", structure: "logic" };
const model = new Model();
let selected = [];
const history = new History({ enabled: true });
const noop = () => {};
const graph = {
  model,
  trigger: noop,
  select: node => { selected = [node.id]; },
  getPlugin: () => undefined,
  transform: { fitToContent: noop },
  centerCell: noop,
  canUndo: () => history.canUndo(),
  canRedo: () => history.canRedo(),
  getNodes: () => model.getNodes(),
  getEdges: () => model.getEdges(),
  getCellById: id => model.getCell(id),
  getSelectedCells: () => selected.map(id => model.getCell(id)),
  cleanSelection: () => { selected = []; },
  startBatch: name => model.startBatch(name),
  stopBatch: name => model.stopBatch(name),
  removeConnectedEdges: node => model.removeConnectedEdges(node),
  removeCells: cells => model.removeCells(cells),
  addNode: data => model.addNode(new Node(data)),
  addEdge: data => model.addEdge(new Edge(data)),
};
const summary = { id: "s", parentId: "r", startNodeId: "a", endNodeId: "c", summaryNodeId: "total" };
const nodes = ["r", "a", "b", "c", "total", "detail"].map((id, index) => ({
  id, x: index && 150, y: index * 100, shape: "topic", label: id, width: 116, height: 42,
  ...(index ? { parentId: id === "detail" ? "total" : "r" } : {}),
}));
const edges = nodes.slice(1).map(node => ({ id: "edge-" + node.id, source: node.parentId, target: node.id }));
for (const node of nodes) {
  graph.addNode(nodeMetadata({ ...node, summary: node.id === "total" ? summary : undefined },
    view.theme, "mind-map", view.appearance, view.structure));
}
for (const edge of edges) graph.addEdge(edgeMetadata(edge, "mind-map", view.theme, view.appearance, view.structure));
const saved = () => parseDiagramDocument(serializeDiagramDocument(graphToDocument(graph, "mind-map", view.theme, view.structure)));
const bracket = () => model.getCell("edge-total").getConnector().args.summaryBracket;
const reflow = () => {
  relayoutMindMapNodes(graph, view.theme, view.structure, true);
  applyMindMapHierarchy(graph, view.theme, view.appearance, view.structure);
};
const outline = doc => applyMindMapOutlineDocument(graph, doc, false, view.theme, view.appearance, view.structure);
reflow();
assert.deepEqual(saved().summaries, [summary]);
assert.equal(model.getCell("edge-total").attr("line/fill"), "none");
assert.equal(model.getCell("edge-total").attr("line/strokeWidth"), 1.5);
assert.ok(model.getCell("detail").getPosition().x > model.getCell("total").getPosition().x);
history.init(graph);
const first = bracket();
assert.ok(first.bottom > first.top);
updateGraphSummary(graph, view, "total", { ...summary, endNodeId: "b" });
assert.ok(bracket().bottom - bracket().top < first.bottom - first.top);
assert.equal(saved().summaries[0].endNodeId, "b");
history.undo();
assert.equal(saved().summaries[0].endNodeId, "c");
assert.deepEqual(bracket(), first);
history.redo();
assert.equal(saved().summaries[0].endNodeId, "b");
const doc = saved();
outline({ ...doc, nodes: doc.nodes.map(node => node.id === "total" ? { ...node, label: "Edited" } : node) });
assert.equal(model.getCell("total").getData().label, "Edited");
assert.equal(saved().summaries[0].endNodeId, "b");
selected = ["a"];
assert.ok(removeGraphSelection(graph, view));
assert.deepEqual(saved().summaries, [{ ...summary, startNodeId: "b", endNodeId: "b" }]);
history.undo();
assert.equal(saved().summaries[0].startNodeId, "a");
assert.ok(model.getCell("a"));
history.redo();
assert.equal(saved().summaries[0].startNodeId, "b");
const beforeDetach = saved();
selected = ["edge-total"];
removeGraphSelection(graph, view);
assert.equal(bracket(), undefined);
assert.equal(saved().summaries, undefined);
assert.equal(model.getCell("detail").getData().parentId, "total");
outline(beforeDetach);
assert.ok(bracket());
selected = ["b"];
removeGraphSelection(graph, view);
assert.equal(bracket(), undefined);
assert.equal(saved().summaries, undefined);
assert.equal(model.getCell("total").getData().label, "Edited");
assert.ok(model.getCell("detail"));

// Exercise the same React action and insertion ref used by the toolbar and Tab.
let actions;
let editing;
const insertNodeRef = {};
globalThis.requestAnimationFrame = callback => callback();
function Probe() {
  actions = useDiagramGraphActions({
    graphRef: { current: graph }, document: saved(), insertNodeRef,
    themeRef: { current: view.theme }, structureRef: { current: view.structure },
    appearanceRef: { current: view.appearance }, beginNodeEdit: node => { editing = node.id; },
    setSelectedNodeId: noop, setSelectedNodeIds: noop, setSelectedNodeLabel: noop,
    setSelectedEdgeId: noop, setSelectedEdgeLabel: noop, setHasSelection: noop,
    setDirty: noop, setHistoryState: noop, setNodeParentRevision: noop, t: key => key,
  });
  return null;
}
renderToString(createElement(Probe));
actions.addSummary({ parentId: "r", startNodeId: "c", endNodeId: "c" });
const created = saved().summaries[0];
assert.equal(created.summaryNodeId, editing);
assert.deepEqual(selected, [editing]);
insertNodeRef.current("child", created.summaryNodeId);
assert.equal(model.getCell(editing).getData().parentId, created.summaryNodeId);
actions.changeSummary(created.summaryNodeId);
assert.equal(saved().summaries, undefined);
assert.equal(model.getCell(editing).getData().parentId, created.summaryNodeId);
history.undo();
assert.deepEqual(saved().summaries, [created]);
selected = [created.summaryNodeId];
removeGraphSelection(graph, view);
assert.equal(saved().summaries, undefined);
assert.ok(!model.getCell(editing));

// Parent-only files need a transient edge. A non-tree link to the summary is unrelated.
const imported = { ...beforeDetach, edges: [
  ...beforeDetach.edges.filter(edge => edge.target !== "total"),
  { id: "summary-s", source: "c", target: "total" },
] };
outline(imported);
outline(imported);
assert.equal(model.getCell("summary-s").getConnector().args.summaryBracket, undefined);
assert.ok(model.getCell("summary-s-").getConnector().args.summaryBracket);
assert.ok(!saved().edges.some(edge => edge.id === "summary-s-"));
for (const structure of ["map", "logic", "tree", "brace"]) {
  view.structure = structure;
  reflow();
  assert.ok(model.getCell("summary-s-").getConnector().args.summaryBracket);
  assert.deepEqual(saved().summaries, imported.summaries);
}
selected = ["summary-s"];
removeGraphSelection(graph, view);
assert.deepEqual(saved().summaries, imported.summaries);
updateGraphSummary(graph, view, "total");
assert.ok(saved().edges.some(edge => edge.source === "r" && edge.target === "total"));
outline({ ...imported, summaries: [{ ...summary, startNodeId: "b", endNodeId: "c" }] });
insertNodeRef.current("sibling", "b");
const inserted = saved().nodes.find(node => node.id === editing);
assert.ok(model.getCell("b").getPosition().y < inserted.y);
assert.ok(inserted.y < model.getCell("c").getPosition().y);
