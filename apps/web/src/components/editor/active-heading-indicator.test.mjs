import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import {
  ACTIVE_HEADING_INDICATOR_PLUGIN_KEY,
  ActiveHeadingIndicator,
  findActiveHeadingRange,
} from "./active-heading-indicator.ts";

const makeEditor = () => new Editor({
  extensions: [StarterKit, ActiveHeadingIndicator],
  content: {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Section Title" }] },
      { type: "paragraph", content: [{ type: "text", text: "Body paragraph" }] },
      {
        type: "blockquote",
        content: [
          { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Quoted Heading" }] },
        ],
      },
      { type: "heading", attrs: { level: 4 } },
    ],
  },
});

const getNodePositions = (doc) => {
  const nodes = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "heading" || node.type.name === "paragraph") {
      nodes.push({ type: node.type.name, level: node.attrs.level, pos, size: node.nodeSize });
    }
  });
  return nodes;
};

const getActiveHeadingDecorations = (editor) => {
  const plugin = ACTIVE_HEADING_INDICATOR_PLUGIN_KEY.get(editor.state)
    ?? editor.extensionManager.plugins.find((item) => item.key === ACTIVE_HEADING_INDICATOR_PLUGIN_KEY.key);
  const decorations = plugin?.props.decorations?.(editor.state);
  return decorations?.find() ?? [];
};

const setSelection = (editor, selection) => {
  editor.view.dispatch(editor.state.tr.setSelection(selection));
};

describe("ActiveHeadingIndicator", () => {
  test("decorates only the heading containing the caret", () => {
    const editor = makeEditor();
    const [h2, paragraph, quotedH3, emptyH4] = getNodePositions(editor.state.doc);

    // Caret in H2
    setSelection(editor, TextSelection.create(editor.state.doc, h2.pos + 2));
    expect(findActiveHeadingRange(editor.state)).toEqual({ from: h2.pos, to: h2.pos + h2.size });
    const h2Decorations = getActiveHeadingDecorations(editor);
    expect(h2Decorations).toHaveLength(1);
    expect(h2Decorations[0].from).toBe(h2.pos);
    expect(h2Decorations[0].to).toBe(h2.pos + h2.size);
    expect(h2Decorations[0].type.attrs).toEqual({ "data-active-heading": "true" });

    // Caret moves to paragraph -> cleared
    setSelection(editor, TextSelection.create(editor.state.doc, paragraph.pos + 2));
    expect(findActiveHeadingRange(editor.state)).toBeNull();
    expect(getActiveHeadingDecorations(editor)).toHaveLength(0);

    // Caret in nested heading inside blockquote
    setSelection(editor, TextSelection.create(editor.state.doc, quotedH3.pos + 2));
    expect(findActiveHeadingRange(editor.state)).toEqual({
      from: quotedH3.pos,
      to: quotedH3.pos + quotedH3.size,
    });

    // Caret in an empty heading (e.g. just typed "#### ")
    setSelection(editor, TextSelection.create(editor.state.doc, emptyH4.pos + 1));
    expect(findActiveHeadingRange(editor.state)).toEqual({
      from: emptyH4.pos,
      to: emptyH4.pos + emptyH4.size,
    });

    editor.destroy();
  });

  test("handles intra-heading and triple-click selections while ignoring multi-block selections", () => {
    const editor = makeEditor();
    const [h2, paragraph] = getNodePositions(editor.state.doc);

    // Intra-heading selection
    setSelection(editor, TextSelection.create(editor.state.doc, h2.pos + 1, h2.pos + 8));
    expect(findActiveHeadingRange(editor.state)).toEqual({ from: h2.pos, to: h2.pos + h2.size });

    // Triple-click on heading can place $to at offset 0 of the following paragraph
    setSelection(editor, TextSelection.create(editor.state.doc, h2.pos + 1, paragraph.pos + 1));
    expect(findActiveHeadingRange(editor.state)).toEqual({ from: h2.pos, to: h2.pos + h2.size });

    // Selection spanning into body paragraph text -> not a single active heading
    setSelection(editor, TextSelection.create(editor.state.doc, h2.pos + 1, paragraph.pos + 4));
    expect(findActiveHeadingRange(editor.state)).toBeNull();

    // Cmd+A whole-document selection -> no heading lit up
    setSelection(editor, new AllSelection(editor.state.doc));
    expect(findActiveHeadingRange(editor.state)).toBeNull();

    editor.destroy();
  });
});
