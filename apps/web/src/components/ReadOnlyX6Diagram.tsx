import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DiagramImagePreview, type DiagramImage } from "./DiagramImagePreview";
import { Button } from "./ui/button";
import { ButtonTooltip } from "./ui/button-tooltip";
import { Graph } from "@antv/x6";
import {
  attachDiagramReader,
  DIAGRAM_CANVAS_DARK,
  DIAGRAM_CANVAS_LIGHT,
  diagramDocumentToX6Cells,
  MIND_MAP_CONNECTOR_NAME,
  mindMapConnector,
  type DiagramDocument,
} from "@edgeever/shared";
import type { SupportedLocale } from "@edgeever/shared/i18n/locales";

Graph.registerConnector(MIND_MAP_CONNECTOR_NAME, mindMapConnector, true);

export const ReadOnlyX6Diagram = ({
  diagram,
  locale,
  theme,
  controls = false,
  resourceBasePath,
}: {
  diagram: DiagramDocument;
  locale: SupportedLocale;
  theme: "light" | "dark";
  controls?: boolean;
  resourceBasePath?: string;
}) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Graph | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [imagePreview, setImagePreview] = useState<DiagramImage | null>(null);
  const previewImageLabel = t("editor.previewImage");
  useEffect(() => {
    if (!fullscreen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [fullscreen]);
  useEffect(() => {
    if (!fullscreen || imagePreview) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setFullscreen(false); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [fullscreen, imagePreview]);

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
    const normalizedResourceBasePath = resourceBasePath?.replace(/\/+$/, "");
    setImagePreview(null);
    const resolveResourceUrl = normalizedResourceBasePath
      ? (resourceId: string) => `${normalizedResourceBasePath}/${encodeURIComponent(resourceId)}/blob`
      : undefined;
    const cells = diagramDocumentToX6Cells(diagram, theme, {
      // An incomplete public share must not fall back to private /api/v1 resources.
      resolveResourceUrl: resolveResourceUrl ?? (() => ""),
      previewImageLabel: resolveResourceUrl ? previewImageLabel : undefined,
    });
    const graph = new Graph({
      container,
      width: measureWidth(),
      height: Math.max(1, container.clientHeight),
      grid: (diagram.kind === "architecture" || diagram.kind === "flowchart") ? {
        size: 20,
        visible: true,
        type: "dot",
        args: {
          color: theme === "dark" ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.08)",
          thickness: 1.2,
        },
      } : false,
      interacting: false,
      panning: { enabled: true },
      mousewheel: { enabled: true, minScale: 0.1, maxScale: 2.5 },
    });
    graphRef.current = graph;
    graph.addNodes(cells.nodes);
    graph.addEdges(cells.edges);
    const sized = {
      ...diagram,
      nodes: diagram.nodes.map((node, index) => ({
        ...node,
        width: cells.nodes[index].width,
        height: cells.nodes[index].height,
      })),
    };
    const reader = attachDiagramReader(graph, container, sized, locale, theme === "dark", resolveResourceUrl
      ? (id, alt) => setImagePreview({ src: resolveResourceUrl(id), alt })
      : undefined);
    const fit = () => reader.resize(measureWidth(), Math.max(1, container.clientHeight));
    const frame = window.requestAnimationFrame(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(parent ?? container);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      reader.dispose();
      graph.dispose();
      graphRef.current = null;
    };
  }, [diagram, locale, previewImageLabel, resourceBasePath, theme]);

  return (
    <section className={`edgeever-x6-document${fullscreen ? " edgeever-x6-fullscreen" : ""}`}>
      <style>{`
        .edgeever-x6-document, .edgeever-diagram-reader-host {
          display: flex;
          flex-direction: column;
          min-height: min(78vh, 760px);
          height: min(78vh, 760px);
          padding: 8px 12px 16px;
        }
        .edgeever-diagram-reader-controls { flex: 0 0 auto; }
        .edgeever-x6-document.edgeever-x6-fullscreen {
          position: fixed; inset: 0; z-index: 60; height: 100dvh; min-height: 100dvh;
          background: ${theme === "dark" ? DIAGRAM_CANVAS_DARK : DIAGRAM_CANVAS_LIGHT};
        }
        .edgeever-x6-diagram {
          flex: 1 1 auto;
          width: 100%;
          height: auto;
          min-height: 240px;
          overflow: hidden;
          border: 1px solid ${theme === "dark" ? "#26382f" : "#e3ece7"};
          border-radius: 14px;
          background: ${theme === "dark" ? DIAGRAM_CANVAS_DARK : DIAGRAM_CANVAS_LIGHT};
          touch-action: none;
        }
        .edgeever-x6-diagram .x6-graph-svg { overflow: hidden; }
        .edgeever-x6-diagram .x6-node { cursor: pointer; }
      `}</style>
      {controls && <div className="flex shrink-0 justify-end gap-2 pb-2">
        <ButtonTooltip title={t("notebookSite.fit")}><Button variant="outline" size="sm" onClick={() => { graphRef.current?.zoomToFit({ maxScale: 1, padding: 28 }); graphRef.current?.centerContent(); }}>{t("notebookSite.fit")}</Button></ButtonTooltip>
        <ButtonTooltip title={t(fullscreen ? "notebookSite.exitFullscreen" : "notebookSite.fullscreen")}><Button variant="outline" size="sm" aria-pressed={fullscreen} onClick={() => setFullscreen((value) => !value)}>{t(fullscreen ? "notebookSite.exitFullscreen" : "notebookSite.fullscreen")}</Button></ButtonTooltip>
      </div>}
      <div
        aria-label={diagram.kind === "mind-map" ? t("diagram.mindMap") : diagram.kind === "architecture" ? t("diagram.architecture") : t("diagram.flowchart")}
        className="edgeever-x6-diagram"
        data-diagram-kind={diagram.kind}
        key={diagram.kind}
        ref={containerRef}
        role={resourceBasePath && diagram.nodes.some((node) => node.imageResourceId) ? "group" : "img"}
      />
      {imagePreview && <DiagramImagePreview image={imagePreview} onClose={() => setImagePreview(null)} />}
    </section>
  );
};

export default ReadOnlyX6Diagram;
