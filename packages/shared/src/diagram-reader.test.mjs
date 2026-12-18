import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import {
  DIAGRAM_READER_MIN_SCALE,
  DIAGRAM_READER_SIGNIFICANT_RESIZE_MIN_PX,
  attachDiagramReader,
  diagramReaderContentBox,
  diagramReaderFocusNode,
  diagramReaderFocusTranslate,
  diagramReaderOpeningMode,
  diagramReaderPinchScale,
  isSignificantDiagramResize,
} from "./diagram-reader.ts";

const makeGraph = (fitScale = 0.2) => {
  const state = {
    scale: 1,
    tx: 0,
    ty: 0,
    width: 0,
    height: 0,
    fitScale,
    fitCalls: 0,
    centerCalls: 0,
    panning: true,
    zoomCalls: [],
  };
  const events = new Map();
  const graph = {
    resize(width, height) {
      state.width = width;
      state.height = height;
      return graph;
    },
    scale() {
      return { sx: state.scale, sy: state.scale };
    },
    zoomTo(scale) {
      state.scale = scale;
      state.zoomCalls.push(scale);
      return graph;
    },
    zoomToFit() {
      state.scale = state.fitScale;
      state.fitCalls += 1;
      return graph;
    },
    centerContent() {
      state.centerCalls += 1;
      return graph;
    },
    translate(x, y) {
      if (x === undefined) return { tx: state.tx, ty: state.ty };
      state.tx = x;
      state.ty = y;
      return graph;
    },
    on(event, callback) {
      const callbacks = events.get(event) ?? new Set();
      callbacks.add(callback);
      events.set(event, callbacks);
      return graph;
    },
    off(event, callback) {
      events.get(event)?.delete(callback);
      return graph;
    },
    disablePanning() {
      state.panning = false;
      return graph;
    },
    enablePanning() {
      state.panning = true;
      return graph;
    },
  };
  return { graph, state, events };
};

const makeContainer = () => {
  const hostClasses = new Set();
  const addedListeners = [];
  const removedListeners = [];
  const container = {
    clientHeight: 480,
    dataset: {},
    parentElement: {
      classList: {
        add(name) { hostClasses.add(name); },
        remove(name) { hostClasses.delete(name); },
      },
    },
    addEventListener(type, listener, options) {
      addedListeners.push({ type, listener, capture: typeof options === "boolean" ? options : Boolean(options?.capture) });
    },
    removeEventListener(type, listener, options) {
      removedListeners.push({ type, listener, capture: typeof options === "boolean" ? options : Boolean(options?.capture) });
    },
  };
  return { container, hostClasses, addedListeners, removedListeners };
};

const mindMap = {
  kind: "mind-map",
  nodes: [
    { id: "root", label: "核心", x: 400, y: 300, width: 120, height: 46 },
    { id: "left", label: "左支", x: 40, y: 80, width: 96, height: 36, parentId: "root" },
    { id: "right", label: "右支", x: 760, y: 520, width: 96, height: 36, parentId: "root" },
  ],
  edges: [
    { id: "e1", source: "root", target: "left" },
    { id: "e2", source: "root", target: "right" },
  ],
};

const flowchart = {
  kind: "flowchart",
  nodes: [
    { id: "start", label: "开始", x: 80, y: 0, width: 100, height: 40, shape: "terminator" },
    { id: "end", label: "结束", x: 80, y: 1600, width: 100, height: 40, shape: "terminator" },
  ],
  edges: [{ id: "e", source: "start", target: "end" }],
};

const architecture = {
  kind: "architecture",
  nodes: [
    { id: "system", label: "系统", x: 0, y: 0, width: 500, height: 300, shape: "boundary" },
    { id: "api", label: "API", x: 240, y: 40, width: 156, height: 64, shape: "service" },
    { id: "web", label: "Web", x: 40, y: 40, width: 156, height: 64, shape: "frontend" },
  ],
  edges: [{ id: "e", source: "web", target: "api" }],
};

