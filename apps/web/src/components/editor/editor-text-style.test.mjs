import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { parseHTML } from "linkedom";
import { canStepFontSize, createEdgeEverDocumentExtensions, stepFontSize } from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { ensureTestWindowDom } from "../../lib/restore-test-global.mjs";

const createEditor = (content) => {
  ensureTestWindowDom();
  return new Editor({
    extensions: createEdgeEverDocumentExtensions({ mathematics: createEdgeEverMathematics() }),
    content,
  });
};

const text = (value) => ({ type: "text", text: value });
const paragraph = (content) => ({ type: "doc", content: [{ type: "paragraph", content }] });
const textStyleMark = (editor, attrs) => editor.schema.marks.textStyle.create(attrs).toJSON();
const inline = (editor) => editor.getJSON().content[0].content;

describe("editor text style commands", () => {
  test("styles only the selected text and steps from the size it already has", () => {
    const editor = createEditor(paragraph([text("hello world")]));
    editor.commands.setTextSelection({ from: 7, to: 12 });

    expect(editor.can().command(stepFontSize(1))).toBe(true);
    expect(editor.commands.command(stepFontSize(1))).toBe(true);
    expect(inline(editor)).toEqual([
      text("hello "),
      { type: "text", text: "world", marks: [textStyleMark(editor, { fontSize: "1.25em" })] },
    ]);

    editor.commands.command(stepFontSize(1));
    expect(inline(editor)[1]).toEqual({
      type: "text",
      text: "world",
      marks: [textStyleMark(editor, { fontSize: "1.5em" })],
    });
    editor.destroy();
  });

  test("a selection spanning paragraphs styles exactly the selected parts", () => {
    const editor = createEditor({
      type: "doc",
      content: [
        { type: "paragraph", content: [text("first line")] },
        { type: "paragraph", content: [text("second line")] },
      ],
    });
    editor.commands.setTextSelection({ from: 7, to: 17 });
    editor.commands.command(stepFontSize(1));

    const styled = (value) => ({ type: "text", text: value, marks: [textStyleMark(editor, { fontSize: "1.25em" })] });
    expect(editor.getJSON().content).toEqual([
      { type: "paragraph", content: [text("first "), styled("line")] },
      { type: "paragraph", content: [styled("seco"), text("nd line")] },
    ]);
    editor.destroy();
  });

  test("does nothing for a collapsed selection or a selection made only of inline code", () => {
    const editor = createEditor(paragraph([text("hello world")]));

    editor.commands.setTextSelection(4);
    expect(canStepFontSize(editor.state, 1)).toBe(false);
    expect(editor.commands.command(stepFontSize(1))).toBe(false);
    expect(inline(editor)).toEqual([text("hello world")]);

    editor.commands.setTextSelection({ from: 1, to: 12 });
    editor.commands.toggleCode();
    expect(canStepFontSize(editor.state, 1)).toBe(false);
    expect(editor.can().setMark("textStyle", { color: "#dc2626" })).toBe(false);
    expect(editor.state.doc.textContent).toBe("hello world");
    editor.destroy();
  });

  test("setting a color keeps the font size, and the background keeps both", () => {
    const editor = createEditor(paragraph([text("hello world")]));
    editor.commands.setTextSelection({ from: 7, to: 12 });
    const styled = (attrs) => ({ type: "text", text: "world", marks: [textStyleMark(editor, attrs)] });

    editor.commands.command(stepFontSize(1));
    editor.commands.setColor("#dc2626");
    expect(inline(editor)[1]).toEqual(styled({ fontSize: "1.25em", color: "#dc2626" }));

    editor.commands.setBackgroundColor("#fee2e2");
    expect(inline(editor)[1]).toEqual(styled({ fontSize: "1.25em", color: "#dc2626", backgroundColor: "#fee2e2" }));

    editor.commands.unsetColor();
    expect(inline(editor)[1]).toEqual(styled({ fontSize: "1.25em", backgroundColor: "#fee2e2" }));
    editor.destroy();
  });

  test("removing every style leaves plain text without empty marks", () => {
    const editor = createEditor(paragraph([text("hello world")]));
    editor.commands.setTextSelection({ from: 7, to: 12 });
    editor.commands.command(stepFontSize(1));
    editor.commands.setColor("#dc2626");

    editor.commands.command(stepFontSize(-1));
    editor.commands.unsetColor();

    expect(editor.state.doc.textContent).toBe("hello world");
    expect(JSON.stringify(editor.getJSON())).not.toContain("textStyle");
    editor.destroy();
  });

  test("a pasted span only becomes a text style mark when it carries a supported style", () => {
    const editor = createEditor(paragraph([text("x")]));
    const rule = editor.schema.marks.textStyle.spec.parseDOM[0];
    const { document } = parseHTML("<!DOCTYPE html><html><body></body></html>");
    const element = document.createElement("span");

    element.setAttribute("style", "font-family: serif");
    expect(rule.getAttrs(element)).toBe(false);
    element.setAttribute("style", "font-family: serif; background-color: yellow");
    expect(rule.getAttrs(element)).toMatchObject({ backgroundColor: "yellow" });
    editor.destroy();
  });
});
