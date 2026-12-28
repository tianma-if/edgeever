import { describe, expect, test } from "bun:test";
import { getSchema } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { CellSelection, TableMap } from "@tiptap/pm/tables";
import { createEdgeEverDocumentExtensions, markdownToDoc } from "@edgeever/shared";
import { imageSelectionDocument } from "./note-image-selection";

const schema = getSchema(createEdgeEverDocumentExtensions({ mathematics: [] }));
const note = (source) => schema.nodeFromJSON(markdownToDoc(source));

describe("note image selection", () => {
  test("preserves marks and open block ancestors while clipping both ends", () => {
    const excerpt = "**Alpha**\n\n> Quote\n\n- One\n- Two\n\n```js\nconst n = 7;\n```\n\nOmega";
    const doc = note(`left ${excerpt} right`);
    const start = 1 + "left ".length;
    const end = doc.content.size - 1 - " right".length;
    const selected = TextSelection.create(doc, end, start).content().content;
    expect(imageSelectionDocument(selected)).toEqual(note(excerpt).toJSON());
    expect(imageSelectionDocument(excerpt)).toEqual(markdownToDoc(excerpt));
  });

  test("keeps partial list and code structure without neighboring items or lines", () => {
    const doc = note("- left\n- aOne\n- Twob\n- right\n\n```js\nprivate\nconst n = 7;\nhidden\n```");
    const positions = new Map();
    doc.descendants((node, pos) => { if (node.isText) positions.set(node.text, pos); });
    const selected = (from, to) => imageSelectionDocument(doc.slice(from, to, true).content);
    expect(selected(positions.get("aOne") + 1, positions.get("Twob") + 3)).toEqual(note("- One\n- Two").toJSON());
    const code = positions.get("private\nconst n = 7;\nhidden") + "private\n".length;
    expect(selected(code, code + "const n = 7;".length)).toEqual(note("```js\nconst n = 7;\n```").toJSON());
  });

  test("keeps a rectangular cell selection in one table without adjacent cells", () => {
    const doc = note("| Area | AM | PM |\n| --- | --- | --- |\n| North | 02 | 08 |\n| South | 05 | 11 |");
    const cells = TableMap.get(doc.firstChild).map;
    const selected = (from, to) => {
      const range = CellSelection.create(doc, cells[from] + 1, cells[to] + 1);
      const result = schema.nodeFromJSON(imageSelectionDocument(range.content().content));
      result.check();
      return result;
    };
    const rectangle = selected(4, 8);
    expect(rectangle.childCount).toBe(1);
    expect(rectangle.firstChild.content.content.map(row => row.content.content.map(cell => cell.textContent)))
      .toEqual([["02", "08"], ["05", "11"]]);
    expect(selected(8, 4).eq(rectangle)).toBe(true);
    expect(selected(0, 8).eq(doc)).toBe(true);
  });

  test("ignores empty text, spaces and hard breaks but retains a selected image", () => {
    const blank = schema.nodes.paragraph.create(null, [schema.text("  "), schema.nodes.hardBreak.create()]);
    const image = schema.nodes.image.create({ src: "selected.png" });
    const doc = schema.nodes.doc.create(null, [blank, image, ...note("excluded").content.content]);
    expect(imageSelectionDocument(TextSelection.create(doc, 1).content().content)).toBeNull();
    expect(imageSelectionDocument(doc.slice(0, blank.nodeSize).content)).toBeNull();
    expect(imageSelectionDocument(" \n\t ")).toBeNull();
    expect(imageSelectionDocument(NodeSelection.create(doc, blank.nodeSize).content().content))
      .toEqual({ type: "doc", content: [image.toJSON()] });
  });
});
