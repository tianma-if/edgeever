import type { MutableRefObject } from "react";
import type { Graph } from "@antv/x6";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowLeftRight,
  Box,
  Braces,
  Check,
  ChevronDown,
  Group,
  ImageOff,
  ImagePlus,
  LoaderCircle,
  Palette,
  RotateCcw,
  Ungroup,
  Unlink,
  ZoomIn,
} from "lucide-react";
import {
  ARCHITECTURE_COMPONENT_SHAPES,
  ARCHITECTURE_NODE_COLOR_PRESETS,
  ARCHITECTURE_SHAPE_RESOURCE,
  resolveArchitectureSurface,
  type ArchitectureComponentShape,
  type ArchitectureResourceIcon,
  type DiagramDocument,
  type DiagramSummary,
  supportsMindMapSummaries,
  type DiagramEdgeKind,
} from "@edgeever/shared";
import type { DiagramImage } from "@/components/DiagramImagePreview";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { useAppearanceTheme } from "@/components/ThemeProvider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { DiagramNodeAlign, DiagramNodeDistribute } from "@/lib/diagram-layout";
import { ArchitectureIconPicker } from "./architecture-library";
import type { EdgeData, NodeData } from "./diagram-types";
import { resolveDiagramNodeImageHref } from "./diagram-viewport";
import { summarySelection } from "./mind-map-summary";

const ARCHITECTURE_EDGE_KIND_ITEMS: Array<{ kind: DiagramEdgeKind; labelKey: string }> = [
  { kind: "dependency", labelKey: "diagram.edgeKindDependency" },
  { kind: "request", labelKey: "diagram.edgeKindRequest" },
  { kind: "async", labelKey: "diagram.edgeKindAsync" },
  { kind: "data", labelKey: "diagram.edgeKindData" },
];

