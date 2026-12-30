import { getMemoDisplayTitle } from "@edgeever/shared";
import { isLocalMemoId } from "@/lib/local-mirror";
import type { NoteLinkTargetSummary } from "@/lib/note-link-validation";
import type { ExcalidrawAppState, ExcalidrawElements } from "./whiteboard-scene-helpers";

// Scene files are untrusted. Only accept opaque IDs, never a URL or a path.
export const isWhiteboardReferenceTarget = (id: unknown, sourceId: string): id is string =>
  typeof id === "string" && id !== sourceId && /^[A-Za-z0-9_-]{1,128}$/.test(id)
  && !isLocalMemoId(id) && !Object.hasOwn(Object.prototype, id);

const noteKindKey = (memo: NoteLinkTargetSummary) => {
  if (memo.structuredTable) return "structuredTable.name";
  if (memo.diagramKind === "mind-map") return "diagram.mindMap";
  if (memo.diagramKind === "flowchart") return "diagram.flowchart";
  if (memo.diagramKind === "architecture") return "diagram.architecture";
  if (memo.whiteboard) return "whiteboard.menuLabel";
  if (memo.poster) return "poster.name";
  if (memo.infographic) return "infographic.name";
  return "diagram.normalNote";
};

export const whiteboardNoteCard = (
  target: NoteLinkTargetSummary,
  state: Pick<ExcalidrawAppState, "scrollX" | "scrollY" | "width" | "height" | "zoom">,
  elements: ExcalidrawElements,
  t: (key: string) => string,
) => {
  const width = 280;
  const height = 96;
  const x = state.width / (2 * state.zoom.value) - state.scrollX - width / 2;
  const centerY = state.height / (2 * state.zoom.value) - state.scrollY - height / 2;
  // Find the nearest free row in one pass, including for large imported scenes.
  const occupied = new Set<number>();
  const step = height + 16;
  for (const element of elements) {
    if (element.isDeleted || !element.customData?.edgeeverMemoId || Math.abs(element.x - x) >= width) continue;
    occupied.add(Math.round((element.y - centerY) / step));
  }
  let row = 0;
  while (occupied.has(row)) row = row > 0 ? -row : 1 - row;
  const y = centerY + row * step;
  const title = getMemoDisplayTitle(target.title, t("common.untitledMemo")).replace(/\s+/g, " ");
  return {
    type: "rectangle" as const,
    x, y, width, height,
    roughness: 0,
    strokeWidth: 1,
    fillStyle: "solid" as const,
    backgroundColor: "#f1f3f5",
    // Keep the reference inert in SVG exports and external Excalidraw viewers.
    customData: { edgeeverMemoId: target.id },
    label: {
      text: `↗ ${t(noteKindKey(target))}\n${title}`,
      fontSize: 16,
      textAlign: "center" as const,
      verticalAlign: "middle" as const,
    },
  };
};

export const selectedWhiteboardReference = (
  elements: ExcalidrawElements,
  selected: ExcalidrawAppState["selectedElementIds"],
  sourceId: string,
) => {
  const ids = Object.keys(selected).filter(id => selected[id]);
  if (ids.length !== 1) return null;
  const card = elements.find(element => element.id === ids[0]);
  if (!card || card.type !== "rectangle" || card.isDeleted || card.link) return null;
  const target = card.customData?.edgeeverMemoId;
  return isWhiteboardReferenceTarget(target, sourceId) ? target : null;
};
