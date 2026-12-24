import type { MutableRefObject } from "react";
import type { Graph } from "@antv/x6";
import { Box, Check, ChevronDown, ImageOff, ImagePlus, LoaderCircle, Unlink, ZoomIn } from "lucide-react";
import {
  ARCHITECTURE_COMPONENT_SHAPES,
  ARCHITECTURE_SHAPE_RESOURCE,
  type ArchitectureComponentShape,
  type ArchitectureResourceIcon,
  type DiagramDocument,
} from "@edgeever/shared";
import type { DiagramImage } from "@/components/DiagramImagePreview";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ArchitectureIconPicker } from "./architecture-library";
import type { NodeData } from "./diagram-types";
import { resolveDiagramNodeImageHref } from "./diagram-viewport";

type DiagramToolbarSelectionEditorProps = {
  documentKind: DiagramDocument["kind"];
  readOnly: boolean;
  selectedNodeId: string | null;
  selectedNodeLabel: string;
  selectedEdgeId: string | null;
  selectedEdgeLabel: string;
  nodeImageRevision: number;
  nodeParentRevision: number;
  uploadingNodeImage: boolean;
  graphRef: MutableRefObject<Graph | null>;
  nodeImageInputRef: MutableRefObject<HTMLInputElement | null>;
  onAttachImage: (nodeId: string, file: File) => void;
  onPreviewImage: (image: DiagramImage) => void;
  onRemoveImage: () => void;
  onUpdateResourceIcon: (icon: ArchitectureResourceIcon) => void;
  onAssignParentBoundary: (boundaryId: string | null) => void;
  onUpdateLabel: (label: string) => void;
  onUpdateEdgeLabel: (label: string) => void;
  t: (key: string) => string;
};

