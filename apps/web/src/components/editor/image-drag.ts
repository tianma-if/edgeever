import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { IMAGE_GALLERY_NODE_TYPE } from "@edgeever/shared";
import { createImagePairPreview } from "./image-pair-preview";
import { findImagePairTarget, type ImagePairTarget } from "./image-pair-target";
import { imageSelectionKey } from "./image-selection";

export const imageDragKey = new PluginKey<number | null>("imageDrag");

/** Delete a dragged image together with a gallery that it would leave empty. */
function removeImage(tr: Transaction, from: number) {
  const $from = tr.doc.resolve(from);
  // Deleting a gallery's last child alone would cause schema filling to create
  // an empty image. Remove its container in the same transaction instead.
  if ($from.parent.type.name === IMAGE_GALLERY_NODE_TYPE && $from.parent.childCount === 1) {
    return tr.delete($from.before(), $from.after());
  }
  return tr.delete(from, from + $from.nodeAfter!.nodeSize);
}

/** Move the original node, preserving resource references and every attribute. */
export function moveImage(state: EditorState, from: number, target: number) {
  if (from < 0 || from >= state.doc.content.size) return null;
  const image = state.doc.nodeAt(from);
  if (image?.type.name !== "image" || target < 0 || target > state.doc.content.size) return null;
  if (target >= from && target <= from + image.nodeSize) return null;

  const tr = removeImage(closeHistory(state.tr), from);
  const position = tr.mapping.map(target);
  const $target = tr.doc.resolve(position);
  if (!$target.parent.canReplaceWith($target.index(), $target.index(), image.type)) return null;
  tr.insert(position, image);
  tr.setSelection(NodeSelection.create(tr.doc, position));
  return tr.setMeta(imageSelectionKey, null).setMeta(imageDragKey, null).scrollIntoView();
}

/** An image at the top level of the note, or in a gallery that is. */
function isTopLevelImage(doc: ProseMirrorNode, position: number) {
  if (position < 0 || position >= doc.content.size || doc.nodeAt(position)?.type.name !== "image") return false;
  const $position = doc.resolve(position);
  return $position.depth === 0 || ($position.depth === 1 && $position.parent.type.name === IMAGE_GALLERY_NODE_TYPE);
}

/**
 * Put the dragged image beside a standalone one. Both original nodes move into
 * one two-column gallery in a single transaction; content between them stays.
 *
 * Top level only: inside list items a gallery does not survive Markdown.
 */
export function pairImages(state: EditorState, from: number, target: number, right: boolean) {
  const { doc, schema } = state;
  if (from === target || !isTopLevelImage(doc, from) || !isTopLevelImage(doc, target)) return null;
  if (doc.resolve(target).depth !== 0) return null;
  const source = doc.nodeAt(from)!;
  const other = doc.nodeAt(target)!;

  const tr = removeImage(closeHistory(state.tr), from);
  const position = tr.mapping.map(target);
  // Fit by height shows both images whole instead of cropping the taller one.
  const gallery = schema.nodes[IMAGE_GALLERY_NODE_TYPE]!.createChecked(
    { layout: "2", fit: "height" }, right ? [other, source] : [source, other],
  );
  tr.replaceWith(position, position + other.nodeSize, gallery);
  // Continue in the text below. Leaving an image selected would let the next
  // typed character, composition or paste replace it.
  const after = position + gallery.nodeSize;
  if (tr.doc.nodeAt(after)?.type.name !== "paragraph") tr.insert(after, schema.nodes.paragraph!.create());
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  return tr.setMeta(imageSelectionKey, null).setMeta(imageDragKey, null);
}

const isMac = typeof navigator !== "undefined" && /Mac|iP(hone|[oa]d)/.test(navigator.platform);
/** ProseMirror's modifier for dropping a copy instead of moving the node. */
const isCopyDrag = (event: DragEvent) => (isMac ? event.altKey : event.ctrlKey);

const MAX_DRAG_THUMBNAIL = 160;

