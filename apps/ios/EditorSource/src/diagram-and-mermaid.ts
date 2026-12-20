import { Graph } from "@antv/x6";
import mermaid from "mermaid";
import {
  attachDiagramReader,
  diagramDocumentToX6Cells,
  type DiagramDocument,
} from "@edgeever/shared";
import type { MobileEditorLocale } from "@edgeever/shared/mobile-editor";

export async function renderMermaidBlocks(root: HTMLElement, theme: "light" | "dark") {
  const codeBlocks = Array.from(root.querySelectorAll("pre code.language-mermaid, pre code[class*='mermaid']"));
  // Also treat fenced mermaid paragraphs produced as codeBlock with language attr via data
  const preBlocks = Array.from(root.querySelectorAll("pre")).filter((pre) => {
    const text = pre.textContent || "";
    return pre.querySelector("code") && /^(graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|journey|gantt|pie|mindmap|flowchart)/m.test(text.trim());
  });

  const targets = new Set([...codeBlocks.map((c) => c.parentElement!).filter(Boolean), ...preBlocks]);
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: theme === "dark" ? "dark" : "default",
    flowchart: { nodeSpacing: 25, rankSpacing: 30 },
  });

  let i = 0;
  for (const pre of targets) {
    const source = (pre.textContent || "").trim();
    if (!source) continue;
    try {
      const id = `mmd-${Date.now()}-${i++}`;
      const { svg } = await mermaid.render(id, source);
      const wrap = document.createElement("div");
      wrap.className = "edgeever-mermaid";
      wrap.innerHTML = svg;
      const renderedSvg = wrap.querySelector("svg");
      const viewBox = renderedSvg?.viewBox.baseVal;
      if (renderedSvg && viewBox && viewBox.width > 0 && viewBox.height > 0) {
        renderedSvg.style.width = `${Math.ceil(viewBox.width)}px`;
        renderedSvg.style.height = `${Math.ceil(viewBox.height)}px`;
        renderedSvg.style.maxWidth = "none";
      }
      pre.replaceWith(wrap);
    } catch {
      // leave code block as-is
    }
  }
}

export function createViewerDiagramController(
  editorEl: HTMLElement,
  getLocale: () => MobileEditorLocale,
) {
  let viewerDiagramReader: ReturnType<typeof attachDiagramReader> | null = null;
  let viewerDiagramFrame: number | null = null;
  let viewerDiagram: DiagramDocument | null = null;
  let viewerDiagramGraph: Graph | null = null;
  let viewerDiagramObserver: ResizeObserver | null = null;
  let viewerDiagramContainer: HTMLElement | null = null;

  const clear = () => {
    if (viewerDiagramFrame !== null) cancelAnimationFrame(viewerDiagramFrame);
    viewerDiagramFrame = null;
    viewerDiagramReader?.dispose();
    viewerDiagramReader = null;
    viewerDiagramObserver?.disconnect();
    viewerDiagramObserver = null;
    viewerDiagramGraph?.dispose();
    viewerDiagramGraph = null;
    viewerDiagramContainer?.remove();
    viewerDiagramContainer = null;
    editorEl.querySelector<HTMLElement>(".ProseMirror")?.removeAttribute("hidden");
  };

  const render = (root: HTMLElement, diagram: DiagramDocument, theme: "light" | "dark") => {
    clear();
    const proseMirror = root.querySelector<HTMLElement>(".ProseMirror");
    if (!proseMirror) return false;
    const cells = diagramDocumentToX6Cells(diagram, theme);
    const container = document.createElement("div");
    container.className = "edgeever-x6-diagram";
    container.setAttribute("role", "img");
    container.setAttribute(
      "aria-label",
      diagram.kind === "mind-map" ? "思维导图" : diagram.kind === "architecture" ? "架构图" : "流程图",
    );
    // Keep TipTap's managed DOM intact. Replacing a node inside ProseMirror makes
    // the next setContent call unreliable when SwiftUI reuses this WKWebView.
    proseMirror.hidden = true;
    root.append(container);
    const parent = container.parentElement;
    const measureWidth = () => {
      if (!parent) return Math.max(1, container.clientWidth);
      const style = getComputedStyle(parent);
      const containerStyle = getComputedStyle(container);
      const horizontalPadding = Number.parseFloat(style.paddingLeft || "0")
        + Number.parseFloat(style.paddingRight || "0");
      const horizontalMargin = Number.parseFloat(containerStyle.marginLeft || "0")
        + Number.parseFloat(containerStyle.marginRight || "0");
      return Math.max(1, parent.clientWidth - horizontalPadding - horizontalMargin);
    };
    const graph = new Graph({
      container,
      // The replacement node is empty at mount time and can briefly report 0.
      // Anchor sizing to its stable parent so X6 cannot persist a 1px canvas.
      width: measureWidth(),
      height: Math.max(1, container.clientHeight),
      background: { color: cells.canvas },
      grid: false,
      interacting: false,
      panning: { enabled: true },
      mousewheel: { enabled: true, minScale: 0.1, maxScale: 2.5 },
    });
    graph.addNodes(cells.nodes);
    graph.addEdges(cells.edges);
    const reader = attachDiagramReader(
      graph,
      container,
      {
        ...diagram,
        nodes: diagram.nodes.map((node, index) => ({
          ...node,
          width: cells.nodes[index].width,
          height: cells.nodes[index].height,
        })),
      },
      getLocale(),
      theme === "dark",
    );
    viewerDiagramReader = reader;
    const fit = () => reader.resize(measureWidth(), Math.max(1, container.clientHeight));
    viewerDiagramFrame = requestAnimationFrame(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(parent ?? container);
    viewerDiagramGraph = graph;
    viewerDiagramObserver = observer;
    viewerDiagramContainer = container;
    return true;
  };

  return {
    getDiagram: () => viewerDiagram,
    setDiagram: (diagram: DiagramDocument | null) => {
      viewerDiagram = diagram;
    },
    clear,
    render,
  };
}
