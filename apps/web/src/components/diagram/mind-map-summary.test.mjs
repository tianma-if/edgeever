import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { reconcileSummaries, summarySelection } from "./mind-map-summary";
import { diagramEditorSnapshot } from "../../lib/diagram-editor-snapshot";

const node = (id, x, y, parentId = "root") => ({ id, x, y, label: id, shape: "topic", width: 110, height: 40, parentId });
const document = {
  kind: "mind-map", structure: "map", edges: [],
  nodes: [
    node("root", 0, 0, null), node("other-side", -160, 0),
    node("a", 160, 0), node("b", 160, 80), node("c", 160, 160), node("d", 160, 240),
    node("child", 320, 0, "a"), node("summary", 480, 80), node("note", 640, 80, "summary"),
  ],
};
const summary = { id: "s", parentId: "root", startNodeId: "a", endNodeId: "c", summaryNodeId: "summary" };
const withSummary = { ...document, summaries: [summary] };

test("selection must be contiguous siblings on one side, regardless of click order", () => {
  expect(summarySelection(document, ["b"])?.range).toEqual({ parentId: "root", startNodeId: "b", endNodeId: "b" });
  expect(summarySelection(document, ["b", "a"])?.range).toEqual({ parentId: "root", startNodeId: "a", endNodeId: "b" });
  for (const ids of [["a", "c"], ["child", "a"], ["other-side", "a"], ["root"], []]) {
    expect(summarySelection(document, ids)).toBeNull();
  }
  for (const structure of ["org", "timeline", "fishbone"]) {
    expect(summarySelection({ ...document, structure }, ["b"])).toBeNull();
  }
});

test("prevents overlapping ranges and lets a summary's children have their own summaries", () => {
  expect(summarySelection(withSummary, ["summary"])?.available).toEqual(["a", "b", "c", "d"]);
  expect(summarySelection(withSummary, ["d"])?.available).toEqual(["d"]);
  expect(summarySelection(withSummary, ["b"])).toBeNull();
  expect(summarySelection(withSummary, ["note"])?.range.parentId).toBe("summary");
});

test("removal, reparenting, cross-side moves and reordered endpoints shrink the original range", () => {
  const without = (...ids) => reconcileSummaries(withSummary, {
    ...document, nodes: document.nodes.filter(node => !ids.includes(node.id)),
  });
  expect(without("a", "c")).toEqual([{ ...summary, startNodeId: "b", endNodeId: "b" }]);
  expect(without("a", "b", "c")).toEqual([]);
  expect(without("summary")).toEqual([]);
  const move = (id, patch) => reconcileSummaries(withSummary, {
    ...document, nodes: document.nodes.map(node => node.id === id ? { ...node, ...patch } : node),
  });
  expect(move("a", { parentId: "other-side" })).toEqual([{ ...summary, startNodeId: "b" }]);
  expect(move("a", { x: -160 })).toEqual([{ ...summary, startNodeId: "b" }]);
  expect(move("a", { y: 120 })).toEqual([{ ...summary, startNodeId: "b" }]);
  expect(move("c", { y: 300 })).toEqual([{ ...summary, endNodeId: "b" }]);
  expect(move("b", { y: 300 })).toEqual([summary]);
});

test("a relation-only change is dirty", () => {
  expect(diagramEditorSnapshot("", document)).not.toBe(diagramEditorSnapshot("", withSummary));
});

test("real X6 topics and bracket edges survive edits, outline application, saves and deletions", () => {
  const fixture = fileURLToPath(new URL("./mind-map-summary.fixture.mjs", import.meta.url));
  execFileSync(process.execPath, [fixture], { timeout: 10_000 });
}, 15_000);
