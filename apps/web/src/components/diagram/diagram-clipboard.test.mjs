import { expect, test } from "bun:test";
import { parseHTML } from "linkedom";
import { bindDiagramClipboard, copyDiagramSelection, pasteDiagramSelection } from "./diagram-clipboard";

const node = (id, parentId) => ({ id, label: id, x: 10, y: 20, width: 120, height: 48, ...(parentId ? { parentId } : {}) });

test("flowchart paste remaps internal edges and groups with a fresh offset per paste", () => {
  const graph = {
    kind: "flowchart",
    nodes: [{ ...node("a"), groupId: "g", color: "#f00" }, { ...node("b"), groupId: "g" }, node("c")],
    edges: [{ id: "e1", source: "a", target: "b", label: "yes" }, { id: "e2", source: "b", target: "c" }],
  };
  expect(copyDiagramSelection(graph, [])).toBeNull();
  const copy = copyDiagramSelection(graph, ["a", "b"]);
  const first = pasteDiagramSelection(copy, graph, 24);
  const second = pasteDiagramSelection(copy, graph, 48);
  const [a, b] = first.nodes;
  expect(a).toMatchObject({ x: 34, y: 44, color: "#f00", width: 120, height: 48 });
  expect(second.nodes[0].x).toBe(58);
  expect(second.nodes[0].id).not.toBe(a.id);
  expect(a.groupId).toBe(b.groupId);
  expect(a.groupId).not.toBe("g");
  expect(first.edges).toHaveLength(1);
  expect(first.edges[0]).toMatchObject({ source: a.id, target: b.id, label: "yes" });
  expect(first.edges[0].id).not.toBe("e1");
});

test("architecture boundaries own their cloned resources even with child-first order", () => {
  const graph = { kind: "architecture", nodes: [
    { ...node("service", "zone"), resourceIcon: "aws-s3" }, { ...node("zone"), shape: "boundary" },
  ], edges: [] };
  const copy = copyDiagramSelection(graph, ["zone"]);
  const [child, parent] = pasteDiagramSelection(copy, graph, 24).nodes;
  expect(child.parentId).toBe(parent.id);
  expect(child.resourceIcon).toBe("aws-s3");
  expect(parent.id).not.toBe("zone");
  const service = copyDiagramSelection(graph, ["service"]);
  expect(pasteDiagramSelection(service, graph, 24).nodes[0].parentId).toBe("zone");
  expect(pasteDiagramSelection(service, { ...graph, nodes: [] }, 24).nodes[0].parentId).toBeUndefined();
});

test("mind maps preserve whole branches and images without creating disconnected roots", () => {
  const graph = { kind: "mind-map", nodes: [
    node("root"), node("one", "root"), { ...node("leaf", "one"), imageResourceId: "res" }, node("two", "root"),
  ], edges: [
    { source: "root", target: "one" }, { source: "one", target: "leaf" }, { source: "root", target: "two" },
  ] };
  const copy = copyDiagramSelection(graph, ["one", "leaf"]);
  const result = pasteDiagramSelection(copy, graph, 24, "two");
  expect(result.nodes).toHaveLength(2);
  expect(result.nodes[0].parentId).toBe("two");
  expect(result.nodes[1]).toMatchObject({ parentId: result.nodes[0].id, imageResourceId: "res" });
  expect(result.edges.map(edge => [edge.source, edge.target])).toEqual([
    [result.nodes[0].id, result.nodes[1].id], ["two", result.nodes[0].id],
  ]);
  const full = pasteDiagramSelection(copyDiagramSelection(graph, ["root"]), graph, 24);
  expect(full.nodes.every(item => item.parentId)).toBe(true);
  expect(full.nodes[0].parentId).toBe("root");
});

test("native clipboard events respect text editing, read-only state, foreign data and teardown", () => {
  const { window, document } = parseHTML("<html><body><div><input></div></body></html>");
  // ProseMirror can patch linkedom's shared prototype during the bulk suite.
  const selection = { isCollapsed: true };
  Object.defineProperty(document, "getSelection", { value: () => selection });
  const canvas = document.querySelector("div");
  let editable = true;
  const pasted = [];
  const unbind = bindDiagramClipboard(canvas, () => editable,
    () => copyDiagramSelection({ kind: "flowchart", nodes: [node("step")], edges: [] }, ["step"]),
    (snapshot, offset) => pasted.push([snapshot.nodes[0].label, offset]));
  const data = new Map();
  function dispatch(type, target = canvas) {
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    event.clipboardData = { setData: (key, value) => data.set(key, value), getData: key => data.get(key) };
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }
  expect(dispatch("copy", canvas.querySelector("input"))).toBe(false);
  selection.isCollapsed = false;
  expect(dispatch("copy")).toBe(false);
  expect(data.size).toBe(0);
  selection.isCollapsed = true;
  expect(dispatch("copy")).toBe(true);
  expect(data.get("text/plain")).toBe("step");
  editable = false;
  expect(dispatch("paste")).toBe(false);
  editable = true;
  expect(dispatch("paste")).toBe(true);
  expect(dispatch("paste")).toBe(true);
  data.clear();
  expect(dispatch("paste")).toBe(false);
  expect(pasted).toEqual([["step", 24], ["step", 48]]);
  unbind();
  expect(dispatch("copy")).toBe(false);
});
