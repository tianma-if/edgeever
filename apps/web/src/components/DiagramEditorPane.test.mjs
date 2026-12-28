import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { readGlobalsCss } from "../styles/read-globals-css.mjs";

const paneSource = readFileSync(new URL("./DiagramEditorPane.tsx", import.meta.url), "utf8");
const architectureLibrarySource = readFileSync(new URL("./diagram/architecture-library.tsx", import.meta.url), "utf8");
const viewportSource = readFileSync(new URL("./diagram/diagram-viewport.ts", import.meta.url), "utf8");
const graphCellsSource = readFileSync(new URL("./diagram/diagram-graph-cells.ts", import.meta.url), "utf8");
const graphOpsSource = readFileSync(new URL("./diagram/diagram-graph-operations.ts", import.meta.url), "utf8");
const mindMapImagesSource = readFileSync(new URL("./diagram/useDiagramMindMapImages.ts", import.meta.url), "utf8");
const overlaysSource = readFileSync(new URL("./diagram/DiagramCanvasOverlays.tsx", import.meta.url), "utf8");
const graphLifecycleSource = readFileSync(new URL("./diagram/useDiagramGraphLifecycle.ts", import.meta.url), "utf8");
const graphActionsSource = readFileSync(new URL("./diagram/useDiagramGraphActions.ts", import.meta.url), "utf8");
const outlineExportSource = readFileSync(new URL("./diagram/useDiagramOutlineAndExport.ts", import.meta.url), "utf8");
const persistenceSource = readFileSync(new URL("./diagram/useDiagramPersistence.ts", import.meta.url), "utf8");
const headerSource = readFileSync(new URL("./diagram/DiagramEditorHeader.tsx", import.meta.url), "utf8");
const selectionEditorSource = readFileSync(new URL("./diagram/DiagramToolbarSelectionEditor.tsx", import.meta.url), "utf8");
const dialogsSource = readFileSync(new URL("./diagram/DiagramEditorDialogs.tsx", import.meta.url), "utf8");
const nodeEditingSource = readFileSync(new URL("./diagram/useDiagramNodeEditing.ts", import.meta.url), "utf8");
const searchSource = readFileSync(new URL("./diagram/useDiagramSearch.ts", import.meta.url), "utf8");
const source = [
  paneSource,
  architectureLibrarySource,
  viewportSource,
  graphCellsSource,
  graphOpsSource,
  mindMapImagesSource,
  overlaysSource,
  graphLifecycleSource,
  graphActionsSource,
  outlineExportSource,
  persistenceSource,
  headerSource,
  selectionEditorSource,
  dialogsSource,
  nodeEditingSource,
  searchSource,
].join("\n");
const toolbarSource = readFileSync(new URL("./DiagramToolbar.tsx", import.meta.url), "utf8");
const topRowLeadingSource = readFileSync(new URL("./MemoEditorTopRowLeading.tsx", import.meta.url), "utf8");
const globalStyles = readGlobalsCss();