/** A full-size drag image would cover the preview the user needs to read. */
function setDragThumbnail(event: DragEvent, image: HTMLImageElement) {
  const { naturalWidth, naturalHeight, ownerDocument } = image;
  if (!event.dataTransfer || !naturalWidth || !naturalHeight) return;
  const scale = Math.min(1, MAX_DRAG_THUMBNAIL / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const density = ownerDocument.defaultView?.devicePixelRatio || 1;
  const canvas = ownerDocument.createElement("canvas");
  canvas.width = width * density;
  canvas.height = height * density;
  Object.assign(canvas.style, { position: "fixed", left: "-9999px", top: "0", width: `${width}px`, height: `${height}px` });
  const context = canvas.getContext("2d");
  if (!context) return;
  context.globalAlpha = 0.85;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  ownerDocument.body.appendChild(canvas);
  event.dataTransfer.setDragImage(canvas, -12, -12);
  setTimeout(() => canvas.remove());
}

type DropTarget = { position: number; left: number; top: number; width: number; height: number };

function imagePosition(view: EditorView, element: Element) {
  const figure = element.closest(".edgeever-image-node");
  if (!figure || !view.dom.contains(figure)) return null;
  const position = view.posAtDOM(figure, 0);
  return view.state.doc.nodeAt(position)?.type.name === "image" ? { figure, position } : null;
}

/** Columns the gallery will have once it holds `count` images. */
function galleryColumns(gallery: Element, current: number, count: number) {
  const grid = gallery.querySelector(".edgeever-image-gallery__content > div");
  if (!grid) return 1;
  const style = getComputedStyle(grid);
  const columns = style.gridTemplateColumns.split(" ").length;
  const layout = gallery.getAttribute("data-image-gallery-layout");
  if (count === current || (layout && layout !== "auto")) return columns;
  // The automatic layout puts four images in two columns, and otherwise fits
  // as many 11rem columns as the row holds.
  if (count === 4) return 2;
  const gap = parseFloat(style.columnGap) || 0;
  return current === 4 ? Math.max(columns, Math.floor((grid.clientWidth + gap) / (176 + gap))) : columns;
}

/** Marks the cell the image will occupy, which may be in another row than the pointer. */
function galleryLine(gallery: Element, hit: Element, after: boolean, source: Element | null) {
  const figures = Array.from(gallery.querySelectorAll(".edgeever-image-node"));
  const from = source ? figures.indexOf(source) : -1;
  const insertion = figures.indexOf(hit) + (after ? 1 : 0);
  const landing = insertion - (from >= 0 && from < insertion ? 1 : 0);
  const columns = galleryColumns(gallery, figures.length, figures.length + (from < 0 ? 1 : 0));
  const rect = hit.getBoundingClientRect();
  if (columns === 1) return { left: rect.left, top: after ? rect.bottom : rect.top, width: rect.width, height: 3 };
  const vertical = (cell: DOMRect, right: boolean) =>
    ({ left: right ? cell.right : cell.left, top: cell.top, width: 3, height: cell.height });
  const cell = figures[landing]?.getBoundingClientRect();
  if (!cell && landing % columns === 0) {
    const first = figures[0]!.getBoundingClientRect();
    return { left: first.left, top: rect.bottom, width: first.width, height: 3 };
  }
  return cell && Math.abs(cell.top - rect.top) > 1 ? vertical(cell, from >= 0 && from < landing) : vertical(rect, after);
}

function dropTarget(view: EditorView, event: DragEvent): DropTarget | null {
  const element = event.target instanceof Element ? event.target : null;
  let hit = element && imagePosition(view, element);
  // Grid gaps belong to the nearest image, rather than the gallery container.
  const galleryElement = element?.closest("[data-edgeever-image-gallery]");
  if (!hit && galleryElement && view.dom.contains(galleryElement)) {
    let distance = Infinity;
    for (const figure of galleryElement.querySelectorAll(".edgeever-image-node")) {
      const rect = figure.getBoundingClientRect();
      const dx = Math.max(rect.left - event.clientX, 0, event.clientX - rect.right);
      const dy = Math.max(rect.top - event.clientY, 0, event.clientY - rect.bottom);
      const candidateDistance = dx * dx + dy * dy;
      if (candidateDistance < distance) {
        distance = candidateDistance;
        hit = imagePosition(view, figure);
      }
    }
  }
  if (hit) {
    const rect = hit.figure.getBoundingClientRect();
    const gallery = hit.figure.closest("[data-edgeever-image-gallery]");
    // A one-column gallery uses top/bottom edges; a grid uses left/right edges.
    const horizontal = gallery && Array.from(gallery.querySelectorAll(".edgeever-image-node")).some((sibling) => {
      const other = sibling.getBoundingClientRect();
      return Math.abs(other.left - rect.left) > 1 && other.top < rect.bottom && other.bottom > rect.top;
    });
    const after = horizontal ? event.clientX > rect.left + rect.width / 2 : event.clientY > rect.top + rect.height / 2;
    const position = hit.position + (after ? 1 : 0);
    if (gallery) {
      const from = imageDragKey.getState(view.state);
      const dragged = from == null ? null : view.nodeDOM(from);
      const source = dragged instanceof Element ? dragged.closest(".edgeever-image-node") ?? dragged.querySelector(".edgeever-image-node") : null;
      return { position, ...galleryLine(gallery, hit.figure, after, source) };
    }
    return { position, left: rect.left, top: after ? rect.bottom : rect.top, width: rect.width, height: 3 };
  }

  const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!coords) return null;
  const $pos = view.state.doc.resolve(coords.pos);
  const imageType = view.state.schema.nodes.image;
  // Snap to block boundaries instead of splitting the paragraph under the mouse.
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const before = $pos.before(depth);
    const parent = view.state.doc.resolve(before);
    if (!parent.parent.canReplaceWith(parent.index(), parent.index(), imageType)) continue;
    const dom = view.nodeDOM(before);
    if (!(dom instanceof HTMLElement)) continue;
    const rect = dom.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    return { position: after ? $pos.after(depth) : before, left: rect.left, top: after ? rect.bottom : rect.top, width: rect.width, height: 3 };
  }
  if ($pos.parent.canReplaceWith($pos.index(), $pos.index(), imageType)) {
    const rect = view.dom.getBoundingClientRect();
    const caret = view.coordsAtPos(coords.pos);
    return { position: coords.pos, left: rect.left, top: caret.top, width: rect.width, height: 3 };
  }
  return null;
}

