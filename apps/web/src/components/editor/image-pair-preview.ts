import type { EditorView } from "@tiptap/pm/view";
import type { ImagePairTarget } from "./image-pair-target";

const renderedImage = (root: Node | null) =>
  root instanceof HTMLElement ? root.querySelector<HTMLImageElement>("img:not([data-upload-preview])") : null;

const surfaceColor = (element: HTMLElement) => {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    const color = getComputedStyle(current).backgroundColor;
    if (color && color !== "transparent" && !/(,|\/)\s*0\)$/.test(color)) return color;
  }
  return "hsl(var(--background))";
};

/**
 * Shows the pair a drop would create, above the editor and without touching
 * the document, so the hit zones cannot move under the pointer.
 */
export function createImagePairPreview(view: EditorView) {
  const { ownerDocument } = view.dom;
  let element: HTMLDivElement | null = null;
  let shown = "";

  const clear = () => { element?.remove(); element = null; shown = ""; };

  return {
    clear,
    show(from: number, { position, right, figure, block }: ImagePairTarget) {
      const source = renderedImage(view.nodeDOM(from));
      const other = renderedImage(figure);
      if (!source || !other) { clear(); return; }
      const key = `${from}:${position}:${right}`;
      if (!element || shown !== key) {
        clear();
        element = ownerDocument.createElement("div");
        element.className = "edgeever-image-pair-preview";
        element.setAttribute("aria-hidden", "true");
        element.style.backgroundColor = surfaceColor(view.dom);
        for (const image of right ? [other, source] : [source, other]) {
          const tile = ownerDocument.createElement("div");
          tile.className = "edgeever-image-pair-preview__tile";
          if (image === source) tile.dataset.incoming = "true";
          const copy = ownerDocument.createElement("img");
          copy.alt = "";
          copy.referrerPolicy = image.referrerPolicy;
          copy.src = image.currentSrc || image.src;
          tile.appendChild(copy);
          element.appendChild(tile);
        }
        ownerDocument.body.appendChild(element);
        shown = key;
      }
      const column = block.getBoundingClientRect();
      const row = figure.getBoundingClientRect();
      // Focus mode zooms the editor column; the overlay lives outside it.
      const zoom = (figure as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
      Object.assign(element.style, {
        zoom: String(zoom),
        left: `${column.left / zoom}px`,
        top: `${row.top / zoom}px`,
        width: `${column.width / zoom}px`,
        minHeight: `${row.height / zoom}px`,
      });
    },
  };
}
