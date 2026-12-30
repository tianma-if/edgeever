import { useEffect, useRef, type MutableRefObject } from "react";
import type { Node } from "@antv/x6";
import { Box, Circle, Diamond } from "lucide-react";
import type { DiagramDocument, DiagramNodeShape } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  ArchitectureLibraryItem,
  FlowQuickCreateState,
  MindMapInsertRelation,
  NodeEditorState,
} from "./diagram-types";

type DiagramCanvasOverlaysProps = {
  readOnly: boolean;
  documentKind: DiagramDocument["kind"];
  shiftSelectActive: boolean;
  denseArchitecture: boolean;
  showAllArchitectureLabels: boolean;
  mindMapEnterAddsSibling: boolean;
  pendingArchitectureItem: ArchitectureLibraryItem | null;
  flowQuickCreate: FlowQuickCreateState | null;
  nodeEditor: NodeEditorState | null;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  insertNodeRef: MutableRefObject<(relation: MindMapInsertRelation, baseNodeId?: string) => void>;
  openFlowQuickCreateRef: MutableRefObject<(node: Node) => void>;
  onCreateConnectedFlowNode: (shape: DiagramNodeShape) => void;
  onDismissFlowQuickCreate: () => void;
  onChangeNodeEditorValue: (nextValue: string) => void;
  onFinishNodeEdit: (cancel?: boolean) => Node | null;
  t: (key: string, options?: Record<string, unknown>) => string;
};