const ArchitectureColorPicker = ({
  currentColor,
  onSelectColor,
  t,
}: {
  currentColor?: string;
  onSelectColor: (color: string | null) => void;
  t: (key: string) => string;
}) => (
  <DropdownMenu modal={false}>
    <IconTooltip label={t("diagram.nodeColor")}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 px-2 text-xs"
          aria-label={t("diagram.nodeColor")}
        >
          {currentColor ? (
            <span className="size-3.5 rounded-full border border-black/15" style={{ backgroundColor: currentColor }} />
          ) : (
            <Palette className="h-3.5 w-3.5 text-slate-500" />
          )}
          <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
        </Button>
      </DropdownMenuTrigger>
    </IconTooltip>
    <DropdownMenuContent align="end" className="w-48 p-2">
      <div className="mb-1.5 text-xs font-medium text-slate-500">{t("diagram.nodeColor")}</div>
      <div className="grid grid-cols-4 gap-1.5 pb-2">
        {ARCHITECTURE_NODE_COLOR_PRESETS.map((preset) => {
          const active = currentColor?.toUpperCase() === preset;
          return (
            <button
              key={preset}
              type="button"
              aria-label={preset}
              aria-pressed={active}
              className="flex h-7 items-center justify-center rounded-md border border-slate-200 transition hover:scale-105 dark:border-slate-700"
              style={{ backgroundColor: preset }}
              onClick={() => onSelectColor(preset)}
            >
              {active ? <Check className="h-3.5 w-3.5 text-white drop-shadow-xs" /> : null}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2 dark:border-slate-800">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
          <input
            type="color"
            aria-label={t("diagram.nodeColor")}
            className="h-6 w-7 cursor-pointer rounded border border-slate-200 bg-transparent p-0"
            value={currentColor ?? "#2563EB"}
            onChange={(event) => onSelectColor(event.currentTarget.value)}
          />
          <span>#</span>
        </label>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-2 text-xs"
          disabled={!currentColor}
          onClick={() => onSelectColor(null)}
        >
          <RotateCcw className="h-3 w-3" />
          {t("diagram.resetColor")}
        </Button>
      </div>
    </DropdownMenuContent>
  </DropdownMenu>
);

type DiagramToolbarSelectionEditorProps = {
  canvasDocument: DiagramDocument;
  onAddSummary: (range: Pick<DiagramSummary, "parentId" | "startNodeId" | "endNodeId">) => void;
  onChangeSummary: (nodeId: string, summary?: DiagramSummary) => void;
  documentKind: DiagramDocument["kind"];
  readOnly: boolean;
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  selectedNodeLabel: string;
  selectedEdgeId: string | null;
  selectedEdgeLabel: string;
  nodeImageRevision: number;
  nodeParentRevision: number;
  nodeStyleRevision: number;
  uploadingNodeImage: boolean;
  graphRef: MutableRefObject<Graph | null>;
  nodeImageInputRef: MutableRefObject<HTMLInputElement | null>;
  onAttachImage: (nodeId: string, file: File) => void;
  onPreviewImage: (image: DiagramImage) => void;
  onRemoveImage: () => void;
  onUpdateResourceIcon: (icon: ArchitectureResourceIcon) => void;
  onUpdateNodesColor: (color: string | null) => void;
  onAlignNodes: (align: DiagramNodeAlign) => void;
  onDistributeNodes: (axis: DiagramNodeDistribute) => void;
  onGroupNodes: () => void;
  onUngroupNodes: () => void;
  onAssignParentBoundary: (boundaryId: string | null) => void;
  onUpdateLabel: (label: string) => void;
  onUpdateEdgeLabel: (label: string) => void;
  onUpdateEdgeStyle: (changes: { kind?: DiagramEdgeKind; bidirectional?: boolean }) => void;
  t: (key: string) => string;
};

function MindMapSummaryControls({
  canvasDocument, selectedNodeIds, onAddSummary, onChangeSummary, t,
}: Pick<DiagramToolbarSelectionEditorProps, "canvasDocument" | "selectedNodeIds" | "onAddSummary" | "onChangeSummary" | "t">) {
  if (!selectedNodeIds.length || !supportsMindMapSummaries(canvasDocument.structure)) return null;
  const selection = summarySelection(canvasDocument, selectedNodeIds);
  if (!selection?.summary) {
    return (
      <IconTooltip label={t(selection ? "diagram.addSummary" : "diagram.summaryRangeRequired")}>
        <span className="inline-flex">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1 px-2 text-xs"
            disabled={!selection}
            aria-label={t("diagram.addSummary")}
            onClick={() => selection && onAddSummary(selection.range)}
          >
            <Braces className="h-4 w-4" />
            <span className="hidden sm:inline">{t("diagram.addSummary")}</span>
          </Button>
        </span>
      </IconTooltip>
    );
  }
  const { summary, available, range } = selection;
  const labels = new Map(canvasDocument.nodes.map(node => [node.id, node.label]));
  return (
    <div className="flex items-center gap-1">
      {(["startNodeId", "endNodeId"] as const).map(field => {
        const start = field === "startNodeId";
        const label = t(start ? "diagram.summaryStart" : "diagram.summaryEnd");
        const limit = available.indexOf(start ? range.endNodeId : range.startNodeId);
        return (
          <label key={field} className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className="hidden lg:inline">{label}</span>
            <select
              className="h-8 max-w-24 rounded-md border bg-background px-1 text-xs text-foreground"
              aria-label={label}
              value={range[field]}
              onChange={event => onChangeSummary(summary.summaryNodeId, {
                ...summary, ...range, [field]: event.currentTarget.value,
              })}
            >
              {available.map((id, index) => (
                <option key={id} value={id} disabled={start ? index > limit : index < limit}>
                  {index + 1}. {labels.get(id) || t("diagram.newTopic")}
                </option>
              ))}
            </select>
          </label>
        );
      })}
      <IconTooltip label={t("diagram.detachSummary")}>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("diagram.detachSummary")}
          onClick={() => onChangeSummary(summary.summaryNodeId)}>
          <Unlink className="h-4 w-4" />
        </Button>
      </IconTooltip>
    </div>
  );
}

export const DiagramToolbarSelectionEditor = ({
  canvasDocument,
  onAddSummary,
  onChangeSummary,
  documentKind,
  readOnly,
  selectedNodeId,
  selectedNodeIds,
  selectedNodeLabel,
  selectedEdgeId,
  selectedEdgeLabel,
  nodeImageRevision,
  nodeParentRevision,
  nodeStyleRevision,
  uploadingNodeImage,
  graphRef,
  nodeImageInputRef,
  onAttachImage,
  onPreviewImage,
  onRemoveImage,
  onUpdateResourceIcon,
  onUpdateNodesColor,
  onAlignNodes,
  onDistributeNodes,
  onGroupNodes,
  onUngroupNodes,
  onAssignParentBoundary,
  onUpdateLabel,
  onUpdateEdgeLabel,
  onUpdateEdgeStyle,
  t,
}: DiagramToolbarSelectionEditorProps) => {
  const { resolvedTheme } = useAppearanceTheme();
  void nodeStyleRevision;
  const selectedNodes = documentKind === "architecture" && !readOnly && selectedNodeIds.length > 0
    ? selectedNodeIds
      .map((id) => graphRef.current?.getCellById(id))
      .filter((cell): cell is NonNullable<typeof cell> & { isNode: () => true; getData: <T>() => T } => Boolean(cell?.isNode()))
    : [];
  const multiColors = selectedNodes.map((node) => node.getData<NodeData>()?.color).filter(Boolean);
  const sharedColor = multiColors.length > 0 && multiColors.every((color) => color === multiColors[0]) ? multiColors[0] : undefined;
  const groupIds = selectedNodes.map((node) => node.getData<NodeData>()?.groupId).filter((id): id is string => Boolean(id));
  const hasGroupedSelection = groupIds.length > 0;
  const allShareSingleGroup = groupIds.length === selectedNodes.length && new Set(groupIds).size === 1;

  return (
  <>
    {!readOnly && documentKind === "mind-map" && (
      <MindMapSummaryControls
        canvasDocument={canvasDocument}
        selectedNodeIds={selectedNodeIds}
        onAddSummary={onAddSummary}
        onChangeSummary={onChangeSummary}
        t={t}
      />
    )}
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
    {documentKind === "architecture" && !readOnly && selectedNodeIds.length >= 2 && (
      <div className="ml-auto flex items-center gap-1.5">
        <DropdownMenu modal={false}>
          <IconTooltip label={t("diagram.alignNodes")}>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs" aria-label={t("diagram.alignNodes")}>
                <AlignStartVertical className="h-3.5 w-3.5 text-slate-500" />
                <span className="hidden sm:inline">{t("diagram.alignNodes")}</span>
                <ChevronDown className="h-3 w-3 text-slate-400" />
              </Button>
            </DropdownMenuTrigger>
          </IconTooltip>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => onAlignNodes("left")}><AlignStartVertical className="h-3.5 w-3.5" />{t("diagram.alignLeft")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAlignNodes("center")}><AlignCenterVertical className="h-3.5 w-3.5" />{t("diagram.alignCenter")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAlignNodes("right")}><AlignEndVertical className="h-3.5 w-3.5" />{t("diagram.alignRight")}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onAlignNodes("top")}><AlignStartHorizontal className="h-3.5 w-3.5" />{t("diagram.alignTop")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAlignNodes("middle")}><AlignCenterHorizontal className="h-3.5 w-3.5" />{t("diagram.alignMiddle")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAlignNodes("bottom")}><AlignEndHorizontal className="h-3.5 w-3.5" />{t("diagram.alignBottom")}</DropdownMenuItem>
            {selectedNodeIds.length >= 3 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => onDistributeNodes("horizontal")}><AlignHorizontalDistributeCenter className="h-3.5 w-3.5" />{t("diagram.distributeHorizontal")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onDistributeNodes("vertical")}><AlignVerticalDistributeCenter className="h-3.5 w-3.5" />{t("diagram.distributeVertical")}</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <ArchitectureColorPicker currentColor={sharedColor} onSelectColor={onUpdateNodesColor} t={t} />
        {!allShareSingleGroup && (
          <IconTooltip label={t("diagram.groupNodes")}>
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs" aria-label={t("diagram.groupNodes")} onClick={onGroupNodes}>
              <Group className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden md:inline">{t("diagram.groupNodes")}</span>
            </Button>
          </IconTooltip>
        )}
        {hasGroupedSelection && (
          <IconTooltip label={t("diagram.ungroupNodes")}>
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs" aria-label={t("diagram.ungroupNodes")} onClick={onUngroupNodes}>
              <Ungroup className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden md:inline">{t("diagram.ungroupNodes")}</span>
            </Button>
          </IconTooltip>
        )}
      </div>
    )}
    {selectedNodeId && !readOnly && documentKind !== "mind-map" && (documentKind !== "architecture" || selectedNodeIds.length <= 1) && (() => {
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
        <div className="ml-auto flex min-w-[220px] flex-1 items-center gap-2 sm:max-w-lg">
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
          {isArchitecture && (
            <ArchitectureColorPicker
              currentColor={selectedData?.color}
              onSelectColor={onUpdateNodesColor}
              t={t}
            />
          )}
          {isArchitecture && selectedData?.groupId && (
            <IconTooltip label={t("diagram.ungroupNodes")}>
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="h-8 w-8 shrink-0"
                aria-label={t("diagram.ungroupNodes")}
                onClick={onUngroupNodes}
              >
                <Ungroup className="h-3.5 w-3.5 text-slate-500" />
              </Button>
            </IconTooltip>
          )}
          <span className="shrink-0 text-xs font-medium text-slate-500">{t("diagram.nodeText")}</span>
          <Input value={selectedNodeLabel} maxLength={120} onChange={(event) => onUpdateLabel(event.target.value)} />
        </div>
      );
    })()}
    {selectedEdgeId && !readOnly && (() => {
      const selectedEdge = graphRef.current?.getCellById(selectedEdgeId);
      const edgeData = selectedEdge?.isEdge() ? selectedEdge.getData<EdgeData>() : undefined;
      const currentEdgeKind: DiagramEdgeKind = edgeData?.kind ?? "dependency";
      const isBidirectional = Boolean(edgeData?.bidirectional);
      const surface = documentKind === "architecture" ? resolveArchitectureSurface(resolvedTheme) : null;
      const currentKindItem = ARCHITECTURE_EDGE_KIND_ITEMS.find((item) => item.kind === currentEdgeKind) ?? ARCHITECTURE_EDGE_KIND_ITEMS[0];
      return (
        <div className="ml-auto flex min-w-[220px] flex-1 items-center gap-2 sm:max-w-md">
          {documentKind === "architecture" && surface && (
            <>
              <DropdownMenu modal={false}>
                <IconTooltip label={t("diagram.edgeKind")}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 px-2 text-xs"
                      aria-label={t("diagram.edgeKind")}
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: surface.edges[currentEdgeKind].stroke }}
                      />
                      <span className="truncate">{t(currentKindItem.labelKey)}</span>
                      <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                    </Button>
                  </DropdownMenuTrigger>
                </IconTooltip>
                <DropdownMenuContent align="end" className="w-40">
                  {ARCHITECTURE_EDGE_KIND_ITEMS.map(({ kind, labelKey }) => (
                    <DropdownMenuItem
                      key={kind}
                      className="flex items-center justify-between gap-2"
                      onSelect={() => onUpdateEdgeStyle({ kind })}
                    >
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: surface.edges[kind].stroke }} />
                        <span>{t(labelKey)}</span>
                      </span>
                      {currentEdgeKind === kind ? <Check className="h-3.5 w-3.5 text-slate-600" /> : null}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <IconTooltip label={t("diagram.edgeBidirectional")}>
                <Button
                  type="button"
                  size="icon"
                  variant={isBidirectional ? "soft" : "outline"}
                  className="h-8 w-8 shrink-0"
                  aria-label={t("diagram.edgeBidirectional")}
                  aria-pressed={isBidirectional}
                  onClick={() => onUpdateEdgeStyle({ bidirectional: !isBidirectional })}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </Button>
              </IconTooltip>
            </>
          )}
          <span className="shrink-0 text-xs font-medium text-slate-500">{t("diagram.edgeText")}</span>
          <Input value={selectedEdgeLabel} maxLength={80} onChange={(event) => onUpdateEdgeLabel(event.target.value)} />
        </div>
      );
    })()}
  </>
  );
};
