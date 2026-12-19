import { useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Download, LoaderCircle } from "lucide-react";
import type { PosterDocument } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import type { FontLoadStatus } from "@/lib/font-load-state";
import { PLATFORMS } from "@/lib/poster-design/templates";
import { FontLoadFeedback } from "../FontLoadFeedback";

type PosterPlatform = (typeof PLATFORMS)[number];

export type PosterCanvasViewportProps = {
  viewportRef: RefObject<HTMLDivElement | null>;
  canvasHostRef: RefObject<HTMLDivElement | null>;
  document: PosterDocument;
  zoom: number;
  zh: boolean;
  editable: boolean;
  tool: "select" | "hand" | "draw";
  spaceHeld: boolean;
  grid: boolean;
  safeArea: boolean;
  safeMargin: number;
  platform?: PosterPlatform;
  guides: { x?: number; y?: number };
  canvasReady: boolean;
  selectedCount: number;
  onUploadFile: (file: File) => void;
  onDuplicate: () => void;
  onGroup: (ungroup: boolean) => void;
  onMoveLayer: (front: boolean) => void;
  onDelete: () => void;
};

export function PosterCanvasViewport({
  viewportRef,
  canvasHostRef,
  document,
  zoom,
  zh,
  editable,
  tool,
  spaceHeld,
  grid,
  safeArea,
  safeMargin,
  platform,
  guides,
  canvasReady,
  selectedCount,
  onUploadFile,
  onDuplicate,
  onGroup,
  onMoveLayer,
  onDelete,
}: PosterCanvasViewportProps) {
  const { t } = useTranslation();
  const panStart = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={viewportRef}
          className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-workspace-canvas"
          data-poster-canvas
          style={{
            backgroundImage:
              "radial-gradient(rgb(var(--slate-400-rgb) / 0.4) 1px, transparent 1px)",
            backgroundSize: "16px 16px",
          }}
          onDragOver={(event) => {
            if (editable) event.preventDefault();
          }}
          onDrop={(event) => {
            event.preventDefault();
            const file = event.dataTransfer.files[0];
            if (file && editable) onUploadFile(file);
          }}
          onPaste={(event) => {
            const file = [...event.clipboardData.files].find((entry) =>
              entry.type.startsWith("image/"),
            );
            if (file && editable) {
              event.preventDefault();
              onUploadFile(file);
            }
          }}
          onPointerDownCapture={(event) => {
            if (
              (tool === "hand" || spaceHeld || event.button === 1) &&
              viewportRef.current
            ) {
              event.preventDefault();
              event.stopPropagation();
              panStart.current = {
                x: event.clientX,
                y: event.clientY,
                left: viewportRef.current.scrollLeft,
                top: viewportRef.current.scrollTop,
              };
              viewportRef.current.setPointerCapture(event.pointerId);
            }
          }}
          onPointerMove={(event) => {
            if (panStart.current && viewportRef.current) {
              viewportRef.current.scrollLeft =
                panStart.current.left - event.clientX + panStart.current.x;
              viewportRef.current.scrollTop =
                panStart.current.top - event.clientY + panStart.current.y;
            }
          }}
          onPointerUp={() => {
            panStart.current = null;
          }}
          onPointerCancel={() => {
            panStart.current = null;
          }}
        >
          <div
            className="flex min-h-full min-w-full items-center justify-center p-14"
            style={{
              width: document.width * zoom + 112,
              height: document.height * zoom + 112,
            }}
          >
            <div
              className="relative shrink-0 shadow-[0_8px_32px_rgba(15,23,42,0.14)]"
              style={{
                width: document.width * zoom,
                height: document.height * zoom,
              }}
            >
              <div ref={canvasHostRef} />
              {grid && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    backgroundImage:
                      "linear-gradient(to right,rgb(var(--slate-400-rgb) / 0.25) 1px,transparent 1px),linear-gradient(to bottom,rgb(var(--slate-400-rgb) / 0.25) 1px,transparent 1px)",
                    backgroundSize: `${(document.width * zoom) / 12}px ${(document.width * zoom) / 12}px`,
                  }}
                />
              )}
              {safeArea && (
                <div
                  className="pointer-events-none absolute border border-dashed border-rose-500/70"
                  style={{
                    left: safeMargin * zoom,
                    top: safeMargin * zoom,
                    right: safeMargin * zoom,
                    bottom: safeMargin * zoom,
                  }}
                />
              )}
              {safeArea &&
                platform?.avoid.map((zone, index) => (
                  <div
                    key={index}
                    className="pointer-events-none absolute border border-dashed border-rose-500/60 bg-rose-500/10 text-[9px] text-rose-600"
                    style={{
                      left: zone.x * document.width * zoom,
                      top: zone.y * document.height * zoom,
                      width: zone.w * document.width * zoom,
                      height: zone.h * document.height * zoom,
                    }}
                  >
                    {zh ? zone.zh : zone.en}
                  </div>
                ))}
              {guides.x !== undefined && (
                <div
                  className="pointer-events-none absolute inset-y-0 border-l border-fuchsia-500"
                  style={{ left: guides.x * zoom }}
                />
              )}
              {guides.y !== undefined && (
                <div
                  className="pointer-events-none absolute inset-x-0 border-t border-fuchsia-500"
                  style={{ top: guides.y * zoom }}
                />
              )}
            </div>
          </div>
          {!canvasReady && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <LoaderCircle className="h-7 w-7 animate-spin text-muted-foreground" />
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem
          disabled={!editable || !selectedCount}
          onSelect={onDuplicate}
        >
          {t("poster.design.duplicate")}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!editable || selectedCount < 2}
          onSelect={() => onGroup(false)}
        >
          {t("poster.design.group")}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!editable || !selectedCount}
          onSelect={() => onGroup(true)}
        >
          {t("poster.design.ungroup")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!editable || !selectedCount}
          onSelect={() => onMoveLayer(true)}
        >
          {t("poster.front")}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!editable || !selectedCount}
          onSelect={() => onMoveLayer(false)}
        >
          {t("poster.backLayer")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!editable || !selectedCount}
          onSelect={onDelete}
        >
          {t("poster.delete")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export type PosterExportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  document: PosterDocument;
  fontStatus: FontLoadStatus;
  onRetryFont: () => void;
  exportFormat: "png" | "jpeg" | "webp";
  onExportFormatChange: (format: "png" | "jpeg" | "webp") => void;
  exportScale: number;
  onExportScaleChange: (scale: number) => void;
  exportQuality: number;
  onExportQualityChange: (quality: number) => void;
  busy: boolean;
  onDownload: (format: "png" | "jpeg" | "webp") => void;
};

