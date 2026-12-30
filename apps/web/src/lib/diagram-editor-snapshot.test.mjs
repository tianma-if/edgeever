import { expect, test } from "bun:test";
import { diagramEditorSnapshot } from "./diagram-editor-snapshot";

const document = {
  schemaVersion: 2, kind: "architecture",
  nodes: [
    { id: "group", label: "Group", shape: "boundary", x: 0, y: 0, width: 600, height: 300 },
    { id: "node", label: "Long node label", shape: "service", parentId: "group", x: 40, y: 50, width: 220, height: 64 },
  ],
  edges: [],
};
const snapshot = (value) => diagramEditorSnapshot("Title", value);

test("font wrapping and compact rendering do not create a content edit", () => {
  const rendered = structuredClone(document);
  rendered.theme = "brand";
  rendered.nodes[1].width = 156;
  rendered.nodes[1].height = 88;
  expect(snapshot(rendered)).toBe(snapshot(document));
});

test("an unthemed mind map matches the plain default without matching forest green", () => {
  const mindMap = {
    schemaVersion: 1,
    kind: "mind-map",
    nodes: [{ id: "root", label: "Root", shape: "topic", x: 0, y: 0, width: 120, height: 46 }],
    edges: [],
  };
  const plain = structuredClone(mindMap);
  plain.theme = "plain";
  const forest = structuredClone(mindMap);
  forest.theme = "brand";
  expect(snapshot(plain)).toBe(snapshot(mindMap));
  expect(snapshot(forest)).not.toBe(snapshot(mindMap));
});

test("authored geometry, text, connections and theme remain editable", () => {
  for (const change of [
    (d) => { d.nodes[0].width += 10; },
    (d) => { d.nodes[1].x += 10; },
    (d) => { d.nodes[1].label = "Edited"; },
    (d) => { d.edges.push({ id: "edge", source: "group", target: "node" }); },
    (d) => { d.theme = "neutral"; },
  ]) {
    const edited = structuredClone(document);
    change(edited);
    expect(snapshot(edited)).not.toBe(snapshot(document));
  }
});

test("authored mind-map image size persists even when the rest of the diagram is unchanged", () => {
  const original = {
    schemaVersion: 1,
    kind: "mind-map",
    nodes: [{
      id: "root", label: "Root", shape: "topic", x: 0, y: 0, width: 300, height: 220,
      imageResourceId: "example", imageWidth: 480, imageHeight: 320,
    }],
    edges: [],
  };
  const rendered = structuredClone(original);
  rendered.nodes[0].width = 280;
  rendered.nodes[0].height = 200;
  expect(snapshot(rendered)).toBe(snapshot(original));
  rendered.nodes[0].imageDisplaySize = 250;
  expect(snapshot(rendered)).not.toBe(snapshot(original));
});

test("pinning the current width is an edit even when the computed size stays the same", () => {
  const map = { kind: "mind-map", schemaVersion: 1, nodes: [{ ...document.nodes[1], shape: "topic" }], edges: [] };
  const automatic = snapshot(map);
  map.nodes[0].customWidth = map.nodes[0].width;
  expect(snapshot(map)).not.toBe(automatic);
  delete map.nodes[0].customWidth;
  expect(snapshot(map)).toBe(automatic);
});
