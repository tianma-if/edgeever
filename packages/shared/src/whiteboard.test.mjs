import { describe, expect, test } from "bun:test";
import {
  createWhiteboardDocument,
  getWhiteboardSummary,
  hasWhiteboardDocumentMarker,
  normalizeWhiteboardTexts,
  parseWhiteboardDocument,
  serializeWhiteboardDocument,
  stripWhiteboardDocumentMarker,
  whiteboardFallbackMarkdown,
} from "./whiteboard";

describe("whiteboard document codec", () => {
  test("round-trips whiteboard metadata and generates static preview fallback markdown", () => {
    const doc = {
      ...createWhiteboardDocument(),
      sceneResourceId: "res_scene_1",
      previewResourceId: "res_preview_1",
      elementCount: 7,
      texts: ["Architecture", "Client -> API", "Architecture"],
    };
    const markdown = serializeWhiteboardDocument(doc);
    expect(hasWhiteboardDocumentMarker(markdown)).toBe(true);
    expect(getWhiteboardSummary(markdown)).toEqual({ whiteboard: true });
    expect(markdown).toContain("![Whiteboard](/api/v1/resources/res_preview_1/blob)");
    expect(markdown).toContain("Architecture");
    expect(stripWhiteboardDocumentMarker(markdown)).not.toContain("edgeever-whiteboard-v1");

    const parsed = parseWhiteboardDocument(markdown);
    expect(parsed).toEqual({
      schemaVersion: 1,
      engine: "excalidraw",
      sceneResourceId: "res_scene_1",
      previewResourceId: "res_preview_1",
      elementCount: 7,
      texts: ["Architecture", "Client -> API"],
    });
  });

  test("handles empty whiteboard without preview image", () => {
    const doc = createWhiteboardDocument();
    expect(whiteboardFallbackMarkdown(doc)).toBe("");
    const markdown = serializeWhiteboardDocument(doc);
    expect(parseWhiteboardDocument(markdown)).toEqual(doc);
  });

  test("rejects malformed markers and deduplicates texts with bounds", () => {
    expect(parseWhiteboardDocument("regular note")).toBeNull();
    expect(parseWhiteboardDocument("<!-- edgeever-whiteboard-v1:not-valid-base64 -->")).toBeNull();
    expect(getWhiteboardSummary("regular note")).toEqual({ whiteboard: false });
    expect(normalizeWhiteboardTexts(["  a  ", "", "a", "b"])).toEqual(["a", "b"]);
  });
});
