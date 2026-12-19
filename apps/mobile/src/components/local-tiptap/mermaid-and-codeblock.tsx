import { Graph } from "@antv/x6";
import CodeBlock from "@tiptap/extension-code-block";
import * as Clipboard from "expo-clipboard";
import {
  MIND_MAP_CONNECTOR_NAME,
  attachDiagramReader,
  diagramDocumentToX6Cells,
  mindMapConnector,
  type DiagramDocument,
} from "@edgeever/shared";
import { getMobileEditorCopy, type MobileEditorLocale } from "@edgeever/shared/mobile-editor";
import { useEffect, useRef } from "react";
import type { createMobileDiagramImageBridge } from "../../lib/mobile-diagram-images";
import type { MermaidRendererProps } from "./types";

Graph.registerConnector(MIND_MAP_CONNECTOR_NAME, mindMapConnector, true);

let mermaidRenderSequence = 0;

const getMobileMermaidThemeVariables = (theme: "light" | "dark") => {
  const ink = theme === "dark" ? "#cbd5e1" : "#26384a";
  const surface = theme === "dark" ? "#0f172a" : "#ffffff";
  return {
    background: "transparent",
    primaryColor: surface,
    primaryTextColor: ink,
    primaryBorderColor: ink,
    lineColor: ink,
    textColor: ink,
    mainBkg: surface,
    nodeBorder: ink,
    edgeLabelBackground: surface,
    actorBkg: surface,
    actorBorder: ink,
    actorTextColor: ink,
    signalColor: ink,
    signalTextColor: ink,
  };
};

let mermaidRuntime: Promise<typeof import("mermaid")["default"]> | null = null;

const loadMermaid = () => {
  mermaidRuntime ??= import("mermaid/dist/mermaid.min.js").then(() => {
    const mermaid = (globalThis as typeof globalThis & {
      mermaid?: typeof import("mermaid")["default"];
    }).mermaid;
    if (!mermaid) throw new Error("Mermaid runtime unavailable");
    return mermaid;
  });
  return mermaidRuntime;
};

let mermaidRenderQueue: Promise<unknown> = Promise.resolve();

export const renderMobileMermaid = (source: string, theme: "light" | "dark", htmlLabels = true) => {
  // Mermaid shares its configuration across renders, including different themes.
  const result = mermaidRenderQueue.then(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: "base",
      themeVariables: getMobileMermaidThemeVariables(theme),
      htmlLabels,
      flowchart: { nodeSpacing: 25, rankSpacing: 30, subGraphTitleMargin: { bottom: 12 } },
    });
    return mermaid.render(`edgeever-mobile-mermaid-${++mermaidRenderSequence}`, source);
  });
  mermaidRenderQueue = result.catch(() => undefined);
  return result;
};

const inlineMermaidSvgStyles = (svg: string) => {
  const container = document.createElement("div");
  container.style.cssText = "position:fixed;left:-10000px;top:-10000px;visibility:hidden;";
  container.innerHTML = svg;
  document.body.append(container);

  const root = container.querySelector("svg");
  if (!root) {
    container.remove();
    return svg;
  }

  for (const foreignObject of root.querySelectorAll("foreignObject")) {
    const label = foreignObject.textContent?.replace(/\s+/g, " ").trim();
    if (!label) {
      foreignObject.remove();
      continue;
    }
    const x = Number.parseFloat(foreignObject.getAttribute("x") ?? "0");
    const y = Number.parseFloat(foreignObject.getAttribute("y") ?? "0");
    const width = Number.parseFloat(foreignObject.getAttribute("width") ?? "0");
    const height = Number.parseFloat(foreignObject.getAttribute("height") ?? "0");
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", String(x + width / 2));
    text.setAttribute("y", String(y + height / 2));
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("dominant-baseline", "central");
    text.setAttribute("font-size", "16px");
    text.textContent = label;
    foreignObject.replaceWith(text);
  }

  const properties = [
    "color",
    "fill",
    "fill-opacity",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "opacity",
    "stroke",
    "stroke-dasharray",
    "stroke-dashoffset",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-opacity",
    "stroke-width",
    "text-anchor",
  ] as const;

  for (const element of root.querySelectorAll<SVGElement>("*")) {
    const computed = getComputedStyle(element);
    for (const property of properties) {
      const value = computed.getPropertyValue(property);
      if (value) {
        element.setAttribute(property, value);
      }
    }
  }

  const serialized = new XMLSerializer().serializeToString(root);
  container.remove();
  return serialized;
};

