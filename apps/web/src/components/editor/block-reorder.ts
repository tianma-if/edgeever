import type { ResolvedPos } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { Selection, type EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

const itemTypes = new Set(["listItem", "taskItem"]);
const listTypes = new Set(["orderedList", "bulletList", "taskList"]);
const textBlocks = new Set(["paragraph", "heading"]);

/** Only move whole items in list trees or simple blocks at document level.
 * Tables, details, galleries and embedded blocks have their own interactions. */
export function reorderableBlock(state: EditorState, from: number) {
  if (!state.selection.empty || from < 0 || from >= state.doc.content.size) return null;
  const pos = state.doc.resolve(from);
  const node = pos.nodeAfter;
  if (!node || pos.textOffset) return null;
  if (pos.depth === 0) return textBlocks.has(node.type.name) ? pos : null;
  if (!itemTypes.has(node.type.name) || !listTypes.has(pos.parent.type.name)) return null;
  for (let depth = 1; depth < pos.depth; depth++) {
    const type = pos.node(depth).type.name;
    if (!listTypes.has(type) && !itemTypes.has(type)) return null;
  }
  return pos;
}

/** Apply the action to the hovered block even if the caret is still in another one. */
export function editBlock(state: EditorState, from: number, action: "duplicate" | "delete") {
  const start = reorderableBlock(state, from);
  const node = start?.nodeAfter;
  if (!start || !node) return null;
  const end = from + node.nodeSize;
  const tr = closeHistory(state.tr);
  if (action === "delete") {
    // Removing the last item would also remove its enclosing list.
    if (start.parent.childCount < 2) return null;
    tr.delete(from, end);
  } else {
    tr.insert(end, node);
  }
  const pos = action === "delete" ? from : end + 1;
  return tr.setSelection(Selection.near(tr.doc.resolve(pos))).scrollIntoView();
}

export function moveBlock(state: EditorState, from: number, target: number) {
  const start = reorderableBlock(state, from);
  const node = start?.nodeAfter;
  if (!start || !node || target < 0 || target > state.doc.content.size) return null;
  const end = from + node.nodeSize;
  if (target >= from && target <= end) return null;
  const destination = state.doc.resolve(target);
  if (!start.sameParent(destination) || destination.textOffset) return null;

  // Reinsert the original immutable node including all descendants and task
  // attributes. Mapping handles the shorter document on downward moves.
  const tr = closeHistory(state.tr).delete(from, end);
  const insertion = tr.mapping.map(target);
  tr.insert(insertion, node);
  const offset = state.selection.from > from && state.selection.from < end
    ? state.selection.from - from
    : 1;
  return tr.setSelection(Selection.near(tr.doc.resolve(insertion + offset))).scrollIntoView();
}

export function blockAtElement(view: EditorView, element: Element, sibling?: ResolvedPos) {
  if (!view.editable || view.composing || view.dragging || !view.dom.contains(element)
    || element.closest("table, [data-type='details'], .edgeever-image-node, [contenteditable='false']")) return null;
  const block = element.closest("li") ?? element.closest("p,h1,h2,h3,h4,h5,h6");
  if (!block || !view.dom.contains(block)) return null;
  // Task items wrap their content in a separate div after a non-editable checkbox.
  const content = block.querySelector(":scope > p, :scope > div > p") ?? block;
  const inside = view.state.doc.resolve(view.posAtDOM(content, 0));
  for (let depth = inside.depth; depth > 0; depth--) {
    const from = inside.before(depth);
    // A nested child can cover the lower half of a sibling. Snap to the
    // boundary of that whole sibling, never into the child list.
    const dom = view.nodeDOM(from);
    if (sibling ? depth !== sibling.depth + 1 : dom !== block) continue;
    if (!(dom instanceof Element)) return null;
    const start = reorderableBlock(view.state, from);
    if (!start || (sibling && !start.sameParent(sibling))) return null;
    return { block: dom, start };
  }
  return null;
}
