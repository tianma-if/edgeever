import { expect, test } from "bun:test";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { TableMap, tableEditing, tableNodes } from "@tiptap/pm/tables";
import { insertAtTableEdge, tableEdges } from "./editor-table-edges";

const bounds = (left, top, right, bottom) => ({ left, top, right, bottom });
const track = (...coords) => ({ getBoundingClientRect: () => bounds(...coords) });
const rows = [track(10, 40, 370, 80), track(10, 80, 370, 120)];
const columns = [track(10, 40, 110, 120), track(110, 40, 250, 120), track(250, 40, 370, 120)];
const table = bounds(10, 40, 370, 120);

test("logical colgroup boundaries include unequal column widths and both end caps", () => {
  const edges = tableEdges(table, table, rows, columns);
  expect(edges.filter(e => e.axis === "row").map(e => e.y)).toEqual([40, 80, 120]);
  expect(edges.filter(e => e.axis === "column").map(e => e.x)).toEqual([10, 110, 250, 370]);
});

test("horizontal scrolling preserves column indices while clipping the guide and row rail", () => {
  const edges = tableEdges(table, bounds(120, 40, 310, 115), rows, columns);
  expect(edges).toEqual([
    { axis: "row", index: 0, x: 120, y: 40, length: 190 },
    { axis: "row", index: 1, x: 120, y: 80, length: 190 },
    { axis: "column", index: 2, x: 250, y: 40, length: 75 },
  ]);
  expect(tableEdges(table, bounds(120, 62, 310, 118), rows, columns)).toEqual([
    { axis: "row", index: 1, x: 120, y: 80, length: 190 },
  ]);
  expect(tableEdges(table, bounds(10, 122, 370, 333), rows, columns)).toEqual([]);
});

const schema = new Schema({ nodes: {
  doc: { content: "block+" }, paragraph: { content: "text*", group: "block" }, text: {},
  ...tableNodes({ tableGroup: "block", cellContent: "paragraph+" }),
} });
const paragraph = text => schema.nodes.paragraph.create(null, schema.text(text));
const cell = (text, attrs) => schema.nodes.table_cell.create(attrs, paragraph(text));
const row = (...cells) => schema.nodes.table_row.create(null, cells);
const outside = paragraph("outside");
const merged = schema.nodes.table.create(null, [
  row(cell("merged", { colspan: 2, rowspan: 2 }), cell("A")),
  row(cell("B")),
  row(cell("C"), cell("D"), cell("E")),
]);
const doc = schema.nodes.doc.create(null, [outside, merged]);
const element = { rows: [{ cells: [{}] }] };
function viewOfTable() {
  return {
    // TipTap installs tableEditing to normalize merged rows after a command.
    state: EditorState.create({ doc, plugins: [tableEditing()], selection: TextSelection.create(doc, 1, 5) }),
    editable: true,
    dom: { contains: node => node === element },
    posAtDOM: () => outside.nodeSize + 3,
    dispatch(transaction) { this.state = this.state.apply(transaction); },
  };
}

test("insertions inside a two-dimensional span extend only the intended axis and preserve outside selection", () => {
  for (const axis of ["column", "row"]) {
    const view = viewOfTable();
    expect(insertAtTableEdge(view, element, { axis, index: 1 })).toBe(true);
    const updated = view.state.doc.lastChild;
    const map = TableMap.get(updated);
    expect(map.problems).toBeNull();
    expect([map.width, map.height]).toEqual(axis === "column" ? [4, 3] : [3, 4]);
    expect(updated.firstChild.firstChild.attrs).toMatchObject(axis === "column"
      ? { rowspan: 2, colspan: 3 }
      : { rowspan: 3, colspan: 2 });
    expect(updated.textContent).toBe(merged.textContent);
    expect(view.state.selection.content().content.textBetween(0, 4)).toContain("out");
    expect([view.state.selection.from, view.state.selection.to]).toEqual([1, 5]);
  }
});

test("first and last boundaries insert on the requested side", () => {
  for (const axis of ["column", "row"]) {
    for (const index of [0, 3]) {
      const view = viewOfTable();
      expect(insertAtTableEdge(view, element, { axis, index })).toBe(true);
      const updated = view.state.doc.lastChild;
      expect(TableMap.get(updated).problems).toBeNull();
      const inserted = axis === "column" ? updated.firstChild : updated;
      expect((index === 0 ? inserted.firstChild : inserted.lastChild).textContent).toBe("");
    }
  }
});

test("read-only, detached and stale targets never mutate the document", () => {
  const view = viewOfTable();
  const edge = { axis: "column", index: 1 };
  view.editable = false;
  expect(insertAtTableEdge(view, element, edge)).toBe(false);
  view.editable = true;
  expect(insertAtTableEdge(view, {}, edge)).toBe(false);
  expect(insertAtTableEdge(view, element, { ...edge, index: 4 })).toBe(false);
  view.posAtDOM = () => 1;
  expect(insertAtTableEdge(view, element, edge)).toBe(false);
  expect(view.state.doc).toBe(doc);
});
