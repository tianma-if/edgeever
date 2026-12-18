import { describe, expect, test } from "bun:test";
import { diagramDocumentToX6Cells } from "./diagram-view";
import { createDefaultDiagramDocument, parseDiagramDocument, serializeDiagramDocument } from "./diagram";
import {
  initialMindMapImageDisplaySize,
  mindMapNodeImageBox,
  mindMapNodePresentation,
  resizedMindMapImageDisplaySize,
} from "./diagram-mindmap-style";

const sample = { imageResourceId: "example-resource", imageWidth: 1800, imageHeight: 1200 };

describe("mind map node image display sizing", () => {
  test("leaves legacy geometry unchanged", () => {
    expect(mindMapNodeImageBox(sample)).toEqual({ width: 148, height: 99 });
    expect(mindMapNodeImageBox({ imageResourceId: "legacy" })).toEqual({ width: 120, height: 80 });
  });

  test("fits new images without enlarging small inputs or cropping long inputs", () => {
    expect(initialMindMapImageDisplaySize(sample)).toBe(208);
    expect(initialMindMapImageDisplaySize({ imageWidth: 80, imageHeight: 40 })).toBe(80);
    expect(initialMindMapImageDisplaySize({ imageWidth: 20, imageHeight: 2000 })).toBe(144);
    expect(initialMindMapImageDisplaySize({ imageWidth: 8000, imageHeight: 2 })).toBe(208);
    expect(initialMindMapImageDisplaySize({ imageWidth: 80 })).toBeUndefined();
    const portrait = { ...sample, imageWidth: 20, imageHeight: 2000, imageDisplaySize: 144 };
    expect(mindMapNodeImageBox(portrait)).toEqual({ width: 1.44, height: 144 });
    expect(mindMapNodePresentation("Image", "root", "map", portrait).height).toBeGreaterThan(144);
  });

  test("projects the resize gesture onto the diagonal and caps the longest edge", () => {
    const natural = { width: 1800, height: 1200 };
    expect(resizedMindMapImageDisplaySize(natural, 208, 90, 60)).toBe(298);
    expect(resizedMindMapImageDisplaySize(natural, 208, 900, 600)).toBe(480);
    expect(resizedMindMapImageDisplaySize(natural, 208, -900, -600)).toBe(32);
    expect(resizedMindMapImageDisplaySize(natural, 12, 0, 0)).toBe(12);
    const resized = mindMapNodeImageBox({ ...sample, imageDisplaySize: 298 });
    expect(resized.width / resized.height).toBeCloseTo(1.5, 5);
  });

  test("round-trips an authored display size without altering natural attachment dimensions", () => {
    const diagram = createDefaultDiagramDocument("mind-map");
    Object.assign(diagram.nodes[0], sample, { imageDisplaySize: 300 });
    const parsed = parseDiagramDocument(serializeDiagramDocument(diagram));
    expect(parsed?.nodes[0]).toMatchObject({ ...sample, imageDisplaySize: 300 });
    expect(mindMapNodeImageBox(parsed?.nodes[0])).toEqual({ width: 300, height: 200 });
    const { nodes } = diagramDocumentToX6Cells(parsed, "light", { resolveResourceUrl: () => "/synthetic.png" });
    expect(nodes[0]?.attrs?.nodeImage).toMatchObject({ width: 300, height: 200, href: "/synthetic.png" });
  });

  test("ignores malformed or out-of-bounds authored sizes and sizes with no natural dimensions", () => {
    for (const display of [0, 480.5, 481, -1, "44"]) {
      const diagram = createDefaultDiagramDocument("mind-map");
      Object.assign(diagram.nodes[0], sample, { imageDisplaySize: display });
      const parsed = parseDiagramDocument(serializeDiagramDocument(diagram));
      expect(parsed?.nodes[0]?.imageDisplaySize).toBeUndefined();
    }
    const diagram = createDefaultDiagramDocument("mind-map");
    Object.assign(diagram.nodes[0], { imageResourceId: "test", imageWidth: 120, imageDisplaySize: 200 });
    expect(parseDiagramDocument(serializeDiagramDocument(diagram))?.nodes[0]?.imageDisplaySize).toBeUndefined();
  });
});