describe("diagram editor keyboard workflow", () => {
  test("supports direct node editing without routing keystrokes through the side panel", () => {
    expect(source).toContain('graph.on("node:dblclick"');
    expect(source).toContain('aria-label={t("diagram.editNode")}');
    expect(source).toContain('event.key === "Escape"');
  });

  test("keeps the standard mind-map sibling and child shortcuts", () => {
    expect(source).toContain('graph.bindKey("enter"');
    expect(source).toContain('insertNodeRef.current("sibling"');
    expect(source).toContain('graph.bindKey("tab"');
    expect(source).toContain('insertNodeRef.current("child"');
    expect(source).toContain("graph.cleanSelection();\n    graph.select(node);");
  });

  test("keeps scroller paper bounds on every node so left-side mind-map branches are not clipped", () => {
    expect(source).toContain("bindDiagramScrollerFit(graph)");
    expect(source).toContain("applyDiagramScrollerFitOptions(");
    expect(source).toContain("ensureDiagramPaperContainsNodes(graph)");
    expect(source).toContain("node.getPosition()");
    expect(source).toContain("node.getSize()");
    expect(source).toContain("scroller?.disableAutoResize()");
    expect(source).toContain("scroller?.enableAutoResize()");
    expect(source).toContain("graph.transform.fitToContent({");
    expect(source).not.toContain("visibleNodes.length !== graph.getNodes().length");
  });

  test("fits a newly opened diagram after the canvas has size and scroller auto-resize settles", () => {
    const init = source.slice(source.indexOf("graph = new Graph"), source.indexOf("const updateHistory"));
    expect(init.indexOf("graphRef.current = graph")).toBeGreaterThan(-1);
    expect(init.indexOf("graphRef.current = graph")).toBeLessThan(init.indexOf("const settleLoadedViewport"));
    expect(init).toContain("diagramCanvasIsReady(canvasSurfaceRef.current)");
    expect(init).toContain("scroller?.disableAutoResize()");
    expect(init).toContain("new ResizeObserver");
    expect(init).toContain("scroller?.enableAutoResize()");
    expect(init).toContain("scroller?.updateScroller()");
    expect(init).toContain("SCROLLER_AUTORESIZE_SETTLE_MS");
    expect(init).toContain("loadFitObserver?.disconnect()");
  });

  test("does not let scroller auto-fit flash a detached node while inserting", () => {
    expect(source).toContain("disableAutoResize()");
    expect(source).toContain("enableAutoResize()");
    expect(source).toContain("scroller.updateScroller()");
    const settleHelper = viewportSource.slice(
      viewportSource.indexOf("export const suspendScrollerAutoResize"),
      viewportSource.indexOf("export const revealDiagramNode"),
    );
    expect(settleHelper.indexOf("ensureDiagramPaperContainsNodes(graph)")).toBeGreaterThan(
      settleHelper.indexOf("scroller.updateScroller()"),
    );
    expect(settleHelper).not.toContain("graph.centerPoint");
    expect(settleHelper).toContain("anchorAfter.left - anchorBefore.left");
    expect(settleHelper).toContain("anchorAfter.top - anchorBefore.top");
    expect(settleHelper).toContain("scroller.setScrollbarPosition(");
    expect(settleHelper).toContain("requestAnimationFrame(keepAnchor)");
    expect(source).toContain("restoreAnchor: !isMindMap");
    expect(source).toContain("if (isMindMap) revealDiagramNode(graph, node)");
    expect(source).toContain("scroller.centerPoint(box.x + box.width / 2, box.y + box.height / 2)");
    expect(source).toContain("SCROLLER_AUTORESIZE_SETTLE_MS");
    expect(source).toContain("graph.localToClient");
    expect(source).toContain("canvasSurfaceRef.current");
  });

  test("supports a complete flowchart keyboard workflow", () => {
    expect(source).toContain('openFlowQuickCreateRef.current = openFlowQuickCreate');
    expect(source).toContain('graph.bindKey("tab"');
    expect(source).toContain('graph.bindKey(["meta+d", "ctrl+d"]');
    expect(source).toContain('graph.startBatch("duplicate")');
    expect(source).toContain('graph.bindKey(["up", "down", "left", "right"');
    expect(source).toContain('graph.bindKey("0"');
    expect(source).toContain('graph.bindKey("1"');
    expect(source).toContain('"1": "process", "2": "decision", "3": "terminator"');
    expect(source).toContain('t("diagram.quickCreateShortcuts")');
  });

  test("continues from text editing into the flowchart node picker", () => {
    expect(overlaysSource).toContain('else if (documentKind === "flowchart") openFlowQuickCreateRef.current(editedNode)');
  });
});

