import { expect, test } from "bun:test";
import { Base64 } from "js-base64";
import { parseDiagramDocument, serializeDiagramDocument } from "./diagram";
import { compileDiagramIr, computeDiagramLayout } from "./diagram-layout";
import { mindMapConnector } from "./diagram-mindmap-style";
import { mindMapSummaryMembers, normalizeMindMapSummaries } from "./diagram-summaries";
import { diagramDocumentToX6Cells } from "./diagram-view";

const topic = (id, parentId = "root") => ({ id, label: id, parentId });
const root = { id: "root", label: "Root" };
const summary = { id: "s1", parentId: "root", startNodeId: "a", endNodeId: "b", summaryNodeId: "s" };
const ir = {
  kind: "mind-map", structure: "logic",
  nodes: [root, topic("a"), topic("aa", "a"), topic("b"), topic("c"), topic("s"), topic("detail", "s")],
  summaries: [summary],
};
const index = doc => Object.fromEntries(doc.nodes.map(node => [node.id, node]));
const roundTrip = doc => parseDiagramDocument(serializeDiagramDocument(doc));

test("summary metadata round-trips, old diagrams stay unchanged and invalid references leave topics intact", () => {
  const doc = compileDiagramIr(ir);
  expect(roundTrip(doc)).toEqual(doc);
  const old = compileDiagramIr({ ...ir, summaries: undefined });
  expect(roundTrip(old)).toEqual(old);
  expect(old).not.toHaveProperty("summaries");
  const invalid = [null, {}, { ...summary, endNodeId: "missing" }, { ...summary, endNodeId: "detail" },
    { ...summary, startNodeId: "s" }, { ...summary, parentId: "a" }];
  const broken = { ...doc, summaries: invalid };
  expect(roundTrip(broken)).not.toHaveProperty("summaries");
  expect(parseDiagramDocument("<!-- edgeever-diagram-v1:" + Base64.encodeURI(JSON.stringify(broken)) + " -->"))
    .toEqual({ ...doc, summaries: undefined });
  expect(normalizeMindMapSummaries(doc.nodes, [...invalid, summary, summary])).toEqual([summary]);
});

for (const structure of ["logic", "map", "brace", "tree"]) {
  test(structure + " reserves a parallel summary subtree and draws a bracket around the entire selected forest", () => {
    const doc = compileDiagramIr({ ...ir, structure, nodes: [
      ...ir.nodes, ...Array.from({ length: 6 }, (_, i) => topic("detail" + i, "s")),
    ] });
    const n = index(doc);
    expect(n.s.x).toBeGreaterThan(n.aa.x + n.aa.width);
    expect(n.detail.x).toBeGreaterThan(n.s.x + n.s.width);
    expect(n.c.y).toBeGreaterThan(n.detail5.y + n.detail5.height);
    expect(mindMapSummaryMembers(doc.nodes, doc.summaries, summary, structure)).toEqual(["a", "b"]);
    expect(roundTrip(doc).summaries).toEqual([summary]);
    for (const item of doc.nodes) expect(computeDiagramLayout(doc)[item.id]).toEqual({ x: item.x, y: item.y });
    for (const appearance of ["light", "dark"]) {
      const cells = diagramDocumentToX6Cells(doc, appearance);
      const edge = cells.edges.find(e => e.target.cell === "s");
      const bracket = edge.connector.args.summaryBracket;
      expect(bracket.x).toBeGreaterThan(n.aa.x + n.aa.width);
      expect(bracket.x).toBeLessThan(n.s.x);
      expect(bracket.top).toBeLessThanOrEqual(n.a.y);
      expect(bracket.bottom).toBeGreaterThanOrEqual(n.b.y + n.b.height);
      expect(edge.attrs.line.fill).toBe("none");
      const path = mindMapConnector({ x: -987, y: 0 }, n.s, [], edge.connector.args);
      expect(path).toContain("Q ");
      expect(path).not.toContain("-987");
      expect(path).not.toContain("NaN");
      expect(cells.edges.filter(e => e.target.cell === "s")).toHaveLength(1);
    }
  });
}

test("a single-topic left summary mirrors its bracket and rejects cross-side references", () => {
  const base = compileDiagramIr({ kind: "mind-map", nodes: [root, ...["a", "b", "c", "d", "e"].map(id => topic(id))] });
  const n = index(base);
  const left = base.nodes.find(node => node.x < n.root.x);
  const right = base.nodes.find(node => node.x > n.root.x);
  const leftRange = { ...summary, startNodeId: left.id, endNodeId: left.id };
  const doc = compileDiagramIr({
    kind: "mind-map", nodes: [...base.nodes, topic("s"), topic("detail", "s")], summaries: [leftRange],
  }, new Map(base.nodes.map(node => [node.id, node])));
  const m = index(doc);
  expect(m.s.x + m.s.width).toBeLessThan(m[left.id].x);
  expect(m.detail.x + m.detail.width).toBeLessThan(m.s.x);
  const cells = diagramDocumentToX6Cells(doc, "light");
  const bracket = cells.edges.find(e => e.target.cell === "s").connector.args.summaryBracket;
  expect(bracket.direction).toBe(-1);
  expect(bracket.x).toBeLessThan(m[left.id].x);
  expect(normalizeMindMapSummaries(doc.nodes, [{ ...leftRange, endNodeId: right.id }])).toEqual([]);
  expect(roundTrip(doc).summaries).toEqual([leftRange]);
});

test("nested ranges account for the inner summary width and do not allocate direct parent edges twice", () => {
  const inner = { ...summary, id: "inner", parentId: "a", startNodeId: "aa", endNodeId: "aa", summaryNodeId: "as" };
  const doc = compileDiagramIr({ ...ir, nodes: [...ir.nodes, topic("as", "a")], summaries: [inner, summary] });
  const n = index(doc);
  expect(n.s.x).toBeGreaterThan(n.as.x + n.as.width);
  expect(roundTrip(doc).summaries).toEqual([inner, summary]);
  const cells = diagramDocumentToX6Cells({ ...doc, edges: [] }, "light");
  expect(cells.edges.map(edge => edge.target.cell)).toEqual(["as", "s"]);
});

test("a synthetic bracket never replaces another cell and unrelated edges keep their connectors", () => {
  const doc = compileDiagramIr(ir);
  const edges = [{ id: "summary-s1", source: "c", target: "s" }];
  const cells = diagramDocumentToX6Cells({ ...doc, edges }, "light");
  expect(cells.edges.map(e => e.id)).toEqual(["summary-s1", "summary-s1-"]);
  expect(cells.edges[0].connector.args.summaryBracket).toBeUndefined();
  expect(cells.edges[1].connector.args.summaryBracket).toBeDefined();
  expect(edges).toHaveLength(1);
});

test("an inserted endpoint follows the other boundary on an existing left branch", () => {
  const base = compileDiagramIr({ kind: "mind-map", nodes: [root, ...["a", "b", "c", "d", "e"].map(id => topic(id))] });
  const n = index(base);
  const start = base.nodes.find(node => node.x < n.root.x);
  const range = { ...summary, startNodeId: start.id, endNodeId: "new" };
  const doc = compileDiagramIr({
    kind: "mind-map", nodes: [...base.nodes, topic("s"), topic("new")], summaries: [range],
  }, new Map(base.nodes.map(node => [node.id, node])));
  expect(roundTrip(doc).summaries).toEqual([range]);
  expect(index(doc).new.x).toBeLessThan(n.root.x);
});