describe("diagram reader opening view", () => {
  test("keeps compact diagrams fitted and refuses to open large maps as postage stamps", () => {
    expect(diagramReaderOpeningMode(1)).toBe("fit");
    expect(diagramReaderOpeningMode(0.9)).toBe("fit");
    expect(diagramReaderOpeningMode(0.18)).toBe("read");
    expect(diagramReaderOpeningMode(DIAGRAM_READER_MIN_SCALE)).toBe("fit");
    expect(diagramReaderOpeningMode(DIAGRAM_READER_MIN_SCALE - 0.01)).toBe("read");
  });

  test("focuses the mind-map root, flowchart start, and leftmost architecture component", () => {
    expect(diagramReaderFocusNode(mindMap)?.id).toBe("root");
    expect(diagramReaderFocusNode(flowchart)?.id).toBe("start");
    expect(diagramReaderFocusNode(architecture)?.id).toBe("web");
  });

  test("centers a mind map on the root and pins a flowchart to the top of the canvas", () => {
    const viewport = { width: 390, height: 520 };
    const mind = diagramReaderFocusTranslate(mindMap.nodes[0], viewport, "mind-map", 1);
    expect(mind.tx).toBe(390 / 2 - (400 + 120 / 2));
    expect(mind.ty).toBe(520 / 2 - (300 + 46 / 2));
    const flow = diagramReaderFocusTranslate(flowchart.nodes[0], viewport, "flowchart", 1);
    expect(flow.tx).toBe(390 / 2 - (80 + 100 / 2));
    expect(flow.ty).toBe(32);
  });

  test("scales a pinch around the starting zoom without jumping past the clamps", () => {
    expect(diagramReaderPinchScale(1, 100, 200)).toBe(2);
    expect(diagramReaderPinchScale(1, 100, 50)).toBe(0.5);
    expect(diagramReaderPinchScale(1, 100, 800)).toBe(2.5);
    expect(diagramReaderPinchScale(0.2, 100, 10)).toBe(0.1);
    expect(diagramReaderPinchScale(1, 4, 40)).toBe(1);
  });

  test("opens large diagrams at reading size and keeps Fit as a true overview", () => {
    const source = readFileSync(new URL("./diagram-reader.ts", import.meta.url), "utf8");
    expect(source).toContain("if (diagramReaderOpeningMode(graph.scale().sx) === \"read\") read()");
    expect(source).toContain("graph.on(\"node:click\", onNodeFocus)");
    expect(source).not.toContain("edgeever-diagram-reader-controls");
    expect(source).not.toContain("适应画布");
    expect(source).not.toContain("从中心阅读");
    expect(source).not.toContain("if (diagram.kind === 'flowchart' && graph.scale().sx < FLOWCHART_READABLE_MIN_SCALE) read()");
  });

  test("re-fits only on significant container size changes", () => {
    expect(DIAGRAM_READER_SIGNIFICANT_RESIZE_MIN_PX).toBe(72);
    expect(isSignificantDiagramResize(800, 600, 860, 600)).toBe(false);
    expect(isSignificantDiagramResize(800, 600, 900, 600)).toBe(true);
    expect(isSignificantDiagramResize(800, 600, 800, 700)).toBe(true);
    expect(isSignificantDiagramResize(0, 0, 10, 10)).toBe(true);
  });
});

