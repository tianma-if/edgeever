import { describe, expect, test } from "bun:test";
import {
  createDefaultDiagramDocument,
  createDefaultInfographicDocument,
  createDefaultTableDocument,
  createWhiteboardDocument,
  serializeDiagramDocument,
  serializeInfographicDocument,
  serializePosterDocument,
  serializeTableDocument,
  serializeWhiteboardDocument,
  type MemoDetail,
} from "@edgeever/shared/mobile-native";
import { deriveMemoTypeSummary, resolveMobileMemoTypePresentation } from "./mobile-memo-type";

const makeMemoDetail = (overrides: Partial<MemoDetail> = {}): MemoDetail => ({
  id: "memo_1",
  notebookId: "nb_1",
  title: "Test memo",
  excerpt: "Regular body text",
  tags: [],
  isPinned: false,
  isArchived: false,
  isDeleted: false,
  revision: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
  contentJson: { type: "doc", content: [] },
  contentMarkdown: "Regular body text",
  contentText: "Regular body text",
  contentHash: "hash",
  sourceMemoIds: [],
  mergeSourceCount: 0,
  mergedIntoMemoId: null,
  ...overrides,
});

describe("mobile memo type summary and presentation", () => {
  test("returns null presentation for ordinary prose notes", () => {
    const summary = deriveMemoTypeSummary(makeMemoDetail());
    expect(summary).toEqual({ diagramKind: null });
    expect(resolveMobileMemoTypePresentation({ ...summary, excerpt: "Hello world" }, "zh-CN")).toBeNull();
  });

  test("derives mind-map, flowchart, and architecture diagram metadata from cached markdown", () => {
    for (const [kind, zhLabel, enLabel] of [
      ["mind-map", "思维导图", "Mind map"],
      ["flowchart", "流程图", "Flowchart"],
      ["architecture", "架构图", "Architecture diagram"],
    ] as const) {
      const markdown = serializeDiagramDocument(createDefaultDiagramDocument(kind));
      const summary = deriveMemoTypeSummary(makeMemoDetail({ contentMarkdown: markdown }));
      expect(summary.diagramKind).toBe(kind);
      expect(summary.diagramPreview?.nodeCount).toBeGreaterThan(0);

      const zh = resolveMobileMemoTypePresentation({ ...summary, excerpt: "" }, "zh-CN");
      expect(zh?.kind).toBe(kind);
      expect(zh?.label).toBe(zhLabel);
      expect(zh?.countsText).toContain("节点");
      expect(zh?.countsText).toContain("连线");

      const en = resolveMobileMemoTypePresentation({ ...summary, excerpt: "" }, "en-US");
      expect(en?.label).toBe(enLabel);
      expect(en?.countsText).toContain("nodes");
      expect(en?.countsText).toContain("links");
    }
  });

  test("derives structured table metadata and formats counts and field names", () => {
    const markdown = serializeTableDocument(createDefaultTableDocument());
    const summary = deriveMemoTypeSummary(makeMemoDetail({ contentMarkdown: markdown }));
    expect(summary.structuredTable).toBe(true);
    expect(summary.tablePreview?.fieldCount).toBeGreaterThan(0);

    const zh = resolveMobileMemoTypePresentation({ ...summary, excerpt: "" }, "zh-CN");
    expect(zh?.kind).toBe("table");
    expect(zh?.label).toBe("多维表格");
    expect(zh?.countsText).toContain("条记录");
    expect(zh?.countsText).toContain("个字段");
    expect(zh?.detailText).toBeTruthy();

    const en = resolveMobileMemoTypePresentation({ ...summary, excerpt: "" }, "en-US");
    expect(en?.label).toBe("Database");
    expect(en?.countsText).toContain("records");
  });

  test("derives poster, whiteboard, and infographic metadata from cached markdown", () => {
    const posterMarkdown = serializePosterDocument({
      schemaVersion: 1,
      format: "portrait",
      template: "editorial",
      width: 900,
      height: 1200,
      background: "#ffffff",
      elements: [],
    });
    const posterSummary = deriveMemoTypeSummary(makeMemoDetail({ contentMarkdown: posterMarkdown }));
    expect(posterSummary.poster).toBe(true);
    expect(resolveMobileMemoTypePresentation({ ...posterSummary, excerpt: "新品发布" }, "zh-CN")).toEqual({
      kind: "poster",
      label: "海报",
      countsText: null,
      detailText: null,
      fallbackPreviewText: "新品发布",
    });
    expect(resolveMobileMemoTypePresentation({ ...posterSummary, excerpt: "" }, "zh-CN")?.fallbackPreviewText).toBe("海报");

    const whiteboardMarkdown = serializeWhiteboardDocument(createWhiteboardDocument());
    const whiteboardSummary = deriveMemoTypeSummary(makeMemoDetail({ contentMarkdown: whiteboardMarkdown }));
    expect(whiteboardSummary.whiteboard).toBe(true);
    expect(resolveMobileMemoTypePresentation({ ...whiteboardSummary, excerpt: "" }, "zh-CN")).toEqual({
      kind: "whiteboard",
      label: "白板",
      countsText: null,
      detailText: null,
      fallbackPreviewText: "白板",
    });

    const infographicMarkdown = serializeInfographicDocument({
      ...createDefaultInfographicDocument(),
      syntax: "infographic list-row-simple-horizontal-arrow\ndata\n  title Demo",
    });
    const infographicSummary = deriveMemoTypeSummary(makeMemoDetail({ contentMarkdown: infographicMarkdown }));
    expect(infographicSummary.infographic).toBe(true);
    // Never expose raw AntV DSL excerpt in the note list card preview.
    expect(resolveMobileMemoTypePresentation({ ...infographicSummary, excerpt: "infographic list-row-simple" }, "zh-CN")).toEqual({
      kind: "infographic",
      label: "信息图",
      countsText: null,
      detailText: null,
      fallbackPreviewText: "信息图",
    });
  });

  test("preserves server-computed table preview counts instead of re-parsing when present", () => {
    const summary = deriveMemoTypeSummary(
      makeMemoDetail({
        structuredTable: true,
        tablePreview: { recordCount: 42, fieldCount: 6, fieldNames: ["标题", "状态"] },
        contentMarkdown: "truncated",
      }),
    );
    expect(summary.structuredTable).toBe(true);
    expect(summary.tablePreview).toEqual({ recordCount: 42, fieldCount: 6, fieldNames: ["标题", "状态"] });
  });
});