export const MermaidRenderRuntime = (props: MermaidRendererProps) => {
  useEffect(() => {
    let cancelled = false;

    const renderDiagrams = async () => {
      let sources: string[] = [];
      try {
        const parsed = JSON.parse(props.diagramsJson) as unknown;
        sources = Array.isArray(parsed)
          ? parsed.filter((source): source is string => typeof source === "string" && source.trim().length > 0)
          : [];
      } catch {
        sources = [];
      }

      const results: Array<{ source: string; svg: string | null }> = [];
      for (const source of sources) {
        if (cancelled) return;
        try {
          const { svg } = await renderMobileMermaid(source, props.theme, false);
          results.push({ source, svg: inlineMermaidSvgStyles(svg) });
        } catch {
          results.push({ source, svg: null });
        }
      }

      if (!cancelled) {
        await props.onRendered(JSON.stringify(results));
      }
    };

    void renderDiagrams().catch(() => {
      if (!cancelled) {
        void props.onRendered("[]");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [props.diagramsJson, props.onRendered, props.theme]);

  return null;
};

export const ReadOnlyX6Diagram = ({
  diagram,
  images,
  locale,
  previewImageLabel,
  theme,
}: {
  diagram: DiagramDocument;
  images: ReturnType<typeof createMobileDiagramImageBridge>;
  locale: MobileEditorLocale;
  previewImageLabel?: string;
  theme: "light" | "dark";
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const interactiveImages = Boolean(images.preview && diagram.kind === "mind-map" && diagram.nodes.some((node) => node.imageResourceId));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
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
    const cells = diagramDocumentToX6Cells(diagram, theme, {
      resolveResourceUrl: images.resolveResourceUrl,
      previewImageLabel: images.preview ? previewImageLabel : undefined,
    });
    const graph = new Graph({
      container,
      // The empty mount node can report 0 before X6 assigns its own inline size.
      // Measure the stable parent instead so the graph never locks itself to 1px.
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

    const loading = new AbortController();
    void images.hydrate(diagram, (id, href) => {
      graph.getCellById(id)?.attr({ nodeImage: { href, xlinkHref: href } });
    }, loading.signal);
    const reader = attachDiagramReader(graph, container, {
      ...diagram,
      nodes: diagram.nodes.map((node, index) => ({ ...node, width: cells.nodes[index].width, height: cells.nodes[index].height })),
    }, locale, theme === "dark", images.preview);
    const fit = () => reader.resize(measureWidth(), Math.max(1, container.clientHeight));
    const frame = window.requestAnimationFrame(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(parent ?? container);
    return () => {
      loading.abort();
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      reader.dispose();
      graph.dispose();
    };
  }, [diagram, images, theme, locale, previewImageLabel]);

  const title = diagram.kind === "mind-map"
    ? getMobileEditorCopy(locale).diagram.mindMap
    : diagram.kind === "architecture"
      ? getMobileEditorCopy(locale).diagram.architecture
      : getMobileEditorCopy(locale).diagram.flowchart;
  return (
    <section className="edgeever-x6-document">
      <div aria-label={title} className="edgeever-x6-diagram" key={diagram.kind} ref={containerRef} role={interactiveImages ? "group" : "img"} />
    </section>
  );
};

export const createMobileCodeBlockExtension = (
  locale: MobileEditorLocale,
  theme: "light" | "dark",
  hideCopyForVisualDiagram = false,
) => CodeBlock.extend({
  addNodeView() {
    return ({ node }) => {
      const wrapper = document.createElement("div");
      const preview = document.createElement("div");
      const message = document.createElement("p");
      const svgContainer = document.createElement("div");
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      const copyButton = document.createElement("button");
      let copyResetTimer: number | null = null;
      preview.contentEditable = "false";
      preview.className = "edgeever-mermaid-preview";
      preview.tabIndex = 0;
      preview.setAttribute("role", "button");
      preview.addEventListener("click", () => wrapper.classList.toggle("is-source-visible"));
      preview.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          wrapper.classList.toggle("is-source-visible");
        }
      });
      message.className = "edgeever-mermaid-message";
      svgContainer.className = "edgeever-mermaid-svg";
      svgContainer.setAttribute("role", "img");
      svgContainer.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.mermaidPreview);
      copyButton.type = "button";
      copyButton.className = "edgeever-code-copy-button";
      copyButton.contentEditable = "false";
      copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copy);
      copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copy;
      copyButton.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      copyButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void Clipboard.setStringAsync(currentNode.textContent).then(() => {
          copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copied;
          copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copied);
          if (copyResetTimer !== null) window.clearTimeout(copyResetTimer);
          copyResetTimer = window.setTimeout(() => {
            copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copy;
            copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copy);
            copyResetTimer = null;
          }, 1800);
        }).catch(() => {
          copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copyFailed;
          copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copyFailed);
          if (copyResetTimer !== null) window.clearTimeout(copyResetTimer);
          copyResetTimer = window.setTimeout(() => {
            copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copy;
            copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copy);
            copyResetTimer = null;
          }, 1800);
        });
      });
      pre.append(code);
      wrapper.append(...(hideCopyForVisualDiagram ? [preview, pre] : [copyButton, preview, pre]));

      let currentNode = node;
      let renderTimer: number | null = null;
      let renderRequest = 0;

      const clearRender = () => {
        renderRequest += 1;
        if (renderTimer !== null) {
          window.clearTimeout(renderTimer);
          renderTimer = null;
        }
      };

      const renderNode = () => {
        clearRender();
        const language = typeof currentNode.attrs.language === "string"
          ? currentNode.attrs.language.toLowerCase()
          : "plaintext";
        const isMermaid = language === "mermaid";
        wrapper.className = isMermaid ? "edgeever-mermaid-code-block" : "edgeever-code-block";
        wrapper.dataset.language = language;
        preview.hidden = !isMermaid;
        code.setAttribute("aria-label", isMermaid
          ? getMobileEditorCopy(locale).codeBlock.mermaidSource
          : getMobileEditorCopy(locale).codeBlock.codeSource);
        if (!isMermaid) {
          preview.replaceChildren();
          return;
        }

        const source = currentNode.textContent.trim();
        if (!source) {
          message.className = "edgeever-mermaid-message";
          message.textContent = getMobileEditorCopy(locale).codeBlock.mermaidEmpty;
          preview.replaceChildren(message);
          return;
        }

        const activeRequest = renderRequest;
        renderTimer = window.setTimeout(() => {
          message.className = "edgeever-mermaid-message";
          message.textContent = getMobileEditorCopy(locale).codeBlock.rendering;
          preview.replaceChildren(message);
          void renderMobileMermaid(source, theme)
            .then(({ svg }) => {
              if (activeRequest !== renderRequest) {
                return;
              }
              svgContainer.innerHTML = svg;
              const renderedSvg = svgContainer.querySelector("svg");
              const viewBox = renderedSvg?.viewBox.baseVal;
              if (renderedSvg && viewBox && viewBox.width > 0 && viewBox.height > 0) {
                renderedSvg.style.width = `${Math.ceil(viewBox.width)}px`;
                renderedSvg.style.height = `${Math.ceil(viewBox.height)}px`;
                renderedSvg.style.maxWidth = "none";
              }
              preview.replaceChildren(svgContainer);
            })
            .catch(() => {
              if (activeRequest !== renderRequest) {
                return;
              }
              message.className = "edgeever-mermaid-error";
              message.textContent = getMobileEditorCopy(locale).codeBlock.renderFailed;
              preview.replaceChildren(message);
            });
        }, 300);
      };

      renderNode();
      return {
        dom: wrapper,
        contentDOM: code,
        update: (updatedNode) => {
          if (updatedNode.type !== currentNode.type) {
            return false;
          }
          currentNode = updatedNode;
          renderNode();
          return true;
        },
        destroy: () => {
          clearRender();
          if (copyResetTimer !== null) window.clearTimeout(copyResetTimer);
        },
      };
    };
  },
});