describe("diagram reader controls and resize behavior", () => {
  test("opens a large diagram in read mode and exposes fit, read, and manual zoom actions", () => {
    const { graph, state } = makeGraph(0.2);
    const { container } = makeContainer();
    const reader = attachDiagramReader(graph, container, mindMap, "en", false);
    const states = [];
    const unsubscribe = reader.subscribe((next) => states.push(next));

    reader.resize(800, 480);
    expect(states.at(-1)).toMatchObject({ mode: "read", scale: 1 });
    expect(state.panning).toBe(true);
    expect(container.dataset.scale).toBe("100");

    reader.fit();
    expect(reader.getState()).toMatchObject({ mode: "fit", scale: 0.2 });
    expect(state.fitCalls).toBe(2);

    reader.read();
    expect(reader.getState()).toMatchObject({ mode: "read", scale: 1 });

    reader.setMode("manual");
    reader.zoomBy(1.2);
    expect(reader.getState()).toMatchObject({ mode: "manual", scale: 1.2 });
    reader.zoomBy(10);
    expect(reader.getState()).toMatchObject({ mode: "manual", scale: 2.5 });
    reader.zoomBy(0.001);
    expect(reader.getState()).toMatchObject({ mode: "manual", scale: 0.1 });

    const count = states.length;
    unsubscribe();
    reader.fit();
    expect(states.length).toBe(count);
    reader.dispose();
  });

  test("reapplies the current fit or read mode after a significant resize", () => {
    const { graph, state } = makeGraph(0.2);
    const { container } = makeContainer();
    const reader = attachDiagramReader(graph, container, mindMap, "en", false);
    reader.resize(800, 480);

    state.fitScale = 0.4;
    reader.fit();
    state.fitScale = 0.3;
    reader.resize(1000, 480);
    expect(reader.getState()).toMatchObject({ mode: "fit", scale: 0.3 });

    reader.read();
    reader.resize(1200, 480);
    expect(reader.getState()).toMatchObject({ mode: "read", scale: 1 });
    reader.dispose();
  });

  test("reports whether the current view hides part of the diagram", () => {
    expect(diagramReaderContentBox(mindMap)).toEqual({ x: 40, y: 80, width: 816, height: 476 });
    expect(diagramReaderContentBox({ kind: "mind-map", nodes: [], edges: [] })).toBeUndefined();

    const { graph, state } = makeGraph(0.2);
    const { container } = makeContainer();
    const reader = attachDiagramReader(graph, container, mindMap, "en", false);
    reader.resize(800, 480);
    expect(reader.getState().clipped).toBe(true);
    // The stub graph does not re-center on fit, so park the content inside the viewport first.
    state.tx = 0;
    state.ty = 0;
    reader.fit();
    expect(reader.getState().clipped).toBe(false);
    reader.dispose();
  });

  test("keeps manual mode centered on a significant resize and only repositions on a small resize", () => {
    const { graph, state } = makeGraph(0.2);
    const { container } = makeContainer();
    const reader = attachDiagramReader(graph, container, mindMap, "en", false);
    reader.resize(800, 480);
    state.scale = 1.2;
    state.tx = -200;
    state.ty = -100;
    reader.setMode("manual");

    const beforeCenter = {
      x: (800 / 2 - (-200)) / 1.2,
      y: (480 / 2 - (-100)) / 1.2,
    };
    reader.resize(1000, 600);
    expect(state.scale).toBe(1.2);
    expect(state.tx).toBeCloseTo(1000 / 2 - beforeCenter.x * 1.2, 5);
    expect(state.ty).toBeCloseTo(600 / 2 - beforeCenter.y * 1.2, 5);

    const beforeSmall = { ...state };
    reader.resize(1020, 600);
    expect(state.scale).toBe(beforeSmall.scale);
    expect(state.tx).toBeCloseTo(beforeSmall.tx + 10, 5);
    expect(state.ty).toBeCloseTo(beforeSmall.ty, 5);
    reader.dispose();
  });

  test("cleans up listeners, host classes, and graph handlers on dispose", () => {
    const { graph, state, events } = makeGraph(0.5);
    const { container, hostClasses, addedListeners, removedListeners } = makeContainer();
    const reader = attachDiagramReader(graph, container, mindMap, "en", false);
    expect(hostClasses.has("edgeever-diagram-reader-host")).toBe(true);
    expect(events.get("scale")?.size).toBe(1);
    expect(events.get("node:click")?.size).toBe(1);
    expect(addedListeners.length).toBeGreaterThan(0);

    reader.dispose();
    expect(hostClasses.has("edgeever-diagram-reader-host")).toBe(false);
    expect(events.get("scale")?.size).toBe(0);
    expect(events.get("node:click")?.size).toBe(0);
    expect(removedListeners.length).toBe(addedListeners.length);
    expect(container.dataset.scale).toBeUndefined();
    expect(state.panning).toBe(true);
  });
});
