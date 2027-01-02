import type { EditorView } from "@tiptap/pm/view";

export type ImagePairTarget = {
  position: number;
  /** The dragged image goes to the right of the target. */
  right: boolean;
  figure: HTMLElement;
  /** The node view's outer element: unlike the figure, it spans the text column. */
  block: HTMLElement;
};

const EDGE_RATIO = 0.2;
const MIN_EDGE = 28;
const MAX_EDGE = 120;
/** Extra distance the pointer must travel before an active side is given up. */
const STICKY = 12;

/**
 * Side of a standalone image the pointer asks for. The blank space left and
 * right of the image belongs to its row; null leaves the drop to reordering.
 */
export function resolveImagePairSide(
  point: { x: number; y: number },
  image: { left: number; right: number; top: number; bottom: number },
  previous: "left" | "right" | null = null,
): "left" | "right" | null {
  const slack = previous ? STICKY : 0;
  if (point.y < image.top - slack || point.y > image.bottom + slack) return null;
  const edge = Math.min(MAX_EDGE, Math.max(MIN_EDGE, (image.right - image.left) * EDGE_RATIO));
  if (point.x <= image.left + edge + (previous === "left" ? STICKY : 0)) return "left";
  if (point.x >= image.right - edge - (previous === "right" ? STICKY : 0)) return "right";
  return null;
}

/**
 * Images are located by row geometry rather than by the event target, so the
 * blank space beside an image (and the page margin) still reaches that image.
 */
export function findImagePairTarget(
  view: EditorView,
  { clientX: x, clientY: y }: MouseEvent,
  previous: ImagePairTarget | null,
  canPair: (position: number) => boolean,
): ImagePairTarget | null {
  const targets: Array<Omit<ImagePairTarget, "right">> = [];
  view.state.doc.forEach((node, position) => {
    if (node.type.name !== "image" || !canPair(position)) return;
    const block = view.nodeDOM(position);
    const figure = block instanceof HTMLElement
      ? block.closest<HTMLElement>(".edgeever-image-node") ?? block.querySelector<HTMLElement>(".edgeever-image-node")
      : null;
    if (figure) targets.push({ position, figure, block: block as HTMLElement });
  });
  // The active row is asked first so its sticky margin wins over a neighbour.
  targets.sort((a, b) => Number(b.figure === previous?.figure) - Number(a.figure === previous?.figure));
  for (const target of targets) {
    const active = previous?.figure === target.figure ? (previous.right ? "right" : "left") : null;
    const side = resolveImagePairSide({ x, y }, target.figure.getBoundingClientRect(), active);
    if (side) return { ...target, right: side === "right" };
  }
  return null;
}
