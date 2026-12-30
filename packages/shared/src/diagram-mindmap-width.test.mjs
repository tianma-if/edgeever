import { expect, test } from "bun:test";
import { parseDiagramDocument, serializeDiagramDocument } from "./diagram";
import { compileDiagramIr, computeDiagramLayoutResult } from "./diagram-layout";
import { mindMapNodePresentation } from "./diagram-mindmap-style";
import { applyDiagramOperations, parseDiagramMemoIr } from "./diagram-operations";
import { diagramDocumentToX6Cells } from "./diagram-view";

const label = "每个主题需要完整显示长段落。".repeat(12);
const root = { id: "root", label: "Root" };
const topic = { id: "topic", parentId: "root", label };

test("long topics retain their authored width through storage, reflow and portable rendering", () => {
  const children = Array.from({ length: 12 }, (_, i) => ({
    id: String(i), parentId: topic.id, label, customWidth: 360,
  }));
  const original = compileDiagramIr({ kind: "mind-map", nodes: [root, topic, ...children] });
  const saved = parseDiagramDocument(serializeDiagramDocument(original));
  expect(saved.schemaVersion).toBe(1);
  expect(saved.nodes[1].width).toBe(168);
  expect(saved.nodes[1].customWidth).toBeUndefined();
  const { nodes } = diagramDocumentToX6Cells(saved, "light");
  const layout = computeDiagramLayoutResult(saved);
  for (const [index, cell] of nodes.slice(2).entries()) {
    expect(cell.width).toBe(360);
    expect(cell.height).toBeLessThan(nodes[1].height);
    expect(cell.attrs.label.text.replaceAll("\n", "")).toBe(label);
    expect(cell.height).toBeGreaterThanOrEqual(cell.attrs.label.text.split("\n").length * 18);
    expect(layout.nodes[cell.id]).toMatchObject({ width: 360, height: cell.height });
    if (index) expect(cell.y).toBeGreaterThanOrEqual(nodes[index + 1].y + nodes[index + 1].height);
  }
  Object.assign(saved.nodes[2], { width: 520, height: 600 });
  expect(computeDiagramLayoutResult(saved).nodes["0"]).toMatchObject({ width: 360, height: nodes[2].height });
});

test("a narrow request preserves an existing image when MCP reflows the map", async () => {
  const original = compileDiagramIr({ kind: "mind-map", nodes: [root, topic] });
  const image = { imageResourceId: "photo", imageWidth: 600, imageHeight: 300, imageDisplaySize: 240 };
  Object.assign(original.nodes[1], image);
  const result = await applyDiagramOperations({
    operations: [{ op: "update_node", nodeId: topic.id, changes: { customWidth: 88 } }], reflow: "all",
  }, original);
  const saved = parseDiagramDocument(result.contentMarkdown).nodes[1];
  expect(saved).toMatchObject({ ...image, customWidth: 88 });
  expect(saved.width).toBeGreaterThan(240);
  expect(saved.height).toBeGreaterThan(120);
});

test("wide Latin identifiers wrap within a custom topic without losing text", () => {
  const identifier = "W".repeat(168);
  const { text } = mindMapNodePresentation(identifier, "root", "map", { customWidth: 360 });
  expect(text.replaceAll("\n", "")).toBe(identifier);
  expect(text.split("\n").every(line => line.length <= 21)).toBeTrue();
});

test("invalid widths are ignored in stored topics and rejected in MCP input", () => {
  const legacy = compileDiagramIr({ kind: "mind-map", nodes: [root, topic] });
  for (const customWidth of [87, 641, 99.5, "200", null]) {
    legacy.nodes[1].customWidth = customWidth;
    const saved = parseDiagramDocument(serializeDiagramDocument(legacy));
    expect(saved.nodes[1].customWidth).toBeUndefined();
    expect(diagramDocumentToX6Cells(saved, "dark").nodes[1].width).toBe(168);
    expect(() => parseDiagramMemoIr({ kind: "mind-map", nodes: [{ ...root, customWidth }] })).toThrow("customWidth");
  }
  expect(() => parseDiagramMemoIr({ kind: "flowchart", nodes: [{ ...root, customWidth: 160 }] })).toThrow("customWidth");
  expect(mindMapNodePresentation(label, "root", "map", { customWidth: 640 }).text.split("\n")[0].length).toBe(40);
});