describe("diagram editor canvas surface", () => {
  test("shows native horizontal and vertical scrollbars for oversized diagrams", () => {
    expect(source).toContain("new Scroller({");
    expect(source).toContain("panning: false");
    expect(source).toContain('className: "edgeever-diagram-scroller"');
    expect(source).toContain('pannable: { enabled: true, eventTypes: ["leftMouseDown", "rightMouseDown"] }');
    expect(source).not.toContain("attachDiagramScroll");
    expect(globalStyles).toContain(".edgeever-diagram-scroller");
    expect(globalStyles).toContain("scrollbar-gutter: stable");
    expect(globalStyles).toContain("--edgeever-diagram-canvas");
    expect(globalStyles).toContain("min-width: 100%");
    expect(globalStyles).toContain("min-height: 100%");
    expect(globalStyles).toContain('data-panning="true"');
    expect(globalStyles).toContain("cursor: grabbing !important");
  });

  test("supports modeless canvas navigation with blank-drag pan and shift rubberband selection", () => {
    expect(source).toContain('modifiers: "shift"');
    expect(source).toContain('multipleSelectionModifiers: ["ctrl", "meta", "shift"]');
    expect(source).toContain("interacting: () => !readOnly && !spacePanActiveRef.current");
    expect(source).toContain('data-space-pan={spacePanActive ? "active" : undefined}');
    expect(source).toContain('data-shift-select={shiftSelectActive ? "active" : undefined}');
    expect(source).toContain('t("diagram.navHintPan")');
    expect(source).toContain('t("diagram.navHintBoxSelect")');
    expect(globalStyles).toContain('data-shift-select="active"');
    expect(globalStyles).toContain("cursor: crosshair");
    expect(source).not.toContain("activeCanvasMode");
    expect(source).not.toContain("data-canvas-mode");
  });

  test("keeps toolbar clean without mode toggles while retaining spacebar pan", () => {
    expect(toolbarSource).not.toContain("canvasMode");
    expect(toolbarSource).not.toContain("onCanvasModeChange");
    expect(source).not.toContain('key === "v" || key === "h"');
    expect(source).toContain('event.code !== "Space"');
    expect(source).toContain("setSpacePanActive(true)");
    expect(source).toContain("setSpacePanActive(false)");
  });

  test("uses the common note header and capability-aware more menu", () => {
    expect(source).toContain("<MemoEditorTopRowLeading");
    expect(topRowLeadingSource).not.toContain("MemoEditorUpdatedLabel");
    expect(source).not.toContain("formatDateTime(memo.updatedAt)");
    expect(source).not.toContain('t("editor.updatedAt", { time: updatedLabel })');
    expect(source).toContain("onToggleDesktopFocusMode");
    expect(source).not.toContain("onOpenPreviousMemo");
    expect(source).not.toContain("onOpenNextMemo");
    expect(source).toContain("<MemoEditorHeaderActions");
    expect(paneSource).toContain("onOpenSearch={openSearch}");
    expect(headerSource).toContain("onSearch={onOpenSearch}");
    expect(source).toContain("<EditorNoteSearchBar");
    expect(source).toContain('t("editor.versionHistory")');
    expect(source).toContain('"sharing.afterSync" : "sharing.action"');
    expect(source).toContain('t("templates.saveAsTemplate")');
    expect(source).toContain("<RevisionHistoryDialog");
    expect(source).toContain("<ShareMemoDialog");
    expect(source).not.toContain('>{kindLabel}</div>');
    expect(source).toContain('placeholder={kindLabel}');
    expect(source).toContain('aria-label={t("diagram.canvas", { type: kindLabel })}');
  });

  test("autosaves diagram changes without a persistent save button", () => {
    expect(source).toContain("EDITOR_LOCAL_SAVE_DELAY_MS");
    expect(source).toContain("window.setTimeout(() => saveRef.current(), EDITOR_LOCAL_SAVE_DELAY_MS)");
    expect(source).toContain("nodeEditor !== null");
    expect(source).toContain("outlineError || outlinePendingBulk || nodeEditor !== null");
    expect(source).toContain("[dirtyVersion, editSessionReady, editorDirty, nodeEditor, outlineError, outlinePendingBulk, readOnly, saveFailed, saving]");
    expect(source).toContain("tags: nextTags");
    expect(source).toContain("setTagsDirty(hasNewTagChanges)");
    expect(source).toContain("!readOnly && saveFailed");
    expect(source).toContain('t("diagram.retrySave")');
    expect(source).not.toContain('<Save className="h-4 w-4" />');
    expect(source).toContain('t("editor.saveState.unsaved")');
    expect(source).toContain('"bg-slate-100 text-slate-500"');
    expect(source).toContain("{...statusSettleMotion}");
    expect(source).toContain('saveStatus === "unsaved" ? (');
    expect(source).not.toContain('t("diagram.saved")');
  });

  test("uses an engineering dot grid for structured diagrams and a clean grid-free canvas for mind-maps", () => {
    expect(source).toContain('kind === "architecture" || kind === "flowchart"');
    expect(source).toContain("graph.clearGrid();");
    expect(source).toContain("graph.drawGrid");
  });

  test("uses restrained rounded edges and fits the complete diagram without clipping", () => {
    expect(toolbarSource).toContain("DIAGRAM_SELECTABLE_THEMES");
    expect(toolbarSource).toContain("DIAGRAM_STRUCTURE_GROUPS");
    expect(toolbarSource).toContain("diagramThemeSwatches");
    expect(toolbarSource).toContain("<StructureThumb");
    expect(toolbarSource).toContain('t("diagram.structure")');
    expect(toolbarSource).toContain("diagram.structureGroupMap");
    expect(toolbarSource).toContain("structureGroupLabelKey");
    expect(toolbarSource).toContain('structure === "org"');
    expect(toolbarSource).toContain('structure === "timeline"');
    expect(toolbarSource).toContain('structure === "fishbone"');
    expect(toolbarSource).not.toContain("diagram.themeGroupVivid");
    expect(toolbarSource).toContain('<TooltipContent>{t("diagram.theme")}</TooltipContent>');
    expect(toolbarSource).not.toContain('value="ocean"');
    expect(toolbarSource).not.toContain('value="ink"');
    expect(source).toContain("Graph.registerConnector(MIND_MAP_CONNECTOR_NAME, mindMapConnector, true)");
    expect(source).toContain("name: MIND_MAP_CONNECTOR_NAME, args: { sourceWidth: mindEdge?.sourceWidth, targetWidth: mindEdge?.targetWidth, structure }");
    expect(source).toContain('{ fill: "none" }');
    expect(source).toContain('if (kind !== "mind-map") edge.attr("line/fill", "none")');
    expect(source).toContain("FLOWCHART_EDGE_ROUTER");
    expect(source).toContain("fontSize: ARCHITECTURE_EDGE_LABEL_FONT_SIZE");
    expect(source).toContain("lineHeight: ARCHITECTURE_EDGE_LABEL_LINE_HEIGHT");
    expect(source).toContain("fontSize: FLOWCHART_EDGE_LABEL_FONT_SIZE");
    expect(source).toContain("lineHeight: FLOWCHART_EDGE_LABEL_LINE_HEIGHT");
    expect(source).toContain("fontSize: MIND_MAP_EDGE_LABEL_FONT_SIZE");
    expect(source).toContain("lineHeight: MIND_MAP_EDGE_LABEL_LINE_HEIGHT");
    expect(source).toContain("applyOrthogonalEdgePorts(graph, document.kind)");
    expect(source).toContain("flowchartEdgeIsStraight");
    expect(source).toContain('showTheme={document.kind !== "architecture"}');
    expect(source).toContain('themeCatalog={document.kind === "flowchart" ? "flowchart" : "mind-map"}');
    expect(source).toContain('document?.kind === "flowchart"');
    expect(source).toContain("resolveFlowchartTheme(document.theme)");
    expect(source).toContain("resolveDiagramTheme(document?.theme)");
    expect(source).not.toContain("const documentTheme = resolveDiagramTheme(document?.theme)");
    expect(toolbarSource).toContain("showTheme = true");
    expect(toolbarSource).toContain("themeCatalog = \"mind-map\"");
    expect(toolbarSource).toContain("FLOWCHART_SELECTABLE_THEMES");
    expect(toolbarSource).toContain("flowchartThemeSwatches");
    expect(source).toContain("maxScale: policy.maxScale");
    expect(source).not.toContain("minScale: policy.minScale");
    expect(source).toContain("centerDiagramContent(graph)");
    expect(source).toContain("scroller.centerContent()");
    expect(source).not.toContain("desiredLeft - contentLeft");
    expect(source).not.toContain("visibleNodes.length !== graph.getNodes().length");
    expect(source).toContain("bindDiagramScrollerFit(graph)");
    expect(source).toContain("applyDiagramScrollerFitOptions(");
    expect(source).toContain("diagramNodeBounds(graph)");
    expect(source).toContain("flowchartFitsReadableViewport(bounds, size, padding, minScale, policy.maxScale)");
    expect(source).toContain("readDiagramContent(graph, document)");
    expect(source).toContain("readDiagramContent(graphRef.current, document)");
    expect(source).toContain("diagramReaderFocusNode(document)");
    expect(source).toContain("zoomDiagram(graph, 1, true)");
    expect(source).not.toContain('document.kind === "flowchart" ? 1 : minScale');
    expect(source).toContain("scroller.positionPoint({ x: box.x + box.width / 2, y: box.y }, \"50%\", 48)");
    expect(source).toContain('policy.anchor === "leftmost"');
    expect(source).toContain("scroller.positionPoint({ x: origin.x, y: origin.y }, 40, 48)");
    expect(source).toContain("fitDiagramRect(graph, bounds, { padding, maxScale: policy.maxScale })");
    expect(source).toContain("scroller.zoomToRect(bounds, options)");
    expect(source).toContain("getDiagramLayoutViewport(document.kind)");
    expect(source).toContain("fitDiagramContent(graph, document, containerRef.current);");
    expect(source).toContain("fitDiagramContent(graph, document, containerRef.current, 40, layout.viewport)");
  });

  test("labels auto layout directly instead of relying on an ambiguous icon", () => {
    expect(toolbarSource).toContain('<WandSparkles className="h-4 w-4" />');
    expect(toolbarSource).toContain('<span>{t("diagram.autoLayout")}</span>');
    expect(toolbarSource).toContain('<TooltipContent>{t("diagram.autoLayoutTooltip")}</TooltipContent>');
    expect(toolbarSource).not.toContain('<Button size="icon" variant="ghost" aria-label={t("diagram.autoLayout")}');
  });

  test("does not put a fit-to-canvas control on the toolbar", () => {
    expect(toolbarSource).not.toContain("onFit");
    expect(toolbarSource).not.toContain('t("diagram.fit")');
    expect(source).not.toContain("onFit={() =>");
    expect(source).toContain("fitDiagramContent(graph, document, containerRef.current, 40, layout.viewport);");
  });

  test("lets the zoom percent be typed instead of only resetting to 100%", () => {
    expect(toolbarSource).toContain("onZoomTo");
    expect(toolbarSource).toContain("parseDiagramZoomPercent");
    expect(toolbarSource).toContain('t("diagram.zoomPercent")');
    expect(toolbarSource).not.toContain('t("diagram.zoomPercentHint")');
    expect(toolbarSource).toContain("onPointerDown={(event) => event.stopPropagation()}");
    expect(toolbarSource).not.toContain("onResetZoom");
    expect(source).toContain("onZoomTo={(percent) =>");
    expect(source).toContain("zoomDiagram(graph, percent / 100, true)");
  });

  test("delegates every diagram kind to one shared toolbar shell", () => {
    expect(source).toContain("<DiagramToolbar");
    expect(source).toContain("leading={!readOnly ? (");
    expect(toolbarSource).toContain('role="toolbar"');
    expect(toolbarSource).toContain("{leading ? <>{leading}<MemoEditorToolbarDivider /></> : null}");
    expect(toolbarSource).toContain("{selectionEditor}");
  });

  test("keeps the mind-map canvas flush with the shared toolbar", () => {
    expect(source).not.toContain('t("diagram.branchView")');
    expect(source).not.toContain("MindMapFocusReader");
  });

  test("reuses the architecture shape-library trigger across every diagram kind", () => {
    expect(toolbarSource).toContain("export const DiagramToolbarAddTrigger");
    expect(toolbarSource).toContain("<DropdownMenuTrigger asChild>");
    expect(toolbarSource).toContain('if (event.pointerType === "mouse") onPointerEnter(event);');
    expect(toolbarSource).toContain('<Boxes className="h-4 w-4" />');
    expect(toolbarSource).toContain('{t("diagram.componentLibrary")}');
    expect(source.match(/<DiagramToolbarAddTrigger onPointerEnter=/g)).toHaveLength(2);
  });

  test("keeps a shape menu opened by hover from blocking the rest of the editor", () => {
    // Touch fires pointerenter right before the pointerdown that toggles the
    // menu, and a modal menu hides the back button while it is open.
    expect(toolbarSource).not.toContain("onPointerEnter={onPointerEnter}");
    expect(source.match(/<DropdownMenu modal=\{false\} open=\{open\}/g)).toHaveLength(2);
  });

  test("exposes connection handles on flowcharts and architecture components with safe connection rules", () => {
    expect(source).toContain("const hasPorts = isConnectableDiagram(kind) && node.shape !== \"boundary\"");
    expect(source).toContain("const FLOW_PORT_HIT_RADIUS = 14");
    expect(source).toContain("const FLOW_PORT_DOT_RADIUS = 7");
    expect(source).toContain('selector: "hitArea"');
    expect(source).toContain('className: "edgeever-flow-port-hit-area"');
    expect(source).toContain('className: "edgeever-flow-port-dot"');
    expect(source).toContain('pointerEvents: "all"');
    expect(source).toContain('pointerEvents: "none"');
    expect(globalStyles).toContain('[data-diagram-kind="flowchart"] .x6-widget-selection-box-node');
    expect(globalStyles).toContain("pointer-events: none !important");
    expect(source).toContain("allowPort: isConnectableDiagram(document.kind)");
    expect(source).toContain('allowBlank: document.kind === "flowchart"');
    expect(source).toContain("allowNode: false");
    expect(source).toContain("allowLoop: false");
    expect(source).toContain("allowMulti: false");
    expect(source).toContain("sourceCell.id !== targetCell.id");
    expect(source).toContain("data-diagram-kind={document.kind}");
  });

  test("provides architecture components, boundaries, semantic edges, and editable labels", () => {
    expect(source).toContain('document.kind === "architecture"');
    expect(source).not.toContain('onClick={() => addNode("service")}');
    expect(source).toContain('{ shape: "database", icon: Database');
    expect(source).toContain('{ shape: "boundary", icon: Box');
    expect(source).not.toContain('t("diagram.architectureConnectHint")');
    expect(source).not.toContain('t("diagram.connectHint")');
    expect(source).not.toContain("fitArchitectureBoundaries(graph)");
    expect(source).toContain("computeDiagramLayoutResult");
    expect(source).toContain("parent.addChild(node)");
    expect(source).toContain("updateSelectedEdgeLabel");
    expect(source).toContain('t("diagram.edgeText")');
    expect(source).toContain("architectureNodeVisual");
    expect(source).toContain("architectureEdgeVisual");
    expect(source).toContain("resolveArchitectureSurface");
    expect(globalStyles).toContain('[data-diagram-kind="architecture"] .x6-port-body');
  });

  test("supports manual resizing of architecture components and boundaries while keeping ports accessible", () => {
    expect(source).toContain("new Transform({");
    expect(source).toContain('orthogonal: (node) => node.getData<NodeData>()?.shape === "boundary"');
    expect(source).toContain("clampArchitectureBoundaryRect");
    expect(source).toContain('graph.on("node:resizing"');
    expect(source).toContain('graph.on("node:resized"');
    expect(source).toContain('data-node-editing={nodeEditor ? "true" : undefined}');
    expect(globalStyles).toContain(".x6-widget-transform-resize");
  });

  test("supports manual boundary embedding on drag and explicit boundary assignment in toolbar", () => {
    expect(source).toContain("findArchitectureContainingBoundary");
    expect(source).toContain("clampNodeInsideArchitectureBoundary");
    expect(source).toContain('graph.on("node:change:parent"');
    expect(source).toContain('graph.on("node:embedded"');
    expect(source).toContain("assignSelectedParentBoundary");
    expect(source).toContain('t("diagram.boundaryMembership")');
    expect(source).toContain('t("diagram.detachFromBoundary")');
  });

  test("provides edge style, alignment, custom color, and multi-shape grouping tools in toolbar", () => {
    expect(source).toContain("updateSelectedEdgeStyle");
    expect(source).toContain('t("diagram.edgeKind")');
    expect(source).toContain('t("diagram.edgeBidirectional")');
    expect(source).toContain("alignSelectedNodes");
    expect(source).toContain("distributeSelectedNodes");
    expect(source).toContain("updateSelectedNodesColor");
    expect(source).toContain("ARCHITECTURE_NODE_COLOR_PRESETS");
    expect(source).toContain("groupSelectedNodes");
    expect(source).toContain("ungroupSelectedNodes");
    expect(source).toContain('graph.on("node:change:position"');
  });

  test("organizes architecture resources in a searchable category library", () => {
    expect(source).toContain("ARCHITECTURE_LIBRARY_CATEGORIES");
    expect(source).toContain('onPointerEnter={() => setOpen(true)}');
    expect(source).toContain('t("diagram.componentSearch")');
    expect(source).toContain('labelKey: "diagram.componentCategoryExperience"');
    expect(source).toContain('labelKey: "diagram.componentCategoryServices"');
    expect(source).toContain('labelKey: "diagram.componentCategoryAi"');
    expect(source).toContain('labelKey: "diagram.componentCategoryDatabases"');
    expect(source).toContain('labelKey: "diagram.componentCategoryStorage"');
    expect(source).toContain('labelKey: "diagram.componentCategoryMiddleware"');
    expect(source).toContain('labelKey: "diagram.componentCategoryNetwork"');
    expect(source).toContain('labelKey: "diagram.componentCategorySecurity"');
    expect(source).toContain('labelKey: "diagram.componentCategoryObservability"');
    expect(source).toContain('labelKey: "diagram.componentCategoryExternal"');
    expect(source).toContain('labelKey: "diagram.architectureResources.largeLanguageModel"');
    expect(source).toContain('labelKey: "diagram.architectureResources.vectorDatabase"');
    expect(source).toContain('labelKey: "diagram.architectureResources.aiAgent"');
    expect(source).toContain('labelKey: "diagram.architectureResources.mcpServer"');
    expect(source).toContain("<Collapsible key={category.id} defaultOpen>");
    expect(source).toContain("category.items.filter");
    expect(source).toContain('className="grid grid-cols-7 gap-1 px-1 pb-2"');
    expect(source).toContain('text-xs font-semibold');
    expect(source).not.toContain('{category.items.length}</span>');
    expect(source).toContain('<TooltipContent side="top"');
    expect(source).toContain('aria-label={label}');
    expect(source).toContain('options.label ??');
    expect(source).toContain('resourceIcon: architectureResourceIcon(item)');
    expect(source).toContain('...(data?.resourceIcon ? { resourceIcon: data.resourceIcon } : {})');
    expect(source).toContain('architectureNodeVisual(node.shape, appearance, size, node.resourceIcon, node.color)');
    expect(source).toContain('labelKey: "diagram.architectureResources.gpu"');
    expect(source).toContain('labelKey: "diagram.architectureResources.cpu"');
    expect(source).toContain('labelKey: "diagram.architectureResources.memory"');
    expect(source).toContain("ARCHITECTURE_RESOURCE_ALIASES");
    expect(source).toContain("<ArchitectureIconPicker");
    expect(source).toContain("updateSelectedResourceIcon");
    expect(source).not.toContain('.render({}, null).props.iconNode');
    expect(source).not.toContain('className="line-clamp-2"');
  });

  test("places architecture resources at an explicit canvas position", () => {
    expect(source).toContain('const ARCHITECTURE_LIBRARY_DRAG_TYPE = "application/x-edgeever-architecture-resource"');
    expect(source).toContain('<DropdownMenu modal={false}');
    expect(source).toContain("draggable");
    expect(source).toContain("event.dataTransfer.setData(ARCHITECTURE_LIBRARY_DRAG_TYPE");
    expect(source).toContain('event.dataTransfer.setData("text/plain", icon)');
    expect(source).toContain("if (!nextOpen && draggingRef.current) return");
    expect(source).toContain("onPointerDownOutside={(event) => {");
    expect(source).toContain("onDragOver={handleArchitectureDragOver}");
    expect(source).toContain("onDrop={handleArchitectureDrop}");
    expect(source).toContain("placeArchitectureItem(item, diagramClientToLocalPoint(graph, dropPoint))");
    expect(source).toContain("placeArchitectureItem(pendingArchitectureItem, diagramClientToLocalPoint(graph, placementPoint))");
    expect(source).toContain("point.y - clientBounds.top");
    expect(source).toContain("scroller.clientToLocalPoint(point.x - bounds.left, point.y - bounds.top)");
    expect(source).toContain("clampArchitectureDropClientPoint(");
    expect(source).toContain("ARCHITECTURE_DROP_VIEWPORT_PADDING");
    expect(source).toContain("position: { x: number; y: number }");
    expect(source).toContain("x: options.position.x - authoredSize.width / 2");
    expect(source).toContain("onPick={setPendingArchitectureItem}");
    expect(source).toContain("onPointerDownCapture={handlePendingArchitecturePlacement}");
    expect(source).toContain("ref={canvasSurfaceRef}");
    expect(source).toContain('t("diagram.placeShapeHint"');
  });

  test("does not rebuild the visible diagram after its own autosave", () => {
    expect(source).toContain("incomingSnapshot !== canvasSnapshot");
    expect(source).toContain("setGraphReloadVersion((current) => current + 1)");
    expect(source).toContain("graphReloadVersion, editorInstanceMemoKey, readOnly");
    expect(source).not.toContain("dismissFlowQuickCreate, memo.contentHash, memo.id, readOnly");
  });

  test("opens every diagram insertion library immediately on pointer hover", () => {
    expect(source).toContain("const DiagramInsertMenu = ({");
    expect(source.match(/onPointerEnter=\{\(\) => setOpen\(true\)\}/g)?.length).toBe(2);
    expect(source).toContain('label: t("diagram.addTopic")');
    expect(source).toContain('label: t("diagram.addSiblingTopic")');
    expect(source).toContain('label: t("diagram.addStep")');
    expect(source).toContain('label: t("diagram.addDecision")');
    expect(source).toContain('label: t("diagram.addTerminator")');
  });

  test("shows connection handles only on selected flowchart nodes", () => {
    expect(globalStyles).toContain('.x6-node.edgeever-flow-node-active .edgeever-flow-port-dot');
    expect(globalStyles).toContain('.x6-port-body:hover .edgeever-flow-port-dot');
    expect(globalStyles).not.toContain('.x6-node.x6-node-selected .x6-port-body');
    expect(source).toContain('graph.on("node:selected"');
    expect(source).toContain('setFlowNodePortsActive(graph, node, true)');
    expect(source).toContain('graph.on("node:unselected"');
    expect(source).toContain('setFlowNodePortsActive(graph, node, false)');
    expect(source).toContain('port.style.setProperty("opacity", active ? "1" : "0", "important")');
    expect(source).toContain('port.style.setProperty("pointer-events", active ? "auto" : "none", "important")');
    expect(source).toContain('port.querySelector<SVGElement>(".edgeever-flow-port-dot") ?? port');
    expect(source).toContain('setOnlyFlowNodePortsActive(graph, node)');
    expect(source).toContain('graph.on("blank:click"');
    expect(source).toContain('setOnlyFlowNodePortsActive(graph);');
    expect(globalStyles).toContain("fill: var(--brand-green) !important");
    expect(globalStyles).toContain("pointer-events: none");
    expect(globalStyles).toContain("pointer-events: auto");
    expect(globalStyles).not.toContain('.edgeever-diagram-canvas[data-diagram-kind="flowchart"] .x6-node:hover .x6-port-body');
  });

  test("turns a connection dropped on blank canvas into a connected-node picker", () => {
    expect(source).toContain('graph.on("edge:connected"');
    expect(source).toContain('role="dialog"');
    expect(source).toContain("const FLOW_QUICK_CREATE_WIDTH = 330");
    expect(source).toContain('w-[330px] max-w-[calc(100%-24px)]');
    expect(source).toContain('min-w-0 flex-col gap-1 whitespace-nowrap px-2 text-xs');
    expect(source).toContain('t("diagram.quickCreateTitle")');
    expect(overlaysSource).toContain('onCreateConnectedFlowNode("process")');
    expect(overlaysSource).toContain('onCreateConnectedFlowNode("decision")');
    expect(overlaysSource).toContain('onCreateConnectedFlowNode("terminator")');
    expect(source).toContain("draftEdgeId: edge.id");
    expect(source).toContain("removeFlowDraftEdge");
    expect(source).toContain('addEventListener("pointerdown", handleFlowPointerDown, true)');
    expect(source).toContain('addEventListener("pointerup", handleFlowPointerUp, true)');
    expect(source).toContain("edgeConnectHandledSeq += 1");
    expect(source).toContain("edgeConnectHandledSeq !== seqAtPointerUp");
    expect(source).toContain("setFlowConnectingPortsVisible(graph");
    expect(source).toContain("restoreSelectedFlowPorts()");
    expect(source).toContain("graph.localToClient(point)");
    expect(overlaysSource).toContain("focus({ preventScroll: true })");
    expect(overlaysSource).not.toContain("<Button autoFocus");
    expect(source).toContain("graph.clientToLocal(clientPoint)");
    expect(source).toContain('graph.startBatch("quick-create")');
  });

  test("keeps notebook and tags on the title row above the diagram toolbar", () => {
    const topRow = headerSource.indexOf('cn(MEMO_EDITOR_TOP_ROW_CLASS_NAME, "border-b-0")');
    const metadata = headerSource.indexOf("<MemoEditorMetadataRow");
    const status = headerSource.indexOf("ref={setHeaderStatusCluster}");
    const headerEnd = headerSource.indexOf("</header>");
    const headerTag = paneSource.indexOf("<DiagramEditorHeader");
    const toolbar = paneSource.indexOf("<DiagramToolbar\n");
    expect(topRow).toBeGreaterThan(-1);
    expect(metadata).toBeGreaterThan(topRow);
    expect(status).toBeGreaterThan(metadata);
    expect(headerEnd).toBeGreaterThan(status);
    expect(headerTag).toBeGreaterThan(-1);
    expect(toolbar).toBeGreaterThan(headerTag);
    expect(source).toContain("rowClassName={MEMO_EDITOR_METADATA_ROW_CLASS_NAME}");
    expect(source).toContain("nextTitleStatusClearance");
    expect(source).toContain('cn(MEMO_EDITOR_TOP_ROW_CLASS_NAME, "border-b-0")');
    expect(source).not.toContain("MEMO_EDITOR_TITLE_REGION_CLASS_NAME");
    expect(source.match(/<MemoEditorMetadataRow/g)).toHaveLength(1);
    expect(toolbarSource).toContain("<MemoEditorToolbarRow");
  });

  test("paints diagram chrome from theme tokens instead of literal white", () => {
    expect(source).toContain('className="relative flex h-full min-h-0 min-w-0 bg-card"');
    expect(source).toContain('className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col"');
    expect(source).toContain('className="shrink-0 border-b border-slate-200 bg-card"');
    expect(source).not.toContain("flex-col bg-white");
    expect(source).not.toContain("border-slate-200 bg-white");
  });

  test("repaints the graph when the application appearance changes", () => {
    expect(source).toContain("const { resolvedTheme } = useAppearanceTheme();");
    expect(source).toContain("applyGraphPalette(graph, themeRef.current, document.kind, resolvedTheme, structureRef.current);");
    expect(source).toContain("data-diagram-appearance={resolvedTheme}");
    expect(source).toContain("<MemoEditorHeaderActions");
  });

  test("supports attaching, replacing, pasting, removing, and exporting mind-map node images", () => {
    expect(source).toContain("attachImageToMindMapNode");
    expect(source).toContain("removeImageFromSelectedMindMapNode");
    expect(source).toContain("repository.uploadMemoResource(currentMemo.id, file)");
    expect(source).toContain("resolveDiagramNodeImageHref");
    expect(source).toContain("toDesktopResourceUrl");
    expect(source).toContain("repository.readResource(resourceId)");
    expect(source).toContain("embeddedImageUrls");
    expect(source).toContain('document.kind === "mind-map"');
    expect(source).toContain('diagram.addNodeImage');
    expect(source).toContain('diagram.replaceNodeImage');
    expect(source).toContain('diagram.removeNodeImage');
    expect(source).toContain("allowEmpty: Boolean(mindRole && data?.imageResourceId)");
  });
});