export function PosterExportDialog({
  open,
  onOpenChange,
  document,
  fontStatus,
  onRetryFont,
  exportFormat,
  onExportFormatChange,
  exportScale,
  onExportScaleChange,
  exportQuality,
  onExportQualityChange,
  busy,
  onDownload,
}: PosterExportDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("poster.design.export")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <FontLoadFeedback
            template
            status={fontStatus}
            onRetry={onRetryFont}
          />
          <div className="grid grid-cols-3 gap-2">
            {(["png", "jpeg", "webp"] as const).map((format) => (
              <Button
                key={format}
                variant={exportFormat === format ? "solid" : "outline"}
                onClick={() => onExportFormatChange(format)}
              >
                {format.toUpperCase()}
              </Button>
            ))}
          </div>
          <label className="flex items-center justify-between text-sm">
            {t("poster.design.exportScale")}
            <select
              className="rounded border p-2"
              value={exportScale}
              onChange={(event) =>
                onExportScaleChange(Number(event.target.value))
              }
            >
              {[1, 2, 3]
                .filter(
                  (scale) =>
                    Math.max(document.width, document.height) * scale <= 8192,
                )
                .map((scale) => (
                  <option key={scale} value={scale}>
                    {scale}×
                  </option>
                ))}
            </select>
          </label>
          {exportFormat !== "png" && (
            <label className="flex items-center justify-between text-sm">
              {t("poster.design.exportQuality")}
              <input
                type="range"
                min=".5"
                max="1"
                step=".01"
                value={exportQuality}
                onChange={(event) =>
                  onExportQualityChange(Number(event.target.value))
                }
              />
              <span>{Math.round(exportQuality * 100)}%</span>
            </label>
          )}
          <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
            {Math.round(document.width * exportScale)} ×{" "}
            {Math.round(document.height * exportScale)} px
          </p>
          <Button
            className="w-full"
            disabled={busy}
            onClick={() => onDownload(exportFormat)}
          >
            {busy ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {t("poster.design.download")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
