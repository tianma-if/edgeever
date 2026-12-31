import type { LucideIcon } from "lucide-react";
import type {
  ArchitectureResourceIcon,
  DiagramEdgeKind,
  DiagramNodeShape,
  DiagramSummary,
} from "@edgeever/shared";

export type NodeData = {
  label: string;
  shape: DiagramNodeShape;
  parentId?: string;
  summary?: DiagramSummary;
  groupId?: string;
  color?: string;
  resourceIcon?: ArchitectureResourceIcon;
  imageResourceId?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageDisplaySize?: number;
};

export type EdgeData = { kind?: DiagramEdgeKind; bidirectional?: boolean; syntheticSummary?: boolean };
export type MindMapInsertRelation = "child" | "sibling";
export type FlowPort = "top" | "right" | "bottom" | "left";

export type FlowQuickCreateState = {
  draftEdgeId: string;
  restoreHistory: boolean;
  sourceNodeId: string;
  sourcePort?: FlowPort;
  x: number;
  y: number;
  left: number;
  top: number;
};

export type FlowPointerDragState = {
  sourceNodeId: string;
  sourcePort: FlowPort;
  startClientX: number;
  startClientY: number;
};

export type NodeEditorState = {
  nodeId: string;
  originalValue: string;
  value: string;
  allowEmpty?: boolean;
  shape: DiagramNodeShape;
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
  background: string;
  borderColor: string;
};

export type ArchitectureLibraryItem = {
  icon: LucideIcon;
  labelKey: `diagram.architectureResources.${ArchitectureResourceIcon}`;
  shape: DiagramNodeShape;
};
