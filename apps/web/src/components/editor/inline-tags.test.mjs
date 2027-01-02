import { expect, test } from "bun:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { history, undo, undoDepth } from "@tiptap/pm/history";
import { createEdgeEverDocumentExtensions } from "@edgeever/shared";
import { createInlineTagPlugin, inlineTagKey, readTagColors, saveTagColor, tagColorKey } from "./inline-tags";

const schema = getSchema(createEdgeEverDocumentExtensions({ mathematics: [] }));
const paragraph = (text) => schema.node("paragraph", null, schema.text(text));
const createState = (nodes, colors = new Map()) => EditorState.create({
  doc: schema.node("doc", null, nodes),
  plugins: [history(), createInlineTagPlugin(() => colors)],
});
const decorations = state => inlineTagKey.getState(state).find().sort((a, b) => a.from - b.from);
const tags = state => decorations(state).map(({ from, to }) => state.doc.textBetween(from, to));

test("highlights multilingual tags and keeps fragments, numbers, code and links plain", () => {
  const state = createState([
    paragraph("#学习笔记 #release-v2 （#東京） #café, #a_b #123 #2563eb ##title C#code https://host/#anchor"),
    schema.node("codeBlock", null, schema.text("#sample")),
    schema.node("paragraph", null, [
      schema.text("#inline", [schema.mark("code")]),
      schema.text(" #memo", [schema.mark("link", { href: "#memo=id" })]),
      schema.text(" #for"),
      schema.text("mat", [schema.mark("bold")]),
      schema.node("hardBreak"),
      schema.text("#next"),
    ]),
  ]);
  expect(tags(state)).toEqual(["#学习笔记", "#release-v2", "#東京", "#café", "#a_b", "#format", "#next"]);
});

test("changing color and refreshing the display cannot dirty a note or create an undo entry", () => {
  const colors = new Map();
  const state = createState([paragraph("#abc_1 and #abc_1")], colors);
  colors.set("abc_1", "#0088ff");
  const tr = state.tr.setMeta(inlineTagKey, true);
  const updated = state.apply(tr);
  expect(tr.docChanged).toBe(false);
  expect(updated.doc).toBe(state.doc);
  expect(undoDepth(updated)).toBe(0);
  expect(decorations(updated).map(d => d.type.attrs.style)).toEqual(Array(2).fill("--inline-tag-color: #0088ff"));
  colors.set("abc_1", "red; color: red");
  expect(decorations(updated.apply(updated.tr.setMeta(inlineTagKey, true)))[0].type.attrs.style).toBeUndefined();
});

test("updates touched paragraphs after typing, joining, splitting, undo and changes to marks", () => {
  let state = createState([paragraph("#one"), paragraph("#two"), paragraph("#three")]);
  state = state.apply(state.tr.insertText("s", 5));
  expect(tags(state)).toEqual(["#ones", "#two", "#three"]);
  state = state.apply(state.tr.join(7));
  expect(tags(state)).toEqual(["#three"]);
  state = state.apply(state.tr.split(6));
  expect(tags(state)).toEqual(["#ones", "#two", "#three"]);
  state = state.apply(state.tr.addMark(8, 12, schema.mark("code")));
  expect(tags(state)).toEqual(["#ones", "#three"]);
  state = state.apply(state.tr.removeMark(8, 12, schema.marks.code));
  expect(tags(state)).toEqual(["#ones", "#two", "#three"]);
  state = state.apply(state.tr.delete(1, 2));
  expect(tags(state)).toEqual(["#two", "#three"]);
  expect(undo(state, tr => { state = state.apply(tr); })).toBe(true);
  expect(tags(state)[0]).toMatch(/^#one/);
});

test("preferences are scoped, reversible and safe when stored values are malformed", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const data = new Map();
  const localStorage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
  Object.defineProperty(globalThis, "window", { value: { localStorage }, configurable: true });
  try {
    expect(saveTagColor("instance:a", "work", "#2468ac")).toBe(true);
    expect(readTagColors("instance:a").get("work")).toBe("#2468ac");
    expect(readTagColors("instance:b").size).toBe(0);
    expect(saveTagColor("instance:a", "work", "")).toBe(true);
    expect(data.size).toBe(0);
    data.set(tagColorKey("instance:a"), "invalid JSON");
    expect(readTagColors("instance:a").size).toBe(0);
    expect(saveTagColor("instance:a", "work", "url(http://example.org)")).toBe(false);
    localStorage.setItem = () => { throw new Error("storage disabled"); };
    expect(saveTagColor("instance:a", "work", "#ffcc88")).toBe(false);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  }
});
