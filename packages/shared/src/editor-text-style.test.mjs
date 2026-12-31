import { describe, expect, test } from "bun:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEdgeEverDocumentExtensions } from "./document-extensions.ts";
import {
  canApplyTextStyle,
  canStepFontSize,
  stepFontSize,
  stepFontSizeValue,
  stripExternalTextStyleHtml,
} from "./editor-text-style.ts";
import { createEdgeEverMarkdownMathematics } from "./mathematics-markdown.ts";

describe("font size step values", () => {
  test("steps from the default size and stops at both ends", () => {
    expect(stepFontSizeValue(undefined, 1)).toBe("1.25em");
    expect(stepFontSizeValue("1.25em", 1)).toBe("1.5em");
    expect(stepFontSizeValue("2em", 1)).toBeUndefined();
    expect(stepFontSizeValue(null, -1)).toBe("0.875em");
    expect(stepFontSizeValue("0.75em", -1)).toBeUndefined();
  });

  test("clears the attribute instead of storing the default size", () => {
    expect(stepFontSizeValue("1.25em", -1)).toBeNull();
    expect(stepFontSizeValue("0.875em", 1)).toBeNull();
  });

  test("treats values outside the ladder as the default size", () => {
    expect(stepFontSizeValue("20px", 1)).toBe("1.25em");
    expect(stepFontSizeValue("", -1)).toBe("0.875em");
  });
});

describe("font size stepping over a selection", () => {
  const schema = getSchema(createEdgeEverDocumentExtensions({
    mathematics: createEdgeEverMarkdownMathematics(),
  }));

  const createState = (content, from, to) => {
    const doc = schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph", content }] });
    return EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
  };
  const styled = (text, attrs, marks = []) => ({ type: "text", text, marks: [...marks, { type: "textStyle", attrs }] });
  const step = (state, direction) => {
    const tr = state.tr;
    return stepFontSize(direction)({ tr, state }) ? state.apply(tr) : state;
  };
  // Adjacent runs with the same size may stay split or be joined; only the sizes matter here.
  const runs = (state) => {
    const merged = [];
    state.doc.firstChild.forEach((node) => {
      const fontSize = node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSize ?? null;
      const last = merged.at(-1);
      if (last && last.fontSize === fontSize) last.text += node.text;
      else merged.push({ text: node.text, fontSize });
    });
    return merged;
  };

  test("only the selected text changes, stepping from its own current size", () => {
    let state = createState([{ type: "text", text: "abcd" }], 2, 4);
    expect(canStepFontSize(state, 1)).toBe(true);

    state = step(state, 1);
    expect(runs(state)).toEqual([
      { text: "a", fontSize: null },
      { text: "bc", fontSize: "1.25em" },
      { text: "d", fontSize: null },
    ]);

    state = step(state, 1);
    expect(runs(state)).toEqual([
      { text: "a", fontSize: null },
      { text: "bc", fontSize: "1.5em" },
      { text: "d", fontSize: null },
    ]);
  });

  test("a mixed selection steps each run from the size it already has", () => {
    const state = step(createState([
      styled("a", { fontSize: "1.5em" }),
      { type: "text", text: "bc" },
    ], 1, 4), 1);

    expect(runs(state)).toEqual([
      { text: "a", fontSize: "1.75em" },
      { text: "bc", fontSize: "1.25em" },
    ]);
  });

  test("stepping back to the default removes the mark and leaves no empty mark behind", () => {
    let state = createState([styled("ab", { fontSize: "1.25em" })], 1, 3);
    state = step(state, -1);

    expect(runs(state)).toEqual([{ text: "ab", fontSize: null }]);
    state.doc.descendants((node) => node.marks
      .filter((mark) => mark.type.name === "textStyle")
      .forEach((mark) => expect(Object.values(mark.attrs).some(Boolean)).toBe(true)));
  });

  test("keeps the other text style attributes when the size returns to default", () => {
    const state = step(createState([styled("ab", { fontSize: "1.25em", color: "#dc2626" })], 1, 3), -1);
    const mark = state.doc.firstChild.firstChild.marks.find((candidate) => candidate.type.name === "textStyle");

    expect(mark.attrs.fontSize).toBeNull();
    expect(mark.attrs.color).toBe("#dc2626");
  });

  test("ignores a collapsed selection, a selection at its limit and inline code", () => {
    const collapsed = createState([{ type: "text", text: "abcd" }], 2, 2);
    expect(canStepFontSize(collapsed, 1)).toBe(false);
    expect(stepFontSize(1)({ tr: collapsed.tr, state: collapsed })).toBe(false);

    const largest = createState([styled("ab", { fontSize: "2em" })], 1, 3);
    expect(canStepFontSize(largest, 1)).toBe(false);
    expect(canStepFontSize(largest, -1)).toBe(true);

    const code = createState([{ type: "text", text: "ab", marks: [{ type: "code" }] }], 1, 3);
    expect(canStepFontSize(code, 1)).toBe(false);
    expect(canStepFontSize(code, -1)).toBe(false);
  });

  test("reports whether any selected text can take a text style at all", () => {
    const docState = (content, from, to) => {
      const doc = schema.nodeFromJSON({ type: "doc", content });
      return EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
    };

    expect(canApplyTextStyle(createState([{ type: "text", text: "abcd" }], 2, 4))).toBe(true);
    expect(canApplyTextStyle(createState([{ type: "text", text: "abcd" }], 2, 2))).toBe(false);
    expect(canApplyTextStyle(createState([{ type: "text", text: "ab", marks: [{ type: "code" }] }], 1, 3))).toBe(false);
    expect(canApplyTextStyle(docState([{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "ab" }] }], 1, 3))).toBe(true);
    expect(canApplyTextStyle(docState([{ type: "codeBlock", content: [{ type: "text", text: "x = 1" }] }], 1, 4))).toBe(false);
  });
});

