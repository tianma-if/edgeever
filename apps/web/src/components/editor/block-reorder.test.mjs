import { describe, expect, test } from "bun:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { history, undo, redo } from "@tiptap/pm/history";
import { createEdgeEverDocumentExtensions } from "@edgeever/shared";
import { blockAtElement, editBlock, moveBlock, reorderableBlock } from "./block-reorder";

const schema = getSchema(createEdgeEverDocumentExtensions({ mathematics: [] }));
const node = (name, children, attrs = {}) => schema.nodes[name].createChecked(attrs, children);
const paragraph = (value) => node("paragraph", schema.text(value));
const state = (...blocks) => EditorState.create({ doc: node("doc", blocks), plugins: [history()] });

describe("editor block reordering", () => {
  for (const kind of ["bulletList", "orderedList", "taskList"]) {
    test(`moves a whole ${kind} subtree and keeps attributes, caret and undo history`, () => {
      const item = (text, ...children) => node(kind === "taskList" ? "taskItem" : "listItem",
        [paragraph(text), ...children], { checked: text === "a" });
      const a = item("a", node(kind, [item("nested")]));
      const b = item("b");
      const c = item("c");
      let before = state(node(kind, [a, b, c]));
      before = before.apply(before.tr.setSelection(TextSelection.create(before.doc, 4)));
      const after = before.apply(moveBlock(before, 1, before.doc.content.size - 1));
      after.doc.check();
      expect(after.doc.firstChild.lastChild).toBe(a);
      expect(after.doc.firstChild.firstChild).toBe(b);
      expect(after.selection.from).toBe(4 + b.nodeSize + c.nodeSize);
      const reversed = after.apply(moveBlock(after, 1 + b.nodeSize + c.nodeSize, 1));
      expect(reversed.doc.eq(before.doc)).toBe(true);
      let current = after;
      const dispatch = (tr) => { current = current.apply(tr); };
      expect(undo(current, dispatch)).toBe(true);
      expect(current.doc.eq(before.doc)).toBe(true);
      expect(redo(current, dispatch)).toBe(true);
      expect(current.doc.eq(after.doc)).toBe(true);
    });
  }

  test("duplicates a nested subtree as a single undoable action and protects the last item", () => {
    const item = node("listItem", [paragraph("parent"), node("orderedList", [node("listItem", [paragraph("child")])])]);
    const before = state(node("bulletList", [item]));
    expect(editBlock(before, 1, "delete")).toBeNull();
    const copied = before.apply(editBlock(before, 1, "duplicate"));
    expect(copied.doc.firstChild.childCount).toBe(2);
    expect(copied.doc.firstChild.lastChild.eq(item)).toBe(true);
    const deleted = copied.apply(editBlock(copied, 1, "delete"));
    expect(deleted.doc.eq(before.doc)).toBe(true);
    expect(undo(deleted, tr => expect(deleted.apply(tr).doc.eq(copied.doc)).toBe(true))).toBe(true);
    expect(undo(copied, tr => expect(copied.apply(tr).doc.eq(before.doc)).toBe(true))).toBe(true);
  });

  test("allows sibling moves at depth and rejects crossing lists, self-drops and descendants", () => {
    const first = node("listItem", paragraph("child 1"));
    const second = node("listItem", paragraph("child 2"));
    const title = paragraph("parent");
    const parent = node("listItem", [title, node("orderedList", [first, second])]);
    const outer = node("bulletList", [parent, node("listItem", paragraph("other"))]);
    const before = state(outer, outer);
    const nested = 3 + title.nodeSize;
    const moved = before.apply(moveBlock(before, nested + first.nodeSize, nested));
    expect(moved.doc.nodeAt(nested)).toBe(second);
    for (const target of [0, 1, 1 + parent.nodeSize, nested, outer.nodeSize + 1]) {
      expect(moveBlock(before, 1, target)).toBeNull();
    }
    expect(moveBlock(before, nested, 1)).toBeNull();
    expect(moveBlock(before, -1, 1)).toBeNull();
    expect(moveBlock(before, 1, before.doc.content.size + 1)).toBeNull();
  });

  test("keeps image, table content, and nonempty selections out of drag handling", () => {
    const image = node("image", null, { src: "/resources/sample" });
    const cells = node("tableCell", [paragraph("first"), paragraph("second")]);
    const table = node("table", node("tableRow", cells));
    const initial = state(image, table, paragraph("bottom"));
    const last = image.nodeSize + table.nodeSize;
    const before = initial.apply(initial.tr.setSelection(TextSelection.create(initial.doc, last + 1)));
    expect(reorderableBlock(before, 0)).toBeNull();
    expect(reorderableBlock(before, 1)).toBeNull();
    expect(reorderableBlock(before, 4)).toBeNull();
    const moved = before.apply(moveBlock(before, last, 0));
    expect(moved.doc.child(1)).toBe(image);
    expect(moved.doc.child(2)).toBe(table);
    const selection = TextSelection.create(before.doc, last + 1, last + 2);
    expect(moveBlock(before.apply(before.tr.setSelection(selection)), last, 0)).toBeNull();
    expect(blockAtElement({ editable: false }, null)).toBeNull();
    expect(blockAtElement({ editable: true, composing: true }, null)).toBeNull();
    expect(blockAtElement({ editable: true, dragging: {} }, null)).toBeNull();
  });
});

test("the live editor DOM targets the nearest item on hover and the dragged depth on drop", async () => {
  const { parseHTML } = await import("linkedom");
  const { EditorView } = await import("@tiptap/pm/view");
  const { window } = parseHTML("<html><body><div id='editor'></div></body></html>");
  const globals = {
    window, document: window.document, Node: window.Node, Element: window.Element,
    HTMLElement: window.HTMLElement, MutationObserver: window.MutationObserver,
    getComputedStyle: () => ({ whiteSpace: "pre-wrap" }),
  };
  const originals = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  }
  let view;
  try {
    const item = (text, ...children) => node("listItem", [paragraph(text), ...children]);
    const first = item("first");
    const parent = item("parent", node("orderedList", [item("nested"), item("sibling")]));
    view = new EditorView(document.getElementById("editor"), {
      state: state(node("bulletList", [first, parent]), paragraph("outside")),
    });
    const [source, , nested, sibling, outside] = view.dom.querySelectorAll("p");
    const start = blockAtElement(view, source).start;
    expect(start.pos).toBe(1);
    expect(blockAtElement(view, nested).start.nodeAfter.textContent).toBe("nested");
    expect(blockAtElement(view, sibling, start).start.nodeAfter).toBe(parent);
    expect(blockAtElement(view, outside, start)).toBeNull();
    expect(blockAtElement(view, outside).start.nodeAfter.textContent).toBe("outside");
  } finally {
    view?.destroy();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