export function createImageDragPlugin() {
  let marker: HTMLDivElement | null = null;
  let preview: ReturnType<typeof createImagePairPreview> | null = null;
  let activePair: ImagePairTarget | null = null;
  const clearMarker = () => { marker?.remove(); marker = null; preview?.clear(); activePair = null; };
  const reset = (view: EditorView) => {
    clearMarker();
    if (imageDragKey.getState(view.state) !== null) view.dispatch(view.state.tr.setMeta(imageDragKey, null));
  };
  /** Resolve a side-by-side drop under the pointer, if there is one. */
  const findPair = (view: EditorView, event: DragEvent) => {
    const from = imageDragKey.getState(view.state);
    if (!view.editable || from == null || !view.dragging || isCopyDrag(event) || !isTopLevelImage(view.state.doc, from)) return null;
    const target = findImagePairTarget(view, event, activePair, (position) => position !== from);
    return target && { from, target };
  };
  const showPair = (view: EditorView, event: DragEvent) => {
    const pair = findPair(view, event);
    if (!pair || !preview) { preview?.clear(); activePair = null; return false; }
    event.preventDefault();
    marker?.remove();
    marker = null;
    activePair = pair.target;
    preview.show(pair.from, pair.target);
    return true;
  };
  const dropPair = (view: EditorView, event: DragEvent) => {
    const pair = findPair(view, event);
    const transaction = pair && pairImages(view.state, pair.from, pair.target.position, pair.target.right);
    clearMarker();
    if (!transaction) return false;
    event.preventDefault();
    // The caret is at the start of the paragraph that follows the pair.
    const end = transaction.selection.$from.before();
    const start = end - transaction.doc.resolve(end).nodeBefore!.nodeSize;
    view.dispatch(transaction);
    // Keep the drag separate from subsequent typing in the undo history.
    view.dispatch(closeHistory(view.state.tr));
    view.dragging = null;
    view.focus();
    // Removing an image above the pair moves it up, possibly out of view.
    requestAnimationFrame(() => {
      const pairDom = view.isDestroyed ? null : view.nodeDOM(start);
      if (pairDom instanceof Element) pairDom.scrollIntoView({ block: "nearest" });
    });
    return true;
  };
  return new Plugin<number | null>({
    key: imageDragKey,
    state: {
      init: () => null,
      apply(tr, previous) {
        const requested = tr.getMeta(imageDragKey) as number | null | undefined;
        if (requested !== undefined) return requested;
        if (previous === null) return null;
        const mapped = tr.mapping.mapResult(previous);
        return mapped.deleted || tr.doc.nodeAt(mapped.pos)?.type.name !== "image" ? null : mapped.pos;
      },
    },
    props: {
      decorations(state) {
        const from = imageDragKey.getState(state);
        return from != null && isTopLevelImage(state.doc, from)
          ? DecorationSet.create(state.doc, [Decoration.node(from, from + 1, { class: "edgeever-image-drag-source" })])
          : null;
      },
      handleDOMEvents: {
        dragstart(view, event) {
          if (!view.editable || !(event.target instanceof Element)) return false;
          const hit = imagePosition(view, event.target);
          if (!hit || !event.target.closest("[data-drag-handle]")) return false;
          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, hit.position))
            .setMeta(imageDragKey, hit.position).setMeta(imageSelectionKey, null));
          return false; // Let ProseMirror serialize the node and start its internal drag.
        },
        dragover(view, event) {
          const from = imageDragKey.getState(view.state);
          if (!view.editable || from == null || !view.dragging) { clearMarker(); return false; }
          if (showPair(view, event)) return true;
          const target = dropTarget(view, event);
          if (!target || !moveImage(view.state, from, target.position)) { clearMarker(); return false; }
          event.preventDefault();
          if (!marker) {
            marker = view.dom.ownerDocument.createElement("div");
            marker.className = "edgeever-image-drop-indicator";
            marker.setAttribute("aria-hidden", "true");
            view.dom.ownerDocument.body.appendChild(marker);
          }
          Object.assign(marker.style, { left: `${target.left}px`, top: `${target.top}px`, width: `${target.width}px`, height: `${target.height}px` });
          return true;
        },
        dragleave(view, event) {
          if (!(event.relatedTarget instanceof globalThis.Node) || !view.dom.contains(event.relatedTarget)) clearMarker();
          return false;
        },
        dragend(view) { reset(view); return false; },
        // ProseMirror skips handleDrop where it finds no text position, which
        // is exactly the blank space beside an image.
        drop: dropPair,
      },
      handleDrop(view, event, _slice, moved) {
        const from = imageDragKey.getState(view.state);
        if (!view.editable || from == null || !view.dragging) return false;
        if (!moved) { reset(view); return false; } // Preserve the editor's modifier-key copy gesture.
        const target = dropTarget(view, event);
        const transaction = target && moveImage(view.state, from, target.position);
        if (transaction) {
          view.dispatch(transaction);
          // Keep the drag separate from subsequent typing in the undo history.
          view.dispatch(closeHistory(view.state.tr));
          view.focus();
        } else reset(view);
        return true; // Invalid/self drops must never fall through to insert a copy.
      },
    },
    view(view) {
      const { ownerDocument } = view.dom;
      preview = createImagePairPreview(view);
      const clear = () => clearMarker();
      const isInside = (event: DragEvent) => event.target instanceof globalThis.Node && view.dom.contains(event.target);
      /** The page margins beside the text column, but not the rest of the app. */
      const isMargin = (event: DragEvent) => {
        const scroller = view.dom.closest(".edgeever-editor") ?? view.dom.parentElement;
        return !isInside(event) && event.target instanceof globalThis.Node && Boolean(scroller?.contains(event.target));
      };
      const onDragStart = (event: DragEvent) => {
        // Runs after the node view has set its own full-size drag image.
        const from = imageDragKey.getState(view.state);
        if (!isInside(event) || from == null || !isTopLevelImage(view.state.doc, from)) return;
        if (event.target instanceof HTMLImageElement) setDragThumbnail(event, event.target);
      };
      const onDragOver = (event: DragEvent) => {
        if (isInside(event) || imageDragKey.getState(view.state) == null) return;
        if (!isMargin(event) || !showPair(view, event)) clearMarker();
      };
      const onDrop = (event: DragEvent) => {
        if (isMargin(event) && dropPair(view, event)) event.stopPropagation();
      };
      const onDragLeave = (event: DragEvent) => {
        if (!event.relatedTarget) clearMarker(); // Cancelled, or left the window.
      };
      ownerDocument.addEventListener("dragstart", onDragStart);
      ownerDocument.addEventListener("dragover", onDragOver);
      ownerDocument.addEventListener("dragleave", onDragLeave);
      ownerDocument.addEventListener("drop", onDrop, true);
      ownerDocument.addEventListener("drop", clear);
      ownerDocument.addEventListener("dragend", clear);
      return {
        update(next) { if (imageDragKey.getState(next.state) == null || !next.editable) clearMarker(); },
        destroy() {
          clearMarker();
          preview = null;
          ownerDocument.removeEventListener("dragstart", onDragStart);
          ownerDocument.removeEventListener("dragover", onDragOver);
          ownerDocument.removeEventListener("dragleave", onDragLeave);
          ownerDocument.removeEventListener("drop", onDrop, true);
          ownerDocument.removeEventListener("drop", clear);
          ownerDocument.removeEventListener("dragend", clear);
        },
      };
    },
  });
}
