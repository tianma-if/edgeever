import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { createMobileDiagramImageBridge } from "./mobile-diagram-images";
import { diagramDocumentToX6Cells, createHtmlDocument, createPosterDocument, serializeHtmlDocument, serializePosterDocument, createDefaultDiagramDocument, createDefaultTableDocument, diagramFallbackMarkdown, serializeDiagramDocument, serializeInfographicDocument, serializeTableDocument, tableFallbackMarkdown, unsupportedHtmlNoteMessage } from "@edgeever/shared";
import { hasMobileHtmlNote, hasMobilePoster, getMobileVisualDiagramKind, hasMobileInfographic, hasMobileStructuredTable, hasMobileVisualDiagram, resolveMobileMemoViewerContent } from "./mobile-diagram";

const hasMermaidCodeBlock = (doc: { content?: Array<{ type?: string; attrs?: { language?: string } }> }) =>
  Boolean(doc.content?.some((node) => node.type === "codeBlock" && node.attrs?.language === "mermaid"));

describe("mobile visual diagram viewer", () => {
  test.each(["mind-map", "flowchart", "architecture"] as const)("does not project a valid %s envelope into hidden Mermaid", (kind) => {
    const serialized = serializeDiagramDocument(createDefaultDiagramDocument(kind));
    const marker = serialized.slice(serialized.indexOf("<!-- edgeever-diagram-v1:"));
    const legacyMarkdown = `# legacy\n\n- node list only\n\n${marker}`;
    const doc = resolveMobileMemoViewerContent(
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "node list only" }] }] },
      legacyMarkdown,
    );
    expect(getMobileVisualDiagramKind(legacyMarkdown)).toBe(kind);
    expect(hasMermaidCodeBlock(doc)).toBe(false);
    expect(JSON.stringify(doc)).not.toContain("edgeever-diagram-v1");
    expect(JSON.stringify(doc)).not.toContain("node list only");
  });

  test("keeps visual diagram envelopes out of the regular native editor", () => {
    const architecture = serializeDiagramDocument(createDefaultDiagramDocument("architecture"));
    expect(getMobileVisualDiagramKind(architecture)).toBe("architecture");
    expect(getMobileVisualDiagramKind("# Ordinary note")).toBeNull();
  });

  test("hides an invalid envelope and still protects the note from native editing", () => {
    const markdown = `${diagramFallbackMarkdown(createDefaultDiagramDocument("mind-map"))}\n\n<!-- edgeever-diagram-v1:not-json -->`;
    expect(getMobileVisualDiagramKind(markdown)).toBeNull();
    expect(hasMobileVisualDiagram(markdown)).toBe(true);
    const viewerContent = resolveMobileMemoViewerContent(null, markdown);
    expect(JSON.stringify(viewerContent)).not.toContain("edgeever-diagram-v1");
    expect(hasMermaidCodeBlock(viewerContent)).toBe(true);
  });

  test("shows a structured table as a readable table and keeps the record marker out of the editor", () => {
    const markdown = serializeTableDocument(createDefaultTableDocument());
    expect(hasMobileStructuredTable(markdown)).toBe(true);
    const viewerContent = resolveMobileMemoViewerContent(null, markdown);
    expect(JSON.stringify(viewerContent)).not.toContain("edgeever-table-v1");
    expect(viewerContent.content?.some((node) => node.type === "table")).toBe(true);
    const broken = `${tableFallbackMarkdown(createDefaultTableDocument())}\n\n<!-- edgeever-table-v1:not-json -->`;
    expect(hasMobileStructuredTable(broken)).toBe(true);
    expect(JSON.stringify(resolveMobileMemoViewerContent(null, broken))).not.toContain("edgeever-table-v1");
  });

  test("protects v3 boards from rich-text editing and renders computed values from the table marker", () => {
    const markdown = serializeTableDocument({
      schemaVersion: 3,
      fields: [
        { id: "status", name: "Status", type: "select", options: ["Done"] },
        { id: "stamp", name: "Finished", type: "datetime" },
        { id: "summary", name: "Summary", type: "text" },
      ],
      views: [{ id: "board", name: "Board", match: "all", filters: [], sorts: [], layout: { type: "board", fieldId: "status" } }],
      records: [{ id: "task", cells: { status: "Done", stamp: "2026-12-12T03:00:00.000Z", summary: "old value" } }],
      computed: { summary: { op: "if", condition: { op: "eq", left: { field: "status" }, right: "Done" }, yes: "Delivered", no: "Pending" } },
      rules: [{ trigger: { field: "status" }, condition: true, actions: [{ field: "stamp", value: { triggerTime: true } }] }],
    });
    const stale = `Stale preview\n\n${markdown.slice(markdown.indexOf("<!-- edgeever-table-v1:"))}`;
    expect(hasMobileStructuredTable(stale)).toBe(true);
    const preview = JSON.stringify(resolveMobileMemoViewerContent(null, stale));
    expect(preview).toContain("Delivered");
    expect(preview).toContain("2026-12-12T03:00:00.000Z");
    expect(preview).not.toContain("old value");
    expect(preview).not.toContain("Stale preview");
    expect(preview).not.toContain("edgeever-table-v1");
  });

  test("shows a poster preview and keeps editable source out of the native reader", () => {
    const markdown = serializePosterDocument({ ...createPosterDocument("Poster"), previewResourceId: "res_preview" });
    expect(hasMobilePoster(markdown)).toBe(true);
    const doc = resolveMobileMemoViewerContent(null, markdown);
    expect(JSON.stringify(doc)).toContain("res_preview/blob");
    expect(JSON.stringify(doc)).not.toContain("edgeever-poster-v1");
    expect(hasMobilePoster("text\n<!-- edgeever-poster-v1:broken -->")).toBe(true);
  });

  test("shows infographic syntax without exposing its marker to the native viewer", () => {
    const markdown = serializeInfographicDocument({ schemaVersion: 1, syntax: "infographic list-row-simple-horizontal-arrow\ndata\n  title Test" });
    expect(hasMobileInfographic(markdown)).toBe(true);
    const viewerContent = resolveMobileMemoViewerContent(null, markdown);
    expect(JSON.stringify(viewerContent)).toContain("infographic list-row-simple-horizontal-arrow");
    expect(JSON.stringify(viewerContent)).not.toContain("edgeever-infographic-v1");
  });

  test("shows only an explicit unsupported placeholder for HTML notes and locks native editing", () => {
    const markdown = serializeHtmlDocument(createHtmlDocument("<!doctype html><h1>Secret markup</h1><script>alert(1)</script>"));
    expect(hasMobileHtmlNote(markdown)).toBe(true);
    const viewerContent = resolveMobileMemoViewerContent(
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Secret markup" }] }] },
      markdown,
      "zh-CN",
    );
    const serialized = JSON.stringify(viewerContent);
    expect(serialized).toContain("HTML");
    expect(serialized).toContain("Web");
    expect(serialized).not.toContain("Secret markup");
    expect(serialized).not.toContain("edgeever-html-v1");
    expect(serialized).not.toContain("<h1>");
    expect(hasMobileHtmlNote("ordinary\n<!-- edgeever-html-v1:broken -->")).toBe(true);
  });

  test("fills the remaining phone viewport instead of shrinking the canvas to a postage stamp", () => {
    const source = readFileSync(new URL("../components/LocalTiptapEditor.tsx", import.meta.url), "utf8");
    expect(source).toContain(".edgeever-editor-scroll:has(.edgeever-x6-document) { display: flex; flex-direction: column; overflow: hidden; }");
    expect(source).toContain("flex: 1 1 auto");
    expect(source).not.toContain("height: min(56vh, 520px)");
  });

  test("does not leak diagram metadata when browser codec globals are unavailable", () => {
    const serialized = serializeDiagramDocument(createDefaultDiagramDocument("mind-map"));
    const originalAtob = globalThis.atob;
    const originalBtoa = globalThis.btoa;
    const originalTextDecoder = globalThis.TextDecoder;
    const originalTextEncoder = globalThis.TextEncoder;
    try {
      globalThis.atob = undefined;
      globalThis.btoa = undefined;
      globalThis.TextDecoder = undefined;
      globalThis.TextEncoder = undefined;
      expect(getMobileVisualDiagramKind(serialized)).toBe("mind-map");
      const viewerContent = resolveMobileMemoViewerContent(null, serialized);
      expect(JSON.stringify(viewerContent)).not.toContain("edgeever-diagram-v1");
      expect(hasMermaidCodeBlock(viewerContent)).toBe(false);
    } finally {
      globalThis.atob = originalAtob;
      globalThis.btoa = originalBtoa;
      globalThis.TextDecoder = originalTextDecoder;
      globalThis.TextEncoder = originalTextEncoder;
    }
  });
  test("shows only the unsupported placeholder for damaged, nested, mixed-case, mid-body, and multiple HTML markers", () => {
    const source = "<!DOCTYPE HTML><HTML><BODY><H1>Case-sensitive Secret</H1><SCRIPT>alert('x')</SCRIPT></BODY></HTML>";
    const envelope = serializeHtmlDocument(createHtmlDocument(source, 860));
    const marker = envelope.slice(envelope.indexOf("<!-- edgeever-html-v1:"));
    const variants = [
      "Leaky fallback\n\n<!-- edgeever-html-v1:broken -->",
      "Leaky fallback\n\n<!-- edgeever-html-v1:<!-- nested comment -->",
      "Leaky fallback\n\n" + marker,
      "前文\n\n" + marker + "\n\n后文",
      "甲\n\n" + marker + "\n\n乙\n\n<!-- edgeever-html-v1:broken -->",
    ];
    for (const markdown of variants) {
      expect(hasMobileHtmlNote(markdown)).toBe(true);
      const viewerContent = resolveMobileMemoViewerContent(
        { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Leaky fallback" }] }] },
        markdown,
        "zh-CN",
      );
      const serialized = JSON.stringify(viewerContent);
      expect(serialized).toContain(unsupportedHtmlNoteMessage("zh-CN"));
      expect(serialized).not.toContain("Case-sensitive Secret");
      expect(serialized).not.toContain("Leaky fallback");
      expect(serialized).not.toContain("前文");
      expect(serialized).not.toContain("后文");
      expect(serialized).not.toContain("edgeever-html-v1");
      expect(serialized).not.toContain("<H1>");
      expect(serialized).not.toContain("<h1>");
      expect(viewerContent.content).toHaveLength(1);
      expect(viewerContent.content?.[0]?.type).toBe("paragraph");
    }
  });

  test("does not treat lookalike marker text as an HTML note or expose raw source as Markdown", () => {
    expect(hasMobileHtmlNote("普通正文提到 edgeever-html-v1:abc 但没有注释")).toBe(false);
    expect(hasMobileHtmlNote("<!-- edgeever-html-v2:abc -->")).toBe(false);
    expect(hasMobileHtmlNote("<!-- edgeever-html-v1 没有冒号 -->")).toBe(false);
    const envelope = serializeHtmlDocument(createHtmlDocument("<h1>Readable title</h1><script>leakedScript()</script>", 720));
    const uppercaseMarker = envelope.replace("<!-- edgeever-html-v1:", "<!-- EDGEEVER-HTML-V1:");
    expect(hasMobileHtmlNote(uppercaseMarker)).toBe(false);
    const viewerContent = resolveMobileMemoViewerContent(null, uppercaseMarker, "en-US");
    const serialized = JSON.stringify(viewerContent);
    expect(serialized).not.toContain("<h1>");
    expect(serialized).not.toContain("leakedScript");
  });
});