export const DiagramCanvasOverlays = ({
  readOnly,
  documentKind,
  shiftSelectActive,
  denseArchitecture,
  showAllArchitectureLabels,
  mindMapEnterAddsSibling,
  pendingArchitectureItem,
  flowQuickCreate,
  nodeEditor,
  containerRef,
  insertNodeRef,
  openFlowQuickCreateRef,
  onCreateConnectedFlowNode,
  onDismissFlowQuickCreate,
  onChangeNodeEditorValue,
  onFinishNodeEdit,
  t,
}: DiagramCanvasOverlaysProps) => {
  const firstQuickCreateButtonRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!flowQuickCreate?.draftEdgeId) return;
    firstQuickCreateButtonRef.current?.focus({ preventScroll: true });
  }, [flowQuickCreate?.draftEdgeId]);

  return (
  <>
    {!readOnly && (
      <div
        className="pointer-events-none absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-6.5rem)] flex-wrap select-none items-center gap-1 rounded-xl border border-slate-200/80 bg-white/90 px-2 py-0.5 text-[11px] text-slate-500 shadow-xs backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-400"
        role="status"
        aria-live="polite"
      >
        <span>{t("diagram.navHintPan")}</span>
        <span className="text-slate-300 dark:text-slate-600">·</span>
        <span className={cn("inline-flex items-center gap-1 transition-colors duration-150", shiftSelectActive && "font-medium text-slate-950")}>
          <kbd className={cn("inline-flex items-center rounded border px-1 py-px font-medium transition-colors duration-150", shiftSelectActive ? "border-slate-400 bg-slate-100 text-slate-950" : "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300")}>
            Shift
          </kbd>
          <span>{t("diagram.navHintBoxSelect")}</span>
        </span>
        {denseArchitecture && !showAllArchitectureLabels ? (
          <>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span>{t("diagram.navHintFocusRelations")}</span>
          </>
        ) : null}
        {documentKind === "mind-map" && (
          <>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-px font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">Tab</kbd>
              {t("diagram.navHintAddChild")}
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-px font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">Enter</kbd>
              {t(mindMapEnterAddsSibling ? "diagram.navHintAddSibling" : "diagram.navHintAddChild")}
            </span>
          </>
        )}
      </div>
    )}
    {pendingArchitectureItem ? (
      <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-md border border-slate-200 bg-card/95 px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm" role="status">
        {t("diagram.placeShapeHint", { shape: t(pendingArchitectureItem.labelKey) })}
      </div>
    ) : null}
    {flowQuickCreate ? (
      <div
        className="absolute z-30 w-[330px] max-w-[calc(100%-24px)] rounded-xl border border-slate-200 bg-card p-2 shadow-xl"
        style={{ left: flowQuickCreate.left, top: flowQuickCreate.top }}
        role="dialog"
        aria-label={t("diagram.quickCreateTitle")}
        onKeyDown={(event) => {
          const shape = ({ "1": "process", "2": "decision", "3": "terminator" } as const)[event.key as "1" | "2" | "3"];
          if (shape) {
            event.preventDefault();
            onCreateConnectedFlowNode(shape);
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            onDismissFlowQuickCreate();
            containerRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <div className="whitespace-nowrap px-1.5 pb-1.5 text-xs font-medium text-slate-500">{t("diagram.quickCreateTitle")}</div>
        <div className="grid grid-cols-3 gap-1">
          <Button ref={firstQuickCreateButtonRef} className="relative h-16 min-w-0 flex-col gap-1 whitespace-nowrap px-2 text-xs" variant="ghost" aria-label={t("diagram.addStep")} onClick={() => onCreateConnectedFlowNode("process")}>
            <kbd className="absolute right-1.5 top-1 text-xs font-normal text-slate-400">1</kbd>
            <Box className="h-6 w-6" />
            {t("diagram.addStep")}
          </Button>
          <Button className="relative h-16 min-w-0 flex-col gap-1 whitespace-nowrap px-2 text-xs" variant="ghost" aria-label={t("diagram.addDecision")} onClick={() => onCreateConnectedFlowNode("decision")}>
            <kbd className="absolute right-1.5 top-1 text-xs font-normal text-slate-400">2</kbd>
            <Diamond className="h-6 w-6" />
            {t("diagram.addDecision")}
          </Button>
          <Button className="relative h-16 min-w-0 flex-col gap-1 whitespace-nowrap px-2 text-xs" variant="ghost" aria-label={t("diagram.addTerminator")} onClick={() => onCreateConnectedFlowNode("terminator")}>
            <kbd className="absolute right-1.5 top-1 text-xs font-normal text-slate-400">3</kbd>
            <Circle className="h-6 w-6" />
            {t("diagram.addTerminator")}
          </Button>
        </div>
        <div className="whitespace-nowrap px-1.5 pt-1 text-xs text-slate-400">{t("diagram.quickCreateShortcuts")}</div>
      </div>
    ) : null}
    {nodeEditor ? (
      <input
        autoFocus
        className="absolute z-20 px-3 text-center font-medium outline-none"
        style={{
          left: nodeEditor.left,
          top: nodeEditor.top,
          width: nodeEditor.width,
          height: nodeEditor.height,
          fontSize: nodeEditor.fontSize,
          color: nodeEditor.color,
          background: nodeEditor.background,
          border: `2px solid ${nodeEditor.borderColor}`,
          borderRadius: nodeEditor.shape === "terminator" ? 999 : 10,
          clipPath: nodeEditor.shape === "decision" ? "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)" : undefined,
        }}
        value={nodeEditor.value}
        maxLength={documentKind === "mind-map" ? 500 : 120}
        aria-label={t("diagram.editNode")}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => onChangeNodeEditorValue(event.target.value)}
        onBlur={() => { onFinishNodeEdit(); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onFinishNodeEdit(true);
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            const editedNode = onFinishNodeEdit();
            if (documentKind === "mind-map" && editedNode) {
              requestAnimationFrame(() => insertNodeRef.current("sibling", editedNode.id));
            }
            return;
          }
          if (event.key === "Tab") {
            event.preventDefault();
            const editedNode = onFinishNodeEdit();
            if (editedNode) {
              requestAnimationFrame(() => {
                if (documentKind === "mind-map") insertNodeRef.current("child", editedNode.id);
                else if (documentKind === "flowchart") openFlowQuickCreateRef.current(editedNode);
              });
            }
          }
        }}
      />
    ) : null}
  </>
  );
};
