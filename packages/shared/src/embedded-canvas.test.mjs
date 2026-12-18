import { describe, expect, test } from "bun:test";
import {
  docToMarkdown,
  docToText,
  EMBEDDED_CANVAS_KINDS,
  EMBEDDED_CANVAS_NODE_TYPE,
  EMBEDDED_CANVAS_PREVIEW_FILENAME,
  EMBEDDED_CANVAS_SCENE_FILENAME,
  embeddedCanvasFallbackMarkdown,
  isEmbeddedCanvasInternalResourceFilename,
  listEmbeddedCanvasResourceIds,
  normalizeEmbeddedCanvasAttributes,
  prepareNativeEditorContent,
  resolveMemoContentDoc,
  restoreNativeEditorContent,
  rewriteMemoResourcesForShare,
  UNSUPPORTED_BLOCK_NODE_TYPE,
} from "./index.ts";

describe("embedded canvas unified schema and helpers", () => {
  test("normalizes attributes across all supported canvas kinds", () => {
    for (const kind of EMBEDDED_CANVAS_KINDS) {
      const attrs = normalizeEmbeddedCanvasAttributes({
        kind,
        resourceId: " res_scene_1 ",
        previewResourceId: "res_preview_1",
        title: "  Architecture sketch  ",
        width: 800,
        height: 420,
        aspectRatio: 1.777777,
        texts: ["Node A", "  Node A ", "Node B"],
      });
      expect(attrs).toEqual({
        kind,
        resourceId: "res_scene_1",
        previewResourceId: "res_preview_1",
        previewUrl: "",
        title: "Architecture sketch",
        width: 800,
        height: 420,
        aspectRatio: 1.778,
        texts: ["Node A", "Node B"],
      });
    }

    expect(normalizeEmbeddedCanvasAttributes({ kind: "unknown-kind" })).toBeNull();
    expect(normalizeEmbeddedCanvasAttributes({ resourceId: "../bad" })?.resourceId).toBe("");
    expect(normalizeEmbeddedCanvasAttributes({ previewUrl: "javascript:alert(1)" })?.previewUrl).toBe("");
  });

  test("identifies internal snapshot filenames and collects referenced resource IDs", () => {
    expect(isEmbeddedCanvasInternalResourceFilename(EMBEDDED_CANVAS_SCENE_FILENAME)).toBe(true);
    expect(isEmbeddedCanvasInternalResourceFilename(EMBEDDED_CANVAS_PREVIEW_FILENAME)).toBe(true);
    expect(isEmbeddedCanvasInternalResourceFilename("diagram.png")).toBe(false);

    const doc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
        {
          type: EMBEDDED_CANVAS_NODE_TYPE,
          attrs: {
            kind: "whiteboard",
            resourceId: "res_wb_scene_1",
            previewResourceId: "res_wb_preview_1",
            title: "Flow Sketch",
            texts: ["Start", "Finish"],
          },
        },
        {
          type: "details",
          content: [
            { type: "detailsSummary", content: [{ type: "text", text: "More" }] },
            {
              type: "detailsContent",
              content: [
                {
                  type: EMBEDDED_CANVAS_NODE_TYPE,
                  attrs: {
                    kind: "mind-map",
                    resourceId: "res_mm_1",
                    previewResourceId: "res_wb_preview_1",
                  },
                },
              ],
            },
          ],
        },
      ],
    };

    expect(listEmbeddedCanvasResourceIds(doc)).toEqual([
      "res_wb_scene_1",
      "res_wb_preview_1",
      "res_mm_1",
    ]);
    expect(docToText(doc)).toContain("Flow Sketch");
    expect(docToText(doc)).toContain("Start");
    expect(docToText(doc)).toContain("Finish");
  });

  test("falls back cleanly in Markdown and preserves contentJson in resolveMemoContentDoc", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Notes" }] },
        {
          type: EMBEDDED_CANVAS_NODE_TYPE,
          attrs: {
            kind: "whiteboard",
            resourceId: "res_scene_1",
            previewResourceId: "res_preview_1",
            title: "System Sketch",
            texts: ["API", "DB"],
          },
        },
      ],
    };

    const markdown = docToMarkdown(doc);
    expect(markdown).toContain("![System Sketch](/api/v1/resources/res_preview_1/blob)");
    expect(resolveMemoContentDoc(doc, markdown)).toEqual(doc);

    expect(
      embeddedCanvasFallbackMarkdown(
        normalizeEmbeddedCanvasAttributes({
          kind: "flowchart",
          resourceId: "res_flow_1",
        }),
      ),
    ).toBe("[Flowchart](/api/v1/resources/res_flow_1/blob)");
  });

  test("preserves embedded canvas losslessly on mobile and rewrites previewUrl for public share", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: EMBEDDED_CANVAS_NODE_TYPE,
          attrs: {
            kind: "whiteboard",
            resourceId: "res_scene_share",
            previewResourceId: "res_preview_share",
            title: "Shared Canvas",
            texts: ["Hello"],
          },
        },
      ],
    };

    const mobilePrepared = prepareNativeEditorContent(doc, "zh-CN");
    expect(mobilePrepared.content[0]?.type).toBe(UNSUPPORTED_BLOCK_NODE_TYPE);
    expect(restoreNativeEditorContent(mobilePrepared)).toEqual(doc);
    expect(docToMarkdown(mobilePrepared)).toContain("![Shared Canvas](/api/v1/resources/res_preview_share/blob)");

    const shared = rewriteMemoResourcesForShare(doc, "share_tok");
    expect(shared.content[0]?.attrs?.previewUrl).toBe(
      "/api/public/shares/share_tok/resources/res_preview_share/blob",
    );
  });
});