describe("mobile mind-map image bridge", () => {
  const mindMap = createDefaultDiagramDocument("mind-map");
  const diagram = {
    ...mindMap,
    nodes: ["res_one", "res_two", "res_one", undefined, "res_three"].map((imageResourceId, index) => ({
      ...mindMap.nodes[0],
      id: `node_${index}`,
      imageResourceId,
    })),
  };

  test("does not offer destructive rich-text actions when long-pressing a diagram image", () => {
    const detail = readFileSync(new URL("../screens/WorkspaceMemoDetail.tsx", import.meta.url), "utf8");
    const actions = readFileSync(new URL("../components/MobileResourceActions.tsx", import.meta.url), "utf8");
    expect(detail).toContain("diagramImage: parsed.diagramImage === true");
    expect(detail).toContain("setResourceTarget(imagePreview.diagramImage ? { ...target, diagramImage: true } : target)");
    expect(detail).toContain("onDelete={readOnlyDiagramImage ? undefined :");
    expect(detail).toContain("onRename={readOnlyDiagramImage ? undefined :");
    expect(actions).toMatch(/onRename && onDelete \? \([\s\S]*?labels\.rename[\s\S]*?labels\.delete/);
  });

  test("resolves the stored attachment instead of the placeholder or a rasterized node", () => {
    const previews: string[] = [];
    const bridge = createMobileDiagramImageBridge(async () => null, (payload) => previews.push(payload));
    const cells = diagramDocumentToX6Cells(diagram, "light", {
      resolveResourceUrl: bridge.resolveResourceUrl,
      previewImageLabel: "Preview image",
    });
    expect(cells.nodes[0].attrs.nodeImage?.href).toStartWith("data:image/");
    expect(cells.nodes[0].attrs.nodeImage?.role).toBe("button");
    bridge.preview?.("res_one", "节点");
    const item = { source: "/api/v1/resources/res_one/blob", alt: "节点" };
    expect(previews.map((value) => JSON.parse(value))).toEqual([{ ...item, images: [item], index: 0, diagramImage: true }]);
  });

  test("uses the protected loader once per resource and isolates failed thumbnails", async () => {
    const paths: string[] = [];
    const applied: string[] = [];
    const bridge = createMobileDiagramImageBridge(async (source) => {
      paths.push(source);
      if (source.includes("res_two")) throw new Error("load failed");
      return source.includes("res_three") ? null : "data:image/png;base64,AA==";
    });
    await bridge.hydrate(diagram, (id, data) => applied.push(`${id}:${data}`), new AbortController().signal);
    expect(paths).toEqual(["res_one", "res_two", "res_three"].map((id) => `/api/v1/resources/${id}/blob`));
    expect(applied).toEqual(["node_0:data:image/png;base64,AA==", "node_2:data:image/png;base64,AA=="]);
    expect(bridge.preview).toBeUndefined();
  });

  test("does not update a disposed graph or start queued loads after switching notes", async () => {
    const controller = new AbortController();
    let requested = 0;
    let applied = 0;
    const bridge = createMobileDiagramImageBridge(async () => {
      requested += 1;
      return "data:image/png;base64,AA==";
    });
    const loading = bridge.hydrate(diagram, () => { applied += 1; }, controller.signal);
    controller.abort();
    await loading;
    expect(requested).toBe(2);
    expect(applied).toBe(0);
  });
});