describe("stripExternalTextStyleHtml", () => {
  test("leaves ProseMirror clipboard HTML untouched", () => {
    const internal = '<p data-pm-slice="1 1">x <span style="color: #dc2626">red</span></p>';
    expect(stripExternalTextStyleHtml(internal)).toBe(internal);
  });

  test("drops external text styles and keeps other declarations", () => {
    expect(stripExternalTextStyleHtml(
      '<span style="color:red;font-size: 24px; font-family: serif">a</span>',
    )).toBe('<span style="font-family: serif">a</span>');
  });

  test("removes the style attribute when nothing is left", () => {
    expect(stripExternalTextStyleHtml(
      "<span style='color: red'>a</span><b style=\"BACKGROUND-COLOR: yellow\">b</b>",
    )).toBe("<span>a</span><b>b</b>");
  });

  test("ignores attributes that merely end in style and empty input", () => {
    const dataStyle = '<span data-style="color:red">a</span>';
    expect(stripExternalTextStyleHtml(dataStyle)).toBe(dataStyle);
    expect(stripExternalTextStyleHtml("")).toBe("");
  });

  test("never lets a stray quote swallow the content after it", () => {
    const malformed = '<span style="color:red>kept</span><a href="https://example.com">link</a>';
    expect(stripExternalTextStyleHtml(malformed)).toBe(malformed);
  });

  test("handles unquoted style attributes", () => {
    expect(stripExternalTextStyleHtml("<span style=color:red>a</span>")).toBe("<span>a</span>");
    expect(stripExternalTextStyleHtml("<i style=font-style:normal;color:blue />")).toBe('<i style="font-style:normal" />');
  });

  test("leaves a value it cannot delimit on its own", () => {
    const svg = '<div style=\'background: url("data:image/svg+xml;utf8,<svg>")\'></div>';
    expect(stripExternalTextStyleHtml(svg)).toBe(svg);
  });
});
