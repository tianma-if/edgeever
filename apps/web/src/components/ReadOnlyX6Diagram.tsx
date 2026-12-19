import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Minimize2, Scan, ZoomIn, ZoomOut } from "lucide-react";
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
  const readerRef = useRef<ReturnType<typeof attachDiagramReader> | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [readerMode, setReaderMode] = useState<"fit" | "read" | "manual">("fit");
  const [zoomPercent, setZoomPercent] = useState(100);
  const [clipped, setClipped] = useState(false);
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
    readerRef.current = reader;
    const unsubscribe = reader.subscribe((next) => {
      setReaderMode(next.mode);
      setZoomPercent(Math.round(next.scale * 100));
      setClipped(next.clipped);
    });
    const fit = () => reader.resize(measureWidth(), Math.max(1, container.clientHeight));
    const frame = window.requestAnimationFrame(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(parent ?? container);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      unsubscribe();
      if (readerRef.current === reader) readerRef.current = null;
      reader.dispose();
      graph.dispose();
      graphRef.current = null;
    };
  }, [diagram, locale, previewImageLabel, resourceBasePath, theme]);

  return (
    <section
      className={`edgeever-x6-document${fullscreen ? " edgeever-x6-fullscreen" : ""}`}
      data-diagram-theme={theme}
      style={{ "--diagram-canvas": theme === "dark" ? DIAGRAM_CANVAS_DARK : DIAGRAM_CANVAS_LIGHT } as CSSProperties}
    >
      {controls && (
        <div className="edgeever-diagram-reader-controls" role="toolbar" aria-label={t("diagram.toolbar")}>
          <div className="edgeever-diagram-control-group" role="group" aria-label={t("diagram.canvasView")}>
            <Button
              type="button"
              variant={readerMode === "read" ? "solid" : "ghost"}
              size="sm"
              className="h-8 min-w-11 px-2"
              aria-pressed={readerMode === "read"}
              onClick={() => readerRef.current?.setMode("read")}
            >
              {t("diagram.readableView")}
            </Button>
            <Button
              type="button"
              variant={readerMode === "fit" ? "solid" : "ghost"}
              size="sm"
              className="h-8 min-w-11 px-2"
              aria-pressed={readerMode === "fit"}
              onClick={() => readerRef.current?.setMode("fit")}
            >
              {t("diagram.overviewView")}
            </Button>
          </div>
          <div className="edgeever-diagram-control-group">
            <span className="edgeever-diagram-zoom-label" aria-label={t("diagram.zoomPercent")} aria-live="polite">
              {zoomPercent}%
            </span>
            <ButtonTooltip title={t("diagram.zoomOut")}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("diagram.zoomOut")}
                onClick={() => readerRef.current?.zoomBy(1 / 1.2)}
              >
                <ZoomOut className="size-4" aria-hidden="true" />
              </Button>
            </ButtonTooltip>
            <ButtonTooltip title={t("diagram.zoomIn")}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("diagram.zoomIn")}
                onClick={() => readerRef.current?.zoomBy(1.2)}
              >
                <ZoomIn className="size-4" aria-hidden="true" />
              </Button>
            </ButtonTooltip>
            <ButtonTooltip title={t(fullscreen ? "notebookSite.exitFullscreen" : "notebookSite.fullscreen")}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t(fullscreen ? "notebookSite.exitFullscreen" : "notebookSite.fullscreen")}
                aria-pressed={fullscreen}
                onClick={() => setFullscreen((value) => !value)}
              >
                {fullscreen
                  ? <Minimize2 className="size-4" aria-hidden="true" />
                  : <Scan className="size-4" aria-hidden="true" />}
              </Button>
            </ButtonTooltip>
          </div>
        </div>
      )}
      <div className="edgeever-x6-canvas-frame">
        <div
          aria-label={diagram.kind === "mind-map" ? t("diagram.mindMap") : diagram.kind === "architecture" ? t("diagram.architecture") : t("diagram.flowchart")}
          className="edgeever-x6-diagram"
          data-diagram-kind={diagram.kind}
          key={diagram.kind}
          ref={containerRef}
          role={resourceBasePath && diagram.nodes.some((node) => node.imageResourceId) ? "group" : "img"}
        />
        {controls && clipped ? (
          <p className="edgeever-diagram-pan-hint">{t("diagram.panHint")}</p>
        ) : null}
      </div>
      {imagePreview && <DiagramImagePreview image={imagePreview} onClose={() => setImagePreview(null)} />}
    </section>
  );
};

export default ReadOnlyX6Diagram;