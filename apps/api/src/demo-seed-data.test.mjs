import { describe, expect, test } from "bun:test";
import {
  markdownToDoc,
  parseDiagramDocument,
  parseInfographicDocument,
  parsePosterDocument,
  parseTableDocument,
} from "@edgeever/shared";
import { computeDiagramLayoutResult } from "../../../packages/shared/src/diagram-layout.ts";
import {
  decodeDemoAttachment,
  DEMO_SEED_ATTACHMENT_RESOURCES,
  DEMO_SEED_MEMOS,
  DEMO_SEED_NOTEBOOKS,
  DEMO_SEED_REVISIONS,
} from "./demo-seed-data.ts";

describe("demo seed catalog", () => {
  test("keeps bilingual memos attached to valid notebooks", () => {
    const notebookIds = new Set(DEMO_SEED_NOTEBOOKS.map((notebook) => notebook.id));
    const memoIds = new Set(DEMO_SEED_MEMOS.map((memo) => memo.id));

    expect(notebookIds.size).toBe(DEMO_SEED_NOTEBOOKS.length);
    expect(memoIds.size).toBe(DEMO_SEED_MEMOS.length);
    expect(memoIds.has("memo_demo_overview")).toBe(true);
    expect(memoIds.has("memo_demo_overview_en")).toBe(true);
    expect(memoIds.has("memo_demo_poster")).toBe(true);
    expect(memoIds.has("memo_demo_poster_en")).toBe(true);
    expect(memoIds.has("memo_demo_infographic")).toBe(true);
    expect(memoIds.has("memo_demo_infographic_en")).toBe(true);
    expect(memoIds.has("memo_demo_table")).toBe(true);
    expect(memoIds.has("memo_demo_table_en")).toBe(true);
    expect(memoIds.has("memo_demo_architecture")).toBe(true);
    expect(memoIds.has("memo_demo_architecture_en")).toBe(true);
    expect(memoIds.has("memo_demo_flowchart")).toBe(true);
    expect(memoIds.has("memo_demo_flowchart_en")).toBe(true);
    expect(memoIds.has("memo_demo_mind_map")).toBe(true);
    expect(memoIds.has("memo_demo_mind_map_en")).toBe(true);
    for (const memo of DEMO_SEED_MEMOS) {
      expect(notebookIds.has(memo.notebookId)).toBe(true);
    }
    for (const revision of DEMO_SEED_REVISIONS) {
      expect(memoIds.has(revision.memoId)).toBe(true);
    }
  });

  test("seeds one editable example for infographic and structured table in each language", () => {
    for (const suffix of ["", "_en"]) {
      const infographicMemo = DEMO_SEED_MEMOS.find((c) => c.id === `memo_demo_infographic${suffix}`);
      expect(infographicMemo).toBeDefined();
      const infographic = parseInfographicDocument(infographicMemo?.markdown);
      expect(infographic?.syntax).toContain("sequence-timeline-rounded-rect-node");
      expect(infographic?.syntax).toContain("v2.30");

      const tableMemo = DEMO_SEED_MEMOS.find((c) => c.id === `memo_demo_table${suffix}`);
      expect(tableMemo).toBeDefined();
      const table = parseTableDocument(tableMemo?.markdown);
      expect(table?.schemaVersion).toBe(3);
      expect(table && "views" in table ? table.views.map((view) => view.id) : []).toEqual([
        "default",
        "view_gallery",
        "view_board",
        "view_list",
        "view_calendar",
        "view_chart",
      ]);
      expect(table?.fields.length).toBeGreaterThan(0);
      expect(table?.records.length).toBeGreaterThan(0);
      const fieldTypes = new Map((table?.fields ?? []).map((field) => [field.id, field.type]));
      for (const record of table?.records ?? []) {
        for (const [fieldId, cellValue] of Object.entries(record.cells)) {
          if (fieldTypes.get(fieldId) === "attachment" && Array.isArray(cellValue)) {
            for (const item of cellValue) {
              expect(item.resourceId).toBeDefined();
            }
          }
        }
      }
    }
  });

  test("seeds one editable example for poster notes in each language", () => {
    for (const suffix of ["", "_en"]) {
      const posterMemo = DEMO_SEED_MEMOS.find((c) => c.id === `memo_demo_poster${suffix}`);
      expect(posterMemo).toBeDefined();
      const poster = parsePosterDocument(posterMemo?.markdown);
      expect(poster).toBeDefined();
      expect(poster?.templateId).toBe("editorial");
      expect(poster?.elements.length).toBeGreaterThan(0);
      expect(poster?.copy?.title).toBeDefined();
    }
  });

  test("keeps English demo poster headings on explicit catalog fonts with cross-platform width headroom", () => {
    const posterMemo = DEMO_SEED_MEMOS.find((c) => c.id === "memo_demo_poster_en");
    const poster = parsePosterDocument(posterMemo?.markdown);
    expect(poster).toBeDefined();
    const textElements = (poster?.elements ?? []).filter((element) => element.type === "text");
    const byId = new Map(textElements.map((element) => [element.id, element]));

    // Generic CSS families vary widely across OS/locale (e.g. Japanese serif/sans);
    // English demo copy should bind to catalog fonts and keep safe width margins.
    for (const element of textElements) {
      expect(["serif", "sans-serif"]).not.toContain(element.fontFamily);
    }

    const heading = byId.get("heading");
    const subtitle = byId.get("subtitle");
    expect(heading).toBeDefined();
    expect(subtitle).toBeDefined();
    const headingLines = heading.text.split("\n");
    for (const line of headingLines) {
      // Conservative 0.58em average glyph width covers wide fallback fonts too.
      expect(line.length * heading.fontSize * 0.58).toBeLessThan(heading.width);
    }
    const headingBottom = heading.y + headingLines.length * heading.fontSize * (heading.lineHeight ?? 1.25);
    expect(headingBottom).toBeLessThan(subtitle.y - 20);

    for (const section of [1, 2, 3]) {
      const sectionHeading = byId.get(`section-${section}-heading`);
      const sectionBody = byId.get(`section-${section}-body`);
      expect(sectionHeading).toBeDefined();
      expect(sectionBody).toBeDefined();
      expect(sectionHeading.text.length * sectionHeading.fontSize * 0.6).toBeLessThan(sectionHeading.width);
      const sectionHeadingBottom =
        sectionHeading.y + sectionHeading.fontSize * (sectionHeading.lineHeight ?? 1.25);
      expect(sectionHeadingBottom).toBeLessThan(sectionBody.y - 10);
    }
  });

  test("seeds one editable example for every native diagram kind in each language", () => {
    for (const suffix of ["", "_en"]) {
      const examples = [
        ["architecture", `memo_demo_architecture${suffix}`],
        ["flowchart", `memo_demo_flowchart${suffix}`],
        ["mind-map", `memo_demo_mind_map${suffix}`],
      ];

      for (const [kind, memoId] of examples) {
        const memo = DEMO_SEED_MEMOS.find((candidate) => candidate.id === memoId);
        expect(memo).toBeDefined();
        const diagram = parseDiagramDocument(memo?.markdown);
        expect(diagram).toMatchObject({ kind });
        const cellIds = [...(diagram?.nodes ?? []), ...(diagram?.edges ?? [])].map((cell) => cell.id);
        expect(new Set(cellIds).size).toBe(cellIds.length);
      }
    }
  });

  test("keeps every architecture component inside its labeled system boundary", () => {
    for (const memoId of ["memo_demo_architecture", "memo_demo_architecture_en"]) {
      const memo = DEMO_SEED_MEMOS.find((candidate) => candidate.id === memoId);
      const diagram = parseDiagramDocument(memo?.markdown);
      expect(diagram).toMatchObject({ kind: "architecture" });
      expect(diagram?.nodes).toHaveLength(20);
      expect(diagram?.edges).toHaveLength(9);

      const boundaries = new Map(
        diagram?.nodes.filter((node) => node.shape === "boundary").map((node) => [node.id, node]),
      );
      for (const node of diagram?.nodes.filter((candidate) => candidate.parentId) ?? []) {
        const boundary = boundaries.get(node.parentId);
        expect(boundary).toBeDefined();
        expect(node.x).toBeGreaterThanOrEqual(boundary.x);
        expect(node.y).toBeGreaterThanOrEqual(boundary.y);
        expect(node.x + node.width).toBeLessThanOrEqual(boundary.x + boundary.width);
        expect(node.y + node.height).toBeLessThanOrEqual(boundary.y + boundary.height);
      }
    }
  });

  test("keeps automatic layout of architecture examples stable", () => {
    for (const memoId of ["memo_demo_architecture", "memo_demo_architecture_en"]) {
      const memo = DEMO_SEED_MEMOS.find((candidate) => candidate.id === memoId);
      const diagram = parseDiagramDocument(memo?.markdown);
      expect(diagram).toMatchObject({ kind: "architecture" });
      if (!diagram) continue;

      const layout = computeDiagramLayoutResult(diagram);
      const laidOutDiagram = {
        ...diagram,
        nodes: diagram.nodes.map((node) => ({ ...node, ...layout.nodes[node.id] })),
      };
      const repeatedLayout = computeDiagramLayoutResult(laidOutDiagram);
      for (const node of diagram.nodes) {
        expect(layout.nodes[node.id]).toBeDefined();
        expect(repeatedLayout.nodes[node.id]).toEqual(layout.nodes[node.id]);
      }
    }
  });

  test("keeps every seeded resource decodable and owned by a seeded memo", () => {
    const memoIds = new Set(DEMO_SEED_MEMOS.map((memo) => memo.id));
    const resourceIds = new Set();

    for (const resource of DEMO_SEED_ATTACHMENT_RESOURCES) {
      expect(resourceIds.has(resource.id)).toBe(false);
      resourceIds.add(resource.id);
      expect(memoIds.has(resource.memoId)).toBe(true);
      const bytes = "svg" in resource
        ? new TextEncoder().encode(resource.svg)
        : decodeDemoAttachment(resource);
      expect(bytes.byteLength).toBeGreaterThan(0);
    }
  });

  test("renders overview attachment cards as standalone blocks without list bullets", () => {
    for (const memoId of ["memo_demo_overview", "memo_demo_overview_en"]) {
      const memo = DEMO_SEED_MEMOS.find((candidate) => candidate.id === memoId);
      const doc = markdownToDoc(memo?.markdown ?? "");
      const bulletListsJson = JSON.stringify((doc.content ?? []).filter((node) => node.type === "bulletList"));
      expect(bulletListsJson).not.toContain("edgeeverFileAttachment");
      expect(bulletListsJson).not.toContain("edgeeverPdfAttachment");
    }
  });
});
