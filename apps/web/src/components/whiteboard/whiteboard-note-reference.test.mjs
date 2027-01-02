import { expect, test } from "bun:test";
import { createWhiteboardDocument, serializeWhiteboardDocument } from "@edgeever/shared";
import { selectedWhiteboardReference, whiteboardNoteCard } from "./whiteboard-note-reference";

const viewport = { width: 1000, height: 800, scrollX: 20, scrollY: -80, zoom: { value: 2 } };
const target = { id: "memo_target", title: "My\n  title", excerpt: "private content", notebookId: "private_notebook" };
const card = (options = {}, elements = []) => ({
  ...whiteboardNoteCard({ ...target, ...options }, viewport, elements, key => key),
  id: "card",
});

test("reference cards include a static title and kind without an active URL, excerpt or notebook", () => {
  for (const [fields, kind] of [
    [{}, "diagram.normalNote"],
    [{ structuredTable: true }, "structuredTable.name"],
    [{ diagramKind: "flowchart" }, "diagram.flowchart"],
    [{ diagramKind: "mind-map" }, "diagram.mindMap"],
    [{ diagramKind: "architecture" }, "diagram.architecture"],
  ]) {
    const reference = card(fields);
    expect(reference.label.text).toBe(`↗ ${kind}\nMy title`);
    expect(reference.link).toBeUndefined();
    expect(reference.customData).toEqual({ edgeeverMemoId: target.id });
    expect(JSON.stringify(reference)).not.toContain("private");
    const fallback = serializeWhiteboardDocument({ ...createWhiteboardDocument(), texts: [reference.label.text] });
    expect(fallback).not.toContain(target.id);
    expect(fallback).not.toContain("#memo=");
  }
  expect(card({ title: null }).label.text).toContain("common.untitledMemo");
});

test("successive inserts respect zoom, pan and deleted elements", () => {
  const first = card();
  expect(first.x + first.width / 2).toBe(230);
  expect(first.y + first.height / 2).toBe(280);
  const second = card({}, [first]);
  expect(second.y).toBeGreaterThan(first.y + first.height);
  expect(card({}, [first, second]).y).toBeLessThan(first.y - first.height);
  expect(card({}, [{ ...first, isDeleted: true }]).y).toBe(first.y);
});

test("only an explicitly selected, live reference can navigate after import", () => {
  const selected = (element, ids = { card: true }) =>
    selectedWhiteboardReference(JSON.parse(JSON.stringify([element])), ids, "memo_source");
  expect(selected(card())).toBe(target.id);
  expect(selected(card(), {})).toBeNull();
  expect(selected(card(), { card: true, other: true })).toBeNull();
  expect(selected({ ...card(), isDeleted: true })).toBeNull();
  expect(selected({ ...card(), type: "text" })).toBeNull();
  expect(selected({ ...card(), link: "https://example.org/#memo=memo_target" })).toBeNull();
  expect(selected({ id: "card", type: "rectangle", link: "#memo=memo_target" })).toBeNull();
  for (const id of ["memo_source", "", "local_123", "memo_local_a", "x".repeat(129), "__proto__",
    "/api/v1", "../other", "#memo=target", "javascript:alert(1)", "https://example.org", {}, 1, null]) {
    expect(selected({ ...card(), customData: { edgeeverMemoId: id } })).toBeNull();
  }
});