export const DiagramToolbarSelectionEditor = ({
  documentKind,
  readOnly,
  selectedNodeId,
  selectedNodeLabel,
  selectedEdgeId,
  selectedEdgeLabel,
  nodeImageRevision,
  nodeParentRevision,
  uploadingNodeImage,
  graphRef,
  nodeImageInputRef,
  onAttachImage,
  onPreviewImage,
  onRemoveImage,
  onUpdateResourceIcon,
  onAssignParentBoundary,
  onUpdateLabel,
  onUpdateEdgeLabel,
  t,
}: DiagramToolbarSelectionEditorProps) => (
  <>
    {selectedNodeId && !readOnly && documentKind === "mind-map" && (() => {
      const selectedNode = graphRef.current?.getCellById(selectedNodeId);
      const selectedData = selectedNode?.isNode() ? selectedNode.getData<NodeData>() : undefined;
      const hasImage = Boolean(selectedData?.imageResourceId);
      void nodeImageRevision;
      return (
        <div className="ml-auto flex items-center gap-1">
          <input
            ref={nodeImageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            className="hidden"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file && selectedNodeId) onAttachImage(selectedNodeId, file);
            }}
          />
          {selectedData?.imageResourceId ? (
            <IconTooltip label={t("editor.previewImage")}>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={t("editor.previewImage")}
                onClick={() => {
                  if (selectedData.imageResourceId) {
                    onPreviewImage({
                      src: resolveDiagramNodeImageHref(selectedData.imageResourceId),
                      alt: selectedData.label,
                    });
                  }
                }}
              >
                <ZoomIn className="h-4 w-4" />
              </Button>
            </IconTooltip>
          ) : null}
          <IconTooltip label={t(hasImage ? "diagram.replaceNodeImage" : "diagram.addNodeImage")}>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={uploadingNodeImage}
              aria-label={t(hasImage ? "diagram.replaceNodeImage" : "diagram.addNodeImage")}
              onClick={() => nodeImageInputRef.current?.click()}
            >
              {uploadingNodeImage ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
              <span className="hidden sm:inline">{t(hasImage ? "diagram.replaceNodeImage" : "diagram.addNodeImage")}</span>
            </Button>
          </IconTooltip>
          {hasImage ? (
            <IconTooltip label={t("diagram.removeNodeImage")}>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={uploadingNodeImage}
                aria-label={t("diagram.removeNodeImage")}
                onClick={onRemoveImage}
              >
                <ImageOff className="h-4 w-4" />
              </Button>
            </IconTooltip>
          ) : null}
        </div>
      );
    })()}
    {selectedNodeId && !readOnly && documentKind !== "mind-map" && (() => {
      const selectedNode = graphRef.current?.getCellById(selectedNodeId);
      const selectedData = selectedNode?.isNode() ? selectedNode.getData<NodeData>() : undefined;
      const isArchitecture = documentKind === "architecture";
      const isArchitectureComponent = isArchitecture && selectedData?.shape !== "boundary";
      const selectedIcon: ArchitectureResourceIcon = selectedData?.resourceIcon
        ?? (selectedData?.shape && ARCHITECTURE_COMPONENT_SHAPES.includes(selectedData.shape as ArchitectureComponentShape)
          ? ARCHITECTURE_SHAPE_RESOURCE[selectedData.shape as ArchitectureComponentShape]
          : "service");
      void nodeParentRevision;
      const boundaries = isArchitectureComponent
        ? (graphRef.current?.getNodes().filter((node) => node.getData<NodeData>()?.shape === "boundary") ?? [])
        : [];
      const currentParentId = selectedNode?.isNode()
        ? (selectedNode.getParentId() || selectedData?.parentId || null)
        : null;
      const currentBoundary = currentParentId ? graphRef.current?.getCellById(currentParentId) : null;
      const currentBoundaryLabel = currentBoundary?.isNode()
        ? (currentBoundary.getData<NodeData>()?.label || t("diagram.newBoundary"))
        : t("diagram.noBoundary");

      return (
        <div className="ml-auto flex min-w-[220px] flex-1 items-center gap-2 sm:max-w-md">
          {isArchitectureComponent && (
            <ArchitectureIconPicker
              currentIcon={selectedIcon}
              onSelectIcon={onUpdateResourceIcon}
              t={t}
            />
          )}
          {isArchitectureComponent && (boundaries.length > 0 || Boolean(currentParentId)) && (
            <DropdownMenu modal={false}>
              <IconTooltip label={t("diagram.boundaryMembership")}>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 max-w-[140px] gap-1 px-2 text-xs"
                    aria-label={t("diagram.boundaryMembership")}
                  >
                    <Box className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <span className="truncate">{currentBoundaryLabel}</span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                  </Button>
                </DropdownMenuTrigger>
              </IconTooltip>
              <DropdownMenuContent align="end" className="w-52">
                {boundaries.map((boundary) => {
                  const boundaryLabel = boundary.getData<NodeData>()?.label || t("diagram.newBoundary");
                  const isAssigned = currentParentId === boundary.id;
                  return (
                    <DropdownMenuItem
                      key={boundary.id}
                      className="flex items-center justify-between gap-2"
                      onSelect={() => onAssignParentBoundary(boundary.id)}
                    >
                      <span className="truncate">{boundaryLabel}</span>
                      {isAssigned ? <Check className="h-3.5 w-3.5 shrink-0 text-slate-600" /> : null}
                    </DropdownMenuItem>
                  );
                })}
                {currentParentId ? (
                  <>
                    {boundaries.length > 0 ? <DropdownMenuSeparator /> : null}
                    <DropdownMenuItem onSelect={() => onAssignParentBoundary(null)}>
                      <Unlink className="h-3.5 w-3.5" />
                      <span>{t("diagram.detachFromBoundary")}</span>
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="shrink-0 text-xs font-medium text-slate-500">{t("diagram.nodeText")}</span>
          <Input value={selectedNodeLabel} maxLength={120} onChange={(event) => onUpdateLabel(event.target.value)} />
        </div>
      );
    })()}
    {selectedEdgeId && !readOnly && (
      <div className="ml-auto flex min-w-[220px] flex-1 items-center gap-2 sm:max-w-sm">
        <span className="shrink-0 text-xs font-medium text-slate-500">{t("diagram.edgeText")}</span>
        <Input value={selectedEdgeLabel} maxLength={80} onChange={(event) => onUpdateEdgeLabel(event.target.value)} />
      </div>
    )}
  </>
);
