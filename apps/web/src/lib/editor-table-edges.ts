import { addColumn, addRow, TableMap } from "@tiptap/pm/tables";
import type { EditorView } from "@tiptap/pm/view";

type Bounds = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
type Track = { getBoundingClientRect(): Bounds };

export type TableEdge = {
  axis: "row" | "column";
  index: number;
  x: number;
  y: number;
  length: number;
};

/** A colgroup track represents one logical column, even when the entire header is merged. */
export function tableEdges(table: Bounds, clip: Bounds, rows: ArrayLike<Track>, columns: ArrayLike<Track>) {
  const left = Math.max(table.left, clip.left);
  const right = Math.min(table.right, clip.right);
  const top = Math.max(table.top, clip.top);
  const bottom = Math.min(table.bottom, clip.bottom);
  const edges: TableEdge[] = [];
  if (right <= left || bottom <= top) return edges;

  // When the table scrolls horizontally the row rail stays at the wrapper's visible edge.
  for (let index = 0; index <= rows.length; index++) {
    const y = index === rows.length ? table.bottom : rows[index].getBoundingClientRect().top;
    if (y > bottom) break;
    if (y >= top) edges.push({ axis: "row", index, x: left, y, length: right - left });
  }
  if (table.top < top) return edges;
  for (let index = 0; index <= columns.length; index++) {
    const column = columns[Math.min(index, columns.length - 1)]?.getBoundingClientRect();
    if (!column || column.right <= column.left) continue;
    const x = index === columns.length ? column.right : column.left;
    if (x >= left && x <= right) edges.push({ axis: "column", index, x, y: top, length: bottom - top });
  }
  return edges;
}

/** Use the same transactions as addRowBefore/After and addColumnBefore/After.
 * Address the logical boundary directly so merged cells don't shift the target
 * or require replacing the user's text selection to invoke a menu command.
 */
export function insertAtTableEdge(view: EditorView, tableElement: HTMLTableElement, edge: TableEdge) {
  if (!view.editable || !view.dom.contains(tableElement)) return false;
  const cell = tableElement.rows[0]?.cells[0];
  if (!cell) return false;
  const pos = view.posAtDOM(cell, 0);
  if (pos < 1 || pos > view.state.doc.content.size) return false;
  const $cell = view.state.doc.resolve(pos);
  const depth = $cell.depth - 2;
  if (depth < 1 || $cell.node(depth).type.spec.tableRole !== "table") return false;
  const table = $cell.node(depth);
  const map = TableMap.get(table);
  const limit = edge.axis === "row" ? map.height : map.width;
  if (!Number.isInteger(edge.index) || edge.index < 0 || edge.index > limit || map.problems?.length) return false;
  const target = { table, map, tableStart: $cell.start(depth), left: 0, right: map.width, top: 0, bottom: map.height };
  const insert = edge.axis === "row" ? addRow : addColumn;
  view.dispatch(insert(view.state.tr, target, edge.index));
  return true;
}
