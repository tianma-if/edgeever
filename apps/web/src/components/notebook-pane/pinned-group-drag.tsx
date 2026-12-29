import { useRef, useState, type DragEvent, type RefObject } from "react";
import type { PinnedTagsSection } from "@/lib/pinned-tags";

export const PINNED_GROUP_DRAG_MIME = "application/x-edgeever-pinned-tag-group";

export const hasPinnedGroupDragData = (dataTransfer: DataTransfer) => dataTransfer.types.includes(PINNED_GROUP_DRAG_MIME);

export const PinnedGroupDropLine = ({ markerRef, visible }: { markerRef: RefObject<HTMLDivElement | null>; visible: boolean }) => (
  <div ref={markerRef} className="relative h-0" aria-hidden="true">
    {visible && (
      <div
        data-pinned-group-drop-line
        className="pointer-events-none absolute -top-1 left-2 right-2 z-30 h-[3px] animate-pulse rounded-full bg-slate-400 motion-reduce:animate-none"
      />
    )}
  </div>
);

// The group has two places, so a drop moves it once the pointer crosses into or past the notebooks.
export const usePinnedGroupDrag = (section: PinnedTagsSection, onDropped: () => void) => {
  const notebooksStartRef = useRef<HTMLDivElement | null>(null);
  const notebooksEndRef = useRef<HTMLDivElement | null>(null);
  const [willMove, setWillMove] = useState(false);

  const crossesNotebooks = (clientY: number) => {
    const boundary = section.belowNotebooks ? notebooksEndRef.current : notebooksStartRef.current;
    if (!boundary) return false;
    const { top } = boundary.getBoundingClientRect();
    return section.belowNotebooks ? clientY < top : clientY > top;
  };

  return {
    notebooksStartRef,
    notebooksEndRef,
    lineAbove: willMove && section.belowNotebooks,
    lineBelow: willMove && !section.belowNotebooks,
    clear: () => setWillMove(false),
    onDragOverCapture: (event: DragEvent<HTMLElement>) => {
      if (!hasPinnedGroupDragData(event.dataTransfer)) return;
      const crosses = crossesNotebooks(event.clientY);
      setWillMove(crosses);
      if (!crosses) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    },
    onDropCapture: (event: DragEvent<HTMLElement>) => {
      if (!hasPinnedGroupDragData(event.dataTransfer)) return;
      // Notebook rows handle drops too.
      event.preventDefault();
      event.stopPropagation();
      setWillMove(false);
      onDropped();
      if (crossesNotebooks(event.clientY)) section.togglePlacement();
    },
  };
};
